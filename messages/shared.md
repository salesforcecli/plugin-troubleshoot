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

# error.BulkClauseUnsupported

Bulk API 2.0 does not run queries that use %s.

# error.BulkClauseUnsupported.actions

- Rewrite the check so it reads the records and does that step in code.

# error.BulkResultFailed

A bulk query result could not be processed.

# error.BulkResultFailed.actions

- Run the command again. If the failure repeats, check that the org's CPQ objects and fields are readable by the running user.

# flags.namespace.summary

Package namespace for CPQ custom objects and fields. When omitted, vlocity_cmt is used.

# flags.output-dir.summary

Existing directory where the file of failure ids is written. When omitted, no file is written.

# results.status

Status

# results.summary

Summary

# results.failIds

Failure ids were written to %s

# results.noChecks

No checks ran.

# results.pass

PASS

# results.warn

WARN

# results.fail

FAIL

# results.error

ERROR

# summary.errored

%s check(s) could not run in %s

# summary.failed

Found %s issue(s) in %s

# summary.passed

All %s passed

# summary.none

No %s ran

# table.validation

Validation

# table.result

Result

# results.moreLines

%s more
