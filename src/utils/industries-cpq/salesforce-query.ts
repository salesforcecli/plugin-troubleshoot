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
import { applyCpqNamespace, CPQ_NAMESPACE, DEFAULT_CPQ_NAMESPACE, remapRecordKeys } from './cpq-namespace.js';
import type { OrgReader } from './org-reader.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const sharedMessages = Messages.loadMessages('@salesforce/plugin-troubleshoot', 'shared');

const BULK_POLL_INTERVAL_MS = 1000;
const LOOKUP_MAX_RECORDS = 2000;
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
 * Bulk Query does not allow OFFSET, GROUP BY, TYPEOF, aggregate functions, or parent-to-child subqueries.
 *
 * @param connection Read-only org connection used for the bulk query
 * @param soql SOQL statement. Clauses Bulk API 2.0 does not run are rejected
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
 * Run a SOQL query for a few records, such as one row read by Id, over the REST query endpoint. It
 * costs one request. A Bulk API 2.0 job needs create, poll, and download calls, so use this only
 * when the result is known to be small. It reads at most 2,000 records.
 *
 * @param connection Read-only org connection used for the query
 * @param soql SOQL statement written with canonical vlocity_cmt names
 *
 */
export async function executeLookup<T extends Record<string, unknown> = Record<string, unknown>>(
  connection: OrgReader,
  soql: string
): Promise<T[]> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= BULK_ATTEMPTS; attempt += 1) {
    try {
      // The reader maps the namespace in the statement and in the result keys.
      // eslint-disable-next-line no-await-in-loop
      const result = await connection.query<T>(soql, { autoFetch: true, maxFetch: LOOKUP_MAX_RECORDS });
      return result.records.map((record) => {
        const fields: Record<string, unknown> = { ...record };
        delete fields.attributes;
        return fields as T;
      });
    } catch (error) {
      lastError = error;
      if (attempt === BULK_ATTEMPTS || !transientBulkError(error)) throw error;
      // eslint-disable-next-line no-await-in-loop
      await delay(attempt * 1000);
    }
  }
  throw lastError;
}

/**
 * Stream a Bulk API 2.0 query. Use this when the result can be millions of rows
 * and only a summary or a filtered subset needs to be kept.
 *
 * @param connection Read-only org connection used for the bulk query
 * @param soql SOQL statement. Clauses Bulk API 2.0 does not run are rejected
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
 * Quote values for a SOQL IN list.
 *
 * @param values Raw ids or text, each escaped and single-quoted
 *
 */
export function soqlInList(values: string[]): string {
  return values.map((value) => `'${escapeSoqlString(value)}'`).join(',');
}

/**
 * Split values into slices small enough for one SOQL statement. Ids are about 21 characters each, so
 * the default keeps an IN list far below the 100,000 character limit.
 *
 * @param values Values to split
 * @param size Largest slice length
 *
 */
export function toChunks<T>(values: T[], size = 100): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) chunks.push(values.slice(index, index + size));
  return chunks;
}

/**
 * True for a boolean true or the string "true". Bulk API 2.0 returns CSV, so checkbox fields arrive as strings.
 *
 * @param value Checkbox field value, which may be a boolean or the text "true"/"false"
 *
 */
export function isTrue(value: unknown): boolean {
  return value === true || (typeof value === 'string' && value.trim().toLowerCase() === 'true');
}

/**
 * True for a boolean false or the string "false".
 *
 * @param value Checkbox field value, which may be a boolean or the text "true"/"false"
 *
 */
export function isFalse(value: unknown): boolean {
  return value === false || (typeof value === 'string' && value.trim().toLowerCase() === 'false');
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
 * Reject the clauses Bulk API 2.0 does not run, so a query that cannot work fails loudly instead of
 * changing meaning. LIMIT is allowed.
 *
 * @param soql SOQL statement about to be sent as a bulk query
 *
 */
function toBulkSoql(soql: string): string {
  const unsupported = /\b(OFFSET|GROUP\s+BY|TYPEOF)\b/i.exec(soql);
  if (unsupported) {
    throw sharedMessages.createError('error.BulkClauseUnsupported', [unsupported[1].toUpperCase()]);
  }
  return soql.trim();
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
      : (remapRecordKeys(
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
