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

import { SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { Messages } from '@salesforce/core';
import { DiagnosticResult } from '../../../types/diagnostic-results.js';
import { checkAssetRecords } from '../../../utils/industries-cpq/asset-record-check.js';
import { checkOpportunityRecords } from '../../../utils/industries-cpq/opportunity-record-check.js';
import { checkOrderRecords } from '../../../utils/industries-cpq/order-record-check.js';
import { checkQuoteRecords } from '../../../utils/industries-cpq/quote-record-check.js';
import { ParentContext, resolveParentContext } from '../../../utils/industries-line-item-diagnostics.js';
import { displayRecordChecks, RecordCheckGroup, resultFrom } from '../../../utils/display-diagnostic.js';
import {
  cpqNamespaceFlag,
  normalizeNamespaceArgv,
  presentCpqNamespace,
  resolveCpqNamespace,
  withCpqNamespace,
} from '../../../utils/cpq-namespace.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages(
  '@salesforce/plugin-troubleshoot',
  'troubleshoot.industries-cpq.cart-config-checks'
);

export default class IndustriesCpqCartConfigChecks extends SfCommand<DiagnosticResult> {
  public static readonly summary = messages.getMessage('summary');
  public static readonly description = messages.getMessage('description');
  public static readonly examples = messages.getMessages('examples');

  public static readonly flags = {
    'account-id': Flags.salesforceId({
      char: 'a',
      summary: messages.getMessage('flags.account-id.summary'),
      required: false,
      startsWith: '001',
      length: 'both',
    }),
    'order-id': Flags.salesforceId({
      char: 'i',
      summary: messages.getMessage('flags.order-id.summary'),
      required: false,
      startsWith: '801',
      length: 'both',
    }),
    'quote-id': Flags.salesforceId({
      char: 'q',
      summary: messages.getMessage('flags.quote-id.summary'),
      required: false,
      startsWith: '0Q0',
      length: 'both',
    }),
    'cart-id': Flags.salesforceId({
      char: 'c',
      summary: messages.getMessage('flags.cart-id.summary'),
      required: false,
      startsWith: '0Q0',
      length: 'both',
    }),
    'record-id': Flags.salesforceId({
      char: 'r',
      summary: messages.getMessage('flags.record-id.summary'),
      required: false,
      length: 'both',
    }),
    'record-type': Flags.string({
      char: 't',
      summary: messages.getMessage('flags.record-type.summary'),
      options: ['order', 'quote', 'opportunity'],
      required: false,
    }),
    'target-org': Flags.requiredOrg(),
    namespace: cpqNamespaceFlag(messages.getMessage('flags.namespace.summary')),
  };

  public async run(): Promise<DiagnosticResult> {
    normalizeNamespaceArgv(this.argv);
    const { flags } = await this.parse(IndustriesCpqCartConfigChecks);
    const namespace = this.namespaceFrom(flags.namespace);
    const conn = withCpqNamespace(flags['target-org'].getConnection(), namespace);
    const accountId = flags['account-id'];
    const orderId = flags['order-id'];
    const quoteId = flags['quote-id'];
    const cartId = flags['cart-id'];
    const recordId = flags['record-id'];

    let parentContext: ParentContext | undefined;
    if (recordId) {
      parentContext = resolveParentContext(recordId, flags['record-type']);
      if (!parentContext) {
        this.error(
          'Unable to infer record type from ID prefix. Use --record-type with one of: order, quote, opportunity.',
          { exit: 2 }
        );
      }
    }

    const groups: RecordCheckGroup[] = [
      { label: 'Check Asset records', checks: await checkAssetRecords(accountId, conn) },
      {
        label: 'Check Order records',
        checks: await checkOrderRecords({ orderId, recordId, parentContext }, conn),
      },
      {
        label: 'Check Quote records',
        checks: await checkQuoteRecords({ quoteId, cartId, recordId, parentContext }, conn),
      },
    ];
    if (recordId && parentContext?.parentType === 'Opportunity') {
      groups.push({
        label: 'Check Opportunity records',
        checks: await checkOpportunityRecords(recordId, conn),
      });
    }

    const reportedGroups = presentCpqNamespace(groups, namespace);
    const findings = reportedGroups.flatMap((group) => group.checks.flatMap((check) => check.findings));
    const headerId = orderId ?? cartId ?? recordId ?? quoteId ?? accountId ?? 'Org';
    const result = resultFrom(findings, 'asset, order, and quote checks', { accountId, orderId });
    if (!this.jsonEnabled()) {
      displayRecordChecks(this.log.bind(this), messages, result, reportedGroups, headerId);
    }
    return result;
  }

  private namespaceFrom(namespace: string | undefined): string {
    try {
      return resolveCpqNamespace(namespace);
    } catch (error) {
      this.error(error instanceof Error ? error.message : 'Invalid namespace', { exit: 2 });
    }
  }
}
