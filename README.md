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

Runs validation checks on Cart, Cart line items and associated Assets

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
                             vlocity_cmt is used (Optional).

GLOBAL FLAGS
  --flags-dir=<value>  Import flag values from a directory.
  --json               Format output as json.

DESCRIPTION
  Runs validation checks on Cart, Cart line items and associated Assets

  A failing validation also shows Severity, Possible Impact, and Remediation. Result is PASS, FAIL, or TOOL_ERROR.
  --cart-id is an Order, Quote, or Opportunity id. The id prefix selects that record's checks. Asset checks use the root
  asset bundle linked from the cart line items, not every asset on the account.

  The output is generated as an HTML report in the current directory, named like
  `check-cart_report_<dd-mm-yyyy-hh-mm-ss>.html`, with every affected id listed. The terminal prints only the status,
  the summary, and the report path.

EXAMPLES
  Check an order cart:

    $ sf troubleshoot industries-cpq check-cart --cart-id 801000000000001 --target-org my-org

  Check a quote cart:

    $ sf troubleshoot industries-cpq check-cart --cart-id 0Q0000000000001 --target-org my-org

  Check an opportunity cart:

    $ sf troubleshoot industries-cpq check-cart --cart-id 006000000000001 --target-org my-org
```

_See code: [src/commands/troubleshoot/industries-cpq/check-cart.ts](https://github.com/salesforcecli/plugin-troubleshoot/blob/v1.0.9/src/commands/troubleshoot/industries-cpq/check-cart.ts)_

## `sf troubleshoot industries-cpq check-catalog`

Runs validation checks on EPC Catalog related to Product Hierarchy, Rules, Pricing

```
USAGE
  $ sf troubleshoot industries-cpq check-catalog -o <value> [--json] [--flags-dir <value>] [--api-version <value>]
  [--namespace <value>]

FLAGS
  -o, --target-org=<value>   (required) Username or alias of the target org. Not required if the `target-org`
                             configuration variable is already set.
      --api-version=<value>  Override the api version used for api requests made by this command
      --namespace=<value>    [default: vlocity_cmt] Package namespace for CPQ custom objects and fields. When omitted,
                             vlocity_cmt is used (Optional).

GLOBAL FLAGS
  --flags-dir=<value>  Import flag values from a directory.
  --json               Format output as json.

DESCRIPTION
  Runs validation checks on EPC Catalog related to Product Hierarchy, Rules, Pricing

  The output is generated as an HTML report in the current directory, named like
  `check-catalog_report_<dd-mm-yyyy-hh-mm-ss>.html`, with every affected id listed. The terminal prints only the status,
  the summary, and the report path.

EXAMPLES
  Run the catalog checks:

    $ sf troubleshoot industries-cpq check-catalog --target-org my-org
```

_See code: [src/commands/troubleshoot/industries-cpq/check-catalog.ts](https://github.com/salesforcecli/plugin-troubleshoot/blob/v1.0.9/src/commands/troubleshoot/industries-cpq/check-catalog.ts)_

## `sf troubleshoot industries-cpq check-compiled-data`

Compares CPQ Catalog records with compiled CachedAPIResponse__c data and identifies missing records in the Compiled data.

```
USAGE
  $ sf troubleshoot industries-cpq check-compiled-data -o <value> [--json] [--flags-dir <value>] [--price-list-id <value>] [--api-version <value>]
    [--namespace <value>]

FLAGS
  -o, --target-org=<value>     (required) Username or alias of the target org. Not required if the `target-org`
                               configuration variable is already set.
      --api-version=<value>    Override the api version used for api requests made by this command
      --namespace=<value>      [default: vlocity_cmt] Package namespace for CPQ custom objects and fields. When omitted,
                               vlocity_cmt is used (Optional).
      --price-list-id=<value>  Price list whose compiled offer, price, promotion, and context-rule data is checked.
                               Child price lists that are active are included. When omitted, every price list in the org
                               is checked.

GLOBAL FLAGS
  --flags-dir=<value>  Import flag values from a directory.
  --json               Format output as json.

DESCRIPTION
  Compares CPQ Catalog records with compiled CachedAPIResponse__c data and identifies missing records in the Compiled
  data.

  When --price-list-id is omitted, every PriceList__c record in the org is checked. Each price list is validated on its
  own, including its active child price lists.

  The output is generated as an HTML report in the current directory, named like
  `check-compiled-data_report_<dd-mm-yyyy-hh-mm-ss>.html`. The terminal prints only the status, the summary, and the
  report path.

EXAMPLES
  Compare compiled cache rows for a price list:

    $ sf troubleshoot industries-cpq check-compiled-data --price-list-id a3Hxx0000004C93EAE --target-org my-org

  Compare compiled cache rows for every price list in the org:

    $ sf troubleshoot industries-cpq check-compiled-data --target-org my-org
```

_See code: [src/commands/troubleshoot/industries-cpq/check-compiled-data.ts](https://github.com/salesforcecli/plugin-troubleshoot/blob/v1.0.9/src/commands/troubleshoot/industries-cpq/check-compiled-data.ts)_
<!-- commandsstop -->
