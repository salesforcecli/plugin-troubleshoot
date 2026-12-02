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
import { validateCompiledData } from '../../../../src/utils/industries-cpq/check-compiled-data/compiled-data-validation.js';
import { SoqlRunner } from '../../../../src/utils/industries-cpq/check-compiled-data/compiled-data-validation.js';
import {
  emptyInListStats,
  InListStats,
  noteInLists,
  QUERY_ERRORS,
  salesforceId,
  SOQL_MAX_LENGTH,
  withCpqSetup,
} from '../../../helpers/mock-org.js';

const PRICE_LIST = 'a3H000000000001AAA';
const NOW = new Date('2026-01-01T00:00:00.000Z');
const ID_CHUNK = 200;

describe('check-compiled-data query errors', () => {
  for (const message of [QUERY_ERRORS.soql, QUERY_ERRORS.apex, QUERY_ERRORS.timeout, QUERY_ERRORS.authentication]) {
    it(`propagates ${message.split(':')[0]} from the price-list read`, async () => {
      const query: SoqlRunner = async () => {
        throw new Error(message);
      };
      try {
        await validateCompiledData(query, { priceListId: PRICE_LIST, now: NOW });
        expect.fail(`expected ${message} to throw`);
      } catch (error) {
        expect((error as Error).message).to.equal(message);
      }
    });
  }
});

describe('check-compiled-data large IN lists', () => {
  for (const count of [100_000, 1_000_000]) {
    it(`splits ${count} generated rule ids into IN lists of at most ${ID_CHUNK}`, async () => {
      const rules = configurationRules(count);
      const stats = emptyInListStats();
      const report = await validateCompiledData(withCpqSetup(ruleQuery(rules, stats), { Versioning: 'true' }), {
        priceListId: PRICE_LIST,
        now: NOW,
      });
      const configuration = report.counts.find((item) => item.check === 'Configuration rules');

      expect(configuration?.missing).to.equal(count);
      expect(configuration?.missingIds).to.have.length(count);
      expect(stats.queries).to.equal(3 * Math.ceil(count / ID_CHUNK));
      expect(stats.maxIn).to.equal(ID_CHUNK);
      expect(stats.maxLength).to.be.lessThan(SOQL_MAX_LENGTH);
    });
  }
});

function configurationRules(count: number): Array<Record<string, unknown>> {
  const typeField = 'vlocity_cmt__Type__c';
  const rules = new Array<Record<string, unknown>>(count);
  for (let index = 0; index < count; index += 1) {
    rules[index] = { Id: salesforceId('a1R', index), [typeField]: 'Configuration' };
  }
  return rules;
}

function ruleQuery(rules: Array<Record<string, unknown>>, stats: InListStats): SoqlRunner {
  return async (soql) => {
    if (soql.includes('FROM vlocity_cmt__PriceList__c')) return [{ Id: PRICE_LIST }];
    if (
      soql.includes('FROM vlocity_cmt__Rule__c') &&
      soql.includes('vlocity_cmt__IsActive__c = true') &&
      !soql.includes('ObjectName__c')
    ) {
      return rules;
    }
    if (soql.includes('RuleId__c IN (')) noteInLists(soql, stats);
    return [];
  };
}
