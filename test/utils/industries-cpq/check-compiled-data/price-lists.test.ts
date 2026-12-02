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
import { loadAllPriceLists } from '../../../../src/commands/troubleshoot/industries-cpq/check-compiled-data.js';
import { errorReport } from '../../../../src/utils/industries-cpq/check-compiled-data/compiled-data-validation.js';

describe('price list loading', () => {
  it('returns active lists to process and only lists inactive ones, each sorted by name', async () => {
    const rows = [
      { Id: 'a3', Name: 'Zeta', vlocity_cmt__IsActive__c: 'true' },
      { Id: 'a1', Name: 'Beta', vlocity_cmt__IsActive__c: 'false' },
      { Id: 'a2', Name: 'Alpha', vlocity_cmt__IsActive__c: true },
      { Id: 'a0', Name: 'Aardvark', vlocity_cmt__IsActive__c: 'false' },
      { Id: '', Name: 'No id', vlocity_cmt__IsActive__c: 'true' },
    ];
    const result = await loadAllPriceLists(() => Promise.resolve(rows));
    expect(result.active.map((list) => list.id)).to.deep.equal(['a2', 'a3']);
    expect(result.inactive.map((list) => list.id)).to.deep.equal(['a0', 'a1']);
  });

  it('builds an error report that carries the failure and the price list id', () => {
    const report = errorReport('a1', 'INVALID_SESSION_ID');
    expect(report.status).to.equal('error');
    expect(report.error).to.equal('INVALID_SESSION_ID');
    expect(report.priceListId).to.equal('a1');
    expect(report.counts).to.deep.equal([]);
  });
});
