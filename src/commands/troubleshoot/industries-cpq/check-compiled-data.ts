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
import {
  combineCompiledReports,
  CompiledDataReport,
  errorReport,
  SharedSetup,
  validateCompiledData,
} from '../../../utils/industries-cpq/check-compiled-data/compiled-data-validation.js';
import {
  compiledReportSections,
  PriceListRef,
  PriceListReport,
  priceListLabel,
} from '../../../utils/industries-cpq/check-compiled-data/compiled-report.js';
import { ReadProgress } from '../../../utils/industries-cpq/check-compiled-data/read-progress.js';
import { displayRunSummary } from '../../../utils/industries-cpq/display-diagnostic.js';
import { writeReport } from '../../../utils/industries-cpq/html-report.js';
import { escapeSoqlString, executeQuery, isTrue } from '../../../utils/industries-cpq/salesforce-query.js';
import {
  cpqNamespaceFlag,
  presentCpqNamespace,
  resolveCpqNamespace,
  withCpqNamespace,
} from '../../../utils/industries-cpq/cpq-namespace.js';
import { setExitCode } from '../../../utils/industries-cpq/exit-code.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages(
  '@salesforce/plugin-troubleshoot',
  'troubleshoot.industries-cpq.check-compiled-data'
);
const sharedMessages = Messages.loadMessages('@salesforce/plugin-troubleshoot', 'shared');

export type CheckCompiledDataResult = {
  /** The worst report status: `error` if any price list could not be checked, else `fail`, else `pass`. */
  status: 'pass' | 'fail' | 'error';
  /** One report per price list checked. */
  reports: CompiledDataReport[];
  /** Price lists that are not active. They are listed and not checked. Unset when there are none. */
  inactivePriceLists?: PriceListRef[];
  /** Path of the HTML report written to the current directory. */
  reportFile?: string;
};

export default class IndustriesCpqCheckCompiledData extends SfCommand<CheckCompiledDataResult> {
  public static readonly state = 'beta';
  public static readonly summary = messages.getMessage('summary');
  public static readonly description = messages.getMessage('description');
  public static readonly examples = messages.getMessages('examples');

  public static readonly flags = {
    // PriceList__c key prefixes differ by CPQ package, so one startsWith value would reject valid ids.
    // eslint-disable-next-line sf-plugin/id-flag-suggestions -- prefixes are package-specific
    'price-list-id': Flags.salesforceId({
      // salesforceId defaults to -i; this plugin exposes full flag names only.
      char: undefined,
      summary: messages.getMessage('flags.price-list-id.summary'),
      length: 'both',
    }),
    'target-org': Flags.requiredOrg(),
    'api-version': Flags.orgApiVersion(),
    namespace: cpqNamespaceFlag(sharedMessages.getMessage('flags.namespace.summary')),
  };

  /** Compare compiled cache for one price list, or for every price list when no id is passed. */
  public async run(): Promise<CheckCompiledDataResult> {
    const { flags } = await this.parse(IndustriesCpqCheckCompiledData);
    const startedAt = new Date();
    const namespace = resolveCpqNamespace(flags.namespace);
    const conn = withCpqNamespace(flags['target-org'].getConnection(flags['api-version']), namespace);
    const requestedId = flags['price-list-id'];
    const show = !this.jsonEnabled();
    if (show) this.styledHeader(messages.getMessage('command.header'));
    const progress = new ReadProgress(this.spinner, (line) => this.log(line), show, namespace);
    let priceLists: PriceListRef[];
    let inactivePriceLists: PriceListRef[] = [];
    if (requestedId) {
      let name = '';
      try {
        name = await loadPriceListName((soql) => executeQuery(conn, soql), requestedId);
      } catch {
        // The name is only a label. A failed lookup leaves the id alone, and the checks report any real problem.
      }
      priceLists = [{ id: requestedId, name }];
    } else {
      let listed;
      try {
        listed = await loadAllPriceLists((soql) => executeQuery(conn, soql));
      } catch (error) {
        progress.finish('❌');
        throw error;
      }
      priceLists = listed.active;
      inactivePriceLists = listed.inactive;
    }

    const reports: CompiledDataReport[] = [];
    const entries: PriceListReport[] = [];
    let orgReport: CompiledDataReport | undefined;
    const shared: SharedSetup = {};
    for (const priceList of priceLists) {
      const label = priceListLabel(priceList);
      progress.priceList(label);
      try {
        // One price list at a time so the org is not flooded with bulk jobs.
        // eslint-disable-next-line no-await-in-loop
        let report = await validateCompiledData((soql) => executeQuery(conn, soql), {
          priceListId: priceList.id,
          includeOrgChecks: orgReport === undefined,
          shared,
          log: (entry): void => {
            progress.advance(entry);
          },
        });
        const includesOrgJobs = orgReport === undefined;
        if (orgReport) report = combineCompiledReports(orgReport, report);
        else orgReport = report;
        reports.push(report);
        entries.push({ label, report, showOrgJobs: includesOrgJobs });
      } catch (error) {
        progress.finish('❌');
        // A single price list is a plain failure. With several, keep the reports built so far.
        if (requestedId) throw error;
        const message = error instanceof Error ? error.message : String(error);
        const failed = errorReport(priceList.id, message);
        reports.push(failed);
        entries.push({ label, report: failed, showOrgJobs: false });
      }
    }
    progress.finish();
    const staleCacheKeys = [...new Set(reports.flatMap((report) => report.staleCacheKeys))].sort();
    const unreadableCacheKeys = [...new Set(reports.flatMap((report) => report.unreadableCacheKeys))];
    const presented = presentCpqNamespace(reports, namespace);
    const result = finishResult({ reports: presented, inactivePriceLists });
    const summary = messages.getMessage('results.runSummary', [
      String(reports.length),
      String(reports.filter((report) => report.status === 'pass').length),
      String(reports.filter((report) => report.status === 'fail').length),
      String(reports.filter((report) => report.status === 'error').length),
    ]);
    const reportFile = writeReport(
      'check-compiled-data',
      {
        title: messages.getMessage('report.title'),
        status: sharedMessages.getMessage(`results.${result.status}`),
        summary,
        context: [],
        groups: [],
        sections: compiledReportSections({
          namespace,
          priceLists: entries,
          orgReport: orgReport ? { ...orgReport, staleCacheKeys, unreadableCacheKeys } : undefined,
          inactive: inactivePriceLists.map((priceList) => priceListLabel(priceList)),
        }),
      },
      { now: startedAt }
    );
    if (show) {
      displayRunSummary(
        { log: (line) => this.log(line), logSuccess: (line) => this.logSuccess(line) },
        { status: result.status, summary },
        reportFile
      );
    }
    return { ...result, reportFile };
  }
}

