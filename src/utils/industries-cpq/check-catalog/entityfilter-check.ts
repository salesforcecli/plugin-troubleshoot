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
import { executeQuery, forEachQueryRecord, isTrue } from '../salesforce-query.js';

type EntityFilterRow = {
  Id: string;
  Name?: string | null;
  vlocity_cmt__IsActive__c?: boolean | string | null;
  vlocity_cmt__FilterOnObjectName__c?: string | null;
  vlocity_cmt__AttributesMetadataFieldName__c?: string | null;
  vlocity_cmt__AttributeLookupFieldName__c?: string | null;
};

type ConditionRow = {
  Id: string;
  Name?: string | null;
  vlocity_cmt__EntityFilterId__c?: string | null;
  vlocity_cmt__FieldName__c?: string | null;
  vlocity_cmt__FieldType__c?: string | null;
  vlocity_cmt__Type__c?: string | null;
  vlocity_cmt__EntityFilterId__r?: { Name?: string | null } | null;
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
 * Build a pass or fail finding from the affected records.
 *
 * @param check Finding id copied onto the pass or fail result
 * @param affectedRecords Records that make the finding fail when the list is not empty
 * @param failMessage Builds the fail message from the number of affected records
 * @param passMessage Message used when there are no affected records
 *
 */
function findingFrom(
  check: string,
  affectedRecords: AffectedRecord[],
  failMessage: (count: number) => string,
  passMessage: string
): Finding {
  const hasIssues = affectedRecords.length > 0;
  return {
    check,
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues ? failMessage(affectedRecords.length) : passMessage,
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

/**
 * Build a fail finding when a filter query throws.
 *
 * @param check Finding id copied onto the fail result
 * @param label Check subject inserted into the failure message
 * @param error Thrown value whose message is appended to the failure text
 *
 */
function queryFailure(check: string, label: string, error: unknown): Finding {
  return {
    check,
    status: 'error',
    message: `Failed to check ${label}: ${errorMessage(error)}`,
  };
}

/**
 * Check filters without conditions, conditions missing type metadata, and active filters with a blank
 * required field.
 *
 * @param conn Org connection used for the condition, type, and required-field filter checks
 *
 */
export async function checkEntityFilterRecords(conn: OrgReader): Promise<Finding[]> {
  return [
    await checkFiltersWithoutConditions(conn),
    await checkConditionsMissingType(conn),
    await checkActiveFiltersMissingRequiredFields(conn),
  ];
}

/**
 * Fail entity filters that have no EntityFilterCondition__c rows.
 *
 * @param conn Org connection scanned for entity filters and the conditions that should reference them
 *
 */
async function checkFiltersWithoutConditions(conn: OrgReader): Promise<Finding> {
  const check = 'entity_filter_without_conditions';
  try {
    const filtersWithConditions = new Set<string>();
    await forEachQueryRecord<ConditionRow>(
      conn,
      'SELECT vlocity_cmt__EntityFilterId__c FROM vlocity_cmt__EntityFilterCondition__c WHERE vlocity_cmt__EntityFilterId__c != NULL',
      (row) => {
        if (row.vlocity_cmt__EntityFilterId__c) filtersWithConditions.add(row.vlocity_cmt__EntityFilterId__c);
      }
    );
    const affectedRecords: AffectedRecord[] = [];
    await forEachQueryRecord<EntityFilterRow>(
      conn,
      'SELECT Id, Name, vlocity_cmt__IsActive__c FROM vlocity_cmt__EntityFilter__c',
      (row) => {
        if (filtersWithConditions.has(row.Id)) return;
        affectedRecords.push({
          id: row.Id,
          name: row.Name ?? undefined,
          issue: isTrue(row.vlocity_cmt__IsActive__c) ? 'Active' : 'Inactive',
        });
      }
    );
    return findingFrom(
      check,
      affectedRecords,
      (count) => `Found ${count} entity filter(s) with no conditions`,
      'Entity filters have at least one condition'
    );
  } catch (error) {
    return queryFailure(check, 'entity filters with no conditions', error);
  }
}

/**
 * Fail conditions with a blank FieldType__c or Type__c.
 *
 * @param conn Org connection queried for entity filter conditions missing field type or condition type
 *
 */
async function checkConditionsMissingType(conn: OrgReader): Promise<Finding> {
  const check = 'entity_filter_condition_missing_type';
  const soql =
    'SELECT Id, Name, vlocity_cmt__EntityFilterId__r.Name, vlocity_cmt__FieldName__c, vlocity_cmt__FieldType__c, vlocity_cmt__Type__c FROM vlocity_cmt__EntityFilterCondition__c WHERE vlocity_cmt__FieldType__c = NULL OR vlocity_cmt__Type__c = NULL';
  let records: ConditionRow[];
  try {
    records = await executeQuery<ConditionRow>(conn, soql);
  } catch (error) {
    return queryFailure(check, 'filter condition type metadata', error);
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.Name ?? record.vlocity_cmt__EntityFilterId__r?.Name ?? undefined,
    issue: `FieldName__c=${record.vlocity_cmt__FieldName__c ?? 'NULL'}; FieldType__c=${
      record.vlocity_cmt__FieldType__c ?? 'NULL'
    }; Type__c=${record.vlocity_cmt__Type__c ?? 'NULL'}`,
  }));
  return findingFrom(
    check,
    affectedRecords,
    (count) => `Found ${count} entity filter condition(s) with no FieldType__c or Type__c`,
    'Entity filter conditions have FieldType__c and Type__c'
  );
}

/** Fields that an active EntityFilter__c must populate, without the namespace prefix. */
const REQUIRED_FILTER_FIELDS = [
  'FilterOnObjectName__c',
  'AttributesMetadataFieldName__c',
  'AttributeLookupFieldName__c',
];

/**
 * Fail active filters whose FilterOnObjectName__c, AttributesMetadataFieldName__c, or AttributeLookupFieldName__c
 * is blank.
 *
 * @param conn Org connection queried for active entity filters with a blank required field
 *
 */
async function checkActiveFiltersMissingRequiredFields(conn: OrgReader): Promise<Finding> {
  const check = 'entity_filter_missing_required_fields';
  const fields = REQUIRED_FILTER_FIELDS.map((field) => `vlocity_cmt__${field}`);
  const soql = `SELECT Id, Name, ${fields.join(
    ', '
  )}, vlocity_cmt__IsActive__c FROM vlocity_cmt__EntityFilter__c WHERE vlocity_cmt__IsActive__c = true AND (${fields
    .map((field) => `${field} = NULL`)
    .join(' OR ')})`;
  let records: EntityFilterRow[];
  try {
    records = await executeQuery<EntityFilterRow>(conn, soql);
  } catch (error) {
    return queryFailure(check, 'active entity filters with missing required fields', error);
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.Name ?? undefined,
    issue: REQUIRED_FILTER_FIELDS.filter((field) => !record[`vlocity_cmt__${field}` as keyof EntityFilterRow])
      .map((field) => `${field}=NULL`)
      .join('; '),
  }));
  return findingFrom(
    check,
    affectedRecords,
    (count) => `Found ${count} active entity filter(s) with a blank required field`,
    'Active entity filters have FilterOnObjectName__c, AttributesMetadataFieldName__c, and AttributeLookupFieldName__c'
  );
}
