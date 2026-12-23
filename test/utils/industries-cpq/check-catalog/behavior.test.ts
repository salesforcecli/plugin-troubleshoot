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
import { checkAttributeAssignmentRecords } from '../../../../src/utils/industries-cpq/check-catalog/attributeassignment-check.js';
import { checkProduct2Records } from '../../../../src/utils/industries-cpq/check-catalog/product2-check.js';
import { catalogReportGroups } from '../../../../src/utils/industries-cpq/html-report.js';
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

    it(`keeps all ${count} catalog failures in the report`, () => {
      const [group] = catalogReportGroups([
        {
          label: 'Attribute assignments',
          items: [
            { id: 'attribute-assignment.picklist-type', label: 'Picklist type', finding: invalidAssignments(count) },
          ],
        },
      ]);
      const [row] = group.rows;

      expect(row.status).to.equal('FAIL');
      expect(row.severity).to.equal('CRITICAL');
      expect(row.impact).to.not.equal('');
      expect(row.lines.filter((line) => line.text.startsWith('id='))).to.have.length(count);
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
