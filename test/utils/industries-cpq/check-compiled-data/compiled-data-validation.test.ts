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
import { withCpqSetup } from '../../../helpers/mock-org.js';
import {
  CompiledCount,
  CompiledDataReport,
  layoutCompiledJobs,
  QueryLogEntry,
  SoqlRunner,
  validateCompiledData,
} from '../../../../src/utils/industries-cpq/check-compiled-data/compiled-data-validation.js';

const PL = 'a3H000000000001AAA';
const PROD1 = '01t000000000001AAA';
const PROD2 = '01t000000000002AAA';
const CFG1 = 'a1R000000000001AAA';
const CFG2 = 'a1R000000000002AAA';
const ELIG1 = 'a1R000000000003AAA';
const ELIG2 = 'a1R000000000004AAA';
const AVAIL1 = 'a1R000000000005AAA';
const ATTR1 = 'a1R000000000006AAA';
const REL1 = 'a1X000000000001AAA';
const REL2 = 'a1X000000000002AAA';
const FILTER1 = 'a1F000000000001AAA';
const FILTER2 = 'a1F000000000002AAA';
const PROMO1 = 'a0p000000000001AAA';
const PROMO2 = 'a0p000000000002AAA';
const DISC1 = 'a0p000000000003AAA';
const DISC_OFF = 'a0p000000000004AAA';
const CONTEXT1 = 'a1R000000000007AAA';
const CONTEXT2 = 'a1R000000000008AAA';
const PLE1 = 'a1c000000000001AAA';
const PLE1_ABSENT = 'a1c000000000003AAA';
const PLE2 = 'a1c000000000002AAA';
const PCP_EXCLUDED = 'a1P000000000001AAA';
const PCP_KEEP = 'a1P000000000002AAA';
const PCP2 = 'a1P000000000003AAA';
const NOW = new Date('2026-11-16T12:00:00.000Z');

const F = (name: string): string => `vlocity_cmt__${name}`;

function countNamed(report: CompiledDataReport, check: string): CompiledCount {
  const match = report.counts.find((item) => item.check === check);
  expect(match, check).to.not.equal(undefined);
  return match as CompiledCount;
}

