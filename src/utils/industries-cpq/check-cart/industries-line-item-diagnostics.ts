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

import { Messages } from '@salesforce/core';
import type { OrgReader } from '../org-reader.js';
import { AffectedRecord, Finding } from '../../../types/diagnostic-results.js';
import {
  escapeSoqlString,
  executeLookup,
  executeQuery,
  forEachQueryRecord,
  isTrue,
  normalizeLineNumber,
  soqlInList,
  toChunks,
} from '../salesforce-query.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const sharedMessages = Messages.loadMessages('@salesforce/plugin-troubleshoot', 'shared');

type CartType = 'Order' | 'Quote' | 'Opportunity';

export type CartContext = {
  cartType: CartType;
  cartIdField: string;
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

const ATTRIBUTE_SELECTED_VALUES_FIELD = 'vlocity_cmt__AttributeSelectedValues__c';
const JSON_ATTRIBUTE_FIELD = 'vlocity_cmt__JSONAttribute__c';
const PRICE_LIST_FIELD = 'vlocity_cmt__PriceListId__c';
const PRICE_LIST_OBJECT = 'vlocity_cmt__PriceList__c';
const PRICE_LIST_ACTIVE = 'vlocity_cmt__IsActive__c';
const PARENT_ITEM_FIELD = 'vlocity_cmt__ParentItemId__c';

type ParentRecord = {
  Id: string;
  Pricebook2Id?: string | null;
  CurrencyIsoCode?: string | null;
};

type PriceListLink = {
  vlocity_cmt__PriceListId__c?: string | null;
};

type PriceListRecord = {
  Id: string;
  Name?: string | null;
  vlocity_cmt__IsActive__c?: boolean | string | null;
};

type ActivePbe = {
  Product2Id?: string | null;
};

type ChildLine = {
  Id: string;
  Product2?: { Name?: string | null };
  vlocity_cmt__LineNumber__c?: string | null;
};

type AttributeLine = {
  Id: string;
  Product2?: { Name?: string | null } | null;
  vlocity_cmt__LineNumber__c?: string | null;
  vlocity_cmt__AttributeSelectedValues__c?: string | null;
  vlocity_cmt__JSONAttribute__c?: string | null;
};

/**
 * Map an Order, Quote, or Opportunity id prefix to the cart and line-item objects.
 *
 * @param recordId Salesforce id whose key prefix selects Order, Quote, or Opportunity
 *
 */
export function resolveCartContext(recordId: string): CartContext | undefined {
  if (recordId.startsWith('801')) {
    return { cartType: 'Order', cartIdField: 'OrderId', lineItemObject: 'OrderItem' };
  }
  if (recordId.startsWith('0Q0')) {
    return { cartType: 'Quote', cartIdField: 'QuoteId', lineItemObject: 'QuoteLineItem' };
  }
  if (recordId.startsWith('006')) {
    return { cartType: 'Opportunity', cartIdField: 'OpportunityId', lineItemObject: 'OpportunityLineItem' };
  }
  return undefined;
}

/**
 * Read AccountId from the cart, or throw when that cart record does not exist.
 *
 * @param cartId Salesforce id of the cart whose AccountId is read
 * @param cartType Cart object API name used in the AccountId query
 * @param conn Org connection that runs the AccountId query
 *
 */
export async function fetchCartAccountId(
  cartId: string,
  cartType: CartContext['cartType'],
  conn: OrgReader
): Promise<string | undefined> {
  const records = await executeLookup<{ AccountId?: string | null }>(
    conn,
    `SELECT AccountId FROM ${cartType} WHERE Id='${escapeSoqlString(cartId)}'`
  );
  if (records.length === 0) {
    throw sharedMessages.createError('error.CartNotFound', [cartType, cartId]);
  }
  const accountId = records[0].AccountId;
  return accountId == null || accountId === '' ? undefined : accountId;
}

/**
 * Load line items for one cart, including product, line number, root item, and pricing log.
 *
 * @param parentId Salesforce id of the cart whose line items are loaded
 * @param context Cart id field and line-item object used to build the query
 * @param conn Org connection that runs the line-item query
 *
 */
export async function fetchLineItems(
  parentId: string,
  context: CartContext,
  conn: OrgReader
): Promise<LineItemRecord[]> {
  const escapedParentId = escapeSoqlString(parentId);
  const soql = `SELECT Id, Product2Id, Product2.Name, vlocity_cmt__LineNumber__c, vlocity_cmt__RootItemId__c, vlocity_cmt__PricingLogData__c
    FROM ${context.lineItemObject}
    WHERE ${context.cartIdField}='${escapedParentId}'`;
  return executeQuery<LineItemRecord>(conn, soql);
}

const ATTRIBUTE_CODE_KEYS = new Set(['code', 'code__c', 'attributeuniquecode', 'attributeuniquecode__c']);

/**
 * Count attributes in AttributeSelectedValues__c or JSONAttribute__c.
 * Selected values are one attribute per key. Category JSON is counted from productAttributes.records.
 * Returns undefined when the text is not JSON.
 *
 * @param raw Attribute JSON parsed as selected values, category JSON, or a flat object
 *
 */
export function countAttributesInJson(raw: string): number | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
    if (typeof parsed === 'string') parsed = JSON.parse(parsed);
  } catch {
    return undefined;
  }
  const categorized = productAttributeCount(parsed);
  if (categorized !== undefined) return categorized;
  const selected = selectedValueCount(parsed);
  if (selected !== undefined) return selected;
  return flatAttributeCount(parsed);
}

