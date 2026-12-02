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

/* eslint-disable camelcase */
import { EventEmitter } from 'node:events';
import { expect } from 'chai';
import { Connection } from '@salesforce/core';
import { failingBulkConnection, QUERY_ERRORS, salesforceId, streamingBulkConnection } from '../../helpers/mock-org.js';
import { withCpqNamespace } from '../../../src/utils/industries-cpq/cpq-namespace.js';
import {
  escapeSoqlString,
  executeLookup,
  executeQuery,
  forEachQueryRecord,
} from '../../../src/utils/industries-cpq/salesforce-query.js';

function bulkConnection(records: Array<Record<string, unknown>>, captured: { soql?: string }): Connection {
  return {
    bulk2: {
      query: (soql: string) => {
        captured.soql = soql;
        const stream = new EventEmitter();
        setImmediate(() => {
          for (const record of records) stream.emit('record', record);
          stream.emit('end');
        });
        return Promise.resolve(stream);
      },
    },
  } as unknown as Connection;
}

describe('escapeSoqlString', () => {
  it('escapes quotes and backslashes and keeps an empty string empty', () => {
    expect(escapeSoqlString("O'Hara")).to.equal("O\\'Hara");
    expect(escapeSoqlString('a\\b')).to.equal('a\\\\b');
    expect(escapeSoqlString('')).to.equal('');
  });
});

describe('bulk query', () => {
  it('keeps LIMIT and nests relationship fields from the bulk csv row', async () => {
    const captured: { soql?: string } = {};
    const jsonAttribute = 'vlocity_cmt__JSONAttribute__c';
    const connection = bulkConnection([{ Id: '01t', 'Product2.Name': 'Phone', [jsonAttribute]: '' }], captured);
    const records = await executeQuery(
      connection,
      'SELECT Id, Product2.Name, vlocity_cmt__JSONAttribute__c FROM OrderItem LIMIT 10'
    );

    expect(captured.soql).to.equal('SELECT Id, Product2.Name, vlocity_cmt__JSONAttribute__c FROM OrderItem LIMIT 10');
    expect(records).to.deep.equal([{ Id: '01t', Product2: { Name: 'Phone' }, [jsonAttribute]: null }]);
  });

  it('rewrites the namespace on the bulk job and maps result keys back', async () => {
    const captured: { soql?: string } = {};
    const connection = withCpqNamespace(
      bulkConnection([{ 'vlocity_cpq9__AttributeId__r.vlocity_cpq9__Code__c': 'COLOR' }], captured),
      'vlocity_cpq9'
    );
    const records: Array<Record<string, unknown>> = [];
    await forEachQueryRecord(
      connection,
      'SELECT vlocity_cmt__AttributeId__r.vlocity_cmt__Code__c FROM vlocity_cmt__AttributeAssignment__c LIMIT 5',
      (record) => {
        records.push(record);
      }
    );

    expect(captured.soql).to.equal(
      'SELECT vlocity_cpq9__AttributeId__r.vlocity_cpq9__Code__c FROM vlocity_cpq9__AttributeAssignment__c LIMIT 5'
    );
    const attribute = 'vlocity_cmt__AttributeId__r';
    const code = 'vlocity_cmt__Code__c';
    expect(records[0]?.[attribute]).to.deep.equal({ [code]: 'COLOR' });
  });

  it('rejects clauses Bulk API 2.0 does not run', async () => {
    const connection = bulkConnection([], {});
    for (const clause of ['OFFSET 5', 'GROUP BY Name']) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await executeQuery(connection, `SELECT Name FROM Account ${clause}`);
        expect.fail(`expected ${clause} to be rejected`);
      } catch (error) {
        expect((error as Error).message).to.include(clause.split(' ')[0]);
      }
    }
  });

  it('remaps only the namespace prefix at the start of a field name', async () => {
    const connection = withCpqNamespace(
      bulkConnection([{ Discount_Amt__c: '5', Amt__Code__c: 'X', 'Amt__Parent__r.Amt__Name__c': 'P' }], {}),
      'Amt'
    );
    const records: Array<Record<string, unknown>> = [];
    await forEachQueryRecord(connection, 'SELECT Id FROM vlocity_cmt__Thing__c', (record) => {
      records.push(record);
    });

    expect(records[0]).to.deep.equal({
      Discount_Amt__c: '5',
      vlocity_cmt__Code__c: 'X',
      vlocity_cmt__Parent__r: { vlocity_cmt__Name__c: 'P' },
    });
  });

  it('retries a bulk query when the connection drops', async () => {
    let calls = 0;
    const connection = {
      bulk2: {
        query: () => {
          calls += 1;
          const stream = new EventEmitter();
          setImmediate(() => {
            if (calls === 1) {
              stream.emit('error', new Error('fetch failed'));
              return;
            }
            stream.emit('record', { Id: '01t' });
            stream.emit('end');
          });
          return Promise.resolve(stream);
        },
      },
    } as unknown as Connection;

    const records = await executeQuery(connection, 'SELECT Id FROM Product2');

    expect(calls).to.equal(2);
    expect(records).to.deep.equal([{ Id: '01t' }]);
  });

  it('throws a SOQL, Apex, or authentication error on the first attempt', async () => {
    for (const message of [QUERY_ERRORS.soql, QUERY_ERRORS.apex, QUERY_ERRORS.authentication]) {
      const failed = failingBulkConnection(message);
      try {
        // Each message is its own connection. The attempts stay sequential so the call count is unambiguous.
        // eslint-disable-next-line no-await-in-loop
        await executeQuery(failed.connection, 'SELECT Id FROM Product2');
        expect.fail(`expected ${message} to throw`);
      } catch (error) {
        expect((error as Error).message).to.equal(message);
        expect(failed.calls()).to.equal(1);
      }
    }
  });

  it('throws a timeout after the retries are exhausted', async () => {
    const failed = failingBulkConnection(QUERY_ERRORS.timeout);
    try {
      await executeQuery(failed.connection, 'SELECT Id FROM Product2');
      expect.fail('expected the timeout to throw');
    } catch (error) {
      expect((error as Error).message).to.equal(QUERY_ERRORS.timeout);
      expect(failed.calls()).to.equal(3);
    }
  });
});

