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

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { expect } from 'chai';

const { orgWriteIssues } = createRequire(import.meta.url)('../../scripts/check-org-writes.mjs') as {
  orgWriteIssues: (filePath: string, text: string) => string[];
};

const sample = `
const found = new Set<string>();
found.delete('a');
const metadata = 'json';
metadata.trim();
Object.create(null);
connection.bulk2.query('SELECT Id FROM Account');
connection.query('SELECT Id FROM Account');
connection.describe('Account');
connection.request({ method: 'POST' });
connection.sobject('Account').create({});
connection.bulk2.insert('Account');
connection['update']({});
connection.metadata.deploy(buf);
connection.apex.post('/upsert');
connection.tooling.executeAnonymous('insert a;');
getConnection().sobject('Account').update({});
client.requestPost('/x', {});
runner.requestDelete('/x');
`;

describe('org write scan', () => {
  it('flags org writes and ignores set delete, local metadata, and read calls', () => {
    const issues = orgWriteIssues('sample.ts', sample).map((issue) => issue.replace(/^sample\.ts:\d+: /, ''));
    expect(issues).to.deep.equal([
      'org write call (connection.request)',
      "org write call (connection.sobject('Account').create)",
      'org write call (connection.sobject)',
      'org write call (connection.bulk2.insert)',
      "org write call (connection['update'])",
      'org write call (connection.metadata.deploy)',
      'org write call (connection.apex.post)',
      'org write call (connection.tooling.executeAnonymous)',
      "org write call (getConnection().sobject('Account').update)",
      'org write call (getConnection().sobject)',
      'org write call (client.requestPost)',
      'org write call (runner.requestDelete)',
    ]);
  });

  it('flags a raw Connection outside the allowed files', () => {
    const text = 'const a = new Connection({});\nconst b = await Connection.create({});\n';
    expect(orgWriteIssues('other.ts', text)).to.have.length(2);
    expect(orgWriteIssues('cpq-namespace.ts', text)).to.deep.equal([]);
    expect(orgWriteIssues('org-reader.ts', text)).to.deep.equal([]);
  });

  it('finds no org writes under src', () => {
    const src = path.resolve('src');
    const files = walk(src);
    const issues = files.flatMap((file) => orgWriteIssues(file, fs.readFileSync(file, 'utf8')));
    expect(issues).to.deep.equal([]);
  });
});

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return entry.name.endsWith('.ts') ? [full] : [];
  });
}
