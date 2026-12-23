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

import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { Ajv } from 'ajv';
import { Connection, Org } from '@salesforce/core';
import { MockTestOrgData, TestContext } from '@salesforce/core/testSetup';
import { expect } from 'chai';
import { stubSfCommandUx } from '@salesforce/sf-plugins-core';
import IndustriesCpqCheckCart from '../../../../src/commands/troubleshoot/industries-cpq/check-cart.js';
import IndustriesCpqCheckCompiledData, {
  CheckCompiledDataResult,
} from '../../../../src/commands/troubleshoot/industries-cpq/check-compiled-data.js';
import { DiagnosticResult } from '../../../../src/types/diagnostic-results.js';
import IndustriesCpqCheckCatalog from '../../../../src/commands/troubleshoot/industries-cpq/check-catalog.js';
import {
  failingBulkConnection,
  QUERY_ERRORS,
  routedConnection,
  runnerConnection,
  Route,
} from '../../../helpers/mock-org.js';
import { fixtureQuery, PL, splitJson, REL2, FILTER2 } from '../../../helpers/compiled-data-fixture.js';

// SfCommand._run() adds a handler for each of these signals on every run and never removes it.
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP'] as const;

// Reports are written to the current directory, so each test runs in its own temporary one.
const REPO_ROOT = process.cwd();

