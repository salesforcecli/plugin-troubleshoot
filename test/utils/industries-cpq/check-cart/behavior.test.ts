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
import { Finding } from '../../../../src/types/diagnostic-results.js';
import { queryBundleAssets } from '../../../../src/utils/industries-cpq/check-cart/asset-bundle.js';
import { checkOrderRecords } from '../../../../src/utils/industries-cpq/check-cart/order-record-check.js';
import { fetchCartAccountId } from '../../../../src/utils/industries-cpq/check-cart/industries-line-item-diagnostics.js';
import { RecordCheckGroup } from '../../../../src/utils/industries-cpq/display-diagnostic.js';
import { cartReportGroups } from '../../../../src/utils/industries-cpq/html-report.js';
import { cartValidation } from '../../../../src/utils/industries-cpq/validation-risk.js';
import {
  emptyBulkConnection,
  emptyInListStats,
  failingBulkConnection,
  noteInLists,
  QUERY_ERRORS,
  salesforceId,
  SOQL_MAX_LENGTH,
} from '../../../helpers/mock-org.js';

const ORDER_ID = '801000000000001AAA';

describe('check-cart query errors', () => {
  for (const message of [QUERY_ERRORS.soql, QUERY_ERRORS.apex, QUERY_ERRORS.timeout, QUERY_ERRORS.authentication]) {
    it(`puts ${message.split(':')[0]} on the cart findings and the account read`, async function () {
      // Timeout errors wait through real retry delays on every check.
      this.timeout(60_000);
      const failed = failingBulkConnection(message);
      const checks = await checkOrderRecords(ORDER_ID, failed.connection);
      const failures = [checks.cart, checks.lineItems, checks.assets]
        .flat()
        .flatMap((group) => group.findings)
        .filter((finding) => finding.status === 'error');

      expect(failures.length).to.be.greaterThan(0);
      for (const finding of failures) expect(finding.message).to.include(message);
      expect(failures.some((finding) => finding.message === `Failed to fetch order items: ${message}`)).to.equal(true);

      try {
        await fetchCartAccountId(ORDER_ID, 'Order', failed.connection);
        expect.fail('expected the account read to throw');
      } catch (error) {
        expect((error as Error).message).to.equal(message);
      }
    });
  }
});

describe('check-cart large IN lists', () => {
  for (const count of [100_000, 1_000_000]) {
    it(`splits ${count} generated asset ids into IN lists that fit in one SOQL statement`, async () => {
      const stats = emptyInListStats();
      const connection = emptyBulkConnection((soql) => noteInLists(soql, stats));
      const rootRefs = new Array<string>(count);
      for (let index = 0; index < count; index += 1) rootRefs[index] = salesforceId('02i', index);

      const records = await queryBundleAssets(connection, { rootRefs }, 'SELECT Id');

      expect(records).to.deep.equal([]);
      expect(stats.queries).to.equal(Math.ceil(count / 100));
      expect(stats.maxIn).to.equal(100);
      expect(stats.maxLength).to.be.lessThan(SOQL_MAX_LENGTH);
    });
  }
});

describe('check-cart large reports', () => {
  for (const count of [100_000, 1_000_000]) {
    it(`keeps all ${count} cart failures in the report, with severity, impact and remediation`, () => {
      const groups: RecordCheckGroup[] = [
        {
          label: 'OrderItem',
          checks: [
            { label: 'OrderItem', validations: [cartValidation('order.line-number')], findings: [invalidLines(count)] },
          ],
        },
      ];
      const [group] = cartReportGroups(groups);
      const [row] = group.rows;

      expect(group.rows).to.have.length(1);
      expect(row.status).to.equal('FAIL');
      expect(row.severity).to.equal('CRITICAL');
      expect(row.impact).to.not.equal('');
      expect(row.remediation).to.not.equal('');
      expect(row.lines.filter((line) => line.text.startsWith('id='))).to.have.length(count);
      expect(row.lines.at(-1)?.text).to.equal(`id=${salesforceId('802', count - 1)}`);
    });
  }

  it('leaves severity, impact and remediation blank on a passing row', () => {
    const groups: RecordCheckGroup[] = [
      {
        label: 'OrderItem',
        checks: [
          {
            label: 'OrderItem',
            validations: [cartValidation('order.line-number')],
            findings: [{ check: 'order_line_number_integrity', status: 'pass', message: 'ok' }],
          },
        ],
      },
    ];
    const [row] = cartReportGroups(groups)[0].rows;
    expect(row.severity).to.equal('');
    expect(row.impact).to.equal('');
    expect(row.remediation).to.equal('');
  });
});

function invalidLines(count: number): Finding {
  const affectedRecords = new Array(count);
  for (let index = 0; index < count; index += 1) affectedRecords[index] = { id: salesforceId('802', index) };
  return {
    check: 'order_line_number_integrity',
    status: 'fail',
    message: `Found ${count} line items`,
    affectedRecords,
  };
}
