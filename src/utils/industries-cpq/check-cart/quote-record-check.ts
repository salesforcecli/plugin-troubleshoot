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

const QUOTE_LINE_NUMBER =
  'Check that LineNumber__c is populated and unique on QuoteLineItem records, and a child line number has a parent line number';
const QUOTE_ROOT = 'Check that RootItemId__c is populated on QuoteLineItem records with a child LineNumber__c';
const QUOTE_PARENT = 'Check that ParentItemId__c is populated on QuoteLineItem records with a child LineNumber__c';
const QUOTE_PRICING_LOG = 'Check that PricingLogData__c is populated on QuoteLineItem records';
const QUOTE_PRICE_LIST = 'Check that PriceListId__c on the Quote references an active PriceList__c';
const QUOTE_ATTRIBUTE_COUNT =
  'Count QuoteLineItem records and the attributes on each record from AttributeSelectedValues__c, or from JSONAttribute__c when AttributeSelectedValues__c is blank';
const QUOTE_PRICEBOOK =
  'Check that exactly one active PricebookEntry exists for the QuoteLineItem Product2Id, the Quote Pricebook2Id, and CurrencyIsoCode';
const QUOTE_ASSET_REFERENCE = 'Check that AssetReferenceId__c is populated on QuoteLineItem records';

type CheckedFindings = {
  findings: Finding[];
  validations: string[];
};

type QuoteLineItem = {
  Id: string;
  Product2?: { Name: string };
};

/** Return the Error message, or the text of any other thrown value. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Warn that the check needs a Quote id. */
function missingQuote(check: string, subject: string): Finding {
  return {
    check,
    status: 'warning',
    message: `Pass a Quote id as --cart-id to check ${subject}`,
  };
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
  if (ids.length === 0) {
    return {
      findings: [missingQuote('quote_line_number_integrity', 'quote line numbers')],
      validations: [QUOTE_LINE_NUMBER],
    };
  }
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
  if (ids.length === 0) {
    return {
      findings: [missingQuote('quote_root_item_integrity', 'quote root and parent items')],
      validations: [QUOTE_ROOT],
    };
  }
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
  if (ids.length === 0) {
    return {
      findings: [missingQuote('parent_item_integrity', 'quote parent items')],
      validations: [QUOTE_PARENT],
    };
  }
  return {
    findings: await Promise.all(ids.map((quoteId) => checkChildParentItem(quoteId, QUOTE_CONTEXT, conn))),
    validations: ids.map(() => QUOTE_PARENT),
  };
}

/** Count attributes on each quote line item. */
async function checkQuoteAttributeCounts(ids: string[], conn: OrgReader): Promise<CheckedFindings> {
  if (ids.length === 0) {
    return {
      findings: [missingQuote('line_item_attribute_count', 'quote line item attributes')],
      validations: [QUOTE_ATTRIBUTE_COUNT],
    };
  }
  return {
    findings: await Promise.all(ids.map((quoteId) => checkLineItemAttributeCounts(quoteId, QUOTE_CONTEXT, conn))),
    validations: ids.map(() => QUOTE_ATTRIBUTE_COUNT),
  };
}

/** Check that the quote price list exists and is active. */
async function checkQuotePriceList(ids: string[], conn: OrgReader): Promise<CheckedFindings> {
  if (ids.length === 0) {
    return {
      findings: [missingQuote('active_price_list', 'the quote price list')],
      validations: [QUOTE_PRICE_LIST],
    };
  }
  return {
    findings: await Promise.all(ids.map((quoteId) => checkActivePriceList(quoteId, 'Quote', conn))),
    validations: ids.map(() => QUOTE_PRICE_LIST),
  };
}

/** Check pricing log data and active pricebook entries on the quote lines. */
async function checkQuotePricing(ids: string[], conn: OrgReader): Promise<CheckedFindings> {
  if (ids.length === 0) {
    const skipped = missingQuote('quote_pricing_integrity', 'quote pricing');
    return {
      findings: [skipped],
      validations: [QUOTE_PRICING_LOG, QUOTE_PRICEBOOK],
    };
  }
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
    findings: [
      checkMissingPricingLogData(items, false),
      await checkActivePricebookEntries(quoteId, 'Quote', items, conn),
    ],
    validations,
  };
}

/** Check AssetReferenceId__c when that field exists on QuoteLineItem. */
async function checkAssetReferences(quoteId: string, conn: OrgReader): Promise<CheckedFindings> {
  return { findings: [await checkQuoteLineItemAssetReferenceId(quoteId, conn)], validations: [QUOTE_ASSET_REFERENCE] };
}

/** True when the described object includes the field. */
async function objectHasField(conn: OrgReader, objectName: string, fieldName: string): Promise<boolean> {
  try {
    const describeResult = await conn.describe(objectName);
    return describeResult.fields.some((field) => field.name === fieldName);
  } catch {
    return false;
  }
}

/** Fail quote line items whose AssetReferenceId__c is blank. */
async function checkQuoteLineItemAssetReferenceId(quoteId: string, conn: OrgReader): Promise<Finding> {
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
