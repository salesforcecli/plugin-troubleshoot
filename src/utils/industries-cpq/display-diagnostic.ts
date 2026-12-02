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

import { Messages } from '@salesforce/core';
import { AffectedRecord, DiagnosticResult, DiagnosticStatus, Finding } from '../../types/diagnostic-results.js';
import { capJoinedLines, FailIdLog } from './fail-id-log.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const sharedMessages = Messages.loadMessages('@salesforce/plugin-troubleshoot', 'shared');

type MessageSet = {
  getMessage(name: string, args?: string[]): string;
};

/**
 * Build the command result from findings. Status is error when any check could not run, else fail when any finding failed.
 *
 * @param findings Check outcomes that decide pass or fail and fill the result
 * @param label Object or command name interpolated into the summary text
 * @param context Extra result fields copied onto the return value. Status, summary, and findings are filled here
 *
 */
export function resultFrom(
  findings: Finding[],
  label: string,
  context: Omit<DiagnosticResult, 'status' | 'summary' | 'findings'> = {}
): DiagnosticResult {
  const failed = findings.filter((finding) => finding.status === 'fail').length;
  const errored = findings.filter((finding) => finding.status === 'error').length;
  return {
    ...context,
    status: errored > 0 ? 'error' : failed > 0 ? 'fail' : 'pass',
    summary:
      errored > 0
        ? sharedMessages.getMessage('summary.errored', [errored, label]) +
          (failed > 0 ? `. ${sharedMessages.getMessage('summary.failed', [failed, label])}` : '')
        : failed > 0
        ? sharedMessages.getMessage('summary.failed', [failed, label])
        : findings.length > 0
        ? sharedMessages.getMessage('summary.passed', [label])
        : sharedMessages.getMessage('summary.none', [label]),
    findings,
  };
}

export type CatalogCheck = {
  label: string;
  findings: Finding[];
  /** Validation-column text, paired with findings in order. Names the object and field, like catalog checks. */
  validations?: string[];
};

export type NumberedCheckItem = {
  label: string;
  finding: Finding;
};

export type NumberedCheck = {
  label: string;
  items: NumberedCheckItem[];
};

export type ResultRow = {
  no: string;
  test: string;
  result: string;
};

export type ResultsPrinter = {
  log: (message: string) => void;
  table: (rows: ResultRow[]) => void;
  warn?: (message: string) => void;
};

export type CatalogPrinter = ResultsPrinter & {
  styledHeader: (text: string) => void;
  logSuccess: (message: string) => void;
  warn: (message: string) => void;
};

/**
 * Translate a diagnostic status into its PASS, WARN, or FAIL text.
 *
 * @param status pass, warning, or fail from a finding or the overall result
 *
 */
function statusLabel(status: DiagnosticStatus): string {
  if (status === 'pass') return sharedMessages.getMessage('results.pass');
  if (status === 'warning') return sharedMessages.getMessage('results.warn');
  if (status === 'error') return sharedMessages.getMessage('results.error');
  return sharedMessages.getMessage('results.fail');
}

/**
 * Finish the spinner line with a pass mark, so it reads "<label>... ✅".
 *
 * @param spinner Active spinner whose stop method closes the line
 *
 */
export function finishCheckLine(spinner: { stop: (message?: string) => void }): void {
  spinner.stop('✅');
}

/**
 * Print the catalog results header.
 *
 * @param printer Catalog output that can draw a styled header
 * @param messages Command message bundle that supplies the header text
 *
 */
export function beginCatalogDisplay(printer: CatalogPrinter, messages: MessageSet): void {
  printer.styledHeader(messages.getMessage('results.header'));
}

/**
 * Record the failed or warning ids of one catalog check for the run's fail-ids file. Nothing is printed.
 *
 * @param failIds Collector that writes the fail-ids file at the end of the run
 * @param check Numbered catalog check whose item findings may contain affected records
 *
 */
export function collectCatalogFailIds(failIds: FailIdLog, check: NumberedCheck): void {
  const seen = new WeakSet<Finding>();
  for (const item of check.items) collectFindingIds(failIds, check.label, item.finding, seen);
}

/**
 * Record the failed or warning ids of every cart group for the run's fail-ids file. Nothing is printed.
 *
 * @param failIds Collector that writes the fail-ids file at the end of the run
 * @param groups Cart object groups, each with a label and its checks
 *
 */
export function collectRecordFailIds(failIds: FailIdLog, groups: RecordCheckGroup[]): void {
  const seen = new WeakSet<Finding>();
  for (const group of groups) {
    for (const check of group.checks) {
      for (const finding of check.findings) collectFindingIds(failIds, group.label, finding, seen);
    }
  }
}

