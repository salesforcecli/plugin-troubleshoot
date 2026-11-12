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
import { executeQuery } from '../salesforce-query.js';

type ProductRelationshipRow = {
  Id: string;
  Name?: string | null;
  vlocity_cmt__Product2Id__c?: string | null;
  vlocity_cmt__RelatedProductId__c?: string | null;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function checkProductRelationshipRecords(conn: Connection): Promise<Finding[]> {
  return [await checkMissingRelationshipProducts(conn), await checkRelationshipSellingEndDates(conn)];
}

async function checkMissingRelationshipProducts(conn: Connection): Promise<Finding> {
  const soql = `SELECT Id, Name, vlocity_cmt__Product2Id__c, vlocity_cmt__RelatedProductId__c FROM vlocity_cmt__ProductRelationship__c WHERE vlocity_cmt__Product2Id__c = NULL OR vlocity_cmt__RelatedProductId__c = NULL`;
  let records: ProductRelationshipRow[];
  try {
    records = await executeQuery<ProductRelationshipRow>(conn, soql);
  } catch (error) {
    return {
      check: 'product_relationship_missing_product',
      status: 'fail',
      message: `Failed to check product relationship integrity: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.Name ?? undefined,
    productId: record.vlocity_cmt__Product2Id__c ?? 'NULL',
    relatedProductId: record.vlocity_cmt__RelatedProductId__c ?? 'NULL',
  }));
  const hasIssues = affectedRecords.length > 0;
  const message = hasIssues
    ? `Found ${affectedRecords.length} product relationship(s) with a missing product or related product`
    : 'Product relationships have both a product and a related product';
  return {
    check: 'product_relationship_missing_product',
    status: hasIssues ? 'fail' : 'pass',
    message,
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

type RelationshipProductRow = {
  Id: string;
  vlocity_cmt__Product2Id__c?: string | null;
  vlocity_cmt__RelatedProductId__c?: string | null;
  vlocity_cmt__Product2Id__r?: { Name?: string | null; vlocity_cmt__SellingEndDate__c?: string | null } | null;
  vlocity_cmt__RelatedProductId__r?: { Name?: string | null; vlocity_cmt__SellingEndDate__c?: string | null } | null;
};

async function checkRelationshipSellingEndDates(conn: Connection): Promise<Finding> {
  let productRows: RelationshipProductRow[];
  let relatedRows: RelationshipProductRow[];
  try {
    [productRows, relatedRows] = await Promise.all([
      executeQuery<RelationshipProductRow>(
        conn,
        `SELECT Id, vlocity_cmt__Product2Id__c, vlocity_cmt__Product2Id__r.Name, vlocity_cmt__Product2Id__r.vlocity_cmt__SellingEndDate__c FROM vlocity_cmt__ProductRelationship__c WHERE vlocity_cmt__Product2Id__r.IsActive = true AND vlocity_cmt__Product2Id__r.vlocity_cmt__SellingEndDate__c < TODAY`
      ),
      executeQuery<RelationshipProductRow>(
        conn,
        `SELECT Id, vlocity_cmt__RelatedProductId__c, vlocity_cmt__RelatedProductId__r.Name, vlocity_cmt__RelatedProductId__r.vlocity_cmt__SellingEndDate__c FROM vlocity_cmt__ProductRelationship__c WHERE vlocity_cmt__RelatedProductId__r.IsActive = true AND vlocity_cmt__RelatedProductId__r.vlocity_cmt__SellingEndDate__c < TODAY`
      ),
    ]);
  } catch (error) {
    return {
      check: 'product_relationship_selling_end_date',
      status: 'fail',
      message: `Failed to check selling end dates on product relationship products: ${errorMessage(error)}`,
    };
  }
  const affectedRecords = uniqueExpiredProducts(productRows, relatedRows);
  const hasIssues = affectedRecords.length > 0;
  const message = hasIssues
    ? `Found ${affectedRecords.length} active product(s) on product relationships whose selling end date is in the past`
    : 'Active products and related products on product relationships do not have a selling end date in the past';
  return {
    check: 'product_relationship_selling_end_date',
    status: hasIssues ? 'fail' : 'pass',
    message,
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

function uniqueExpiredProducts(
  productRows: RelationshipProductRow[],
  relatedRows: RelationshipProductRow[]
): AffectedRecord[] {
  const products = new Map<string, AffectedRecord>();
  for (const row of productRows) {
    const id = row.vlocity_cmt__Product2Id__c;
    if (!id || products.has(id)) continue;
    products.set(id, {
      id,
      name: row.vlocity_cmt__Product2Id__r?.Name ?? undefined,
      sellingEndDate: row.vlocity_cmt__Product2Id__r?.vlocity_cmt__SellingEndDate__c ?? 'N/A',
    });
  }
  for (const row of relatedRows) {
    const id = row.vlocity_cmt__RelatedProductId__c;
    if (!id || products.has(id)) continue;
    products.set(id, {
      id,
      name: row.vlocity_cmt__RelatedProductId__r?.Name ?? undefined,
      sellingEndDate: row.vlocity_cmt__RelatedProductId__r?.vlocity_cmt__SellingEndDate__c ?? 'N/A',
    });
  }
  return [...products.values()];
}
