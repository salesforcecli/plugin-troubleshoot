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

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Messages } from '@salesforce/core';
import { AffectedRecord, DiagnosticStatus, Finding } from '../../types/diagnostic-results.js';
import type { NumberedCheck, RecordCheckGroup } from './display-diagnostic.js';
import { CART_VALIDATIONS, CATALOG_VALIDATIONS, Severity, ValidationEntry } from './validation-risk.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const sharedMessages = Messages.loadMessages('@salesforce/plugin-troubleshoot', 'shared');

/** The one placeholder in templates/report.html. It is replaced with the run's JSON. */
const DATA_TOKEN = '{{REPORT_DATA}}';

/** `templates/report.html` sits at the package root, which is three levels above src and lib alike. */
const TEMPLATE_PATH = fileURLToPath(new URL('../../../templates/report.html', import.meta.url));

/** One line under a row's status. Details are shown as sub-bullets, such as an affected record's fields. */
type ReportLine = { text: string; details: string[] };

type ReportRow = {
  no: string;
  validation: string;
  status: string;
  /** Report text, warning text, or one line per affected record. Never capped. */
  lines: ReportLine[];
  /** Filled only when the validation failed. */
  severity: Severity | '';
  impact: string;
  remediation: string;
};

export type ReportGroup = {
  label: string;
  rows: ReportRow[];
};

export type ReportTable = { columns: string[]; rows: string[][] };

/** A titled list of values, such as missing record ids. Never capped. */
export type ReportList = { label: string; items: string[] };

/** One titled part of a section: notes, an optional table, and lists. */
export type ReportBlock = {
  heading: string;
  /** True for a heading that groups other blocks, such as a compile job. It is drawn larger. */
  major?: boolean;
  notes: string[];
  table: ReportTable | null;
  lists: ReportList[];
};

/** A page section that is not a validation table: settings, notes, tables, and blocks. */
export type ReportSection = {
  heading: string;
  facts: Array<{ label: string; value: string }>;
  notes: string[];
  tables: ReportTable[];
  blocks: ReportBlock[];
};

export type ReportData = {
  title: string;
  command: string;
  generatedAt: string;
  status: string;
  summary: string;
  /** Extra cards under the title, such as the cart id. */
  context: Array<{ label: string; value: string }>;
  groups: ReportGroup[];
  /** Content that is not validation rows, such as compiled-data counts. */
  sections?: ReportSection[];
};

type RowInput = { test: string; id?: string; finding: Finding };

/**
 * Translate a diagnostic status into its PASS, FAIL, or TOOL_ERROR text.
 *
 * @param status Status of one finding
 *
 */
function statusText(status: DiagnosticStatus): string {
  if (status === 'pass') return sharedMessages.getMessage('results.pass');
  if (status === 'error') return sharedMessages.getMessage('results.error');
  return sharedMessages.getMessage('results.fail');
}

/**
 * One `field=value` entry for each field of an affected record, omitting the id.
 *
 * @param record Affected record whose fields other than id are formatted
 *
 */
function recordDetail(record: AffectedRecord): string[] {
  return Object.entries(record)
    .filter(([key, value]) => key !== 'id' && value !== undefined)
    .map(([key, value]) => `${key}=${String(value)}`);
}

/**
 * Split text into trimmed lines, dropping blanks and any leading dash.
 *
 * @param text Report or message body
 *
 */
function textLines(text: string): ReportLine[] {
  return text
    .split('\n')
    .map((line) => line.trim().replace(/^- /, ''))
    .filter((line) => line.length > 0)
    .map((line) => ({ text: line, details: [] }));
}

/**
 * The lines shown under a row's status: report text for a pass, and every affected record for a failure.
 *
 * @param test Validation text for this row, left out when it repeats the finding message
 * @param finding Outcome whose message, report, and affected records fill the lines
 *
 */
function resultLines(test: string, finding: Finding): ReportLine[] {
  const report = finding.details?.report ?? '';
  if (finding.status === 'pass') return textLines(report);
  const records = (finding.affectedRecords ?? []).map((record) => ({
    text: `id=${record.id}`,
    details: recordDetail(record),
  }));
  if (records.length > 0) return records;
  return finding.message && finding.message !== test ? textLines(finding.message) : [];
}

