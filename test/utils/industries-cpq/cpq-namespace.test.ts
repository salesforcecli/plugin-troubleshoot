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

import { expect } from 'chai';
import { Connection } from '@salesforce/core';
import {
  applyCpqNamespace,
  DEFAULT_CPQ_NAMESPACE,
  presentCpqNamespace,
  resolveCpqNamespace,
  withCpqNamespace,
} from '../../../src/utils/industries-cpq/cpq-namespace.js';
import type { OrgReader } from '../../../src/utils/industries-cpq/org-reader.js';

type WriteKey = 'create' | 'del' | 'destroy' | 'request' | 'sobject' | 'update' | 'upsert';
type BulkWriteKey = 'delete' | 'insert' | 'update';
type VisibleWrites = Extract<WriteKey, keyof OrgReader>;
type VisibleBulkWrites = Extract<BulkWriteKey, keyof OrgReader['bulk2']>;
const visibleWrites: [VisibleWrites] extends [never] ? 'none' : VisibleWrites = 'none';
const visibleBulkWrites: [VisibleBulkWrites] extends [never] ? 'none' : VisibleBulkWrites = 'none';

describe('cpq namespace', () => {
  it('defaults to vlocity_cmt and rejects a namespace separator', () => {
    expect(resolveCpqNamespace(undefined)).to.equal(DEFAULT_CPQ_NAMESPACE);
    expect(resolveCpqNamespace(' vlocity_cpq9 ')).to.equal('vlocity_cpq9');
    expect(() => resolveCpqNamespace('vlocity_cmt__')).to.throw('not valid');
  });

  it('rewrites canonical api names and leaves the default namespace unchanged', () => {
    const soql = 'SELECT vlocity_cmt__ChildProductId__c FROM vlocity_cmt__ProductChildItem__c';
    expect(applyCpqNamespace(soql, DEFAULT_CPQ_NAMESPACE)).to.equal(soql);
    expect(applyCpqNamespace(soql, 'vlocity_cpq9')).to.equal(
      'SELECT vlocity_cpq9__ChildProductId__c FROM vlocity_cpq9__ProductChildItem__c'
    );
  });

  it('queries and describes with the requested namespace', async () => {
    let queried = '';
    let described = '';
    const connection = {
      query: async (soql: string) => {
        queried = soql;
        return {
          records: [
            {
              ['vlocity_cpq9__ChildProductId__c']: '01t',
              ['vlocity_cpq9__ParentProductId__r']: { ['vlocity_cpq9__SpecificationType__c']: 'Offer' },
            },
          ],
        };
      },
      describe: async (objectName: string) => {
        described = objectName;
        return { fields: [{ name: 'Name' }, { name: 'vlocity_cpq9__AssetReferenceId__c' }] };
      },
      create: async () => {
        throw new Error('create should not be forwarded');
      },
      bulk2: {
        query: async () => {
          throw new Error('bulk query should not run in this test');
        },
        insert: async () => {
          throw new Error('insert should not be forwarded');
        },
      },
    } as unknown as Connection;

    const namespaced = withCpqNamespace(connection, 'vlocity_cpq9');
    const result = await namespaced.query(
      'SELECT vlocity_cmt__ChildProductId__c, vlocity_cmt__ParentProductId__r.vlocity_cmt__SpecificationType__c FROM vlocity_cmt__ProductChildItem__c'
    );
    const describedObject = await namespaced.describe('vlocity_cmt__ProductChildItem__c');
    const record = result.records[0] as Record<string, unknown>;
    const parent = record['vlocity_cmt__ParentProductId__r'] as Record<string, unknown>;

    expect(queried).to.equal(
      'SELECT vlocity_cpq9__ChildProductId__c, vlocity_cpq9__ParentProductId__r.vlocity_cpq9__SpecificationType__c FROM vlocity_cpq9__ProductChildItem__c'
    );
    expect(record['vlocity_cmt__ChildProductId__c']).to.equal('01t');
    expect(parent['vlocity_cmt__SpecificationType__c']).to.equal('Offer');
    expect(described).to.equal('vlocity_cpq9__ProductChildItem__c');
    expect(describedObject.fields.map((field) => field.name)).to.deep.equal([
      'Name',
      'vlocity_cmt__AssetReferenceId__c',
    ]);
    expect(Object.keys(namespaced).sort()).to.deep.equal(['bulk2', 'describe', 'query']);
    expect(Object.keys(namespaced.bulk2)).to.deep.equal(['query']);
    expect(visibleWrites).to.equal('none');
    expect(visibleBulkWrites).to.equal('none');
  });

  it('keeps the default namespace reader limited to query, describe, and bulk query', () => {
    const connection = {
      query: async () => ({ records: [] }),
      describe: async () => ({ fields: [] }),
      request: async () => {
        throw new Error('request should not be forwarded');
      },
      bulk2: { query: async () => ({}) },
    } as unknown as Connection;
    const reader = withCpqNamespace(connection, DEFAULT_CPQ_NAMESPACE);
    expect(Object.keys(reader).sort()).to.deep.equal(['bulk2', 'describe', 'query']);
    expect('request' in reader).to.equal(false);
  });

  it('shows the requested namespace in finding text', () => {
    const finding = presentCpqNamespace(
      { message: 'vlocity_cmt__AssetReferenceId__c not found', sourceFrlField: 'vlocity_cmt__SourceFrlId__c' },
      'vlocity_cpq9'
    );
    expect(finding.message).to.equal('vlocity_cpq9__AssetReferenceId__c not found');
    expect(finding.sourceFrlField).to.equal('vlocity_cpq9__SourceFrlId__c');
  });
});
