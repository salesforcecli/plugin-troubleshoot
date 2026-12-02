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
import { checkAttributeAssignmentRecords } from '../../../../src/utils/industries-cpq/check-catalog/attributeassignment-check.js';
import { checkProduct2Records } from '../../../../src/utils/industries-cpq/check-catalog/product2-check.js';
import {
  CatalogPrinter,
  collectCatalogFailIds,
  displayCatalogCheck,
} from '../../../../src/utils/industries-cpq/display-diagnostic.js';
import { ResultRow } from '../../../../src/utils/industries-cpq/display-diagnostic.js';
import { createFailIdLog, FAIL_ID_PRINT_LIMIT } from '../../../../src/utils/industries-cpq/fail-id-log.js';
import {
  failingBulkConnection,
  QUERY_ERRORS,
  salesforceId,
  streamingBulkConnection,
} from '../../../helpers/mock-org.js';

describe('check-catalog query errors', () => {
  for (const message of [QUERY_ERRORS.soql, QUERY_ERRORS.apex, QUERY_ERRORS.timeout, QUERY_ERRORS.authentication]) {
    it(`puts ${message.split(':')[0]} on the catalog finding`, async () => {
      const failed = failingBulkConnection(message);
      const findings = await checkProduct2Records(failed.connection);
      const failures = findings.filter((finding) => finding.status === 'error');

      expect(failures.length).to.be.greaterThan(0);
      for (const finding of failures) expect(finding.message).to.include(message);
      expect(findings[0].message).to.equal(`Failed to check duplicate ProductCode values: ${message}`);
    });
  }
});

describe('check-catalog large results', () => {
  for (const count of [100_000, 1_000_000]) {
    it(`keeps all ${count} generated invalid attribute assignments`, async () => {
      const streamed = streamingBulkConnection((soql) => {
        if (soql.includes('PicklistId__c')) return [];
        return assignments(count);
      });

      const [finding] = await checkAttributeAssignmentRecords(streamed.connection);

      expect(finding.status).to.equal('fail');
      expect(finding.message).to.include(`Found ${count} attribute assignment(s)`);
      expect(finding.affectedRecords).to.have.length(count);
      expect(finding.affectedRecords?.[0].id).to.equal(salesforceId('a1R', 0));
      expect(finding.affectedRecords?.[count - 1].id).to.equal(salesforceId('a1R', count - 1));
      expect(streamed.soql).to.have.length(2);
    });

    it(`records ${count} catalog failures without printing anything`, () => {
      const directory = mkdtempSync(join(tmpdir(), 'fail-ids-'));
      const failIds = createFailIdLog({ command: 'check-catalog', directory, now: new Date(2026, 10, 22, 18, 8, 0) });
      try {
        collectCatalogFailIds(failIds, {
          label: 'Attribute assignments',
          items: [{ label: 'Required fields', finding: invalidAssignments(count) }],
        });
        expectFailFile(
          failIds.finish() ?? '',
          count,
          `Attribute assignments | attribute_assignment_missing_fields\t${salesforceId('a1R', 0)}`,
          `Attribute assignments | attribute_assignment_missing_fields\t${salesforceId('a1R', count - 1)}\n`
        );
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    });

    it(`prints ${count} catalog failures as one table cell`, () => {
      const printed = captureCatalog();
      const directory = mkdtempSync(join(tmpdir(), 'fail-ids-'));
      const failIds = createFailIdLog({ command: 'check-catalog', directory, now: new Date(2026, 10, 22, 18, 8, 0) });
      try {
        displayCatalogCheck(
          printed.printer,
          {
            label: 'Attribute assignments',
            items: [{ label: 'Required fields', finding: invalidAssignments(count) }],
          },
          failIds
        );
        const filePath = failIds.finish();

        expect(printed.logs).to.deep.equal([]);
        expect(printed.tables).to.have.length(1);
        expect(printed.tables[0]).to.have.length(1);
        expect(bulletCount(printed.tables[0][0].result)).to.equal(FAIL_ID_PRINT_LIMIT);
        expect(printed.tables[0][0].result).to.include(`+ ${count - FAIL_ID_PRINT_LIMIT} more`);
        expect(filePath?.endsWith('check-catalog_fail-ids_22-11-2026-18-08-00.txt')).to.equal(true);
        expectFailFile(
          filePath ?? '',
          count,
          `Attribute assignments | attribute_assignment_missing_fields\t${salesforceId('a1R', 0)}`,
          `Attribute assignments | attribute_assignment_missing_fields\t${salesforceId('a1R', count - 1)}\n`
        );
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    });
  }
});

function* assignments(count: number): Generator<Record<string, unknown>> {
  for (let index = 0; index < count; index += 1) yield { Id: salesforceId('a1R', index) };
}

function invalidAssignments(count: number): Finding {
  const affectedRecords = new Array(count);
  for (let index = 0; index < count; index += 1) affectedRecords[index] = { id: salesforceId('a1R', index) };
  return {
    check: 'attribute_assignment_missing_fields',
    status: 'fail',
    message: `Found ${count} attribute assignment(s)`,
    affectedRecords,
  };
}

function captureCatalog(): { printer: CatalogPrinter; tables: ResultRow[][]; logs: string[] } {
  const tables: ResultRow[][] = [];
  const logs: string[] = [];
  const printer: CatalogPrinter = {
    log: (message: string) => logs.push(message),
    logSuccess: (message: string) => logs.push(message),
    styledHeader: (message: string) => logs.push(message),
    warn: (message: string) => logs.push(message),
    table: (rows: ResultRow[]) => tables.push(rows),
  };
  return { printer, tables, logs };
}

function bulletCount(result: string): number {
  return result.split('\n').filter((line) => line.startsWith('- id=')).length;
}

function expectFailFile(filePath: string, count: number, firstLine: string, lastLine: string): void {
  const text = readFileSync(filePath, 'utf8');
  expect(text.startsWith(`${firstLine}\n`)).to.equal(true);
  expect(text.endsWith(lastLine)).to.equal(true);
  let newlines = 0;
  let index = 0;
  while (index < text.length) {
    const next = text.indexOf('\n', index);
    if (next === -1) break;
    newlines += 1;
    index = next + 1;
  }
  expect(newlines).to.equal(count);
}
