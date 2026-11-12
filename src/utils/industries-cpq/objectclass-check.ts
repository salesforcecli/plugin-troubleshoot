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
import { forEachQueryRecord } from '../salesforce-query.js';

type ObjectClassRow = {
  Name?: string | null;
  vlocity_cmt__ObjectApiName__c?: string | null;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function checkObjectClassRecords(conn: Connection): Promise<Finding> {
  const counts = new Map<string, { name: string; objectApiName: string; count: number }>();
  try {
    await forEachQueryRecord<ObjectClassRow>(
      conn,
      'SELECT Name, vlocity_cmt__ObjectApiName__c FROM vlocity_cmt__ObjectClass__c WHERE vlocity_cmt__IsActive__c = true',
      (record) => {
        const name = record.Name ?? 'NULL';
        const objectApiName = record.vlocity_cmt__ObjectApiName__c ?? 'NULL';
        const key = `${name}\u0000${objectApiName}`;
        const current = counts.get(key);
        if (current) current.count += 1;
        else counts.set(key, { name, objectApiName, count: 1 });
      }
    );
  } catch (error) {
    return {
      check: 'duplicate_active_object_class',
      status: 'fail',
      message: `Failed to check duplicate object classes: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = [...counts.values()]
    .filter((row) => row.count > 1)
    .map((row) => ({
      id: 'N/A',
      name: row.name,
      objectApiName: row.objectApiName,
      duplicateCount: row.count,
    }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'duplicate_active_object_class',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} active object class name(s) used more than once for the same object`
      : 'Active object classes are unique for each name and object',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}
