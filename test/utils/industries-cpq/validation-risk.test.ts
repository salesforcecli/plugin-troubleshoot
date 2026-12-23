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

import { readFileSync } from 'node:fs';
import { expect } from 'chai';
import {
  CART_VALIDATIONS,
  CATALOG_VALIDATIONS,
  cartValidation,
  catalogValidation,
  ValidationEntry,
} from '../../../src/utils/industries-cpq/validation-risk.js';

const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];

/** Every id that the given check files name through cartValidation. */
function cartIdsUsed(files: string[]): string[] {
  return files.flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(/cartValidation\('([^']+)'\)/g)].map((match) => match[1])
  );
}

function expectComplete(map: Record<string, ValidationEntry>): void {
  const labels = Object.values(map).map((entry) => entry.label);
  expect(new Set(labels).size, 'labels are unique').to.equal(labels.length);
  for (const [id, entry] of Object.entries(map)) {
    expect(id, id).to.match(/^[a-z0-9-]+\.[a-z0-9-]+$/);
    expect(entry.label, id).to.not.equal('');
    expect(SEVERITIES, id).to.include(entry.severity);
    expect(entry.impact, id).to.be.a('string');
    expect(entry.remediation, id).to.be.a('string');
  }
}

describe('validation registry', () => {
  it('gives every cart validation a label, severity, impact and remediation', () => {
    expectComplete(CART_VALIDATIONS);
  });

  it('gives every catalog validation a label, severity, impact and remediation', () => {
    expectComplete(CATALOG_VALIDATIONS);
  });

  it('returns the id and label of a validation, and rejects an unknown id', () => {
    expect(cartValidation('order.line-number')).to.deep.equal({
      id: 'order.line-number',
      label: CART_VALIDATIONS['order.line-number'].label,
    });
    expect(catalogValidation('product2.unique-code').id).to.equal('product2.unique-code');
    expect(() => cartValidation('nope')).to.throw('the validation id');
    expect(() => catalogValidation('order.line-number')).to.throw('the validation id');
  });

  it('is used by the cart checks for every cart validation', () => {
    const dir = 'src/utils/industries-cpq/check-cart';
    const files = ['order', 'quote', 'opportunity', 'asset'].map((name) => `${dir}/${name}-record-check.ts`);
    expect(cartIdsUsed(files).sort()).to.deep.equal(Object.keys(CART_VALIDATIONS).sort());
  });

  it('is used by check-catalog for every catalog validation', () => {
    const text = readFileSync('src/commands/troubleshoot/industries-cpq/check-catalog.ts', 'utf8');
    const used = [...text.matchAll(/'([a-z0-9-]+\.[a-z0-9-]+)'/g)].map((match) => match[1]);
    for (const id of Object.keys(CATALOG_VALIDATIONS)) expect(used, id).to.include(id);
  });
});
