# Validations

`check-cart` and `check-catalog` print each validation group as a bordered table. **Result** is `PASS`, `FAIL`, `WARN`, or `ERROR`. A `FAIL` cell lists the records that failed. A `WARN` cell lists the warning message. An `ERROR` cell means a query or describe call failed, so the check could not run. Each list of ids or related lines stops at 100 and then prints `+ <count> more`. Both commands exit with code 1 when any check is `FAIL` or `ERROR`. A `WARN` alone exits with code 0.

`check-compiled-data` prints eligible, compiled, missing, and excluded counts. A missing id was eligible and is absent from the effective Active and Processing snapshots. An excluded id was skipped by the compiler, and the line includes the reason. Missing ids, excluded ids, stale cache keys, and unreadable cache keys follow the same 100-line terminal cap.

All three commands accept `--target-org`, `--api-version`, and `--namespace`. `--namespace` defaults to `vlocity_cmt` and must not contain `__`.

When `--output-dir` is passed, the ids from a command run are written to `<command>_fail-ids_<dd-mm-yyyy-hh-mm-ss>.txt` in that directory, for example `check-cart_fail-ids_22-11-2026-19-14-59.txt`. The directory must already exist. `check-cart` and `check-catalog` write the records of every check that is not `PASS`, including `WARN` and `ERROR`, one per line as `<group> | <check>`, a tab, the id, and optional details. `check-compiled-data` writes the missing ids, the excluded ids with their reasons, and the stale and unreadable cache keys. The file is also written with `--json`, and its path is returned as `failIdsFile`. The JSON result still contains the full record lists. Without `--output-dir`, or when there is nothing to write, no file is written.

## Cart configuration checks

Command: `sf troubleshoot industries-cpq check-cart`

`--cart-id` is an Order (`801`), Quote (`0Q0`), or Opportunity (`006`) id, in 15 or 18 character form. The prefix selects that record's checks. The command prints one table for the cart and one for its line items. It prints an Asset table only when the root asset bundle linked from the cart line items has Asset records, or when that bundle could not be loaded. In the second case the table holds a single `ERROR` row named "Check the root asset bundle linked from the cart line items". A cart with no linked records omits that section. The cart and asset tables each count line numbers and the attributes on each record from AttributeSelectedValues__c. A blank AttributeSelectedValues__c is counted from JSONAttribute__c instead. Asset checks use the root asset bundle linked from the cart line items (`RootItemId__c`, or `AssetReferenceId__c` on a root line). For an Order, the bundle also includes assets found through `OrderProductId__c` on the Order items. The checks do not query every asset on the account. An unknown prefix or a missing cart record exits before the checks run.

Several rows return `WARN` instead of `FAIL` when a field does not exist on the object in the org, for example `PriceListId__c`, `ParentItemId__c`, or `AssetReferenceId__c`.

### Order, when --cart-id is an Order

| Validation | Result |
| --- | --- |
| Check that PriceListId__c on the Order references an active PriceList__c. A blank PriceListId__c fails. `WARN` when PriceListId__c is not on the Order or IsActive__c is not on PriceList__c | PASS, FAIL, or WARN |
| Count OrderItem records and the attributes on each record from AttributeSelectedValues__c, or from JSONAttribute__c when AttributeSelectedValues__c is blank. `WARN` when neither field exists or an attribute JSON is invalid | PASS, WARN, or ERROR |

### OrderItem, when --cart-id is an Order

| Validation | Result |
| --- | --- |
| Check that LineNumber__c is populated and unique on OrderItem records, and a child line number has a parent line number | PASS, FAIL, or WARN |
| Check that RootItemId__c is populated on OrderItem records | PASS, FAIL, or WARN |
| Check that ParentItemId__c is populated on OrderItem records with a child LineNumber__c | PASS, FAIL, or WARN |
| Check that PricingLogData__c is populated on OrderItem records | PASS, FAIL, or WARN |
| Check that PricingVariableId__c is populated on OrderPriceAdjustment__c records | PASS, FAIL, or WARN |
| Check that exactly one active PricebookEntry exists for the OrderItem Product2Id, the Order Pricebook2Id, and CurrencyIsoCode. CurrencyIsoCode is matched only when the Order has that field and a value. `WARN` when the Order has no Pricebook2Id | PASS, FAIL, or WARN |

