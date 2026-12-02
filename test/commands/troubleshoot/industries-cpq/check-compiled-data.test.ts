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
import { compiledFailLines } from '../../../../src/commands/troubleshoot/industries-cpq/check-compiled-data.js';
import { CompiledCount } from '../../../../src/utils/industries-cpq/check-compiled-data/compiled-data-validation.js';
import {
  capPrintedLines,
  createFailIdLog,
  FAIL_ID_PRINT_LIMIT,
  moreText,
} from '../../../../src/utils/industries-cpq/fail-id-log.js';
import { salesforceId } from '../../../helpers/mock-org.js';

describe('check-compiled-data failure ids', () => {
  for (const count of [FAIL_ID_PRINT_LIMIT, FAIL_ID_PRINT_LIMIT + 1, 100_000, 1_000_000]) {
    it(`prints at most ${FAIL_ID_PRINT_LIMIT} of ${count} ids and writes every id`, () => {
      const failures = compiledFailLines([missingRules(count)], 'vlocity_cmt');
      const printed = capPrintedLines(failures.map((failure) => failure.id));
      const hidden = Math.max(0, count - FAIL_ID_PRINT_LIMIT);

      expect(failures).to.have.length(count);
      expect(printed.shown).to.have.length(Math.min(count, FAIL_ID_PRINT_LIMIT));
      expect(printed.hidden).to.equal(hidden);
      if (hidden > 0) expect(moreText(hidden)).to.equal(`+ ${hidden} more`);

      const directory = mkdtempSync(join(tmpdir(), 'fail-ids-'));
      const failIds = createFailIdLog({
        command: 'check-compiled-data',
        directory,
        now: new Date(2026, 10, 22, 18, 8, 0),
      });
      try {
        for (const failure of failures) failIds.add(failure.check, failure.id, failure.detail);
        const filePath = failIds.finish();
        const text = readFileSync(filePath ?? '', 'utf8');
        const prefix = 'Rules | Configuration rules | missing | vlocity_cmt__Rule__c';

        expect(filePath?.endsWith('check-compiled-data_fail-ids_22-11-2026-18-08-00.txt')).to.equal(true);
        expect(text.startsWith(`${prefix}\t${salesforceId('a1R', 0)}\n`)).to.equal(true);
        expect(text.endsWith(`${prefix}\t${salesforceId('a1R', count - 1)}\n`)).to.equal(true);
        expect(newlineCount(text)).to.equal(count);
        expect(failIds.finish()).to.equal(filePath);
        expect(readFileSync(filePath ?? '', 'utf8')).to.equal(text);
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

function missingRules(count: number): CompiledCount {
  const missingIds = new Array<string>(count);
  for (let index = 0; index < count; index += 1) missingIds[index] = salesforceId('a1R', index);
  return {
    job: 'Rules',
    check: 'Configuration rules',
    entity: 'vlocity_cmt__Rule__c',
    detail: null,
    scope: 'org',
    source: count,
    cache: 0,
    missing: count,
    excluded: 0,
    snapshotScoped: true,
    snapshotId: null,
    missingIds,
    excludedIds: [],
  };
}
