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

import { DiagnosticResult, Finding } from '../types/diagnostic-results.js';

type MessageSet = {
  getMessage(name: string, args?: string[]): string;
};

export function resultFrom(
  findings: Finding[],
  label: string,
  context: Omit<DiagnosticResult, 'status' | 'summary' | 'findings'> = {}
): DiagnosticResult {
  const failed = findings.filter((finding) => finding.status === 'fail').length;
  return {
    ...context,
    status: failed > 0 ? 'fail' : 'pass',
    summary:
      failed > 0
        ? `Found ${failed} issue(s) in ${label}`
        : findings.length > 0
        ? `All ${label} passed`
        : `No ${label} ran`,
    findings,
  };
}

export type CatalogCheck = {
  label: string;
  findings: Finding[];
};

export type NumberedCheckItem = {
  label: string;
  finding: Finding;
};

export type NumberedCheck = {
  label: string;
  items: NumberedCheckItem[];
};

export type CatalogGroup = {
  title: string;
  checks: NumberedCheck[];
};

export type CatalogPrinter = {
  styledHeader: (text: string) => void;
  log: (message: string) => void;
  logSuccess: (message: string) => void;
  warn: (message: string) => void;
};

export function beginCatalogDisplay(printer: CatalogPrinter, messages: MessageSet): void {
  printer.styledHeader(messages.getMessage('results.header'));
}

export function displayCatalogGroup(printer: CatalogPrinter, group: CatalogGroup, groupNumber: number): void {
  printer.log(`${groupNumber}. ${group.title}`);
  group.checks.forEach((check, checkIndex) => {
    const checkNumber = `${groupNumber}.${checkIndex + 1}`;
    printer.log(`    ${checkNumber}. ${check.label}`);
    check.items.forEach((item, itemIndex) => {
      printer.log(`        ${checkNumber}.${itemIndex + 1}. ${item.label}`);
      logCatalogFinding(printer, item.finding, '            ');
    });
  });
  printer.log('');
}

export function displayCatalogSummary(printer: CatalogPrinter, messages: MessageSet, result: DiagnosticResult): void {
  const statusLine = `${messages.getMessage('results.status')}: ${result.status.toUpperCase()}`;
  const summaryLine = `${messages.getMessage('results.summary')}: ${result.summary}`;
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

export function displayRecordChecks(
  log: (message: string) => void,
  messages: MessageSet,
  result: DiagnosticResult,
  groups: RecordCheckGroup[],
  headerArg?: string
): void {
  log(`\n${messages.getMessage('results.header', headerArg === undefined ? undefined : [headerArg])}`);
  log(`${messages.getMessage('results.status')}: ${result.status.toUpperCase()}`);
  log(`${messages.getMessage('results.summary')}: ${result.summary}\n`);
  groups.forEach((group, index) => {
    log(`${index + 1}. ${group.label}`);
    for (const check of group.checks) {
      log(`   - ${check.label}`);
      logFindings(log, check.findings, '     ');
    }
    log('');
  });
}

function logFindings(log: (message: string) => void, findings: Finding[], indent: string): void {
  if (findings.length === 0) {
    log(`${indent}No checks ran.`);
    return;
  }
  for (const finding of findings) {
    log(`${indent}[${finding.status.toUpperCase()}] ${finding.message}`);
    logAffectedRecords(log, finding, indent);
  }
}

function logCatalogFinding(printer: CatalogPrinter, finding: Finding, indent: string): void {
  if (finding.status === 'pass') {
    printer.logSuccess(`${indent}[PASS] ${finding.message}`);
  } else if (finding.status === 'warning') {
    printer.warn(`${indent}${finding.message}`);
  } else {
    printer.log(`${indent}[FAIL] ${finding.message}`);
  }
  logAffectedRecords(printer.log, finding, indent);
}

function logAffectedRecords(log: (message: string) => void, finding: Finding, indent: string): void {
  if (!finding.affectedRecords || finding.affectedRecords.length === 0) {
    return;
  }
  for (const record of finding.affectedRecords.slice(0, 10)) {
    const details = Object.entries(record)
      .filter(([key]) => key !== 'id')
      .map(([key, value]) => `${key}=${String(value)}`)
      .join(', ');
    log(`${indent}  - id=${record.id}${details ? ` (${details})` : ''}`);
  }
  if (finding.affectedRecords.length > 10) {
    log(`${indent}  ... and ${finding.affectedRecords.length - 10} more`);
  }
}
