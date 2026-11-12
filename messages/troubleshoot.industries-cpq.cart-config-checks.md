# summary

Diagnose CPQ asset, cart, and pricing configuration.

# description

Checks print in this order. Each check runs for the id you pass.

```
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
```

# examples

- List the asset, order, and quote checks:

  <%= config.bin %> <%= command.id %>

- Check an account, an order, and a quote cart:

  <%= config.bin %> <%= command.id %> --account-id 001000000000001 --order-id 801000000000001 --cart-id 0Q0000000000001 --target-org my-org

- Check an org whose CPQ package namespace is vlocity_cpq9:

  <%= config.bin %> <%= command.id %> --namespace vlocity_cpq9 --target-org my-org

# flags.account-id.summary

Account whose assets are checked for line numbers, hierarchy, references, originating order, price, quantity, inventory accounts, and a missing price list.

# flags.order-id.summary

Order whose assetization, source fulfilment links, line numbers, root items, pricing log data, and price adjustments are checked.

# flags.quote-id.summary

Quote whose line-item asset references are checked.

# flags.cart-id.summary

Quote cart whose line numbers, root items, and active price book entries are checked.

# flags.record-id.summary

Order, quote, or opportunity whose line numbers, root items, pricing log data, and price book entries are checked.

# flags.record-type.summary

Parent type when it cannot be inferred from the record id prefix. Values are order, quote, or opportunity.

# flags.namespace.summary

Package namespace for CPQ custom objects and fields. Defaults to vlocity_cmt. Accepts --namespace or -ns.

# results.header

Industries CPQ cart configuration checks for %s.

# results.status

Status

# results.summary

Summary