/**
 * Count attributes on each line from AttributeSelectedValues__c, or from JSONAttribute__c when that
 * field is blank.
 *
 * @param parentId Salesforce id of the cart whose line-item attributes are counted
 * @param context Cart id field and line-item object queried for attribute JSON
 * @param conn Org connection that describes the line object and queries its rows
 *
 */
export async function checkLineItemAttributeCounts(
  parentId: string,
  context: CartContext,
  conn: OrgReader
): Promise<Finding> {
  const check = 'line_item_attribute_count';
  try {
    const described = await conn.describe(context.lineItemObject);
    const fieldNames = new Set(described.fields.map((field) => field.name));
    const hasSelectedValues = fieldNames.has(ATTRIBUTE_SELECTED_VALUES_FIELD);
    const hasJson = fieldNames.has(JSON_ATTRIBUTE_FIELD);
    const select = ['Id', 'Product2.Name', 'vlocity_cmt__LineNumber__c'];
    if (hasSelectedValues) select.push(ATTRIBUTE_SELECTED_VALUES_FIELD);
    if (hasJson) select.push(JSON_ATTRIBUTE_FIELD);
    const items = await executeQuery<AttributeLine>(
      conn,
      `SELECT ${select.join(', ')} FROM ${context.lineItemObject} WHERE ${context.cartIdField}='${escapeSoqlString(
        parentId
      )}'`
    );
    return attributeCountFinding(items, context.lineItemObject, hasSelectedValues, hasJson);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      check,
      status: 'error',
      message: `Failed to count ${context.lineItemObject} attributes: ${message}`,
    };
  }
}

/**
 * Build the pass, warning, or fail finding for a line-item attribute count.
 *
 * @param items Line items whose attribute JSON was loaded for the count
 * @param lineItemObject Line-item API name included in the finding message
 * @param hasSelectedValues Whether AttributeSelectedValues__c exists on the line object
 * @param hasJson Whether JSONAttribute__c exists on the line-item object
 *
 */
function attributeCountFinding(
  items: AttributeLine[],
  lineItemObject: string,
  hasSelectedValues: boolean,
  hasJson: boolean
): Finding {
  const affectedRecords = items.map((item) => attributeRecord(item, hasSelectedValues, hasJson));
  const totalAttributes = affectedRecords.reduce((sum, record) => sum + (record.attributeCount ?? 0), 0);
  const report = attributeCountReport(affectedRecords, totalAttributes);
  const invalid = affectedRecords.filter((record) => record.issue).length;
  const missingFields = !hasSelectedValues && !hasJson;
  let message = `${affectedRecords.length} line item(s), ${totalAttributes} attribute(s)`;
  if (missingFields) {
    message = `${lineItemObject} has no ${ATTRIBUTE_SELECTED_VALUES_FIELD} or ${JSON_ATTRIBUTE_FIELD}; counted line items only`;
  } else if (invalid > 0) {
    message = `Found ${invalid} ${lineItemObject} record(s) whose attribute JSON could not be read`;
  }
  return {
    check: 'line_item_attribute_count',
    status: missingFields || invalid > 0 ? 'warning' : 'pass',
    message,
    affectedRecords: affectedRecords.length > 0 ? affectedRecords : undefined,
    details: { totalLineItems: affectedRecords.length, totalAttributes, report },
  };
}