/**
 * Print one catalog check as a validation table. Pass failIds to also record its ids.
 *
 * @param printer Catalog output used for the validation table
 * @param check Numbered check whose items become table rows
 * @param failIds When set, failed and warning ids from this check are recorded before printing
 *
 */
export function displayCatalogCheck(printer: CatalogPrinter, check: NumberedCheck, failIds?: FailIdLog): void {
  if (failIds) collectCatalogFailIds(failIds, check);
  printCheckTable(
    printer,
    check.items.map((item) => ({
      test: item.label,
      finding: item.finding,
    }))
  );
}

/**
 * Print the overall status and summary, using the success style when every check passed.
 *
 * @param printer Catalog output; success styling is used only when the result passed
 * @param result Combined status and summary already computed for the command
 *
 */
export function displayCatalogSummary(printer: CatalogPrinter, result: DiagnosticResult): void {
  const statusLine = `${sharedMessages.getMessage('results.status')}: ${statusLabel(result.status)}`;
  const summaryLine = `${sharedMessages.getMessage('results.summary')}: ${result.summary}`;
  if (result.status === 'pass') {
    printer.logSuccess(statusLine);
    printer.logSuccess(summaryLine);
    return;
  }
  printer.log(statusLine);
  printer.log(summaryLine);
}

export type RecordCheckGroup = {
  label: string;
  checks: CatalogCheck[];
};

export type GroupedCartChecks = {
  cart: CatalogCheck[];
  lineItems: CatalogCheck[];
  assets: CatalogCheck[];
};

/**
 * Print the cart result header and one table per object group.
 *
 * @param printer Output used for the header lines and each group's table
 * @param messages Command message bundle that supplies the results header
 * @param result Combined status and summary printed under the header
 * @param groups Object groups printed as separate tables, in order
 * @param headerArg Optional value interpolated into the results header, such as the cart id
 * @param failIds When set, failed and warning ids from every group are recorded before printing
 *
 */
export function displayRecordChecks(
  printer: ResultsPrinter,
  messages: MessageSet,
  result: DiagnosticResult,
  groups: RecordCheckGroup[],
  headerArg?: string,
  failIds?: FailIdLog
): void {
  printer.log(`\n${messages.getMessage('results.header', headerArg === undefined ? undefined : [headerArg])}`);
  printer.log(`${sharedMessages.getMessage('results.status')}: ${statusLabel(result.status)}`);
  printer.log(`${sharedMessages.getMessage('results.summary')}: ${result.summary}`);
  if (failIds) collectRecordFailIds(failIds, groups);
  for (const group of groups) {
    printCheckTable(
      printer,
      group.checks.flatMap((check) => validationRows(check)),
      group.label
    );
  }
}

/**
 * Pair each finding with its validation label. A single failure is repeated when several labels share
 * it.
 *
 * @param check Catalog check whose validations and findings are zipped into table rows
 *
 */
function validationRows(check: CatalogCheck): Array<{ test: string; finding: Finding }> {
  const labels = check.validations ?? [];
  const only = check.findings.length === 1 ? check.findings[0] : undefined;
  if (only && labels.length > 1 && only.status !== 'pass') {
    return labels.map((test) => ({ test, finding: only }));
  }
  if (labels.length === 0) {
    return check.findings.map((finding) => ({ test: finding.message, finding }));
  }
  return check.findings.map((finding, index) => ({
    test: labels[index] ?? finding.message,
    finding,
  }));
}

/**
 * Print a bordered validation table, or a note when the group ran no checks.
 *
 * @param printer Output that logs the title and renders the table
 * @param rows Validation label and finding pairs, one per table row
 * @param title Optional object or group name printed above the table
 *
 */
function printCheckTable(
  printer: ResultsPrinter,
  rows: Array<{ test: string; finding: Finding }>,
  title?: string
): void {
  if (title) {
    printer.log('');
    printer.log(title);
  }
  if (rows.length === 0) {
    printer.log(sharedMessages.getMessage('results.noChecks'));
    return;
  }
  printer.table(
    rows.map(({ test, finding }, index) => ({
      no: String(index + 1),
      test,
      result: resultCell(test, finding),
    }))
  );
}

/**
 * Format PASS, WARN, or FAIL, including the report text or the affected record ids.
 *
 * @param test Validation label for this row, omitted from the cell when it repeats the finding message
 * @param finding Outcome whose status, message, report, and affected records fill the cell
 *
 */
