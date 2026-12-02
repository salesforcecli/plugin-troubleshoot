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
import { Finding } from '../../../types/diagnostic-results.js';
import { escapeSoqlString, executeQuery, forEachQueryRecord } from '../salesforce-query.js';
import { CartContext } from './industries-line-item-diagnostics.js';

const ROOT_FIELD = 'vlocity_cmt__RootItemId__c';
const REFERENCE_FIELD = 'vlocity_cmt__AssetReferenceId__c';
const LINE_FIELD = 'vlocity_cmt__LineNumber__c';
const BUNDLE_CHUNK = 100;

/**
 * Root keys taken from the cart line items. An asset is in the bundle when its
 * AssetReferenceId__c or RootItemId__c is one of these keys.
 */
export type CartAssetBundle = {
  rootRefs: string[];
  loadError?: string;
};

type LineLink = {
  Id?: string;
  vlocity_cmt__LineNumber__c?: string | null;
  vlocity_cmt__RootItemId__c?: string | null;
  vlocity_cmt__AssetReferenceId__c?: string | null;
};

/** Read root and asset-reference ids from the cart line items that identify the asset bundle. */
export async function resolveCartAssetBundle(
  cartId: string,
  context: CartContext,
  conn: OrgReader
): Promise<CartAssetBundle> {
  let fieldNames: Set<string>;
  try {
    const described = await conn.describe(context.lineItemObject);
    fieldNames = new Set(described.fields.map((field) => field.name));
  } catch (error) {
    return { rootRefs: [], loadError: errorMessage(error) };
  }
  const selected = ['Id', ...[ROOT_FIELD, REFERENCE_FIELD, LINE_FIELD].filter((field) => fieldNames.has(field))];
  let items: LineLink[];
  try {
    items = await executeQuery<LineLink>(
      conn,
      `SELECT ${selected.join(', ')} FROM ${context.lineItemObject} WHERE ${context.cartIdField}='${escapeSoqlString(
        cartId
      )}'`
    );
  } catch (error) {
    return { rootRefs: [], loadError: errorMessage(error) };
  }
  const refs = new Set(rootReferences(items));
  if (context.cartType === 'Order') {
    try {
      for (const ref of await rootsFromOrderProducts(conn, items)) refs.add(ref);
    } catch (error) {
      return { rootRefs: [], loadError: errorMessage(error) };
    }
  }
  return { rootRefs: [...refs] };
}

/**
 * Find assets whose OrderProductId__c is an order item in the cart, and return the root key of each
 * asset's bundle: its RootItemId__c, or its own id when it is the root asset.
 */
async function rootsFromOrderProducts(conn: OrgReader, items: Array<LineLink & { Id?: string }>): Promise<string[]> {
  const ids = items.map((item) => item.Id).filter((id): id is string => Boolean(id));
  const roots = new Set<string>();
  for (let index = 0; index < ids.length; index += BUNDLE_CHUNK) {
    // Each chunk is its own query so a large cart stays inside the SOQL length limit.
    // eslint-disable-next-line no-await-in-loop
    const assets = await executeQuery<{ Id: string; vlocity_cmt__RootItemId__c?: string | null }>(
      conn,
      `SELECT Id, ${ROOT_FIELD} FROM Asset WHERE vlocity_cmt__OrderProductId__c IN (${inList(
        ids.slice(index, index + BUNDLE_CHUNK)
      )})`
    );
    for (const asset of assets) {
      const root = (asset[ROOT_FIELD] ?? '').trim();
      roots.add(root.length > 0 ? root : asset.Id);
    }
  }
  return [...roots];
}

/** Return a failure when the bundle could not be loaded, or a warning when the cart has no root assets. */
export function bundleSkip(bundle: CartAssetBundle, check: string, subject: string): Finding | undefined {
  if (bundle.loadError) {
    return {
      check,
      status: 'error',
      message: `Failed to resolve the root asset bundle: ${bundle.loadError}`,
    };
  }
  if (bundle.rootRefs.length === 0) {
    return {
      check,
      status: 'warning',
      message: `No root asset bundle is linked to the cart line items; skipped ${subject}`,
    };
  }
  return undefined;
}

