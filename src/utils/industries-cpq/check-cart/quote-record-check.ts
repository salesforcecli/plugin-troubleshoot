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
import { cartValidation, ValidationRef } from '../validation-risk.js';
import { AffectedRecord, Finding } from '../../../types/diagnostic-results.js';
import { GroupedCartChecks } from '../display-diagnostic.js';
import { escapeSoqlString, executeQuery } from '../salesforce-query.js';
import {
  checkActivePricebookEntries,
  checkActivePriceList,
  checkChildParentItem,
  checkLineItemAttributeCounts,
  checkLineNumberIntegrity,
  checkMissingPricingLogData,
  checkRootItemIntegrity,
  fetchLineItems,
  LineItemRecord,
  CartContext,
} from './industries-line-item-diagnostics.js';

const QUOTE_CONTEXT: CartContext = { cartType: 'Quote', cartIdField: 'QuoteId', lineItemObject: 'QuoteLineItem' };

const QUOTE_LINE_NUMBER = cartValidation('quote.line-number');
const QUOTE_ROOT = cartValidation('quote.root-item');
const QUOTE_PARENT = cartValidation('quote.parent-item');
const QUOTE_PRICING_LOG = cartValidation('quote.pricing-log');
const QUOTE_PRICE_LIST = cartValidation('quote.price-list');
const QUOTE_ATTRIBUTE_COUNT = cartValidation('quote.attribute-count');
const QUOTE_PRICEBOOK = cartValidation('quote.pricebook');
const QUOTE_ASSET_REFERENCE = cartValidation('quote.asset-reference');

type CheckedFindings = {
  findings: Finding[];
  validations: ValidationRef[];
};

type QuoteLineItem = {
  Id: string;
  Product2?: { Name: string };
};

/** Return the Error message, or the text of any other thrown value. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Run quote and quote line item checks for one quote. */
export async function checkQuoteRecords(quoteId: string, conn: OrgReader): Promise<GroupedCartChecks> {
  const ids = [quoteId];
  const priceList = await checkQuotePriceList(ids, conn);
  const attributeCounts = await checkQuoteAttributeCounts(ids, conn);
  const lineNumbers = await checkQuoteLineNumbers(ids, conn);
  const rootItems = await checkQuoteRootItems(ids, conn);
  const parentItems = await checkQuoteParentItems(ids, conn);
  const pricing = await checkQuotePricing(ids, conn);
  const assetReferences = await checkAssetReferences(quoteId, conn);
  return {
    cart: [
      { label: 'Quote', ...priceList },
      { label: 'Quote', ...attributeCounts },
    ],
    lineItems: [
      { label: 'QuoteLineItem', ...lineNumbers },
      { label: 'QuoteLineItem', ...rootItems },
      { label: 'QuoteLineItem', ...parentItems },
      { label: 'QuoteLineItem', ...pricing },
      { label: 'QuoteLineItem', ...assetReferences },
    ],
    assets: [],
  };
}

/** Load the quote's line items, or return a fail finding when the query throws. */
async function loadQuoteItems(quoteId: string, conn: OrgReader): Promise<LineItemRecord[] | Finding> {
  try {
    return await fetchLineItems(quoteId, QUOTE_CONTEXT, conn);
  } catch (error) {
    return {
      check: 'fetch_cart_context',
      status: 'error',
      message: `Failed to fetch cart context: ${errorMessage(error)}`,
    };
  }
}

/** Check that quote line numbers are populated, unique, and parented. */
async function checkQuoteLineNumbers(ids: string[], conn: OrgReader): Promise<CheckedFindings> {
  const groups = await Promise.all(
    ids.map(async (quoteId) => {
      const items = await loadQuoteItems(quoteId, conn);
      return [Array.isArray(items) ? checkLineNumberIntegrity(items) : items];
    })
  );
  return { findings: groups.flat(), validations: ids.map(() => QUOTE_LINE_NUMBER) };
}

/** Check RootItemId__c on quote lines that have a child line number. */
async function checkQuoteRootItems(ids: string[], conn: OrgReader): Promise<CheckedFindings> {
  const groups = await Promise.all(
    ids.map(async (quoteId) => {
      const items = await loadQuoteItems(quoteId, conn);
      return [Array.isArray(items) ? checkRootItemIntegrity(items, 'Quote') : items];
    })
  );
  return { findings: groups.flat(), validations: ids.map(() => QUOTE_ROOT) };
}

/** Check ParentItemId__c on quote lines that have a child line number. */
async function checkQuoteParentItems(ids: string[], conn: OrgReader): Promise<CheckedFindings> {
  return {
    findings: await Promise.all(ids.map((quoteId) => checkChildParentItem(quoteId, QUOTE_CONTEXT, conn))),
    validations: ids.map(() => QUOTE_PARENT),
  };
}

/** Count attributes on each quote line item. */
async function checkQuoteAttributeCounts(ids: string[], conn: OrgReader): Promise<CheckedFindings> {
  return {
    findings: await Promise.all(ids.map((quoteId) => checkLineItemAttributeCounts(quoteId, QUOTE_CONTEXT, conn))),
    validations: ids.map(() => QUOTE_ATTRIBUTE_COUNT),
  };
}

/** Check that the quote price list exists and is active. */
async function checkQuotePriceList(ids: string[], conn: OrgReader): Promise<CheckedFindings> {
  return {
    findings: await Promise.all(ids.map((quoteId) => checkActivePriceList(quoteId, 'Quote', conn))),
    validations: ids.map(() => QUOTE_PRICE_LIST),
  };
}

/** Check pricing log data and active pricebook entries on the quote lines. */
async function checkQuotePricing(ids: string[], conn: OrgReader): Promise<CheckedFindings> {
  const groups = await Promise.all(ids.map((quoteId) => priceFindingsForQuote(quoteId, conn)));
  return {
    findings: groups.flatMap((group) => group.findings),
    validations: groups.flatMap((group) => group.validations),
  };
}

/** Build the pricing-log and pricebook findings for one quote. */
async function priceFindingsForQuote(quoteId: string, conn: OrgReader): Promise<CheckedFindings> {
  const items = await loadQuoteItems(quoteId, conn);
  const validations = [QUOTE_PRICING_LOG, QUOTE_PRICEBOOK];
  if (!Array.isArray(items)) {
    return { findings: [items, items], validations };
  }
  return {
    findings: [checkMissingPricingLogData(items), await checkActivePricebookEntries(quoteId, 'Quote', items, conn)],
    validations,
  };
}

/** Check AssetReferenceId__c on QuoteLineItem. */
async function checkAssetReferences(quoteId: string, conn: OrgReader): Promise<CheckedFindings> {
  return { findings: [await checkQuoteLineItemAssetReferenceId(quoteId, conn)], validations: [QUOTE_ASSET_REFERENCE] };
}

/** Fail quote line items whose AssetReferenceId__c is blank. */
async function checkQuoteLineItemAssetReferenceId(quoteId: string, conn: OrgReader): Promise<Finding> {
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
      status: 'error',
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
