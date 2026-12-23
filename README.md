[![NPM](https://img.shields.io/npm/v/@salesforce/plugin-troubleshoot.png?label=@salesforce/plugin-troubleshoot)](https://www.npmjs.com/package/@salesforce/plugin-troubleshoot) [![Downloads/week](https://img.shields.io/npm/dw/@salesforce/plugin-troubleshoot.png)](https://npmjs.org/package/@salesforce/plugin-troubleshoot) [![License](https://img.shields.io/badge/License-Apache--2.0-blue.png)](https://opensource.org/license/apache-2-0)

# plugin-troubleshoot

`troubleshoot` commands for Salesforce CLI.

This plugin is in beta and is not yet bundled with the [Salesforce CLI](https://developer.salesforce.com/tools/sfdxcli). For more information
on the CLI, read
the [getting started guide](https://developer.salesforce.com/docs/atlas.en-us.sfdx_setup.meta/sfdx_setup/sfdx_setup_intro.htm).

Install the plugin with the command below. You can install a specific version or tag if needed.

## Install

```bash
sf plugins install @salesforce/plugin-troubleshoot@latest
```

## Issues

Please report any issues at https://github.com/salesforcecli/plugin-troubleshoot/issues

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

To try the commands from your checkout, run using the local `./bin/dev.js` or `./bin/dev.cmd` file.

```bash
# Run using local run file.
./bin/dev.js troubleshoot industries-cpq check-catalog --help
```

There should be no differences when running via the Salesforce CLI or using the local run file. However, it can be useful to link the plugin to the `sf` CLI to do some additional testing or run your commands from anywhere on your machine.

```bash
# Link this plugin to the sf cli
sf plugins link .
# To verify
sf plugins
```

## Commands

The validations for these commands are in [VALIDATIONS.md](VALIDATIONS.md).

<!-- commands -->
* [`sf troubleshoot industries-cpq check-cart`](#sf-troubleshoot-industries-cpq-check-cart)
* [`sf troubleshoot industries-cpq check-catalog`](#sf-troubleshoot-industries-cpq-check-catalog)
* [`sf troubleshoot industries-cpq check-compiled-data`](#sf-troubleshoot-industries-cpq-check-compiled-data)

## `sf troubleshoot industries-cpq check-cart`

Diagnose CPQ asset, cart, and pricing configuration.

```
USAGE
  $ sf troubleshoot industries-cpq check-cart --cart-id <value> -o <value> [--json] [--flags-dir <value>] [--api-version <value>]
    [--namespace <value>]

FLAGS
  -o, --target-org=<value>   (required) Username or alias of the target org. Not required if the `target-org`
                             configuration variable is already set.
      --api-version=<value>  Override the api version used for api requests made by this command
      --cart-id=<value>      (required) Order (801), Quote (0Q0), or Opportunity (006) cart. The prefix selects the
                             record checks. Asset checks use the root asset bundle linked from the cart line items.
      --namespace=<value>    [default: vlocity_cmt] Package namespace for CPQ custom objects and fields. When omitted,
                             vlocity_cmt is used.

GLOBAL FLAGS
  --flags-dir=<value>  Import flag values from a directory.
  --json               Format output as json.

DESCRIPTION
  Diagnose CPQ asset, cart, and pricing configuration.

  Results are written to an HTML report with one table per object, with Validation and Result columns. A failing
  validation also shows Severity, Possible Impact, and Remediation. Result is PASS, FAIL, or TOOL_ERROR. --cart-id is an
  Order, Quote, or Opportunity id. The id prefix selects that record's checks. Asset checks use the root asset bundle
  linked from the cart line items, not every asset on the account. For every validation, see
  https://github.com/salesforcecli/plugin-troubleshoot/blob/main/VALIDATIONS.md.

  The report is written to `check-cart_report_<dd-mm-yyyy-hh-mm-ss>.html` in the current directory, with every affected
  id listed. The terminal prints only the status, the summary, and the report path.

EXAMPLES
  Check an order cart:

    $ sf troubleshoot industries-cpq check-cart --cart-id 801000000000001 --target-org my-org

  Check a quote cart:

    $ sf troubleshoot industries-cpq check-cart --cart-id 0Q0000000000001 --target-org my-org

  Check an opportunity cart:

    $ sf troubleshoot industries-cpq check-cart --cart-id 006000000000001 --target-org my-org

  Check an order cart in an org that uses an explicit CPQ package namespace:

    $ sf troubleshoot industries-cpq check-cart --cart-id 801000000000001 --namespace vlocity_cmt --target-org \
      my-org
```

_See code: [src/commands/troubleshoot/industries-cpq/check-cart.ts](https://github.com/salesforcecli/plugin-troubleshoot/blob/1.0.9/src/commands/troubleshoot/industries-cpq/check-cart.ts)_

## `sf troubleshoot industries-cpq check-catalog`

Diagnose CPQ product, attribute, and rule configuration.

```
USAGE
  $ sf troubleshoot industries-cpq check-catalog -o <value> [--json] [--flags-dir <value>] [--api-version <value>]
  [--namespace <value>]

FLAGS
  -o, --target-org=<value>   (required) Username or alias of the target org. Not required if the `target-org`
                             configuration variable is already set.
      --api-version=<value>  Override the api version used for api requests made by this command
      --namespace=<value>    [default: vlocity_cmt] Package namespace for CPQ custom objects and fields. When omitted,
                             vlocity_cmt is used.

GLOBAL FLAGS
  --flags-dir=<value>  Import flag values from a directory.
  --json               Format output as json.

DESCRIPTION
  Diagnose CPQ product, attribute, and rule configuration.

  Runs every catalog validation against the whole org. Each validation group is a table in the HTML report with
  Validation and Result columns, plus Severity, Possible Impact, and Remediation for a failing validation. Result is
  PASS, FAIL, or TOOL_ERROR. For every validation, see
  https://github.com/salesforcecli/plugin-troubleshoot/blob/main/VALIDATIONS.md.

  The report is written to `check-catalog_report_<dd-mm-yyyy-hh-mm-ss>.html` in the current directory, with every
  affected id listed. The terminal prints only the status, the summary, and the report path.

EXAMPLES
  Run the catalog checks:

    $ sf troubleshoot industries-cpq check-catalog --target-org my-org

  Run the catalog checks in an org that uses an explicit CPQ package namespace:

    $ sf troubleshoot industries-cpq check-catalog --namespace vlocity_cmt --target-org my-org
```

_See code: [src/commands/troubleshoot/industries-cpq/check-catalog.ts](https://github.com/salesforcecli/plugin-troubleshoot/blob/1.0.9/src/commands/troubleshoot/industries-cpq/check-catalog.ts)_

## `sf troubleshoot industries-cpq check-compiled-data`

Compare CPQ source records with compiled CachedAPIResponse__c data.

```
USAGE
  $ sf troubleshoot industries-cpq check-compiled-data -o <value> [--json] [--flags-dir <value>] [--price-list-id <value>] [--api-version <value>]
    [--namespace <value>]

FLAGS
  -o, --target-org=<value>     (required) Username or alias of the target org. Not required if the `target-org`
                               configuration variable is already set.
      --api-version=<value>    Override the api version used for api requests made by this command
      --namespace=<value>      [default: vlocity_cmt] Package namespace for CPQ custom objects and fields. When omitted,
                               vlocity_cmt is used.
      --price-list-id=<value>  Price list whose compiled offer, price, promotion, and context-rule data is checked.
                               Child price lists that are active are included. When omitted, every price list in the org
                               is checked.

GLOBAL FLAGS
  --flags-dir=<value>  Import flag values from a directory.
  --json               Format output as json.

DESCRIPTION
  Compare CPQ source records with compiled CachedAPIResponse__c data.

  Runs bulk SOQL for the source entities and for compiled cache keys, then writes eligible, compiled, missing, and
  excluded counts to an HTML report in the current directory. The report also lists each validation that ran and the
  object it read. A missing line is an eligible id that is not on an effective Active or Processing snapshot. An
  excluded line is a record the compiler skips, with the reason.

  The compile family is cart when the largest snapshot has cartCompiledOfferHierarchy, and standard DC when it has
  compiledOfferHierarchy. Every check uses that snapshot set. Payloads are read from the newest snapshot that has the
  cache key, with overflow rows joined. ApiResponse__c is read only when the id is inside the JSON.

  The command reads CpqConfigurationSetup__c to decide which compile rules apply. Order-only is on when CPQNext is true
  and CPQNext1b is not. Versioning is on when Versioning is true and VersioningTestMode is not.
  IncludeNonOrderableInPCPCompilation defaults to true.

  When --price-list-id is omitted, every PriceList__c record in the org is checked. Each price list is validated on its
  own, including its active child price lists.

  The terminal shows only the status, a summary, and the report path. The report lists every missing id, excluded id,
  and cache key, with no cap. The report is also written when --json is used.

EXAMPLES
  Compare compiled cache rows for every price list in the org:

    $ sf troubleshoot industries-cpq check-compiled-data --target-org my-org

  Compare compiled cache rows for a price list:

    $ sf troubleshoot industries-cpq check-compiled-data --price-list-id a3Hxx0000004C93EAE --target-org my-org

  Compare compiled cache rows in an org that uses an explicit CPQ package namespace:

    $ sf troubleshoot industries-cpq check-compiled-data --namespace vlocity_cmt --target-org my-org
```

_See code: [src/commands/troubleshoot/industries-cpq/check-compiled-data.ts](https://github.com/salesforcecli/plugin-troubleshoot/blob/1.0.9/src/commands/troubleshoot/industries-cpq/check-compiled-data.ts)_
<!-- commandsstop -->
