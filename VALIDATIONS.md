# Validations

`check-cart`, `check-catalog`, and `check-compiled-data` write their results to an HTML report, 

The report has one table per object. **Result** is `PASS`, `FAIL`, or `TOOL_ERROR`. A `FAIL` cell lists every record that failed, with no cap. A `TOOL_ERROR` cell means a query or describe call failed, so the check could not run. 

A `FAIL` row in `check-cart` and `check-catalog` reports also fills three more columns:

- **Severity** is `CRITICAL`, `HIGH`, `MEDIUM`, or `LOW`. It is the most severe support case that matches the validation in the CPQ prevention summary report: Severity Level 0 or 1 is `CRITICAL`, 2 is `HIGH`, 3 is `MEDIUM`, and 4 is `LOW`. A validation with no matching case is `MEDIUM` until it is assessed.
- **Possible Impact** is what the failure has caused in those cases.
- **Remediation** is written by the team. It is blank until filled in.

`check-compiled-data` has no severity, impact, or remediation columns. 

All three commands accept `--target-org`, `--api-version`, and `--namespace`. `--namespace` defaults to `vlocity_cmt` and must not contain `__`.

## Cart configuration checks `check-cart`

Command: `sf troubleshoot industries-cpq check-cart`

`--cart-id` is an Order (`801`), Quote (`0Q0`), or Opportunity (`006`) id, in 15 or 18 character form. It has an Asset table only when the root asset bundle linked from the cart line items has Asset records. A cart with no linked records omits that section. An unknown prefix or a missing cart record exits before the checks run.


### Order, when --cart-id is an Order

| Validation | Result |
| --- | --- |
| Check that PriceListId__c on the Order references an active PriceList__c. A blank PriceListId__c fails | PASS, FAIL, or TOOL_ERROR |
| Count OrderItem records and the attributes on each record from AttributeSelectedValues__c, or from JSONAttribute__c when AttributeSelectedValues__c is blank. `FAIL` when an attribute JSON is invalid | PASS, FAIL, or TOOL_ERROR |

### OrderItem, when --cart-id is an Order

| Validation | Result |
| --- | --- |
| Check that LineNumber__c is populated and unique on OrderItem records, and a child line number has a parent line number | PASS, FAIL, or TOOL_ERROR |
| Check that RootItemId__c is populated on OrderItem records | PASS, FAIL, or TOOL_ERROR |
| Check that ParentItemId__c is populated on OrderItem records with a child LineNumber__c | PASS, FAIL, or TOOL_ERROR |
| Check that PricingLogData__c is populated on OrderItem records | PASS, FAIL, or TOOL_ERROR |
| Check that PricingVariableId__c is populated on OrderPriceAdjustment__c records | PASS, FAIL, or TOOL_ERROR |
| Check that exactly one active PricebookEntry exists for the OrderItem Product2Id and the Order Pricebook2Id. `FAIL` when the Order has no Pricebook2Id | PASS, FAIL, or TOOL_ERROR |

### Quote, when --cart-id is a Quote

| Validation | Result |
| --- | --- |
| Check that PriceListId__c on the Quote references an active PriceList__c. A blank PriceListId__c fails | PASS, FAIL, or TOOL_ERROR |
| Count QuoteLineItem records and the attributes on each record from AttributeSelectedValues__c, or from JSONAttribute__c when AttributeSelectedValues__c is blank. `FAIL` when an attribute JSON is invalid | PASS, FAIL, or TOOL_ERROR |

### QuoteLineItem, when --cart-id is a Quote

| Validation | Result |
| --- | --- |
| Check that LineNumber__c is populated and unique on QuoteLineItem records, and a child line number has a parent line number | PASS, FAIL, or TOOL_ERROR |
| Check that RootItemId__c is populated on QuoteLineItem records with a child LineNumber__c | PASS, FAIL, or TOOL_ERROR |
| Check that ParentItemId__c is populated on QuoteLineItem records with a child LineNumber__c | PASS, FAIL, or TOOL_ERROR |
| Check that PricingLogData__c is populated on QuoteLineItem records | PASS, FAIL, or TOOL_ERROR |
| Check that exactly one active PricebookEntry exists for the QuoteLineItem Product2Id and the Quote Pricebook2Id. `FAIL` when the Quote has no Pricebook2Id | PASS, FAIL, or TOOL_ERROR |
| Check that AssetReferenceId__c is populated on QuoteLineItem records. | PASS, FAIL, or TOOL_ERROR |