/**
 * Number the rows of one group and attach each failed row's severity, impact, and remediation.
 *
 * @param inputs Validation text, validation id, and finding for each row
 * @param validations Map of the command whose ids the rows use
 *
 */
function toRows(inputs: RowInput[], validations: Record<string, ValidationEntry>): ReportRow[] {
  return inputs.map(({ test, id, finding }, index) => {
    const risk = finding.status === 'fail' ? (id ? validations[id] : undefined) : undefined;
    return {
      no: String(index + 1),
      validation: test,
      status: statusText(finding.status),
      lines: resultLines(test, finding),
      severity: risk?.severity ?? '',
      impact: risk?.impact ?? '',
      remediation: risk?.remediation ?? '',
    };
  });
}

/**
 * Pair each finding with its validation label. A single failure is repeated when several labels share it.
 *
 * @param check Cart check whose validations and findings are zipped into rows
 *
 */
function cartRowInputs(check: RecordCheckGroup['checks'][number]): RowInput[] {
  const refs = check.validations ?? [];
  const only = check.findings.length === 1 ? check.findings[0] : undefined;
  if (only && refs.length > 1 && only.status !== 'pass') {
    return refs.map((ref) => ({ test: ref.label, id: ref.id, finding: only }));
  }
  return check.findings.map((finding, index) => {
    const ref = refs[index];
    return { test: ref?.label ?? finding.message, id: ref?.id, finding };
  });
}

/**
 * Report groups for check-cart, one per object.
 *
 * @param groups Cart object groups in display order
 *
 */
export function cartReportGroups(groups: RecordCheckGroup[]): ReportGroup[] {
  return groups.map((group) => ({
    label: group.label,
    rows: toRows(
      group.checks.flatMap((check) => cartRowInputs(check)),
      CART_VALIDATIONS
    ),
  }));
}

/**
 * Report groups for check-catalog, one per object.
 *
 * @param checks Numbered catalog checks in display order
 *
 */
export function catalogReportGroups(checks: NumberedCheck[]): ReportGroup[] {
  return checks.map((check) => ({
    label: check.label,
    rows: toRows(
      check.items.map((item) => ({ test: item.label, id: item.id, finding: item.finding })),
      CATALOG_VALIDATIONS
    ),
  }));
}

/**
 * Put the run's data into the template. The JSON is made safe for a script tag, so no value can close it.
 *
 * @param data Everything the page shows
 * @param template Template text. Defaults to templates/report.html
 *
 */
export function renderReport(data: ReportData, template: string = readFileSync(TEMPLATE_PATH, 'utf8')): string {
  const json = JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  // split and join, because String.replace would read $ sequences in the data as patterns.
  return template.split(DATA_TOKEN).join(json);
}

/**
 * `<command>_report_<dd-mm-yyyy-hh-mm-ss>.html` for the moment the command started. Hyphens keep the name valid on Windows.
 *
 * @param command Command name used as the file prefix
 * @param now Moment the command started. Defaults to the current time
 *
 */
export function reportFileName(command: string, now: Date = new Date()): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  const stamp = `${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${now.getFullYear()}-${pad(now.getHours())}-${pad(
    now.getMinutes()
  )}-${pad(now.getSeconds())}`;
  return `${command}_report_${stamp}.html`;
}

/**
 * Write the report into the current working directory.
 *
 * @param command Command name used in the file name and the page
 * @param data Report content
 * @param options Directory and time, which tests override
 *
 */
export function writeReport(
  command: string,
  data: Omit<ReportData, 'command' | 'generatedAt'>,
  options: { directory?: string; now?: Date } = {}
): string {
  const now = options.now ?? new Date();
  const path = join(options.directory ?? process.cwd(), reportFileName(command, now));
  writeFileSync(path, renderReport({ ...data, command, generatedAt: now.toLocaleString() }));
  return path;
}