/**
 * Read every PriceList__c, sorted by name, and split them into active lists to check and inactive lists to
 * report.
 *
 * @param query Runs the price-list SOQL and returns the rows
 *
 */
export async function loadAllPriceLists(
  query: (soql: string) => Promise<Array<Record<string, unknown>>>
): Promise<{ active: PriceListRef[]; inactive: PriceListRef[] }> {
  // vlocity_cmt__ is intentional, not a hard-coded namespace. `withCpqNamespace` rewrites this SOQL to the
  // --namespace value and maps result keys back to vlocity_cmt__, so reads below must use the canonical name.
  const rows = await query('SELECT Id, Name, vlocity_cmt__IsActive__c FROM vlocity_cmt__PriceList__c');
  const byName = (left: PriceListRef, right: PriceListRef): number =>
    left.name.localeCompare(right.name) || left.id.localeCompare(right.id);
  const active: PriceListRef[] = [];
  const inactive: PriceListRef[] = [];
  for (const row of rows) {
    const priceList = { id: cell(row.Id), name: cell(row.Name) };
    if (priceList.id === '') continue;
    (isTrue(row.vlocity_cmt__IsActive__c) ? active : inactive).push(priceList);
  }
  return { active: active.sort(byName), inactive: inactive.sort(byName) };
}

/**
 * Read the name of one PriceList__c, so a run for a single id is labelled like a run for every price list.
 *
 * @param query Runs the price-list SOQL and returns the rows
 * @param id Price list id passed with --price-list-id
 *
 */
async function loadPriceListName(
  query: (soql: string) => Promise<Array<Record<string, unknown>>>,
  id: string
): Promise<string> {
  // vlocity_cmt__ is rewritten to the --namespace value by `withCpqNamespace`, as in loadAllPriceLists.
  const rows = await query(`SELECT Name FROM vlocity_cmt__PriceList__c WHERE Id = '${escapeSoqlString(id)}'`);
  return cell(rows[0]?.Name);
}

/**
 * Read a SOQL field as text.
 *
 * @param value Field value from a query row. Non-text values are stringified
 *
 */
function cell(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

/**
 * Set the result status from its reports, exit non-zero when any price list failed or errored, and add
 * the optional fields only when they have a value.
 *
 * @param parts Reports and inactive price lists
 *
 */
function finishResult(parts: {
  reports: CompiledDataReport[];
  inactivePriceLists: PriceListRef[];
}): CheckCompiledDataResult {
  const status = parts.reports.some((report) => report.status === 'error')
    ? 'error'
    : parts.reports.some((report) => report.status === 'fail')
    ? 'fail'
    : 'pass';
  setExitCode(status);
  return {
    status,
    reports: parts.reports,
    ...(parts.inactivePriceLists.length > 0 ? { inactivePriceLists: parts.inactivePriceLists } : {}),
  };
}
