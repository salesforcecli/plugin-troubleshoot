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
import { escapeSoqlString, executeLookup, executeQuery, soqlInList, toChunks } from '../salesforce-query.js';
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

type Asset = {
  Id: string;
  vlocity_cmt__OrderProductId__c?: string | null;
};

type Order = {
  Id: string;
  Status: string;
};

type OrderPriceAdjustment = {
  Id: string;
  Name: string;
  vlocity_cmt__OrderItemId__c: string | null;
};

const ORDER_CONTEXT: CartContext = { cartType: 'Order', cartIdField: 'OrderId', lineItemObject: 'OrderItem' };

const ORDER_LINE_NUMBER =
  'Check that LineNumber__c is populated and unique on OrderItem records, and a child line number has a parent line number';
const ORDER_ROOT = 'Check that RootItemId__c is populated on OrderItem records';
const ORDER_PARENT = 'Check that ParentItemId__c is populated on OrderItem records with a child LineNumber__c';
const ORDER_PRICING_LOG = 'Check that PricingLogData__c is populated on OrderItem records';
const ORDER_PRICE_LIST = 'Check that PriceListId__c on the Order references an active PriceList__c';
const ORDER_ATTRIBUTE_COUNT =
  'Count OrderItem records and the attributes on each record from AttributeSelectedValues__c, or from JSONAttribute__c when AttributeSelectedValues__c is blank';
const ORDER_PRICEBOOK =
  'Check that exactly one active PricebookEntry exists for the OrderItem Product2Id, the Order Pricebook2Id, and CurrencyIsoCode';
const ORDER_ADJUSTMENT = 'Check that PricingVariableId__c is populated on OrderPriceAdjustment__c records';
const ORDER_ASSET_MAP =
  'Check that OrderProductId__c on Asset records matches each OrderItem when Order Status is Activated or Completed';

type CheckedFindings = {
  findings: Finding[];
  validations: string[];
};

/** Return the Error message, or the text of any other thrown value. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Warn that the check needs an Order id. */
function missingOrder(check: string, subject: string): Finding {
  return { check, status: 'warning', message: `Pass an Order id as --cart-id to check ${subject}` };
}

/** Run order, order item, and order-to-asset checks for one order. */
export async function checkOrderRecords(orderId: string, conn: OrgReader): Promise<GroupedCartChecks> {
  const ids = [orderId];
  const priceList = await checkOrderPriceList(ids, conn);
  const attributeCounts = await checkOrderAttributeCounts(ids, conn);
  const lineNumbers = await checkOrderLineNumbers(ids, conn);
  const rootItems = await checkOrderRootItems(ids, conn);
  const pricing = await checkOrderPricing(ids, conn);
  const assetization = await checkAssetization(ids, conn);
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
    assets: [{ label: 'Asset', ...assetization }],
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
  if (ids.length === 0)
    return {
      findings: [missingOrder('order_line_number_integrity', 'order line numbers')],
      validations: [ORDER_LINE_NUMBER],
    };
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
  if (ids.length === 0) {
    return {
      findings: [
        missingOrder('order_item_root_item_integrity', 'order root items'),
        missingOrder('parent_item_integrity', 'order parent items'),
      ],
      validations: [ORDER_ROOT, ORDER_PARENT],
    };
  }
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
  if (ids.length === 0) {
    return {
      findings: [missingOrder('line_item_attribute_count', 'order line item attributes')],
      validations: [ORDER_ATTRIBUTE_COUNT],
    };
  }
  return {
    findings: await Promise.all(ids.map((orderId) => checkLineItemAttributeCounts(orderId, ORDER_CONTEXT, conn))),
    validations: ids.map(() => ORDER_ATTRIBUTE_COUNT),
  };
}

/** Check that the order price list exists and is active. */
async function checkOrderPriceList(ids: string[], conn: OrgReader): Promise<CheckedFindings> {
  if (ids.length === 0) {
    return {
      findings: [missingOrder('active_price_list', 'the order price list')],
      validations: [ORDER_PRICE_LIST],
    };
  }
  return {
    findings: await Promise.all(ids.map((orderId) => checkActivePriceList(orderId, 'Order', conn))),
    validations: ids.map(() => ORDER_PRICE_LIST),
  };
}

