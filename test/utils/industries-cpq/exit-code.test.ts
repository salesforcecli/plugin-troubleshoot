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
import { setExitCode } from '../../../src/utils/industries-cpq/exit-code.js';
import { resultFrom } from '../../../src/utils/industries-cpq/display-diagnostic.js';

describe('exit code', () => {
  let saved: typeof process.exitCode;
  beforeEach(() => {
    saved = process.exitCode;
    process.exitCode = undefined;
  });
  afterEach(() => {
    process.exitCode = saved;
  });

  it('sets 1 for fail and error only', () => {
    setExitCode('pass');
    setExitCode('warning');
    expect(process.exitCode).to.equal(undefined);
    setExitCode('fail');
    expect(process.exitCode).to.equal(1);
    process.exitCode = undefined;
    setExitCode('error');
    expect(process.exitCode).to.equal(1);
  });

  it('resultFrom ranks error above fail above pass', () => {
    const pass = { check: 'a', status: 'pass' as const, message: '' };
    const fail = { check: 'b', status: 'fail' as const, message: '' };
    const error = { check: 'c', status: 'error' as const, message: 'Failed to x' };
    expect(resultFrom([pass], 'X').status).to.equal('pass');
    expect(resultFrom([pass, fail], 'X').status).to.equal('fail');
    expect(resultFrom([pass, fail, error], 'X').status).to.equal('error');
  });
});
