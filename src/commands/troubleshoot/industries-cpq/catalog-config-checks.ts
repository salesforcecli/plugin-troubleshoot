/*
 * Copyright 2026, Salesforce, Inc.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { Messages } from '@salesforce/core';
import { DiagnosticResult, Finding } from '../../../types/diagnostic-results.js';
import { checkAssetAttributeSelectedValues } from '../../../utils/industries-cpq/asset-check.js';
import { checkAttributeAssignmentRecords } from '../../../utils/industries-cpq/attributeassignment-check.js';
import { checkEntityFilterRecords } from '../../../utils/industries-cpq/entityfilter-check.js';
import { checkObjectClassRecords } from '../../../utils/industries-cpq/objectclass-check.js';
import { checkObjectFieldAttributeRecords } from '../../../utils/industries-cpq/objectfieldattribute-check.js';
import { checkOverrideDefinitionRecords } from '../../../utils/industries-cpq/overridedefinition-check.js';
import { checkProduct2Records } from '../../../utils/industries-cpq/product2-check.js';
import { checkProductChildItemRecords } from '../../../utils/industries-cpq/productchilditem-check.js';
import {
  checkPriceListEntryDisplayText,
  checkPriceListEntryRecords,
} from '../../../utils/industries-cpq/pricelistentry-check.js';
import { checkProductRelationshipRecords } from '../../../utils/industries-cpq/productrelationship-check.js';
import { checkPromotionRecords } from '../../../utils/industries-cpq/promotion-check.js';
import {
  beginCatalogDisplay,
  CatalogPrinter,
  displayCatalogGroup,
  displayCatalogSummary,
  NumberedCheck,
  NumberedCheckItem,
  resultFrom,
} from '../../../utils/display-diagnostic.js';
import {
  cpqNamespaceFlag,
  DEFAULT_CPQ_NAMESPACE,
  normalizeNamespaceArgv,
  presentCpqNamespace,
  resolveCpqNamespace,
  withCpqNamespace,
} from '../../../utils/cpq-namespace.js';

function labeled(labels: string[], findings: Finding[]): NumberedCheckItem[] {
  return labels.map((label, index) => ({ label, finding: findings[index] }));
}

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages(
  '@salesforce/plugin-troubleshoot',
  'troubleshoot.industries-cpq.catalog-config-checks'
);

export default class IndustriesCpqCatalogConfigChecks extends SfCommand<DiagnosticResult> {
  public static readonly summary = messages.getMessage('summary');
  public static readonly description = messages.getMessage('description');
  public static readonly examples = messages.getMessages('examples');

  public static readonly flags = {
    'product-id': Flags.salesforceId({
      char: 'p',
      summary: messages.getMessage('flags.product-id.summary'),
      required: false,
      startsWith: '01t',
      length: 'both',
    }),
    'account-id': Flags.salesforceId({
      char: 'a',
      summary: messages.getMessage('flags.account-id.summary'),
      required: false,
      startsWith: '001',
      length: 'both',
    }),
    'price-list-id': Flags.salesforceId({
      char: 'l',
      summary: messages.getMessage('flags.price-list-id.summary'),
      required: false,
      startsWith: 'a0K',
      length: 'both',
    }),
    'target-org': Flags.requiredOrg(),
    namespace: cpqNamespaceFlag(messages.getMessage('flags.namespace.summary')),
  };

  private namespace = DEFAULT_CPQ_NAMESPACE;

  public async run(): Promise<DiagnosticResult> {
    normalizeNamespaceArgv(this.argv);
    const { flags } = await this.parse(IndustriesCpqCatalogConfigChecks);
    this.namespace = this.namespaceFrom(flags.namespace);
    const conn = withCpqNamespace(flags['target-org'].getConnection(), this.namespace);
    const productId = flags['product-id'];
    const accountId = flags['account-id'];
    const show = !this.jsonEnabled();
    const printer = this.catalogPrinter();
    if (show) {
      beginCatalogDisplay(printer, messages);
    }
    const productChecks = await this.showGroup(show, printer, 'Check Product Integrity Issues', 1, async () => [
      {
        label: 'Check Product2 records',
        items: labeled(
          [
            'Check Product2 records that ProductCode is unique',
            'Check Product2 records that JSONAttribute__c contains each assigned attribute code',
            'Check Product2 records that AttributeMetadata__c is valid JSON',
          ],
          await checkProduct2Records(conn)
        ),
      },
      {
        label: 'Check ProductChildItem__c records',
        items: labeled(
          [
            'Check ProductChildItem__c records that are not root items and have ChildProductId__c populated',
            'Check ProductChildItem__c records that ChildProductId__c is active when ParentProductId__c is active',
            'Check ProductChildItem__c records that a parent with SpecificationType__c Service does not have a child with SpecificationType__c Product or Offer',
            'Check ProductChildItem__c records other than Root PCI that ParentProductId__c and ChildProductId__c are populated',
            'Check Product2 records that a ProductChildItem__c named Root PCI exists for ParentProductId__c with ChildProductId__c blank',
          ],
          await checkProductChildItemRecords(productId, conn)
        ),
      },
    ]);
    const attributeChecks = await this.showGroup(show, printer, 'Check Attribute Integrity Issues', 2, async () => {
      const checks: NumberedCheck[] = [
        {
          label: 'Check OverrideDefinition__c records',
          items: labeled(
            [
              'Check OverrideDefinition__c records that ProductId__c or PromotionId__c is populated, and OverriddenProductChildItemId__c is populated when OverridingProductChildItemId__c is populated',
              'Check OverrideDefinition__c records that PromotionItemId__c and ProductId__c are populated',
              'Check OverrideDefinition__c records that OverrideType__c is populated, and a Product Child Item override has OverriddenProductChildItemId__c and OverridingProductChildItemId__c',
            ],
            await checkOverrideDefinitionRecords(conn)
          ),
        },
        {
          label: 'Check AttributeAssignment__c records',
          items: labeled(
            [
              'Check AttributeAssignment__c records that AttributeId__c, ObjectId__c, and DisplaySequence__c are populated',
              'Check AttributeAssignment__c records that AttributeDisplaySequence__c is populated',
              'Check AttributeAssignment__c records with ValueDataType__c Picklist or Multi Picklist that PicklistId__c is populated',
            ],
            await checkAttributeAssignmentRecords(conn)
          ),
        },
      ];
      if (accountId) {
        checks.push({
          label: 'Check Asset records for AttributeSelectedValues__c, when --account-id is passed',
          items: labeled(
            ['Check Asset records that AttributeSelectedValues__c is populated'],
            [await checkAssetAttributeSelectedValues(accountId, conn)]
          ),
        });
      }
      return checks;
    });
    const ruleChecks = await this.showGroup(show, printer, 'Check Rule Configuration Issues', 3, async () => [
      {
        label: 'Check ProductRelationship__c records',
        items: labeled(
          [
            'Check ProductRelationship__c records that Product2Id__c and RelatedProductId__c are populated',
            'Check ProductRelationship__c records that SellingEndDate__c on the active product and related product is not in the past',
          ],
          await checkProductRelationshipRecords(conn)
        ),
      },
      {
        label: 'Check EntityFilter__c records',
        items: labeled(
          [
            'Check EntityFilter__c records that at least one EntityFilterCondition__c exists',
            'Check EntityFilter__c records that AttributesMetadataFieldName__c and AttributeLookupFieldName__c are populated',
            'Check EntityFilterCondition__c records with Type__c Field that FieldType__c is populated',
            'Check active EntityFilter__c records that FilterOnObjectName__c is populated',
            'Check active ProductConfigurationProcedure__c records that EntityFilterId__c is populated',
          ],
          await checkEntityFilterRecords(conn)
        ),
      },
    ]);
    const promotionChecks = await this.showGroup(show, printer, 'Check Promotion Integrity Issues', 4, async () => [
      {
        label: 'Check PromotionItem__c records',
        items: labeled(
          ['Check PromotionItem__c records of an active promotion that ProductHierarchyPath__c is populated'],
          [await checkPromotionRecords(conn)]
        ),
      },
    ]);
    const priceListEntryChecks = await this.showGroup(
      show,
      printer,
      'Check Price List Integrity Issues',
      5,
      async () => [
        {
          label: 'Check PriceListEntry__c records for PricingElementId__c',
          items: labeled(
            ['Check active PriceListEntry__c records that PricingElementId__c is populated'],
            [await checkPriceListEntryRecords(conn)]
          ),
        },
        {
          label: 'Check PriceListEntry__c records for DisplayText__c',
          items: labeled(
            ['Check active PriceListEntry__c records that DisplayText__c is populated'],
            [await checkPriceListEntryDisplayText(conn)]
          ),
        },
      ]
    );
    const objectClassChecks = await this.showGroup(
      show,
      printer,
      'Check Object Class Integrity Issues',
      6,
      async () => [
        {
          label: 'Check ObjectFieldAttribute__c records',
          items: labeled(
            ['Check ObjectFieldAttribute__c records that FieldApiName__c or AttributeId__c is populated'],
            [await checkObjectFieldAttributeRecords(conn)]
          ),
        },
        {
          label: 'Check ObjectClass__c records',
          items: labeled(
            ['Check active ObjectClass__c records that Name and ObjectApiName__c are unique together'],
            [await checkObjectClassRecords(conn)]
          ),
        },
      ]
    );
    const findings: Finding[] = [
      ...productChecks,
      ...attributeChecks,
      ...ruleChecks,
      ...promotionChecks,
      ...priceListEntryChecks,
      ...objectClassChecks,
    ].flatMap((check) => check.items.map((item) => item.finding));
    const result = resultFrom(findings, 'catalog configuration checks', {
      productId,
      accountId,
      priceListId: flags['price-list-id'],
    });
    if (show) {
      displayCatalogSummary(printer, messages, result);
    }
    return result;
  }

  private namespaceFrom(namespace: string | undefined): string {
    try {
      return resolveCpqNamespace(namespace);
    } catch (error) {
      this.error(error instanceof Error ? error.message : 'Invalid namespace', { exit: 2 });
    }
  }

  private catalogPrinter(): CatalogPrinter {
    return {
      styledHeader: (text: string) => this.styledHeader(text),
      log: (message: string) => this.log(message),
      logSuccess: (message: string) => this.logSuccess(message),
      warn: (message: string): void => {
        this.warn(message);
      },
    };
  }

  private async showGroup(
    show: boolean,
    printer: CatalogPrinter,
    title: string,
    groupNumber: number,
    load: () => Promise<NumberedCheck[]>
  ): Promise<NumberedCheck[]> {
    if (show) {
      this.spinner.start(title);
    }
    let checks: NumberedCheck[] | undefined;
    try {
      checks = presentCpqNamespace(await load(), this.namespace);
      return checks;
    } finally {
      if (show) {
        this.spinner.stop();
        if (checks) {
          displayCatalogGroup(printer, { title, checks }, groupNumber);
        }
      }
    }
  }
}
