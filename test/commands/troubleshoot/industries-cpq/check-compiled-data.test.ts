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
import { CompiledCount } from '../../../../src/utils/industries-cpq/check-compiled-data/compiled-data-validation.js';
import { compiledReportSections } from '../../../../src/utils/industries-cpq/check-compiled-data/compiled-report.js';
import { salesforceId } from '../../../helpers/mock-org.js';

describe('check-compiled-data report sections', () => {
  for (const count of [100, 101, 100_000]) {
    it(`lists all ${count} missing ids with no cap`, () => {
      const sections = compiledReportSections({
        namespace: 'vlocity_cmt',
        priceLists: [{ label: 'PL', showOrgJobs: true, report: reportWith(missingRules(count)) }],
        orgReport: undefined,
        inactive: [],
      });
      const lists = sections[0].blocks.flatMap((block) => block.lists);
      expect(lists).to.have.length(1);
      expect(lists[0].items).to.have.length(count);
    });
  }

  it('lists the inactive price lists', () => {
    const sections = compiledReportSections({
      namespace: 'vlocity_cmt',
      priceLists: [],
      orgReport: undefined,
      inactive: ['Retired (a0B000000000001AAA)'],
    });
    expect(sections[0].blocks[0].lists[0].items).to.deep.equal(['Retired (a0B000000000001AAA)']);
  });
});

function reportWith(count: CompiledCount): Parameters<typeof compiledReportSections>[0]['priceLists'][0]['report'] {
  return {
    status: 'fail',
    summary: 'x',
    priceListId: 'a0B000000000001AAA',
    orderOnly: false,
    versioning: false,
    includeNonOrderableInPcp: true,
    enhancedCaching: false,
    compileFamily: 'cart',
    featureMode: 'custom-setting',
    snapshots: [],
    selectedSnapshotIds: [],
    largestSnapshotId: null,
    largestSnapshotStatus: null,
    counts: [count],
    unreadableCacheKeys: [],
    staleCacheKeys: [],
  };
}

function missingRules(count: number): CompiledCount {
  const missingIds = new Array<string>(count);
  for (let index = 0; index < count; index += 1) missingIds[index] = salesforceId('a1R', index);
  return {
    job: 'Rules',
    check: 'Configuration rules',
    entity: 'vlocity_cmt__Rule__c',
    detail: null,
    scope: 'org',
    source: count,
    cache: 0,
    missing: count,
    excluded: 0,
    snapshotScoped: true,
    snapshotId: null,
    missingIds,
    excludedIds: [],
  };
}
