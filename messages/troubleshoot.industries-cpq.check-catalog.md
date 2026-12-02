# summary

Diagnose CPQ product, attribute, and rule configuration.

# description

Runs every catalog validation against the whole org. Each validation group prints as a table with Validation and Result columns. Result is PASS, FAIL, or WARN. For every validation, see https://github.com/salesforcecli/plugin-troubleshoot/blob/main/VALIDATIONS.md.

The terminal lists at most 100 ids or related lines for each check, then + <count> more. Every failure id from the run is written to `check-catalog_fail-ids_<dd-mm-yyyy-hh-mm-ss>.txt` in the directory passed with --output-dir. When the flag is omitted, no file is written.

# examples

- Run the catalog checks:

  <%= config.bin %> <%= command.id %> --target-org my-org

- Run the catalog checks and write the failure ids to a directory:

  <%= config.bin %> <%= command.id %> --output-dir ./reports --target-org my-org

- Run the catalog checks in an org that uses an explicit CPQ package namespace:

  <%= config.bin %> <%= command.id %> --namespace vlocity_cmt --target-org my-org

# results.header

Industries CPQ Catalog Configuration checks.

# scope

catalog configuration checks

# check.product2.group

Check Product2 records

# check.product2.unique-code

Check that ProductCode is unique on Product2 records

# check.product2.attribute-codes

Check that each assigned attribute code is present in JSONAttribute__c or AttributeMetadata__c

# check.product2.attribute-metadata-json

Check that AttributeMetadata__c on Product2 records is valid JSON

# check.product-child-item.group

Check ProductChildItem__c records

# check.product-child-item.missing-child

Check that ProductChildItem__c records that are not root items have ChildProductId__c populated

# check.product-child-item.inactive-child

Check that ChildProductId__c is active on ProductChildItem__c records when ParentProductId__c is active

# check.product-child-item.service-parent

Check that a ProductChildItem__c parent with SpecificationType__c Service does not have a child with SpecificationType__c Product or Offer

# check.product-child-item.null-ids

Check that ParentProductId__c and ChildProductId__c are populated on ProductChildItem__c records other than Root PCI

# check.product-child-item.root-pci

Check that each Product2 has a ProductChildItem__c named Root PCI, with ParentProductId__c set and ChildProductId__c blank

# check.override-definition.group

Check OverrideDefinition__c records

# check.override-definition.required-fields

Check that ProductId__c and OverrideType__c are populated on OverrideDefinition__c records

# check.override-definition.pair

Check that at least one Overridden and Overriding pair is populated on OverrideDefinition__c records

# check.compiled-attribute-override.group

Check CompiledAttributeOverride__c records

# check.compiled-attribute-override.product

Check that ProductId__c is populated on CompiledAttributeOverride__c records

# check.attribute-assignment.group

Check AttributeAssignment__c records

# check.attribute-assignment.required-fields

Check that AttributeId__c, ObjectId__c, DisplaySequence__c, and AttributeDisplaySequence__c are populated on AttributeAssignment__c records

# check.attribute-assignment.picklist-type

Check that PicklistId__c and ValueDataType__c agree on AttributeAssignment__c records

# check.product-relationship.group

Check ProductRelationship__c records

# check.product-relationship.type-and-related

Check that RelationshipType__c is populated on ProductRelationship__c records, and that RelatedProductId__c and RelatedProductGroupKey__c are populated unless RelationshipType__c is Modify Attributes

# check.product-relationship.product-and-group-key

Check that Product2Id__c and ProductGroupKey__c are populated on ProductRelationship__c records

# check.entity-filter.group

Check EntityFilter__c records

# check.entity-filter.has-condition

Check that each EntityFilter__c record has at least one EntityFilterCondition__c

# check.entity-filter.condition-types

Check that FieldType__c and Type__c are populated on EntityFilterCondition__c records

# check.entity-filter.filter-object

Check that FilterOnObjectName__c is populated on active EntityFilter__c records

# check.promotion-item.group

Check PromotionItem__c records

# check.promotion-item.hierarchy-path

Check that ProductHierarchyPath__c is populated on PromotionItem__c records of an active promotion

# check.price-list-entry.group

Check PriceListEntry__c records

# check.price-list-entry.pricing-element

Check that PricingElementId__c is populated on active PriceListEntry__c records

# check.price-list-entry.display-text

Check that DisplayText__c is populated on active PriceListEntry__c records

# check.object-field-attribute.group

Check ObjectFieldAttribute__c records

# check.object-field-attribute.field-or-attribute

Check that FieldApiName__c or AttributeId__c is populated on ObjectFieldAttribute__c records
