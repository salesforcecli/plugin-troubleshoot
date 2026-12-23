# summary

Diagnose CPQ product, attribute, and rule configuration.

# description

Runs every catalog validation against the whole org. Each validation group is a table in the HTML report with Validation and Result columns, plus Severity, Possible Impact, and Remediation for a failing validation. Result is PASS, FAIL, or TOOL_ERROR. For every validation, see https://github.com/salesforcecli/plugin-troubleshoot/blob/main/VALIDATIONS.md.

The report is written to `check-catalog_report_<dd-mm-yyyy-hh-mm-ss>.html` in the current directory, with every affected id listed. The terminal prints only the status, the summary, and the report path.

# examples

- Run the catalog checks:

  <%= config.bin %> <%= command.id %> --target-org my-org

- Run the catalog checks in an org that uses an explicit CPQ package namespace:

  <%= config.bin %> <%= command.id %> --namespace vlocity_cmt --target-org my-org

# results.header

Industries CPQ: Check Catalog

# report.title

Industries CPQ: Check Catalog Report

# scope

catalog configuration checks

# check.product2.group

Check Product2 records

# check.product-child-item.group

Check ProductChildItem__c records

# check.override-definition.group

Check OverrideDefinition__c records

# check.compiled-attribute-override.group

Check CompiledAttributeOverride__c records

# check.attribute-assignment.group

Check AttributeAssignment__c records

# check.product-relationship.group

Check ProductRelationship__c records

# check.entity-filter.group

Check EntityFilter__c records

# check.promotion-item.group

Check PromotionItem__c records

# check.price-list-entry.group

Check PriceListEntry__c records

# check.object-field-attribute.group

Check ObjectFieldAttribute__c records

