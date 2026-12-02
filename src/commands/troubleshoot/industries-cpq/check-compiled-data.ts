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
  CompiledCount,
  CompiledDataReport,
  CompiledStep,
  errorReport,
  layoutCompiledJobs,
  QueryLogEntry,
  SharedSetup,
  SnapshotInfo,
  validateCompiledData,
} from '../../../utils/industries-cpq/check-compiled-data/compiled-data-validation.js';
import { CompiledStepLog } from '../../../utils/industries-cpq/check-compiled-data/compiled-step-log.js';
import { executeQuery, isTrue } from '../../../utils/industries-cpq/salesforce-query.js';
import {
  applyCpqNamespace,
  cpqNamespaceFlag,
  presentCpqNamespace,
  resolveCpqNamespace,
  withCpqNamespace,
} from '../../../utils/industries-cpq/cpq-namespace.js';
import { setExitCode } from '../../../utils/industries-cpq/exit-code.js';
import { capPrintedLines, createFailIdLog, FailIdLog, moreText } from '../../../utils/industries-cpq/fail-id-log.js';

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
  /** Path of the file listing every missing, excluded, stale, and unreadable id. Unset when the run found none. */
  failIdsFile?: string;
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
    'output-dir': Flags.directory({
      summary: sharedMessages.getMessage('flags.output-dir.summary'),
      exists: true,
    }),
  };

  private failIds?: FailIdLog;

  /** Compare compiled cache for one price list, or for every price list when no id is passed. */
  public async run(): Promise<CheckCompiledDataResult> {
    const { flags } = await this.parse(IndustriesCpqCheckCompiledData);
    const namespace = resolveCpqNamespace(flags.namespace);
    const conn = withCpqNamespace(flags['target-org'].getConnection(flags['api-version']), namespace);
    const show = !this.jsonEnabled();
    this.failIds = createFailIdLog({ command: 'check-compiled-data', directory: flags['output-dir'] });
    try {
      const requestedId = flags['price-list-id'];
      const listing = new CompiledStepLog(show && !requestedId);
      if (show && !requestedId) {
        this.holdHeader(messages.getMessage('results.listing'));
        listing.advance({
          job: null,
          step: null,
          validation: messages.getMessage('validation.list-price-lists'),
          reads: 'PriceList__c',
        });
      }
      let priceLists: PriceListRef[];
      let inactivePriceLists: PriceListRef[] = [];
      try {
        if (requestedId) {
          priceLists = [{ id: requestedId, name: '' }];
        } else {
          const listed = await loadAllPriceLists((soql) => executeQuery(conn, soql));
          priceLists = listed.active;
          inactivePriceLists = listed.inactive;
        }
        listing.complete();
      } catch (error) {
        listing.abandon();
        throw error;
      }
      if (show && !requestedId) {
        this.displayQueries([
          {
            job: null,
            step: null,
            validation: messages.getMessage('validation.list-price-lists'),
            reads: 'PriceList__c',
          },
        ]);
      }
      if (priceLists.length === 0) {
        this.warn(messages.getMessage('results.noPriceLists'));
        if (show) this.displayInactive(inactivePriceLists);
        return finishResult({ reports: [], inactivePriceLists });
      }

      const reports: CompiledDataReport[] = [];
      let warnedDefault = false;
      let orgReport: CompiledDataReport | undefined;
      const shared: SharedSetup = {};
      for (const [index, priceList] of priceLists.entries()) {
        try {
          // One price list at a time so the org is not flooded with bulk jobs.
          // eslint-disable-next-line no-await-in-loop
          const compared = await this.compareListedPriceList({
            show,
            namespace,
            priceList,
            index,
            includeOrgChecks: orgReport === undefined,
            orgReport,
            warnedDefault,
            shared,
            query: (soql) => executeQuery(conn, soql),
          });
          warnedDefault = compared.warnedDefault;
          orgReport = compared.orgReport;
          reports.push(compared.report);
        } catch (error) {
          // A single price list is a plain failure. With several, keep the reports built so far.
          if (requestedId) throw error;
          const message = error instanceof Error ? error.message : String(error);
          this.warn(messages.getMessage('results.priceListFailed', [priceListLabel(priceList), message]));
          reports.push(errorReport(priceList.id, message));
        }
      }
      if (orgReport?.largestSnapshotStatus === 'Processing') {
        this.warn(messages.getMessage('results.processingSnapshot'));
      }
      const staleCacheKeys = [...new Set(reports.flatMap((report) => report.staleCacheKeys))].sort();
      const unreadableCacheKeys = [...new Set(reports.flatMap((report) => report.unreadableCacheKeys))];
      this.collectFailIds(reports, orgReport, namespace, staleCacheKeys, unreadableCacheKeys);
      if (show && orgReport) {
        this.log('');
        this.displayOrg({ ...orgReport, staleCacheKeys, unreadableCacheKeys }, namespace);
      }
      if (show) this.displayInactive(inactivePriceLists);
      const failIdsFile = this.writeFailIds();
      const presented = presentCpqNamespace(reports, namespace);
      return finishResult({ reports: presented, inactivePriceLists, failIdsFile });
    } finally {
      this.writeFailIds();
    }
  }

  /**
   * Record every missing, excluded, stale, and unreadable id, whether or not the report is printed.
   *
   * @param reports One compiled-data report per price list, in the order they were compared
   * @param orgReport The report that ran the org-wide jobs, which is the only one that lists them
   * @param namespace Package namespace used when naming objects on each fail-id line
   * @param staleCacheKeys Cache keys past their snapshot, recorded once for the whole run
   * @param unreadableCacheKeys Cache keys that could not be read, recorded once for the whole run
   *
   */
  private collectFailIds(
    reports: CompiledDataReport[],
    orgReport: CompiledDataReport | undefined,
    namespace: string,
    staleCacheKeys: string[],
    unreadableCacheKeys: string[]
  ): void {
    for (const report of reports) {
      // Only the report that ran the org-wide jobs lists them; later reports repeat them but show price-list jobs only.
      const counts = report.counts.filter((item) => report === orgReport || item.scope === 'price-list');
      for (const failure of compiledFailLines(counts, namespace)) {
        this.failIds?.add(failure.check, failure.id, failure.detail);
      }
    }
    for (const key of staleCacheKeys) this.failIds?.add(messages.getMessage('failIds.staleCacheKey'), key);
    for (const key of unreadableCacheKeys) this.failIds?.add(messages.getMessage('failIds.unreadableCacheKey'), key);
  }

  /** Write every failure id from this run and print where the file landed. */
  private writeFailIds(): string | undefined {
    const filePath = this.failIds?.finish() ?? undefined;
    this.failIds = undefined;
    if (filePath) this.log(sharedMessages.getMessage('results.failIds', [filePath]));
    return filePath;
  }

  /**
   * Run the compiled-data comparison for one price list and print its report.
   *
   * @param input Price list, whether to print, namespace, org-check reuse, and the SOQL runner
   *
   */
  private async compareListedPriceList(input: {
    show: boolean;
    namespace: string;
    priceList: PriceListRef;
    index: number;
    includeOrgChecks: boolean;
    orgReport: CompiledDataReport | undefined;
    warnedDefault: boolean;
    shared: SharedSetup;
    query: (soql: string) => Promise<Array<Record<string, unknown>>>;
  }): Promise<{ report: CompiledDataReport; orgReport: CompiledDataReport; warnedDefault: boolean }> {
    const label = priceListLabel(input.priceList);
    const progress = messages.getMessage('results.comparing', [label]);
    const steps = new CompiledStepLog(input.show);
    if (input.show) this.holdHeader(progress);
    let report: CompiledDataReport;
    try {
      report = await validateCompiledData(input.query, {
        priceListId: input.priceList.id,
        includeOrgChecks: input.includeOrgChecks,
        shared: input.shared,
        log: input.show ? (entry): void => steps.advance(entry, input.namespace) : undefined,
      });
      steps.complete();
    } catch (error) {
      steps.abandon();
      throw error;
    }
    const orgReport = input.orgReport ?? report;
    if (input.orgReport) report = combineCompiledReports(input.orgReport, report);
    let warnedDefault = input.warnedDefault;
    if (!warnedDefault && report.featureMode === 'default') {
      this.warn(messages.getMessage('results.featureDefault'));
      warnedDefault = true;
    }
    if (input.show) {
      if (input.index > 0) this.log('');
      this.displayPriceList(report, input.namespace, label, input.includeOrgChecks);
    }
    return { report, orgReport, warnedDefault };
  }

  /**
   * List the price lists that were skipped because they are not active.
   *
   * @param inactive Inactive price lists, in name order
   *
   */
  private displayInactive(inactive: PriceListRef[]): void {
    if (inactive.length === 0) return;
    this.log('');
    this.log(messages.getMessage('results.inactivePriceLists', [String(inactive.length)]));
    for (const priceList of inactive) this.log(`- ${priceListLabel(priceList)}`);
  }

  /**
   * Leave a progress header on screen; a spinner would erase the lines that follow it.
   *
   * @param progress Header text written to stderr
   *
   */
  private holdHeader(progress: string): void {
    this.logToStderr(progress);
  }

  /**
   * Print the validations that ran and the objects each one read.
   *
   * @param entries Query log rows, printed in order
   *
   */
  private displayQueries(entries: QueryLogEntry[]): void {
    if (entries.length === 0) return;
    this.log('');
    this.log(messages.getMessage('results.queries'));
    const rows: QueryRow[] = entries.map((entry, index) => ({
      no: String(index + 1),
      validation: entry.validation,
      reads: entry.reads,
    }));
    this.table({
      data: rows,
      columns: [
        { key: 'no', name: '#' },
        { key: 'validation', name: sharedMessages.getMessage('table.validation'), overflow: 'wrap' },
        { key: 'reads', name: messages.getMessage('table.reads'), overflow: 'wrap' },
      ],
      overflow: 'wrap',
    });
  }

  /**
   * Print compile settings and the price-list job tables.
   *
   * @param report Compiled-data report for this price list
   * @param namespace Package namespace shown in the header and object names
   * @param priceListLabelText Price list name and id used in the section header
   * @param showOrgJobs When true, org-wide jobs are included with the price-list jobs
   *
   */
  private displayPriceList(
    report: CompiledDataReport,
    namespace: string,
    priceListLabelText: string,
    showOrgJobs: boolean
  ): void {
    this.styledHeader(messages.getMessage('results.header', [priceListLabelText]));
    this.log(messages.getMessage('results.priceList', [report.priceListId]));
    this.log(messages.getMessage('results.namespace', [namespace]));
    this.log(messages.getMessage('results.compileFamily', [report.compileFamily]));
    this.log(messages.getMessage('results.orderOnly', [String(report.orderOnly)]));
    this.log(messages.getMessage('results.versioning', [String(report.versioning)]));
    this.log(messages.getMessage('results.enhancedCaching', [String(report.enhancedCaching)]));
    this.log(messages.getMessage('results.nonOrderable', [String(report.includeNonOrderableInPcp)]));
    this.log('');
    this.log(messages.getMessage('results.priceListEntities'));
    const visible = report.counts.filter((item) => showOrgJobs || item.scope === 'price-list');
    this.displayJobs(visible, namespace);
  }

  /**
   * Print snapshot status and the org-wide job tables.
   *
   * @param report Org-wide report, with stale and unreadable keys merged across price lists
   * @param namespace Package namespace shown next to the compile settings
   *
   */
  private displayOrg(report: CompiledDataReport, namespace: string): void {
    this.styledHeader(messages.getMessage('results.orgHeader'));
    this.log(messages.getMessage('results.namespace', [namespace]));
    this.log(messages.getMessage('results.compileFamily', [report.compileFamily]));
    this.log(messages.getMessage('results.orderOnly', [String(report.orderOnly)]));
    this.log(
      messages.getMessage('results.largestSnapshot', [report.largestSnapshotId ?? messages.getMessage('results.none')])
    );
    this.log('');
    this.log(messages.getMessage('results.snapshots'));
    if (report.snapshots.length === 0) {
      this.log(messages.getMessage('results.noSnapshots'));
    } else {
      const snapshots: SnapshotRow[] = report.snapshots.map((snapshot) => ({
        snapshotId: snapshot.snapshotId,
        recordId: snapshot.recordId,
        status: snapshot.status,
        name: snapshot.name ?? '',
        effectiveEnd: snapshot.effectiveEndDate ?? '',
      }));
      this.table({
        data: snapshots,
        columns: [
          { key: 'snapshotId', name: messages.getMessage('table.snapshotId') },
          { key: 'recordId', name: messages.getMessage('table.recordId') },
          { key: 'status', name: messages.getMessage('table.status') },
          { key: 'name', name: messages.getMessage('table.name') },
          { key: 'effectiveEnd', name: messages.getMessage('table.effectiveEnd') },
        ],
        overflow: 'wrap',
      });
    }
    this.log(messages.getMessage('results.snapshotUsage'));
    if (report.selectedSnapshotIds.length === 0) {
      this.log(messages.getMessage('results.noSelectedSnapshot'));
    } else {
      for (const snapshotId of report.selectedSnapshotIds) {
        const match = report.snapshots.find((snapshot) => snapshot.snapshotId === snapshotId);
        this.log(
          match
            ? messages.getMessage('results.selectedSnapshotDetail', [snapshotId, snapshotDetail(match)])
            : messages.getMessage('results.selectedSnapshot', [snapshotId])
        );
      }
    }
    this.logCappedKeys(messages.getMessage('results.stale'), report.staleCacheKeys);
    this.logCappedKeys(messages.getMessage('results.unreadable'), report.unreadableCacheKeys);
  }

  /**
   * Print a heading and at most 100 keys.
   *
   * @param heading Label printed above the list
   * @param keys Cache keys, capped for the terminal
   *
   */
  private logCappedKeys(heading: string, keys: string[]): void {
    if (keys.length === 0) return;
    this.log('');
    this.log(heading);
    const { shown, hidden } = capPrintedLines(keys);
    for (const key of shown) this.log(`- ${key}`);
    if (hidden > 0) this.log(moreText(hidden));
  }

  /**
   * Print each compile job and its steps.
   *
   * @param counts Check rows grouped into jobs by layoutCompiledJobs
   * @param namespace Package namespace applied to step titles and object names
   *
   */
  private displayJobs(counts: CompiledCount[], namespace: string): void {
    for (const layout of layoutCompiledJobs(counts)) {
      this.log('');
      this.log(layout.job);
      for (const step of layout.steps) this.displayStep(step, namespace);
    }
    if (!counts.some((item) => item.missingIds.length > 0)) {
      this.log('');
      this.log(messages.getMessage('results.noneMissing'));
    }
  }

  /**
   * Print one step as a rule table or a single metric row, then list missing and excluded ids.
   *
   * @param step Compile step, including its cache type and count rows
   * @param namespace Package namespace applied to the step title and id labels
   *
   */
  private displayStep(step: CompiledStep, namespace: string): void {
    this.log('');
    this.log(`- ${stepHeading(step, namespace)}`);
    if (step.cacheType) this.log(`  ${messages.getMessage('results.cacheType', [step.cacheType])}`);
    if (step.cacheType) this.displayRuleTable(step.counts);
    else this.displayMetricTable(step.counts[0]);
    for (const item of step.counts) this.displayIds(item, step.cacheType !== null, namespace);
  }

  /**
   * Print eligible, compiled, missing, and excluded counts for each rule type under one cache type.
   *
   * @param counts One row per rule type that shares the step's cache type
   *
   */
  private displayRuleTable(counts: CompiledCount[]): void {
    const rows: RuleCountRow[] = counts.map((item) => ({
      ruleType: item.detail ?? item.check,
      ...metricCells(item),
    }));
    this.table({
      data: rows,
      columns: [{ key: 'ruleType', name: messages.getMessage('table.ruleType') }, ...metricColumns()],
      overflow: 'wrap',
    });
  }

  /**
   * Print eligible, compiled, missing, and excluded counts for one check.
   *
   * @param item Count row shown as the only table line
   *
   */
  private displayMetricTable(item: CompiledCount): void {
    this.table({
      data: [metricCells(item)],
      columns: metricColumns(),
      overflow: 'wrap',
    });
  }

  /**
   * List missing and excluded ids, keeping at most 100 of each list on screen.
   *
   * @param item Count row whose missing and excluded ids are printed
   * @param groupedRule When true, headings name the rule type instead of the object
   * @param namespace Package namespace applied to the object label
   *
   */
  private displayIds(item: CompiledCount, groupedRule: boolean, namespace: string): void {
    const failures = compiledFailLines([item], namespace);
    if (failures.length === 0) return;
    const label = groupedRule ? item.detail ?? item.check : entityLabel(item, namespace);
    this.logIdList(
      groupedRule ? messages.getMessage('results.missingRule', [label]) : messages.getMessage('results.missingHeading'),
      item.missingIds
    );
    this.logIdList(
      groupedRule
        ? messages.getMessage('results.excludedRule', [label])
        : messages.getMessage('results.excludedHeading'),
      item.excludedIds.map((excluded) => `${excluded.id} (${excluded.reason})`)
    );
  }

  /**
   * Print a heading and at most 100 bullets.
   *
   * @param heading Label printed above the bullets
   * @param lines Id lines, capped for the terminal
   *
   */
  private logIdList(heading: string, lines: string[]): void {
    if (lines.length === 0) return;
    this.log('');
    this.log(`  ${heading}`);
    const { shown, hidden } = capPrintedLines(lines);
    for (const line of shown) this.log(`  - ${line}`);
    if (hidden > 0) this.log(`  ${moreText(hidden)}`);
  }
}

