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
import { CatalogCheck } from '../display-diagnostic.js';
import { forEachBundleAsset, queryBundleAssets, bundleSkip, CartAssetBundle } from './asset-bundle.js';
import {
  checkAssetReferenceIntegrity,
  checkMigratedLineNumberFormat,
  checkOriginatingOrderIntegrity,
  checkPriceAndQuantityIntegrity,
} from './asset-macd-check.js';
import { countAssetBundle } from './bundle-count.js';

type Asset = {
  Id: string;
  Name: string;
  vlocity_cmt__LineNumber__c?: string | null;
};

/** Return the Error message, or the text of any other thrown value. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Turn a bundle skip into the finding list a check returns, or undefined when the bundle can be
 * checked.
 */
function skipped(bundle: CartAssetBundle, check: string, subject: string): Finding[] | undefined {
  const finding = bundleSkip(bundle, check, subject);
  return finding ? [finding] : undefined;
}

const ASSET_BUNDLE_COUNT =
  'Count line numbers and attributes in each Asset bundle from AttributeSelectedValues__c, or from JSONAttribute__c when AttributeSelectedValues__c is blank';

const ASSET_LINE_NUMBER_CHECK =
  'Check that LineNumber__c is populated and unique on Asset records, and records created by Migration User use the 0001.0001 format';

const ASSET_PARENT_CHECK = 'Check that ParentItemId__c is populated on Asset records with a child LineNumber__c';

const ASSET_REFERENCE_CHECK =
  'Check that Product2Id, RootItemId__c, AssetReferenceId__c, and PriceListId__c are populated on Asset records';

const ASSET_COMMERCIAL_CHECK =
  'Check that OrderProductId__c is populated on Asset records when Status is not Inactive, and Price and Quantity are populated when ProvisioningStatus__c is Active';

/** Return a failed asset check when the cart bundle could not be resolved. */
export function unreadableBundleChecks(loadError: string): CatalogCheck[] {
  return [
    {
      label: 'Asset',
      validations: ['Check the root asset bundle linked from the cart line items'],
      findings: [
        {
          check: 'asset_bundle',
          status: 'error',
          message: `Failed to resolve the root asset bundle: ${loadError}`,
        },
      ],
    },
  ];
}

/** Run asset bundle, line number, parent, reference, and commercial checks. */
export async function checkAssetRecords(bundle: CartAssetBundle, conn: OrgReader): Promise<CatalogCheck[]> {
  const assets = await countAssetBundle(bundle, conn);
  if (assets.kind === 'empty') return [];
  if (assets.kind === 'error') {
    return [{ label: 'Asset', validations: [ASSET_BUNDLE_COUNT], findings: [assets.finding] }];
  }
  return [
    { label: 'Asset', validations: [ASSET_BUNDLE_COUNT], findings: [assets.finding] },
    {
      label: 'Asset',
      validations: [ASSET_LINE_NUMBER_CHECK],
      findings: await checkLineNumberIntegrity(bundle, conn),
    },
    {
      label: 'Asset',
      validations: [ASSET_PARENT_CHECK],
      findings: await checkParentIntegrity(bundle, conn),
    },
    {
      label: 'Asset',
      validations: [ASSET_REFERENCE_CHECK],
      findings: await checkAssetReferenceIntegrity(bundle, conn),
    },
    {
      label: 'Asset',
      validations: [ASSET_COMMERCIAL_CHECK],
      findings: await checkCommercialIntegrity(bundle, conn),
    },
  ];
}

/** Combine several findings into one, failing when any part failed. */
function mergeFindings(check: string, parts: Finding[], passMessage: string): Finding {
  const problems = parts.filter((part) => part.status !== 'pass');
  if (problems.length === 0) return { check, status: 'pass', message: passMessage };
  const affectedRecords = problems.flatMap((part) => part.affectedRecords ?? []);
  return {
    check,
    status: problems.some((part) => part.status === 'fail') ? 'fail' : 'warning',
    message: problems.map((part) => part.message).join(' '),
    affectedRecords: affectedRecords.length > 0 ? affectedRecords : undefined,
  };
}

/**
 * Check that asset line numbers are populated, unique, and padded on records created by Migration
 * User.
 */
async function checkLineNumberIntegrity(bundle: CartAssetBundle, conn: OrgReader): Promise<Finding[]> {
  const skip = skipped(bundle, 'asset_line_number_integrity', 'asset line numbers');
  if (skip) return skip;
  return [
    mergeFindings(
      'asset_line_number_integrity',
      [
        await checkDuplicateLineNumbers(bundle, conn),
        await checkAssetMissingLineNumber(bundle, conn),
        await checkMigratedLineNumberFormat(bundle, conn),
      ],
      'Asset line numbers are populated and unique, and migrated assets use the 0001.0001 format'
    ),
  ];
}

