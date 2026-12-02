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

/* eslint-disable camelcase */

import { expect } from 'chai';
import { Connection } from '@salesforce/core';
import { Finding } from '../../../../src/types/diagnostic-results.js';
import { queryBundleAssets } from '../../../../src/utils/industries-cpq/check-cart/asset-bundle.js';
import { checkAssetRecords } from '../../../../src/utils/industries-cpq/check-cart/asset-record-check.js';
import { checkOrderRecords } from '../../../../src/utils/industries-cpq/check-cart/order-record-check.js';
import { checkEntityFilterRecords } from '../../../../src/utils/industries-cpq/check-catalog/entityfilter-check.js';
import { salesforceId, streamingBulkConnection } from '../../../helpers/mock-org.js';

type Row = Record<string, unknown>;

/** Give a bulk-only mock connection an Asset describe with no attribute fields. */
function withDescribe(connection: Connection): Connection {
  (connection as unknown as { describe: () => Promise<{ fields: unknown[] }> }).describe = () =>
    Promise.resolve({ fields: [] });
  return connection;
}

function findingNamed(findings: Finding[], check: string): Finding {
  const match = findings.find((finding) => finding.check === check);
  expect(match, check).to.not.equal(undefined);
  return match as Finding;
}

describe('bundle assets that match in more than one chunk', () => {
  it('returns each asset once and always selects Id', async () => {
    const shared: Row = { Id: '02i000000000001AAA', vlocity_cmt__LineNumber__c: '0001' };
    const { connection, soql } = streamingBulkConnection(() => [shared]);
    const rootRefs = Array.from({ length: 150 }, (_, index) => salesforceId('02i', index + 10));

    const records = await queryBundleAssets(connection, { rootRefs }, 'SELECT vlocity_cmt__LineNumber__c');

    expect(soql).to.have.length(2);
    for (const statement of soql) expect(statement).to.match(/^SELECT Id, /);
    expect(records).to.have.length(1);
  });
});

describe('duplicate asset line numbers', () => {
  const duplicates = async (assets: Row[]): Promise<Finding> => {
    const { connection } = streamingBulkConnection((soql) =>
      soql.includes('FROM Asset') && !soql.includes(' AND (') ? assets : []
    );
    const checks = await checkAssetRecords({ rootRefs: ['R1', 'R2'] }, withDescribe(connection));
    return findingNamed(
      checks.flatMap((check) => check.findings),
      'asset_line_number_integrity'
    );
  };
  const asset = (id: string, line: string, root: string, reference?: string): Row => ({
    Id: id,
    Name: id,
    vlocity_cmt__LineNumber__c: line,
    vlocity_cmt__RootItemId__c: root,
    vlocity_cmt__AssetReferenceId__c: reference ?? '',
  });

  it('does not flag two roots from different original orders that are both 0001', async () => {
    const finding = await duplicates([asset('02iA', '0001', '', 'R1'), asset('02iB', '0001', '', 'R2')]);
    expect(finding.status).to.equal('pass');
  });

  it('flags the same line number twice under one root and reports the real asset ids', async () => {
    const finding = await duplicates([
      asset('02iA', '0001.0001', 'R1'),
      asset('02iB', '0001.0001', 'R1'),
      asset('02iC', '0001.0001', 'R2'),
    ]);
    expect(finding.status).to.equal('fail');
    expect(finding.affectedRecords?.map((record) => record.id)).to.deep.equal(['02iA', '02iB']);
  });

  it('skips blank line numbers', async () => {
    const finding = await duplicates([asset('02iA', '', 'R1'), asset('02iB', '', 'R1')]);
    expect(finding.status).to.equal('pass');
  });
});

describe('order item to asset mapping', () => {
  const orderItems = (count: number): Row[] =>
    Array.from({ length: count }, (_, index) => ({
      Id: salesforceId('802', index),
      'Product2.Name': `Product ${index}`,
    }));

  it('joins Asset on OrderProductId__c and chunks the IN list', async () => {
    const items = orderItems(250);
    const { connection, soql } = streamingBulkConnection((statement) => {
      if (statement.includes('FROM Order WHERE')) return [{ Id: '801000000000001AAA', Status: 'Activated' }];
      if (statement.includes('FROM OrderItem')) return items;
      if (statement.includes('FROM Asset') && statement.includes('OrderProductId__c IN')) {
        return items
          .filter((item) => statement.includes(String(item.Id)))
          .map((item) => ({
            Id: `02i${String(item.Id)}`,
            vlocity_cmt__OrderProductId__c: item.Id,
          }));
      }
      return [];
    });

    const checks = await checkOrderRecords('801000000000001AAA', connection);
    const finding = findingNamed(
      checks.assets.flatMap((check) => check.findings),
      'order_item_asset_mapping'
    );

    expect(finding.status).to.equal('pass');
    const assetQueries = soql.filter((statement) => statement.includes('FROM Asset'));
    expect(assetQueries).to.have.length(3);
    for (const statement of assetQueries) {
      expect(statement).to.include('vlocity_cmt__OrderProductId__c IN');
      expect(statement).to.not.include('OrderItemId__c');
    }
  });

  it('fails an Activated order whose items have no asset', async () => {
    const items = orderItems(2);
    const { connection } = streamingBulkConnection((statement) => {
      if (statement.includes('FROM Order WHERE')) return [{ Id: '801000000000001AAA', Status: 'Activated' }];
      if (statement.includes('FROM OrderItem')) return items;
      return [];
    });

    const checks = await checkOrderRecords('801000000000001AAA', connection);
    const finding = findingNamed(
      checks.assets.flatMap((check) => check.findings),
      'order_item_asset_mapping'
    );

    expect(finding.status).to.equal('fail');
    expect(finding.affectedRecords).to.have.length(2);
  });
});

describe('entity filters read from a bulk query', () => {
  it('labels filters from the string true and false that bulk returns', async () => {
    const { connection } = streamingBulkConnection((soql) => {
      if (soql.includes('FROM vlocity_cmt__EntityFilter__c') && soql.includes('IsActive__c')) {
        return [
          { Id: 'a1', Name: 'Active filter', vlocity_cmt__IsActive__c: 'true' },
          { Id: 'a2', Name: 'Inactive filter', vlocity_cmt__IsActive__c: 'false' },
        ];
      }
      return [];
    });

    const findings = await checkEntityFilterRecords(connection);
    const finding = findingNamed(findings, 'entity_filter_without_conditions');

    expect(finding.affectedRecords?.map((record) => [record.id, record.issue])).to.deep.equal([
      ['a1', 'Active'],
      ['a2', 'Inactive'],
    ]);
  });
});
