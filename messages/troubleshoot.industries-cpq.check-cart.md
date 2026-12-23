# summary

Diagnose CPQ asset, cart, and pricing configuration.

# description

Results are written to an HTML report with one table per object, with Validation and Result columns. A failing validation also shows Severity, Possible Impact, and Remediation. Result is PASS, FAIL, or TOOL_ERROR. --cart-id is an Order, Quote, or Opportunity id. The id prefix selects that record's checks. Asset checks use the root asset bundle linked from the cart line items, not every asset on the account. For every validation, see https://github.com/salesforcecli/plugin-troubleshoot/blob/main/VALIDATIONS.md.

The report is written to `check-cart_report_<dd-mm-yyyy-hh-mm-ss>.html` in the current directory, with every affected id listed. The terminal prints only the status, the summary, and the report path.

# examples

- Check an order cart:

  <%= config.bin %> <%= command.id %> --cart-id 801000000000001 --target-org my-org

- Check a quote cart:

  <%= config.bin %> <%= command.id %> --cart-id 0Q0000000000001 --target-org my-org

- Check an opportunity cart:

  <%= config.bin %> <%= command.id %> --cart-id 006000000000001 --target-org my-org

- Check an order cart in an org that uses an explicit CPQ package namespace:

  <%= config.bin %> <%= command.id %> --cart-id 801000000000001 --namespace vlocity_cmt --target-org my-org

# flags.cart-id.summary

Order (801), Quote (0Q0), or Opportunity (006) cart. The prefix selects the record checks. Asset checks use the root asset bundle linked from the cart line items.

# results.header

Industries CPQ: Check Cart

# report.title

Industries CPQ: Check Cart Report

# check.cart.records

Check %s and %s records

# check.asset.records

Check Asset records

# scope.base

cart and line item checks

# scope.asset

cart, line item and asset checks

# error.UnknownCartPrefix

Unable to infer the cart type from the id %s.

# error.UnknownCartPrefix.actions

- Pass an Order (801), Quote (0Q0), or Opportunity (006) id with --cart-id.

# error.AssetBundleUnreadable

Unable to resolve the root asset bundle linked from the cart line items: %s

# error.AssetBundleUnreadable.actions

- Confirm the running user can read the cart line items and Asset records, then run the command again.
