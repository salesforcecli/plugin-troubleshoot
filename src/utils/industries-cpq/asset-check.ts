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
import { AffectedRecord, Finding } from '../../types/diagnostic-results.js';
import { escapeSoqlString, forEachQueryRecord } from '../salesforce-query.js';

type Asset = {
  Id: string;
  Name?: string | null;
  vlocity_cmt__AttributeSelectedValues__c?: string | null;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function checkAssetAttributeSelectedValues(accountId: string, conn: Connection): Promise<Finding> {
  const escapedAccountId = escapeSoqlString(accountId);
  // AttributeSelectedValues is a long text area and cannot be filtered in SOQL.
  const affectedRecords: AffectedRecord[] = [];
  try {
    await forEachQueryRecord<Asset>(
      conn,
      `SELECT Id, Name, vlocity_cmt__AttributeSelectedValues__c FROM Asset WHERE AccountId='${escapedAccountId}'`,
      (record) => {
        if (!record.vlocity_cmt__AttributeSelectedValues__c?.trim()) {
          affectedRecords.push({ id: record.Id, name: record.Name ?? undefined });
        }
      }
    );
  } catch (error) {
    return {
      check: 'blank_attribute_selected_values',
      status: 'fail',
      message: `Failed to check blank attribute selected values: ${errorMessage(error)}`,
    };
  }
  const hasIssues = affectedRecords.length > 0;
  const message = hasIssues
    ? `Found ${affectedRecords.length} asset(s) with blank AttributeSelectedValues__c (can cause null input to JSON parser during AssetToOrder)`
    : 'All assets have AttributeSelectedValues__c populated';
  return {
    check: 'blank_attribute_selected_values',
    status: hasIssues ? 'fail' : 'pass',
    message,
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}
