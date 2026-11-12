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
import { applyCpqNamespace, CPQ_NAMESPACE, DEFAULT_CPQ_NAMESPACE } from './cpq-namespace.js';

const BULK_POLL_INTERVAL_MS = 5000;
const BULK_POLL_TIMEOUT_MS = 60 * 60 * 1000;
const NAMESPACE_SEPARATOR = '__';

type BulkRecordStream = {
  on(event: 'record', listener: (record: Record<string, unknown>) => void): void;
  once(event: 'error', listener: (error: Error) => void): void;
  once(event: 'end', listener: () => void): void;
};

/**
 * Run a SOQL query with Bulk API 2.0 and return every record.
 * Bulk Query does not allow LIMIT, OFFSET, GROUP BY, or aggregate functions.
 */
export async function executeQuery<T extends Record<string, unknown> = Record<string, unknown>>(
  connection: Connection,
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
 */
export async function forEachQueryRecord<T extends Record<string, unknown> = Record<string, unknown>>(
  connection: Connection,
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
        reject(error instanceof Error ? error : new Error('Bulk query result handler failed'));
      }
    });
  });
}

/**
 * Escape SOQL string values to prevent injection
 */
export function escapeSoqlString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/**
 * Normalize line number values (trim and handle nulls)
 */
export function normalizeLineNumber(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  return '';
}

export function numberOrNull(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function cpqNamespace(connection: Connection): string {
  const value = (connection as Connection & { [CPQ_NAMESPACE]?: string })[CPQ_NAMESPACE];
  return typeof value === 'string' ? value : DEFAULT_CPQ_NAMESPACE;
}

function toBulkSoql(soql: string): string {
  return soql.replace(/\s+LIMIT\s+\d+\s*$/i, '').trim();
}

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

function remapKeys(value: unknown, fromPrefix: string, toPrefix: string): unknown {
  if (Array.isArray(value)) return value.map((item) => remapKeys(item, fromPrefix, toPrefix));
  if (!isPlainRecord(value)) return value;
  const remapped: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    remapped[key.replaceAll(fromPrefix, toPrefix)] = remapKeys(child, fromPrefix, toPrefix);
  }
  return remapped;
}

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

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
