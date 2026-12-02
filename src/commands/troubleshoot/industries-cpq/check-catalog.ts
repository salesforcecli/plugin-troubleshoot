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
import { checkAttributeAssignmentRecords } from '../../../utils/industries-cpq/check-catalog/attributeassignment-check.js';
import { checkEntityFilterRecords } from '../../../utils/industries-cpq/check-catalog/entityfilter-check.js';
import { checkObjectFieldAttributeRecords } from '../../../utils/industries-cpq/check-catalog/objectfieldattribute-check.js';
import { checkCompiledAttributeOverrideRecords } from '../../../utils/industries-cpq/check-catalog/compiledattributeoverride-check.js';
import { checkOverrideDefinitionRecords } from '../../../utils/industries-cpq/check-catalog/overridedefinition-check.js';
import { checkProduct2Records } from '../../../utils/industries-cpq/check-catalog/product2-check.js';
import { checkProductChildItemRecords } from '../../../utils/industries-cpq/check-catalog/productchilditem-check.js';
import {
  checkPriceListEntryDisplayText,
  checkPriceListEntryRecords,
} from '../../../utils/industries-cpq/check-catalog/pricelistentry-check.js';
import { checkProductRelationshipRecords } from '../../../utils/industries-cpq/check-catalog/productrelationship-check.js';
import { checkPromotionRecords } from '../../../utils/industries-cpq/check-catalog/promotion-check.js';
import {
  beginCatalogDisplay,
  CatalogPrinter,
  collectCatalogFailIds,
  displayCatalogCheck,
  displayCatalogSummary,
  finishCheckLine,
  NumberedCheck,
  NumberedCheckItem,
  printResultTable,
  resultFrom,
} from '../../../utils/industries-cpq/display-diagnostic.js';
import { createFailIdLog, FailIdLog } from '../../../utils/industries-cpq/fail-id-log.js';
import { setExitCode } from '../../../utils/industries-cpq/exit-code.js';
import {
  cpqNamespaceFlag,
  DEFAULT_CPQ_NAMESPACE,
  presentCpqNamespace,
  resolveCpqNamespace,
  withCpqNamespace,
} from '../../../utils/industries-cpq/cpq-namespace.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages('@salesforce/plugin-troubleshoot', 'troubleshoot.industries-cpq.check-catalog');
const sharedMessages = Messages.loadMessages('@salesforce/plugin-troubleshoot', 'shared');

/**
 * Look up the text of one catalog check group or validation.
 *
 * @param key Message key under check., without the check. prefix
 *
 */
function checkText(key: string): string {
  return messages.getMessage(`check.${key}`);
}

/**
 * Pair each validation text key with the finding at the same index.
 *
 * @param keys Message keys under check., in the same order as findings
 * @param findings Outcomes returned by one catalog check, aligned with keys
 *
 */
function labeled(keys: string[], findings: Finding[]): NumberedCheckItem[] {
  return keys.map((key, index) => ({ label: checkText(key), finding: findings[index] }));
}

type CheckSpec = { group: string; load: () => Promise<NumberedCheckItem[]> };

export default class IndustriesCpqCheckCatalog extends SfCommand<DiagnosticResult> {
  public static readonly state = 'beta';
  public static readonly summary = messages.getMessage('summary');
  public static readonly description = messages.getMessage('description');
  public static readonly examples = messages.getMessages('examples');

  public static readonly flags = {
    'target-org': Flags.requiredOrg(),
    'api-version': Flags.orgApiVersion(),
    namespace: cpqNamespaceFlag(sharedMessages.getMessage('flags.namespace.summary')),
    'output-dir': Flags.directory({
      summary: sharedMessages.getMessage('flags.output-dir.summary'),
      exists: true,
    }),
  };

  private namespace = DEFAULT_CPQ_NAMESPACE;

