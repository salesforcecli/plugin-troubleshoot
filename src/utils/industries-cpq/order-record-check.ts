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

type Asset = {
  Id: string;
  vlocity_cmt__OrderItemId__c?: string | null;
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

const ORDER_CONTEXT: ParentContext = { parentType: 'Order', parentIdField: 'OrderId', lineItemObject: 'OrderItem' };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function missingOrder(check: string, subject: string): Finding {
  return { check, status: 'warning', message: `Pass --order-id or an order --record-id to check ${subject}` };
}

type OrderRecordInput = {
  orderId?: string;
  recordId?: string;
  parentContext?: ParentContext;
};

function orderIds(input: OrderRecordInput): string[] {
  const ids: string[] = [];
  if (input.orderId) ids.push(input.orderId);
  if (input.parentContext?.parentType === 'Order' && input.recordId && input.recordId !== input.orderId) {
    ids.push(input.recordId);
  }
  return ids;
}

export async function checkOrderRecords(input: OrderRecordInput, conn: Connection): Promise<CatalogCheck[]> {
  const ids = orderIds(input);
  return [
    { label: 'Check OrderItem records for LineNumber__c', findings: await checkOrderLineNumbers(ids, conn) },
    { label: 'Check OrderItem records for RootItemId__c', findings: await checkOrderRootItems(ids, conn) },
    {
      label:
        'Check OrderItem records for PricingLogData__c and PricebookEntry, and OrderPriceAdjustment__c records for PricingVariableId__c',
      findings: await checkOrderPricing(ids, conn),
    },
    {
      label: 'Check OrderItem records for SourceFulfilmentRequestLineId__c',
      findings: await checkSourceFulfilment(ids, conn),
    },
    { label: 'Check Asset records for OrderItemId__c', findings: await checkAssetization(ids, conn) },
  ];
}

async function loadOrderItems(orderId: string, conn: Connection): Promise<LineItemRecord[] | Finding> {
  try {
    return await fetchLineItems(orderId, ORDER_CONTEXT, conn);
  } catch (error) {
    return {
      check: 'fetch_order_items',
      status: 'fail',
      message: `Failed to fetch order items: ${errorMessage(error)}`,
    };
  }
}

async function checkOrderLineNumbers(ids: string[], conn: Connection): Promise<Finding[]> {
  if (ids.length === 0) return [missingOrder('order_line_number_integrity', 'order line numbers')];
  const groups = await Promise.all(
    ids.map(async (orderId) => {
      const items = await loadOrderItems(orderId, conn);
      return [Array.isArray(items) ? checkLineNumberIntegrity(items) : items];
    })
  );
  return groups.flat();
}

async function checkOrderRootItems(ids: string[], conn: Connection): Promise<Finding[]> {
  if (ids.length === 0) return [missingOrder('order_item_root_item_integrity', 'order root and parent items')];
  const groups = await Promise.all(
    ids.map(async (orderId) => {
      const items = await loadOrderItems(orderId, conn);
      return [
        Array.isArray(items) ? checkRootItemIntegrity(items, 'Order') : items,
        await checkNullRootItemId(orderId, conn),
      ];
    })
  );
  return groups.flat();
}

async function checkOrderPricing(ids: string[], conn: Connection): Promise<Finding[]> {
  if (ids.length === 0) return [missingOrder('order_pricing_integrity', 'order pricing')];
  const groups = await Promise.all(ids.map((orderId) => priceFindingsForOrder(orderId, conn)));
  return groups.flat();
}

async function priceFindingsForOrder(orderId: string, conn: Connection): Promise<Finding[]> {
  const items = await loadOrderItems(orderId, conn);
  if (!Array.isArray(items)) return [items, await checkOrderPriceAdjustments(orderId, conn)];
  return [
    checkMissingPricingLogData(items, false),
    await checkMissingActivePricebookEntry(orderId, 'Order', items, conn),
    await checkDuplicateActivePricebookEntry(orderId, 'Order', items, conn),
    await checkOrderPriceAdjustments(orderId, conn),
  ];
}

async function checkSourceFulfilment(ids: string[], conn: Connection): Promise<Finding[]> {
  if (ids.length === 0) return [missingOrder('order_item_source_frl_integrity', 'order source fulfilment links')];
  return Promise.all(ids.map((orderId) => checkOrderItemSourceFrlIntegrity(orderId, conn)));
}

async function checkAssetization(ids: string[], conn: Connection): Promise<Finding[]> {
  if (ids.length === 0) return [missingOrder('order_item_asset_mapping', 'order assetization')];
  return Promise.all(ids.map((orderId) => checkOrderItemToAssetMapping(orderId, conn)));
}

async function checkNullRootItemId(orderId: string, conn: Connection): Promise<Finding> {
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
      status: 'fail',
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

async function checkOrderPriceAdjustments(orderId: string, conn: Connection): Promise<Finding> {
  const escapedOrderId = escapeSoqlString(orderId);
  const soql = `SELECT Id, Name, vlocity_cmt__PricingVariableId__c, vlocity_cmt__OrderItemId__c FROM vlocity_cmt__OrderPriceAdjustment__c WHERE vlocity_cmt__OrderId__c='${escapedOrderId}' AND vlocity_cmt__PricingVariableId__c = NULL`;
  let records: OrderPriceAdjustment[];
  try {
    records = await executeQuery<OrderPriceAdjustment>(conn, soql);
  } catch (error) {
    return {
      check: 'order_price_adjustment_pricing_variable',
      status: 'fail',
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

async function checkOrderItemSourceFrlIntegrity(orderId: string, conn: Connection): Promise<Finding> {
  const sourceFrlField = await detectOrderItemSourceFrlField(conn);
  if (!sourceFrlField) {
    return {
      check: 'order_item_source_frl_integrity',
      status: 'warning',
      message: 'Source FRL field not found on OrderItem in this org; skipped null source FRL check',
    };
  }
  const escapedOrderId = escapeSoqlString(orderId);
  let records: Array<{ Id: string }>;
  try {
    records = await executeQuery<{ Id: string }>(
      conn,
      `SELECT Id FROM OrderItem WHERE OrderId='${escapedOrderId}' AND ${sourceFrlField} = NULL`
    );
  } catch (error) {
    return {
      check: 'order_item_source_frl_integrity',
      status: 'fail',
      message: `Failed to check null ${sourceFrlField} on OrderItem: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({ id: record.Id, sourceFrlField }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'order_item_source_frl_integrity',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} OrderItem record(s) with null ${sourceFrlField}`
      : `All OrderItems have ${sourceFrlField} populated`,
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

async function detectOrderItemSourceFrlField(conn: Connection): Promise<string | undefined> {
  try {
    const describeResult = await conn.describe('OrderItem');
    const fieldNames = new Set(describeResult.fields.map((field) => field.name));
    const candidates = [
      'vlocity_cmt__SourceFulfilmentRequestLineId__c',
      'vlocity_cmt__SourceFrlId__c',
      'vlocity_cmt__SourceFRLId__c',
    ];
    return candidates.find((name) => fieldNames.has(name));
  } catch {
    return undefined;
  }
}

async function checkOrderItemToAssetMapping(orderId: string, conn: Connection): Promise<Finding> {
  let orderItems: LineItemRecord[];
  try {
    orderItems = await fetchLineItems(orderId, ORDER_CONTEXT, conn);
  } catch (error) {
    return {
      check: 'order_item_asset_mapping',
      status: 'fail',
      message: `Failed to fetch order items: ${errorMessage(error)}`,
    };
  }
  const escapedOrderId = escapeSoqlString(orderId);
  let orders: Order[];
  try {
    orders = await executeQuery<Order>(conn, `SELECT Id, Status FROM Order WHERE Id='${escapedOrderId}'`);
  } catch (error) {
    return {
      check: 'order_item_asset_mapping',
      status: 'fail',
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
  let assets: Asset[];
  try {
    assets = await executeQuery<Asset>(
      conn,
      `SELECT Id, Name, vlocity_cmt__OrderItemId__c FROM Asset WHERE vlocity_cmt__OrderItemId__c IN (${orderItems
        .map((item) => `'${item.Id}'`)
        .join(',')})`
    );
  } catch (error) {
    return {
      check: 'order_item_asset_mapping',
      status: 'fail',
      message: `Failed to check order item to asset mapping: ${errorMessage(error)}`,
    };
  }
  const assetizedOrderItemIds = new Set(assets.map((asset) => asset.vlocity_cmt__OrderItemId__c));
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