### Opportunity, when --cart-id is an Opportunity

| Validation | Result |
| --- | --- |
| Check that PriceListId__c on the Opportunity references an active PriceList__c. A blank PriceListId__c fails | PASS, FAIL, or TOOL_ERROR |
| Count OpportunityLineItem records and the attributes on each record from AttributeSelectedValues__c, or from JSONAttribute__c when AttributeSelectedValues__c is blank. `FAIL` when an attribute JSON is invalid | PASS, FAIL, or TOOL_ERROR |

### OpportunityLineItem, when --cart-id is an Opportunity

| Validation | Result |
| --- | --- |
| Check that LineNumber__c is populated and unique on OpportunityLineItem records, and a child line number has a parent line number | PASS, FAIL, or TOOL_ERROR |
| Check that RootItemId__c is populated on OpportunityLineItem records with a child LineNumber__c | PASS, FAIL, or TOOL_ERROR |
| Check that ParentItemId__c is populated on OpportunityLineItem records with a child LineNumber__c | PASS, FAIL, or TOOL_ERROR |
| Check that PricingLogData__c is populated on OpportunityLineItem records | PASS, FAIL, or TOOL_ERROR |
| Check that exactly one active PricebookEntry exists for the OpportunityLineItem Product2Id and the Opportunity Pricebook2Id. `FAIL` when the Opportunity has no Pricebook2Id | PASS, FAIL, or TOOL_ERROR |

### Asset

The rows below run for the root asset bundle linked to the cart line items. The section is omitted when that bundle has no Asset records.

| Validation | Result |
| --- | --- |
| Count line numbers and attributes in each Asset bundle from AttributeSelectedValues__c, or from JSONAttribute__c when AttributeSelectedValues__c is blank. A bundle is keyed by RootItemId__c, then AssetReferenceId__c, then Id. `FAIL` when an attribute JSON is invalid | PASS, FAIL, or TOOL_ERROR |
| Check that LineNumber__c is populated and unique within each Asset bundle, and records created by Migration User use the 0001.0001 format | PASS, FAIL, or TOOL_ERROR |
| Check that ParentItemId__c is populated on Asset records with a child LineNumber__c | PASS, FAIL, or TOOL_ERROR |
| Check that Product2Id, RootItemId__c, AssetReferenceId__c, and PriceListId__c are populated on Asset records | PASS, FAIL, or TOOL_ERROR |
| Check that OrderProductId__c is populated on Asset records when Status is not Inactive, and Price is populated and Quantity is populated and not zero when ProvisioningStatus__c is Active | PASS, FAIL, or TOOL_ERROR |

## Catalog configuration checks `check-catalog`

Command: `sf troubleshoot industries-cpq check-catalog`

The command prints one table per `####` group below. The `###` headings group those tables in this document only. The command does not print them. A failed query returns `TOOL_ERROR`.

### Check Product Integrity Issues

#### Check Product2 records

| Validation | Result |
| --- | --- |
| Check that ProductCode is unique on Product2 records. Records with a blank ProductCode are ignored | PASS, FAIL, or TOOL_ERROR |
| Check that each assigned attribute code is present in JSONAttribute__c or AttributeMetadata__c. Only Product2 assignments are compared. A code is matched as a quoted string in the JSON. A product with both fields empty fails | PASS, FAIL, or TOOL_ERROR |
| Check that AttributeMetadata__c on Product2 records is valid JSON. Blank values are skipped | PASS, FAIL, or TOOL_ERROR |

#### Check ProductChildItem__c records

| Validation | Result |
| --- | --- |
| Check that ProductChildItem__c records that are not root items (IsRootProductChildItem__c is false) have ChildProductId__c populated | PASS, FAIL, or TOOL_ERROR |
| Check that ChildProductId__c is active on ProductChildItem__c records when ParentProductId__c is active. Root items (IsRootProductChildItem__c is true) are ignored | PASS, FAIL, or TOOL_ERROR |
| Check that ParentProductId__c and ChildProductId__c are populated on ProductChildItem__c records other than Root PCI (matched by Name) | PASS, FAIL, or TOOL_ERROR |
| Check that each Product2 has a ProductChildItem__c named Root PCI, with ParentProductId__c set and ChildProductId__c blank. A product with no Root PCI, a Root PCI with a child, and a Root PCI with no parent all fail | PASS, FAIL, or TOOL_ERROR |