function splitJson(value: unknown): [string, string] {
  const body = JSON.stringify(value);
  const midpoint = Math.floor(body.length / 2);
  return [body.slice(0, midpoint), body.slice(midpoint)];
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
    expect(progress.filter((entry) => entry.job === 'Compile Rules').map((entry) => entry.step)).to.deep.equal([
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

  it('leaves order-only and versioning off when the custom setting cannot be read', async () => {
    const report = await validateCompiledData(
      async (soql) => {
        if (soql.includes('CpqConfigurationSetup__c')) throw new Error('not available');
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

type Rows = Array<Record<string, unknown>>;

function fixtureQuery(soqls: string[], currentStart: string, currentEnd: string): SoqlRunner {
  return async (soql) => {
    soqls.push(soql);
    const rows = orgRows(soql) ?? payloadRows(soql, currentStart, currentEnd) ?? catalogRows(soql);
    if (rows) return rows;
    throw new Error(`Unexpected SOQL: ${soql}`);
  };
}

function orgRows(soql: string): Rows | undefined {
  if (soql.includes('CpqConfigurationSetup__c')) {
    return [
      { Name: 'CPQNext', [F('SetupValue__c')]: 'false' },
      { Name: 'Versioning', [F('SetupValue__c')]: 'false' },
    ];
  }
  if (soql.includes('FROM vlocity_cmt__PriceList__c')) return [{ Id: PL }];
  if (soql.includes('FROM vlocity_cmt__ConfigurationSnapshot__c')) {
    return [
      {
        Id: 'a1S000000000001AAA',
        Name: 'Current',
        [F('ConfigurationSnapshotId__c')]: '7',
        [F('Status__c')]: 'Active',
        [F('EffectiveEndDate__c')]: null,
      },
      {
        Id: 'a1S000000000002AAA',
        Name: 'Previous',
        [F('ConfigurationSnapshotId__c')]: 3,
        [F('Status__c')]: 'Processing',
      },
    ];
  }
  if (soql.includes('CachedAPIResponse__c') && !soql.includes('ApiResponse__c')) return indexRows();
  if (soql.includes(`${F('IsActive__c')} = false`) && soql.includes('FROM vlocity_cmt__Rule__c')) return [];
  if (soql.includes('FROM vlocity_cmt__Rule__c') && soql.includes('Attributes Configuration')) {
    return [
      { Id: CFG1, [F('Type__c')]: 'Configuration' },
      { Id: CFG2, [F('Type__c')]: 'Configuration' },
      { Id: ELIG1, [F('Type__c')]: 'Eligibility' },
      { Id: ELIG2, [F('Type__c')]: 'Eligibility' },
      { Id: AVAIL1, [F('Type__c')]: 'Availability' },
      { Id: ATTR1, [F('Type__c')]: 'Attributes Configuration' },
    ];
  }
  if (soql.includes('FROM vlocity_cmt__RuleFilter__c')) return [{ Id: FILTER1 }, { Id: FILTER2 }];
  if (soql.includes(F('RelatedProductGroupKey__c'))) {
    return [
      {
        [F('ProductRelationshipId__r')]: {
          [F('ProductGroupKey__c')]: 'GGK-LEFT',
          [F('RelatedProductGroupKey__c')]: 'GGK-RIGHT',
        },
      },
    ];
  }
  if (soql.includes('Attributes Configuration') && soql.includes(F('ProductConfigurationProcedureId__c'))) {
    return [{ [F('ProductConfigurationProcedureId__c')]: PCP_EXCLUDED }];
  }
  if (soql.includes('FROM vlocity_cmt__RuleAction__c') && soql.includes(F('ProductRelationshipId__c'))) {
    return [{ [F('ProductRelationshipId__c')]: REL1 }, { [F('ProductRelationshipId__c')]: REL2 }];
  }
  if (soql.includes('FROM vlocity_cmt__CustomObjectMap__c')) return [];
  if (soql.includes('FROM vlocity_cmt__TimePlan__c') || soql.includes('FROM vlocity_cmt__TimePolicy__c')) return [];
  if (soql.includes("DeveloperName = 'Discount'")) {
    return [
      { Id: DISC1, [F('IsActive__c')]: true, RecordType: { DeveloperName: 'Discount' } },
      { Id: DISC_OFF, [F('IsActive__c')]: false, RecordType: { DeveloperName: 'Discount' } },
    ];
  }
  return undefined;
}

function payloadRows(soql: string, currentStart: string, currentEnd: string): Rows | undefined {
  if (!soql.includes('ApiResponse__c')) return undefined;
  if (soql.includes('GGK1PCP')) {
    return [payloadRow('GGK1PCP', 7, 0, { [PCP_KEEP]: { filterId: 'filter-keep', compiledFilter: {} } })];
  }
  if (soql.includes('ProductGroupKeysToRuleIdsMap') && !soql.includes('EligibilityRules')) {
    return [payloadRow('ProductGroupKeysToRuleIdsMap', 7, 0, { 'GGK-LEFT': [CFG1] })];
  }
  if (soql.includes('EligibilityRules')) {
    return [
      payloadRow('EligibilityRules', 7, 0, { [ELIG1]: {} }),
      payloadRow('EligibilityRules', 3, 0, { [ELIG1]: {}, [ELIG2]: {} }),
      payloadRow('AvailabilityRules', 7, 0, { [AVAIL1]: {} }),
      payloadRow('OrderAttributesConfiguration', 7, 0, {}),
      payloadRow('ProductGroupKeysToRuleIdsMap', 7, 0, { 'GGK-LEFT': [CFG1] }),
    ];
  }
  if (soql.includes(CFG1)) {
    return [
      payloadRow('CFG1-end', 7, 1, currentEnd, CFG1),
      payloadRow('CFG1-start', 7, 0, currentStart, CFG1),
      payloadRow('CFG1-old', 3, 0, { ruleActions: [{ productRelationshipId: REL1 }], ruleFilterIds: [FILTER1] }, CFG1),
    ];
  }
  if (soql.includes('compiledPricingData')) {
    return [payloadRow(`${PROD1};;;${PL}`, 7, 0, { MONTHLY: { charges: [{ id: PLE1 }] } })];
  }
  if (soql.includes('compiledContextRule')) return [];
  return undefined;
}

function catalogRows(soql: string): Rows | undefined {
  if (soql.includes('FROM vlocity_cmt__PriceListEntry__c')) {
    return [pleRow(PLE1, PROD1, 'GGK1'), pleRow(PLE1_ABSENT, PROD1, 'GGK1'), pleRow(PLE2, PROD2, 'GGK2')];
  }
  if (soql.includes('FROM vlocity_cmt__Promotion__c')) return [promoRow(PROMO1), promoRow(PROMO2)];
  if (soql.includes('FROM vlocity_cmt__PromotionItem__c')) return [];
  if (soql.includes('FROM vlocity_cmt__ProductChildItem__c')) return [];
  if (soql.includes('FROM vlocity_cmt__OverrideDefinition__c')) return [];
  if (soql.includes('FROM vlocity_cmt__AttributeAssignment__c')) return [];
  if (soql.includes('FROM PricebookEntry')) return [];
  if (soql.includes('FROM vlocity_cmt__ObjectClass__c')) return [{ Id: 'a1O000000000001AAA' }];
  if (soql.includes('FROM vlocity_cmt__RuleAssignment__c')) {
    return [{ [F('RuleId__c')]: CONTEXT1 }, { [F('RuleId__c')]: CONTEXT2 }];
  }
  if (soql.includes('FROM vlocity_cmt__Rule__c') && soql.includes('Id IN')) return [{ Id: CONTEXT1 }, { Id: CONTEXT2 }];
  if (soql.includes('FROM vlocity_cmt__ProductConfigurationProcedure__c')) {
    return [
      { Id: PCP_EXCLUDED, [F('ProductGroupKey__c')]: 'GGK1', [F('EntityFilterId__c')]: 'filter-owned' },
      { Id: PCP_KEEP, [F('ProductGroupKey__c')]: 'GGK1', [F('EntityFilterId__c')]: 'filter-keep' },
      { Id: PCP2, [F('ProductGroupKey__c')]: 'GGK2', [F('EntityFilterId__c')]: 'filter-missing' },
    ];
  }
  return undefined;
}

function indexRows(): Rows {
  return [
    cacheRow('compiledOfferHierarchy', 'GGK1', 7),
    cacheRow('compiledPricingData', `${PROD1};;;${PL}`, 7),
    cacheRow('compiledPromotionData', PROMO1, 7),
    cacheRow('compiledPromotionData', DISC1, 0),
    cacheRow('compiledPromotionData', 'discountFieldMetaData', 7),
    cacheRow('compiledAdvancedRule', CFG1, 7),
    cacheRow('compiledAdvancedRule', 'GGK1PCP', 7),
    cacheRow('compiledAdvancedRule', 'EligibilityRules', 7),
    cacheRow('compiledAdvancedRule', 'AvailabilityRules', 7),
    cacheRow('compiledAdvancedRule', 'OrderAttributesConfiguration', 7),
    cacheRow('compiledAdvancedRule', 'ProductGroupKeysToRuleIdsMap', 7),
    cacheRow('compiledContextRule', CONTEXT1, 7),
  ];
}

function cartQuery(): SoqlRunner {
  return async (soql) => {
    if (soql.includes('FROM vlocity_cmt__PriceList__c')) return [{ Id: PL }];
    if (soql.includes('FROM vlocity_cmt__ConfigurationSnapshot__c')) {
      return [
        {
          Id: 'a1S000000000012AAA',
          Name: 'Cart',
          [F('ConfigurationSnapshotId__c')]: 12,
          [F('Status__c')]: 'Active',
        },
      ];
    }
    if (soql.includes('CachedAPIResponse__c') && !soql.includes('ApiResponse__c')) {
      return [cacheRow('cartCompiledOfferHierarchy', 'GGK1', 12)];
    }
    if (soql.includes('FROM vlocity_cmt__PriceListEntry__c')) return [pleRow(PLE1, PROD1, 'GGK1', false)];
    if (soql.includes('FROM vlocity_cmt__ObjectClass__c')) return [{ Id: 'a1O000000000001AAA' }];
    if (soql.includes('FROM vlocity_cmt__RuleAssignment__c')) return [{ [F('RuleId__c')]: CONTEXT2 }];
    if (soql.includes('FROM vlocity_cmt__Rule__c') && soql.includes('Id IN')) return [{ Id: CONTEXT2 }];
    return [];
  };
}

function staleQuery(): SoqlRunner {
  return async (soql) => {
    if (soql.includes('FROM vlocity_cmt__PriceList__c')) return [{ Id: PL }];
    if (soql.includes('FROM vlocity_cmt__ConfigurationSnapshot__c')) {
      return [
        {
          Id: 'a1S000000000007AAA',
          [F('ConfigurationSnapshotId__c')]: 7,
          [F('Status__c')]: 'Active',
        },
        {
          Id: 'a1S000000000003AAA',
          [F('ConfigurationSnapshotId__c')]: 3,
          [F('Status__c')]: 'Active',
        },
      ];
    }
    if (soql.includes('CachedAPIResponse__c') && !soql.includes('ApiResponse__c')) {
      return [
        cacheRow('cartCompiledOfferHierarchy', 'fieldMetaData', 7),
        cacheRow('cartCompiledOfferHierarchy', 'GGK1', 3),
      ];
    }
    if (soql.includes('FROM vlocity_cmt__PriceListEntry__c')) return [pleRow(PLE1, PROD1, 'GGK1', false)];
    return [];
  };
}

function productQuery(options: { productActive?: boolean; lifecycle?: string }): SoqlRunner {
  return async (soql) => {
    if (soql.includes('FROM vlocity_cmt__PriceList__c')) return [{ Id: PL }];
    if (soql.includes('FROM vlocity_cmt__ConfigurationSnapshot__c')) {
      return [
        {
          Id: 'a1S000000000007AAA',
          [F('ConfigurationSnapshotId__c')]: 7,
          [F('Status__c')]: 'Active',
        },
      ];
    }
    if (soql.includes('FROM vlocity_cmt__PriceListEntry__c')) {
      return [pleRow(PLE1, PROD1, 'GGK1', true, options.productActive ?? true, true, options.lifecycle ?? 'Released')];
    }
    return [];
  };
}

function pleRow(
  id: string,
  productId: string,
  groupKey: string,
  active = true,
  productActive = true,
  orderable = true,
  lifecycle = 'Released'
): Record<string, unknown> {
  return {
    Id: id,
    [F('ProductId__c')]: productId,
    [F('PriceListId__c')]: PL,
    [F('IsActive__c')]: active,
    [F('PromotionId__c')]: null,
    [F('ProductId__r')]: {
      IsActive: productActive,
      [F('IsOrderable__c')]: orderable,
      [F('GlobalGroupKey__c')]: groupKey,
      [F('LifecycleStatus__c')]: lifecycle,
    },
  };
}

function promoRow(id: string): Record<string, unknown> {
  return {
    Id: id,
    [F('IsActive__c')]: true,
    [F('IsOrderable__c')]: true,
    [F('Code__c')]: id,
    [F('EffectiveStartDate__c')]: null,
    [F('EffectiveEndDate__c')]: null,
    RecordType: { DeveloperName: 'Promotion' },
  };
}

function cacheRow(typeName: string, key: string, snapshotId: number): Record<string, unknown> {
  return {
    [F('Type__c')]: typeName,
    [F('CacheKey__c')]: key,
    [F('ConfigurationSnapshotId__c')]: snapshotId,
    [F('OverflowSequence__c')]: 0,
  };
}

function payloadRow(
  key: string,
  snapshotId: number,
  overflow: number,
  body: unknown,
  cacheKey = key
): Record<string, unknown> {
  return {
    [F('CacheKey__c')]: cacheKey,
    [F('OverflowSequence__c')]: overflow,
    [F('ConfigurationSnapshotId__c')]: snapshotId,
    [F('ApiResponse__c')]: typeof body === 'string' ? body : JSON.stringify(body),
  };
}

function selectList(soql: string): string {
  const from = soql.indexOf(' FROM ');
  return from === -1 ? soql : soql.slice(0, from);
}
