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

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from 'chai';
import { Finding } from '../../../../src/types/diagnostic-results.js';
import { queryBundleAssets } from '../../../../src/utils/industries-cpq/check-cart/asset-bundle.js';
import { checkOrderRecords } from '../../../../src/utils/industries-cpq/check-cart/order-record-check.js';
import { fetchCartAccountId } from '../../../../src/utils/industries-cpq/check-cart/industries-line-item-diagnostics.js';
import {
  displayRecordChecks,
  RecordCheckGroup,
  ResultsPrinter,
} from '../../../../src/utils/industries-cpq/display-diagnostic.js';
import { ResultRow } from '../../../../src/utils/industries-cpq/display-diagnostic.js';
import { createFailIdLog, FAIL_ID_PRINT_LIMIT } from '../../../../src/utils/industries-cpq/fail-id-log.js';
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

describe('check-cart large logs', () => {
  for (const count of [100_000, 1_000_000]) {
    it(`prints ${count} cart failures in one table cell and a fixed number of log lines`, () => {
      const tables: ResultRow[][] = [];
      const logs: string[] = [];
      const printer: ResultsPrinter = {
        log: (message: string) => logs.push(message),
        table: (rows: ResultRow[]) => tables.push(rows),
      };
      const groups: RecordCheckGroup[] = [
        { label: 'OrderItem', checks: [{ label: 'OrderItem', findings: [invalidLines(count)] }] },
      ];
      const directory = mkdtempSync(join(tmpdir(), 'fail-ids-'));
      const failIds = createFailIdLog({ command: 'check-cart', directory, now: new Date(2026, 10, 22, 18, 8, 0) });
      try {
        displayRecordChecks(
          printer,
          { getMessage: (name: string) => name },
          { status: 'fail', summary: 'failed', findings: [] },
          groups,
          ORDER_ID,
          failIds
        );
        const filePath = failIds.finish();
        const shown = tables[0][0].result.split('\n').filter((line) => line.startsWith('- id='));

        expect(logs).to.have.length(5);
        expect(logs.join('\n').includes('- id=')).to.equal(false);
        expect(tables).to.have.length(1);
        expect(shown).to.have.length(FAIL_ID_PRINT_LIMIT);
        expect(tables[0][0].result).to.include(`+ ${count - FAIL_ID_PRINT_LIMIT} more`);
        expect(filePath?.endsWith('check-cart_fail-ids_22-11-2026-18-08-00.txt')).to.equal(true);
        const text = readFileSync(filePath ?? '', 'utf8');
        expect(text.startsWith(`OrderItem | order_line_number_integrity\t${salesforceId('802', 0)}\n`)).to.equal(true);
        expect(text.endsWith(`OrderItem | order_line_number_integrity\t${salesforceId('802', count - 1)}\n`)).to.equal(
          true
        );
        expect(newlineCount(text)).to.equal(count);
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    });
  }
});

function newlineCount(text: string): number {
  let newlines = 0;
  let index = 0;
  while (index < text.length) {
    const next = text.indexOf('\n', index);
    if (next === -1) break;
    newlines += 1;
    index = next + 1;
  }
  return newlines;
}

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
