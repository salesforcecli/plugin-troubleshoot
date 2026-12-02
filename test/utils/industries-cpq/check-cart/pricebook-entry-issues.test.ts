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
import {
  LineItemRecord,
  pricebookEntryIssues,
} from '../../../../src/utils/industries-cpq/check-cart/industries-line-item-diagnostics.js';

describe('pricebook entry issues', () => {
  const items: LineItemRecord[] = [
    { Id: '802000000000001', Product2Id: '01t000000000001', Product2: { Name: 'Internet' } },
    { Id: '802000000000002', Product2Id: '01t000000000002', Product2: { Name: 'Voice' } },
    { Id: '802000000000003', Product2Id: '01t000000000003', Product2: { Name: 'TV' } },
  ];

  it('reports a missing entry and a duplicate entry in one list', () => {
    const issues = pricebookEntryIssues(
      items,
      new Map([
        ['01t000000000001', 1],
        ['01t000000000002', 2],
      ])
    );
    expect(issues).to.deep.equal([
      {
        id: '802000000000003',
        productId: '01t000000000003',
        productName: 'TV',
        issue: 'No active PricebookEntry',
      },
      {
        id: '01t000000000002',
        activeEntryCount: 2,
        issue: 'More than one active PricebookEntry',
      },
    ]);
  });

  it('passes when every product has one active entry', () => {
    const issues = pricebookEntryIssues(
      items,
      new Map([
        ['01t000000000001', 1],
        ['01t000000000002', 1],
        ['01t000000000003', 1],
      ])
    );
    expect(issues).to.deep.equal([]);
  });
});
