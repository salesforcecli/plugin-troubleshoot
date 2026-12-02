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
import { escapeSoqlString, executeQuery } from '../salesforce-query.js';

const PICKLIST_VALUE_TYPES = ['Picklist', 'Multi Picklist', 'Multipicklist'] as const;

type RequiredFieldRow = {
  Id: string;
  vlocity_cmt__AttributeId__c?: string | null;
  vlocity_cmt__ObjectId__c?: string | null;
  vlocity_cmt__DisplaySequence__c?: string | number | null;
  vlocity_cmt__AttributeDisplaySequence__c?: string | number | null;
};

type PicklistAssignmentRow = {
  Id: string;
  vlocity_cmt__PicklistId__c?: string | null;
  vlocity_cmt__ValueDataType__c?: string | null;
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
 * True when the value is missing or whitespace. A number counts as present.
 *
 * @param value Sequence or text treated as present when it is a number, and blank when it is missing or whitespace
 *
 */
function isBlank(value: string | number | null | undefined): boolean {
  if (typeof value === 'number') return false;
  return !value?.trim();
}

/**
 * Return the value, or NULL when it is blank, for finding details.
 *
 * @param value Sequence or text copied into finding details, or NULL when it is missing or whitespace
 *
 */
function shown(value: string | number | null | undefined): string | number {
  return isBlank(value) ? 'NULL' : (value as string | number);
}

/**
 * True when the data type is Picklist, Multi Picklist, or Multipicklist.
 *
 * @param value Value data type compared, ignoring case and surrounding whitespace, with the picklist type names
 *
 */
function isPicklistValueType(value: string | null | undefined): boolean {
  const normalized = value?.trim().toLowerCase();
  return PICKLIST_VALUE_TYPES.some((type) => type.toLowerCase() === normalized);
}

/**
 * Check required assignment fields and that picklist ids agree with the value data type.
 *
 * @param conn Org connection used for the required-field and picklist value-type assignment checks
 *
 */
export async function checkAttributeAssignmentRecords(conn: OrgReader): Promise<Finding[]> {
  return [await checkRequiredAttributeAssignmentFields(conn), await checkPicklistValueType(conn)];
}

/**
 * Fail assignments with a blank attribute, object, display sequence, or attribute display sequence.
 *
 * @param conn Org connection queried for assignments missing an attribute, object, or display sequence
 *
 */
async function checkRequiredAttributeAssignmentFields(conn: OrgReader): Promise<Finding> {
  const soql = `SELECT Id, vlocity_cmt__AttributeId__c, vlocity_cmt__ObjectId__c, vlocity_cmt__DisplaySequence__c, vlocity_cmt__AttributeDisplaySequence__c FROM vlocity_cmt__AttributeAssignment__c WHERE vlocity_cmt__AttributeId__c = NULL OR vlocity_cmt__ObjectId__c = NULL OR vlocity_cmt__DisplaySequence__c = NULL OR vlocity_cmt__AttributeDisplaySequence__c = NULL`;
  let records: RequiredFieldRow[];
  try {
    records = await executeQuery<RequiredFieldRow>(conn, soql);
  } catch (error) {
    return {
      check: 'attribute_assignment_missing_fields',
      status: 'error',
      message: `Failed to check attribute assignments: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    attributeId: isBlank(record.vlocity_cmt__AttributeId__c) ? 'NULL' : record.vlocity_cmt__AttributeId__c ?? 'NULL',
    objectId: isBlank(record.vlocity_cmt__ObjectId__c) ? 'NULL' : record.vlocity_cmt__ObjectId__c ?? 'NULL',
    displaySequence: shown(record.vlocity_cmt__DisplaySequence__c),
    attributeDisplaySequence: shown(record.vlocity_cmt__AttributeDisplaySequence__c),
  }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'attribute_assignment_missing_fields',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} attribute assignment(s) with a blank AttributeId__c, ObjectId__c, DisplaySequence__c, or AttributeDisplaySequence__c`
      : 'Attribute assignments have AttributeId__c, ObjectId__c, DisplaySequence__c, and AttributeDisplaySequence__c populated',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

/**
 * Fail assignments that have a picklist id without a picklist data type, or the reverse.
 *
 * @param conn Org connection queried for assignments whose picklist id and value data type disagree
 *
 */
async function checkPicklistValueType(conn: OrgReader): Promise<Finding> {
  const picklistTypes = PICKLIST_VALUE_TYPES.map((type) => `'${escapeSoqlString(type)}'`).join(', ');
  const soql = `SELECT Id, vlocity_cmt__PicklistId__c, vlocity_cmt__ValueDataType__c FROM vlocity_cmt__AttributeAssignment__c WHERE (vlocity_cmt__PicklistId__c != NULL AND (vlocity_cmt__ValueDataType__c = NULL OR vlocity_cmt__ValueDataType__c NOT IN (${picklistTypes}))) OR (vlocity_cmt__ValueDataType__c IN (${picklistTypes}) AND vlocity_cmt__PicklistId__c = NULL)`;
  let records: PicklistAssignmentRow[];
  try {
    records = await executeQuery<PicklistAssignmentRow>(conn, soql);
  } catch (error) {
    return {
      check: 'attribute_assignment_picklist',
      status: 'error',
      message: `Failed to check picklist attribute assignments: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    issue: picklistIssue(record),
  }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'attribute_assignment_picklist',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} attribute assignment(s) whose PicklistId__c and ValueDataType__c do not agree`
      : 'PicklistId__c and ValueDataType__c agree on attribute assignments',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

/**
 * Return the text, or NULL when it is blank.
 *
 * @param value Picklist id or value data type copied into the issue text, or NULL when missing or whitespace
 *
 */
function shownText(value: string | null | undefined): string {
  return isBlank(value) ? 'NULL' : value ?? 'NULL';
}

/**
 * Describe whether the picklist id or the value data type is the side that is missing.
 *
 * @param record Assignment whose picklist id and value data type are described in the issue text
 *
 */
function picklistIssue(record: PicklistAssignmentRow): string {
  const dataType = shownText(record.vlocity_cmt__ValueDataType__c);
  const picklistId = shownText(record.vlocity_cmt__PicklistId__c);
  if (isPicklistValueType(record.vlocity_cmt__ValueDataType__c)) {
    return `ValueDataType__c is ${dataType} and PicklistId__c is null`;
  }
  return `PicklistId__c is ${picklistId} and ValueDataType__c is ${dataType}`;
}
