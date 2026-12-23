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
 * Static label, severity, possible impact, and remediation for every validation in check-cart and check-catalog,
 * one map per command and one line per validation.
 *
 * Severity comes from the Severity_Level__c of the support cases in the CPQ prevention summary report that
 * describe the same failure. Level 0 and 1 are CRITICAL, 2 is HIGH, 3 is MEDIUM, and 4 is LOW. A validation
 * takes the most severe of its matching cases. A validation that no case describes is MEDIUM until it is assessed.
 *
 * Ids are `<object>.<check-slug>`. To add a validation, add one line to the map of its command, then name the id in
 * the check, with {@link cartValidation} or {@link catalogValidation}. A test fails when a check names an id that is
 * not in its map. Remediation is written by the team and is blank until then.
 */

import { Messages } from '@salesforce/core';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const sharedMessages = Messages.loadMessages('@salesforce/plugin-troubleshoot', 'shared');

export type Severity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export type ValidationEntry = {
  /** Text shown in the Validation column. */
  label: string;
  severity: Severity;
  /** What breaks in CPQ when this validation fails. */
  impact: string;
  /** How to fix the failure. */
  remediation: string;
};

/** A validation as a check names it: its id and the label shown for it. */
export type ValidationRef = { id: string; label: string };

export const CART_VALIDATIONS: Record<string, ValidationEntry> = {
  'order.line-number': {
    label:
      'Check that LineNumber__c is populated and unique on line item records, and a child line number has a parent line number',
    severity: 'CRITICAL',
    impact:
      'May encounter "Attempt to de-reference a null" exception or HTTP 500 error in Add/Get/Delete/Assetize APIs',
    remediation: 'Assign LineNumber__c to every line item, and ensure hierarchy is not broken',
  },
  'order.root-item': {
    label: 'Check that RootItemId__c is populated on line item records',
    severity: 'CRITICAL',
    impact:
      'May encounter "Attempt to de-reference a null" exception or INVOKE-500 error in Add/Get/Delete/Assetize APIs',
    remediation: 'Assign correct RootItemId__c value',
  },
  'order.parent-item': {
    label: 'Check that ParentItemId__c is populated on line item records with a child LineNumber__c',
    severity: 'HIGH',
    impact:
      'May encounter "Attempt to de-reference a null" exception or INVOKE-500 error in Add/Get/Delete/Assetize APIs',
    remediation: 'Assign correct ParentItemId__c value',
  },
  'order.pricing-log': {
    label: 'Check that PricingLogData__c is populated on line item records',
    severity: 'MEDIUM',
    impact: '',
    remediation: '',
  },
  'order.price-list': {
    label: 'Check that PriceListId__c on the Order references an active PriceList__c',
    severity: 'HIGH',
    impact: 'postCartsItems may fail with INVOKE-500 when a product is added to a cart with no valid price list.',
    remediation: 'Set the IsActive__c to true on PriceList__c, or assign an Active PriceList__c',
  },
  'order.attribute-count': {
    label:
      'Count line item records and the attributes on each record from AttributeSelectedValues__c, or from JSONAttribute__c when AttributeSelectedValues__c is blank',
    severity: 'LOW',
    impact: '',
    remediation: '',
  },
  'order.pricebook': {
    label: 'Check that exactly one active PricebookEntry exists for the line item Product2Id, the Order Pricebook2Id',
    severity: 'HIGH',
    impact: 'postCartsPromoItems may fail with "Attempt to de-reference a null" exception',
    remediation: 'Deactivate incorrect PriceBookEntry for the PriceBook',
  },
  'order.adjustment': {
    label: 'Check that PricingVariableId__c is populated on OrderPriceAdjustment__c records',
    severity: 'CRITICAL',
    impact: 'PriceCart API throws a NullPointerException',
    remediation: 'Assign the right PricingVariableId__c value',
  },
  'quote.line-number': {
    label:
      'Check that LineNumber__c is populated and unique on QuoteLineItem records, and a child line number has a parent line number',
    severity: 'CRITICAL',
    impact:
      'May encounter "Attempt to de-reference a null" exception or HTTP 500 error in Add/Get/Delete/Assetize APIs',
    remediation: 'Assign LineNumber__c to every line item, and ensure hierarchy is not broken',
  },
  'quote.root-item': {
    label: 'Check that RootItemId__c is populated on QuoteLineItem records with a child LineNumber__c',
    severity: 'CRITICAL',
    impact:
      'May encounter "Attempt to de-reference a null" exception or INVOKE-500 error in Add/Get/Delete/Assetize APIs',
    remediation: 'Assign correct RootItemId__c value',
  },
  'quote.parent-item': {
    label: 'Check that ParentItemId__c is populated on QuoteLineItem records with a child LineNumber__c',
    severity: 'HIGH',
    impact:
      'May encounter "Attempt to de-reference a null" exception or INVOKE-500 error in Add/Get/Delete/Assetize APIs',
    remediation: 'Assign correct ParentItemId__c value',
  },
  'quote.pricing-log': {
    label: 'Check that PricingLogData__c is populated on QuoteLineItem records',
    severity: 'MEDIUM',
    impact: '',
    remediation: '',
  },
  'quote.price-list': {
    label: 'Check that PriceListId__c on the Quote references an active PriceList__c',
    severity: 'HIGH',
    impact: 'postCartsItems may fail with INVOKE-500 when a product is added to a cart with no valid price list.',
    remediation: 'Set the IsActive__c to true on PriceList__c, or assign an Active PriceList__c',
  },
  'quote.attribute-count': {
    label:
      'Count QuoteLineItem records and the attributes on each record from AttributeSelectedValues__c, or from JSONAttribute__c when AttributeSelectedValues__c is blank',
    severity: 'LOW',
    impact: '',
    remediation: '',
  },
  'quote.pricebook': {
    label:
      'Check that exactly one active PricebookEntry exists for the QuoteLineItem Product2Id, the Quote Pricebook2Id',
    severity: 'HIGH',
    impact: 'postCartsPromoItems may fail with "Attempt to de-reference a null" exception',
    remediation: 'Deactivate incorrect PriceBookEntry for the PriceBook',
  },
  'quote.asset-reference': {
    label: 'Check that AssetReferenceId__c is populated on QuoteLineItem records',
    severity: 'HIGH',
    impact: 'getRootCartItems fails with "Unable to serialize a map with a null key", which breaks the ESM summary.',
    remediation: '',
  },
  'opportunity.line-number': {
    label:
      'Check that LineNumber__c is populated and unique on OpportunityLineItem records, and a child line number has a parent line number',
    severity: 'CRITICAL',
    impact:
      'May encounter "Attempt to de-reference a null" exception or HTTP 500 error in Add/Get/Delete/Assetize APIs',
    remediation: 'Assign LineNumber__c to every line item, and ensure hierarchy is not broken',
  },
  'opportunity.root-item': {
    label: 'Check that RootItemId__c is populated on OpportunityLineItem records with a child LineNumber__c',
    severity: 'CRITICAL',
    impact:
      'May encounter "Attempt to de-reference a null" exception or INVOKE-500 error in Add/Get/Delete/Assetize APIs',
    remediation: 'Assign correct RootItemId__c value',
  },
  'opportunity.parent-item': {
    label: 'Check that ParentItemId__c is populated on OpportunityLineItem records with a child LineNumber__c',
    severity: 'HIGH',
    impact:
      'May encounter "Attempt to de-reference a null" exception or INVOKE-500 error in Add/Get/Delete/Assetize APIs',
    remediation: 'Assign correct ParentItemId__c value',
  },
  'opportunity.pricing-log': {
    label: 'Check that PricingLogData__c is populated on OpportunityLineItem records',
    severity: 'MEDIUM',
    impact: '',
    remediation: '',
  },
  'opportunity.price-list': {
    label: 'Check that PriceListId__c on the Opportunity references an active PriceList__c',
    severity: 'HIGH',
    impact: 'postCartsItems may fail with INVOKE-500 when a product is added to a cart with no valid price list.',
    remediation: 'Set the IsActive__c to true on PriceList__c, or assign an Active PriceList__c',
  },
  'opportunity.attribute-count': {
    label:
      'Count OpportunityLineItem records and the attributes on each record from AttributeSelectedValues__c, or from JSONAttribute__c when AttributeSelectedValues__c is blank',
    severity: 'LOW',
    impact: '',
    remediation: '',
  },
  'opportunity.pricebook': {
    label:
      'Check that exactly one active PricebookEntry exists for the OpportunityLineItem Product2Id, the Opportunity Pricebook2Id',
    severity: 'HIGH',
    impact: 'postCartsPromoItems may fail with "Attempt to de-reference a null" exception',
    remediation: 'Deactivate incorrect PriceBookEntry for the PriceBook',
  },
  'asset.bundle-count': {
    label:
      'Count line numbers and attributes in each Asset bundle from AttributeSelectedValues__c, or from JSONAttribute__c when AttributeSelectedValues__c is blank',
    severity: 'LOW',
    impact: '',
    remediation: '',
  },
  'asset.line-number': {
    label:
      'Check that LineNumber__c is populated and unique on Asset records, and records created by Migration User use the 0001.0001 format',
    severity: 'HIGH',
    impact: 'May encounter "Attempt to de-reference a null" exception during Assetization',
    remediation: 'Assign LineNumber__c to every Asset in the hierarchy',
  },
  'asset.parent-item': {
    label: 'Check that ParentItemId__c is populated on Asset records with a child LineNumber__c',
    severity: 'HIGH',
    impact: 'May encounter "Attempt to de-reference a null" exception during AssetToOrder',
    remediation: 'Assign correct ParentItemId__c value',
  },
  'asset.reference-fields': {
    label:
      'Check that Product2Id, RootItemId__c, AssetReferenceId__c, and PriceListId__c are populated on Asset records',
    severity: 'HIGH',
    impact: 'May encounter "Attempt to de-reference a null" exception during Assetization or AssetToOrder',
    remediation: 'Assign appropriate values in place of nulls',
  },
  'asset.commercial-fields': {
    label:
      'Check that OrderProductId__c is populated on Asset records when Status is not Inactive, and Price and Quantity are populated when ProvisioningStatus__c is Active',
    severity: 'HIGH',
    impact: 'May encounter "Attempt to de-reference a null" exception during Assetization or AssetToOrder',
    remediation: 'Ensure Price and Quantity are populated on the Asset records',
  },
};

