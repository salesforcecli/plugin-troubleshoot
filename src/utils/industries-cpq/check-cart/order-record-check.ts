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
  fetchLineItems,
  LineItemRecord,
  CartContext,
} from './industries-line-item-diagnostics.js';

type OrderPriceAdjustment = {
  Id: string;
  Name: string;
  vlocity_cmt__OrderItemId__c: string | null;
};

const ORDER_CONTEXT: CartContext = { cartType: 'Order', cartIdField: 'OrderId', lineItemObject: 'OrderItem' };

const ORDER_LINE_NUMBER = cartValidation('order.line-number');
const ORDER_ROOT = cartValidation('order.root-item');
const ORDER_PARENT = cartValidation('order.parent-item');
const ORDER_PRICING_LOG = cartValidation('order.pricing-log');
const ORDER_PRICE_LIST = cartValidation('order.price-list');
const ORDER_ATTRIBUTE_COUNT = cartValidation('order.attribute-count');
const ORDER_PRICEBOOK = cartValidation('order.pricebook');
const ORDER_ADJUSTMENT = cartValidation('order.adjustment');

type CheckedFindings = {
  findings: Finding[];
  validations: ValidationRef[];
};

/** Return the Error message, or the text of any other thrown value. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Run order and order item checks for one order. */
export async function checkOrderRecords(orderId: string, conn: OrgReader): Promise<GroupedCartChecks> {
  const ids = [orderId];
  const priceList = await checkOrderPriceList(ids, conn);
  const attributeCounts = await checkOrderAttributeCounts(ids, conn);
  const lineNumbers = await checkOrderLineNumbers(ids, conn);
  const rootItems = await checkOrderRootItems(ids, conn);
  const pricing = await checkOrderPricing(ids, conn);
  return {
    cart: [
      { label: 'Order', ...priceList },
      { label: 'Order', ...attributeCounts },
    ],
    lineItems: [
      { label: 'OrderItem', ...lineNumbers },
      { label: 'OrderItem', ...rootItems },
      { label: 'OrderItem', ...pricing },
    ],
    assets: [],
  };
}

/** Load the order's line items, or return a fail finding when the query throws. */
async function loadOrderItems(orderId: string, conn: OrgReader): Promise<LineItemRecord[] | Finding> {
  try {
    return await fetchLineItems(orderId, ORDER_CONTEXT, conn);
  } catch (error) {
    return {
      check: 'fetch_order_items',
      status: 'error',
      message: `Failed to fetch order items: ${errorMessage(error)}`,
    };
  }
}

/** Check that order line numbers are populated, unique, and parented. */
async function checkOrderLineNumbers(ids: string[], conn: OrgReader): Promise<CheckedFindings> {
  const groups = await Promise.all(
    ids.map(async (orderId) => {
      const items = await loadOrderItems(orderId, conn);
      return [Array.isArray(items) ? checkLineNumberIntegrity(items) : items];
    })
  );
  return { findings: groups.flat(), validations: ids.map(() => ORDER_LINE_NUMBER) };
}

/** Check RootItemId__c on every order item and ParentItemId__c on child lines. */
async function checkOrderRootItems(ids: string[], conn: OrgReader): Promise<CheckedFindings> {
  const groups = await Promise.all(
    ids.map(async (orderId) => [
      await checkNullRootItemId(orderId, conn),
      await checkChildParentItem(orderId, ORDER_CONTEXT, conn),
    ])
  );
  return {
    findings: groups.flat(),
    validations: ids.flatMap(() => [ORDER_ROOT, ORDER_PARENT]),
  };
}

/** Count attributes on each order item. */
async function checkOrderAttributeCounts(ids: string[], conn: OrgReader): Promise<CheckedFindings> {
  return {
    findings: await Promise.all(ids.map((orderId) => checkLineItemAttributeCounts(orderId, ORDER_CONTEXT, conn))),
    validations: ids.map(() => ORDER_ATTRIBUTE_COUNT),
  };
}

/** Check that the order price list exists and is active. */
async function checkOrderPriceList(ids: string[], conn: OrgReader): Promise<CheckedFindings> {
  return {
    findings: await Promise.all(ids.map((orderId) => checkActivePriceList(orderId, 'Order', conn))),
    validations: ids.map(() => ORDER_PRICE_LIST),
  };
}

/** Check pricing log data, price adjustments, and active pricebook entries for the order items. */
async function checkOrderPricing(ids: string[], conn: OrgReader): Promise<CheckedFindings> {
  const groups = await Promise.all(ids.map((orderId) => priceFindingsForOrder(orderId, conn)));
  return {
    findings: groups.flatMap((group) => group.findings),
    validations: groups.flatMap((group) => group.validations),
  };
}

/** Build the pricing-log, adjustment, and pricebook findings for one order. */
async function priceFindingsForOrder(orderId: string, conn: OrgReader): Promise<CheckedFindings> {
  const items = await loadOrderItems(orderId, conn);
  const adjustment = await checkOrderPriceAdjustments(orderId, conn);
  const validations = [ORDER_PRICING_LOG, ORDER_ADJUSTMENT, ORDER_PRICEBOOK];
  if (!Array.isArray(items)) {
    return { findings: [items, adjustment, items], validations };
  }
  return {
    findings: [
      checkMissingPricingLogData(items),
      adjustment,
      await checkActivePricebookEntries(orderId, 'Order', items, conn),
    ],
    validations,
  };
}

/** Fail order items whose RootItemId__c is blank. */
async function checkNullRootItemId(orderId: string, conn: OrgReader): Promise<Finding> {
  const escapedOrderId = escapeSoqlString(orderId);
  let records: Array<{ Id: string }>;
  try {
    records = await executeQuery<{ Id: string }>(
      conn,
      `SELECT Id, vlocity_cmt__RootItemId__c FROM OrderItem WHERE OrderId='${escapedOrderId}' AND vlocity_cmt__RootItemId__c = NULL`
    );
  } catch (error) {
    return {
      check: 'order_item_root_item_integrity',
      status: 'error',
      message: `Failed to check null RootItemId on OrderItem: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({ id: record.Id }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'order_item_root_item_integrity',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} OrderItem record(s) with null RootItemId`
      : 'All OrderItems have RootItemId populated',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

/** Fail order price adjustments whose PricingVariableId__c is blank. */
async function checkOrderPriceAdjustments(orderId: string, conn: OrgReader): Promise<Finding> {
  const escapedOrderId = escapeSoqlString(orderId);
  const soql = `SELECT Id, Name, vlocity_cmt__PricingVariableId__c, vlocity_cmt__OrderItemId__c FROM vlocity_cmt__OrderPriceAdjustment__c WHERE vlocity_cmt__OrderId__c='${escapedOrderId}' AND vlocity_cmt__PricingVariableId__c = NULL`;
  let records: OrderPriceAdjustment[];
  try {
    records = await executeQuery<OrderPriceAdjustment>(conn, soql);
  } catch (error) {
    return {
      check: 'order_price_adjustment_pricing_variable',
      status: 'error',
      message: `Failed to check order price adjustments: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.Name,
    orderItemId: record.vlocity_cmt__OrderItemId__c ?? 'N/A',
  }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'order_price_adjustment_pricing_variable',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} order price adjustment(s) with missing pricing variable ID`
      : 'All order price adjustments have pricing variable ID',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}
