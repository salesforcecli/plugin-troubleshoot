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
import { normalizeLineNumber } from '../salesforce-query.js';
import { countAttributesInJson } from './industries-line-item-diagnostics.js';
import { CartAssetBundle, queryBundleAssets } from './asset-bundle.js';

const SELECTED_VALUES = 'vlocity_cmt__AttributeSelectedValues__c';
const JSON_ATTRIBUTE = 'vlocity_cmt__JSONAttribute__c';
const LINE_NUMBER = 'vlocity_cmt__LineNumber__c';
const ROOT_ITEM = 'vlocity_cmt__RootItemId__c';
const ASSET_REFERENCE = 'vlocity_cmt__AssetReferenceId__c';

export type BundleMember = {
  id: string;
  bundleKey: string;
  name?: string;
  lineNumber?: string;
  attributeCount: number;
  attributeSource?: string;
  issue?: string;
};

type AttributeFields = {
  hasSelectedValues: boolean;
  hasJson: boolean;
};

type CountedRecord = {
  Id: string;
  Name?: string | null;
  Product2?: { Name?: string | null } | null;
  vlocity_cmt__LineNumber__c?: string | null;
  vlocity_cmt__RootItemId__c?: string | null;
  vlocity_cmt__AssetReferenceId__c?: string | null;
  vlocity_cmt__AttributeSelectedValues__c?: string | null;
  vlocity_cmt__JSONAttribute__c?: string | null;
};

export type BundleCount = { kind: 'empty' } | { kind: 'ready'; finding: Finding } | { kind: 'error'; finding: Finding };

/** Format bundle, line, and attribute totals, then one line per record. */
export function bundleAttributeReport(members: BundleMember[]): string {
  const byBundle = new Map<string, BundleMember[]>();
  for (const member of members) {
    const rows = byBundle.get(member.bundleKey) ?? [];
    rows.push(member);
    byBundle.set(member.bundleKey, rows);
  }
  const attributeCount = members.reduce((sum, member) => sum + member.attributeCount, 0);
  const lines = [`${byBundle.size} bundle(s), ${members.length} line number(s), ${attributeCount} attribute(s)`];
  for (const [key, rows] of byBundle) {
    const attributes = rows.reduce((sum, row) => sum + row.attributeCount, 0);
    lines.push(`${indent(1)}bundle ${key}: ${rows.length} line number(s), ${attributes} attribute(s)`);
    const ordered = [...rows].sort((left, right) => (left.lineNumber ?? '').localeCompare(right.lineNumber ?? ''));
    for (const row of ordered) lines.push(`${indent(1 + lineDepth(row.lineNumber))}${memberLine(row)}`);
  }
  return lines.join('\n');
}

/** Indent one level per line-number segment, with the bundle itself one level under the summary. */
function indent(depth: number): string {
  return '  '.repeat(depth);
}

/** Count dot-separated line-number segments. A blank line number sits directly under its bundle. */
function lineDepth(lineNumber: string | undefined): number {
  const segments = lineNumber?.split('.').filter((part) => part.length > 0).length ?? 0;
  return Math.max(segments, 1);
}

/** Count line numbers and attributes on assets in the cart bundle. */
export async function countAssetBundle(bundle: CartAssetBundle, conn: OrgReader): Promise<BundleCount> {
  try {
    const fields = await attributeFields(conn, 'Asset');
    const rows = await queryBundleAssets<CountedRecord>(conn, bundle, assetSelect(fields));
    if (rows.length === 0) return { kind: 'empty' };
    const members = rows.map((row) => memberFrom(row, bundleKey(row), fields));
    return { kind: 'ready', finding: countFinding('asset_bundle_count', 'Asset', members, fields) };
  } catch (error) {
    return { kind: 'error', finding: failedCount('asset_bundle_count', 'Asset', error) };
  }
}

/** Format one bundle member for the count report. */
function memberLine(member: BundleMember): string {
  const parts = [`${member.attributeCount} attributes`];
  if (member.attributeSource) parts.push(member.attributeSource);
  if (member.name) parts.push(member.name);
  if (member.lineNumber) parts.push(`line ${member.lineNumber}`);
  if (member.issue) parts.push(member.issue);
  return `id=${member.id} (${parts.join(', ')})`;
}