export const CATALOG_VALIDATIONS: Record<string, ValidationEntry> = {
  'product2.unique-code': {
    label: 'Check that ProductCode is unique on Product2 records',
    severity: 'HIGH',
    impact: '"Cache Catalog Product Definition job" may fail with error “Compiled offer hierarchy is not found"',
    remediation: 'Ensure ProductCode is unique on Product2 records',
  },
  'product2.attribute-codes': {
    label: 'Check that each assigned attribute code is present in JSONAttribute__c or AttributeMetadata__c',
    severity: 'HIGH',
    impact: 'May encounter "Attempt to de-reference a null" exception during replaceOffers or Order Decomposition',
    remediation: 'Cleanup the attribute codes by updating it from Product Console or Designer, and run the EPC Jobs',
  },
  'product2.attribute-metadata-json': {
    label: 'Check that AttributeMetadata__c on Product2 records is valid JSON',
    severity: 'HIGH',
    impact: 'Entity Filters that read attributes may silently fail',
    remediation: 'Cleanup the attribute metadata by updating it from Product Console or Designer, and run the EPC Jobs',
  },
  'product-child-item.missing-child': {
    label: 'Check that ProductChildItem__c records that are not root items have ChildProductId__c populated',
    severity: 'HIGH',
    impact: 'Generate Compiled Data Job may fail with HTTP 400 error',
    remediation: 'Populate the correct ChildProductId__c value',
  },
  'product-child-item.inactive-child': {
    label: 'Check that ChildProductId__c is active on ProductChildItem__c records when ParentProductId__c is active',
    severity: 'HIGH',
    impact: 'AddToCart may fail with "Product Incorrectly Configured" error',
    remediation: 'Set the Child product to Active',
  },
  'product-child-item.null-ids': {
    label:
      'Check that ParentProductId__c and ChildProductId__c are populated on ProductChildItem__c records other than Root PCI',
    severity: 'HIGH',
    impact: 'Generate Compiled Data job aborts at Compile Product Hierarchy.',
    remediation: 'Populate the missing Product Ids',
  },
  'product-child-item.root-pci': {
    label:
      'Check that each Product2 has a ProductChildItem__c named Root PCI, with ParentProductId__c set and ChildProductId__c blank',
    severity: 'MEDIUM',
    impact: '',
    remediation: 'Run the Root PCI Upgrade Job',
  },
  'override-definition.required-fields': {
    label: 'Check that ProductId__c and OverrideType__c are populated on OverrideDefinition__c records',
    severity: 'MEDIUM',
    impact: 'May encounter "Attempt to de-reference a null" exception when creating a new override',
    remediation: 'Populate correct non-null values in those fields',
  },
  'override-definition.pair': {
    label: 'Check that at least one Overridden and Overriding pair is populated on OverrideDefinition__c records',
    severity: 'CRITICAL',
    impact: 'May encounter Query exception in Generate Compile Data Job',
    remediation: 'Populate correct non-null values in those fields',
  },
  'compiled-attribute-override.product': {
    label: 'Check that ProductId__c is populated on CompiledAttributeOverride__c records',
    severity: 'MEDIUM',
    impact: '',
    remediation: 'Populate correct non-null value in the field',
  },
  'attribute-assignment.required-fields': {
    label:
      'Check that AttributeId__c, ObjectId__c, DisplaySequence__c, and AttributeDisplaySequence__c are populated on AttributeAssignment__c records',
    severity: 'HIGH',
    impact: 'Refresh Platform Cache EPC job may fail with "Invalid integer: null"',
    remediation: 'Populate correct non-null value in the field',
  },
  'attribute-assignment.picklist-type': {
    label: 'Check that PicklistId__c and ValueDataType__c agree on AttributeAssignment__c records',
    severity: 'CRITICAL',
    impact: 'AddToCart may fail with exception',
    remediation: 'Ensure PicklistId__c is populated if ValueDataType__c is Picklist type',
  },
  'product-relationship.type-and-related': {
    label:
      'Check that RelationshipType__c is populated on ProductRelationship__c records, and that RelatedProductId__c and RelatedProductGroupKey__c are populated unless RelationshipType__c is Modify Attributes',
    severity: 'HIGH',
    impact: 'Generate Compiled Data may fail with a 400 error',
    remediation: 'Populate correct non-null value in the field',
  },
  'product-relationship.product-and-group-key': {
    label: 'Check that Product2Id__c and ProductGroupKey__c are populated on ProductRelationship__c records',
    severity: 'HIGH',
    impact: 'Step 5 of Generate Compiled Data fails with a 400 on null relationship references.',
    remediation: 'Populate correct non-null value in the field',
  },
  'entity-filter.has-condition': {
    label: 'Check that each EntityFilter__c record has at least one EntityFilterCondition__c',
    severity: 'HIGH',
    impact: 'Compile Rules step in Generate Compile Data may fail with exception',
    remediation: 'Deactivate the Rule or configure Conditions for the Entity filter',
  },
  'entity-filter.condition-types': {
    label: 'Check that FieldType__c and Type__c are populated on EntityFilterCondition__c records',
    severity: 'CRITICAL',
    impact: 'May encounter "Attempt to de-reference a null" exception in Cache Catalog Product Definition job',
    remediation: 'Populate non-null field values',
  },
  'entity-filter.filter-object': {
    label:
      'Check that FilterOnObjectName__c, AttributesMetadataFieldName__c, and AttributeLookupFieldName__c are populated on active EntityFilter__c records',
    severity: 'HIGH',
    impact: 'May encounter "Attempt to de-reference a null" exception during Entity Filter evaluation',
    remediation: 'Populate non-null field values',
  },
  'promotion-item.hierarchy-path': {
    label: 'Check that ProductHierarchyPath__c is populated on PromotionItem__c records of an active promotion',
    severity: 'HIGH',
    impact: 'May encounter "Attempt to de-reference a null" exception during postCartPromoItems API',
    remediation: 'Populate non-null field value',
  },
  'price-list-entry.pricing-element': {
    label: 'Check that PricingElementId__c is populated on active PriceListEntry__c records',
    severity: 'HIGH',
    impact: 'May encounter "Attempt to de-reference a null" exception when adding a Discount to Cart',
    remediation: 'Populate non-null field value',
  },
  'price-list-entry.display-text': {
    label: 'Check that DisplayText__c is populated on active PriceListEntry__c records',
    severity: 'HIGH',
    impact: 'May encounter "Attempt to de-reference a null" exception during postCartItems/postCartPromoItems API',
    remediation: 'Populate non-null field value',
  },
  'object-field-attribute.field-or-attribute': {
    label: 'Check that FieldApiName__c or AttributeId__c is populated on ObjectFieldAttribute__c records',
    severity: 'HIGH',
    impact: 'Orphan records break field selection on Object Types',
    remediation: 'Populate non-null field value',
  },
};

/**
 * Look up one validation in a map, failing loudly on a typo in an id.
 *
 * @param map Validations of one command
 * @param id Validation id
 *
 */
function refFrom(map: Record<string, ValidationEntry>, id: string): ValidationRef {
  const entry = map[id];
  if (!entry) throw sharedMessages.createError('error.UnknownValidation', [id]);
  return { id, label: entry.label };
}

/**
 * The id and label of a check-cart validation.
 *
 * @param id Key in {@link CART_VALIDATIONS}
 *
 */
export function cartValidation(id: string): ValidationRef {
  return refFrom(CART_VALIDATIONS, id);
}

/**
 * The id and label of a check-catalog validation.
 *
 * @param id Key in {@link CATALOG_VALIDATIONS}
 *
 */
export function catalogValidation(id: string): ValidationRef {
  return refFrom(CATALOG_VALIDATIONS, id);
}
