# Validations

`check-cart` and `check-catalog` print each validation group as a bordered table. **Result** is `PASS`, `FAIL`, or `WARN`. A `FAIL` cell lists the records that failed. A `WARN` cell lists the warning message. Each list of ids or related lines stops at 100 and then prints `+ <count> more`.

`check-compiled-data` prints eligible, compiled, missing, and excluded counts. A missing id was eligible and is absent from the active snapshot. An excluded id was skipped by the compiler, and the line includes the reason. Missing ids, excluded ids, stale cache keys, and unreadable cache keys follow the same 100-line terminal cap. The correlation rules are in [validate-compile-data-plan.md](validate-compile-data-plan.md).

When `--output-dir` is passed, every failure id from a command run is written to `<command>_fail-ids_<dd-mm-yyyy-hh-mm-ss>.txt` in that directory, for example `check-cart_fail-ids_22-11-2026-19-14-59.txt`. The JSON result still contains the full record lists. Without `--output-dir`, no file is written.

## Cart configuration checks

Command: `sf troubleshoot industries-cpq check-cart`

`--cart-id` is an Order (`801`), Quote (`0Q0`), or Opportunity (`006`) id. The prefix selects that record's checks. The command prints one table for the cart and one for its line items. It prints an Asset table only when that cart links to Asset records. A cart with no linked records omits that section. The cart and asset tables each count line numbers and the attributes on each record from AttributeSelectedValues__c. A blank AttributeSelectedValues__c is counted from JSONAttribute__c instead. Asset checks use the root asset bundle linked from the cart line items (`RootItemId__c`, or `AssetReferenceId__c` on a root line). They do not query every asset on the account. An unknown prefix or a missing cart record exits before the checks run.

### Order, when --cart-id is an Order

| Validation                                                                                                                                                     | Result              |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Check that PriceListId__c on the Order references an active PriceList__c                                                                                       | PASS, FAIL, or WARN |
| Count OrderItem records and the attributes on each record from AttributeSelectedValues__c, or from JSONAttribute__c when AttributeSelectedValues__c is blank | PASS, FAIL, or WARN |

### OrderItem, when --cart-id is an Order

| Validation                                                                                                                    | Result              |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Check that LineNumber__c is populated and unique on OrderItem records, and a child line number has a parent line number     | PASS, FAIL, or WARN |
| Check that RootItemId__c is populated on OrderItem records                                                                  | PASS, FAIL, or WARN |
| Check that ParentItemId__c is populated on OrderItem records with a child LineNumber__c                                       | PASS, FAIL, or WARN |
| Check that PricingLogData__c is populated on OrderItem records                                                              | PASS, FAIL, or WARN |
| Check that PricingVariableId__c is populated on OrderPriceAdjustment__c records                                               | PASS, FAIL, or WARN |
| Check that exactly one active PricebookEntry exists for the OrderItem Product2Id, the Order Pricebook2Id, and CurrencyIsoCode | PASS, FAIL, or WARN |

### Quote, when --cart-id is a Quote

| Validation                                                                                                                                                         | Result              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------- |
| Check that PriceListId__c on the Quote references an active PriceList__c                                                                                           | PASS, FAIL, or WARN |
| Count QuoteLineItem records and the attributes on each record from AttributeSelectedValues__c, or from JSONAttribute__c when AttributeSelectedValues__c is blank | PASS, FAIL, or WARN |

### QuoteLineItem, when --cart-id is a Quote

| Validation                                                                                                                        | Result              |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Check that LineNumber__c is populated and unique on QuoteLineItem records, and a child line number has a parent line number     | PASS, FAIL, or WARN |
| Check that RootItemId__c is populated on QuoteLineItem records with a child LineNumber__c                                         | PASS, FAIL, or WARN |
| Check that ParentItemId__c is populated on QuoteLineItem records with a child LineNumber__c                                       | PASS, FAIL, or WARN |
| Check that PricingLogData__c is populated on QuoteLineItem records                                                              | PASS, FAIL, or WARN |
| Check that exactly one active PricebookEntry exists for the QuoteLineItem Product2Id, the Quote Pricebook2Id, and CurrencyIsoCode | PASS, FAIL, or WARN |
| Check that AssetReferenceId__c is populated on QuoteLineItem records                                                            | PASS, FAIL, or WARN |