### Quote, when --cart-id is a Quote

| Validation | Result |
| --- | --- |
| Check that PriceListId__c on the Quote references an active PriceList__c. A blank PriceListId__c fails | PASS, FAIL, or WARN |
| Count QuoteLineItem records and the attributes on each record from AttributeSelectedValues__c, or from JSONAttribute__c when AttributeSelectedValues__c is blank. `WARN` when neither field exists or an attribute JSON is invalid | PASS, WARN, or ERROR |

### QuoteLineItem, when --cart-id is a Quote

| Validation | Result |
| --- | --- |
| Check that LineNumber__c is populated and unique on QuoteLineItem records, and a child line number has a parent line number | PASS, FAIL, or WARN |
| Check that RootItemId__c is populated on QuoteLineItem records with a child LineNumber__c | PASS, FAIL, or WARN |
| Check that ParentItemId__c is populated on QuoteLineItem records with a child LineNumber__c | PASS, FAIL, or WARN |
| Check that PricingLogData__c is populated on QuoteLineItem records | PASS, FAIL, or WARN |
| Check that exactly one active PricebookEntry exists for the QuoteLineItem Product2Id, the Quote Pricebook2Id, and CurrencyIsoCode. CurrencyIsoCode is matched only when the Quote has that field and a value. `WARN` when the Quote has no Pricebook2Id | PASS, FAIL, or WARN |
| Check that AssetReferenceId__c is populated on QuoteLineItem records. `WARN` when the field is not on QuoteLineItem | PASS, FAIL, or WARN |

### Opportunity, when --cart-id is an Opportunity

| Validation | Result |
| --- | --- |
| Check that PriceListId__c on the Opportunity references an active PriceList__c. A blank PriceListId__c fails | PASS, FAIL, or WARN |
| Count OpportunityLineItem records and the attributes on each record from AttributeSelectedValues__c, or from JSONAttribute__c when AttributeSelectedValues__c is blank. `WARN` when neither field exists or an attribute JSON is invalid | PASS, WARN, or ERROR |

### OpportunityLineItem, when --cart-id is an Opportunity

| Validation | Result |
| --- | --- |
| Check that LineNumber__c is populated and unique on OpportunityLineItem records, and a child line number has a parent line number | PASS, FAIL, or WARN |
| Check that RootItemId__c is populated on OpportunityLineItem records with a child LineNumber__c | PASS, FAIL, or WARN |
| Check that ParentItemId__c is populated on OpportunityLineItem records with a child LineNumber__c | PASS, FAIL, or WARN |
| Check that PricingLogData__c is skipped on OpportunityLineItem records. This row always reports `WARN` with the message "PricingLogData check skipped for this line-item object" | WARN |
| Check that exactly one active PricebookEntry exists for the OpportunityLineItem Product2Id, the Opportunity Pricebook2Id, and CurrencyIsoCode. CurrencyIsoCode is matched only when the Opportunity has that field and a value. `WARN` when the Opportunity has no Pricebook2Id | PASS, FAIL, or WARN |

### Asset

The rows below run for the root asset bundle linked to the cart line items. The section is omitted when that bundle has no Asset records. When `--cart-id` is an Order and the section is shown, the table also includes the OrderProductId__c mapping check.

