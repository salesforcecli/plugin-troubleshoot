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

import type { OrgReader } from '../org-reader.js';
import { AffectedRecord, Finding } from '../../../types/diagnostic-results.js';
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

/**
 * Return the Error message, or the text of any other thrown value.
 *
 * @param error Thrown value whose message is returned, or whose string form is used when it is not an Error
 *
 */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * True for a 15- or 18-character Salesforce id.
 *
 * @param value Candidate id accepted only when it is a 15- or 18-character alphanumeric Salesforce id
 *
 */
function isSalesforceId(value: string | null | undefined): value is string {
  return typeof value === 'string' && (/^[a-zA-Z0-9]{15}$/.test(value) || /^[a-zA-Z0-9]{18}$/.test(value));
}

/**
 * True when the value is missing or whitespace.
 *
 * @param value Attribute text treated as blank when it is missing or contains only whitespace
 *
 */
function isBlank(value: string | null | undefined): boolean {
  return !value?.trim();
}

/**
 * Check that assigned attribute codes are compiled into product JSON and that attribute metadata
 * parses.
 *
 * @param conn Org connection used for the stale attribute JSON and invalid metadata checks
 *
 */
export async function checkProductAttributeJson(conn: OrgReader): Promise<Finding[]> {
  return [await checkStaleAttributeJson(conn), await checkInvalidAttributeMetadata(conn)];
}

/**
 * Fail products whose assigned attribute codes are missing from both JSONAttribute__c and
 * AttributeMetadata__c.
 *
 * @param conn Org connection queried for attribute assignments and the product JSON those codes should appear in
 *
 */
async function checkStaleAttributeJson(conn: OrgReader): Promise<Finding> {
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
      status: 'error',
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
      status: 'error',
      message: `Failed to read product attribute JSON: ${errorMessage(error)}`,
    };
  }
  const productsById = indexProducts(products);
  const affectedRecords = staleAttributeRecords(codesByProduct, productsById);
  const hasIssues = affectedRecords.length > 0;
  const message = hasIssues
    ? `Found ${affectedRecords.length} product(s) whose JSONAttribute__c and AttributeMetadata__c are both empty or missing an assigned attribute code. Run the EPC attribute JSON job`
    : 'Assigned attribute codes are present in JSONAttribute__c or AttributeMetadata__c';
  return {
    check: 'stale_attribute_json',
    status: hasIssues ? 'fail' : 'pass',
    message,
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

/**
 * Index products by 18-character and 15-character id.
 *
 * @param products Product rows stored under the full id and the 15-character prefix when the id has 18 characters
 *
 */
function indexProducts(products: ProductRow[]): Map<string, ProductRow> {
  const productsById = new Map<string, ProductRow>();
  for (const product of products) {
    productsById.set(product.Id, product);
    if (product.Id.length === 18) productsById.set(product.Id.slice(0, 15), product);
  }
  return productsById;
}

/**
 * List products whose JSON is empty or missing an assigned attribute code.
 *
 * @param codesByProduct Assigned attribute codes keyed by product id, skipped when a product has no codes
 * @param productsById Products indexed by id, used to read JSONAttribute__c and AttributeMetadata__c
 *
 */
function staleAttributeRecords(
  codesByProduct: Map<string, Set<string>>,
  productsById: Map<string, ProductRow>
): AffectedRecord[] {
  const affectedRecords: AffectedRecord[] = [];
  for (const [objectId, codes] of codesByProduct) {
    if (codes.size === 0) continue;
    const product = productsById.get(objectId);
    if (!product) continue;
    const json = product.vlocity_cmt__JSONAttribute__c?.trim() ?? '';
    const metadata = product.vlocity_cmt__AttributeMetadata__c?.trim() ?? '';
    if (json === '' && metadata === '') {
      affectedRecords.push({
        id: product.Id,
        name: product.Name ?? undefined,
        issue: 'JSONAttribute__c and AttributeMetadata__c are both empty',
      });
      continue;
    }
    const missing = [...codes].filter((code) => !containsCode(json, code) && !containsCode(metadata, code));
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

/**
 * True when the JSON text contains the attribute code as a quoted string.
 *
 * @param value JSON or metadata text searched for the attribute code
 * @param code Attribute code that must appear as a double-quoted string inside value
 *
 */
function containsCode(value: string, code: string): boolean {
  return value.includes(`"${code}"`);
}

/**
 * Load product JSON for the given ids, scanning Product2 when the id list is too long for one IN
 * clause.
 *
 * @param conn Org connection that loads Product2 rows by IN list, or by a full scan when the id list is long
 * @param ids Product ids whose JSONAttribute__c and AttributeMetadata__c are loaded
 *
 */
async function queryProductsById(conn: OrgReader, ids: string[]): Promise<ProductRow[]> {
  const soql = 'SELECT Id, Name, vlocity_cmt__JSONAttribute__c, vlocity_cmt__AttributeMetadata__c FROM Product2';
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

/**
 * Fail products whose AttributeMetadata__c is not valid JSON.
 *
 * @param conn Org connection scanned for Product2 rows whose AttributeMetadata__c does not parse as JSON
 *
 */
async function checkInvalidAttributeMetadata(conn: OrgReader): Promise<Finding> {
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
      status: 'error',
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

/**
 * True when the text parses as JSON.
 *
 * @param value Attribute metadata text accepted only when JSON.parse succeeds
 *
 */
function isJson(value: string | null | undefined): boolean {
  if (!value) return false;
  try {
    JSON.parse(value);
    return true;
  } catch {
    return false;
  }
}