### Opportunity, when --cart-id is an Opportunity

| Validation                                                                                                                                                               | Result              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------- |
| Check that PriceListId__c on the Opportunity references an active PriceList__c                                                                                           | PASS, FAIL, or WARN |
| Count OpportunityLineItem records and the attributes on each record from AttributeSelectedValues__c, or from JSONAttribute__c when AttributeSelectedValues__c is blank | PASS, FAIL, or WARN |

### OpportunityLineItem, when --cart-id is an Opportunity

| Validation                                                                                                                                    | Result              |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Check that LineNumber__c is populated and unique on OpportunityLineItem records, and a child line number has a parent line number           | PASS, FAIL, or WARN |
| Check that RootItemId__c is populated on OpportunityLineItem records with a child LineNumber__c                                               | PASS, FAIL, or WARN |
| Check that ParentItemId__c is populated on OpportunityLineItem records with a child LineNumber__c                                             | PASS, FAIL, or WARN |
| Check that PricingLogData__c is skipped on OpportunityLineItem records                                                                      | PASS, FAIL, or WARN |
| Check that exactly one active PricebookEntry exists for the OpportunityLineItem Product2Id, the Opportunity Pricebook2Id, and CurrencyIsoCode | PASS, FAIL, or WARN |

### Asset

The rows below run for the root asset bundle linked to the cart line items. The section is omitted when that bundle has no Asset records. When `--cart-id` is an Order and assets exist, the table also includes the OrderItemId__c mapping check.

| Validation                                                                                                                                                        | Result              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Count line numbers and attributes in each Asset bundle from AttributeSelectedValues__c, or from JSONAttribute__c when AttributeSelectedValues__c is blank       | PASS, FAIL, or WARN |
| Check that LineNumber__c is populated and unique on Asset records, and records created by Migration User use the 0001.0001 format                               | PASS, FAIL, or WARN |
| Check that ParentItemId__c is populated on Asset records with a child LineNumber__c                                                                               | PASS, FAIL, or WARN |
| Check that Product2Id, RootItemId__c, AssetReferenceId__c, and PriceListId__c are populated on Asset records                                                    | PASS, FAIL, or WARN |
| Check that OrderProductId__c is populated on Asset records when Status is not Inactive, and Price and Quantity are populated when ProvisioningStatus__c is Active | PASS, FAIL, or WARN |
| Check that OrderItemId__c on Asset records matches each OrderItem when Order Status is Activated or Completed                                                   | PASS, FAIL, or WARN |

## Catalog configuration checks

Command: `sf troubleshoot industries-cpq check-catalog`

### Check Product Integrity Issues

#### Check Product2 records

| Validation                                                                                     | Result              |
| ---------------------------------------------------------------------------------------------- | ------------------- |
| Check that ProductCode is unique on Product2 records                                           | PASS, FAIL, or WARN |
| Check that each assigned attribute code is present in JSONAttribute__c or AttributeMetadata__c | PASS, FAIL, or WARN |
| Check that AttributeMetadata__c on Product2 records is valid JSON                            | PASS, FAIL, or WARN |

#### Check ProductChildItem__c records

| Validation                                                                                                                                   | Result              |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Check that ProductChildItem__c records that are not root items have ChildProductId__c populated                                              | PASS, FAIL, or WARN |
| Check that ChildProductId__c is active on ProductChildItem__c records when ParentProductId__c is active                                    | PASS, FAIL, or WARN |
| Check that a ProductChildItem__c parent with SpecificationType__c Service does not have a child with SpecificationType__c Product or Offer | PASS, FAIL, or WARN |
| Check that ParentProductId__c and ChildProductId__c are populated on ProductChildItem__c records other than Root PCI                       | PASS, FAIL, or WARN |
| Check that each Product2 has a ProductChildItem__c named Root PCI, with ParentProductId__c set and ChildProductId__c blank                 | PASS, FAIL, or WARN |