/** Check pricing log data, price adjustments, and active pricebook entries for the order items. */
async function checkOrderPricing(ids: string[], conn: OrgReader): Promise<CheckedFindings> {
  if (ids.length === 0) {
    const skipped = missingOrder('order_pricing_integrity', 'order pricing');
    return {
      findings: [skipped],
      validations: [ORDER_PRICING_LOG, ORDER_ADJUSTMENT, ORDER_PRICEBOOK],
    };
  }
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
      checkMissingPricingLogData(items, false),
      adjustment,
      await checkActivePricebookEntries(orderId, 'Order', items, conn),
    ],
    validations,
  };
}

/** Check that activated or completed orders map each order item to an asset. */
async function checkAssetization(ids: string[], conn: OrgReader): Promise<CheckedFindings> {
  if (ids.length === 0) {
    return {
      findings: [missingOrder('order_item_asset_mapping', 'order assetization')],
      validations: [ORDER_ASSET_MAP],
    };
  }
  return {
    findings: await Promise.all(ids.map((orderId) => checkOrderItemToAssetMapping(orderId, conn))),
    validations: ids.map(() => ORDER_ASSET_MAP),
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

/** For an Activated or Completed order, fail when an order item has no matching asset OrderProductId__c. */
async function checkOrderItemToAssetMapping(orderId: string, conn: OrgReader): Promise<Finding> {
  let orderItems: LineItemRecord[];
  try {
    orderItems = await fetchLineItems(orderId, ORDER_CONTEXT, conn);
  } catch (error) {
    return {
      check: 'order_item_asset_mapping',
      status: 'error',
      message: `Failed to fetch order items: ${errorMessage(error)}`,
    };
  }
  const escapedOrderId = escapeSoqlString(orderId);
  let orders: Order[];
  try {
    orders = await executeLookup<Order>(conn, `SELECT Id, Status FROM Order WHERE Id='${escapedOrderId}'`);
  } catch (error) {
    return {
      check: 'order_item_asset_mapping',
      status: 'error',
      message: `Failed to fetch order status: ${errorMessage(error)}`,
    };
  }
  const orderStatus = orders[0]?.Status;
  const assetizableStatuses = ['Activated', 'Completed'];
  if (!orderStatus || !assetizableStatuses.includes(orderStatus) || orderItems.length === 0) {
    return {
      check: 'order_item_asset_mapping',
      status: 'pass',
      message: `Order status is '${
        orderStatus ?? 'Unknown'
      }' - assetization mapping check skipped (only applicable to Activated/Completed orders with order items)`,
    };
  }
  const assetizedOrderItemIds = new Set<string>();
  try {
    for (const chunk of toChunks(orderItems)) {
      // Each chunk is its own query so a large order stays inside the SOQL length limit.
      // eslint-disable-next-line no-await-in-loop
      const assets = await executeQuery<Asset>(
        conn,
        `SELECT Id, vlocity_cmt__OrderProductId__c FROM Asset WHERE vlocity_cmt__OrderProductId__c IN (${soqlInList(
          chunk.map((item) => item.Id)
        )})`
      );
      for (const asset of assets) {
        if (asset.vlocity_cmt__OrderProductId__c) assetizedOrderItemIds.add(asset.vlocity_cmt__OrderProductId__c);
      }
    }
  } catch (error) {
    return {
      check: 'order_item_asset_mapping',
      status: 'error',
      message: `Failed to check order item to asset mapping: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = orderItems
    .filter((item) => !assetizedOrderItemIds.has(item.Id))
    .map((item) => ({ id: item.Id, productName: item.Product2?.Name ?? 'Unknown' }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'order_item_asset_mapping',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} order item(s) with no corresponding Asset (source-to-destination mapping gap, can cause error 214 or null reference during Assetize)`
      : 'All order items on this Activated/Completed order have corresponding Assets',
    affectedRecords: hasIssues ? affectedRecords : undefined,
    details: { totalOrderItems: orderItems.length, unassetizedOrderItems: affectedRecords.length },
  };
}
