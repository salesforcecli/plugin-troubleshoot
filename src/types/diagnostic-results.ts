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

/**
 * Status of a diagnostic check
 */
export type DiagnosticStatus = 'pass' | 'fail' | 'warning' | 'error';

/**
 * Generic diagnostic result structure
 */
export type DiagnosticResult = {
  // Context - what was analyzed
  orderId?: string;
  accountId?: string;

  // Path of the file listing every failed or warning record id. Unset when the run found none.
  failIdsFile?: string;

  // Overall status
  status: DiagnosticStatus;

  // Human-readable summary
  summary: string;

  // Detailed findings
  findings: Finding[];
};

/**
 * Individual diagnostic finding
 */
export type Finding = {
  // Check identifier
  check: string;

  // Check status
  status: DiagnosticStatus;

  // Human-readable message
  message: string;

  // Records affected by this finding
  affectedRecords?: AffectedRecord[];

  // Additional context
  details?: FindingDetails;
};

/**
 * Extra context returned with a finding. Fields are optional because each check sets only the ones it measures.
 */
export type FindingDetails = {
  value?: string | null;
  limitReached?: boolean;
  limit?: number;
  totalOrderItems?: number;
  unassetizedOrderItems?: number;
  totalChildItems?: number;
  totalLineItems?: number;
  totalAttributes?: number;
  /** Shown under a passing or warning result. Other checks leave this unset. */
  report?: string;
};

/**
 * Record affected by a diagnostic finding
 */
export type AffectedRecord = {
  id: string;
  name?: string;
  lineNumber?: string;
  assetCount?: number;
  orderItemId?: string;
  productName?: string;
  productId?: string | null;
  priceListName?: string;
  priceListId?: string;
  relatedProductId?: string;
  promotionId?: string;
  promotionItemId?: string;
  overriddenAttributeAssignmentId?: string;
  parentProductId?: string;
  childProductId?: string;
  responseCount?: number;
  overrideType?: string;
  overriddenProductChildItemId?: string;
  overridingProductChildItemId?: string;
  attributeId?: string;
  objectId?: string;
  displaySequence?: string | number;
  attributeDisplaySequence?: string | number;
  sellingEndDate?: string;
  productCode?: string;
  duplicateCount?: number;
  objectApiName?: string;
  objectClassName?: string;
  missingParentLineNumber?: string;
  issue?: string;
  activeEntryCount?: number;
  sourceFrlField?: string;
  attributeCount?: number;
  attributeSource?: string;
};
