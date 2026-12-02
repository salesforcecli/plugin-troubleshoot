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
import type { Connection } from '@salesforce/core';
import { checkActivePricebookEntries } from '../../../../src/utils/industries-cpq/check-cart/industries-line-item-diagnostics.js';
import { withCpqNamespace } from '../../../../src/utils/industries-cpq/cpq-namespace.js';
import { failingBulkConnection, salesforceId, streamingBulkConnection } from '../../../helpers/mock-org.js';

function reader(connection: Connection): ReturnType<typeof withCpqNamespace> {
  (connection as unknown as { describe: () => Promise<{ fields: unknown[] }> }).describe = () =>
    Promise.resolve({ fields: [] });
  return withCpqNamespace(connection, 'vlocity_cmt');
}

describe('active PricebookEntry check', () => {
  const items = Array.from({ length: 250 }, (_, index) => ({
    Id: salesforceId('802', index),
    Product2Id: salesforceId('01t', index),
  }));

  it('splits a cart with many products into several queries', async () => {
    const { connection, soql } = streamingBulkConnection((statement) =>
      statement.includes('FROM Order') ? [{ Id: '801000000000001AAA', Pricebook2Id: '01s000000000001AAA' }] : []
    );
    const finding = await checkActivePricebookEntries('801000000000001AAA', 'Order', items, reader(connection));
    const pbeQueries = soql.filter((statement) => statement.includes('FROM PricebookEntry'));
    expect(pbeQueries).to.have.length(3);
    expect(finding.status).to.equal('fail');
    expect(finding.affectedRecords?.length).to.equal(250);
  });

  it('reports a query failure as an error finding instead of throwing', async () => {
    const { connection } = failingBulkConnection('MALFORMED_QUERY: bad');
    const finding = await checkActivePricebookEntries('801000000000001AAA', 'Order', items, reader(connection));
    expect(finding.status).to.equal('error');
    expect(finding.message).to.include('Failed to check active PricebookEntry records');
    expect(finding.message).to.include('MALFORMED_QUERY');
  });
});