interface SnapshotRow extends Record<string, unknown> {
  snapshotId: string;
  recordId: string;
  status: string;
  name: string;
  effectiveEnd: string;
}

interface QueryRow extends Record<string, unknown> {
  no: string;
  validation: string;
  reads: string;
}

interface MetricRow extends Record<string, unknown> {
  source: string;
  cache: string;
  missing: string;
  excluded: string;
  snapshot: string;
}

interface RuleCountRow extends MetricRow {
  ruleType: string;
}

/** Column headings for the eligible, compiled, missing, excluded, and snapshot counts. */
function metricColumns(): Array<{ key: string; name: string }> {
  return [
    { key: 'source', name: messages.getMessage('table.eligible') },
    { key: 'cache', name: messages.getMessage('table.compiled') },
    { key: 'missing', name: messages.getMessage('table.missing') },
    { key: 'excluded', name: messages.getMessage('table.excluded') },
    { key: 'snapshot', name: messages.getMessage('table.snapshot') },
  ];
}

const STANDARD_OBJECTS = new Set(['Product2', 'PricebookEntry']);

export type CompiledFailId = {
  check: string;
  id: string;
  detail?: string;
};

/**
 * One entry per missing or excluded id, named by job, check, and object.
 *
 * @param counts Count rows whose missing and excluded ids become fail-id lines
 * @param namespace Package namespace applied when the object name is namespaced
 *
 */