### Check Attribute Integrity Issues

#### Check OverrideDefinition__c records

| Validation | Result |
| --- | --- |
| Check that ProductId__c and OverrideType__c are populated on OverrideDefinition__c records | PASS, FAIL, or TOOL_ERROR |
| Check that at least one Overridden and Overriding pair is populated on OverrideDefinition__c records. The pairs are AttributeAssignmentCategory, AttributeAssignment, PriceListEntry, ProductChildItem, ProductRelationship, OfferPricingComponent, and PricingElement. Both sides of a pair must be populated | PASS, FAIL, or TOOL_ERROR |

#### Check CompiledAttributeOverride__c records

| Validation | Result |
| --- | --- |
| Check that ProductId__c is populated on CompiledAttributeOverride__c records | PASS, FAIL, or TOOL_ERROR |

#### Check AttributeAssignment__c records

| Validation | Result |
| --- | --- |
| Check that AttributeId__c, ObjectId__c, DisplaySequence__c, and AttributeDisplaySequence__c are populated on AttributeAssignment__c records | PASS, FAIL, or TOOL_ERROR |
| Check that PicklistId__c and ValueDataType__c agree on AttributeAssignment__c records. A PicklistId__c with a ValueDataType__c that is not Picklist or Multi Picklist fails. A Picklist or Multi Picklist ValueDataType__c with no PicklistId__c also fails | PASS, FAIL, or TOOL_ERROR |

### Check Rule Configuration Issues

#### Check ProductRelationship__c records

| Validation | Result |
| --- | --- |
| Check that RelationshipType__c is populated on ProductRelationship__c records, and that RelatedProductId__c and RelatedProductGroupKey__c are populated unless RelationshipType__c is Modify Attributes. A blank RelationshipType__c is not Modify Attributes, so it also requires both related fields | PASS, FAIL, or TOOL_ERROR |
| Check that Product2Id__c and ProductGroupKey__c are populated on ProductRelationship__c records | PASS, FAIL, or TOOL_ERROR |

#### Check EntityFilter__c records

| Validation | Result |
| --- | --- |
| Check that each EntityFilter__c record, active or inactive, has at least one EntityFilterCondition__c | PASS, FAIL, or TOOL_ERROR |
| Check that FieldType__c and Type__c are populated on EntityFilterCondition__c records | PASS, FAIL, or TOOL_ERROR |
| Check that FilterOnObjectName__c, AttributesMetadataFieldName__c, and AttributeLookupFieldName__c are populated on active EntityFilter__c records | PASS, FAIL, or TOOL_ERROR |

### Check Promotion Integrity Issues

#### Check PromotionItem__c records

| Validation | Result |
| --- | --- |
| Check that ProductHierarchyPath__c is populated on PromotionItem__c records of an active promotion | PASS, FAIL, or TOOL_ERROR |

### Check Price List Integrity Issues

#### Check PriceListEntry__c records

| Validation | Result |
| --- | --- |
| Check that PricingElementId__c is populated on active PriceListEntry__c records | PASS, FAIL, or TOOL_ERROR |
| Check that DisplayText__c is populated on active PriceListEntry__c records | PASS, FAIL, or TOOL_ERROR |

### Check Object Class Integrity Issues

#### Check ObjectFieldAttribute__c records

| Validation | Result |
| --- | --- |
| Check that FieldApiName__c or AttributeId__c is populated on ObjectFieldAttribute__c records. It fails only when both are blank | PASS, FAIL, or TOOL_ERROR |

## Compiled cache checks `check-compiled-data`

Command: `sf troubleshoot industries-cpq check-compiled-data`

Pass `--price-list-id` (15 or 18 characters) to check one price list. When that flag is omitted, the command queries every `PriceList__c` record and runs the price-list checks for each active one. Inactive price lists are listed and skipped. Each run still includes that price list's active child price lists, one level down.