describe('bulk query volume', () => {
  for (const count of [100_000, 1_000_000]) {
    it(`visits ${count} generated records without an org call`, async () => {
      let index = 0;
      const streamed = streamingBulkConnection(() => ({
        *[Symbol.iterator]() {
          for (let cursor = 0; cursor < count; cursor += 1) {
            yield { Id: salesforceId('01t', cursor) };
          }
        },
      }));

      await forEachQueryRecord(streamed.connection, 'SELECT Id FROM Product2', (record) => {
        if (record.Id !== salesforceId('01t', index)) throw new Error(`unexpected id at ${index}`);
        index += 1;
      });

      expect(streamed.soql).to.deep.equal(['SELECT Id FROM Product2']);
      expect(index).to.equal(count);
    });
  }
});

describe('lookup query', () => {
  function restConnection(
    run: (soql: string, options: unknown) => Promise<unknown>,
    bulkCalls: string[] = []
  ): Connection {
    return {
      query: run,
      bulk2: {
        query: (soql: string) => {
          bulkCalls.push(soql);
          return Promise.reject(new Error('a lookup must not start a bulk job'));
        },
      },
    } as unknown as Connection;
  }

  it('reads through the REST query endpoint, drops "attributes", and starts no bulk job', async () => {
    const bulkCalls: string[] = [];
    const connection = restConnection(
      () => Promise.resolve({ done: true, records: [{ attributes: { type: 'Order' }, Id: '801', Status: 'Draft' }] }),
      bulkCalls
    );
    const records = await executeLookup(connection, "SELECT Id, Status FROM Order WHERE Id='801'");
    expect(records).to.deep.equal([{ Id: '801', Status: 'Draft' }]);
    expect(bulkCalls).to.deep.equal([]);
  });

  it('bounds the number of records it reads', async () => {
    let seen: unknown;
    await executeLookup(
      restConnection((_soql, options) => {
        seen = options;
        return Promise.resolve({ done: true, records: [] });
      }),
      'SELECT Id FROM Order'
    );
    expect(seen).to.deep.equal({ autoFetch: true, maxFetch: 2000 });
  });

  it('retries a dropped connection and then returns the rows', async () => {
    let calls = 0;
    const records = await executeLookup(
      restConnection(() => {
        calls += 1;
        return calls === 1
          ? Promise.reject(new Error('socket hang up'))
          : Promise.resolve({ done: true, records: [{ Id: '1' }] });
      }),
      'SELECT Id FROM Order'
    );
    expect(calls).to.equal(2);
    expect(records).to.deep.equal([{ Id: '1' }]);
  });

  it('does not retry a query the org rejects', async () => {
    let calls = 0;
    try {
      await executeLookup(
        restConnection(() => {
          calls += 1;
          return Promise.reject(new Error(QUERY_ERRORS.soql));
        }),
        'SELECT FROM'
      );
      expect.fail('expected the query to throw');
    } catch (error) {
      expect((error as Error).message).to.equal(QUERY_ERRORS.soql);
      expect(calls).to.equal(1);
    }
  });
});