/** Choose the asset bundle key from the root item, then the asset reference, then the record id. */
function bundleKey(row: CountedRecord): string {
  const root = row.vlocity_cmt__RootItemId__c?.trim();
  if (root) return root;
  const reference = row.vlocity_cmt__AssetReferenceId__c?.trim();
  if (reference) return reference;
  return row.Id;
}

/** Build one bundle member, including its attribute count and any JSON problem. */
function memberFrom(row: CountedRecord, key: string, fields: AttributeFields): BundleMember {
  const counted = countRecordAttributes(row, fields);
  const lineNumber = normalizeLineNumber(row.vlocity_cmt__LineNumber__c);
  return {
    id: row.Id,
    bundleKey: key,
    name: row.Product2?.Name ?? row.Name ?? undefined,
    lineNumber: lineNumber === '' ? undefined : lineNumber,
    attributeCount: counted.count,
    attributeSource: counted.source,
    issue: counted.issue,
  };
}

/** Count attributes from selected values when present, otherwise from JSON attribute. */
function countRecordAttributes(
  row: CountedRecord,
  fields: AttributeFields
): { count: number; source?: string; issue?: string } {
  const selected = row.vlocity_cmt__AttributeSelectedValues__c?.trim() ?? '';
  const json = row.vlocity_cmt__JSONAttribute__c?.trim() ?? '';
  const useSelected = fields.hasSelectedValues && selected !== '';
  let source: string | undefined;
  if (useSelected) source = SELECTED_VALUES;
  else if (fields.hasJson) source = JSON_ATTRIBUTE;
  if (!fields.hasSelectedValues && !fields.hasJson) {
    return { count: 0, issue: `${SELECTED_VALUES} and ${JSON_ATTRIBUTE} are not on this object` };
  }
  const raw = useSelected ? selected : json;
  if (raw === '') return { count: 0, source };
  const count = countAttributesInJson(raw);
  if (count === undefined) return { count: 0, source, issue: `${source ?? 'Attribute JSON'} is not valid JSON` };
  return { count, source };
}

/** Build the count finding, warning when attribute fields are missing or JSON could not be read. */
function countFinding(check: string, objectLabel: string, members: BundleMember[], fields: AttributeFields): Finding {
  const attributeCount = members.reduce((sum, member) => sum + member.attributeCount, 0);
  const invalid = members.filter((member) => member.issue).length;
  const missingFields = !fields.hasSelectedValues && !fields.hasJson;
  let message = `${members.length} line number(s), ${attributeCount} attribute(s)`;
  if (missingFields) {
    message = `${objectLabel} has no ${SELECTED_VALUES} or ${JSON_ATTRIBUTE}; counted line numbers only`;
  } else if (invalid > 0) {
    message = `Found ${invalid} ${objectLabel} record(s) whose attribute JSON could not be read`;
  }
  return {
    check,
    status: missingFields || invalid > 0 ? 'warning' : 'pass',
    message,
    details: {
      totalLineItems: members.length,
      totalAttributes: attributeCount,
      report: bundleAttributeReport(members),
    },
  };
}

/** Build a fail finding when a bundle count query throws. */
function failedCount(check: string, objectLabel: string, error: unknown): Finding {
  const message = error instanceof Error ? error.message : String(error);
  return { check, status: 'error', message: `Failed to count ${objectLabel} bundle attributes: ${message}` };
}

/** Detect whether the object has AttributeSelectedValues__c and JSONAttribute__c. */
async function attributeFields(conn: OrgReader, objectName: string): Promise<AttributeFields> {
  const described = await conn.describe(objectName);
  const names = new Set(described.fields.map((field) => field.name));
  return { hasSelectedValues: names.has(SELECTED_VALUES), hasJson: names.has(JSON_ATTRIBUTE) };
}

/** Select the asset fields needed for the count, including attribute fields that exist. */
function assetSelect(fields: AttributeFields): string {
  const select = ['Id', 'Name', 'Product2.Name', ROOT_ITEM, ASSET_REFERENCE, LINE_NUMBER];
  if (fields.hasSelectedValues) select.push(SELECTED_VALUES);
  if (fields.hasJson) select.push(JSON_ATTRIBUTE);
  return `SELECT ${select.join(', ')}`;
}
