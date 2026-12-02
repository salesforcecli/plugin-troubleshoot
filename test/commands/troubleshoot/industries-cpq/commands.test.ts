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

import { MockTestOrgData, TestContext } from '@salesforce/core/testSetup';
import { expect } from 'chai';
import { stubSfCommandUx } from '@salesforce/sf-plugins-core';
import IndustriesCpqCheckCart from '../../../../src/commands/troubleshoot/industries-cpq/check-cart.js';
import IndustriesCpqCheckCatalog from '../../../../src/commands/troubleshoot/industries-cpq/check-catalog.js';
import { presentCpqNamespace } from '../../../../src/utils/industries-cpq/cpq-namespace.js';
import IndustriesCpqCheckCompiledData from '../../../../src/commands/troubleshoot/industries-cpq/check-compiled-data.js';

describe('industries-cpq commands', () => {
  const $$ = new TestContext();
  const testOrg = new MockTestOrgData();

  beforeEach(async () => {
    stubSfCommandUx($$.SANDBOX);
    await $$.stubAuths(testOrg);
  });

  afterEach(() => {
    $$.restore();
  });

  /** Run a command and return the error it rejected with. */
  async function failure(run: () => Promise<unknown>): Promise<Error & { exitCode?: number; actions?: string[] }> {
    try {
      await run();
    } catch (error) {
      return error as Error & { exitCode?: number; actions?: string[] };
    }
    throw new Error('expected the command to fail');
  }

  it('check-cart rejects an id whose prefix is not an Order, Quote, or Opportunity', async () => {
    const error = await failure(() =>
      IndustriesCpqCheckCart.run(['--cart-id', '001000000000001AAA', '--target-org', testOrg.username])
    );
    expect(error.message).to.include('001000000000001AAA');
    expect(error.exitCode).to.equal(1);
    expect(error.actions?.join(' ')).to.include('--cart-id');
  });

  for (const [name, run] of [
    ['check-cart', (): Promise<unknown> => IndustriesCpqCheckCart.run(['--cart-id', '801000000000001AAA'])],
    ['check-catalog', (): Promise<unknown> => IndustriesCpqCheckCatalog.run([])],
    ['check-compiled-data', (): Promise<unknown> => IndustriesCpqCheckCompiledData.run([])],
  ] as const) {
    it(`${name} requires a target org`, async () => {
      const error = await failure(run);
      expect(error.message).to.match(/target-org|No default environment/i);
    });
  }

  it('check-catalog rejects an invalid namespace before reading the org', async () => {
    const error = await failure(() =>
      IndustriesCpqCheckCatalog.run(['--namespace', 'vlocity_cmt__', '--target-org', testOrg.username])
    );
    expect(error.message).to.include('vlocity_cmt__');
    expect(error.exitCode).to.equal(1);
  });

  it('no longer accepts -ns as a short namespace flag', async () => {
    const error = await failure(() =>
      IndustriesCpqCheckCatalog.run(['-ns', 'vlocity_cpq9', '--target-org', testOrg.username])
    );
    expect(error.message).to.not.include('vlocity_cpq9 is not valid');
    expect(IndustriesCpqCheckCatalog.flags.namespace.char).to.equal(undefined);
  });

  it('check-compiled-data reads order-only and versioning from the org instead of flags', () => {
    expect(Object.keys(IndustriesCpqCheckCompiledData.flags)).to.not.include.members(['order-only', 'versioning']);
  });

  it('check-catalog takes no product, account, or price list filters', () => {
    expect(Object.keys(IndustriesCpqCheckCatalog.flags)).to.not.include.members([
      'product-id',
      'account-id',
      'price-list-id',
    ]);
  });

  it('check-compiled-data keeps --price-list-id optional and does not pin a key prefix on it', () => {
    const flag = IndustriesCpqCheckCompiledData.flags['price-list-id'] as unknown as {
      startsWith?: string;
      required?: boolean;
    };
    expect(flag.startsWith).to.equal(undefined);
    expect(flag.required).to.not.equal(true);
  });

  for (const [name, command] of [
    ['check-cart', IndustriesCpqCheckCart],
    ['check-catalog', IndustriesCpqCheckCatalog],
    ['check-compiled-data', IndustriesCpqCheckCompiledData],
  ] as const) {
    it(`${name} accepts --output-dir`, () => {
      const flag = command.flags['output-dir'] as unknown as { char?: string; exists?: boolean; required?: boolean };
      expect(flag.char).to.equal(undefined);
      expect(flag.exists).to.equal(true);
      expect(flag.required).to.not.equal(true);
    });
  }
});

describe('JSON namespace presentation', () => {
  it('reports the namespace actually used and keeps the default untouched', () => {
    const report = [{ summary: 'vlocity_cmt__Foo__c is missing' }];
    expect(JSON.stringify(presentCpqNamespace(report, 'vlocity_cpq9'))).to.include('vlocity_cpq9__Foo__c');
    expect(JSON.stringify(presentCpqNamespace(report, 'vlocity_cpq9'))).to.not.include('vlocity_cmt__');
    expect(presentCpqNamespace(report, 'vlocity_cmt')).to.equal(report);
  });
});
