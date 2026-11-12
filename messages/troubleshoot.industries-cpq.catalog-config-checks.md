# summary

Diagnose CPQ product, attribute, and rule configuration.

# description

Checks print in this order:

```
1. Check Product Integrity Issues
    1.1. Check Product2 records
        1.1.1. Check Product2 records that ProductCode is unique
        1.1.2. Check Product2 records that JSONAttribute__c contains each assigned attribute code
        1.1.3. Check Product2 records that AttributeMetadata__c is valid JSON
    1.2. Check ProductChildItem__c records
        1.2.1. Check ProductChildItem__c records that are not root items and have ChildProductId__c populated
        1.2.2. Check ProductChildItem__c records that ChildProductId__c is active when ParentProductId__c is active
        1.2.3. Check ProductChildItem__c records that a parent with SpecificationType__c Service does not have a child with SpecificationType__c Product or Offer
        1.2.4. Check ProductChildItem__c records other than Root PCI that ParentProductId__c and ChildProductId__c are populated
        1.2.5. Check Product2 records that a ProductChildItem__c named Root PCI exists for ParentProductId__c with ChildProductId__c blank
2. Check Attribute Integrity Issues
    2.1. Check OverrideDefinition__c records
        2.1.1. Check OverrideDefinition__c records that ProductId__c or PromotionId__c is populated, and OverriddenProductChildItemId__c is populated when OverridingProductChildItemId__c is populated
        2.1.2. Check OverrideDefinition__c records that PromotionItemId__c and ProductId__c are populated
        2.1.3. Check OverrideDefinition__c records that OverrideType__c is populated, and a Product Child Item override has OverriddenProductChildItemId__c and OverridingProductChildItemId__c
    2.2. Check AttributeAssignment__c records
        2.2.1. Check AttributeAssignment__c records that AttributeId__c, ObjectId__c, and DisplaySequence__c are populated
        2.2.2. Check AttributeAssignment__c records that AttributeDisplaySequence__c is populated
        2.2.3. Check AttributeAssignment__c records with ValueDataType__c Picklist or Multi Picklist that PicklistId__c is populated
    2.3. Check Asset records for AttributeSelectedValues__c, when --account-id is passed
        2.3.1. Check Asset records that AttributeSelectedValues__c is populated
3. Check Rule Configuration Issues
    3.1. Check ProductRelationship__c records
        3.1.1. Check ProductRelationship__c records that Product2Id__c and RelatedProductId__c are populated
        3.1.2. Check ProductRelationship__c records that SellingEndDate__c on the active product and related product is not in the past
    3.2. Check EntityFilter__c records
        3.2.1. Check EntityFilter__c records that at least one EntityFilterCondition__c exists
        3.2.2. Check EntityFilter__c records that AttributesMetadataFieldName__c and AttributeLookupFieldName__c are populated
        3.2.3. Check EntityFilterCondition__c records with Type__c Field that FieldType__c is populated
        3.2.4. Check active EntityFilter__c records that FilterOnObjectName__c is populated
        3.2.5. Check active ProductConfigurationProcedure__c records that EntityFilterId__c is populated
4. Check Promotion Integrity Issues
    4.1. Check PromotionItem__c records
        4.1.1. Check PromotionItem__c records of an active promotion that ProductHierarchyPath__c is populated
5. Check Price List Integrity Issues
    5.1. Check PriceListEntry__c records for PricingElementId__c
        5.1.1. Check active PriceListEntry__c records that PricingElementId__c is populated
    5.2. Check PriceListEntry__c records for DisplayText__c
        5.2.1. Check active PriceListEntry__c records that DisplayText__c is populated
6. Check Object Class Integrity Issues
    6.1. Check ObjectFieldAttribute__c records
        6.1.1. Check ObjectFieldAttribute__c records that FieldApiName__c or AttributeId__c is populated
    6.2. Check ObjectClass__c records
        6.2.1. Check active ObjectClass__c records that Name and ObjectApiName__c are unique together
```

# examples

- Run the org-wide catalog checks:

  <%= config.bin %> <%= command.id %>

- Include one product and an account:

  <%= config.bin %> <%= command.id %> --product-id 01t000000000001 --account-id 001000000000001 --price-list-id a0K000000000001 --target-org my-org

- Check an org whose CPQ package namespace is vlocity_cpq9:

  <%= config.bin %> <%= command.id %> -ns vlocity_cpq9 --target-org my-org

# flags.product-id.summary

Product whose child items are checked.

# flags.account-id.summary

Account whose assets are checked for blank attribute selected values.

# flags.price-list-id.summary

Price list recorded on the diagnosis.

# flags.namespace.summary

Package namespace for CPQ custom objects and fields. Defaults to vlocity_cmt. Accepts --namespace or -ns.

# results.header

Industries CPQ Catalog Configuration checks.

# results.status

Status

# results.summary

Summary
