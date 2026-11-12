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
import { executeQuery } from '../salesforce-query.js';

type AttributeAssignment = {
  Id: string;
  vlocity_cmt__AttributeId__c: string | null;
  vlocity_cmt__ObjectId__c: string | null;
  vlocity_cmt__DisplaySequence__c: number | null;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function checkAttributeAssignmentRecords(conn: Connection): Promise<Finding[]> {
  return [
    await checkMissingAttributeAssignmentFields(conn),
    await checkMissingDisplaySequence(conn),
    await checkPicklistWithoutLinkedPicklist(conn),
  ];
}

async function checkMissingAttributeAssignmentFields(conn: Connection): Promise<Finding> {
  const soql = `SELECT Id, vlocity_cmt__AttributeId__c, vlocity_cmt__ObjectId__c, vlocity_cmt__DisplaySequence__c FROM vlocity_cmt__AttributeAssignment__c WHERE vlocity_cmt__AttributeId__c = NULL OR vlocity_cmt__ObjectId__c = NULL OR vlocity_cmt__DisplaySequence__c = NULL`;
  let records: AttributeAssignment[];
  try {
    records = await executeQuery<AttributeAssignment>(conn, soql);
  } catch (error) {
    return {
      check: 'attribute_assignment_missing_fields',
      status: 'fail',
      message: `Failed to check attribute assignments: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    attributeId: record.vlocity_cmt__AttributeId__c ?? 'NULL',
    objectId: record.vlocity_cmt__ObjectId__c ?? 'NULL',
    displaySequence: record.vlocity_cmt__DisplaySequence__c ?? 'NULL',
  }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'attribute_assignment_missing_fields',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} attribute assignment(s) with missing required fields`
      : 'All attribute assignments have required fields populated',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

type DisplaySequenceRow = {
  Id: string;
  vlocity_cmt__ObjectId__c?: string | null;
  vlocity_cmt__AttributeId__r?: { Name?: string | null } | null;
};

type PicklistAssignmentRow = {
  Id: string;
  vlocity_cmt__ObjectId__c?: string | null;
  vlocity_cmt__ValueDataType__c?: string | null;
  vlocity_cmt__AttributeId__r?: { Name?: string | null } | null;
};

async function checkMissingDisplaySequence(conn: Connection): Promise<Finding> {
  const soql = `SELECT Id, vlocity_cmt__ObjectId__c, vlocity_cmt__AttributeId__r.Name, vlocity_cmt__AttributeDisplaySequence__c FROM vlocity_cmt__AttributeAssignment__c WHERE vlocity_cmt__AttributeDisplaySequence__c = NULL`;
  let records: DisplaySequenceRow[];
  try {
    records = await executeQuery<DisplaySequenceRow>(conn, soql);
  } catch (error) {
    return {
      check: 'attribute_assignment_display_sequence',
      status: 'fail',
      message: `Failed to check attribute display sequence: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.vlocity_cmt__AttributeId__r?.Name ?? undefined,
    objectId: record.vlocity_cmt__ObjectId__c ?? 'NULL',
    displaySequence: 'NULL',
  }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'attribute_assignment_display_sequence',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} attribute assignment(s) with no display sequence`
      : 'Attribute assignments have a display sequence',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

async function checkPicklistWithoutLinkedPicklist(conn: Connection): Promise<Finding> {
  const soql = `SELECT Id, vlocity_cmt__ObjectId__c, vlocity_cmt__AttributeId__r.Name, vlocity_cmt__ValueDataType__c, vlocity_cmt__PicklistId__c FROM vlocity_cmt__AttributeAssignment__c WHERE vlocity_cmt__ValueDataType__c IN ('Picklist', 'Multi Picklist') AND vlocity_cmt__PicklistId__c = NULL`;
  let records: PicklistAssignmentRow[];
  try {
    records = await executeQuery<PicklistAssignmentRow>(conn, soql);
  } catch (error) {
    return {
      check: 'attribute_assignment_picklist',
      status: 'fail',
      message: `Failed to check picklist attribute assignments: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.vlocity_cmt__AttributeId__r?.Name ?? undefined,
    objectId: record.vlocity_cmt__ObjectId__c ?? 'NULL',
    issue: record.vlocity_cmt__ValueDataType__c ?? 'Picklist',
  }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'attribute_assignment_picklist',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} picklist attribute assignment(s) with no picklist linked`
      : 'Picklist attribute assignments have a picklist linked',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}
