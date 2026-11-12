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

import { Connection } from '@salesforce/core';
import { Finding } from '../../types/diagnostic-results.js';
import { CatalogCheck } from '../display-diagnostic.js';
import {
  checkDuplicateActivePricebookEntry,
  checkLineNumberIntegrity,
  checkMissingActivePricebookEntry,
  checkMissingPricingLogData,
  checkRootItemIntegrity,
  fetchLineItems,
  LineItemRecord,
  ParentContext,
} from '../industries-line-item-diagnostics.js';

const OPPORTUNITY_CONTEXT: ParentContext = {
  parentType: 'Opportunity',
  parentIdField: 'OpportunityId',
  lineItemObject: 'OpportunityLineItem',
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function checkOpportunityRecords(opportunityId: string, conn: Connection): Promise<CatalogCheck[]> {
  let items: LineItemRecord[] | undefined;
  let fetchFailure: Finding | undefined;
  try {
    items = await fetchLineItems(opportunityId, OPPORTUNITY_CONTEXT, conn);
  } catch (error) {
    fetchFailure = {
      check: 'fetch_opportunity_items',
      status: 'fail',
      message: `Failed to fetch opportunity line items: ${errorMessage(error)}`,
    };
  }
  const loaded = items ?? [];
  return [
    {
      label: 'Check OpportunityLineItem records for LineNumber__c',
      findings: [fetchFailure ?? checkLineNumberIntegrity(loaded)],
    },
    {
      label: 'Check OpportunityLineItem records for RootItemId__c',
      findings: [fetchFailure ?? checkRootItemIntegrity(loaded, 'Opportunity')],
    },
    {
      label: 'Check OpportunityLineItem records for PricingLogData__c and PricebookEntry',
      findings: fetchFailure
        ? [fetchFailure]
        : [
            checkMissingPricingLogData(loaded, true),
            await checkMissingActivePricebookEntry(opportunityId, 'Opportunity', loaded, conn),
            await checkDuplicateActivePricebookEntry(opportunityId, 'Opportunity', loaded, conn),
          ],
    },
  ];
}
