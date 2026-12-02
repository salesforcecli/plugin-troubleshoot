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

import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from 'chai';
import {
  capJoinedLines,
  createFailIdLog,
  failIdFileName,
  FAIL_ID_PRINT_LIMIT,
} from '../../../src/utils/industries-cpq/fail-id-log.js';

describe('fail-id log', () => {
  it('names the file with day, month, year, and time', () => {
    expect(failIdFileName('check-cart', new Date(2026, 10, 22, 18, 8, 0))).to.equal(
      'check-cart_fail-ids_22-11-2026-18-08-00.txt'
    );
  });

  it('writes nothing when no failure id was recorded', () => {
    const directory = mkdtempSync(join(tmpdir(), 'fail-ids-'));
    try {
      expect(createFailIdLog({ command: 'check-cart', directory }).finish()).to.equal(null);
      expect(readdirSync(directory)).to.deep.equal([]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('writes nothing when failure ids were recorded but no output directory was given', () => {
    const log = createFailIdLog({ command: 'check-cart' });
    log.add('check', '801000000000001');
    expect(log.finish()).to.equal(null);
  });

  it('keeps 100 lines and adds + n more after that', () => {
    const lines = Array.from({ length: FAIL_ID_PRINT_LIMIT }, (_, index) => `- id=${index}`);
    expect(capJoinedLines(lines).split('\n')).to.have.length(FAIL_ID_PRINT_LIMIT);
    expect(capJoinedLines([...lines, '- id=extra'])).to.include('+ 1 more');
  });
});
