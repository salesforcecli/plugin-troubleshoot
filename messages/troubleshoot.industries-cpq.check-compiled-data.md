# summary

Compare CPQ source records with compiled CachedAPIResponse__c data.

# description

Runs bulk SOQL for the source entities and for compiled cache keys, then prints eligible, compiled, missing, and excluded counts. Each bulk job is listed first in a table: Validation says why that job ran, and Reads names the object or cache type. A missing line is an eligible id that is not on an effective Active or Processing snapshot. An excluded line is a record the compiler skips, with the reason.

The compile family is cart when the largest snapshot has cartCompiledOfferHierarchy, and standard DC when it has compiledOfferHierarchy. Every check uses that snapshot set. Payloads are read from the newest snapshot that has the cache key, with overflow rows joined. ApiResponse__c is read only when the id is inside the JSON.

The command reads CpqConfigurationSetup__c to decide which compile rules apply. Order-only is on when CPQNext is true and CPQNext1b is not. Versioning is on when Versioning is true and VersioningTestMode is not. IncludeNonOrderableInPCPCompilation defaults to true.

When --price-list-id is omitted, every PriceList__c record in the org is checked. Each price list is validated on its own, including its active child price lists.

The terminal lists at most 100 ids, keys, or related lines for each check, then + <count> more. Every failure id from the run is written to `check-compiled-data_fail-ids_<dd-mm-yyyy-hh-mm-ss>.txt` in the directory passed with --output-dir. When the flag is omitted, no file is written.

# examples

- Compare compiled cache rows for every price list in the org:

  <%= config.bin %> <%= command.id %> --target-org my-org

- Compare compiled cache rows for a price list:

  <%= config.bin %> <%= command.id %> --price-list-id a3Hxx0000004C93EAE --target-org my-org

- Compare compiled cache rows for a price list and write the failure ids to a directory:

  <%= config.bin %> <%= command.id %> --price-list-id a3Hxx0000004C93EAE --output-dir ./reports --target-org my-org

- Compare compiled cache rows in an org that uses an explicit CPQ package namespace:

  <%= config.bin %> <%= command.id %> --namespace vlocity_cmt --target-org my-org

# flags.price-list-id.summary

Price list whose compiled offer, price, promotion, and context-rule data is checked. Child price lists that are active are included. When omitted, every price list in the org is checked.

# results.queries

Bulk queries for this price list. Each row is one bulk job.

# results.header

Compiled data validation for PriceList %s

# results.priceListEntities

Compile jobs for this price list, in the order the compile runs. Each step under a job has its own counts, then any missing or excluded ids.

# results.orgHeader

Compiled data not tied to a price list

# results.noPriceLists

No price lists were found.

# results.snapshots

Configuration snapshots in scope

# results.noSnapshots

No Active or Processing configuration snapshot is effective right now.

# results.snapshotUsage

Cache keys are read from every effective Active or Processing snapshot. Each key uses the newest of those snapshots. A key only on an older snapshot is stale. A key only on an Aborted snapshot is missing.

# results.noSelectedSnapshot

Selected snapshot: none

# results.noneMissing

No source records are missing from the compiled cache.

# results.stale

Cache keys found on an older snapshot than the largest

# results.processingSnapshot

The largest configuration snapshot is still Processing, so a compile may be running.

# results.unreadable

Unreadable compiled payloads

# results.featureDefault

CpqConfigurationSetup__c could not be read. Order-only and versioning filters are off.

# results.priceListFailed

Could not check price list %s: %s

# results.inactivePriceLists

%s inactive price list(s) were not checked:

# results.listing

Listing price lists

# results.comparing

Comparing compiled cache for PriceList %s

# results.priceList

Price list: %s

# results.namespace

Namespace: %s

# results.compileFamily

Compile family: %s

# results.orderOnly

Order-only rules: %s

# results.versioning

Product versioning: %s

# results.enhancedCaching

Enhanced compile caching: %s

# results.nonOrderable

Non-orderable products in procedures: %s

# results.largestSnapshot

Largest snapshot: %s

# results.selectedSnapshot

Selected snapshot: %s

# results.selectedSnapshotDetail

Selected snapshot: %s (%s)

# results.none

none

# results.notFiltered

not filtered

# results.cacheType

Type__c: %s

# results.missingHeading

Missing

# results.excludedHeading

Excluded

# results.missingRule

Missing %s

# results.excludedRule

Excluded %s

# validation.list-price-lists

List every price list in the org

# failIds.staleCacheKey

Stale cache key

# failIds.unreadableCacheKey

