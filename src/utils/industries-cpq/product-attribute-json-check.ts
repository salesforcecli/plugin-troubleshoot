/*
 * Copyright 2026, Salesforce, Inc.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { Connection } from '@salesforce/core';
import { AffectedRecord, Finding } from '../../types/diagnostic-results.js';
import { escapeSoqlString, executeQuery, forEachQueryRecord } from '../salesforce-query.js';

const BULK_IN_LIST = 200;

type ProductRow = {
  Id: string;
  Name?: string | null;
  vlocity_cmt__AttributeMetadata__c?: string | null;
  vlocity_cmt__JSONAttribute__c?: string | null;
};

type AssignmentCodeRow = {
  vlocity_cmt__ObjectId__c?: string | null;
  vlocity_cmt__AttributeId__r?: { vlocity_cmt__Code__c?: string | null } | null;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isSalesforceId(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/.test(value);
}

function isBlank(value: string | null | undefined): boolean {
  return !value?.trim();
}

export async function checkProductAttributeJson(conn: Connection): Promise<Finding[]> {
  return [await checkStaleAttributeJson(conn), await checkInvalidAttributeMetadata(conn)];
}

async function checkStaleAttributeJson(conn: Connection): Promise<Finding> {
  const codesByProduct = new Map<string, Set<string>>();
  try {
    await forEachQueryRecord<AssignmentCodeRow>(
      conn,
      `SELECT vlocity_cmt__ObjectId__c, vlocity_cmt__AttributeId__r.vlocity_cmt__Code__c FROM vlocity_cmt__AttributeAssignment__c WHERE vlocity_cmt__ObjectType__c = 'Product2'`,
      (assignment) => {
        const objectId = assignment.vlocity_cmt__ObjectId__c;
        if (!isSalesforceId(objectId)) return;
        const codes = codesByProduct.get(objectId) ?? new Set<string>();
        const code = assignment.vlocity_cmt__AttributeId__r?.vlocity_cmt__Code__c;
        if (code) codes.add(code);
        codesByProduct.set(objectId, codes);
      }
    );
  } catch (error) {
    return {
      check: 'stale_attribute_json',
      status: 'fail',
      message: `Failed to check attribute JSON against attribute assignments: ${errorMessage(error)}`,
    };
  }
  const productIds = [...codesByProduct.keys()];
  if (productIds.length === 0) {
    return {
      check: 'stale_attribute_json',
      status: 'pass',
      message: 'No product attribute assignments to compare with attribute JSON',
    };
  }
  let products: ProductRow[];
  try {
    products = await queryProductsById(conn, productIds);
  } catch (error) {
    return {
      check: 'stale_attribute_json',
      status: 'fail',
      message: `Failed to read product attribute JSON: ${errorMessage(error)}`,
    };
  }
  const productsById = indexProducts(products);
  const affectedRecords = staleAttributeRecords(codesByProduct, productsById);
  const hasIssues = affectedRecords.length > 0;
  const message = hasIssues
    ? `Found ${affectedRecords.length} product(s) with empty or out-of-date attribute JSON. Run the EPC attribute JSON job`
    : 'Attribute JSON includes the attribute codes assigned to each product';
  return {
    check: 'stale_attribute_json',
    status: hasIssues ? 'fail' : 'pass',
    message,
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

function indexProducts(products: ProductRow[]): Map<string, ProductRow> {
  const productsById = new Map<string, ProductRow>();
  for (const product of products) {
    productsById.set(product.Id, product);
    if (product.Id.length === 18) productsById.set(product.Id.slice(0, 15), product);
  }
  return productsById;
}

function staleAttributeRecords(
  codesByProduct: Map<string, Set<string>>,
  productsById: Map<string, ProductRow>
): AffectedRecord[] {
  const affectedRecords: AffectedRecord[] = [];
  for (const [objectId, codes] of codesByProduct) {
    const product = productsById.get(objectId);
    if (!product) continue;
    const json = product.vlocity_cmt__JSONAttribute__c?.trim() ?? '';
    if (json === '') {
      affectedRecords.push({ id: product.Id, name: product.Name ?? undefined, issue: 'Empty attribute JSON' });
      continue;
    }
    const missing = [...codes].filter((code) => !json.includes(`"${code}"`));
    if (missing.length > 0) {
      affectedRecords.push({
        id: product.Id,
        name: product.Name ?? undefined,
        issue: `Missing attribute code ${missing.join(', ')}`,
      });
    }
  }
  return affectedRecords;
}

async function queryProductsById(conn: Connection, ids: string[]): Promise<ProductRow[]> {
  const soql = 'SELECT Id, Name, vlocity_cmt__JSONAttribute__c FROM Product2';
  if (ids.length > BULK_IN_LIST) {
    const wanted = new Set(ids);
    const products: ProductRow[] = [];
    await forEachQueryRecord<ProductRow>(conn, soql, (product) => {
      if (wanted.has(product.Id) || (product.Id.length === 18 && wanted.has(product.Id.slice(0, 15)))) {
        products.push(product);
      }
    });
    return products;
  }
  const idList = ids.map((id) => `'${escapeSoqlString(id)}'`).join(',');
  return executeQuery<ProductRow>(conn, `${soql} WHERE Id IN (${idList})`);
}

async function checkInvalidAttributeMetadata(conn: Connection): Promise<Finding> {
  const affectedRecords: AffectedRecord[] = [];
  try {
    await forEachQueryRecord<ProductRow>(
      conn,
      'SELECT Id, Name, vlocity_cmt__AttributeMetadata__c FROM Product2',
      (record) => {
        if (!isBlank(record.vlocity_cmt__AttributeMetadata__c) && !isJson(record.vlocity_cmt__AttributeMetadata__c)) {
          affectedRecords.push({ id: record.Id, name: record.Name ?? undefined });
        }
      }
    );
  } catch (error) {
    return {
      check: 'invalid_attribute_metadata_json',
      status: 'fail',
      message: `Failed to check attribute metadata JSON: ${errorMessage(error)}`,
    };
  }
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'invalid_attribute_metadata_json',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} product(s) whose attribute metadata is not valid JSON`
      : 'Attribute metadata is valid JSON',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

function isJson(value: string | null | undefined): boolean {
  if (!value) return false;
  try {
    JSON.parse(value);
    return true;
  } catch {
    return false;
  }
}