### Check Attribute Integrity Issues

#### Check OverrideDefinition__c records

| Validation                                                                                             | Result              |
| ------------------------------------------------------------------------------------------------------ | ------------------- |
| Check that ProductId__c and OverrideType__c are populated on OverrideDefinition__c records           | PASS, FAIL, or WARN |
| Check that at least one Overridden and Overriding pair is populated on OverrideDefinition__c records | PASS, FAIL, or WARN |

#### Check CompiledAttributeOverride__c records

| Validation                                                                   | Result              |
| ---------------------------------------------------------------------------- | ------------------- |
| Check that ProductId__c is populated on CompiledAttributeOverride__c records | PASS, FAIL, or WARN |

#### Check AttributeAssignment__c records

| Validation                                                                                                                                    | Result              |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Check that AttributeId__c, ObjectId__c, DisplaySequence__c, and AttributeDisplaySequence__c are populated on AttributeAssignment__c records | PASS, FAIL, or WARN |
| Check that PicklistId__c and ValueDataType__c agree on AttributeAssignment__c records                                                       | PASS, FAIL, or WARN |

### Check Rule Configuration Issues

#### Check ProductRelationship__c records

| Validation                                                                                                                                                                                                | Result              |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Check that RelationshipType__c is populated on ProductRelationship__c records, and that RelatedProductId__c and RelatedProductGroupKey__c are populated unless RelationshipType__c is Modify Attributes | PASS, FAIL, or WARN |
| Check that Product2Id__c and ProductGroupKey__c are populated on ProductRelationship__c records                                                                                                         | PASS, FAIL, or WARN |

#### Check EntityFilter__c records

| Validation                                                                              | Result              |
| --------------------------------------------------------------------------------------- | ------------------- |
| Check that each EntityFilter__c record has at least one EntityFilterCondition__c        | PASS, FAIL, or WARN |
| Check that FieldType__c and Type__c are populated on EntityFilterCondition\*\*c records | PASS, FAIL, or WARN |
| Check that FilterOnObjectName__c is populated on active EntityFilter__c records         | PASS, FAIL, or WARN |

### Check Promotion Integrity Issues

#### Check PromotionItem__c records

| Validation                                                                                         | Result              |
| -------------------------------------------------------------------------------------------------- | ------------------- |
| Check that ProductHierarchyPath__c is populated on PromotionItem__c records of an active promotion | PASS, FAIL, or WARN |

### Check Price List Integrity Issues

#### Check PriceListEntry__c records

| Validation                                                                      | Result              |
| ------------------------------------------------------------------------------- | ------------------- |
| Check that PricingElementId__c is populated on active PriceListEntry__c records | PASS, FAIL, or WARN |
| Check that DisplayText__c is populated on active PriceListEntry__c records      | PASS, FAIL, or WARN |

### Check Object Class Integrity Issues

#### Check ObjectFieldAttribute__c records

| Validation                                                                                     | Result              |
| ---------------------------------------------------------------------------------------------- | ------------------- |
| Check that FieldApiName__c or AttributeId__c is populated on ObjectFieldAttribute__c records | PASS, FAIL, or WARN |

## Compiled cache checks

Command: `sf troubleshoot industries-cpq check-compiled-data`

Pass `--price-list-id` to check one price list. When that flag is omitted, the command queries every `PriceList__c` record and runs the price-list checks for each one. Each run still includes that price list's active child price lists.

The command prints one section per compile job, in the order the cart compile runs. Each step under that job has its own counts and, when ids are missing or excluded, those ids under the step. The terminal shows at most 100 of them, then `+ <count> more`. Configuration, Eligibility, Availability, and Attributes Configuration are one Rule__c step because they share Type__c compiledAdvancedRule. Rules, mappers, time plans, and time policies are org-wide and are printed on the first price list only. Compile Discounts is not in the cart step list, so discount ids are not reported.

