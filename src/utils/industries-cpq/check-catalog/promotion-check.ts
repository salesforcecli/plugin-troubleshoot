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

type PromotionItemRow = {
  Id: string;
  Name?: string | null;
  vlocity_cmt__PromotionId__c?: string | null;
  vlocity_cmt__PromotionId__r?: { Name?: string | null } | null;
  vlocity_cmt__ProductId__r?: { Name?: string | null } | null;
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
 * Fail items of active promotions whose ProductHierarchyPath__c is blank.
 *
 * @param conn Org connection queried for active promotion items with a blank product hierarchy path
 *
 */
export async function checkPromotionRecords(conn: OrgReader): Promise<Finding> {
  const soql = `SELECT Id, Name, vlocity_cmt__PromotionId__c, vlocity_cmt__PromotionId__r.Name, vlocity_cmt__ProductId__r.Name, vlocity_cmt__ProductHierarchyPath__c FROM vlocity_cmt__PromotionItem__c WHERE vlocity_cmt__ProductHierarchyPath__c = NULL AND vlocity_cmt__PromotionId__r.vlocity_cmt__IsActive__c = true`;
  let records: PromotionItemRow[];
  try {
    records = await executeQuery<PromotionItemRow>(conn, soql);
  } catch (error) {
    return {
      check: 'promotion_item_hierarchy_path',
      status: 'error',
      message: `Failed to check promotion item hierarchy paths: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.Name ?? undefined,
    promotionId: record.vlocity_cmt__PromotionId__c ?? undefined,
    productName: record.vlocity_cmt__ProductId__r?.Name ?? 'Unknown',
  }));
  const hasIssues = affectedRecords.length > 0;
  const message = hasIssues
    ? `Found ${affectedRecords.length} item(s) of active promotions with no product hierarchy path`
    : 'Items of active promotions have a product hierarchy path';
  return {
    check: 'promotion_item_hierarchy_path',
    status: hasIssues ? 'fail' : 'pass',
    message,
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}
