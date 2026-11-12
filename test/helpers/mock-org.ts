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

import { EventEmitter } from 'node:events';
import { Connection } from '@salesforce/core';

/** Platform SOQL statement length limit, in characters. */
export const SOQL_MAX_LENGTH = 100_000;

export const QUERY_ERRORS = {
  soql: 'MALFORMED_QUERY: unexpected token: FROM',
  apex: 'CANNOT_INSERT_UPDATE_ACTIVATE_ENTITY: Product2: System.LimitException: Apex CPU time limit exceeded',
  timeout: 'connect ETIMEDOUT 192.0.2.1:443',
  authentication: 'INVALID_SESSION_ID: Session expired or invalid',
} as const;

/** 18-character id. The prefix is the Salesforce key prefix; the rest is the index. */
export function salesforceId(prefix: string, index: number): string {
  return `${prefix}${String(index).padStart(15, '0')}`;
}

export function* salesforceIds(prefix: string, count: number): Generator<string> {
  for (let index = 0; index < count; index += 1) yield salesforceId(prefix, index);
}

export type InListStats = {
  queries: number;
  maxIn: number;
  maxLength: number;
};

export function emptyInListStats(): InListStats {
  return { queries: 0, maxIn: 0, maxLength: 0 };
}

/** Record how large each IN list is, then drop the statement. */
export function noteInLists(soql: string, stats: InListStats): void {
  stats.queries += 1;
  stats.maxLength = Math.max(stats.maxLength, soql.length);
  const pattern = / IN \(([^)]*)\)/g;
  let match = pattern.exec(soql);
  while (match) {
    const body = match[1].trim();
    const size = body === '' ? 0 : body.split(',').length;
    stats.maxIn = Math.max(stats.maxIn, size);
    match = pattern.exec(soql);
  }
}

type BulkQuery = (soql: string) => Promise<EventEmitter>;

function connectionFrom(query: BulkQuery): Connection {
  return { bulk2: { query } } as unknown as Connection;
}

/** Bulk query that rejects before a stream starts. */
export function failingBulkConnection(message: string): { connection: Connection; calls: () => number } {
  let calls = 0;
  const reject = (): Promise<never> => {
    calls += 1;
    return Promise.reject(new Error(message));
  };
  const connection = connectionFrom(reject);
  (connection as unknown as { describe: typeof reject }).describe = reject;
  return { connection, calls: () => calls };
}

/** Bulk query that ends with no rows. The callback can record statement size and then discard the text. */
export function emptyBulkConnection(onSoql: (soql: string) => void): Connection {
  return connectionFrom((statement) => {
    onSoql(statement);
    const stream = new EventEmitter();
    setImmediate(() => stream.emit('end'));
    return Promise.resolve(stream);
  });
}

/** Bulk query that ends immediately and keeps every statement for inspection. */
export function capturingBulkConnection(): { connection: Connection; soql: string[] } {
  const soql: string[] = [];
  const connection = connectionFrom((statement) => {
    soql.push(statement);
    const stream = new EventEmitter();
    setImmediate(() => stream.emit('end'));
    return Promise.resolve(stream);
  });
  return { connection, soql };
}

/**
 * Bulk query whose rows are produced while the stream is read.
 * The generator is consumed one record at a time, so the test does not build the full array first.
 */
export function streamingBulkConnection(recordsFor: (soql: string) => Iterable<Record<string, unknown>>): {
  connection: Connection;
  soql: string[];
} {
  const soql: string[] = [];
  const connection = connectionFrom((statement) => {
    soql.push(statement);
    const stream = new EventEmitter();
    setImmediate(() => {
      for (const record of recordsFor(statement)) stream.emit('record', record);
      stream.emit('end');
    });
    return Promise.resolve(stream);
  });
  return { connection, soql };
}

/**
 * Answer the CpqConfigurationSetup__c read with the given setup values, and pass every other query
 * to the wrapped runner.
 */
export function withCpqSetup<Row>(
  query: (soql: string) => Promise<Row[]>,
  values: Record<string, string>
): (soql: string) => Promise<Array<Row | Record<string, unknown>>> {
  return async (soql) =>
    soql.includes('CpqConfigurationSetup__c')
      ? Object.entries(values).map(([name, value]) => ({ Name: name, ['vlocity_cmt__SetupValue__c']: value }))
      : query(soql);
}
