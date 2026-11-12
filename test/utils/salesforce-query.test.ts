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
import { expect } from 'chai';
import { Connection } from '@salesforce/core';
import { withCpqNamespace } from '../../src/utils/cpq-namespace.js';
import { executeQuery, forEachQueryRecord } from '../../src/utils/salesforce-query.js';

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

describe('bulk query', () => {
  it('strips LIMIT and nests relationship fields from the bulk csv row', async () => {
    const captured: { soql?: string } = {};
    const jsonAttribute = 'vlocity_cmt__JSONAttribute__c';
    const connection = bulkConnection([{ Id: '01t', 'Product2.Name': 'Phone', [jsonAttribute]: '' }], captured);
    const records = await executeQuery(
      connection,
      'SELECT Id, Product2.Name, vlocity_cmt__JSONAttribute__c FROM OrderItem LIMIT 10'
    );

    expect(captured.soql).to.equal('SELECT Id, Product2.Name, vlocity_cmt__JSONAttribute__c FROM OrderItem');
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
      'SELECT vlocity_cpq9__AttributeId__r.vlocity_cpq9__Code__c FROM vlocity_cpq9__AttributeAssignment__c'
    );
    const attribute = 'vlocity_cmt__AttributeId__r';
    const code = 'vlocity_cmt__Code__c';
    expect(records[0]?.[attribute]).to.deep.equal({ [code]: 'COLOR' });
  });
});
