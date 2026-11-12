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

type OverrideDefinition = {
  Id: string;
  Name: string;
  vlocity_cmt__ProductId__c?: string | null;
  vlocity_cmt__PromotionId__c?: string | null;
  vlocity_cmt__PromotionItemId__c?: string | null;
  vlocity_cmt__OverrideType__c?: string | null;
  vlocity_cmt__OverriddenProductChildItemId__c?: string | null;
  vlocity_cmt__OverridingProductChildItemId__c?: string | null;
  vlocity_cmt__OverriddenAttributeAssignmentId__c?: string | null;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function blank(value: string | null | undefined): string {
  return value ?? 'NULL';
}

async function queryOverrideDefinitions(
  soql: string,
  check: string,
  conn: Connection
): Promise<OverrideDefinition[] | Finding> {
  try {
    return await executeQuery<OverrideDefinition>(conn, soql);
  } catch (error) {
    return {
      check,
      status: 'fail',
      message: `Failed to check OverrideDefinition records: ${errorMessage(error)}`,
    };
  }
}

export async function checkOverrideDefinitionRecords(conn: Connection): Promise<Finding[]> {
  return [
    await checkOrphanedOverrideDefinitions(conn),
    await checkOverrideDefinitionBlankPromotionOrProduct(conn),
    await checkOverrideDefinitionTypeAndChildItems(conn),
  ];
}

async function checkOrphanedOverrideDefinitions(conn: Connection): Promise<Finding> {
  const check = 'orphaned_override_definitions';
  const soql = `SELECT Id, Name, vlocity_cmt__ProductId__c, vlocity_cmt__PromotionId__c, vlocity_cmt__OverriddenProductChildItemId__c, vlocity_cmt__OverridingProductChildItemId__c FROM vlocity_cmt__OverrideDefinition__c WHERE (vlocity_cmt__ProductId__c = NULL AND vlocity_cmt__PromotionId__c = NULL) OR (vlocity_cmt__OverriddenProductChildItemId__c = NULL AND vlocity_cmt__OverridingProductChildItemId__c != NULL)`;
  const records = await queryOverrideDefinitions(soql, check, conn);
  if (!Array.isArray(records)) return records;
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.Name,
    productId: blank(record.vlocity_cmt__ProductId__c),
    promotionId: blank(record.vlocity_cmt__PromotionId__c),
    overriddenProductChildItemId: blank(record.vlocity_cmt__OverriddenProductChildItemId__c),
    overridingProductChildItemId: blank(record.vlocity_cmt__OverridingProductChildItemId__c),
  }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check,
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} OverrideDefinition record(s) with no product and promotion, or a replacement child item and no original`
      : 'No orphaned or stale OverrideDefinition records found',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

async function checkOverrideDefinitionBlankPromotionOrProduct(conn: Connection): Promise<Finding> {
  const check = 'override_definition_blank_promotion_or_product';
  const soql = `SELECT Id, Name, vlocity_cmt__PromotionId__c, vlocity_cmt__PromotionItemId__c, vlocity_cmt__ProductId__c, vlocity_cmt__OverriddenAttributeAssignmentId__c FROM vlocity_cmt__OverrideDefinition__c WHERE vlocity_cmt__PromotionItemId__c = NULL OR vlocity_cmt__ProductId__c = NULL`;
  const records = await queryOverrideDefinitions(soql, check, conn);
  if (!Array.isArray(records)) return records;
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.Name,
    promotionId: blank(record.vlocity_cmt__PromotionId__c),
    promotionItemId: blank(record.vlocity_cmt__PromotionItemId__c),
    productId: blank(record.vlocity_cmt__ProductId__c),
    overriddenAttributeAssignmentId: blank(record.vlocity_cmt__OverriddenAttributeAssignmentId__c),
  }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check,
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} OverrideDefinition record(s) with a blank promotion item or product`
      : 'No OverrideDefinition records have a blank promotion item or product',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

async function checkOverrideDefinitionTypeAndChildItems(conn: Connection): Promise<Finding> {
  const check = 'override_definition_type_and_child_items';
  const soql = `SELECT Id, Name, vlocity_cmt__ProductId__c, vlocity_cmt__PromotionId__c, vlocity_cmt__OverrideType__c, vlocity_cmt__OverriddenProductChildItemId__c, vlocity_cmt__OverridingProductChildItemId__c FROM vlocity_cmt__OverrideDefinition__c WHERE vlocity_cmt__OverrideType__c = NULL OR (vlocity_cmt__ProductId__c = NULL AND vlocity_cmt__PromotionId__c = NULL) OR (vlocity_cmt__OverrideType__c = 'Product Child Item' AND (vlocity_cmt__OverriddenProductChildItemId__c = NULL OR vlocity_cmt__OverridingProductChildItemId__c = NULL))`;
  const records = await queryOverrideDefinitions(soql, check, conn);
  if (!Array.isArray(records)) return records;
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.Name,
    productId: blank(record.vlocity_cmt__ProductId__c),
    promotionId: blank(record.vlocity_cmt__PromotionId__c),
    overrideType: blank(record.vlocity_cmt__OverrideType__c),
    overriddenProductChildItemId: blank(record.vlocity_cmt__OverriddenProductChildItemId__c),
    overridingProductChildItemId: blank(record.vlocity_cmt__OverridingProductChildItemId__c),
  }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check,
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} OverrideDefinition record(s) with no override type, no product and promotion, or an incomplete Product Child Item override`
      : 'Override definitions have a type, and Product Child Item overrides reference both child items',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}