| Job | Validation | Eligible source records | How `CachedAPIResponse__c` is checked |
| --- | --- | --- | --- |
| Compile Rules | Configuration, Eligibility, Availability, and Attributes Configuration rules | Active `Rule__c` of that type. When order-only is on, only Order and OrderItem rules are included, and other active rules are excluded with the reason "Object is not Order or OrderItem". Inactive rules are excluded. | Configuration: `compiledAdvancedRule` key = rule id. The other three types are keys inside `EligibilityRules`, `AvailabilityRules`, and `OrderAttributesConfiguration`. |
| Compile Rules | Product relationships, rule filters, product group keys | Relationships and group keys are taken from the `RuleAction__c` records of the eligible configuration rules. Rule filters are the `RuleFilter__c` records of those rules. | Relationship id and filter id inside the rule JSON. Group keys are keys of `ProductGroupKeysToRuleIdsMap`. |
| Compile Context Rules | Context rules and context dimensions | Active rules assigned to a price list entry or its product on this price list, an eligible promotion, or an active virtual object class that is effective today. The product must be active, have a group key, be orderable, and be Released when versioning is on. Dimensions are ids and codes referenced by the compiled rule JSON. | `compiledContextRule` key = rule id. Dimension text inside `contextDimensions` on `compiledContextDimension`. |
| Compile Product Configure Procedure | Procedures and their entity filters | Procedures whose group key belongs to a product on this price list. A procedure used by an active attribute-configuration rule is excluded. Non-orderable products stay in unless `IncludeNonOrderableInPCPCompilation` is false. An entity filter is eligible when its procedure is. | `compiledAdvancedRule` key `<groupKey>PCP`. The procedure id is a map key, and the entity filter is its `filterId`. |
| Compile Mappers | Asset to Order, Asset to Quote, Opportunity to Quote, Quote to Order, Order to Asset | A scenario is eligible when a `CustomObjectMap__c` row matches its source and destination objects. The match ignores case and does not check whether the row is active. | `cartCompiledOfferHierarchy` key `compiledMapper_<scenario>`, for example `compiledMapper_AssetToOrder`. This type is used for both compile families. |
| Compile Product Hierarchy | Offer roots, children, overrides, attributes | Roots are orderable active products with a group key that have a price list entry on this price list, plus non-orderable active products on an eligible promotion item. Versioning requires `LifecycleStatus__c` Released. Children are active, non-root `ProductChildItem__c` products under roots found in the cache, up to 12 levels deep. Overrides are `OverrideDefinition__c` records with no promotion for the found roots. Attributes are `AttributeAssignment__c` records on the found roots and children. | Hierarchy cache key is the root group key. When versioning is on, a key starting with `<groupKey>;` also matches. Children are ids inside `compiledOfferHierarchyProducts` or the hierarchy JSON. An override is found when its child product and its product child item id appear in the hierarchy. An attribute is matched by attribute code, or by id when it has no code, as a whole token in the hierarchy JSON. |
| Create Compiled PriceList to PBE Ranges | Pricebook entries | Printed when enhanced compile caching is on and versioning is off. Active pricebook entries of the compiled root products. | Ids inside the range blobs listed by `pricelist-pbeid-sequence key` or `pricebook-pbeid-sequence key`. The key is read from the compile family's hierarchy type, then from both hierarchy types. |
| Compile Promotions | Promotions | Active, orderable promotions on this price list with a code and an effective window that includes now. Discount record types are skipped. | Promotion id on `compiledPromotionData` or `cartCompiledPromotionData`. |
| Compile Promotion Items | Promotion items | Printed when versioning or enhanced compile caching is on. Active items of promotions that were compiled. | `compiledPromoItemData`, key = item id, or `itemId;timeSlice`. A key starting with `<itemId>;` matches whether or not versioning is on. |
| Compile Pricing | Price list entries | Active price list entries on this price list whose product is a compiled root product. An entry with no matching price key is reported as missing. | Price key `productId;;;priceListId`, or a key containing `;promotionId;priceListId`. The entry id is inside `charges`, `adjustments`, or `overrides`. |
| Compile Pricing | Time plans and time policies | Every active time plan and time policy whose effective window includes now. The price list does not filter these. | Cache key is the time-plan or time-policy id on the family's pricing type. |