/**
 * Describe one line item's attribute count, source field, and any JSON problem.
 *
 * @param item Line item whose selected values or JSON attribute text is counted
 * @param hasSelectedValues Whether selected values may be used as the source field
 * @param hasJson Whether JSON attribute is used when selected values are blank
 *
 */
function attributeRecord(item: AttributeLine, hasSelectedValues: boolean, hasJson: boolean): AffectedRecord {
  const selected = item.vlocity_cmt__AttributeSelectedValues__c?.trim() ?? '';
  const json = item.vlocity_cmt__JSONAttribute__c?.trim() ?? '';
  const useSelected = hasSelectedValues && selected !== '';
  let source: string | undefined;
  if (useSelected) source = ATTRIBUTE_SELECTED_VALUES_FIELD;
  else if (hasJson) source = JSON_ATTRIBUTE_FIELD;
  const raw = useSelected ? selected : json;
  const counted = raw === '' ? 0 : countAttributesInJson(raw);
  const lineNumber = normalizeLineNumber(item.vlocity_cmt__LineNumber__c);
  let issue: string | undefined;
  if (counted === undefined) issue = `${source ?? 'Attribute JSON'} is not valid JSON`;
  else if (!hasSelectedValues && !hasJson) {
    issue = `${ATTRIBUTE_SELECTED_VALUES_FIELD} and ${JSON_ATTRIBUTE_FIELD} are not on this object`;
  }
  return {
    id: item.Id,
    productName: item.Product2?.Name ?? 'Unknown',
    lineNumber: lineNumber === '' ? undefined : lineNumber,
    attributeCount: counted ?? 0,
    attributeSource: source,
    issue,
  };
}

/**
 * Format the per-line attribute counts for the result cell.
 *
 * @param records Per-line counts, sources, and JSON problems written into the report
 * @param totalAttributes Sum of attribute counts placed on the report first line
 *
 */
function attributeCountReport(records: AffectedRecord[], totalAttributes: number): string {
  const lines = [`${records.length} line item(s), ${totalAttributes} attribute(s)`];
  for (const record of records) {
    const parts = [`${record.attributeCount ?? 0} attributes`];
    if (record.attributeSource) parts.push(record.attributeSource);
    if (record.productName) parts.push(record.productName);
    if (record.lineNumber) parts.push(`line ${record.lineNumber}`);
    if (record.issue) parts.push(record.issue);
    lines.push(`id=${record.id} (${parts.join(', ')})`);
  }
  return lines.join('\n');
}

/**
 * Count keys in a selected-values object, or return undefined when the JSON is not that shape.
 *
 * @param value Parsed JSON tested as a selected-values object with one entry per key
 *
 */
function selectedValueCount(value: unknown): number | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const entries = Object.values(value as Record<string, unknown>);
  if (!entries.every(isSelectedValue)) return undefined;
  return entries.length;
}

/**
 * True when a JSON value should count as one selected attribute.
 *
 * @param value JSON value counted as one attribute when it is a scalar or scalar array
 *
 */
function isSelectedValue(value: unknown): boolean {
  if (value == null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return true;
  }
  return Array.isArray(value) && value.every((item) => item == null || typeof item !== 'object');
}

/**
 * Count productAttributes records in category JSON, or return undefined when that shape is absent.
 *
 * @param value Parsed JSON walked for productAttributes.records entries
 *
 */
