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

import { expect } from 'chai';
import { PayloadStore } from '../../../../src/utils/industries-cpq/check-compiled-data/compiled-data-validation.js';

type Row = Record<string, unknown>;

function payloadRow(key: string, body: string): Row {
  return {
    vlocity_cmt__CacheKey__c: key,
    vlocity_cmt__OverflowSequence__c: '0',
    vlocity_cmt__ConfigurationSnapshotId__c: '1',
    CreatedDate: '2026-01-01T00:00:00.000Z',
    vlocity_cmt__ApiResponse__c: body,
  };
}

describe('PayloadStore', () => {
  function build(): { store: PayloadStore; reads: string[][]; unreadable: string[] } {
    const reads: string[][] = [];
    const unreadable: string[] = [];
    const bodies: Record<string, string> = { A: '{"a":1}', B: '{"b":2}', BAD: '{not json' };
    const query = (soql: string): Promise<Row[]> => {
      const keys = [...soql.matchAll(/'([^']+)'/g)].map((match) => match[1]).filter((key) => key in bodies);
      reads.push(keys);
      return Promise.resolve(keys.map((key) => payloadRow(key, bodies[key])));
    };
    const store = new PayloadStore(query, [1], new Set([1]), (key) => unreadable.push(key));
    return { store, reads, unreadable };
  }

  it('reads a key once while the same job asks for it again', async () => {
    const { store, reads } = build();
    store.use({ job: 'products', step: 'one' });
    await store.load('Type', ['A']);
    store.use({ job: 'products', step: 'two' });
    await store.load('Type', ['A']);
    expect(reads).to.have.length(1);
  });

  it('drops the payloads of the previous job, so memory follows one job and not the whole run', async () => {
    const { store, reads } = build();
    store.use({ job: 'products', step: null });
    await store.load('Type', ['A', 'B']);
    store.use({ job: 'promotions', step: null });
    const again = await store.load('Type', ['A']);
    expect(reads).to.have.length(2);
    expect(again.get('A')?.value).to.deep.equal({ a: 1 });
  });

  it('does not keep the raw text unless the caller asks for it', async () => {
    const { store } = build();
    expect((await store.load('Type', ['A'])).get('A')?.body).to.equal(null);
    const withBody = await store.load('Type', ['A'], 'Type', true);
    expect(withBody.get('A')?.body).to.equal('{"a":1}');
  });

  it('reports an unreadable payload once, even when a later job reads it again', async () => {
    const { store, unreadable } = build();
    store.use({ job: 'products', step: null });
    await store.load('Type', ['BAD']);
    store.use({ job: 'promotions', step: null });
    await store.load('Type', ['BAD']);
    expect(unreadable).to.deep.equal(['BAD']);
  });
});