  /** Run each catalog validation against the target org and print it as soon as it finishes. */
  public async run(): Promise<DiagnosticResult> {
    const { flags } = await this.parse(IndustriesCpqCheckCatalog);
    this.namespace = resolveCpqNamespace(flags.namespace);
    const conn = withCpqNamespace(flags['target-org'].getConnection(flags['api-version']), this.namespace);
    const show = !this.jsonEnabled();
    const printer = this.catalogPrinter();
    const failIds = createFailIdLog({ command: 'check-catalog', directory: flags['output-dir'] });
    if (show) {
      beginCatalogDisplay(printer, messages);
    }
    let finished = false;
    try {
      const productChecks = await this.showChecks(show, printer, failIds, [
        {
          group: 'product2.group',
          load: async (): Promise<NumberedCheckItem[]> =>
            labeled(
              ['product2.unique-code', 'product2.attribute-codes', 'product2.attribute-metadata-json'],
              await checkProduct2Records(conn)
            ),
        },
        {
          group: 'product-child-item.group',
          load: async (): Promise<NumberedCheckItem[]> =>
            labeled(
              [
                'product-child-item.missing-child',
                'product-child-item.inactive-child',
                'product-child-item.service-parent',
                'product-child-item.null-ids',
                'product-child-item.root-pci',
              ],
              await checkProductChildItemRecords(conn)
            ),
        },
      ]);
      const attributeChecks = await this.showChecks(show, printer, failIds, [
        {
          group: 'override-definition.group',
          load: async (): Promise<NumberedCheckItem[]> =>
            labeled(
              ['override-definition.required-fields', 'override-definition.pair'],
              await checkOverrideDefinitionRecords(conn)
            ),
        },
        {
          group: 'compiled-attribute-override.group',
          load: async (): Promise<NumberedCheckItem[]> =>
            labeled(['compiled-attribute-override.product'], [await checkCompiledAttributeOverrideRecords(conn)]),
        },
        {
          group: 'attribute-assignment.group',
          load: async (): Promise<NumberedCheckItem[]> =>
            labeled(
              ['attribute-assignment.required-fields', 'attribute-assignment.picklist-type'],
              await checkAttributeAssignmentRecords(conn)
            ),
        },
      ]);
      const ruleChecks = await this.showChecks(show, printer, failIds, [
        {
          group: 'product-relationship.group',
          load: async (): Promise<NumberedCheckItem[]> =>
            labeled(
              ['product-relationship.type-and-related', 'product-relationship.product-and-group-key'],
              await checkProductRelationshipRecords(conn)
            ),
        },
        {
          group: 'entity-filter.group',
          load: async (): Promise<NumberedCheckItem[]> =>
            labeled(
              ['entity-filter.has-condition', 'entity-filter.condition-types', 'entity-filter.filter-object'],
              await checkEntityFilterRecords(conn)
            ),
        },
      ]);
      const promotionChecks = await this.showChecks(show, printer, failIds, [
        {
          group: 'promotion-item.group',
          load: async (): Promise<NumberedCheckItem[]> =>
            labeled(['promotion-item.hierarchy-path'], [await checkPromotionRecords(conn)]),
        },
      ]);
      const priceListEntryChecks = await this.showChecks(show, printer, failIds, [
        {
          group: 'price-list-entry.group',
          load: async (): Promise<NumberedCheckItem[]> =>
            labeled(
              ['price-list-entry.pricing-element', 'price-list-entry.display-text'],
              [await checkPriceListEntryRecords(conn), await checkPriceListEntryDisplayText(conn)]
            ),
        },
      ]);
      const objectClassChecks = await this.showChecks(show, printer, failIds, [
        {
          group: 'object-field-attribute.group',
          load: async (): Promise<NumberedCheckItem[]> =>
            labeled(['object-field-attribute.field-or-attribute'], [await checkObjectFieldAttributeRecords(conn)]),
        },
      ]);
      const findings: Finding[] = [
        ...productChecks,
        ...attributeChecks,
        ...ruleChecks,
        ...promotionChecks,
        ...priceListEntryChecks,
        ...objectClassChecks,
      ].flatMap((check) => check.items.map((item) => item.finding));
      const result = resultFrom(findings, messages.getMessage('scope'));
      setExitCode(result.status);
      if (show) {
        displayCatalogSummary(printer, result);
      }
      finished = true;
      const filePath = failIds.finish();
      if (!filePath) return result;
      printer.log(sharedMessages.getMessage('results.failIds', [filePath]));
      return { ...result, failIdsFile: filePath };
    } finally {
      // After an error the file is still closed and its path reported.
      if (!finished) {
        const filePath = failIds.finish();
        if (filePath) printer.log(sharedMessages.getMessage('results.failIds', [filePath]));
      }
    }
  }

  /** Adapt this command's log, table, and warning methods to the catalog display helpers. */
  private catalogPrinter(): CatalogPrinter {
    return {
      styledHeader: (text: string) => this.styledHeader(text),
      log: (message: string) => this.log(message),
      logSuccess: (message: string) => this.logSuccess(message),
      table: (rows): void => {
        printResultTable((options) => this.table(options), rows);
      },
      warn: (message: string): void => {
        this.warn(message);
      },
    };
  }

  /**
   * Run each validation, print it immediately, and collect the findings for the command result.
   *
   * @param show When true, start a spinner and print each check as it finishes
   * @param printer Catalog output used once a check has items
   * @param failIds Collector that records failed and warning ids for each printed check
   * @param specs Groups to run, each with a message key and a loader for its items
   *
   */
  private async showChecks(
    show: boolean,
    printer: CatalogPrinter,
    failIds: FailIdLog,
    specs: CheckSpec[]
  ): Promise<NumberedCheck[]> {
    const checks: NumberedCheck[] = [];
    for (const spec of specs) {
      const label = presentCpqNamespace(checkText(spec.group), this.namespace);
      if (show) this.spinner.start(label);
      let items: NumberedCheckItem[] | undefined;
      try {
        // Each validation prints as soon as it finishes, so the next one waits.
        // eslint-disable-next-line no-await-in-loop
        items = presentCpqNamespace(await spec.load(), this.namespace);
      } finally {
        if (show) finishCheckLine(this.spinner);
      }
      if (!items) continue;
      const check = { label, items };
      checks.push(check);
      collectCatalogFailIds(failIds, check);
      if (show) displayCatalogCheck(printer, check);
    }
    return checks;
  }
}
