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
import { Connection } from '@salesforce/core';
import { Flags } from '@salesforce/sf-plugins-core';

export const DEFAULT_CPQ_NAMESPACE = 'vlocity_cmt';

/** Set on the namespaced connection so Bulk queries can rewrite SOQL and result keys. */
export const CPQ_NAMESPACE: unique symbol = Symbol.for('plugin-troubleshoot.cpqNamespace');

const NAMESPACE_SEPARATOR = '__';
const CANONICAL_PREFIX = `${DEFAULT_CPQ_NAMESPACE}${NAMESPACE_SEPARATOR}`;

export function cpqNamespaceFlag(summary: string): Interfaces.OptionFlag<string> {
  return Flags.string({
    summary,
    default: DEFAULT_CPQ_NAMESPACE,
  });
}

/**
 * oclif short flags are one character, so `-ns` is rewritten to `--namespace` before parse.
 */
export function normalizeNamespaceArgv(argv: string[]): void {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '-ns') {
      argv[index] = '--namespace';
    } else if (arg.startsWith('-ns=')) {
      argv[index] = `--namespace=${arg.slice('-ns='.length)}`;
    }
  }
}

export function resolveCpqNamespace(namespace: string | undefined): string {
  const value = (namespace ?? DEFAULT_CPQ_NAMESPACE).trim();
  if (!/^[A-Za-z][A-Za-z0-9_]{0,14}$/.test(value) || value.includes(NAMESPACE_SEPARATOR)) {
    throw new Error(
      `Namespace "${value}" is invalid. Pass a package namespace such as ${DEFAULT_CPQ_NAMESPACE} or vlocity_cpq9.`
    );
  }
  return value;
}

export function applyCpqNamespace(value: string, namespace: string): string {
  if (namespace === DEFAULT_CPQ_NAMESPACE) return value;
  return value.replaceAll(CANONICAL_PREFIX, `${namespace}${NAMESPACE_SEPARATOR}`);
}

export function presentCpqNamespace<T>(value: T, namespace: string): T {
  if (namespace === DEFAULT_CPQ_NAMESPACE) return value;
  return rewriteNamespaceText(value, namespace) as T;
}

type QueryRecords = {
  records?: unknown;
};

type DescribedObject = {
  fields?: Array<{ name: string }>;
};

/**
 * Checks are written against vlocity_cmt. This rewrites SOQL and describe calls to the
 * requested namespace, then maps result keys back so the checks can keep reading vlocity_cmt fields.
 */
export function withCpqNamespace(connection: Connection, namespace: string): Connection {
  if (namespace === DEFAULT_CPQ_NAMESPACE) return connection;
  const actualPrefix = `${namespace}${NAMESPACE_SEPARATOR}`;

  return new Proxy(connection, {
    get(target, property): unknown {
      if (property === CPQ_NAMESPACE) return namespace;
      if (property === 'query') {
        return (soql: string, options?: object): Promise<QueryRecords> => {
          const rewritten = applyCpqNamespace(soql, namespace);
          const pending = options === undefined ? target.query(rewritten) : target.query(rewritten, options);
          return Promise.resolve(pending).then((result) => ({
            ...result,
            records: remapRecordKeys(result.records, actualPrefix, CANONICAL_PREFIX),
          }));
        };
      }
      if (property === 'describe') {
        return (objectName: string): Promise<DescribedObject> =>
          target.describe(applyCpqNamespace(objectName, namespace)).then((described) => ({
            ...described,
            fields: described.fields?.map((field) =>
              field.name.startsWith(actualPrefix)
                ? { ...field, name: CANONICAL_PREFIX + field.name.slice(actualPrefix.length) }
                : field
            ),
          }));
      }
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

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

function remapRecordKeys(value: unknown, fromPrefix: string, toPrefix: string): unknown {
  if (Array.isArray(value)) return value.map((item) => remapRecordKeys(item, fromPrefix, toPrefix));
  if (!isPlainRecord(value)) return value;
  const remapped: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    const nextKey = key.startsWith(fromPrefix) ? toPrefix + key.slice(fromPrefix.length) : key;
    remapped[nextKey] = remapRecordKeys(child, fromPrefix, toPrefix);
  }
  return remapped;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
