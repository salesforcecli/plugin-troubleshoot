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
import { executeQuery, forEachQueryRecord } from '../salesforce-query.js';

type EntityFilterRow = {
  Id: string;
  Name?: string | null;
  vlocity_cmt__IsActive__c?: boolean | null;
  vlocity_cmt__AttributesMetadataFieldName__c?: string | null;
  vlocity_cmt__AttributeLookupFieldName__c?: string | null;
  vlocity_cmt__FilterOnObjectName__c?: string | null;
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

type ProcedureRow = {
  Id: string;
  Name?: string | null;
  vlocity_cmt__ProductId__c?: string | null;
  vlocity_cmt__ProductId__r?: { Name?: string | null } | null;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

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

function queryFailure(check: string, label: string, error: unknown): Finding {
  return {
    check,
    status: 'fail',
    message: `Failed to check ${label}: ${errorMessage(error)}`,
  };
}

export async function checkEntityFilterRecords(conn: Connection): Promise<Finding[]> {
  return [
    await checkFiltersWithoutConditions(conn),
    await checkFiltersMissingAttributeFields(conn),
    await checkConditionsMissingType(conn),
    await checkActiveFiltersMissingTargetObject(conn),
    await checkActiveProceduresWithoutFilter(conn),
  ];
}

async function checkFiltersWithoutConditions(conn: Connection): Promise<Finding> {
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
          issue: row.vlocity_cmt__IsActive__c === true ? 'Active' : 'Inactive',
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

async function checkFiltersMissingAttributeFields(conn: Connection): Promise<Finding> {
  const check = 'entity_filter_missing_attribute_fields';
  const soql =
    'SELECT Id, Name, vlocity_cmt__AttributesMetadataFieldName__c, vlocity_cmt__AttributeLookupFieldName__c FROM vlocity_cmt__EntityFilter__c WHERE vlocity_cmt__AttributesMetadataFieldName__c = NULL OR vlocity_cmt__AttributeLookupFieldName__c = NULL';
  let records: EntityFilterRow[];
  try {
    records = await executeQuery<EntityFilterRow>(conn, soql);
  } catch (error) {
    return queryFailure(check, 'entity filter attribute fields', error);
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.Name ?? undefined,
    issue: `AttributesMetadataFieldName__c=${
      record.vlocity_cmt__AttributesMetadataFieldName__c ?? 'NULL'
    }; AttributeLookupFieldName__c=${record.vlocity_cmt__AttributeLookupFieldName__c ?? 'NULL'}`,
  }));
  return findingFrom(
    check,
    affectedRecords,
    (count) => `Found ${count} entity filter(s) with no attribute metadata or attribute lookup field name`,
    'Entity filters have attribute metadata and attribute lookup field names'
  );
}

async function checkConditionsMissingType(conn: Connection): Promise<Finding> {
  const check = 'entity_filter_condition_missing_type';
  const soql =
    "SELECT Id, Name, vlocity_cmt__EntityFilterId__r.Name, vlocity_cmt__FieldName__c, vlocity_cmt__FieldType__c, vlocity_cmt__Type__c FROM vlocity_cmt__EntityFilterCondition__c WHERE vlocity_cmt__Type__c = 'Field' AND vlocity_cmt__FieldType__c = NULL";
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
    (count) => `Found ${count} field condition(s) with no field type`,
    'Field conditions have a field type'
  );
}

async function checkActiveFiltersMissingTargetObject(conn: Connection): Promise<Finding> {
  const check = 'entity_filter_missing_target_object';
  const soql =
    'SELECT Id, Name, vlocity_cmt__FilterOnObjectName__c, vlocity_cmt__IsActive__c FROM vlocity_cmt__EntityFilter__c WHERE vlocity_cmt__FilterOnObjectName__c = NULL AND vlocity_cmt__IsActive__c = true';
  let records: EntityFilterRow[];
  try {
    records = await executeQuery<EntityFilterRow>(conn, soql);
  } catch (error) {
    return queryFailure(check, 'active entity filters with no target object', error);
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.Name ?? undefined,
    issue: 'FilterOnObjectName__c=NULL',
  }));
  return findingFrom(
    check,
    affectedRecords,
    (count) => `Found ${count} active entity filter(s) with no target object`,
    'Active entity filters have a target object'
  );
}

async function checkActiveProceduresWithoutFilter(conn: Connection): Promise<Finding> {
  const check = 'product_configuration_procedure_missing_filter';
  const soql =
    'SELECT Id, Name, vlocity_cmt__ProductId__c, vlocity_cmt__ProductId__r.Name, vlocity_cmt__EntityFilterId__c FROM vlocity_cmt__ProductConfigurationProcedure__c WHERE vlocity_cmt__IsActive__c = true AND vlocity_cmt__EntityFilterId__c = NULL';
  let records: ProcedureRow[];
  try {
    records = await executeQuery<ProcedureRow>(conn, soql);
  } catch (error) {
    return queryFailure(check, 'product configuration procedures', error);
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.Name ?? undefined,
    productId: record.vlocity_cmt__ProductId__c ?? 'NULL',
    productName: record.vlocity_cmt__ProductId__r?.Name ?? undefined,
    issue: 'EntityFilterId__c=NULL',
  }));
  return findingFrom(
    check,
    affectedRecords,
    (count) => `Found ${count} active product configuration procedure(s) with no entity filter`,
    'Active product configuration procedures have an entity filter'
  );
}