The compile family comes from the largest effective snapshot: `cartCompiledOfferHierarchy` means cart, and `compiledOfferHierarchy` means standard DC. Every check uses Active and Processing snapshots that are still effective. A payload is the overflow rows for the newest of those snapshots that has the cache key, joined in sequence order. `ApiResponse__c` is downloaded only for keys that already matched and whose ids live inside the JSON. Rows that exist only on an Aborted snapshot do not.

| Job                                     | Validation                                                                           | Eligible source records                                                                                                                                                                                                                       | How `CachedAPIResponse__c` is checked                                                                                                                                   |
| --------------------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Compile Rules                           | Configuration, Eligibility, Availability, and Attributes Configuration rules         | Active `Rule__c` of that type. When order-only is on, only Order and OrderItem rules are included. Inactive rules are excluded.                                                                                                               | Configuration: `compiledAdvancedRule` key = rule id. The other three types are keys inside `EligibilityRules`, `AvailabilityRules`, and `OrderAttributesConfiguration`. |
| Compile Rules                           | Product relationships, rule filters, product group keys                              | Taken from the actions of the eligible configuration rules.                                                                                                                                                                                   | Relationship id and filter id inside the rule JSON. Group keys are keys of `ProductGroupKeysToRuleIdsMap`.                                                              |
| Compile Context Rules                   | Context rules and context dimensions                                                 | Active rules assigned to a price list entry or its orderable product on this price list, an eligible promotion, or an active virtual object class that is effective today. Dimensions are ids referenced by the compiled rule JSON.           | `compiledContextRule` key = rule id. Dimension text inside `contextDimensions`.                                                                                         |
| Compile Product Configure Procedure     | Procedures and their entity filters                                                  | Procedures whose group key belongs to a product on this price list. A procedure used by an active attribute-configuration rule is excluded. Non-orderable products stay in unless `IncludeNonOrderableInPCPCompilation` is false.             | Map keys and `filterId` inside `groupKeyPCP`.                                                                                                                           |
| Compile Mappers                         | Asset to Order, Asset to Quote, Opportunity to Quote, Quote to Order, Order to Asset | A scenario is eligible when a `CustomObjectMap__c` row matches its source and destination objects.                                                                                                                                            | `cartCompiledOfferHierarchy` key `compiledMapper_<scenario>`.                                                                                                           |
| Compile Product Hierarchy               | Offer roots, children, overrides, attributes                                         | Roots are orderable active products with a group key on this price list, plus non-orderable active products on an eligible promotion item. Versioning requires `LifecycleStatus__c` Released. Children are active products under those roots. | Hierarchy cache key is the root group key. Children and attributes are ids inside `compiledOfferHierarchyProducts` or the hierarchy JSON.                               |
| Create Compiled PriceList to PBE Ranges | Pricebook entries                                                                    | Printed when enhanced compile caching is on and versioning is off. Active pricebook entries of compiled products.                                                                                                                             | Ids inside the range blobs listed by `pricelist-pbeid-sequence key` or `pricebook-pbeid-sequence key`.                                                                  |
| Compile Promotions                      | Promotions                                                                           | Active, orderable promotions on this price list with a code and an effective window that includes now. Discount record types are skipped.                                                                                                     | Promotion id on `compiledPromotionData` or `cartCompiledPromotionData`.                                                                                                 |
| Compile Promotion Items                 | Promotion items                                                                      | Printed when versioning or enhanced compile caching is on. Active items of promotions that were compiled.                                                                                                                                     | `compiledPromoItemData`, key = item id, or `itemId;timeSlice` when versioning is on.                                                                                    |
| Compile Pricing                         | Price list entries                                                                   | Active price list entries whose product was compiled, on this price list.                                                                                                                                                                     | Price key `productId;;;priceListId`, or a key containing `;promotionId;priceListId`. The entry id is inside `charges`, `adjustments`, or `overrides`.                   |
| Compile Pricing                         | Time plans and time policies                                                         | Every active time plan and time policy whose effective window includes now. The price list does not filter these.                                                                                                                             | Cache key is the time-plan or time-policy id on the price type.                                                                                                         |
