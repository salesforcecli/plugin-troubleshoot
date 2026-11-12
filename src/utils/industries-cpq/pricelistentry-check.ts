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

type PriceListEntryRow = {
  Id: string;
  Name?: string | null;
  vlocity_cmt__ProductId__r?: { Name?: string | null } | null;
  vlocity_cmt__PriceListId__r?: { Name?: string | null } | null;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function checkPriceListEntryRecords(conn: Connection): Promise<Finding> {
  const soql = `SELECT Id, Name, vlocity_cmt__ProductId__r.Name, vlocity_cmt__PriceListId__r.Name FROM vlocity_cmt__PriceListEntry__c WHERE vlocity_cmt__IsActive__c = true AND vlocity_cmt__PricingElementId__c = NULL`;
  let records: PriceListEntryRow[];
  try {
    records = await executeQuery<PriceListEntryRow>(conn, soql);
  } catch (error) {
    return {
      check: 'price_list_entry_missing_pricing_element',
      status: 'fail',
      message: `Failed to check price list entries: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.Name ?? undefined,
    productName: record.vlocity_cmt__ProductId__r?.Name ?? 'Unknown',
    priceListName: record.vlocity_cmt__PriceListId__r?.Name ?? 'Unknown',
  }));
  const hasIssues = affectedRecords.length > 0;
  const message = hasIssues
    ? `Found ${affectedRecords.length} active price list entry(s) with no pricing element`
    : 'Active price list entries have a pricing element';
  return {
    check: 'price_list_entry_missing_pricing_element',
    status: hasIssues ? 'fail' : 'pass',
    message,
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

export async function checkPriceListEntryDisplayText(conn: Connection): Promise<Finding> {
  const soql = `SELECT Id, Name, vlocity_cmt__ProductId__r.Name, vlocity_cmt__PriceListId__r.Name FROM vlocity_cmt__PriceListEntry__c WHERE vlocity_cmt__IsActive__c = true AND vlocity_cmt__DisplayText__c = NULL`;
  let records: PriceListEntryRow[];
  try {
    records = await executeQuery<PriceListEntryRow>(conn, soql);
  } catch (error) {
    return {
      check: 'price_list_entry_missing_display_text',
      status: 'fail',
      message: `Failed to check price list entry display text: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.Name ?? undefined,
    productName: record.vlocity_cmt__ProductId__r?.Name ?? 'Unknown',
    priceListName: record.vlocity_cmt__PriceListId__r?.Name ?? 'Unknown',
  }));
  const hasIssues = affectedRecords.length > 0;
  const message = hasIssues
    ? `Found ${affectedRecords.length} active price list entry(s) with no Display Text`
    : 'Active price list entries have Display Text';
  return {
    check: 'price_list_entry_missing_display_text',
    status: hasIssues ? 'fail' : 'pass',
    message,
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}
