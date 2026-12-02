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
import { BundleMember, bundleAttributeReport } from '../../../../src/utils/industries-cpq/check-cart/bundle-count.js';

describe('bundle attribute report', () => {
  const members: BundleMember[] = [
    {
      id: '02i000000000001',
      bundleKey: 'root-1',
      name: 'Internet',
      lineNumber: '0001',
      attributeCount: 2,
      attributeSource: 'vlocity_cmt__AttributeSelectedValues__c',
    },
    {
      id: '02i000000000004',
      bundleKey: 'root-1',
      name: 'Port',
      lineNumber: '0001.0001.0001',
      attributeCount: 0,
    },
    {
      id: '02i000000000002',
      bundleKey: 'root-1',
      name: 'Modem',
      lineNumber: '0001.0001',
      attributeCount: 1,
      attributeSource: 'vlocity_cmt__AttributeSelectedValues__c',
    },
    {
      id: '02i000000000003',
      bundleKey: 'root-2',
      name: 'Voice',
      lineNumber: '0002',
      attributeCount: 0,
    },
  ];

  it('groups line numbers and attribute counts by bundle', () => {
    expect(bundleAttributeReport(members)).to.equal(
      [
        '2 bundle(s), 4 line number(s), 3 attribute(s)',
        '  bundle root-1: 3 line number(s), 3 attribute(s)',
        '    id=02i000000000001 (2 attributes, vlocity_cmt__AttributeSelectedValues__c, Internet, line 0001)',
        '      id=02i000000000002 (1 attributes, vlocity_cmt__AttributeSelectedValues__c, Modem, line 0001.0001)',
        '        id=02i000000000004 (0 attributes, Port, line 0001.0001.0001)',
        '  bundle root-2: 1 line number(s), 0 attribute(s)',
        '    id=02i000000000003 (0 attributes, Voice, line 0002)',
      ].join('\n')
    );
  });
});
