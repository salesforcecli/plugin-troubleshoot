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
import { executeQuery, forEachQueryRecord } from '../salesforce-query.js';

type ProductChildItemRow = {
  Id: string;
  Name?: string | null;
  vlocity_cmt__ParentProductId__c?: string | null;
  vlocity_cmt__ChildProductId__c?: string | null;
  vlocity_cmt__ParentProductId__r?: { Name?: string | null } | null;
  vlocity_cmt__ChildProductId__r?: {
    Name?: string | null;
    vlocity_cmt__SpecificationType__c?: string | null;
  } | null;
};

type NullChildItem = {
  Id: string;
  vlocity_cmt__ParentProductId__c: string | null;
  vlocity_cmt__ChildProductId__c: string | null;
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
 * Run the child-product, bundle, specification, null-id, and Root PCI checks.
 *
 * @param conn Org connection used to query ProductChildItem and Product2 records for every child-item check
 *
 */
export async function checkProductChildItemRecords(conn: OrgReader): Promise<Finding[]> {
  const findings = [
    await checkChildItemsMissingChildProduct(conn),
    await checkActiveBundlesWithInactiveChild(conn),
    await checkServiceParentWithProductOrOfferChild(conn),
    await checkNullProductIdInChildItems(conn),
    await checkMissingRootPci(conn),
  ];
  return findings;
}

/**
 * Run a child-item query, or return a fail finding when the query throws.
 *
 * @param soql ProductChildItem SOQL executed against the org
 * @param check Finding id written on the fail result when the query throws
 * @param conn Org connection that runs the child-item query
 *
 */
async function queryChildItems(soql: string, check: string, conn: OrgReader): Promise<ProductChildItemRow[] | Finding> {
  try {
    return await executeQuery<ProductChildItemRow>(conn, soql);
  } catch (error) {
    return {
      check,
      status: 'error',
      message: `Failed to check product child item integrity: ${errorMessage(error)}`,
    };
  }
}

/**
 * Fail non-root child items whose ChildProductId__c is blank.
 *
 * @param conn Org connection queried for non-root child items with a blank child product
 *
 */
async function checkChildItemsMissingChildProduct(conn: OrgReader): Promise<Finding> {
  const check = 'child_item_missing_child_product';
  const soql = `SELECT Id, Name, vlocity_cmt__ParentProductId__c, vlocity_cmt__ParentProductId__r.Name, vlocity_cmt__ChildProductId__c FROM vlocity_cmt__ProductChildItem__c WHERE vlocity_cmt__ChildProductId__c = NULL AND vlocity_cmt__IsRootProductChildItem__c = false`;
  const records = await queryChildItems(soql, check, conn);
  if (!Array.isArray(records)) return records;
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.Name ?? record.vlocity_cmt__ParentProductId__r?.Name ?? undefined,
    parentProductId: record.vlocity_cmt__ParentProductId__c ?? 'NULL',
    childProductId: 'NULL',
  }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check,
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} bundle child item(s) with no child product`
      : 'Bundle child items have a child product',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

/**
 * Fail child items that put an inactive product under an active parent.
 *
 * @param conn Org connection queried for active parents that still reference an inactive child product
 *
 */
async function checkActiveBundlesWithInactiveChild(conn: OrgReader): Promise<Finding> {
  const check = 'active_bundle_inactive_child';
  const soql = `SELECT Id, vlocity_cmt__ParentProductId__c, vlocity_cmt__ParentProductId__r.Name, vlocity_cmt__ChildProductId__c, vlocity_cmt__ChildProductId__r.Name FROM vlocity_cmt__ProductChildItem__c WHERE vlocity_cmt__ParentProductId__r.IsActive = true AND vlocity_cmt__ChildProductId__r.IsActive = false AND vlocity_cmt__IsRootProductChildItem__c = false`;
  const records = await queryChildItems(soql, check, conn);
  if (!Array.isArray(records)) return records;
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.vlocity_cmt__ParentProductId__r?.Name ?? undefined,
    parentProductId: record.vlocity_cmt__ParentProductId__c ?? 'NULL',
    childProductId: record.vlocity_cmt__ChildProductId__c ?? 'NULL',
    productName: record.vlocity_cmt__ChildProductId__r?.Name ?? 'Unknown',
    issue: 'Inactive child product in an active bundle',
  }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check,
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} active bundle(s) that contain an inactive child product`
      : 'Active bundles do not contain an inactive child product',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

/**
 * Fail a Service parent that lists a Product or Offer as a child.
 *
 * @param conn Org connection queried for Service parents whose child specification type is Product or Offer
 *
 */
