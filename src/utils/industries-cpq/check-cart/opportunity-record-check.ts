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

import type { OrgReader } from '../org-reader.js';
import { Finding } from '../../../types/diagnostic-results.js';
import { GroupedCartChecks } from '../display-diagnostic.js';
import {
  checkActivePricebookEntries,
  checkActivePriceList,
  checkChildParentItem,
  checkLineItemAttributeCounts,
  checkLineNumberIntegrity,
  checkMissingPricingLogData,
  checkRootItemIntegrity,
  fetchLineItems,
  LineItemRecord,
  CartContext,
} from './industries-line-item-diagnostics.js';

const OPPORTUNITY_CONTEXT: CartContext = {
  cartType: 'Opportunity',
  cartIdField: 'OpportunityId',
  lineItemObject: 'OpportunityLineItem',
};

const OPPORTUNITY_LINE_NUMBER =
  'Check that LineNumber__c is populated and unique on OpportunityLineItem records, and a child line number has a parent line number';
const OPPORTUNITY_ROOT =
  'Check that RootItemId__c is populated on OpportunityLineItem records with a child LineNumber__c';
const OPPORTUNITY_PARENT =
  'Check that ParentItemId__c is populated on OpportunityLineItem records with a child LineNumber__c';
const OPPORTUNITY_PRICING_LOG = 'Check that PricingLogData__c is skipped on OpportunityLineItem records';
const OPPORTUNITY_PRICE_LIST = 'Check that PriceListId__c on the Opportunity references an active PriceList__c';
const OPPORTUNITY_ATTRIBUTE_COUNT =
  'Count OpportunityLineItem records and the attributes on each record from AttributeSelectedValues__c, or from JSONAttribute__c when AttributeSelectedValues__c is blank';
const OPPORTUNITY_PRICEBOOK =
  'Check that exactly one active PricebookEntry exists for the OpportunityLineItem Product2Id, the Opportunity Pricebook2Id, and CurrencyIsoCode';

/** Return the Error message, or the text of any other thrown value. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Run the opportunity and opportunity line item checks for one opportunity. */
export async function checkOpportunityRecords(opportunityId: string, conn: OrgReader): Promise<GroupedCartChecks> {
  let items: LineItemRecord[] | undefined;
  let fetchFailure: Finding | undefined;
  try {
    items = await fetchLineItems(opportunityId, OPPORTUNITY_CONTEXT, conn);
  } catch (error) {
    fetchFailure = {
      check: 'fetch_opportunity_items',
      status: 'error',
      message: `Failed to fetch opportunity line items: ${errorMessage(error)}`,
    };
  }
  const loaded = items ?? [];
  return {
    cart: [
      {
        label: 'Opportunity',
        validations: [OPPORTUNITY_PRICE_LIST],
        findings: [await checkActivePriceList(opportunityId, 'Opportunity', conn)],
      },
      {
        label: 'Opportunity',
        validations: [OPPORTUNITY_ATTRIBUTE_COUNT],
        findings: [await checkLineItemAttributeCounts(opportunityId, OPPORTUNITY_CONTEXT, conn)],
      },
    ],
    lineItems: [
      {
        label: 'OpportunityLineItem',
        validations: [OPPORTUNITY_LINE_NUMBER],
        findings: [fetchFailure ?? checkLineNumberIntegrity(loaded)],
      },
      {
        label: 'OpportunityLineItem',
        validations: [OPPORTUNITY_ROOT],
        findings: [fetchFailure ?? checkRootItemIntegrity(loaded, 'Opportunity')],
      },
      {
        label: 'OpportunityLineItem',
        validations: [OPPORTUNITY_PARENT],
        findings: [await checkChildParentItem(opportunityId, OPPORTUNITY_CONTEXT, conn)],
      },
      {
        label: 'OpportunityLineItem',
        validations: [OPPORTUNITY_PRICING_LOG],
        findings: [fetchFailure ?? checkMissingPricingLogData(loaded, true)],
      },
      {
        label: 'OpportunityLineItem',
        validations: [OPPORTUNITY_PRICEBOOK],
        findings: fetchFailure
          ? [fetchFailure]
          : [await checkActivePricebookEntries(opportunityId, 'Opportunity', loaded, conn)],
      },
    ],
    assets: [],
  };
}
