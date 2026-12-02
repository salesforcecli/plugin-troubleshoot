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

import type { SoqlRunner } from '../../src/utils/industries-cpq/check-compiled-data/compiled-data-validation.js';

export const PL = 'a3H000000000001AAA';
export const PROD1 = '01t000000000001AAA';
export const PROD2 = '01t000000000002AAA';
export const CFG1 = 'a1R000000000001AAA';
export const CFG2 = 'a1R000000000002AAA';
export const ELIG1 = 'a1R000000000003AAA';
export const ELIG2 = 'a1R000000000004AAA';
export const AVAIL1 = 'a1R000000000005AAA';
export const ATTR1 = 'a1R000000000006AAA';
export const REL1 = 'a1X000000000001AAA';
export const REL2 = 'a1X000000000002AAA';
export const FILTER1 = 'a1F000000000001AAA';
export const FILTER2 = 'a1F000000000002AAA';
export const PROMO1 = 'a0p000000000001AAA';
export const PROMO2 = 'a0p000000000002AAA';
export const DISC1 = 'a0p000000000003AAA';
export const DISC_OFF = 'a0p000000000004AAA';
export const CONTEXT1 = 'a1R000000000007AAA';
export const CONTEXT2 = 'a1R000000000008AAA';
export const PLE1 = 'a1c000000000001AAA';
export const PLE1_ABSENT = 'a1c000000000003AAA';
export const PLE2 = 'a1c000000000002AAA';
export const PCP_EXCLUDED = 'a1P000000000001AAA';
export const PCP_KEEP = 'a1P000000000002AAA';
export const PCP2 = 'a1P000000000003AAA';
export const NOW = new Date('2026-11-16T12:00:00.000Z');

export const F = (name: string): string => `vlocity_cmt__${name}`;

export function splitJson(value: unknown): [string, string] {
  const body = JSON.stringify(value);
  const midpoint = Math.floor(body.length / 2);
  return [body.slice(0, midpoint), body.slice(midpoint)];
}

export type Rows = Array<Record<string, unknown>>;

export function fixtureQuery(soqls: string[], currentStart: string, currentEnd: string): SoqlRunner {
  return async (soql) => {
    soqls.push(soql);
    const rows = orgRows(soql) ?? payloadRows(soql, currentStart, currentEnd) ?? catalogRows(soql);
    if (rows) return rows;
    throw new Error(`Unexpected SOQL: ${soql}`);
  };
}

export function orgRows(soql: string): Rows | undefined {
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

export function payloadRows(soql: string, currentStart: string, currentEnd: string): Rows | undefined {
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

export function catalogRows(soql: string): Rows | undefined {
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

export function indexRows(): Rows {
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

export function cartQuery(): SoqlRunner {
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

export function staleQuery(): SoqlRunner {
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

export function productQuery(options: { productActive?: boolean; lifecycle?: string }): SoqlRunner {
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

export function pleRow(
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

export function promoRow(id: string): Record<string, unknown> {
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

export function cacheRow(typeName: string, key: string, snapshotId: number): Record<string, unknown> {
  return {
    [F('Type__c')]: typeName,
    [F('CacheKey__c')]: key,
    [F('ConfigurationSnapshotId__c')]: snapshotId,
    [F('OverflowSequence__c')]: 0,
  };
}

export function payloadRow(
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

export function selectList(soql: string): string {
  const from = soql.indexOf(' FROM ');
  return from === -1 ? soql : soql.slice(0, from);
}
