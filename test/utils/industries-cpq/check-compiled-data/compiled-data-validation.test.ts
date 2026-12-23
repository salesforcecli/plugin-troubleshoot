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
  PL,
  PROD1,
  PROD2,
  CFG1,
  CFG2,
  ELIG2,
  ATTR1,
  REL1,
  REL2,
  FILTER1,
  FILTER2,
  PROMO2,
  CONTEXT2,
  PLE1,
  PLE1_ABSENT,
  PCP_EXCLUDED,
  PCP2,
  NOW,
  F,
  splitJson,
  Rows,
  fixtureQuery,
  cartQuery,
  staleQuery,
  productQuery,
  cacheRow,
  selectList,
} from '../../../helpers/compiled-data-fixture.js';
import { withCpqSetup } from '../../../helpers/mock-org.js';
import {
  combineCompiledReports,
  CompiledCount,
  CompiledDataReport,
  hasToken,
  layoutCompiledJobs,
  QueryLogEntry,
  SoqlRunner,
  validateCompiledData,
} from '../../../../src/utils/industries-cpq/check-compiled-data/compiled-data-validation.js';

function countNamed(report: CompiledDataReport, check: string): CompiledCount {
  const match = report.counts.find((item) => item.check === check);
  expect(match, check).to.not.equal(undefined);
  return match as CompiledCount;
}

