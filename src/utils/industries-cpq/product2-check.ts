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
import { checkProductAttributeJson } from './product-attribute-json-check.js';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function checkProduct2Records(conn: Connection): Promise<Finding[]> {
  return [await checkDuplicateProductCodes(conn), ...(await checkProductAttributeJson(conn))];
}

async function checkDuplicateProductCodes(conn: Connection): Promise<Finding> {
  const counts = new Map<string, number>();
  try {
    await forEachQueryRecord<{ ProductCode?: string | null }>(
      conn,
      'SELECT ProductCode FROM Product2 WHERE ProductCode != NULL',
      (record) => {
        const productCode = record.ProductCode;
        if (!productCode) return;
        counts.set(productCode, (counts.get(productCode) ?? 0) + 1);
      }
    );
  } catch (error) {
    return {
      check: 'duplicate_product_code',
      status: 'fail',
      message: `Failed to check duplicate ProductCode values: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([productCode, duplicateCount]) => ({
      id: 'N/A',
      productCode,
      duplicateCount,
    }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'duplicate_product_code',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} ProductCode value(s) shared by more than one Product2`
      : 'ProductCode values are unique across Product2 records',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}
