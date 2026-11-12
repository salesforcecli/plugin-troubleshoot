**NOTE: This template for sf plugins is not yet official. Please consult with the Platform CLI team before using this template.**

# plugin-troubleshoot

[![NPM](https://img.shields.io/npm/v/@salesforce/plugin-troubleshoot.svg?label=@salesforce/plugin-troubleshoot)](https://www.npmjs.com/package/@salesforce/plugin-troubleshoot) [![Downloads/week](https://img.shields.io/npm/dw/@salesforce/plugin-troubleshoot.svg)](https://npmjs.org/package/@salesforce/plugin-troubleshoot) [![License](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](https://opensource.org/license/apache-2-0)

## Using the template

This repository provides a template for creating a plugin for the Salesforce CLI. To convert this template to a working plugin:

1. Please get in touch with the Platform CLI team. We want to help you develop your plugin.
2. Generate your plugin:

   ```
   sf plugins install dev
   sf dev generate plugin

   git init -b main
   git add . && git commit -m "chore: initial commit"
   ```

3. Create your plugin's repo in the salesforcecli github org
4. When you're ready, replace the contents of this README with the information you want.

## Learn about `sf` plugins

Salesforce CLI plugins are based on the [oclif plugin framework](https://oclif.io/docs/introduction). Read the [plugin developer guide](https://developer.salesforce.com/docs/atlas.en-us.sfdx_cli_plugins.meta/sfdx_cli_plugins/cli_plugins_architecture_sf_cli.htm) to learn about Salesforce CLI plugin development.

This repository contains a lot of additional scripts and tools to help with general Salesforce node development and enforce coding standards. You should familiarize yourself with some of the [node developer packages](#tooling) used by Salesforce. There is also a default circleci config using the [release management orb](https://github.com/forcedotcom/npm-release-management-orb) standards.

Additionally, there are some additional tests that the Salesforce CLI will enforce if this plugin is ever bundled with the CLI. These test are included by default under the `posttest` script and it is required to keep these tests active in your plugin if you plan to have it bundled.

### Tooling

- [@salesforce/core](https://github.com/forcedotcom/sfdx-core)
- [@salesforce/kit](https://github.com/forcedotcom/kit)
- [@salesforce/sf-plugins-core](https://github.com/salesforcecli/sf-plugins-core)
- [@salesforce/ts-types](https://github.com/forcedotcom/ts-types)
- [@salesforce/ts-sinon](https://github.com/forcedotcom/ts-sinon)
- [@salesforce/dev-config](https://github.com/forcedotcom/dev-config)
- [@salesforce/dev-scripts](https://github.com/forcedotcom/dev-scripts)

# Everything past here is only a suggestion as to what should be in your specific plugin's description

This plugin is bundled with the [Salesforce CLI](https://developer.salesforce.com/tools/sfdxcli). For more information on the CLI, read the [getting started guide](https://developer.salesforce.com/docs/atlas.en-us.sfdx_setup.meta/sfdx_setup/sfdx_setup_intro.htm).

We always recommend using the latest version of these commands bundled with the CLI, however, you can install a specific version or tag if needed.

## Install

```bash
sf plugins install @salesforce/plugin-troubleshoot@x.y.z
```

## Issues

Please report any issues at https://github.com/forcedotcom/cli/issues

## Contributing

If you're interested in contributing, take a look at the [CONTRIBUTING](CONTRIBUTING.md) guide.

### Build

To build the plugin locally, make sure to have yarn installed and run the following commands:

```bash
# Clone the repository
git clone git@github.com:salesforcecli/plugin-troubleshoot

# Install the dependencies and compile
yarn && yarn build
```

To use your plugin, run using the local `./bin/dev.js` or `./bin/dev.cmd` file.

```bash
# Run using local run file.
./bin/dev.js troubleshoot industries-cpq catalog-config-checks --help
```

There should be no differences when running via the Salesforce CLI or using the local run file. However, it can be useful to link the plugin to do some additional testing or run your commands from anywhere on your machine.

```bash
# Link your plugin to the sf cli
sf plugins link .
# To verify
sf plugins
```

## Commands

<!-- commands -->

- [`sf troubleshoot industries-cpq cart-config-checks`](#sf-troubleshoot-industries-cpq-cart-config-checks)
- [`sf troubleshoot industries-cpq catalog-config-checks`](#sf-troubleshoot-industries-cpq-catalog-config-checks)

## `sf troubleshoot industries-cpq cart-config-checks`

Diagnose CPQ asset, cart, and pricing configuration.

```
USAGE
  $ sf troubleshoot industries-cpq cart-config-checks -o <value> [--json] [--flags-dir <value>] [-a <value>] [-i <value>] [-q <value>] [-c <value>]
    [-r <value>] [-t order|quote|opportunity] [--namespace <value>]

FLAGS
  -a, --account-id=<value>    Account whose assets are checked for line numbers, hierarchy, references, originating
                              order, price, quantity, inventory accounts, and a missing price list.
  -c, --cart-id=<value>       Quote cart whose line numbers, root items, and active price book entries are checked.
  -i, --order-id=<value>      Order whose assetization, source fulfilment links, line numbers, root items, pricing log
                              data, and price adjustments are checked.
  -o, --target-org=<value>    (required) Username or alias of the target org. Not required if the `target-org`
                              configuration variable is already set.
  -q, --quote-id=<value>      Quote whose line-item asset references are checked.
  -r, --record-id=<value>     Order, quote, or opportunity whose line numbers, root items, pricing log data, and price
                              book entries are checked.
  -t, --record-type=<option>  Parent type when it cannot be inferred from the record id prefix. Values are order, quote,
                              or opportunity.
                              <options: order|quote|opportunity>
      --namespace=<value>     [default: vlocity_cmt] Package namespace for CPQ custom objects and fields. Defaults to
                              vlocity_cmt. Accepts --namespace or -ns.

GLOBAL FLAGS
  --flags-dir=<value>  Import flag values from a directory.
  --json               Format output as json.

DESCRIPTION
  Diagnose CPQ asset, cart, and pricing configuration.

  Checks print in this order. Each check runs for the id you pass.

  1. Check Asset records, for --account-id
      1.1. Check Asset records for LineNumber__c
          1.1.1. Check Asset records that LineNumber__c is unique
          1.1.2. Check Asset records that LineNumber__c is populated
          1.1.3. Check Asset records created by Migration User that LineNumber__c is blank or not in 0001.0001 format
      1.2. Check Asset records for ParentItemId__c and RootItemId__c
          1.2.1. Check Asset records with a child LineNumber__c that ParentItemId__c is populated
          1.2.2. Check Asset records that RootItemId__c is populated when ParentItemId__c is populated
      1.3. Check Asset records for Product2Id, RootItemId__c, AssetReferenceId__c, and LineNumber__c
          1.3.1. Check Asset records that Product2Id, RootItemId__c, AssetReferenceId__c, and LineNumber__c are populated
      1.4. Check Asset records for OrderProductId__c
          1.4.1. Check Asset records that OrderProductId__c is populated when Status is not Inactive
      1.5. Check Asset records for Price, Quantity, and ProvisioningStatus__c
          1.5.1. Check Asset records that Price and Quantity are populated when ProvisioningStatus__c is Active
      1.6. Check InventoryItem__c records for ServiceAccountId__c and BillingAccountId__c, and InventoryItemDecompositionRelationship__c records for AccountId__c
          1.6.1. Check InventoryItem__c records that ServiceAccountId__c and BillingAccountId__c match the Asset with the same AssetReferenceId__c
          1.6.2. Check InventoryItemDecompositionRelationship__c records that InventoryItemId__r.AccountId__c matches SourceAssetId__r.AccountId
      1.7. Check Asset records for PriceListId__c
          1.7.1. Check Asset records that PriceListId__c is populated
  2. Check Order records, for --order-id or an order --record-id
      2.1. Check OrderItem records for LineNumber__c
          2.1.1. Check OrderItem records that LineNumber__c is populated and unique, and a child line number has a parent line number
      2.2. Check OrderItem records for RootItemId__c
          2.2.1. Check OrderItem records with a child LineNumber__c that RootItemId__c is populated
          2.2.2. Check OrderItem records that RootItemId__c is populated
      2.3. Check OrderItem records for PricingLogData__c and PricebookEntry, and OrderPriceAdjustment__c records for PricingVariableId__c
          2.3.1. Check OrderItem records that PricingLogData__c is populated
          2.3.2. Check PricebookEntry records that an active entry exists for the OrderItem Product2Id, the Order Pricebook2Id, and CurrencyIsoCode
          2.3.3. Check PricebookEntry records that only one active entry exists for the OrderItem Product2Id, the Order Pricebook2Id, and CurrencyIsoCode
          2.3.4. Check OrderPriceAdjustment__c records that PricingVariableId__c is populated
      2.4. Check OrderItem records for SourceFulfilmentRequestLineId__c
          2.4.1. Check OrderItem records that SourceFulfilmentRequestLineId__c is populated
      2.5. Check Asset records for OrderItemId__c
          2.5.1. Check Asset records that OrderItemId__c matches each OrderItem when Order Status is Activated or Completed
  3. Check Quote records
      3.1. Check QuoteLineItem records for LineNumber__c, for --cart-id or a quote --record-id
          3.1.1. Check QuoteLineItem records that LineNumber__c is populated and unique, and a child line number has a parent line number
      3.2. Check QuoteLineItem records for RootItemId__c, for --cart-id or a quote --record-id
          3.2.1. Check QuoteLineItem records with a child LineNumber__c that RootItemId__c is populated
      3.3. Check QuoteLineItem records for PricingLogData__c and PricebookEntry, for --cart-id or a quote --record-id
          3.3.1. Check QuoteLineItem records that PricingLogData__c is populated
          3.3.2. Check PricebookEntry records that an active entry exists for the QuoteLineItem Product2Id, the Quote Pricebook2Id, and CurrencyIsoCode
          3.3.3. Check PricebookEntry records that only one active entry exists for the QuoteLineItem Product2Id, the Quote Pricebook2Id, and CurrencyIsoCode
      3.4. Check QuoteLineItem records for AssetReferenceId__c, for --quote-id
          3.4.1. Check QuoteLineItem records that AssetReferenceId__c is populated
  4. Check Opportunity records, only when --record-id is an opportunity
      4.1. Check OpportunityLineItem records for LineNumber__c
          4.1.1. Check OpportunityLineItem records that LineNumber__c is populated and unique, and a child line number has a parent line number
      4.2. Check OpportunityLineItem records for RootItemId__c
          4.2.1. Check OpportunityLineItem records with a child LineNumber__c that RootItemId__c is populated
      4.3. Check OpportunityLineItem records for PricingLogData__c and PricebookEntry
          4.3.1. Check OpportunityLineItem records that PricingLogData__c is skipped
          4.3.2. Check PricebookEntry records that an active entry exists for the OpportunityLineItem Product2Id, the Opportunity Pricebook2Id, and CurrencyIsoCode
          4.3.3. Check PricebookEntry records that only one active entry exists for the OpportunityLineItem Product2Id, the Opportunity Pricebook2Id, and CurrencyIsoCode

EXAMPLES
  List the asset, order, and quote checks:

    $ sf troubleshoot industries-cpq cart-config-checks

  Check an account, an order, and a quote cart:

    $ sf troubleshoot industries-cpq cart-config-checks --account-id 001000000000001 --order-id 801000000000001 \
      --cart-id 0Q0000000000001 --target-org my-org

  Check an org whose CPQ package namespace is vlocity_cpq9:

    $ sf troubleshoot industries-cpq cart-config-checks --namespace vlocity_cpq9 --target-org my-org
```

_See code: [src/commands/troubleshoot/industries-cpq/cart-config-checks.ts](https://github.com/salesforcecli/plugin-troubleshoot/blob/v1.0.0/src/commands/troubleshoot/industries-cpq/cart-config-checks.ts)_

## `sf troubleshoot industries-cpq catalog-config-checks`

Diagnose CPQ product, attribute, and rule configuration.

```
USAGE
  $ sf troubleshoot industries-cpq catalog-config-checks -o <value> [--json] [--flags-dir <value>] [-p <value>] [-a
  <value>] [-l <value>] [--namespace <value>]

FLAGS
  -a, --account-id=<value>     Account whose assets are checked for blank attribute selected values.
  -l, --price-list-id=<value>  Price list recorded on the diagnosis.
  -o, --target-org=<value>     (required) Username or alias of the target org. Not required if the `target-org`
                               configuration variable is already set.
  -p, --product-id=<value>     Product whose child items are checked.
      --namespace=<value>      [default: vlocity_cmt] Package namespace for CPQ custom objects and fields. Defaults to
                               vlocity_cmt. Accepts --namespace or -ns.

GLOBAL FLAGS
  --flags-dir=<value>  Import flag values from a directory.
  --json               Format output as json.

DESCRIPTION
  Diagnose CPQ product, attribute, and rule configuration.

  Checks print in this order:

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

EXAMPLES
  Run the org-wide catalog checks:

    $ sf troubleshoot industries-cpq catalog-config-checks

  Include one product and an account:

    $ sf troubleshoot industries-cpq catalog-config-checks --product-id 01t000000000001 --account-id 001000000000001 \
      --price-list-id a0K000000000001 --target-org my-org

  Check an org whose CPQ package namespace is vlocity_cpq9:

    $ sf troubleshoot industries-cpq catalog-config-checks -ns vlocity_cpq9 --target-org my-org
```

_See code: [src/commands/troubleshoot/industries-cpq/catalog-config-checks.ts](https://github.com/salesforcecli/plugin-troubleshoot/blob/v1.0.0/src/commands/troubleshoot/industries-cpq/catalog-config-checks.ts)_

<!-- commandsstop -->