/** Make sure the select clause reads Id, so assets that match in more than one chunk can be counted once. */
function withId(selectClause: string): string {
  const fields = selectClause.trim().slice('SELECT'.length).split(',');
  return fields.some((field) => field.trim() === 'Id') ? selectClause : `SELECT Id,${fields.join(',')}`;
}

/** Query Asset rows whose reference or root id is in the cart bundle. Each asset is returned once. */
export async function queryBundleAssets<T extends Record<string, unknown>>(
  conn: OrgReader,
  bundle: CartAssetBundle,
  selectClause: string,
  extraWhere?: string
): Promise<T[]> {
  const records: T[] = [];
  await forEachBundleAsset<T>(conn, bundle, selectClause, (record) => records.push(record), extraWhere);
  return records;
}

/**
 * Visit each Asset in the cart bundle without keeping the full result. An asset can match in two chunks
 * (its AssetReferenceId__c in one and its RootItemId__c in another), so ids already seen are skipped.
 */
export async function forEachBundleAsset<T extends Record<string, unknown>>(
  conn: OrgReader,
  bundle: CartAssetBundle,
  selectClause: string,
  visit: (record: T) => void,
  extraWhere?: string
): Promise<void> {
  const seen = new Set<string>();
  const select = withId(selectClause);
  await eachBundleWhere(bundle, async (assetWhere) => {
    const where = extraWhere ? `${assetWhere} AND (${extraWhere})` : assetWhere;
    await forEachQueryRecord<T>(conn, `${select} FROM Asset WHERE ${where}`, (record) => {
      const id = record.Id;
      if (typeof id === 'string') {
        if (seen.has(id)) return;
        seen.add(id);
      }
      visit(record);
    });
  });
}

/** Collect RootItemId__c values and the AssetReferenceId__c of root line items. */
function rootReferences(items: LineLink[]): string[] {
  const refs = new Set<string>();
  for (const item of items) {
    const root = item.vlocity_cmt__RootItemId__c?.trim();
    if (root) refs.add(root);
    const lineNumber = item.vlocity_cmt__LineNumber__c?.trim() ?? '';
    const reference = item.vlocity_cmt__AssetReferenceId__c?.trim();
    if (reference && lineNumber !== '' && !lineNumber.includes('.')) refs.add(reference);
  }
  return [...refs];
}

/** Run the visitor once per chunk of root ids so the SOQL stays within the length limit. */
async function eachBundleWhere(bundle: CartAssetBundle, visit: (assetWhere: string) => Promise<void>): Promise<void> {
  for (let index = 0; index < bundle.rootRefs.length; index += BUNDLE_CHUNK) {
    const assetWhere = bundleWhere(bundle.rootRefs.slice(index, index + BUNDLE_CHUNK));
    // Each chunk is its own query so a large cart stays inside the SOQL length limit.
    // eslint-disable-next-line no-await-in-loop
    await visit(assetWhere);
  }
}

/** Match assets by reference id, root item id, or asset id when the root key is an asset id. */
function bundleWhere(rootRefs: string[]): string {
  const list = inList(rootRefs);
  const clauses = [`vlocity_cmt__AssetReferenceId__c IN (${list})`, `vlocity_cmt__RootItemId__c IN (${list})`];
  const assetIds = rootRefs.filter((ref) => /^02i[a-zA-Z0-9]{12}$/.test(ref) || /^02i[a-zA-Z0-9]{15}$/.test(ref));
  if (assetIds.length > 0) clauses.push(`Id IN (${inList(assetIds)})`);
  return `(${clauses.join(' OR ')})`;
}

/** Quote values for a SOQL IN list. */
function inList(values: string[]): string {
  return values.map((value) => `'${escapeSoqlString(value)}'`).join(',');
}

/** Return the Error message, or the text of any other thrown value. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
