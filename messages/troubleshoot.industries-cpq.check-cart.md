# summary

Diagnose CPQ asset, cart, and pricing configuration.

# description

Each object prints as one table with Validation and Result columns. Result is PASS, FAIL, or WARN. --cart-id is an Order, Quote, or Opportunity id. The id prefix selects that record's checks. Asset checks use the root asset bundle linked from the cart line items, not every asset on the account. For every validation, see https://github.com/salesforcecli/plugin-troubleshoot/blob/main/VALIDATIONS.md.

The terminal lists at most 100 ids or related lines for each check, then + <count> more. Every failure id from the run is written to `check-cart_fail-ids_<dd-mm-yyyy-hh-mm-ss>.txt` in the directory passed with --output-dir. When the flag is omitted, no file is written.

# examples

- Check an order cart:

  <%= config.bin %> <%= command.id %> --cart-id 801000000000001 --target-org my-org

- Check a quote cart:

  <%= config.bin %> <%= command.id %> --cart-id 0Q0000000000001 --target-org my-org

- Check an opportunity cart:

  <%= config.bin %> <%= command.id %> --cart-id 006000000000001 --target-org my-org

- Check an order cart and write the failure ids to a directory:

  <%= config.bin %> <%= command.id %> --cart-id 801000000000001 --output-dir ./reports --target-org my-org

- Check an order cart in an org that uses an explicit CPQ package namespace:

  <%= config.bin %> <%= command.id %> --cart-id 801000000000001 --namespace vlocity_cmt --target-org my-org

# flags.cart-id.summary

Order (801), Quote (0Q0), or Opportunity (006) cart. The prefix selects the record checks. Asset checks use the root asset bundle linked from the cart line items.

# results.header

Industries CPQ cart configuration checks for %s.

# scope.base

cart and line item checks

# scope.asset

cart, line item and asset checks

# error.UnknownCartPrefix

Unable to infer the cart type from the id %s.

# error.UnknownCartPrefix.actions

- Pass an Order (801), Quote (0Q0), or Opportunity (006) id with --cart-id.