| Validation | Result |
| --- | --- |
| Count line numbers and attributes in each Asset bundle from AttributeSelectedValues__c, or from JSONAttribute__c when AttributeSelectedValues__c is blank. A bundle is keyed by RootItemId__c, then AssetReferenceId__c, then Id. `WARN` when neither field exists or an attribute JSON is invalid | PASS, WARN, or ERROR |
| Check that LineNumber__c is populated and unique within each Asset bundle, and records created by Migration User use the 0001.0001 format | PASS, FAIL, or WARN |
| Check that ParentItemId__c is populated on Asset records with a child LineNumber__c | PASS, FAIL, or WARN |
| Check that Product2Id, RootItemId__c, AssetReferenceId__c, and PriceListId__c are populated on Asset records | PASS, FAIL, or WARN |
| Check that OrderProductId__c is populated on Asset records when Status is not Inactive, and Price is populated and Quantity is populated and not zero when ProvisioningStatus__c is Active | PASS, FAIL, or WARN |
| Check that each OrderItem has an Asset record with a matching OrderProductId__c when Order Status is Activated or Completed. The check passes with a skipped message for any other Order status | PASS, FAIL, or WARN |

## Catalog configuration checks

Command: `sf troubleshoot industries-cpq check-catalog`

The command prints one table per `####` group below. The `###` headings group those tables in this document only. The command does not print them. These checks never return `WARN`. A failed query returns `ERROR`.

### Check Product Integrity Issues

#### Check Product2 records

| Validation | Result |
| --- | --- |
| Check that ProductCode is unique on Product2 records. Records with a blank ProductCode are ignored | PASS, FAIL, or ERROR |
| Check that each assigned attribute code is present in JSONAttribute__c or AttributeMetadata__c. Only Product2 assignments are compared. A code is matched as a quoted string in the JSON. A product with both fields empty fails | PASS, FAIL, or ERROR |
| Check that AttributeMetadata__c on Product2 records is valid JSON. Blank values are skipped | PASS, FAIL, or ERROR |

#### Check ProductChildItem__c records

| Validation | Result |
| --- | --- |
| Check that ProductChildItem__c records that are not root items (IsRootProductChildItem__c is false) have ChildProductId__c populated | PASS, FAIL, or ERROR |
| Check that ChildProductId__c is active on ProductChildItem__c records when ParentProductId__c is active. Root items (IsRootProductChildItem__c is true) are ignored | PASS, FAIL, or ERROR |
| Check that a ProductChildItem__c parent with SpecificationType__c Service does not have a child with SpecificationType__c Product or Offer | PASS, FAIL, or ERROR |
| Check that ParentProductId__c and ChildProductId__c are populated on ProductChildItem__c records other than Root PCI (matched by Name) | PASS, FAIL, or ERROR |
| Check that each Product2 has a ProductChildItem__c named Root PCI, with ParentProductId__c set and ChildProductId__c blank. A product with no Root PCI, a Root PCI with a child, and a Root PCI with no parent all fail | PASS, FAIL, or ERROR |

### Check Attribute Integrity Issues

#### Check OverrideDefinition__c records

| Validation | Result |
| --- | --- |
| Check that ProductId__c and OverrideType__c are populated on OverrideDefinition__c records | PASS, FAIL, or ERROR |
| Check that at least one Overridden and Overriding pair is populated on OverrideDefinition__c records. The pairs are AttributeAssignmentCategory, AttributeAssignment, PriceListEntry, ProductChildItem, ProductRelationship, OfferPricingComponent, and PricingElement. Both sides of a pair must be populated | PASS, FAIL, or ERROR |

#### Check CompiledAttributeOverride__c records

| Validation | Result |
| --- | --- |
| Check that ProductId__c is populated on CompiledAttributeOverride__c records | PASS, FAIL, or ERROR |

#### Check AttributeAssignment__c records

| Validation | Result |
| --- | --- |
| Check that AttributeId__c, ObjectId__c, DisplaySequence__c, and AttributeDisplaySequence__c are populated on AttributeAssignment__c records | PASS, FAIL, or ERROR |
| Check that PicklistId__c and ValueDataType__c agree on AttributeAssignment__c records. A PicklistId__c with a ValueDataType__c that is not Picklist or Multi Picklist fails. A Picklist or Multi Picklist ValueDataType__c with no PicklistId__c also fails | PASS, FAIL, or ERROR |

