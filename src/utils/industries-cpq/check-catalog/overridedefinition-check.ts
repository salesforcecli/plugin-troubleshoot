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

const OVERRIDE_PAIRS = [
  [
    'vlocity_cmt__OverriddenAttributeAssignmentCategoryId__c',
    'vlocity_cmt__OverridingAttributeAssignmentCategoryId__c',
  ],
  ['vlocity_cmt__OverriddenAttributeAssignmentId__c', 'vlocity_cmt__OverridingAttributeAssignmentId__c'],
  ['vlocity_cmt__OverriddenPriceListEntryId__c', 'vlocity_cmt__OverridingPriceListEntryId__c'],
  ['vlocity_cmt__OverriddenProductChildItemId__c', 'vlocity_cmt__OverridingProductChildItemId__c'],
  ['vlocity_cmt__OverriddenProductRelationshipId__c', 'vlocity_cmt__OverridingProductRelationshipId__c'],
  ['vlocity_cmt__OverriddenOfferPricingComponentId__c', 'vlocity_cmt__OverridingOfferPricingComponentId__c'],
  ['vlocity_cmt__OverriddenPricingElementId__c', 'vlocity_cmt__OverridingPricingElementId__c'],
] as const;

type OverridePairField = (typeof OVERRIDE_PAIRS)[number][number];

const OVERRIDE_PAIR_FIELDS = OVERRIDE_PAIRS.flat();

type OverrideDefinition = {
  Id: string;
  vlocity_cmt__ProductId__c?: string | null;
  vlocity_cmt__PromotionId__c?: string | null;
  vlocity_cmt__OverrideType__c?: string | null;
} & Partial<Record<OverridePairField, string | null>>;

const OVERRIDE_DEFINITION_SOQL = `SELECT CreatedDate, Id, vlocity_cmt__ProductId__c, vlocity_cmt__PromotionId__c, vlocity_cmt__OverrideType__c, ${OVERRIDE_PAIR_FIELDS.join(
  ', '
)} FROM vlocity_cmt__OverrideDefinition__c ORDER BY CreatedDate DESC`;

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
 * @param value Text treated as blank when it is missing or contains only whitespace
 *
 */
function isBlank(value: string | null | undefined): boolean {
  return !value?.trim();
}

/**
 * Return the value, or NULL when it is blank, for finding details.
 *
 * @param value Text copied into finding details, replaced with NULL when it is missing or whitespace
 *
 */
function blank(value: string | null | undefined): string {
  return isBlank(value) ? 'NULL' : (value as string);
}

/**
 * True when both sides of at least one Overridden and Overriding field pair are populated.
 *
 * @param record Override definition whose Overridden and Overriding field pairs are tested for a complete pair
 *
 */
function hasCompleteOverridePair(record: OverrideDefinition): boolean {
  return OVERRIDE_PAIRS.some(
    ([overridden, overriding]) => !isBlank(record[overridden]) && !isBlank(record[overriding])
  );
}

/**
 * Load override definitions once and check the product, the type, and the override pairs.
 *
 * @param conn Org connection queried once for every OverrideDefinition record
 *
 */
export async function checkOverrideDefinitionRecords(conn: OrgReader): Promise<Finding[]> {
  let records: OverrideDefinition[];
  try {
    records = await executeQuery<OverrideDefinition>(conn, OVERRIDE_DEFINITION_SOQL);
  } catch (error) {
    const message = `Failed to check OverrideDefinition records: ${errorMessage(error)}`;
    return [
      { check: 'override_definition_product_and_type', status: 'error', message },
      { check: 'override_definition_override_pair', status: 'error', message },
    ];
  }
  return [checkProductAndOverrideType(records), checkOverridePair(records)];
}

/**
 * Fail records with a blank ProductId__c or OverrideType__c.
 *
 * @param records Override definitions already loaded, filtered for a blank product id or override type
 *
 */
function checkProductAndOverrideType(records: OverrideDefinition[]): Finding {
  const affectedRecords: AffectedRecord[] = records
    .filter((record) => isBlank(record.vlocity_cmt__ProductId__c) || isBlank(record.vlocity_cmt__OverrideType__c))
    .map((record) => ({
      id: record.Id,
      productId: blank(record.vlocity_cmt__ProductId__c),
      overrideType: blank(record.vlocity_cmt__OverrideType__c),
    }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'override_definition_product_and_type',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} OverrideDefinition record(s) with a blank ProductId__c or OverrideType__c`
      : 'OverrideDefinition records have ProductId__c and OverrideType__c populated',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

/**
 * Fail records that do not have one complete Overridden and Overriding pair.
 *
 * @param records Override definitions already loaded, filtered for a missing Overridden and Overriding pair
 *
 */
function checkOverridePair(records: OverrideDefinition[]): Finding {
  const affectedRecords: AffectedRecord[] = records
    .filter((record) => !hasCompleteOverridePair(record))
    .map((record) => ({
      id: record.Id,
      productId: blank(record.vlocity_cmt__ProductId__c),
      issue: 'No complete Overridden and Overriding pair',
    }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'override_definition_override_pair',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} OverrideDefinition record(s) with no complete Overridden and Overriding pair`
      : 'Each OverrideDefinition record has a complete Overridden and Overriding pair',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}