export function compiledFailLines(counts: CompiledCount[], namespace: string): CompiledFailId[] {
  const lines: CompiledFailId[] = [];
  for (const item of counts) {
    const label = entityLabel(item, namespace);
    for (const id of item.missingIds) {
      lines.push({ check: `${item.job} | ${item.check} | missing | ${label}`, id });
    }
    for (const excluded of item.excludedIds) {
      lines.push({
        check: `${item.job} | ${item.check} | excluded | ${label}`,
        id: excluded.id,
        detail: excluded.reason,
      });
    }
  }
  return lines;
}

/**
 * Use the step title, rewriting the namespace when the step names a cache type.
 *
 * @param step Compile step whose title is printed as the heading
 * @param namespace Package namespace substituted into a cache-type title
 *
 */
function stepHeading(step: CompiledStep, namespace: string): string {
  if (step.cacheType) return applyCpqNamespace(step.title, namespace);
  return step.title;
}

/**
 * Format source, cache, missing, excluded, and snapshot values for one count row.
 *
 * @param item Count row converted into table cells
 *
 */
function metricCells(item: CompiledCount): MetricRow {
  return {
    source: String(item.source),
    cache: String(item.cache),
    missing: String(item.missing),
    excluded: String(item.excluded),
    snapshot: snapshotCell(item),
  };
}

