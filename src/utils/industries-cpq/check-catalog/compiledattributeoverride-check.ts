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
import { AffectedRecord, Finding } from '../../../types/diagnostic-results.js';
import { executeQuery } from '../salesforce-query.js';

type CompiledAttributeOverrideRow = {
  Id: string;
  vlocity_cmt__ProductId__c?: string | null;
};

/**
 * Return the Error message, or the text of any other thrown value.
 *
 * @param error Thrown value whose message is returned, or whose string form is used when it is not an Error
 *
 */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Fail CompiledAttributeOverride records whose ProductId__c is blank.
 *
 * @param conn Org connection queried for CompiledAttributeOverride rows with a blank product id
 *
 */
export async function checkCompiledAttributeOverrideRecords(conn: OrgReader): Promise<Finding> {
  const soql =
    'SELECT Id, vlocity_cmt__ProductId__c FROM vlocity_cmt__CompiledAttributeOverride__c WHERE vlocity_cmt__ProductId__c = NULL';
  let records: CompiledAttributeOverrideRow[];
  try {
    records = await executeQuery<CompiledAttributeOverrideRow>(conn, soql);
  } catch (error) {
    return {
      check: 'compiled_attribute_override_missing_product',
      status: 'error',
      message: `Failed to check CompiledAttributeOverride records: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    productId: 'NULL',
  }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'compiled_attribute_override_missing_product',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} CompiledAttributeOverride record(s) with a blank ProductId__c`
      : 'CompiledAttributeOverride records have ProductId__c populated',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}