function resultCell(test: string, finding: Finding): string {
  const report = finding.details?.report;
  const pass = sharedMessages.getMessage('results.pass');
  const warn = sharedMessages.getMessage('results.warn');
  const fail = sharedMessages.getMessage(finding.status === 'error' ? 'results.error' : 'results.fail');
  if (finding.status === 'pass') return report ? `${pass}\n${bulletLines(report)}` : pass;
  if (finding.status === 'warning') {
    const body = [finding.message, report].filter((part) => part && part.trim() !== '').join('\n');
    return `${warn}\n${bulletLines(body)}`;
  }
  const records = recordBullets(finding);
  if (records) return `${fail}\n${records}`;
  if (finding.message && finding.message !== test) return `${fail}\n${bulletLines(finding.message)}`;
  return fail;
}

/**
 * Turn each non-empty line into a dash bullet, keeping leading spaces and at most 100 lines on screen.
 *
 * @param text Report or message body split on newlines
 *
 */
function bulletLines(text: string): string {
  const lines = text
    .split('\n')
    .map((line) => {
      const body = line.trim();
      if (body.length === 0) return '';
      const leading = line.match(/^\s*/)?.[0] ?? '';
      return body.startsWith('- ') ? `${leading}${body}` : `${leading}- ${body}`;
    })
    .filter((line) => line.length > 0);
  return capJoinedLines(lines);
}

/**
 * Record each failed or warning id once. Passing checks stay out of the fail-ids file.
 *
 * @param log Collector that receives one line per affected record
 * @param scope Object or check label prefixed onto the check name
 * @param finding Outcome whose affected records are recorded when it did not pass
 * @param seen Findings already recorded, so a shared finding is written once
 *
 */
function collectFindingIds(log: FailIdLog, scope: string, finding: Finding, seen: WeakSet<Finding>): void {
  if (finding.status === 'pass' || seen.has(finding)) return;
  seen.add(finding);
  for (const record of finding.affectedRecords ?? []) {
    const detail = recordDetail(record);
    log.add(`${scope} | ${finding.check}`, record.id, detail || undefined);
  }
}

/**
 * Format affected records as bullets of id and field values, keeping at most 100 on screen.
 *
 * @param finding Outcome whose affected records become the bullet list
 *
 */
function recordBullets(finding: Finding): string | undefined {
  const records = finding.affectedRecords;
  if (!records || records.length === 0) return undefined;
  return capJoinedLines(records.map((record) => `- id=${record.id}${recordSuffix(record)}`));
}

/**
 * Field values that follow an id bullet.
 *
 * @param record Affected record whose non-id fields are appended in parentheses
 *
 */
function recordSuffix(record: AffectedRecord): string {
  const detail = recordDetail(record);
  return detail ? ` (${detail})` : '';
}

/**
 * Comma-separated field values for one affected record, omitting the id.
 *
 * @param record Affected record whose fields other than id are formatted
 *
 */
function recordDetail(record: AffectedRecord): string {
  return Object.entries(record)
    .filter(([key, value]) => key !== 'id' && value !== undefined)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(', ');
}

const borderStyleEnv = 'SF_TABLE_BORDER_STYLE';
const validationColumnWidth = '40%';

/**
 * Print with every border drawn, then restore the previous table border setting.
 *
 * @param table Callback that receives the bordered table options and prints them
 * @param rows Numbered validation rows shown in the table
 *
 */
export function printResultTable(
  table: (options: ReturnType<typeof resultTableOptions>) => void,
  rows: ResultRow[]
): void {
  const previous = process.env[borderStyleEnv];
  process.env[borderStyleEnv] = 'all';
  try {
    table(resultTableOptions(rows));
  } finally {
    if (previous === undefined) delete process.env[borderStyleEnv];
    else process.env[borderStyleEnv] = previous;
  }
}

/**
 * Column layout for the numbered Validation and Result table.
 *
 * @param rows Table body, returned as the data option unchanged
 *
 */
export function resultTableOptions(rows: ResultRow[]): {
  data: ResultRow[];
  columns: Array<{ key: keyof ResultRow; name: string; overflow: 'wrap'; width?: `${number}%` }>;
  overflow: 'wrap';
  borderStyle: 'all';
  verticalAlignment: 'top';
} {
  return {
    data: rows,
    columns: [
      { key: 'no', name: '#', overflow: 'wrap' },
      {
        key: 'test',
        name: sharedMessages.getMessage('table.validation'),
        overflow: 'wrap',
        width: validationColumnWidth,
      },
      { key: 'result', name: sharedMessages.getMessage('table.result'), overflow: 'wrap' },
    ],
    overflow: 'wrap',
    borderStyle: 'all',
    verticalAlignment: 'top',
  };
}