/**
 * Name the object, adding the check detail and the requested namespace when needed.
 *
 * @param item Count row whose entity and detail become the label
 * @param namespace Package namespace substituted into namespaced object names
 *
 */
function entityLabel(item: CompiledCount, namespace: string): string {
  const apiName = STANDARD_OBJECTS.has(item.entity) ? item.entity : applyCpqNamespace(item.entity, namespace);
  if (item.detail === null) return apiName;
  return `${apiName} (${applyCpqNamespace(item.detail, namespace)})`;
}

/**
 * Format a snapshot as record id, status, and name.
 *
 * @param snapshot Active or processing snapshot described on the org report
 *
 */
function snapshotDetail(snapshot: SnapshotInfo): string {
  const parts = [snapshot.recordId, snapshot.status];
  if (snapshot.name) parts.push(snapshot.name);
  return parts.join(', ');
}

type PriceListRef = {
  id: string;
  name: string;
};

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
 * Prefer the price list name with its id, or the id alone when the name is blank.
 *
 * @param priceList Price list id and name used in progress text and headers
 *
 */
function priceListLabel(priceList: PriceListRef): string {
  if (priceList.name === '') return priceList.id;
  return `${priceList.name} (${priceList.id})`;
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
 * Show the snapshot id used for the row, or note that the check was not snapshot-filtered.
 *
 * @param item Count row whose snapshot scope and id fill the snapshot column
 *
 */
function snapshotCell(item: CompiledCount): string {
  if (!item.snapshotScoped) return messages.getMessage('results.notFiltered');
  return item.snapshotId ?? messages.getMessage('results.none');
}

/**
 * Set the result status from its reports, exit non-zero when any price list failed or errored, and add
 * the optional fields only when they have a value.
 *
 * @param parts Reports, inactive price lists, and the fail-ids file path, if any
 *
 */
function finishResult(parts: {
  reports: CompiledDataReport[];
  inactivePriceLists: PriceListRef[];
  failIdsFile?: string;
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
    ...(parts.failIdsFile ? { failIdsFile: parts.failIdsFile } : {}),
  };
}
