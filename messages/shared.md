# error.InvalidNamespace

The namespace "%s" is not valid.

# error.InvalidNamespace.actions

- Pass a package namespace without a trailing "\_\_", such as %s, using --namespace.

# error.CartNotFound

No %s record was found for the id %s.

# error.CartNotFound.actions

- Confirm the id belongs to the org passed with --target-org.

# error.PriceListNotFound

Price list %s was not found.

# error.PriceListNotFound.actions

- Confirm the id belongs to the org passed with --target-org, or omit --price-list-id to check every price list.

# error.UnknownValidation

Internal error: the validation id %s is not registered. This is a bug in the plugin.

# error.UnknownValidation.actions

- Report this problem at https://github.com/salesforcecli/plugin-troubleshoot/issues and include the command you ran and the validation id above.

# error.BulkClauseUnsupported

Bulk API 2.0 does not run queries that use %s.

# error.BulkClauseUnsupported.actions

- Rewrite the check so it reads the records and does that step in code.

# error.BulkResultFailed

A bulk query result could not be processed.

# error.BulkResultFailed.actions

- Run the command again. If the failure repeats, check that the org's CPQ objects and fields are readable by the running user.

# flags.namespace.summary

Package namespace for CPQ custom objects and fields. When omitted, vlocity_cmt is used (Optional).

# results.status

Status

# results.summary

Summary

# results.reportFile

Report written to %s

# results.pass

PASS

# results.fail

FAIL

# results.error

TOOL_ERROR

# summary.errored

%s check(s) could not run in %s

# summary.failed

Found %s issue(s) in %s

# summary.passed

All %s passed

# summary.none

No %s ran