describe('industries-cpq run()', () => {
  const $$ = new TestContext();
  const testOrg = new MockTestOrgData();
  let savedExitCode: typeof process.exitCode;
  let dir: string;
  let savedListeners: Map<string, Array<(...args: unknown[]) => void>>;

  beforeEach(async () => {
    stubSfCommandUx($$.SANDBOX);
    await $$.stubAuths(testOrg);
    savedExitCode = process.exitCode;
    savedListeners = new Map(
      SIGNALS.map((signal) => [signal, process.listeners(signal) as Array<(...args: unknown[]) => void>])
    );
    process.exitCode = undefined;
    dir = mkdtempSync(join(tmpdir(), 'cpq-report-'));
    process.chdir(dir);
  });

  afterEach(() => {
    process.exitCode = savedExitCode;
    // Keep the handlers that existed before the test, so they do not pile up across runs.
    for (const signal of SIGNALS) {
      const before = savedListeners.get(signal) ?? [];
      for (const listener of process.listeners(signal)) {
        if (!before.includes(listener as (...args: unknown[]) => void)) process.removeListener(signal, listener);
      }
    }
    $$.restore();
    process.chdir(REPO_ROOT);
    rmSync(dir, { recursive: true, force: true });
  });

  /**
   * Hand the command a connection whose bulk query and describe come from the fake. Org setup also calls
   * getConnection, so every other member still comes from the real (stubbed-auth) connection.
   */
  function useConnection(fake: Connection): void {
    // The original runs with the stub's own `this`, so it must stay unbound.
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const original = Org.prototype.getConnection;
    const overridden = new Set<string | symbol>(['bulk2', 'describe', 'query']);
    $$.SANDBOX.stub(Org.prototype, 'getConnection').callsFake(function (this: Org, version?: string): Connection {
      const real = original.call(this, version);
      return new Proxy(real, {
        get: (target, prop, receiver): unknown =>
          overridden.has(prop) ? Reflect.get(fake, prop) : Reflect.get(target, prop, receiver),
      });
    });
  }

  describe('check-catalog', () => {
    // Bulk API 2.0 returns CSV, so booleans arrive as the strings "true" and "false".
    const inactiveFilter: Route = {
      when: /FROM vlocity_cmt__EntityFilter__c/,
      rows: [{ Id: 'a1B000000000001AAA', Name: 'No conditions', vlocity_cmt__IsActive__c: 'false' }],
    };

    it('passes and leaves the exit code alone when the org has no catalog problems', async () => {
      useConnection(routedConnection([]).connection);
      const result = await IndustriesCpqCheckCatalog.run(['--target-org', testOrg.username]);
      expect(result.status).to.equal('pass');
      expect(result.findings.length).to.be.greaterThan(0);
      expect(process.exitCode).to.equal(undefined);
    });

    it('fails and exits 1 when a check finds bad data', async () => {
      useConnection(routedConnection([inactiveFilter]).connection);
      const result = await IndustriesCpqCheckCatalog.run(['--target-org', testOrg.username]);
      expect(result.status).to.equal('fail');
      expect(result.findings.some((finding) => finding.status === 'fail')).to.equal(true);
      expect(process.exitCode).to.equal(1);
    });

    it('reports an org without CPQ as an error, not as findings', async () => {
      useConnection(failingBulkConnection(QUERY_ERRORS.soql).connection);
      const result = await IndustriesCpqCheckCatalog.run(['--target-org', testOrg.username]);
      expect(result.status).to.equal('error');
      expect(result.findings.every((finding) => finding.status === 'error')).to.equal(true);
      expect(process.exitCode).to.equal(1);
    });

    describe('report', () => {
      it('writes an HTML report to the current directory and returns its path', async () => {
        useConnection(routedConnection([inactiveFilter]).connection);
        const result = await IndustriesCpqCheckCatalog.run(['--target-org', testOrg.username]);
        expect(result.reportFile).to.be.a('string');
        expect(dirname(result.reportFile as string)).to.equal(realpathSync(dir));
        expect(basename(result.reportFile as string)).to.match(
          /^check-catalog_report_\d{2}-\d{2}-\d{4}-\d{2}-\d{2}-\d{2}\.html$/
        );
        const html = readFileSync(result.reportFile as string, 'utf8');
        expect(html).to.include('a1B000000000001AAA');
        expect(html).to.not.include('{{REPORT_DATA}}');
        expect(readdirSync(dir)).to.have.length(1);
      });

      it('writes the report when everything passes', async () => {
        useConnection(routedConnection([]).connection);
        const result = await IndustriesCpqCheckCatalog.run(['--target-org', testOrg.username]);
        expect(existsSync(result.reportFile as string)).to.equal(true);
      });

      it('writes the report with --json too', async () => {
        useConnection(routedConnection([inactiveFilter]).connection);
        const result = await IndustriesCpqCheckCatalog.run(['--target-org', testOrg.username, '--json']);
        expect(existsSync(result.reportFile as string)).to.equal(true);
      });
    });

    it('returns the same result in --json mode', async () => {
      useConnection(routedConnection([inactiveFilter]).connection);
      const result = await IndustriesCpqCheckCatalog.run(['--target-org', testOrg.username, '--json']);
      expect(result.status).to.equal('fail');
      expect(process.exitCode).to.equal(1);
    });
  });

  describe('check-cart', () => {
    const ORDER_ID = '801000000000001AAA';
    const cartRoutes: Route[] = [
      { when: /SELECT AccountId FROM Order/, rows: [{ AccountId: '001000000000001AAA' }] },
      { when: /SELECT Id, Status FROM Order/, rows: [{ Id: ORDER_ID, Status: 'Draft' }] },
      {
        when: /SELECT vlocity_cmt__PriceListId__c FROM Order/,
        rows: [{ vlocity_cmt__PriceListId__c: 'a3H000000000001AAA' }],
      },
      {
        when: /FROM vlocity_cmt__PriceList__c WHERE Id=/,
        rows: [{ Id: 'a3H000000000001AAA', Name: 'List', vlocity_cmt__IsActive__c: true }],
      },
    ];
    const run = async (...extra: string[]): Promise<DiagnosticResult> =>
      IndustriesCpqCheckCart.run(['--cart-id', ORDER_ID, '--target-org', testOrg.username, ...extra]);

    it('stops with a clear error when the cart does not exist', async () => {
      useConnection(routedConnection([]).connection);
      try {
        await run();
        expect.fail('expected the command to fail');
      } catch (error) {
        expect((error as Error).message).to.include(ORDER_ID);
      }
    });

    it('passes and leaves the exit code alone for an order with no problems', async () => {
      useConnection(routedConnection(cartRoutes).connection);
      const result = await run();
      expect(result.status).to.equal('pass');
      expect(result.orderId).to.equal(ORDER_ID);
      expect(result.accountId).to.equal('001000000000001AAA');
      expect(process.exitCode).to.equal(undefined);
    });

    it('reads the order and its account over REST, not as Bulk jobs', async () => {
      const { connection, soql, lookups } = routedConnection(cartRoutes);
      useConnection(connection);
      await run();
      expect(lookups.some((statement) => statement.includes('FROM Order WHERE Id='))).to.equal(true);
      expect(lookups.every((statement) => statement.includes('WHERE Id='))).to.equal(true);
      // Id lookups never become Bulk jobs.
      expect(soql.filter((statement) => /FROM (Order|Account) WHERE Id=/.test(statement))).to.deep.equal([]);
    });

    it('fails and exits 1 when an order item has no root item id', async () => {
      const rootless: Route = {
        when: /FROM OrderItem WHERE OrderId=.*RootItemId__c = NULL/,
        rows: [{ Id: '802000000000001AAA' }],
      };
      useConnection(routedConnection([rootless, ...cartRoutes]).connection);
      const result = await run();
      expect(result.status).to.equal('fail');
      expect(process.exitCode).to.equal(1);
    });

    describe('with assets', () => {
      const ITEM_A = '802000000000001AAA';
      const ITEM_B = '802000000000002AAA';
      const BUNDLE_FIELDS = [
        'vlocity_cmt__RootItemId__c',
        'vlocity_cmt__AssetReferenceId__c',
        'vlocity_cmt__LineNumber__c',
      ];
      type TestAsset = { Id: string; root: string; line: string };
      const asset = (index: number, root: string, line = '0001'): TestAsset => ({
        Id: `02i00000000000${index}AAA`,
        root,
        line,
      });

      /** An activated order with two root items, each assetized, and the given bundle assets. */
      function assetRoutes(assets: TestAsset[]): Route[] {
        const rows = assets.map((item) => ({
          Id: item.Id,
          Name: item.Id,
          vlocity_cmt__LineNumber__c: item.line,
          vlocity_cmt__RootItemId__c: item.root,
        }));
        return [
          { when: /SELECT AccountId FROM Order/, rows: [{ AccountId: '001000000000001AAA' }] },
          { when: /SELECT Id, Status FROM Order/, rows: [{ Id: ORDER_ID, Status: 'Activated' }] },
          {
            when: /SELECT vlocity_cmt__PriceListId__c FROM Order/,
            rows: [{ vlocity_cmt__PriceListId__c: 'a3H000000000001AAA' }],
          },
          {
            when: /FROM vlocity_cmt__PriceList__c WHERE Id=/,
            rows: [{ Id: 'a3H000000000001AAA', Name: 'List', vlocity_cmt__IsActive__c: true }],
          },
          {
            when: /FROM OrderItem WHERE OrderId='[^']*'$/,
            rows: [ITEM_A, ITEM_B].map((Id) => ({
              Id,
              vlocity_cmt__LineNumber__c: '0001',
              vlocity_cmt__RootItemId__c: Id,
            })),
          },
          {
            when: /FROM Asset WHERE vlocity_cmt__OrderProductId__c IN/,
            rows: [
              { Id: assets[0].Id, vlocity_cmt__OrderProductId__c: ITEM_A, vlocity_cmt__RootItemId__c: assets[0].root },
              { Id: assets[1].Id, vlocity_cmt__OrderProductId__c: ITEM_B, vlocity_cmt__RootItemId__c: assets[1].root },
            ],
          },
          {
            when: /SELECT Id, vlocity_cmt__LineNumber__c, vlocity_cmt__RootItemId__c, vlocity_cmt__AssetReferenceId__c FROM Asset/,
            rows,
          },
          { when: /SELECT Id, Name, Product2\.Name, .* FROM Asset WHERE \(/, rows },
        ];
      }

      it('passes when two original orders each have a 0001 root (a MACD order)', async () => {
        const assets = [asset(1, ITEM_A), asset(2, ITEM_B)];
        useConnection(routedConnection(assetRoutes(assets), BUNDLE_FIELDS).connection);
        const result = await run();
        expect(result.status).to.equal('pass');
        expect(result.findings.some((finding) => finding.check === 'asset_line_number_integrity')).to.equal(true);
        expect(process.exitCode).to.equal(undefined);
      });

      it('fails when two assets under the same root share a line number', async () => {
        const assets = [asset(1, ITEM_A), asset(2, ITEM_A)];
        useConnection(routedConnection(assetRoutes(assets), BUNDLE_FIELDS).connection);
        const result = await run();
        expect(result.status).to.equal('fail');
        const finding = result.findings.find((candidate) => candidate.check === 'asset_line_number_integrity');
        expect(finding?.status).to.equal('fail');
        expect(process.exitCode).to.equal(1);
      });

      it('fails when an asset has no OrderProductId__c', async () => {
        const assets = [asset(1, ITEM_A), asset(2, ITEM_B)];
        const missing: Route = {
          when: /SELECT Id, Name, vlocity_cmt__OrderProductId__c FROM Asset/,
          rows: [{ Id: assets[0].Id, Name: 'Orphan' }],
        };
        useConnection(routedConnection([missing, ...assetRoutes(assets)], BUNDLE_FIELDS).connection);
        const result = await run();
        expect(result.status).to.equal('fail');
        expect(process.exitCode).to.equal(1);
      });

      it('throws, not passes, when the asset bundle cannot be resolved', async () => {
        const assets = [asset(1, ITEM_A), asset(2, ITEM_B)];
        const unreadable: Route = {
          when: /SELECT Id, vlocity_cmt__RootItemId__c, vlocity_cmt__AssetReferenceId__c, vlocity_cmt__LineNumber__c FROM OrderItem/,
          reject: QUERY_ERRORS.soql,
        };
        useConnection(routedConnection([unreadable, ...assetRoutes(assets)], BUNDLE_FIELDS).connection);
        try {
          await run();
          expect.fail('expected the command to fail');
        } catch (error) {
          expect((error as Error).message).to.include('Unable to resolve the root asset bundle');
        }
      });
    });

    it('reports an org without CPQ as an error', async () => {
      useConnection(failingBulkConnection(QUERY_ERRORS.soql).connection);
      try {
        await run();
        expect.fail('expected the command to fail');
      } catch (error) {
        expect((error as Error).message).to.include('MALFORMED_QUERY');
      }
    });
  });

  describe('check-compiled-data', () => {
    const listRoute = (rows: Array<Record<string, unknown>>): Route => ({
      when: /FROM vlocity_cmt__PriceList__c/,
      rows,
    });
    const run = async (...extra: string[]): Promise<CheckCompiledDataResult> =>
      IndustriesCpqCheckCompiledData.run(['--target-org', testOrg.username, ...extra]);

    it('passes with no reports when the org has no price lists', async () => {
      useConnection(routedConnection([listRoute([])]).connection);
      const result = await run();
      expect(result.status).to.equal('pass');
      expect(result.reports).to.deep.equal([]);
      expect(process.exitCode).to.equal(undefined);
      expect(result.reportFile).to.match(/check-compiled-data_report_\d{2}-\d{2}-\d{4}-\d{2}-\d{2}-\d{2}\.html$/);
    });

    it('skips inactive price lists and lists them, reading "false" as a string', async () => {
      const { connection, soql } = routedConnection([
        listRoute([{ Id: 'a0B000000000001AAA', Name: 'Retired', vlocity_cmt__IsActive__c: 'false' }]),
      ]);
      useConnection(connection);
      const result = await run();
      expect(result.reports).to.deep.equal([]);
      expect(result.inactivePriceLists).to.deep.equal([{ id: 'a0B000000000001AAA', name: 'Retired' }]);
      expect(readFileSync(result.reportFile as string, 'utf8')).to.include('Retired (a0B000000000001AAA)');
      expect(soql.some((statement) => statement.includes('CachedAPIResponse__c'))).to.equal(false);
    });

    it('keeps the other price list reports when one price list fails, and exits 1', async () => {
      const good = 'a0B000000000001AAA';
      const bad = 'a0B000000000002AAA';
      useConnection(
        routedConnection([
          { when: new RegExp(bad), reject: QUERY_ERRORS.soql },
          listRoute([
            { Id: good, Name: 'Good', vlocity_cmt__IsActive__c: 'true' },
            { Id: bad, Name: 'Bad', vlocity_cmt__IsActive__c: 'true' },
          ]),
        ]).connection
      );
      const result = await run();
      expect(result.reports).to.have.length(2);
      expect(result.reports.map((report: { status: string }) => report.status)).to.include('error');
      expect(result.status).to.equal('error');
      expect(process.exitCode).to.equal(1);
    });

    describe('with several price lists and a full compiled-data fixture', () => {
      const PL_B = 'a3H000000000002AAA';

      /** Serve the single-price-list fixture for two lists: the listing and per-list lookups name both. */
      function twoPriceLists(soqls: string[]): Connection {
        const [currentStart, currentEnd] = splitJson({
          ruleActions: [{ productRelationshipId: REL2 }],
          ruleFilterIds: [FILTER2],
        });
        const fixture = fixtureQuery(soqls, currentStart, currentEnd);
        return runnerConnection(async (soql) => {
          if (soql.includes('FROM vlocity_cmt__PriceList__c')) {
            const asked = [PL, PL_B].filter((id) => soql.includes(id));
            const ids = asked.length > 0 ? asked : [PL, PL_B];
            return ids.map((Id) => ({ Id, Name: Id === PL ? 'A' : 'B', vlocity_cmt__IsActive__c: 'true' }));
          }
          return fixture(soql);
        });
      }

      it('reports each price list on its own', async () => {
        const soqls: string[] = [];
        useConnection(twoPriceLists(soqls));
        const result = await run();
        expect(result.reports.map((report: { priceListId: string }) => report.priceListId)).to.deep.equal([PL, PL_B]);
        expect(result.status).to.equal('fail');
        expect(process.exitCode).to.equal(1);
        const counted = (key: string): number => soqls.filter((soql) => soql.includes(key)).length;
        // The org-wide reads run once, however many price lists follow.
        expect(counted('CpqConfigurationSetup__c')).to.equal(1);
        expect(counted('FROM vlocity_cmt__ConfigurationSnapshot__c')).to.equal(1);
        // Each list reads its own price list entries.
        const entryReads = soqls.filter((soql) => soql.includes('FROM vlocity_cmt__PriceListEntry__c'));
        expect(entryReads.some((soql) => soql.includes(PL_B))).to.equal(true);
        expect(entryReads.some((soql) => soql.includes(PL) && !soql.includes(PL_B))).to.equal(true);
      });
    });

    it('fails the command when the one price list that was asked for cannot be read', async () => {
      useConnection(routedConnection([{ when: /PriceList|Cached|Snapshot/, reject: QUERY_ERRORS.soql }]).connection);
      try {
        await run('--price-list-id', 'a0B000000000001AAA');
        expect.fail('expected the command to fail');
      } catch (error) {
        expect((error as Error).message).to.include('MALFORMED_QUERY');
      }
    });
  });

  describe('--json output', () => {
    /** Check a command result, as `--json` would print it, against the schema shipped for that command. */
    function expectMatchesSchema(schemaFile: string, result: unknown): void {
      const schema = JSON.parse(readFileSync(join(REPO_ROOT, 'schemas', schemaFile), 'utf8')) as object;
      const validate = new Ajv({ strict: false }).compile(schema);
      const printed: unknown = JSON.parse(JSON.stringify(result));
      expect(validate(printed), JSON.stringify(validate.errors)).to.equal(true);
    }

    const inactiveFilter: Route = {
      when: /FROM vlocity_cmt__EntityFilter__c/,
      rows: [{ Id: 'a1B000000000001AAA', Name: 'F', vlocity_cmt__IsActive__c: 'false' }],
    };

    it('check-catalog output matches its schema when it passes', async () => {
      useConnection(routedConnection([]).connection);
      const result = await IndustriesCpqCheckCatalog.run(['--target-org', testOrg.username, '--json']);
      expectMatchesSchema('troubleshoot-industries__cpq-check__catalog.json', result);
    });

    it('check-catalog output matches its schema when it fails', async () => {
      useConnection(routedConnection([inactiveFilter]).connection);
      const result = await IndustriesCpqCheckCatalog.run(['--target-org', testOrg.username, '--json']);
      expectMatchesSchema('troubleshoot-industries__cpq-check__catalog.json', result);
    });

    it('check-cart output matches its schema', async () => {
      useConnection(
        routedConnection([
          { when: /SELECT AccountId FROM Order/, rows: [{ AccountId: '001000000000001AAA' }] },
          { when: /SELECT Id, Status FROM Order/, rows: [{ Id: '801000000000001AAA', Status: 'Draft' }] },
        ]).connection
      );
      const result = await IndustriesCpqCheckCart.run([
        '--cart-id',
        '801000000000001AAA',
        '--target-org',
        testOrg.username,
        '--json',
      ]);
      expectMatchesSchema('troubleshoot-industries__cpq-check__cart.json', result);
    });

    it('check-compiled-data output matches its schema, with a full report and an error report', async () => {
      const bad = 'a0B000000000002AAA';
      useConnection(
        routedConnection([
          { when: new RegExp(bad), reject: QUERY_ERRORS.soql },
          {
            when: /FROM vlocity_cmt__PriceList__c/,
            rows: [
              { Id: 'a0B000000000001AAA', Name: 'Good', vlocity_cmt__IsActive__c: 'true' },
              { Id: bad, Name: 'Bad', vlocity_cmt__IsActive__c: 'true' },
              { Id: 'a0B000000000003AAA', Name: 'Retired', vlocity_cmt__IsActive__c: 'false' },
            ],
          },
        ]).connection
      );
      const result = await IndustriesCpqCheckCompiledData.run(['--target-org', testOrg.username, '--json']);
      expectMatchesSchema('troubleshoot-industries__cpq-check__compiled__data.json', result);
    });
  });
});
