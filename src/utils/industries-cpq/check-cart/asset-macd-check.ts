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
import { numberOrNull } from '../salesforce-query.js';
import { bundleSkip, CartAssetBundle, queryBundleAssets } from './asset-bundle.js';

/** Returns true when every dot-separated segment is four digits. */
function isPaddedLineNumber(value: string): boolean {
  return value.split('.').every((part) => /^\d{4}$/.test(part));
}

type AssetRow = {
  Id: string;
  Name?: string | null;
  Product2Id?: string | null;
  Price?: number | null;
  Quantity?: number | null;
  vlocity_cmt__RootItemId__c?: string | null;
  vlocity_cmt__AssetReferenceId__c?: string | null;
  vlocity_cmt__LineNumber__c?: string | null;
  vlocity_cmt__PriceListId__c?: string | null;
  vlocity_cmt__OrderProductId__c?: string | null;
};

/** Return the Error message, or the text of any other thrown value. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Return the bundle skip finding, or undefined when the bundle can be checked. */
function skipped(bundle: CartAssetBundle, check: string, subject: string): Finding | undefined {
  return bundleSkip(bundle, check, subject);
}

/** Fail Migration User assets whose line number is not four-digit segments such as 0001.0001. */
export async function checkMigratedLineNumberFormat(bundle: CartAssetBundle, conn: OrgReader): Promise<Finding> {
  const skip = skipped(bundle, 'asset_line_number_format', 'migrated asset line number format');
  if (skip) return skip;
  let records: AssetRow[];
  try {
    records = await queryBundleAssets<AssetRow>(
      conn,
      bundle,
      'SELECT Id, Name, vlocity_cmt__LineNumber__c',
      "CreatedBy.Name = 'Migration User'"
    );
  } catch (error) {
    return {
      check: 'asset_line_number_format',
      status: 'error',
      message: `Failed to check migrated asset line number format: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records
    .filter((record) => !isPaddedLineNumber((record.vlocity_cmt__LineNumber__c ?? '').trim()))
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

/** Check Product2Id, RootItemId__c, AssetReferenceId__c, and PriceListId__c on assets in the bundle. */
export async function checkAssetReferenceIntegrity(bundle: CartAssetBundle, conn: OrgReader): Promise<Finding[]> {
  const skip = skipped(bundle, 'asset_reference_integrity', 'asset product, root, reference, and price list');
  if (skip) return [skip];
  return [await queryReferenceGaps(bundle, conn)];
}

/** Query bundle assets that are missing a product, root, reference, or price list. */
async function queryReferenceGaps(bundle: CartAssetBundle, conn: OrgReader): Promise<Finding> {
  let records: AssetRow[];
  try {
    records = await queryBundleAssets<AssetRow>(
      conn,
      bundle,
      'SELECT Id, Name, Product2Id, vlocity_cmt__RootItemId__c, vlocity_cmt__AssetReferenceId__c, vlocity_cmt__PriceListId__c',
      'Product2Id = NULL OR vlocity_cmt__RootItemId__c = NULL OR vlocity_cmt__AssetReferenceId__c = NULL OR vlocity_cmt__PriceListId__c = NULL'
    );
  } catch (error) {
    return {
      check: 'asset_reference_integrity',
      status: 'error',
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
      ? `Found ${affectedRecords.length} asset(s) with a missing product, root item, asset reference, or price list`
      : 'Assets have a product, root item, asset reference, and price list',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

/** List the reference fields that are blank on one asset. */
function missingReferenceFields(record: AssetRow): string[] {
  const missing: string[] = [];
  if (!record.Product2Id) missing.push('Product');
  if (!record.vlocity_cmt__RootItemId__c) missing.push('RootItem');
  if (!record.vlocity_cmt__AssetReferenceId__c) missing.push('AssetReference');
  if (!record.vlocity_cmt__PriceListId__c) missing.push('PriceList');
  return missing;
}

/** Fail assets that are not Inactive and have a blank OrderProductId__c. */
export async function checkOriginatingOrderIntegrity(bundle: CartAssetBundle, conn: OrgReader): Promise<Finding[]> {
  const skip = skipped(bundle, 'asset_originating_order', 'assets with no originating order line');
  if (skip) return [skip];
  let records: AssetRow[];
  try {
    records = await queryBundleAssets<AssetRow>(
      conn,
      bundle,
      'SELECT Id, Name, vlocity_cmt__OrderProductId__c',
      "vlocity_cmt__OrderProductId__c = NULL AND Status != 'Inactive'"
    );
  } catch (error) {
    return [
      {
        check: 'asset_originating_order',
        status: 'error',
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

/** Fail assets whose provisioning status is Active and whose price or quantity is missing. */
export async function checkPriceAndQuantityIntegrity(bundle: CartAssetBundle, conn: OrgReader): Promise<Finding[]> {
  const skip = skipped(bundle, 'asset_price_quantity', 'asset price and quantity');
  if (skip) return [skip];
  let records: AssetRow[];
  try {
    records = await queryBundleAssets<AssetRow>(
      conn,
      bundle,
      'SELECT Id, Name, Price, Quantity',
      "(Price = NULL OR Quantity = NULL OR Quantity = 0) AND vlocity_cmt__ProvisioningStatus__c = 'Active'"
    );
  } catch (error) {
    return [
      {
        check: 'asset_price_quantity',
        status: 'error',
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

/** Describe whether price, quantity, or both are missing. */
function priceQuantityIssue(record: AssetRow): string {
  const issues: string[] = [];
  if (numberOrNull(record.Price) == null) issues.push('Price is blank');
  const quantity = numberOrNull(record.Quantity);
  if (quantity == null || quantity === 0) issues.push('Quantity is blank or zero');
  return issues.join(', ');
}
