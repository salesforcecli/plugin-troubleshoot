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
import { applyCpqNamespace, CPQ_NAMESPACE, DEFAULT_CPQ_NAMESPACE } from './cpq-namespace.js';
import type { OrgReader } from './org-reader.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const sharedMessages = Messages.loadMessages('@salesforce/plugin-troubleshoot', 'shared');

const BULK_POLL_INTERVAL_MS = 5000;
const BULK_POLL_TIMEOUT_MS = 60 * 60 * 1000;
const BULK_ATTEMPTS = 3;
const NAMESPACE_SEPARATOR = '__';

type BulkRecordStream = {
  on(event: 'record', listener: (record: Record<string, unknown>) => void): void;
  once(event: 'error', listener: (error: Error) => void): void;
  once(event: 'end', listener: () => void): void;
};

/**
 * Run a SOQL query with Bulk API 2.0 and return every record.
 * Bulk Query does not allow LIMIT, OFFSET, GROUP BY, or aggregate functions.
 *
 * @param connection Read-only org connection used for the bulk query
 * @param soql SOQL statement. A trailing LIMIT is removed before the query is sent
 *
 */
export async function executeQuery<T extends Record<string, unknown> = Record<string, unknown>>(
  connection: OrgReader,
  soql: string
): Promise<T[]> {
  const records: T[] = [];
  await forEachQueryRecord<T>(connection, soql, (record) => {
    records.push(record);
  });
  return records;
}

/**
 * Stream a Bulk API 2.0 query. Use this when the result can be millions of rows
 * and only a summary or a filtered subset needs to be kept.
 *
 * @param connection Read-only org connection used for the bulk query
 * @param soql SOQL statement. A trailing LIMIT is removed before the query is sent
 * @param visit Called once per record after namespace rewrite and blank-to-null normalization
 *
 */
export async function forEachQueryRecord<T extends Record<string, unknown> = Record<string, unknown>>(
  connection: OrgReader,
  soql: string,
  visit: (record: T) => void
): Promise<void> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= BULK_ATTEMPTS; attempt += 1) {
    let delivered = false;
    try {
      // A dropped connection is retried. The query is read-only, so repeating it is safe.
      // eslint-disable-next-line no-await-in-loop
      await streamBulkQuery<T>(connection, soql, (record) => {
        delivered = true;
        visit(record);
      });
      return;
    } catch (error) {
      lastError = error;
      if (attempt === BULK_ATTEMPTS || delivered || !transientBulkError(error)) throw error;
      // Back off before the next attempt; retries must run one after another.
      // eslint-disable-next-line no-await-in-loop
      await delay(attempt * 1000);
    }
  }
  throw lastError;
}

/**
 * Open one Bulk API 2.0 query and hand each row to the visitor after namespace rewrite and blank-to-
 * null normalization.
 *
 * @param connection Read-only org connection whose bulk2.query runs the statement
 * @param soql SOQL statement already written with canonical vlocity_cmt names
 * @param visit Called once per normalized record. An error here fails the query
 *
 */
async function streamBulkQuery<T extends Record<string, unknown>>(
  connection: OrgReader,
  soql: string,
  visit: (record: T) => void
): Promise<void> {
  const namespace = cpqNamespace(connection);
  const stream = (await connection.bulk2.query(toBulkSoql(applyCpqNamespace(soql, namespace)), {
    pollInterval: BULK_POLL_INTERVAL_MS,
    pollTimeout: BULK_POLL_TIMEOUT_MS,
  })) as unknown as BulkRecordStream;

  await new Promise<void>((resolve, reject) => {
    stream.once('error', reject);
    stream.once('end', resolve);
    stream.on('record', (record) => {
      try {
        visit(normalizeBulkRecord(record, namespace) as T);
      } catch (error) {
        reject(error instanceof Error ? error : sharedMessages.createError('error.BulkResultFailed'));
      }
    });
  });
}

/**
 * True when the failure looks like a dropped connection that a read-only query can retry.
 *
 * @param error Rejection from a bulk query attempt
 *
 */
function transientBulkError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up/i.test(message);
}

/**
 * Wait before the next bulk-query attempt.
 *
 * @param ms Delay in milliseconds before the promise resolves
 *
 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Escape SOQL string values to prevent injection.
 *
 * @param value Text placed inside a SOQL string literal
 *
 */