### Check Rule Configuration Issues

#### Check ProductRelationship__c records

| Validation | Result |
| --- | --- |
| Check that RelationshipType__c is populated on ProductRelationship__c records, and that RelatedProductId__c and RelatedProductGroupKey__c are populated unless RelationshipType__c is Modify Attributes. A blank RelationshipType__c is not Modify Attributes, so it also requires both related fields | PASS, FAIL, or ERROR |
| Check that Product2Id__c and ProductGroupKey__c are populated on ProductRelationship__c records | PASS, FAIL, or ERROR |

#### Check EntityFilter__c records

| Validation | Result |
| --- | --- |
| Check that each EntityFilter__c record, active or inactive, has at least one EntityFilterCondition__c | PASS, FAIL, or ERROR |
| Check that FieldType__c and Type__c are populated on EntityFilterCondition__c records | PASS, FAIL, or ERROR |
| Check that FilterOnObjectName__c is populated on active EntityFilter__c records | PASS, FAIL, or ERROR |

### Check Promotion Integrity Issues

#### Check PromotionItem__c records

| Validation | Result |
| --- | --- |
| Check that ProductHierarchyPath__c is populated on PromotionItem__c records of an active promotion | PASS, FAIL, or ERROR |

### Check Price List Integrity Issues

#### Check PriceListEntry__c records

| Validation | Result |
| --- | --- |
| Check that PricingElementId__c is populated on active PriceListEntry__c records | PASS, FAIL, or ERROR |
| Check that DisplayText__c is populated on active PriceListEntry__c records | PASS, FAIL, or ERROR |

### Check Object Class Integrity Issues

#### Check ObjectFieldAttribute__c records

| Validation | Result |
| --- | --- |
| Check that FieldApiName__c or AttributeId__c is populated on ObjectFieldAttribute__c records. It fails only when both are blank | PASS, FAIL, or ERROR |

## Compiled cache checks

Command: `sf troubleshoot industries-cpq check-compiled-data`

Pass `--price-list-id` (15 or 18 characters) to check one price list. When that flag is omitted, the command queries every `PriceList__c` record and runs the price-list checks for each active one. Inactive price lists are listed and skipped. Each run still includes that price list's active child price lists, one level down.

The command prints one section per compile job, in the order the cart compile runs. Each step under that job has its own counts and, when ids are missing or excluded, those ids under the step. The terminal shows at most 100 of them, then `+ <count> more`. Configuration, Eligibility, Availability, and Attributes Configuration are one Rule__c step because they share Type__c compiledAdvancedRule. Rules, mappers, time plans, and time policies are org-wide and are printed on the first price list only. Compile Discounts is not in the cart step list, so discount ids are not reported, and Promotion records with the Discount record type are skipped without an excluded row. The compile settings for each price list (order-only, versioning, enhanced compile caching, and non-orderable products) are printed with it.

After the price lists, the command prints a section for compiled data that is not tied to a price list. It shows the snapshots, the selected snapshot, and the stale and unreadable cache keys. A stale cache key is a key whose newest hit comes from a snapshot older than the largest effective snapshot. An unreadable cache key is a key whose body could not be parsed as JSON. The command prints a warning when the largest snapshot is still Processing.

The compile family comes from the largest effective snapshot: `cartCompiledOfferHierarchy` means cart, and `compiledOfferHierarchy` means standard DC. When neither key is present, the family defaults to cart. Every check uses Active and Processing snapshots that are still effective. A payload is the overflow rows for the newest of those snapshots that has the cache key, joined in sequence order. `ApiResponse__c` is downloaded only for keys that already matched and whose ids live inside the JSON. Rows that exist only on an Aborted snapshot do not.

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
