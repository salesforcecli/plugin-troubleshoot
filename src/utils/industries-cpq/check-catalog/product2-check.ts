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
import { forEachQueryRecord } from '../salesforce-query.js';
import { checkProductAttributeJson } from './product-attribute-json-check.js';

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
 * Check duplicate product codes and the product attribute JSON checks.
 *
 * @param conn Org connection used for the duplicate ProductCode check and the product attribute JSON checks
 *
 */
export async function checkProduct2Records(conn: OrgReader): Promise<Finding[]> {
  return [await checkDuplicateProductCodes(conn), ...(await checkProductAttributeJson(conn))];
}

/**
 * Fail when more than one Product2 shares the same ProductCode.
 *
 * @param conn Org connection scanned for Product2 rows whose ProductCode is shared by more than one product
 *
 */
async function checkDuplicateProductCodes(conn: OrgReader): Promise<Finding> {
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
      status: 'error',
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
