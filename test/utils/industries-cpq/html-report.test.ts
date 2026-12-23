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

import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { expect } from 'chai';
import {
  renderReport,
  reportFileName,
  ReportData,
  writeReport,
} from '../../../src/utils/industries-cpq/html-report.js';

const DATA: ReportData = {
  title: 'Title',
  command: 'check-cart',
  generatedAt: 'now',
  status: 'FAIL',
  summary: 'x',
  context: [],
  groups: [
    {
      label: 'Order',
      rows: [
        {
          no: '1',
          validation: 'v',
          status: 'FAIL',
          lines: [
            { text: '</script><script>alert(1)</script>', details: [] },
            { text: 'cost $& $1 $`', details: ['a=b'] },
          ],
          severity: 'HIGH',
          impact: 'i',
          remediation: '',
        },
      ],
    },
  ],
};

/** The JSON the page reads back, taken from the script tag. */
function embedded(html: string): ReportData {
  const match = /<script type="application\/json" id="report-data">([\s\S]*?)<\/script>/.exec(html);
  return JSON.parse(match?.[1] ?? '{}') as ReportData;
}

describe('html report', () => {
  it('replaces only the data token, and the data cannot close the script tag', () => {
    const html = renderReport(DATA);
    expect(html).to.not.include('{{REPORT_DATA}}');
    expect(html).to.not.include('</script><script>alert(1)');
    expect(embedded(html)).to.deep.equal(DATA);
  });

  it('keeps $ sequences in the data literal', () => {
    expect(embedded(renderReport(DATA)).groups[0].rows[0].lines[1].text).to.equal('cost $& $1 $`');
  });

  it('uses a template without html built in code', () => {
    const html = renderReport(DATA, 'a{{REPORT_DATA}}b');
    expect(html.startsWith('a{')).to.equal(true);
    expect(html.endsWith('}b')).to.equal(true);
  });

  it('names the file <command>_report_<dd-mm-yyyy-hh-mm-ss>.html', () => {
    expect(reportFileName('check-cart', new Date(2026, 10, 22, 18, 8, 5))).to.equal(
      'check-cart_report_22-11-2026-18-08-05.html'
    );
  });

  it('writes the report into the given directory', () => {
    const dir = mkdtempSync(join(tmpdir(), 'report-'));
    try {
      const { command, generatedAt, ...rest } = DATA;
      const path = writeReport(command, rest, { directory: dir, now: new Date(2026, 10, 22, 18, 8, 5) });
      expect(generatedAt).to.equal('now');
      expect(basename(path)).to.equal('check-cart_report_22-11-2026-18-08-05.html');
      expect(existsSync(path)).to.equal(true);
      expect(readFileSync(path, 'utf8')).to.include('Order');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