function productAttributeCount(value: unknown): number | undefined {
  let found = false;
  let count = 0;
  walk(value);
  return found ? count : undefined;

  /**
   * Walk nested JSON and count productAttributes records.
   *
   * @param node Nested JSON value visited while product attribute records are counted
   *
   */
  function walk(node: unknown): void {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
      if (key.toLowerCase() === 'productattributes' && child && typeof child === 'object' && !Array.isArray(child)) {
        const records = namedRecords(child as Record<string, unknown>);
        if (records) {
          found = true;
          count += records.filter((record) => record && typeof record === 'object').length;
          continue;
        }
      }
      walk(child);
    }
  }
}

/**
 * Count attribute entries in a flat JSON object.
 *
 * @param value Parsed JSON walked for objects that carry an attribute code
 *
 */
function flatAttributeCount(value: unknown): number {
  let count = 0;
  walk(value);
  return count;

  /**
   * Walk nested JSON and count attribute entries.
   *
   * @param node Nested JSON value visited while attribute entries are counted
   *
   */
  function walk(node: unknown): void {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    const record = node as Record<string, unknown>;
    if (hasAttributeCode(record)) {
      count += 1;
      return;
    }
    for (const child of Object.values(record)) walk(child);
  }
}

/**
 * Return a records array from a JSON object when that property is present.
 *
 * @param record JSON object scanned for a records array property
 *
 */
function namedRecords(record: Record<string, unknown>): unknown[] | undefined {
  for (const [key, value] of Object.entries(record)) {
    if (key.toLowerCase() === 'records' && Array.isArray(value)) return value as unknown[];
  }
  return undefined;
}

/**
 * True when a JSON object carries an attribute code field.
 *
 * @param record JSON object checked for a non-blank attribute code field
 *
 */
function hasAttributeCode(record: Record<string, unknown>): boolean {
  return Object.entries(record).some(([key, value]) => {
    if (!ATTRIBUTE_CODE_KEYS.has(key.toLowerCase())) return false;
    return typeof value === 'string' ? value.trim() !== '' : typeof value === 'number';
  });
}

/**
 * Fail blank line numbers, duplicates, and child numbers whose parent number is missing.
 *
 * @param items Cart line items checked for blank, duplicate, and orphaned line numbers
 *
 */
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

/**
 * List child line numbers that have no matching parent line number.
 *
 * @param items Cart line items scanned for child line numbers
 * @param lineNumbers Line numbers present on the cart, used to detect a missing parent
 *
 */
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

/**
 * Fail child line items, those whose line number contains a dot, when RootItemId__c is blank.
 *
 * @param items Cart line items whose child lines are checked for a blank RootItemId__c
 * @param label Cart name inserted into the finding message
 *
 */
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

/**
 * Fail child line items whose ParentItemId__c is blank.
 *
 * @param parentId Salesforce id of the cart whose child lines are checked for ParentItemId__c
 * @param context Cart id field and line-item object queried for child lines
 * @param conn Org connection that describes the line object and queries child lines
 *
 */
