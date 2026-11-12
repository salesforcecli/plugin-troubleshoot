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
import { escapeSoqlString, executeQuery, forEachQueryRecord } from '../salesforce-query.js';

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

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function parentProductFilter(productId: string | undefined): string {
  return productId ? ` AND vlocity_cmt__ParentProductId__c = '${escapeSoqlString(productId)}'` : '';
}

export async function checkProductChildItemRecords(
  productId: string | undefined,
  conn: Connection
): Promise<Finding[]> {
  const findings = [
    await checkChildItemsMissingChildProduct(productId, conn),
    await checkActiveBundlesWithInactiveChild(productId, conn),
    await checkServiceParentWithProductOrOfferChild(productId, conn),
    await checkNullProductIdInChildItems(productId, conn),
    await checkMissingRootPci(productId, conn),
  ];
  return findings;
}

async function queryChildItems(
  soql: string,
  check: string,
  conn: Connection
): Promise<ProductChildItemRow[] | Finding> {
  try {
    return await executeQuery<ProductChildItemRow>(conn, soql);
  } catch (error) {
    return {
      check,
      status: 'fail',
      message: `Failed to check product child item integrity: ${errorMessage(error)}`,
    };
  }
}

async function checkChildItemsMissingChildProduct(productId: string | undefined, conn: Connection): Promise<Finding> {
  const check = 'child_item_missing_child_product';
  const soql = `SELECT Id, Name, vlocity_cmt__ParentProductId__c, vlocity_cmt__ParentProductId__r.Name, vlocity_cmt__ChildProductId__c FROM vlocity_cmt__ProductChildItem__c WHERE vlocity_cmt__ChildProductId__c = NULL AND vlocity_cmt__IsRootProductChildItem__c = false${parentProductFilter(
    productId
  )}`;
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

async function checkActiveBundlesWithInactiveChild(productId: string | undefined, conn: Connection): Promise<Finding> {
  const check = 'active_bundle_inactive_child';
  const soql = `SELECT Id, vlocity_cmt__ParentProductId__c, vlocity_cmt__ParentProductId__r.Name, vlocity_cmt__ChildProductId__c, vlocity_cmt__ChildProductId__r.Name FROM vlocity_cmt__ProductChildItem__c WHERE vlocity_cmt__ParentProductId__r.IsActive = true AND vlocity_cmt__ChildProductId__r.IsActive = false AND vlocity_cmt__IsRootProductChildItem__c = false${parentProductFilter(
    productId
  )}`;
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

async function checkServiceParentWithProductOrOfferChild(
  productId: string | undefined,
  conn: Connection
): Promise<Finding> {
  const check = 'service_parent_product_or_offer_child';
  const soql = `SELECT Id, vlocity_cmt__ParentProductId__c, vlocity_cmt__ParentProductId__r.Name, vlocity_cmt__ChildProductId__c, vlocity_cmt__ChildProductId__r.Name, vlocity_cmt__ChildProductId__r.vlocity_cmt__SpecificationType__c FROM vlocity_cmt__ProductChildItem__c WHERE vlocity_cmt__ParentProductId__r.vlocity_cmt__SpecificationType__c = 'Service' AND vlocity_cmt__ChildProductId__r.vlocity_cmt__SpecificationType__c IN ('Product', 'Offer')${parentProductFilter(
    productId
  )}`;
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

async function checkNullProductIdInChildItems(productId: string | undefined, conn: Connection): Promise<Finding> {
  const productFilter = productId
    ? ` AND (vlocity_cmt__ParentProductId__c = '${escapeSoqlString(
        productId
      )}' OR vlocity_cmt__ChildProductId__c = '${escapeSoqlString(productId)}')`
    : '';
  const soql = `SELECT Id, vlocity_cmt__ParentProductId__c, vlocity_cmt__ChildProductId__c FROM vlocity_cmt__ProductChildItem__c WHERE (vlocity_cmt__ParentProductId__c = NULL OR vlocity_cmt__ChildProductId__c = NULL) AND (Name = NULL OR Name != 'Root PCI')${productFilter}`;
  let records: NullChildItem[];
  try {
    records = await executeQuery<NullChildItem>(conn, soql);
  } catch (error) {
    return {
      check: 'null_product_id_in_relationships',
      status: 'fail',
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

async function checkMissingRootPci(productId: string | undefined, conn: Connection): Promise<Finding> {
  const productFilter = productId ? ` WHERE Id = '${escapeSoqlString(productId)}'` : '';
  const parentFilter = parentProductFilter(productId);
  const parentsWithRootPci = new Set<string>();
  try {
    await forEachQueryRecord<{ vlocity_cmt__ParentProductId__c?: string | null }>(
      conn,
      `SELECT vlocity_cmt__ParentProductId__c FROM vlocity_cmt__ProductChildItem__c WHERE Name = 'Root PCI' AND vlocity_cmt__ChildProductId__c = NULL AND vlocity_cmt__ParentProductId__c != NULL${parentFilter}`,
      (record) => {
        const parentId = record.vlocity_cmt__ParentProductId__c;
        if (parentId) parentsWithRootPci.add(parentId.slice(0, 15));
      }
    );
  } catch (error) {
    return {
      check: 'missing_root_pci',
      status: 'fail',
      message: `Failed to check Root PCI records: ${errorMessage(error)}`,
    };
  }
  const affectedRecords: AffectedRecord[] = [];
  try {
    await forEachQueryRecord<{ Id: string; Name?: string | null }>(
      conn,
      `SELECT Id, Name FROM Product2${productFilter}`,
      (product) => {
        if (!parentsWithRootPci.has(product.Id.slice(0, 15))) {
          affectedRecords.push({ id: product.Id, name: product.Name ?? undefined });
        }
      }
    );
  } catch (error) {
    return {
      check: 'missing_root_pci',
      status: 'fail',
      message: `Failed to check products for a Root PCI: ${errorMessage(error)}`,
    };
  }
  const hasIssues = affectedRecords.length > 0;
  return {
    check: 'missing_root_pci',
    status: hasIssues ? 'fail' : 'pass',
    message: hasIssues ? `Found ${affectedRecords.length} product(s) with no Root PCI` : 'Every product has a Root PCI',
    affectedRecords: hasIssues ? affectedRecords : undefined,
  };
}
