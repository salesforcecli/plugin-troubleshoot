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
import { checkAssetRecords } from '../../../utils/industries-cpq/check-cart/asset-record-check.js';
import { checkOpportunityRecords } from '../../../utils/industries-cpq/check-cart/opportunity-record-check.js';
import { checkOrderRecords } from '../../../utils/industries-cpq/check-cart/order-record-check.js';
import { checkQuoteRecords } from '../../../utils/industries-cpq/check-cart/quote-record-check.js';
import {
  fetchCartAccountId,
  resolveCartContext,
} from '../../../utils/industries-cpq/check-cart/industries-line-item-diagnostics.js';
import { resolveCartAssetBundle } from '../../../utils/industries-cpq/check-cart/asset-bundle.js';
import {
  displayRunSummary,
  RecordCheckGroup,
  resultFrom,
  withCheckLine,
} from '../../../utils/industries-cpq/display-diagnostic.js';
import { cartReportGroups, writeReport } from '../../../utils/industries-cpq/html-report.js';
import { setExitCode } from '../../../utils/industries-cpq/exit-code.js';
import {
  cpqNamespaceFlag,
  presentCpqNamespace,
  resolveCpqNamespace,
  withCpqNamespace,
} from '../../../utils/industries-cpq/cpq-namespace.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('@salesforce/plugin-troubleshoot', 'troubleshoot.industries-cpq.check-cart');
const sharedMessages = Messages.loadMessages('@salesforce/plugin-troubleshoot', 'shared');

/**
 * Name the object groups included in the summary, adding assets only when that table ran.
 *
 * @param hasAssets True when an Asset table was printed
 */
function checkScope(hasAssets: boolean): string {
  if (hasAssets) return messages.getMessage('scope.asset');
  return messages.getMessage('scope.base');
}

export default class IndustriesCpqCheckCart extends SfCommand<DiagnosticResult> {
  public static readonly state = 'beta';
  public static readonly summary = messages.getMessage('summary');
  public static readonly description = messages.getMessage('description');
  public static readonly examples = messages.getMessages('examples');

  public static readonly flags = {
    // Order (801), Quote (0Q0), and Opportunity (006) do not share one key prefix.
    // eslint-disable-next-line sf-plugin/id-flag-suggestions -- three cart prefixes
    'cart-id': Flags.salesforceId({
      // salesforceId defaults to -i; this plugin exposes full flag names only.
      char: undefined,
      summary: messages.getMessage('flags.cart-id.summary'),
      required: true,
      length: 'both',
    }),
    'target-org': Flags.requiredOrg(),
    'api-version': Flags.orgApiVersion(),
    namespace: cpqNamespaceFlag(sharedMessages.getMessage('flags.namespace.summary')),
  };

  /**
   * Resolve the cart from its id prefix, run the cart, line, and asset checks, and write the HTML report
   * into the current directory.
   */
  public async run(): Promise<DiagnosticResult> {
    const { flags } = await this.parse(IndustriesCpqCheckCart);
    const namespace = resolveCpqNamespace(flags.namespace);
    const conn = withCpqNamespace(flags['target-org'].getConnection(flags['api-version']), namespace);
    const cartId = flags['cart-id'];
    const cartContext = resolveCartContext(cartId);
    if (!cartContext) {
      throw messages.createError('error.UnknownCartPrefix', [cartId]);
    }

    const accountId = await fetchCartAccountId(cartId, cartContext.cartType, conn);

    const show = !this.jsonEnabled();
    if (show) this.styledHeader(messages.getMessage('results.header'));
    const cartChecks = await withCheckLine(
      this.spinner,
      show,
      messages.getMessage('check.cart.records', [cartContext.cartType, cartContext.lineItemObject]),
      () =>
        cartContext.cartType === 'Order'
          ? checkOrderRecords(cartId, conn)
          : cartContext.cartType === 'Quote'
          ? checkQuoteRecords(cartId, conn)
          : checkOpportunityRecords(cartId, conn)
    );
    const assetChecks = await withCheckLine(
      this.spinner,
      show,
      messages.getMessage('check.asset.records'),
      async () => {
        const bundle = await resolveCartAssetBundle(cartId, cartContext, conn);
        if (bundle.loadError) throw messages.createError('error.AssetBundleUnreadable', [bundle.loadError]);
        return bundle.rootRefs.length === 0 ? [] : checkAssetRecords(bundle, conn);
      }
    );
    const groups: RecordCheckGroup[] = [
      { label: cartContext.cartType, checks: cartChecks.cart },
      { label: cartContext.lineItemObject, checks: cartChecks.lineItems },
    ];
    if (assetChecks.length > 0) {
      groups.push({ label: 'Asset', checks: [...assetChecks, ...cartChecks.assets] });
    }

    const reportedGroups = presentCpqNamespace(groups, namespace);
    const findings = reportedGroups.flatMap((group) => group.checks.flatMap((check) => check.findings));
    const orderId = cartContext.cartType === 'Order' ? cartId : undefined;
    const result = resultFrom(findings, checkScope(assetChecks.length > 0), {
      accountId,
      orderId,
    });
    setExitCode(result.status);
    const reportFile = writeReport('check-cart', {
      title: messages.getMessage('report.title'),
      status: sharedMessages.getMessage(`results.${result.status}`),
      summary: result.summary,
      context: [
        { label: 'Cart', value: `${cartContext.cartType} ${cartId}` },
        ...(accountId ? [{ label: 'Account', value: accountId }] : []),
      ],
      groups: cartReportGroups(reportedGroups),
    });
    if (show) {
      displayRunSummary(
        { log: (message: string) => this.log(message), logSuccess: (message: string) => this.logSuccess(message) },
        result,
        reportFile
      );
    }
    return { ...result, reportFile };
  }
}
