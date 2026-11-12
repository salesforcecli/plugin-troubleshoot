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
import { escapeSoqlString, executeQuery, forEachQueryRecord } from '../salesforce-query.js';
import {
  checkAssetReferenceIntegrity,
  checkInventoryAccountIntegrity,
  checkMigratedLineNumberFormat,
  checkOriginatingOrderIntegrity,
  checkPriceAndQuantityIntegrity,
} from './asset-macd-check.js';

type Asset = {
  Id: string;
  Name: string;
  vlocity_cmt__LineNumber__c?: string | null;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function missingAccount(check: string, subject: string): Finding {
  return {
    check,
    status: 'warning',
    message: `Pass --account-id to check ${subject}`,
  };
}

export async function checkAssetRecords(accountId: string | undefined, conn: Connection): Promise<CatalogCheck[]> {
  return [
    { label: 'Check Asset records for LineNumber__c', findings: await checkLineNumberIntegrity(accountId, conn) },
    {
      label: 'Check Asset records for ParentItemId__c and RootItemId__c',
      findings: await checkRootAndParentIntegrity(accountId, conn),
    },
    {
      label: 'Check Asset records for Product2Id, RootItemId__c, AssetReferenceId__c, and LineNumber__c',
      findings: await checkAssetReferenceIntegrity(accountId, conn),
    },
    {
      label: 'Check Asset records for OrderProductId__c',
      findings: await checkOriginatingOrderIntegrity(accountId, conn),
    },
    {
      label: 'Check Asset records for Price, Quantity, and ProvisioningStatus__c',
      findings: await checkPriceAndQuantityIntegrity(accountId, conn),
    },
    {
      label:
        'Check InventoryItem__c records for ServiceAccountId__c and BillingAccountId__c, and InventoryItemDecompositionRelationship__c records for AccountId__c',
      findings: await checkInventoryAccountIntegrity(accountId, conn),
    },
    { label: 'Check Asset records for PriceListId__c', findings: await checkPriceListIntegrity(accountId, conn) },
  ];
}

async function checkLineNumberIntegrity(accountId: string | undefined, conn: Connection): Promise<Finding[]> {
  if (!accountId) return [missingAccount('asset_line_number_integrity', 'asset line numbers')];
  return [
    await checkDuplicateLineNumbers(accountId, conn),
    await checkAssetMissingLineNumber(accountId, conn),
    await checkMigratedLineNumberFormat(accountId, conn),
  ];
}

async function checkRootAndParentIntegrity(accountId: string | undefined, conn: Connection): Promise<Finding[]> {
  if (!accountId) return [missingAccount('child_asset_parent_integrity', 'asset parent and root items')];
  return [await checkChildAssetParentFields(accountId, conn), await checkMissingRootItemId(accountId, conn)];
}

async function checkPriceListIntegrity(accountId: string | undefined, conn: Connection): Promise<Finding[]> {
  if (!accountId) return [missingAccount('missing_price_list', 'asset price lists')];
  return [await checkMissingPriceList(accountId, conn)];
}

async function checkDuplicateLineNumbers(accountId: string, conn: Connection): Promise<Finding> {
  const escapedAccountId = escapeSoqlString(accountId);
  const counts = new Map<string, number>();
  try {
    await forEachQueryRecord<{ LineNumber__c?: string | null }>(
      conn,
      `SELECT LineNumber__c FROM Asset WHERE AccountId='${escapedAccountId}'`,
      (record) => {
        const lineNumber = record.LineNumber__c ?? 'NULL';
        counts.set(lineNumber, (counts.get(lineNumber) ?? 0) + 1);
      }
    );
  } catch (error) {
    return {
      check: 'duplicate_line_numbers',
      status: 'fail',
      message: `Failed to check duplicate line numbers: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([lineNumber, assetCount]) => ({
      id: 'N/A',
      lineNumber,
      assetCount,
    }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'duplicate_line_numbers',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} duplicate line number(s) on assets`
      : 'No duplicate line numbers found on assets',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

async function checkAssetMissingLineNumber(accountId: string, conn: Connection): Promise<Finding> {
  const escapedAccountId = escapeSoqlString(accountId);
  let records: Asset[];
  try {
    records = await executeQuery<Asset>(
      conn,
      `SELECT Id, Name, vlocity_cmt__LineNumber__c FROM Asset WHERE AccountId='${escapedAccountId}' AND vlocity_cmt__LineNumber__c = NULL`
    );
  } catch (error) {
    return {
      check: 'asset_line_number_integrity',
      status: 'fail',
      message: `Failed to check null line numbers on Asset: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({ id: record.Id, name: record.Name }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'asset_line_number_integrity',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} Asset record(s) with null LineNumber`
      : 'All Assets have LineNumber populated',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

async function checkChildAssetParentFields(accountId: string, conn: Connection): Promise<Finding> {
  const escapedAccountId = escapeSoqlString(accountId);
  const soql = `SELECT Id, Name, vlocity_cmt__LineNumber__c, vlocity_cmt__ParentItemId__c FROM Asset WHERE AccountId='${escapedAccountId}' AND vlocity_cmt__LineNumber__c LIKE '%.%' AND vlocity_cmt__ParentItemId__c = NULL`;
  let records: Asset[];
  try {
    records = await executeQuery<Asset>(conn, soql);
  } catch (error) {
    return {
      check: 'child_asset_parent_integrity',
      status: 'fail',
      message: `Failed to check child asset parent integrity: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.Name,
    lineNumber: record.vlocity_cmt__LineNumber__c ?? 'N/A',
  }));
  const hasIssues = affectedRecords.length > 0;
  const message = hasIssues
    ? `Found ${affectedRecords.length} child asset(s) with missing parent item ID`
    : 'All child assets have parent item ID populated';
  return {
    check: 'child_asset_parent_integrity',
    status: hasIssues ? 'fail' : 'pass',
    message,
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

async function checkMissingRootItemId(accountId: string, conn: Connection): Promise<Finding> {
  const escapedAccountId = escapeSoqlString(accountId);
  const soql = `SELECT Id, Name, vlocity_cmt__LineNumber__c, vlocity_cmt__RootItemId__c FROM Asset WHERE AccountId='${escapedAccountId}' AND vlocity_cmt__ParentItemId__c != NULL AND vlocity_cmt__RootItemId__c = NULL`;
  let records: Asset[];
  try {
    records = await executeQuery<Asset>(conn, soql);
  } catch (error) {
    return {
      check: 'missing_root_item_id',
      status: 'fail',
      message: `Failed to check missing root item ID: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.Name,
    lineNumber: record.vlocity_cmt__LineNumber__c ?? 'N/A',
  }));
  const hasIssues = affectedRecords.length > 0;
  const message = hasIssues
    ? `Found ${affectedRecords.length} child asset(s) with missing RootItemId__c (can cause null object reference during Assetize/partial assetization)`
    : 'All child assets have RootItemId__c populated';
  return {
    check: 'missing_root_item_id',
    status: hasIssues ? 'fail' : 'pass',
    message,
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

async function checkMissingPriceList(accountId: string, conn: Connection): Promise<Finding> {
  const escapedAccountId = escapeSoqlString(accountId);
  const soql = `SELECT Id, Name, vlocity_cmt__PriceListId__c FROM Asset WHERE AccountId='${escapedAccountId}' AND vlocity_cmt__PriceListId__c = NULL`;
  let records: Asset[];
  try {
    records = await executeQuery<Asset>(conn, soql);
  } catch (error) {
    return {
      check: 'missing_price_list',
      status: 'fail',
      message: `Failed to check missing price lists: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({ id: record.Id, name: record.Name }));
  const hasIssues = affectedRecords.length > 0;
  const message = hasIssues
    ? `Found ${affectedRecords.length} asset(s) with missing price list`
    : 'All assets have price list populated';
  return {
    check: 'missing_price_list',
    status: hasIssues ? 'fail' : 'pass',
    message,
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}