describe('validateCompiledData', () => {
  it('lists eligible ids missing from the active snapshot and ids the compiler excluded', async () => {
    const soqls: string[] = [];
    const [currentStart, currentEnd] = splitJson({
      ruleActions: [{ productRelationshipId: REL2 }],
      ruleFilterIds: [FILTER2],
    });
    const progress: QueryLogEntry[] = [];
    const report = await validateCompiledData(fixtureQuery(soqls, currentStart, currentEnd), {
      priceListId: PL,
      now: NOW,
      log: (entry) => progress.push(entry),
    });

    expect(report.status).to.equal('fail');
    expect(report.compileFamily).to.equal('standard-dc');
    expect(report.includeNonOrderableInPcp).to.equal(true);
    expect(report.featureMode).to.equal('custom-setting');
    expect(report.orderOnly).to.equal(false);
    expect(report.versioning).to.equal(false);
    expect(report.largestSnapshotId).to.equal('7');
    expect(report.selectedSnapshotIds).to.deep.equal(['7']);
    expect(report.staleCacheKeys).to.deep.equal([]);
    expect(report.snapshots.map((snapshot) => snapshot.snapshotId)).to.deep.equal(['7', '3']);
    expect(report.unreadableCacheKeys).to.deep.equal([]);
    expect(countNamed(report, 'Configuration rules').missingIds).to.deep.equal([CFG2]);
    expect(countNamed(report, 'Configuration rules').snapshotId).to.equal('7, 3');
    expect(countNamed(report, 'Product relationships')).to.include({
      source: 2,
      cache: 1,
      missing: 1,
      snapshotId: '7',
    });
    expect(countNamed(report, 'Product relationships').missingIds).to.deep.equal([REL1]);
    expect(countNamed(report, 'Rule filters').missingIds).to.deep.equal([FILTER1]);
    expect(countNamed(report, 'Eligibility rules').missingIds).to.deep.equal([ELIG2]);
    expect(countNamed(report, 'Availability rules').missing).to.equal(0);
    expect(countNamed(report, 'Attribute configuration rules').missingIds).to.deep.equal([ATTR1]);
    expect(countNamed(report, 'Product group keys').missingIds).to.deep.equal(['GGK-RIGHT']);
    expect(report.counts.some((item) => item.check === 'Discounts')).to.equal(false);
    expect(countNamed(report, 'Offer hierarchy roots').entity).to.equal('Product2');
    expect(countNamed(report, 'Offer hierarchy roots').missingIds).to.deep.equal([PROD2]);
    expect(countNamed(report, 'Price list entries')).to.include({ source: 2, cache: 1, missing: 1 });
    expect(countNamed(report, 'Price list entries').missingIds).to.deep.equal([PLE1_ABSENT]);
    expect(countNamed(report, 'Promotions').missingIds).to.deep.equal([PROMO2]);
    expect(countNamed(report, 'Context rules').missingIds).to.deep.equal([CONTEXT2]);
    expect(countNamed(report, 'Standalone product configuration procedures').missingIds).to.deep.equal([PCP2]);
    expect(countNamed(report, 'Standalone product configuration procedures').excludedIds).to.deep.equal([
      { id: PCP_EXCLUDED, reason: 'Used by an attribute configuration rule' },
    ]);
    expect(countNamed(report, 'Procedure entity filters').missingIds).to.deep.equal(['filter-missing']);

    const snapshotSoql = soqls.find((soql) => soql.includes('FROM vlocity_cmt__ConfigurationSnapshot__c'));
    expect(snapshotSoql).to.include('2026-11-16T12:00:00Z');
    const cacheSoql = soqls.find((soql) => soql.includes('CachedAPIResponse__c') && !soql.includes('ApiResponse__c'));
    expect(cacheSoql).to.include('ConfigurationSnapshotId__c');
    expect(cacheSoql).to.include("'compiledOfferHierarchy'");
    const ruleCacheSoql = soqls.find((soql) => soql.includes("'compiledAdvancedRule'") && soql.includes(CFG1));
    expect(ruleCacheSoql).to.include('ConfigurationSnapshotId__c IN (7,3)');
    expect(soqls.some((soql) => soql.includes('LifecycleStatus__c'))).to.equal(false);
    expect(progress[0]).to.deep.equal({
      job: null,
      step: null,
      validation: 'Read whether order-only rules, product versioning, and non-orderable procedures are enabled',
      reads: 'CpqConfigurationSetup__c',
    });
    expect(progress).to.deep.include({
      job: null,
      step: null,
      validation: 'List compiled cache keys on those snapshots, without downloading payloads',
      reads: 'CachedAPIResponse__c',
    });
    expect(progress).to.deep.include({
      job: 'Compile Pricing',
      step: 'Price list entries',
      validation: 'Load price list entries on this price list and the products they sell',
      reads: 'PriceListEntry__c',
    });
    expect(progress).to.deep.include({
      job: 'Compile Rules',
      step: 'Product relationships',
      validation: 'Read compiled configuration rules for the relationship and filter ids inside the JSON',
      reads: 'compiledAdvancedRule',
    });
    // A key lookup in the setup index runs no query, but it is still reported so the job names the cache type.
    expect(
      progress.filter((entry) => entry.lookup && entry.job === 'Compile Rules').map((entry) => entry.reads)
    ).to.deep.equal(['compiledAdvancedRule']);
    // A comparison that has no source records is reported as skipped, and is never also a query.
    expect(progress.filter((entry) => entry.skipped).map((entry) => `${entry.job}: ${entry.reads}`)).to.deep.equal([
      'Compile Context Rules: compiledContextDimension',
      'Compile Mappers: cartCompiledOfferHierarchy',
    ]);
    expect(
      progress
        .filter((entry) => entry.job === 'Compile Rules' && !entry.lookup && !entry.skipped)
        .map((entry) => entry.step)
    ).to.deep.equal([
      'vlocity_cmt__Rule__c',
      'vlocity_cmt__Rule__c',
      'vlocity_cmt__Rule__c',
      'Product relationships',
      'Product relationships',
      'Rule filters',
      'Product group keys',
      'Product group keys',
    ]);
  });

  it('uses the cart family and does not treat a rule outside the active snapshots as compiled', async () => {
    const report = await validateCompiledData(cartQuery(), {
      priceListId: PL,
      now: NOW,
    });

    expect(report.compileFamily).to.equal('cart');
    expect(countNamed(report, 'Offer hierarchy roots').missingIds).to.deep.equal([]);
    expect(countNamed(report, 'Context rules').missingIds).to.deep.equal([CONTEXT2]);
    expect(countNamed(report, 'Price list entries').excludedIds).to.deep.equal([
      { id: PLE1, reason: 'Inactive price list entry' },
    ]);
  });

  it('keeps a hierarchy key that is only on an older active snapshot and marks that key stale', async () => {
    const report = await validateCompiledData(staleQuery(), {
      priceListId: PL,
      now: NOW,
    });

    expect(report.status).to.equal('pass');
    expect(report.compileFamily).to.equal('cart');
    expect(countNamed(report, 'Offer hierarchy roots').missing).to.equal(0);
    expect(report.staleCacheKeys).to.deep.equal(['GGK1']);
    expect(report.selectedSnapshotIds).to.deep.equal(['3']);
  });

  it('reports an inactive product as excluded', async () => {
    const report = await validateCompiledData(productQuery({ productActive: false }), {
      priceListId: PL,
      now: NOW,
    });

    expect(report.status).to.equal('pass');
    expect(countNamed(report, 'Offer hierarchy roots').missingIds).to.deep.equal([]);
    expect(countNamed(report, 'Offer hierarchy roots').excludedIds).to.deep.equal([{ id: PROD1, reason: 'Inactive' }]);
  });

  it('reports an unreleased product as excluded when versioning is on', async () => {
    const soqls: string[] = [];
    const query = withCpqSetup(productQuery({ lifecycle: 'Draft' }), { Versioning: 'true' });
    const report = await validateCompiledData(
      async (soql) => {
        soqls.push(soql);
        return query(soql);
      },
      { priceListId: PL, now: NOW }
    );

    expect(report.status).to.equal('pass');
    expect(countNamed(report, 'Offer hierarchy roots').excludedIds).to.deep.equal([
      { id: PROD1, reason: 'Unreleased' },
    ]);
    const productSoql = soqls.find((soql) => selectList(soql).includes(F('GlobalGroupKey__c')));
    expect(productSoql).to.include(F('LifecycleStatus__c'));
  });

  it('applies the order-only rule filter when CpqConfigurationSetup__c turns it on', async () => {
    const soqls: string[] = [];
    const query = withCpqSetup(
      async (soql): Promise<Rows> => (soql.includes('FROM vlocity_cmt__PriceList__c') ? [{ Id: PL }] : []),
      { CPQNext: 'true', Versioning: 'true' }
    );
    await validateCompiledData(
      async (soql) => {
        soqls.push(soql);
        return query(soql);
      },
      { priceListId: PL, now: NOW }
    );

    expect(soqls.some((soql) => soql.includes('CpqConfigurationSetup__c'))).to.equal(true);
    const ruleSoql = soqls.find(
      (soql) => soql.includes('FROM vlocity_cmt__Rule__c') && soql.includes(`${F('IsActive__c')} = true`)
    );
    expect(ruleSoql).to.include(`${F('ObjectName__c')} = 'Order'`);
    const productSoql = soqls.find((soql) => selectList(soql).includes(F('GlobalGroupKey__c')));
    expect(productSoql).to.include(F('LifecycleStatus__c'));
    expect(
      soqls.some((soql) => soql.includes('FROM vlocity_cmt__RuleAssignment__c') && soql.includes('LifecycleStatus__c'))
    ).to.equal(false);
  });

  it('records a compiled payload that is not valid JSON', async () => {
    const report = await validateCompiledData(
      async (soql) => {
        if (soql.includes('FROM vlocity_cmt__PriceList__c')) return [{ Id: PL }];
        if (soql.includes('FROM vlocity_cmt__ConfigurationSnapshot__c')) {
          return [
            {
              Id: 'a1S000000000001AAA',
              Name: 'Current',
              [F('ConfigurationSnapshotId__c')]: 7,
              [F('Status__c')]: 'Active',
            },
          ];
        }
        if (soql.includes('CachedAPIResponse__c') && !soql.includes('ApiResponse__c')) {
          return [cacheRow('compiledAdvancedRule', CFG1, 7)];
        }
        if (
          soql.includes('FROM vlocity_cmt__Rule__c') &&
          soql.includes('Attributes Configuration') &&
          soql.includes(`${F('IsActive__c')} = true`)
        ) {
          return [{ Id: CFG1, [F('Type__c')]: 'Configuration' }];
        }
        if (soql.includes('ApiResponse__c') && soql.includes(CFG1)) {
          return [
            {
              [F('CacheKey__c')]: CFG1,
              [F('OverflowSequence__c')]: 0,
              [F('ConfigurationSnapshotId__c')]: 7,
              [F('ApiResponse__c')]: '{',
            },
          ];
        }
        return [];
      },
      { priceListId: PL, now: NOW }
    );

    expect(report.status).to.equal('fail');
    expect(report.unreadableCacheKeys).to.deep.equal([CFG1]);
    expect(report.selectedSnapshotIds).to.deep.equal(['7']);
    // The rule payload is read by an org-wide job, so it is recorded as org-scoped.
    expect(report.orgScope?.unreadableCacheKeys).to.deep.equal([CFG1]);
    expect(report.orgScope?.selectedSnapshotIds).to.deep.equal(['7']);
  });

  it('does not fall back to defaults when the custom setting fails for another reason', async () => {
    for (const message of ['INVALID_SESSION_ID: Session expired or invalid', 'connect ETIMEDOUT 192.0.2.1:443']) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await validateCompiledData(
          async (soql) => {
            if (soql.includes('CpqConfigurationSetup__c')) throw new Error(message);
            return [];
          },
          { priceListId: PL, now: NOW }
        );
        expect.fail(`expected ${message} to propagate`);
      } catch (error) {
        expect((error as Error).message).to.equal(message);
      }
    }
  });

  it('rejects a price list that is not in the org', async () => {
    const query: SoqlRunner = async () => [];
    try {
      await validateCompiledData(query, { priceListId: PL, now: NOW });
      expect.fail('expected the missing price list to throw');
    } catch (error) {
      expect((error as Error).message).to.equal(`Price list ${PL} was not found.`);
    }
  });

  it('leaves order-only and versioning off when the custom setting does not exist', async () => {
    const report = await validateCompiledData(
      async (soql) => {
        if (soql.includes('CpqConfigurationSetup__c'))
          throw new Error("INVALID_TYPE: sObject type 'vlocity_cmt__CpqConfigurationSetup__c' is not supported.");
        if (soql.includes('FROM vlocity_cmt__PriceList__c')) return [{ Id: PL }];
        return [];
      },
      { priceListId: PL, now: NOW }
    );

    expect(report.featureMode).to.equal('default');
    expect(report.orderOnly).to.equal(false);
    expect(report.versioning).to.equal(false);
    expect(report.includeNonOrderableInPcp).to.equal(true);
    expect(report.compileFamily).to.equal('cart');
    expect(report.status).to.equal('pass');
    expect(report.enhancedCaching).to.equal(false);
    expect(
      report.counts.map((item) => item.job).filter((job, index, jobs) => jobs.indexOf(job) === index)
    ).to.deep.equal([
      'Compile Rules',
      'Compile Context Rules',
      'Compile Product Configure Procedure',
      'Compile Mappers',
      'Compile Product Hierarchy',
      'Compile Promotions',
      'Compile Pricing',
    ]);
    expect(report.counts).to.have.length(24);
    expect(report.summary).to.equal('Compiled cache matches all 24 source sets');
    const layout = layoutCompiledJobs(report.counts);
    const rules = layout.find((job) => job.job === 'Compile Rules');
    expect(rules?.steps.map((step) => step.title)).to.deep.equal([
      'vlocity_cmt__Rule__c',
      'Product relationships',
      'Rule filters',
      'Product group keys',
    ]);
    expect(rules?.steps[0].cacheType).to.equal('compiledAdvancedRule');
    expect(rules?.steps[0].counts.map((item) => item.detail)).to.deep.equal([
      'Configuration',
      'Eligibility',
      'Availability',
      'Attributes Configuration',
    ]);
    expect(rules?.steps.slice(1).every((step) => step.cacheType === null && step.counts.length === 1)).to.equal(true);
    const pricing = layout.find((job) => job.job === 'Compile Pricing');
    expect(pricing?.steps.map((step) => step.title)).to.deep.equal([
      'Price list entries',
      'Time plans',
      'Time policies',
    ]);
    expect(pricing?.steps.every((step) => step.cacheType === null && step.counts.length === 1)).to.equal(true);
  });
});