Unreadable cache key

# table.reads

Reads

# table.snapshotId

Snapshot Id

# table.recordId

Record Id

# table.status

Status

# table.name

Name

# table.effectiveEnd

Effective End

# table.ruleType

Rule type

# table.eligible

Eligible

# table.compiled

Compiled

# table.missing

Missing

# table.excluded

Excluded

# table.snapshot

Snapshot

# validation.read-whether-order-only-rules-product-versioning

Read whether order-only rules, product versioning, and non-orderable procedures are enabled

# validation.load-active-and-processing-snapshots-that-are

Load Active and Processing snapshots that are still effective

# validation.list-compiled-cache-keys-on-those-snapshots

List compiled cache keys on those snapshots, without downloading payloads

# validation.load-active-configuration-eligibility-availability-and-attributes

Load active Configuration, Eligibility, Availability, and Attributes Configuration rules

# validation.read-the-compiled-eligibilityrules-availabilityrules-and-attribute

Read the compiled EligibilityRules, AvailabilityRules, and attribute-configuration bundles

# validation.load-product-relationships-referenced-by-configuration-rules

Load product relationships referenced by configuration rules

# validation.read-compiled-configuration-rules-for-the-relationship

Read compiled configuration rules for the relationship and filter ids inside the JSON

# validation.load-rule-filters-attached-to-configuration-rules

Load rule filters attached to configuration rules

# validation.read-the-compiled-product-group-key-map

Read the compiled product group key map

# validation.load-inactive-rules-of-those-four-types

Load inactive rules of those four types so they count as excluded

# validation.load-active-rules-whose-object-is-not

Load active rules whose object is not Order or OrderItem so they count as excluded

# validation.load-price-list-entries-on-this-price

Load price list entries on this price list and the products they sell

# validation.load-non-orderable-products-on-promotions-for

Load non-orderable products on promotions for this price list so the hierarchy can compile them

# validation.read-the-compiled-list-of-product-ids

Read the compiled list of product ids for each hierarchy root

# validation.read-the-hierarchy-json-when-the-compiled

Read the hierarchy JSON when the compiled product-id list is empty

# validation.read-compiled-price-json-and-look-for

Read compiled price JSON and look for price list entry ids

# validation.load-promotions-on-this-price-list

Load promotions on this price list

# validation.load-items-of-promotions-that-were-found

Load items of promotions that were found in the compiled cache

# validation.load-active-virtual-object-classes-that-can

Load active virtual object classes that can own context rules

# validation.load-context-rules-assigned-to-products-prices

Load context rules assigned to products, prices, promotions, and object classes

# validation.keep-the-assigned-context-rules-that-are

Keep the assigned context rules that are still active

# validation.read-compiled-context-rules-and-collect-dimension

Read compiled context rules and collect dimension ids from the JSON

# validation.read-the-compiled-contextdimensions-payload-and-look

Read the compiled contextDimensions payload and look for those dimension ids

# validation.find-procedures-used-by-an-attribute-configuration

Find procedures used by an attribute configuration rule so they are excluded

# validation.load-procedures-for-the-product-group-keys

Load procedures for the product group keys on this price list

# validation.read-the-compiled-procedure-map-and-match

Read the compiled procedure map and match procedure and filter ids

# validation.load-overrides-for-compiled-root-products-that

Load overrides for compiled root products that are not tied to a promotion

# validation.read-compiled-product-ids-for-roots-that

Read compiled product ids for roots that have overrides

# validation.read-hierarchy-json-to-confirm-the-overriding

Read hierarchy JSON to confirm the overriding child product is compiled

# validation.load-attribute-assignments-for-compiled-products

Load attribute assignments for compiled products

# validation.read-compiled-product-ids-for-products-whose

Read compiled product ids for products whose attributes are checked

# validation.read-hierarchy-json-and-look-for-each

Read hierarchy JSON and look for each attribute code

# validation.load-price-book-entries-for-compiled-products

Load price book entries for compiled products

# validation.read-the-compiled-price-book-entry-sequence

Read the compiled price book entry sequence, which lists the range keys

# validation.read-compiled-price-book-entry-ranges-and

Read compiled price book entry ranges and look for each price book entry id

# validation.load-object-maps-for-the-five-compile

Load object maps for the five compile mapper scenarios

# validation.load-product-group-keys-referenced-by-configuration

Load product group keys referenced by configuration rule actions

# validation.load-child-products-at-hierarchy-level

Load child products at hierarchy level %s

# validation.load-and-keep-active-effective

Load %s and keep the ones that are active and effective now