export function escapeSoqlString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/**
 * Normalize line number values (trim and handle nulls).
 *
 * @param value Line number field, which may be a string, number, boolean, null, or missing
 *
 */
export function normalizeLineNumber(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  return '';
}

/**
 * Parse a finite number, or return null when the value is blank or not numeric.
 *
 * @param value Field value parsed as a number
 *
 */
export function numberOrNull(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Read the namespace stored on a connection, defaulting to vlocity_cmt.
 *
 * @param connection Reader that may carry the CPQ namespace symbol
 *
 */
function cpqNamespace(connection: OrgReader): string {
  const value = (connection as OrgReader & { [CPQ_NAMESPACE]?: string })[CPQ_NAMESPACE];
  return typeof value === 'string' ? value : DEFAULT_CPQ_NAMESPACE;
}

/**
 * Drop a trailing LIMIT so the statement is legal for Bulk Query.
 *
 * @param soql SOQL statement that may end with LIMIT
 *
 */
function toBulkSoql(soql: string): string {
  return soql.replace(/\s+LIMIT\s+\d+\s*$/i, '').trim();
}

/**
 * Map a bulk row back to vlocity_cmt field names, turn blanks into null, and nest dotted relationship
 * fields.
 *
 * @param record One bulk-query row whose keys may use the org namespace
 * @param namespace Package namespace prefix currently on those keys
 *
 */
function normalizeBulkRecord(record: Record<string, unknown>, namespace: string): Record<string, unknown> {
  const canonical =
    namespace === DEFAULT_CPQ_NAMESPACE
      ? record
      : (remapKeys(
          record,
          `${namespace}${NAMESPACE_SEPARATOR}`,
          `${DEFAULT_CPQ_NAMESPACE}${NAMESPACE_SEPARATOR}`
        ) as Record<string, unknown>);
  return nestRelationshipFields(blankToNull(canonical) as Record<string, unknown>);
}

/**
 * Replace empty strings with null, including nested objects and arrays.
 *
 * @param value Record, array, or scalar returned by the bulk query
 *
 */
function blankToNull(value: unknown): unknown {
  if (value === '') return null;
  if (Array.isArray(value)) return value.map((item) => blankToNull(item));
  if (!isPlainRecord(value)) return value;
  const normalized: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    normalized[key] = blankToNull(child);
  }
  return normalized;
}

/**
 * Replace a namespace prefix on every object key, walking nested values.
 *
 * @param value Record, array, or scalar whose object keys may start with fromPrefix
 * @param fromPrefix Namespace prefix currently on the keys, including the trailing __
 * @param toPrefix Namespace prefix written in its place, including the trailing __
 *
 */
function remapKeys(value: unknown, fromPrefix: string, toPrefix: string): unknown {
  if (Array.isArray(value)) return value.map((item) => remapKeys(item, fromPrefix, toPrefix));
  if (!isPlainRecord(value)) return value;
  const remapped: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    remapped[key.replaceAll(fromPrefix, toPrefix)] = remapKeys(child, fromPrefix, toPrefix);
  }
  return remapped;
}

/**
 * Turn dotted bulk keys such as Parent.Name into nested objects.
 *
 * @param record Flat bulk row whose relationship fields use dotted keys
 *
 */
function nestRelationshipFields(record: Record<string, unknown>): Record<string, unknown> {
  const nested: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (!key.includes('.')) {
      nested[key] = value;
      continue;
    }
    assignPath(nested, key.split('.'), value);
  }
  return nested;
}

/**
 * Write a value at a dotted path, creating intermediate objects as needed.
 *
 * @param record Object that receives the nested value
 * @param parts Path segments from a dotted bulk key, in order
 * @param value Value stored at the last segment
 *
 */
function assignPath(record: Record<string, unknown>, parts: string[], value: unknown): void {
  let current = record;
  for (let index = 0; index < parts.length - 1; index += 1) {
    const part = parts[index];
    const existing = current[part];
    if (!isPlainRecord(existing)) {
      const next: Record<string, unknown> = {};
      current[part] = next;
      current = next;
    } else {
      current = existing;
    }
  }
  current[parts[parts.length - 1]] = value;
}

/**
 * True for a plain object, excluding arrays and class instances.
 *
 * @param value Value tested before it is walked as a record
 *
 */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
