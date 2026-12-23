# summary

Runs validation checks on EPC Catalog related to Product Hierarchy, Rules, Pricing

# description

The output is generated as an HTML report in the current directory, named like `check-catalog_report_<dd-mm-yyyy-hh-mm-ss>.html`, with every affected id listed. The terminal prints only the status, the summary, and the report path.

# examples

- Run the catalog checks:

  <%= config.bin %> <%= command.id %> --target-org my-org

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