export async function checkChildParentItem(parentId: string, context: CartContext, conn: OrgReader): Promise<Finding> {
  const check = 'parent_item_integrity';
  try {
    const described = await conn.describe(context.lineItemObject);
    if (!described.fields.some((field) => field.name === PARENT_ITEM_FIELD)) {
      return {
        check,
        status: 'warning',
        message: `${context.lineItemObject} has no ${PARENT_ITEM_FIELD}; skipped child parent item check`,
      };
    }
    const records = await executeQuery<ChildLine>(
      conn,
      `SELECT Id, Product2.Name, vlocity_cmt__LineNumber__c FROM ${context.lineItemObject} WHERE ${
        context.cartIdField
      }='${escapeSoqlString(parentId)}' AND vlocity_cmt__LineNumber__c LIKE '%.%' AND ${PARENT_ITEM_FIELD} = NULL`
    );
    const affectedRecords: AffectedRecord[] = records.map((record) => ({
      id: record.Id,
      productName: record.Product2?.Name ?? 'Unknown',
      lineNumber: normalizeLineNumber(record.vlocity_cmt__LineNumber__c),
      issue: 'Missing ParentItemId',
    }));
    const hasIssues = affectedRecords.length > 0;
    return {
      check,
      status: hasIssues ? 'fail' : 'pass',
      message: hasIssues
        ? `Found ${affectedRecords.length} child ${context.lineItemObject} record(s) with missing ParentItemId`
        : `All child ${context.lineItemObject} records have ParentItemId populated`,
      affectedRecords: hasIssues ? affectedRecords : undefined,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { check, status: 'error', message: `Failed to check child parent items: ${message}` };
  }
}

/**
 * Fail a blank PricingLogData__c, or pass with a skip message for opportunity lines.
 *
 * @param items Line items checked for a blank PricingLogData__c
 * @param skip When true, returns a warning instead of reading pricing log data
 *
 */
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

/**
 * Fail when the cart PriceListId__c is blank or does not reference an active price list.
 *
 * @param parentId Salesforce id of the cart whose PriceListId__c is checked
 * @param cartType Order, Quote, or Opportunity object that holds PriceListId__c
 * @param conn Org connection that describes the cart and queries the price list
 *
 */
export async function checkActivePriceList(parentId: string, cartType: CartType, conn: OrgReader): Promise<Finding> {
  const check = 'active_price_list';
  try {
    const parentDescribe = await conn.describe(cartType);
    if (!parentDescribe.fields.some((field) => field.name === PRICE_LIST_FIELD)) {
      return {
        check,
        status: 'warning',
        message: `${cartType} has no ${PRICE_LIST_FIELD}; skipped active price list check`,
      };
    }
    const parents = await executeLookup<PriceListLink>(
      conn,
      `SELECT ${PRICE_LIST_FIELD} FROM ${cartType} WHERE Id='${escapeSoqlString(parentId)}'`
    );
    const priceListId = parents[0]?.vlocity_cmt__PriceListId__c;
    if (!priceListId) {
      return {
        check,
        status: 'fail',
        message: `${cartType} has no ${PRICE_LIST_FIELD}`,
        affectedRecords: [{ id: parentId }],
      };
    }

    const priceListDescribe = await conn.describe(PRICE_LIST_OBJECT);
    if (!priceListDescribe.fields.some((field) => field.name === PRICE_LIST_ACTIVE)) {
      return {
        check,
        status: 'warning',
        message: `${PRICE_LIST_OBJECT} has no ${PRICE_LIST_ACTIVE}; skipped active price list check`,
      };
    }
    const priceLists = await executeLookup<PriceListRecord>(
      conn,
      `SELECT Id, Name, ${PRICE_LIST_ACTIVE} FROM ${PRICE_LIST_OBJECT} WHERE Id='${escapeSoqlString(priceListId)}'`
    );
    const priceList = priceLists[0];
    if (!priceList) {
      return {
        check,
        status: 'fail',
        message: `${cartType} ${PRICE_LIST_FIELD} ${priceListId} does not match a ${PRICE_LIST_OBJECT}`,
        affectedRecords: [{ id: parentId, priceListId }],
      };
    }
    const name = priceList.Name ?? priceList.Id;
    const active = isTrue(priceList.vlocity_cmt__IsActive__c);
    return active
      ? { check, status: 'pass', message: `${cartType} price list ${name} is active` }
      : {
          check,
          status: 'fail',
          message: `${cartType} price list ${name} is not active`,
          affectedRecords: [{ id: priceList.Id, name }],
        };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { check, status: 'error', message: `Failed to check the ${cartType} price list: ${message}` };
  }
}

/**
 * A line item needs one active PricebookEntry for its product, the parent pricebook, and currency.
 * Zero entries and more than one entry are both failures, reported together.
 *
 * @param items Line items checked for a product with no active PricebookEntry
 * @param counts Active PricebookEntry totals by Product2Id, flagging zero or several
 *
 */
export function pricebookEntryIssues(items: LineItemRecord[], counts: Map<string, number>): AffectedRecord[] {
  const missing = items
    .filter((item) => item.Product2Id && (counts.get(item.Product2Id) ?? 0) === 0)
    .map((item) => ({
      id: item.Id,
      productId: item.Product2Id,
      productName: item.Product2?.Name ?? 'Unknown',
      issue: 'No active PricebookEntry',
    }));
  const duplicates = [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([productId, activeEntryCount]) => ({
      id: productId,
      activeEntryCount,
      issue: 'More than one active PricebookEntry',
    }));
  return [...missing, ...duplicates];
}

/**
 * Fail a line that does not have exactly one active PricebookEntry for its product, pricebook, and
 * currency.
 *
 * @param parentId Salesforce id of the cart whose pricebook and currency scope the query
 * @param cartType Order, Quote, or Opportunity object that holds Pricebook2Id
 * @param items Line items whose products must have exactly one active PricebookEntry
 * @param conn Org connection that loads the cart and queries PricebookEntry
 *
 */
export async function checkActivePricebookEntries(
  parentId: string,
  cartType: CartType,
  items: LineItemRecord[],
  conn: OrgReader
): Promise<Finding> {
  const check = 'active_pricebook_entries';
  const productIds = [...new Set(items.map((item) => item.Product2Id).filter(Boolean) as string[])];
  if (productIds.length === 0) {
    return {
      check,
      status: 'pass',
      message: 'No product line items found for the active PricebookEntry check',
    };
  }
  const counts = new Map<string, number>();
  let parentRecord: Awaited<ReturnType<typeof fetchParentRecord>>;
  try {
    parentRecord = await fetchParentRecord(parentId, cartType, conn);
    if (parentRecord?.Pricebook2Id) {
      const escapedPricebook2Id = escapeSoqlString(parentRecord.Pricebook2Id);
      const currencyClause =
        parentRecord.CurrencyIsoCode && parentRecord.hasCurrencyIsoCodeField
          ? ` AND CurrencyIsoCode='${escapeSoqlString(parentRecord.CurrencyIsoCode)}'`
          : '';
      for (const chunk of toChunks(productIds)) {
        // Each chunk is its own query so a cart with many products stays inside the SOQL length limit.
        // eslint-disable-next-line no-await-in-loop
        await forEachQueryRecord<ActivePbe>(
          conn,
          `SELECT Product2Id
     FROM PricebookEntry
     WHERE Product2Id IN (${soqlInList(chunk)})
       AND Pricebook2Id='${escapedPricebook2Id}'
       AND IsActive=true${currencyClause}`,
          (row) => {
            const productId = row.Product2Id ?? 'N/A';
            counts.set(productId, (counts.get(productId) ?? 0) + 1);
          }
        );
      }
    }
  } catch (error) {
    return {
      check,
      status: 'error',
      message: `Failed to check active PricebookEntry records: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
  if (!parentRecord?.Pricebook2Id) {
    return {
      check,
      status: 'warning',
      message: `${cartType} has no Pricebook2Id; skipped active PricebookEntry check`,
    };
  }

  const affectedRecords = pricebookEntryIssues(items, counts);
  const hasIssues = affectedRecords.length > 0;
  const currencyNote = parentRecord.hasCurrencyIsoCodeField ? ' and currency' : '';
  return {
    check,
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} line item(s) or product(s) without exactly one active PricebookEntry in the parent pricebook${currencyNote}`
      : `Each line item product has exactly one active PricebookEntry in the parent pricebook${currencyNote}`,
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

/**
 * Load the cart fields needed by the price list and pricebook checks.
 *
 * @param parentId Salesforce id of the cart whose pricebook and currency are loaded
 * @param cartType Order, Quote, or Opportunity object that is described and queried
 * @param conn Org connection that loads Pricebook2Id and CurrencyIsoCode
 *
 */
async function fetchParentRecord(
  parentId: string,
  cartType: CartType,
  conn: OrgReader
): Promise<(ParentRecord & { hasCurrencyIsoCodeField: boolean }) | undefined> {
  const escapedParentId = escapeSoqlString(parentId);
  const describeResult = await conn.describe(cartType);
  const hasCurrencyIsoCodeField = describeResult.fields.some((field) => field.name === 'CurrencyIsoCode');
  const selectFields = hasCurrencyIsoCodeField ? 'Id, Pricebook2Id, CurrencyIsoCode' : 'Id, Pricebook2Id';
  const records = await executeLookup<ParentRecord>(
    conn,
    `SELECT ${selectFields} FROM ${cartType} WHERE Id='${escapedParentId}'`
  );
  const record = records[0];
  if (!record) return undefined;
  return { ...record, hasCurrencyIsoCodeField };
}