describe('combineCompiledReports', () => {
  const base = (overrides: Partial<CompiledDataReport>): CompiledDataReport => ({
    status: 'pass',
    summary: '',
    priceListId: PL,
    orderOnly: false,
    versioning: false,
    includeNonOrderableInPcp: true,
    enhancedCaching: false,
    compileFamily: 'cart',
    featureMode: 'custom-setting',
    snapshots: [],
    selectedSnapshotIds: [],
    largestSnapshotId: '7',
    largestSnapshotStatus: 'Active',
    counts: [],
    unreadableCacheKeys: [],
    staleCacheKeys: [],
    ...overrides,
  });

  it('keeps the first price list unreadable keys, stale keys, and snapshots off later price lists', () => {
    const first = base({
      priceListId: 'PL-A',
      status: 'fail',
      unreadableCacheKeys: ['ORG-KEY', 'PL-A/product-123'],
      staleCacheKeys: ['ORG-STALE', 'PL-A/stale'],
      selectedSnapshotIds: ['6', '7'],
      orgScope: {
        unreadableCacheKeys: ['ORG-KEY'],
        staleCacheKeys: ['ORG-STALE'],
        selectedSnapshotIds: ['6'],
      },
    });
    const second = base({ priceListId: 'PL-B', selectedSnapshotIds: ['7'] });

    const combined = combineCompiledReports(first, second);

    expect(combined.priceListId).to.equal('PL-B');
    expect(combined.unreadableCacheKeys).to.deep.equal(['ORG-KEY']);
    expect(combined.staleCacheKeys).to.deep.equal(['ORG-STALE']);
    expect(combined.selectedSnapshotIds).to.deep.equal(['7', '6']);
    expect(combined.orgScope).to.equal(undefined);
  });

  it('passes a later price list when only the first price list has an unreadable payload', () => {
    const first = base({
      status: 'fail',
      unreadableCacheKeys: ['PL-A/product-123'],
      orgScope: { unreadableCacheKeys: [], staleCacheKeys: [], selectedSnapshotIds: [] },
    });

    expect(combineCompiledReports(first, base({ priceListId: 'PL-B' })).status).to.equal('pass');
  });

  it('still fails a later price list for an unreadable org-wide payload', () => {
    const first = base({
      status: 'fail',
      unreadableCacheKeys: ['ORG-KEY'],
      orgScope: { unreadableCacheKeys: ['ORG-KEY'], staleCacheKeys: [], selectedSnapshotIds: [] },
    });

    const combined = combineCompiledReports(first, base({ priceListId: 'PL-B' }));
    expect(combined.status).to.equal('fail');
    expect(combined.unreadableCacheKeys).to.deep.equal(['ORG-KEY']);
  });
});

describe('hasToken', () => {
  it('matches a whole code or id and not one inside a longer code', () => {
    const body = '{"attributes":[{"code":"SIZE_XL"},{"code":"SIZE-LARGE"}],"id":"a1R000000000001AAA"}';
    expect(hasToken(body, 'SIZE')).to.equal(false);
    expect(hasToken(body, 'SIZE_XL')).to.equal(true);
    expect(hasToken(body, 'a1R000000000001AAA')).to.equal(true);
    expect(hasToken(body, 'a1R000000000001')).to.equal(false);
  });

  it('finds a whole match that comes after a partial one and rejects an empty token', () => {
    expect(hasToken('{"a":"SIZE_XL","b":"SIZE"}', 'SIZE')).to.equal(true);
    expect(hasToken('{"a":"SIZE"}', '')).to.equal(false);
  });
});
