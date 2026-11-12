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
import { CatalogCheck } from '../display-diagnostic.js';
import {
  checkDuplicateActivePricebookEntry,
  checkLineNumberIntegrity,
  checkMissingActivePricebookEntry,
  checkMissingPricingLogData,
  checkRootItemIntegrity,
  fetchLineItems,
  LineItemRecord,
  ParentContext,
} from '../industries-line-item-diagnostics.js';
import { escapeSoqlString, executeQuery } from '../salesforce-query.js';

const QUOTE_CONTEXT: ParentContext = { parentType: 'Quote', parentIdField: 'QuoteId', lineItemObject: 'QuoteLineItem' };

type QuoteLineItem = {
  Id: string;
  Product2?: { Name: string };
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function missingQuote(check: string, subject: string): Finding {
  return {
    check,
    status: 'warning',
    message: `Pass --cart-id or a quote --record-id to check ${subject}`,
  };
}

type QuoteRecordInput = {
  quoteId?: string;
  cartId?: string;
  recordId?: string;
  parentContext?: ParentContext;
};

function quoteCartIds(input: QuoteRecordInput): string[] {
  const ids: string[] = [];
  if (input.cartId) ids.push(input.cartId);
  if (input.parentContext?.parentType === 'Quote' && input.recordId && !ids.includes(input.recordId)) {
    ids.push(input.recordId);
  }
  return ids;
}

export async function checkQuoteRecords(input: QuoteRecordInput, conn: Connection): Promise<CatalogCheck[]> {
  const ids = quoteCartIds(input);
  return [
    { label: 'Check QuoteLineItem records for LineNumber__c', findings: await checkQuoteLineNumbers(ids, conn) },
    { label: 'Check QuoteLineItem records for RootItemId__c', findings: await checkQuoteRootItems(ids, conn) },
    {
      label: 'Check QuoteLineItem records for PricingLogData__c and PricebookEntry',
      findings: await checkQuotePricing(ids, conn),
    },
    {
      label: 'Check QuoteLineItem records for AssetReferenceId__c',
      findings: await checkAssetReferences(input.quoteId, conn),
    },
  ];
}

async function loadQuoteItems(quoteId: string, conn: Connection): Promise<LineItemRecord[] | Finding> {
  try {
    return await fetchLineItems(quoteId, QUOTE_CONTEXT, conn);
  } catch (error) {
    return {
      check: 'fetch_cart_context',
      status: 'fail',
      message: `Failed to fetch cart context: ${errorMessage(error)}`,
    };
  }
}

async function checkQuoteLineNumbers(ids: string[], conn: Connection): Promise<Finding[]> {
  if (ids.length === 0) return [missingQuote('quote_line_number_integrity', 'quote line numbers')];
  const groups = await Promise.all(
    ids.map(async (quoteId) => {
      const items = await loadQuoteItems(quoteId, conn);
      return [Array.isArray(items) ? checkLineNumberIntegrity(items) : items];
    })
  );
  return groups.flat();
}

async function checkQuoteRootItems(ids: string[], conn: Connection): Promise<Finding[]> {
  if (ids.length === 0) return [missingQuote('quote_root_item_integrity', 'quote root and parent items')];
  const groups = await Promise.all(
    ids.map(async (quoteId) => {
      const items = await loadQuoteItems(quoteId, conn);
      return [Array.isArray(items) ? checkRootItemIntegrity(items, 'Quote') : items];
    })
  );
  return groups.flat();
}

async function checkQuotePricing(ids: string[], conn: Connection): Promise<Finding[]> {
  if (ids.length === 0) return [missingQuote('quote_pricing_integrity', 'quote pricing')];
  const groups = await Promise.all(ids.map((quoteId) => priceFindingsForQuote(quoteId, conn)));
  return groups.flat();
}

async function priceFindingsForQuote(quoteId: string, conn: Connection): Promise<Finding[]> {
  const items = await loadQuoteItems(quoteId, conn);
  if (!Array.isArray(items)) return [items];
  return [
    checkMissingPricingLogData(items, false),
    await checkMissingActivePricebookEntry(quoteId, 'Quote', items, conn),
    await checkDuplicateActivePricebookEntry(quoteId, 'Quote', items, conn),
  ];
}

async function checkAssetReferences(quoteId: string | undefined, conn: Connection): Promise<Finding[]> {
  if (!quoteId) {
    return [
      {
        check: 'quote_line_item_asset_reference_integrity',
        status: 'warning',
        message: 'Pass --quote-id to check quote line asset references',
      },
    ];
  }
  return [await checkQuoteLineItemAssetReferenceId(quoteId, conn)];
}

async function objectHasField(conn: Connection, objectName: string, fieldName: string): Promise<boolean> {
  try {
    const describeResult = await conn.describe(objectName);
    return describeResult.fields.some((field) => field.name === fieldName);
  } catch {
    return false;
  }
}

async function checkQuoteLineItemAssetReferenceId(quoteId: string, conn: Connection): Promise<Finding> {
  const hasField = await objectHasField(conn, 'QuoteLineItem', 'vlocity_cmt__AssetReferenceId__c');
  if (!hasField) {
    return {
      check: 'quote_line_item_asset_reference_integrity',
      status: 'warning',
      message:
        'vlocity_cmt__AssetReferenceId__c not found on QuoteLineItem in this org; skipped null asset reference check',
    };
  }
  const escapedQuoteId = escapeSoqlString(quoteId);
  let records: QuoteLineItem[];
  try {
    records = await executeQuery<QuoteLineItem>(
      conn,
      `SELECT Id, Product2.Name, vlocity_cmt__AssetReferenceId__c FROM QuoteLineItem WHERE QuoteId='${escapedQuoteId}' AND vlocity_cmt__AssetReferenceId__c = NULL`
    );
  } catch (error) {
    return {
      check: 'quote_line_item_asset_reference_integrity',
      status: 'fail',
      message: `Failed to check null AssetReferenceId on QuoteLineItem: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    productName: record.Product2?.Name ?? 'Unknown',
  }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'quote_line_item_asset_reference_integrity',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} QuoteLineItem record(s) with null AssetReferenceId`
      : 'All QuoteLineItems have AssetReferenceId populated',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}