/** Check ParentItemId__c on assets whose line number is a child. */
async function checkParentIntegrity(bundle: CartAssetBundle, conn: OrgReader): Promise<Finding[]> {
  return (
    skipped(bundle, 'child_asset_parent_integrity', 'asset parent items') ?? [
      await checkChildAssetParentFields(bundle, conn),
    ]
  );
}

/** Check originating order line, price, and quantity on assets in the bundle. */
async function checkCommercialIntegrity(bundle: CartAssetBundle, conn: OrgReader): Promise<Finding[]> {
  const skip = skipped(bundle, 'asset_commercial', 'asset order line, price, and quantity');
  if (skip) return skip;
  const [orderLines, prices] = await Promise.all([
    checkOriginatingOrderIntegrity(bundle, conn),
    checkPriceAndQuantityIntegrity(bundle, conn),
  ]);
  return [
    mergeFindings(
      'asset_commercial',
      [...orderLines, ...prices],
      'Active assets have an originating order line, a price, and a non-zero quantity'
    ),
  ];
}

/**
 * Fail when the same line number appears on more than one asset under the same bundle. Line numbers are
 * scoped to a bundle, so two roots from different original orders can both be 0001. Blank line numbers
 * are reported by the missing-line-number check and skipped here.
 */
async function checkDuplicateLineNumbers(bundle: CartAssetBundle, conn: OrgReader): Promise<Finding> {
  type Row = {
    Id: string;
    vlocity_cmt__LineNumber__c?: string | null;
    vlocity_cmt__RootItemId__c?: string | null;
    vlocity_cmt__AssetReferenceId__c?: string | null;
  };
  const groups = new Map<string, { lineNumber: string; ids: string[] }>();
  try {
    await forEachBundleAsset<Row>(
      conn,
      bundle,
      'SELECT Id, vlocity_cmt__LineNumber__c, vlocity_cmt__RootItemId__c, vlocity_cmt__AssetReferenceId__c',
      (record) => {
        const lineNumber = record.vlocity_cmt__LineNumber__c?.trim();
        if (!lineNumber) return;
        const root = [record.vlocity_cmt__RootItemId__c, record.vlocity_cmt__AssetReferenceId__c, record.Id]
          .map((value) => value?.trim())
          .find((value) => value);
        const key = `${root ?? record.Id}\u0000${lineNumber}`;
        const group = groups.get(key) ?? { lineNumber, ids: [] };
        group.ids.push(record.Id);
        groups.set(key, group);
      }
    );
  } catch (error) {
    return {
      check: 'duplicate_line_numbers',
      status: 'error',
      message: `Failed to check duplicate line numbers: ${errorMessage(error)}`,
    };
  }
  const duplicates = [...groups.values()].filter((group) => group.ids.length > 1);
  const affectedRecords: AffectedRecord[] = duplicates.flatMap((group) =>
    group.ids.map((id) => ({ id, lineNumber: group.lineNumber, assetCount: group.ids.length }))
  );
  const hasIssues = duplicates.length > 0;
  return {
    check: 'duplicate_line_numbers',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${duplicates.length} duplicate line number(s) on assets`
      : 'No duplicate line numbers found on assets',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

/** Fail assets in the bundle whose LineNumber__c is blank. */
async function checkAssetMissingLineNumber(bundle: CartAssetBundle, conn: OrgReader): Promise<Finding> {
  let records: Asset[];
  try {
    records = await queryBundleAssets<Asset>(
      conn,
      bundle,
      'SELECT Id, Name, vlocity_cmt__LineNumber__c',
      'vlocity_cmt__LineNumber__c = NULL'
    );
  } catch (error) {
    return {
      check: 'asset_line_number_integrity',
      status: 'error',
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

/** Fail child assets whose ParentItemId__c is blank. */
async function checkChildAssetParentFields(bundle: CartAssetBundle, conn: OrgReader): Promise<Finding> {
  let records: Asset[];
  try {
    records = await queryBundleAssets<Asset>(
      conn,
      bundle,
      'SELECT Id, Name, vlocity_cmt__LineNumber__c, vlocity_cmt__ParentItemId__c',
      "vlocity_cmt__LineNumber__c LIKE '%.%' AND vlocity_cmt__ParentItemId__c = NULL"
    );
  } catch (error) {
    return {
      check: 'child_asset_parent_integrity',
      status: 'error',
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
