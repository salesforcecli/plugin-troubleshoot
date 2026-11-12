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
import { AffectedRecord, Finding } from '../types/diagnostic-results.js';
import { escapeSoqlString, executeQuery, forEachQueryRecord, normalizeLineNumber } from './salesforce-query.js';

type ParentType = 'Order' | 'Quote' | 'Opportunity';

export type ParentContext = {
  parentType: ParentType;
  parentIdField: string;
  lineItemObject: string;
};

export type LineItemRecord = {
  Id: string;
  Product2Id?: string | null;
  Product2?: { Name: string };
  vlocity_cmt__LineNumber__c?: string | null;
  vlocity_cmt__RootItemId__c?: string | null;
  vlocity_cmt__PricingLogData__c?: string | null;
};

type ParentRecord = {
  Id: string;
  Pricebook2Id?: string | null;
  CurrencyIsoCode?: string | null;
};

type ActivePbe = {
  Product2Id?: string | null;
};

export function resolveParentContext(recordId: string, recordTypeFlag?: string): ParentContext | undefined {
  if (recordTypeFlag) {
    if (recordTypeFlag === 'order') {
      return { parentType: 'Order', parentIdField: 'OrderId', lineItemObject: 'OrderItem' };
    }
    if (recordTypeFlag === 'quote') {
      return { parentType: 'Quote', parentIdField: 'QuoteId', lineItemObject: 'QuoteLineItem' };
    }
    if (recordTypeFlag === 'opportunity') {
      return { parentType: 'Opportunity', parentIdField: 'OpportunityId', lineItemObject: 'OpportunityLineItem' };
    }
    return undefined;
  }

  if (recordId.startsWith('801')) {
    return { parentType: 'Order', parentIdField: 'OrderId', lineItemObject: 'OrderItem' };
  }
  if (recordId.startsWith('0Q0')) {
    return { parentType: 'Quote', parentIdField: 'QuoteId', lineItemObject: 'QuoteLineItem' };
  }
  if (recordId.startsWith('006')) {
    return { parentType: 'Opportunity', parentIdField: 'OpportunityId', lineItemObject: 'OpportunityLineItem' };
  }
  return undefined;
}

export async function fetchLineItems(
  parentId: string,
  context: ParentContext,
  conn: Connection
): Promise<LineItemRecord[]> {
  const escapedParentId = escapeSoqlString(parentId);
  const soql = `SELECT Id, Product2Id, Product2.Name, vlocity_cmt__LineNumber__c, vlocity_cmt__RootItemId__c, vlocity_cmt__PricingLogData__c
    FROM ${context.lineItemObject}
    WHERE ${context.parentIdField}='${escapedParentId}'`;
  return executeQuery<LineItemRecord>(conn, soql);
}

