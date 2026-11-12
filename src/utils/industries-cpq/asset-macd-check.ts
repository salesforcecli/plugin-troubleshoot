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
import { escapeSoqlString, executeQuery, forEachQueryRecord, numberOrNull } from '../salesforce-query.js';

const LINE_NUMBER_FORMAT = /^\d{4}(\.\d{4})*$/;
const BULK_IN_LIST = 100;

type AssetRow = {
  Id: string;
  Name?: string | null;
  Product2Id?: string | null;
  Price?: number | null;
  Quantity?: number | null;
  vlocity_cmt__RootItemId__c?: string | null;
  vlocity_cmt__AssetReferenceId__c?: string | null;
  vlocity_cmt__LineNumber__c?: string | null;
  vlocity_cmt__OrderProductId__c?: string | null;
  vlocity_cmt__ServiceAccountId__c?: string | null;
  vlocity_cmt__BillingAccountId__c?: string | null;
};

type InventoryItemRow = {
  Id: string;
  vlocity_cmt__AssetReferenceId__c?: string | null;
  vlocity_cmt__ServiceAccountId__c?: string | null;
  vlocity_cmt__BillingAccountId__c?: string | null;
};

type DecompositionRow = {
  vlocity_cmt__InventoryItemId__c?: string | null;
  vlocity_cmt__SourceAssetId__c?: string | null;
  vlocity_cmt__InventoryItemId__r?: { vlocity_cmt__AccountId__c?: string | null } | null;
  vlocity_cmt__SourceAssetId__r?: { AccountId?: string | null } | null;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function missingAccount(check: string, subject: string): Finding {
  return { check, status: 'warning', message: `Pass --account-id to check ${subject}` };
}

async function fieldNames(conn: Connection, objectName: string): Promise<Set<string> | undefined> {
  try {
    const described = await conn.describe(objectName);
    return new Set(described.fields.map((field) => field.name));
  } catch {
    return undefined;
  }
}

export async function checkMigratedLineNumberFormat(accountId: string | undefined, conn: Connection): Promise<Finding> {
  if (!accountId) return missingAccount('asset_line_number_format', 'migrated asset line number format');
  const escapedAccountId = escapeSoqlString(accountId);
  let records: AssetRow[];
  try {
    records = await executeQuery<AssetRow>(
      conn,
      `SELECT Id, Name, vlocity_cmt__LineNumber__c FROM Asset WHERE AccountId='${escapedAccountId}' AND CreatedBy.Name = 'Migration User'`
    );
  } catch (error) {
    return {
      check: 'asset_line_number_format',
      status: 'fail',
      message: `Failed to check migrated asset line number format: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records
    .filter((record) => !LINE_NUMBER_FORMAT.test((record.vlocity_cmt__LineNumber__c ?? '').trim()))
    .map((record) => ({
      id: record.Id,
      name: record.Name ?? undefined,
      lineNumber: record.vlocity_cmt__LineNumber__c ?? 'NULL',
    }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'asset_line_number_format',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} migrated asset(s) whose line number is blank or not in 0001.0001 format`
      : 'Migrated assets use the 0001.0001 line number format',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

export async function checkAssetReferenceIntegrity(
  accountId: string | undefined,
  conn: Connection
): Promise<Finding[]> {
  if (!accountId)
    return [missingAccount('asset_reference_integrity', 'asset product, root, reference, and line number')];
  return [await queryReferenceGaps(accountId, conn)];
}

async function queryReferenceGaps(accountId: string, conn: Connection): Promise<Finding> {
  const escapedAccountId = escapeSoqlString(accountId);
  const soql = `SELECT Id, Name, Product2Id, vlocity_cmt__RootItemId__c, vlocity_cmt__AssetReferenceId__c, vlocity_cmt__LineNumber__c FROM Asset WHERE AccountId='${escapedAccountId}' AND (Product2Id = NULL OR vlocity_cmt__RootItemId__c = NULL OR vlocity_cmt__AssetReferenceId__c = NULL OR vlocity_cmt__LineNumber__c = NULL)`;
  let records: AssetRow[];
  try {
    records = await executeQuery<AssetRow>(conn, soql);
  } catch (error) {
    return {
      check: 'asset_reference_integrity',
      status: 'fail',
      message: `Failed to check asset references: ${errorMessage(error)}`,
    };
  }
  const affectedRecords = records.map((record) => ({
    id: record.Id,
    name: record.Name ?? undefined,
    issue: missingReferenceFields(record).join(', '),
  }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'asset_reference_integrity',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} asset(s) with a missing product, root item, asset reference, or line number`
      : 'Assets have a product, root item, asset reference, and line number',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

function missingReferenceFields(record: AssetRow): string[] {
  const missing: string[] = [];
  if (!record.Product2Id) missing.push('Product');
  if (!record.vlocity_cmt__RootItemId__c) missing.push('RootItem');
  if (!record.vlocity_cmt__AssetReferenceId__c) missing.push('AssetReference');
  if (!record.vlocity_cmt__LineNumber__c) missing.push('LineNumber');
  return missing;
}

export async function checkOriginatingOrderIntegrity(
  accountId: string | undefined,
  conn: Connection
): Promise<Finding[]> {
  if (!accountId) return [missingAccount('asset_originating_order', 'assets with no originating order line')];
  const escapedAccountId = escapeSoqlString(accountId);
  let records: AssetRow[];
  try {
    records = await executeQuery<AssetRow>(
      conn,
      `SELECT Id, Name, vlocity_cmt__OrderProductId__c FROM Asset WHERE AccountId='${escapedAccountId}' AND vlocity_cmt__OrderProductId__c = NULL AND Status != 'Inactive'`
    );
  } catch (error) {
    return [
      {
        check: 'asset_originating_order',
        status: 'fail',
        message: `Failed to check originating order lines: ${errorMessage(error)}`,
      },
    ];
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.Name ?? undefined,
  }));
  const hasIssues = affectedRecords.length > 0;
  return [
    {
      check: 'asset_originating_order',
      status: hasIssues ? 'fail' : 'pass',
      message: hasIssues
        ? `Found ${affectedRecords.length} active asset(s) with no originating order line`
        : 'Active assets have an originating order line',
      affectedRecords: hasIssues ? affectedRecords : undefined,
    },
  ];
}

export async function checkPriceAndQuantityIntegrity(
  accountId: string | undefined,
  conn: Connection
): Promise<Finding[]> {
  if (!accountId) return [missingAccount('asset_price_quantity', 'asset price and quantity')];
  const escapedAccountId = escapeSoqlString(accountId);
  let records: AssetRow[];
  try {
    records = await executeQuery<AssetRow>(
      conn,
      `SELECT Id, Name, Price, Quantity FROM Asset WHERE AccountId='${escapedAccountId}' AND (Price = NULL OR Quantity = NULL OR Quantity = 0) AND vlocity_cmt__ProvisioningStatus__c = 'Active'`
    );
  } catch (error) {
    return [
      {
        check: 'asset_price_quantity',
        status: 'fail',
        message: `Failed to check asset price and quantity: ${errorMessage(error)}`,
      },
    ];
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.Name ?? undefined,
    issue: priceQuantityIssue(record),
  }));
  const hasIssues = affectedRecords.length > 0;
  return [
    {
      check: 'asset_price_quantity',
      status: hasIssues ? 'fail' : 'pass',
      message: hasIssues
        ? `Found ${affectedRecords.length} active asset(s) with no price or a zero/blank quantity`
        : 'Active assets have a price and a non-zero quantity',
      affectedRecords: hasIssues ? affectedRecords : undefined,
    },
  ];
}

function priceQuantityIssue(record: AssetRow): string {
  const issues: string[] = [];
  if (numberOrNull(record.Price) == null) issues.push('Price is blank');
  const quantity = numberOrNull(record.Quantity);
  if (quantity == null || quantity === 0) issues.push('Quantity is blank or zero');
  return issues.join(', ');
}

export async function checkInventoryAccountIntegrity(
  accountId: string | undefined,
  conn: Connection
): Promise<Finding[]> {
  if (!accountId) {
    return [missingAccount('asset_inventory_account', 'inventory item accounts against assets')];
  }
  return [await checkServiceAndBillingAccounts(accountId, conn), await checkDecompositionAccounts(accountId, conn)];
}

async function checkServiceAndBillingAccounts(accountId: string, conn: Connection): Promise<Finding> {
  const assetFields = await fieldNames(conn, 'Asset');
  const inventoryFields = await fieldNames(conn, 'vlocity_cmt__InventoryItem__c');
  const required = [
    'vlocity_cmt__AssetReferenceId__c',
    'vlocity_cmt__ServiceAccountId__c',
    'vlocity_cmt__BillingAccountId__c',
  ];
  if (
    !assetFields ||
    !inventoryFields ||
    required.some((field) => !assetFields.has(field) || !inventoryFields.has(field))
  ) {
    return {
      check: 'asset_inventory_service_billing_account',
      status: 'warning',
      message: 'Service or billing account fields were not found on Asset or Inventory Item; skipped the comparison',
    };
  }
  const escapedAccountId = escapeSoqlString(accountId);
  let assets: AssetRow[];
  try {
    assets = await executeQuery<AssetRow>(
      conn,
      `SELECT Id, vlocity_cmt__AssetReferenceId__c, vlocity_cmt__ServiceAccountId__c, vlocity_cmt__BillingAccountId__c FROM Asset WHERE AccountId='${escapedAccountId}' AND vlocity_cmt__AssetReferenceId__c != NULL`
    );
  } catch (error) {
    return {
      check: 'asset_inventory_service_billing_account',
      status: 'fail',
      message: `Failed to load assets for inventory account comparison: ${errorMessage(error)}`,
    };
  }
  const assetsByRef = new Map<string, AssetRow>();
  for (const asset of assets) {
    if (asset.vlocity_cmt__AssetReferenceId__c) assetsByRef.set(asset.vlocity_cmt__AssetReferenceId__c, asset);
  }
  if (assetsByRef.size === 0) {
    return {
      check: 'asset_inventory_service_billing_account',
      status: 'pass',
      message: 'No asset references on this account to compare with inventory items',
    };
  }
  let inventoryItems: InventoryItemRow[];
  try {
    inventoryItems = await queryInventoryItems(conn, [...assetsByRef.keys()]);
  } catch (error) {
    return {
      check: 'asset_inventory_service_billing_account',
      status: 'fail',
      message: `Failed to compare inventory item accounts: ${errorMessage(error)}`,
    };
  }
  const affectedRecords = mismatchedInventoryAccounts(inventoryItems, assetsByRef);
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'asset_inventory_service_billing_account',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} inventory item(s) whose service or billing account differs from the asset`
      : 'Inventory item service and billing accounts match the assets',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

function mismatchedInventoryAccounts(items: InventoryItemRow[], assetsByRef: Map<string, AssetRow>): AffectedRecord[] {
  const affectedRecords: AffectedRecord[] = [];
  for (const item of items) {
    const asset = item.vlocity_cmt__AssetReferenceId__c
      ? assetsByRef.get(item.vlocity_cmt__AssetReferenceId__c)
      : undefined;
    if (!asset) continue;
    const serviceDiffers = asset.vlocity_cmt__ServiceAccountId__c !== item.vlocity_cmt__ServiceAccountId__c;
    const billingDiffers = asset.vlocity_cmt__BillingAccountId__c !== item.vlocity_cmt__BillingAccountId__c;
    if (serviceDiffers || billingDiffers) {
      affectedRecords.push({
        id: item.Id,
        objectId: asset.Id,
        issue: 'Service or billing account differs from the asset',
      });
    }
  }
  return affectedRecords;
}

async function queryInventoryItems(conn: Connection, references: string[]): Promise<InventoryItemRow[]> {
  const soql =
    'SELECT Id, vlocity_cmt__AssetReferenceId__c, vlocity_cmt__ServiceAccountId__c, vlocity_cmt__BillingAccountId__c FROM vlocity_cmt__InventoryItem__c';
  if (references.length > BULK_IN_LIST) {
    const wanted = new Set(references);
    const items: InventoryItemRow[] = [];
    await forEachQueryRecord<InventoryItemRow>(
      conn,
      `${soql} WHERE vlocity_cmt__AssetReferenceId__c != NULL`,
      (item) => {
        if (item.vlocity_cmt__AssetReferenceId__c && wanted.has(item.vlocity_cmt__AssetReferenceId__c))
          items.push(item);
      }
    );
    return items;
  }
  const values = references.map((reference) => `'${escapeSoqlString(reference)}'`).join(',');
  return executeQuery<InventoryItemRow>(conn, `${soql} WHERE vlocity_cmt__AssetReferenceId__c IN (${values})`);
}

async function checkDecompositionAccounts(accountId: string, conn: Connection): Promise<Finding> {
  const escapedAccountId = escapeSoqlString(accountId);
  const soql = `SELECT vlocity_cmt__InventoryItemId__c, vlocity_cmt__InventoryItemId__r.vlocity_cmt__AccountId__c, vlocity_cmt__SourceAssetId__c, vlocity_cmt__SourceAssetId__r.AccountId FROM vlocity_cmt__InventoryItemDecompositionRelationship__c WHERE vlocity_cmt__SourceAssetId__r.AccountId='${escapedAccountId}'`;
  let records: DecompositionRow[];
  try {
    records = await executeQuery<DecompositionRow>(conn, soql);
  } catch (error) {
    return {
      check: 'inventory_decomposition_account',
      status: 'fail',
      message: `Failed to check inventory item accounts: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records.flatMap((record) => {
    const inventoryAccount = record.vlocity_cmt__InventoryItemId__r?.vlocity_cmt__AccountId__c;
    const assetAccount = record.vlocity_cmt__SourceAssetId__r?.AccountId;
    if (inventoryAccount && inventoryAccount === assetAccount) return [];
    return [
      {
        id: record.vlocity_cmt__InventoryItemId__c ?? 'N/A',
        objectId: record.vlocity_cmt__SourceAssetId__c ?? undefined,
        issue: inventoryAccount ? 'Inventory item account differs from the asset' : 'Inventory item has no account',
      },
    ];
  });
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'inventory_decomposition_account',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} inventory item(s) with no account or a different account than the source asset`
      : 'Inventory items for this account match the source asset account',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}
