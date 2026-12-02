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
import { executeQuery } from '../salesforce-query.js';

const MODIFY_ATTRIBUTES = 'Modify Attributes';

const PRODUCT_RELATIONSHIP_SOQL = `SELECT Id, vlocity_cmt__RelationshipType__c, vlocity_cmt__Product2Id__c, vlocity_cmt__ProductGroupKey__c, vlocity_cmt__RelatedProductId__c, vlocity_cmt__RelatedProductGroupKey__c FROM vlocity_cmt__ProductRelationship__c`;

type ProductRelationshipRow = {
  Id: string;
  vlocity_cmt__RelationshipType__c?: string | null;
  vlocity_cmt__Product2Id__c?: string | null;
  vlocity_cmt__ProductGroupKey__c?: string | null;
  vlocity_cmt__RelatedProductId__c?: string | null;
  vlocity_cmt__RelatedProductGroupKey__c?: string | null;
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
 * True when the value is missing or whitespace.
 *
 * @param value Relationship field treated as blank when it is missing or contains only whitespace
 *
 */
function isBlank(value: string | null | undefined): boolean {
  return !value?.trim();
}

/**
 * Return the value, or NULL when it is blank, for finding details.
 *
 * @param value Relationship field copied into the finding issue text, or NULL when it is missing or whitespace
 *
 */
function shown(value: string | null | undefined): string {
  return isBlank(value) ? 'NULL' : value ?? 'NULL';
}

/**
 * True when the relationship type is Modify Attributes.
 *
 * @param value Relationship type compared, ignoring case and surrounding whitespace, with Modify Attributes
 *
 */
function isModifyAttributes(value: string | null | undefined): boolean {
  return value?.trim().toLowerCase() === MODIFY_ATTRIBUTES.toLowerCase();
}

/**
 * Check relationship type, related product, and the product reference on each relationship.
 *
 * @param conn Org connection queried once for every ProductRelationship record
 *
 */
export async function checkProductRelationshipRecords(conn: OrgReader): Promise<Finding[]> {
  let records: ProductRelationshipRow[];
  try {
    records = await executeQuery<ProductRelationshipRow>(conn, PRODUCT_RELATIONSHIP_SOQL);
  } catch (error) {
    const message = `Failed to check product relationship integrity: ${errorMessage(error)}`;
    return [
      { check: 'product_relationship_type_and_related_product', status: 'error', message },
      { check: 'product_relationship_product', status: 'error', message },
    ];
  }
  return [checkRelationshipTypeAndRelatedProduct(records), checkProductReference(records)];
}

/**
 * Fail a blank relationship type. Other types also need a related product and related product group
 * key.
 *
 * @param records Product relationships already loaded, flagged when the type or related product fields are blank
 *
 */
function checkRelationshipTypeAndRelatedProduct(records: ProductRelationshipRow[]): Finding {
  const affectedRecords: AffectedRecord[] = records.flatMap((record) => {
    const issues: string[] = [];
    if (isBlank(record.vlocity_cmt__RelationshipType__c)) issues.push('RelationshipType__c is null');
    if (!isModifyAttributes(record.vlocity_cmt__RelationshipType__c)) {
      if (isBlank(record.vlocity_cmt__RelatedProductId__c)) issues.push('RelatedProductId__c is null');
      if (isBlank(record.vlocity_cmt__RelatedProductGroupKey__c)) issues.push('RelatedProductGroupKey__c is null');
    }
    if (issues.length === 0) return [];
    return [
      {
        id: record.Id,
        issue: `RelationshipType__c=${shown(record.vlocity_cmt__RelationshipType__c)}; ${issues.join('; ')}`,
      },
    ];
  });
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'product_relationship_type_and_related_product',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} product relationship(s) with a blank RelationshipType__c, or a blank related product or related product group key`
      : 'Product relationships have a relationship type, and a related product and related product group key unless the type is Modify Attributes',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

/**
 * Fail relationships with a blank Product2Id__c or ProductGroupKey__c.
 *
 * @param records Product relationships already loaded, flagged when the product id or product group key is blank
 *
 */
function checkProductReference(records: ProductRelationshipRow[]): Finding {
  const affectedRecords: AffectedRecord[] = records.flatMap((record) => {
    const issues: string[] = [];
    if (isBlank(record.vlocity_cmt__Product2Id__c)) issues.push('Product2Id__c is null');
    if (isBlank(record.vlocity_cmt__ProductGroupKey__c)) issues.push('ProductGroupKey__c is null');
    if (issues.length === 0) return [];
    return [{ id: record.Id, issue: issues.join('; ') }];
  });
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'product_relationship_product',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} product relationship(s) with a blank Product2Id__c or ProductGroupKey__c`
      : 'Product relationships have Product2Id__c and ProductGroupKey__c populated',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}
