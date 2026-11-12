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
import { countAttributesInJson } from '../../../../src/utils/industries-cpq/check-cart/industries-line-item-diagnostics.js';

describe('line item attribute count', () => {
  it('counts AttributeMetadata categories and ignores picklist values', () => {
    const metadata = JSON.stringify({
      records: [
        {
          productAttributes: {
            records: [{ code: 'COLOR', values: [{ code: 'RED' }, { code: 'BLUE' }] }, { code: 'SIZE' }],
          },
        },
      ],
    });
    expect(countAttributesInJson(metadata)).to.equal(2);
  });

  it('counts JSONAttribute category maps', () => {
    const jsonAttribute = JSON.stringify({
      CAT1: { productAttributes: { records: [{ code: 'A' }] } },
      CAT2: { productAttributes: { records: [{ code: 'B' }] } },
    });
    expect(countAttributesInJson(jsonAttribute)).to.equal(2);
    expect(
      countAttributesInJson(
        '{"CAT":{"productAttributes":{"records":[{"Code__c":"B"},{"attributeuniquecode__c":"C"}]}}}'
      )
    ).to.equal(2);
  });

  it('counts a flat attribute list when there are no product attribute records', () => {
    expect(countAttributesInJson(JSON.stringify([{ Code: 'COLOR' }, { code: 'SIZE' }]))).to.equal(2);
    expect(countAttributesInJson(JSON.stringify({ COLOR: { code: 'COLOR' }, SIZE: { code: 'SIZE' } }))).to.equal(2);
  });

  it('counts each key in AttributeSelectedValues', () => {
    const selected = '{"VEPC_ATTR_MOBILE_ADULT_FILTER":"No","VEPC_ATTR_MOBILE_CALLER_ID":null,"Multi Color":[]}';
    expect(countAttributesInJson(selected)).to.equal(3);
    expect(countAttributesInJson('{}')).to.equal(0);
  });

  it('counts an empty category list as zero and rejects text that is not JSON', () => {
    expect(countAttributesInJson(JSON.stringify({ records: [{ productAttributes: { records: [] } }] }))).to.equal(0);
    expect(countAttributesInJson('not json')).to.equal(undefined);
  });
});
