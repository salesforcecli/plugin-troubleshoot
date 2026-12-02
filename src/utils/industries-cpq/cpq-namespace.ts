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

import { type Interfaces } from '@oclif/core';
import { Connection, Messages } from '@salesforce/core';
import { Flags } from '@salesforce/sf-plugins-core';
import type { OrgReader } from './org-reader.js';

export const DEFAULT_CPQ_NAMESPACE = 'vlocity_cmt';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const sharedMessages = Messages.loadMessages('@salesforce/plugin-troubleshoot', 'shared');

/** Set on the namespaced connection so Bulk queries can rewrite SOQL and result keys. */
export const CPQ_NAMESPACE: unique symbol = Symbol.for('plugin-troubleshoot.cpqNamespace');

const NAMESPACE_SEPARATOR = '__';
const CANONICAL_PREFIX = `${DEFAULT_CPQ_NAMESPACE}${NAMESPACE_SEPARATOR}`;

/**
 * Build the namespace flag, defaulting to vlocity_cmt.
 *
 * @param summary Help text shown for the flag
 *
 */
export function cpqNamespaceFlag(summary: string): Interfaces.OptionFlag<string> {
  return Flags.string({
    summary,
    default: DEFAULT_CPQ_NAMESPACE,
  });
}

/**
 * Accept a package namespace and reject blanks, separators, and names that are not a valid identifier.
 *
 * @param namespace Flag value. Blank or omitted becomes vlocity_cmt
 *
 */
export function resolveCpqNamespace(namespace: string | undefined): string {
  const value = (namespace ?? DEFAULT_CPQ_NAMESPACE).trim();
  if (!/^[A-Za-z][A-Za-z0-9_]{0,14}$/.test(value) || value.includes(NAMESPACE_SEPARATOR)) {
    throw sharedMessages.createError('error.InvalidNamespace', [value], [DEFAULT_CPQ_NAMESPACE]);
  }
  return value;
}

/**
 * Replace the vlocity_cmt prefix in SOQL or API names with the requested namespace.
 *
 * @param value SOQL or an API name written against vlocity_cmt
 * @param namespace Package namespace that should appear instead of vlocity_cmt
 *
 */
export function applyCpqNamespace(value: string, namespace: string): string {
  if (namespace === DEFAULT_CPQ_NAMESPACE) return value;
  return value.replaceAll(CANONICAL_PREFIX, `${namespace}${NAMESPACE_SEPARATOR}`);
}

/**
 * Rewrite vlocity_cmt text in a result so printed output uses the requested namespace.
 *
 * @param value Result text or nested structure whose strings may contain vlocity_cmt
 * @param namespace Package namespace written in place of vlocity_cmt
 *
 */
export function presentCpqNamespace<T>(value: T, namespace: string): T {
  if (namespace === DEFAULT_CPQ_NAMESPACE) return value;
  return rewriteNamespaceText(value, namespace) as T;
}

/**
 * Checks are written against vlocity_cmt. This returns a reader with only query, describe, and
 * bulk query, rewrites those calls to the requested namespace, and maps result keys back.
 *
 * @param connection Org connection whose query, describe, and bulk query are wrapped
 * @param namespace Package namespace used on the org. vlocity_cmt leaves calls unchanged
 *
 */
export function withCpqNamespace(connection: Connection, namespace: string): OrgReader {
  const actualPrefix = `${namespace}${NAMESPACE_SEPARATOR}`;
  const reader = {
    query: (soql: string, options?: Parameters<Connection['query']>[1]): ReturnType<Connection['query']> => {
      const rewritten = applyCpqNamespace(soql, namespace);
      const pending = options === undefined ? connection.query(rewritten) : connection.query(rewritten, options);
      if (namespace === DEFAULT_CPQ_NAMESPACE) return pending;
      return Promise.resolve(pending).then((result) => ({
        ...result,
        records: remapRecordKeys(result.records, actualPrefix, CANONICAL_PREFIX),
      })) as unknown as ReturnType<Connection['query']>;
    },
    describe: (objectName: string): ReturnType<Connection['describe']> => {
      const pending = connection.describe(applyCpqNamespace(objectName, namespace));
      if (namespace === DEFAULT_CPQ_NAMESPACE) return pending;
      return pending.then((described) => ({
        ...described,
        fields: described.fields?.map((field) =>
          field.name.startsWith(actualPrefix)
            ? { ...field, name: CANONICAL_PREFIX + field.name.slice(actualPrefix.length) }
            : field
        ),
      }));
    },
    bulk2: {
      query: connection.bulk2.query.bind(connection.bulk2),
    },
  };
  if (namespace !== DEFAULT_CPQ_NAMESPACE) {
    Object.defineProperty(reader, CPQ_NAMESPACE, { value: namespace });
  }
  return reader as OrgReader;
}

/**
 * Replace the vlocity_cmt prefix in strings nested inside a printed result.
 *
 * @param value String, array, or object walked for vlocity_cmt text
 * @param namespace Package namespace written in place of vlocity_cmt
 *
 */
function rewriteNamespaceText(value: unknown, namespace: string): unknown {
  if (typeof value === 'string') return applyCpqNamespace(value, namespace);
  if (Array.isArray(value)) return value.map((item) => rewriteNamespaceText(item, namespace));
  if (!isPlainRecord(value)) return value;
  const rewritten: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    rewritten[key] = rewriteNamespaceText(child, namespace);
  }
  return rewritten;
}

/**
 * Swap a namespace prefix at the start of each dotted segment of a key, so `Ns__A__r.Ns__B__c` is
 * remapped but `Discount_Ns__c` is left alone. Prefixes compare without regard to case.
 *
 * @param key Field name or dotted relationship path
 * @param fromPrefix Namespace prefix currently on the key, including the trailing __
 * @param toPrefix Namespace prefix written in its place, including the trailing __
 *
 */
function remapKeyPrefix(key: string, fromPrefix: string, toPrefix: string): string {
  const from = fromPrefix.toLowerCase();
  return key
    .split('.')
    .map((segment) => (segment.toLowerCase().startsWith(from) ? toPrefix + segment.slice(fromPrefix.length) : segment))
    .join('.');
}

/**
 * Rename record keys from one namespace prefix to another, walking nested values, so checks can keep
 * their canonical field names.
 *
 * @param value Record, array, or scalar whose object keys may start with fromPrefix
 * @param fromPrefix Namespace prefix currently on the keys, including the trailing __
 * @param toPrefix Namespace prefix written in its place, including the trailing __
 *
 */
export function remapRecordKeys(value: unknown, fromPrefix: string, toPrefix: string): unknown {
  if (Array.isArray(value)) return value.map((item) => remapRecordKeys(item, fromPrefix, toPrefix));
  if (!isPlainRecord(value)) return value;
  const remapped: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    remapped[remapKeyPrefix(key, fromPrefix, toPrefix)] = remapRecordKeys(child, fromPrefix, toPrefix);
  }
  return remapped;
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