async function checkServiceParentWithProductOrOfferChild(conn: OrgReader): Promise<Finding> {
  const check = 'service_parent_product_or_offer_child';
  const soql = `SELECT Id, vlocity_cmt__ParentProductId__c, vlocity_cmt__ParentProductId__r.Name, vlocity_cmt__ChildProductId__c, vlocity_cmt__ChildProductId__r.Name, vlocity_cmt__ChildProductId__r.vlocity_cmt__SpecificationType__c FROM vlocity_cmt__ProductChildItem__c WHERE vlocity_cmt__ParentProductId__r.vlocity_cmt__SpecificationType__c = 'Service' AND vlocity_cmt__ChildProductId__r.vlocity_cmt__SpecificationType__c IN ('Product', 'Offer')`;
  const records = await queryChildItems(soql, check, conn);
  if (!Array.isArray(records)) return records;
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    name: record.vlocity_cmt__ParentProductId__r?.Name ?? undefined,
    parentProductId: record.vlocity_cmt__ParentProductId__c ?? 'NULL',
    childProductId: record.vlocity_cmt__ChildProductId__c ?? 'NULL',
    productName: record.vlocity_cmt__ChildProductId__r?.Name ?? 'Unknown',
    issue: `Service parent with ${
      record.vlocity_cmt__ChildProductId__r?.vlocity_cmt__SpecificationType__c ?? 'unknown'
    } child`,
  }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check,
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} Service product(s) that list a Product or Offer as a child`
      : 'Service products do not list a Product or Offer as a child',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

/**
 * Fail non-root child items with a blank parent or child product id.
 *
 * @param conn Org connection queried for child items whose parent or child product id is blank
 *
 */
async function checkNullProductIdInChildItems(conn: OrgReader): Promise<Finding> {
  const soql = `SELECT Id, vlocity_cmt__ParentProductId__c, vlocity_cmt__ChildProductId__c FROM vlocity_cmt__ProductChildItem__c WHERE (vlocity_cmt__ParentProductId__c = NULL OR vlocity_cmt__ChildProductId__c = NULL) AND (Name = NULL OR Name != 'Root PCI')`;
  let records: NullChildItem[];
  try {
    records = await executeQuery<NullChildItem>(conn, soql);
  } catch (error) {
    return {
      check: 'null_product_id_in_relationships',
      status: 'error',
      message: `Failed to check product child item integrity: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = records.map((record) => ({
    id: record.Id,
    parentProductId: record.vlocity_cmt__ParentProductId__c ?? 'NULL',
    childProductId: record.vlocity_cmt__ChildProductId__c ?? 'NULL',
  }));
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'null_product_id_in_relationships',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} product child item(s) with null parent/child product ID (can cause EPC compile job to fail at step 5 with status 400)`
      : 'All product child items have valid parent/child product ID references',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}

type RootPciRow = {
  Id: string;
  Name?: string | null;
  vlocity_cmt__ParentProductId__c?: string | null;
  vlocity_cmt__ChildProductId__c?: string | null;
};

/**
 * True when a Root PCI names a parent product and has no child product.
 *
 * @param record Root PCI row whose parent product id must be set and whose child product id must be empty
 *
 */
function isValidRootPci(record: RootPciRow): boolean {
  return !record.vlocity_cmt__ChildProductId__c && !!record.vlocity_cmt__ParentProductId__c;
}

/**
 * Fail products that have no Root PCI, and Root PCI rows that are missing a parent or still have a
 * child.
 *
 * @param conn Org connection scanned for Root PCI rows and every Product2 that should own one
 *
 */
async function checkMissingRootPci(conn: OrgReader): Promise<Finding> {
  const parentsWithRootPci = new Set<string>();
  const invalidRootPcisByParent = new Map<string, RootPciRow[]>();
  const orphanRootPcis: RootPciRow[] = [];
  try {
    await forEachQueryRecord<RootPciRow>(
      conn,
      `SELECT Id, Name, vlocity_cmt__ParentProductId__c, vlocity_cmt__ChildProductId__c FROM vlocity_cmt__ProductChildItem__c WHERE Name = 'Root PCI'`,
      (record) => {
        const parentId = record.vlocity_cmt__ParentProductId__c;
        if (isValidRootPci(record) && parentId) {
          parentsWithRootPci.add(parentId.slice(0, 15));
          return;
        }
        if (!parentId) {
          orphanRootPcis.push(record);
          return;
        }
        const key = parentId.slice(0, 15);
        const rows = invalidRootPcisByParent.get(key) ?? [];
        rows.push(record);
        invalidRootPcisByParent.set(key, rows);
      }
    );
  } catch (error) {
    return {
      check: 'missing_root_pci',
      status: 'error',
      message: `Failed to check Root PCI records: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = [];
  try {
    await forEachQueryRecord<{ Id: string; Name?: string | null }>(conn, `SELECT Id, Name FROM Product2`, (product) => {
      const key = product.Id.slice(0, 15);
      if (parentsWithRootPci.has(key)) return;
      const invalidRootPcis = invalidRootPcisByParent.get(key) ?? [];
      if (invalidRootPcis.length === 0) {
        affectedRecords.push({ id: 'N/A', name: product.Name ?? undefined, issue: 'No Root PCI' });
        return;
      }
      for (const pci of invalidRootPcis) {
        affectedRecords.push({ id: pci.Id, name: product.Name ?? undefined });
      }
    });
  } catch (error) {
    return {
      check: 'missing_root_pci',
      status: 'error',
      message: `Failed to check products for a Root PCI: ${errorMessage(error)}`,
    };
  }
  for (const pci of orphanRootPcis) {
    affectedRecords.push({ id: pci.Id, name: pci.Name ?? undefined, issue: 'Root PCI has no ParentProductId__c' });
  }
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'missing_root_pci',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues
      ? `Found ${affectedRecords.length} record(s) with no valid Root PCI`
      : 'Every product has a Root PCI',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}
