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

type ObjectFieldAttributeRow = {
  Id: string;
  Name?: string | null;
  vlocity_cmt__ObjectClassId__c?: string | null;
  vlocity_cmt__ObjectClassId__r?: { Name?: string | null } | null;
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
 * Fail object field attributes that have neither FieldApiName__c nor AttributeId__c.
 *
 * @param conn Org connection queried for object field attributes with both the field and the attribute blank
 *
 */
export async function checkObjectFieldAttributeRecords(conn: OrgReader): Promise<Finding> {
  const soql = `SELECT Id, Name, vlocity_cmt__ObjectClassId__c, vlocity_cmt__ObjectClassId__r.Name, vlocity_cmt__FieldApiName__c, vlocity_cmt__AttributeId__c FROM vlocity_cmt__ObjectFieldAttribute__c WHERE vlocity_cmt__FieldApiName__c = NULL AND vlocity_cmt__AttributeId__c = NULL`;
  let records: ObjectFieldAttributeRow[];
  try {
    records = await executeQuery<ObjectFieldAttributeRow>(conn, soql);
  } catch (error) {
    return {
      check: 'object_field_attribute_missing_field_and_attribute',
      status: 'error',
      message: `Failed to check object field attributes: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.Name ?? undefined,
    objectId: record.vlocity_cmt__ObjectClassId__c ?? 'NULL',
    objectClassName: record.vlocity_cmt__ObjectClassId__r?.Name ?? 'Unknown',
  }));
  const hasIssues = affectedRecords.length > 0;
  const message = hasIssues
    ? `Found ${affectedRecords.length} object field attribute(s) with neither a field nor an attribute`
    : 'Object field attributes have a field or an attribute';
  return {
    check: 'object_field_attribute_missing_field_and_attribute',
    status: hasIssues ? 'fail' : 'pass',
    message,
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}