export function checkLineNumberIntegrity(items: LineItemRecord[]): Finding {
  const missing: AffectedRecord[] = [];
  const grouped = new Map<string, AffectedRecord[]>();

  for (const item of items) {
    const lineNumber = normalizeLineNumber(item.vlocity_cmt__LineNumber__c);
    if (lineNumber === '') {
      missing.push({ id: item.Id, productName: item.Product2?.Name ?? 'Unknown' });
      continue;
    }
    if (!grouped.has(lineNumber)) grouped.set(lineNumber, []);
    grouped.get(lineNumber)!.push({ id: item.Id, productName: item.Product2?.Name ?? 'Unknown', lineNumber });
  }

  const duplicates: AffectedRecord[] = [];
  for (const [, records] of grouped.entries()) {
    if (records.length > 1) duplicates.push(...records);
  }

  const orphanedChildren = orphanedLineNumbers(items, new Set(grouped.keys()));

  const hasIssues = missing.length > 0 || duplicates.length > 0 || orphanedChildren.length > 0;
  return {
    check: 'line_number_integrity',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${missing.length} missing, ${duplicates.length} duplicate, and ${orphanedChildren.length} orphaned line-number record(s)`
      : 'Line numbers are present and unique',
    affectedRecords: hasIssues ? [...missing, ...duplicates, ...orphanedChildren] : undefined,
    details: { totalLineItems: items.length },
  };
}

function orphanedLineNumbers(items: LineItemRecord[], lineNumbers: Set<string>): AffectedRecord[] {
  const orphanedChildren: AffectedRecord[] = [];
  for (const item of items) {
    const lineNumber = normalizeLineNumber(item.vlocity_cmt__LineNumber__c);
    if (lineNumber === '' || !lineNumber.includes('.')) continue;
    const parentLineNumber = lineNumber.slice(0, lineNumber.lastIndexOf('.'));
    if (parentLineNumber && !lineNumbers.has(parentLineNumber)) {
      orphanedChildren.push({
        id: item.Id,
        productName: item.Product2?.Name ?? 'Unknown',
        lineNumber,
        missingParentLineNumber: parentLineNumber,
      });
    }
  }
  return orphanedChildren;
}

export function checkRootItemIntegrity(items: LineItemRecord[], label: string): Finding {
  const affectedRecords: AffectedRecord[] = [];

  for (const item of items) {
    const lineNumber = normalizeLineNumber(item.vlocity_cmt__LineNumber__c);
    if (!lineNumber.includes('.')) continue;
    if (!item.vlocity_cmt__RootItemId__c) {
      affectedRecords.push({ id: item.Id, lineNumber, issue: 'Missing RootItemId' });
    }
  }

  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'root_item_integrity',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} ${label} line item(s) with root/parent linkage issues`
      : `All ${label} line items have valid root/parent linkage`,
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

export function checkMissingPricingLogData(items: LineItemRecord[], skip: boolean): Finding {
  if (skip) {
    return {
      check: 'pricing_log_data',
      status: 'warning',
      message: 'PricingLogData check skipped for this line-item object',
    };
  }
  const affectedRecords: AffectedRecord[] = items
    .filter((item) => item.vlocity_cmt__PricingLogData__c == null)
    .map((item) => ({ id: item.Id, productName: item.Product2?.Name ?? 'Unknown' }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'pricing_log_data',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} line item(s) with missing PricingLogData`
      : 'All line items have PricingLogData populated',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

export async function checkMissingActivePricebookEntry(
  parentId: string,
  parentType: ParentType,
  items: LineItemRecord[],
  conn: Connection
): Promise<Finding> {
  const productIds = [...new Set(items.map((item) => item.Product2Id).filter(Boolean) as string[])];
  if (productIds.length === 0) {
    return {
      check: 'active_pricebook_entry_presence',
      status: 'pass',
      message: 'No product line items found for active PricebookEntry check',
    };
  }
  const parentRecord = await fetchParentRecord(parentId, parentType, conn);
  if (!parentRecord?.Pricebook2Id) {
    return {
      check: 'active_pricebook_entry_presence',
      status: 'warning',
      message: `${parentType} has no Pricebook2Id; skipped active PricebookEntry check`,
    };
  }

  const formattedIds = productIds.map((id) => `'${escapeSoqlString(id)}'`).join(',');
  const escapedPricebook2Id = escapeSoqlString(parentRecord.Pricebook2Id);
  const currencyClause =
    parentRecord.CurrencyIsoCode && parentRecord.hasCurrencyIsoCodeField
      ? ` AND CurrencyIsoCode='${escapeSoqlString(parentRecord.CurrencyIsoCode)}'`
      : '';
  const activeEntries = await executeQuery<ActivePbe>(
    conn,
    `SELECT Product2Id
     FROM PricebookEntry
     WHERE Product2Id IN (${formattedIds})
       AND Pricebook2Id='${escapedPricebook2Id}'
       AND IsActive=true${currencyClause}`
  );
  const activeProductIds = new Set(activeEntries.map((entry) => entry.Product2Id).filter(Boolean));
  const missingActive: AffectedRecord[] = items
    .filter((item) => item.Product2Id && !activeProductIds.has(item.Product2Id))
    .map((item) => ({ id: item.Id, productId: item.Product2Id, productName: item.Product2?.Name ?? 'Unknown' }));
  const hasIssues = missingActive.length > 0;
  return {
    check: 'active_pricebook_entry_presence',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${missingActive.length} line item(s) with no active PricebookEntry in parent pricebook${
          parentRecord.hasCurrencyIsoCodeField ? '/currency' : ''
        }`
      : `All line item products have an active PricebookEntry in parent pricebook${
          parentRecord.hasCurrencyIsoCodeField ? '/currency' : ''
        }`,
    affectedRecords: hasIssues ? missingActive : undefined,
  };
}

export async function checkDuplicateActivePricebookEntry(
  parentId: string,
  parentType: ParentType,
  items: LineItemRecord[],
  conn: Connection
): Promise<Finding> {
  const productIds = [...new Set(items.map((item) => item.Product2Id).filter(Boolean) as string[])];
  if (productIds.length === 0) {
    return {
      check: 'duplicate_active_pricebook_entries',
      status: 'pass',
      message: 'No products found for duplicate active PricebookEntry check',
    };
  }

  const parentRecord = await fetchParentRecord(parentId, parentType, conn);
  if (!parentRecord?.Pricebook2Id) {
    return {
      check: 'duplicate_active_pricebook_entries',
      status: 'warning',
      message: `${parentType} has no Pricebook2Id; skipped duplicate active PricebookEntry check`,
    };
  }

  const formattedIds = productIds.map((id) => `'${escapeSoqlString(id)}'`).join(',');
  const escapedPricebook2Id = escapeSoqlString(parentRecord.Pricebook2Id);
  const currencyClause =
    parentRecord.CurrencyIsoCode && parentRecord.hasCurrencyIsoCodeField
      ? ` AND CurrencyIsoCode='${escapeSoqlString(parentRecord.CurrencyIsoCode)}'`
      : '';
  const counts = new Map<string, number>();
  await forEachQueryRecord<ActivePbe>(
    conn,
    `SELECT Product2Id
     FROM PricebookEntry
     WHERE Product2Id IN (${formattedIds})
       AND Pricebook2Id='${escapedPricebook2Id}'
       AND IsActive=true${currencyClause}`,
    (row) => {
      const productId = row.Product2Id ?? 'N/A';
      counts.set(productId, (counts.get(productId) ?? 0) + 1);
    }
  );

  const affectedRecords: AffectedRecord[] = [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([productId, activeEntryCount]) => ({
      id: productId,
      activeEntryCount,
    }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'duplicate_active_pricebook_entries',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} product(s) with duplicate active PricebookEntry records${
          parentRecord.hasCurrencyIsoCodeField ? ' in the same currency' : ''
        }`
      : 'No duplicate active PricebookEntry records found for line-item products',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

async function fetchParentRecord(
  parentId: string,
  parentType: ParentType,
  conn: Connection
): Promise<(ParentRecord & { hasCurrencyIsoCodeField: boolean }) | undefined> {
  const escapedParentId = escapeSoqlString(parentId);
  const describeResult = await conn.describe(parentType);
  const hasCurrencyIsoCodeField = describeResult.fields.some((field) => field.name === 'CurrencyIsoCode');
  const selectFields = hasCurrencyIsoCodeField ? 'Id, Pricebook2Id, CurrencyIsoCode' : 'Id, Pricebook2Id';
  const records = await executeQuery<ParentRecord>(
    conn,
    `SELECT ${selectFields} FROM ${parentType} WHERE Id='${escapedParentId}'`
  );
  const record = records[0];
  if (!record) return undefined;
  return { ...record, hasCurrencyIsoCodeField };
}
