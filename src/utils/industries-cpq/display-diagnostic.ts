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
import { DiagnosticResult, DiagnosticStatus, Finding } from '../../types/diagnostic-results.js';
import { ValidationRef } from './validation-risk.js';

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
  /** Validations, paired with findings in order. Each has the id of its severity entry and its Validation-column text. */
  validations?: ValidationRef[];
};

export type NumberedCheckItem = {
  /** Stable id of the validation, which keys its severity, impact, and remediation. */
  id?: string;
  label: string;
  finding: Finding;
};

export type NumberedCheck = {
  label: string;
  items: NumberedCheckItem[];
};

type ResultsPrinter = {
  log: (message: string) => void;
};

export type CatalogPrinter = ResultsPrinter & {
  styledHeader: (text: string) => void;
  logSuccess: (message: string) => void;
};

/**
 * Translate a diagnostic status into its PASS, FAIL, or TOOL_ERROR text.
 *
 * @param status pass, fail, or error from a finding or the overall result
 *
 */
function statusLabel(status: DiagnosticStatus): string {
  if (status === 'pass') return sharedMessages.getMessage('results.pass');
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

type CheckSpinner = { start: (message: string) => void; stop: (message?: string) => void };

/**
 * Run one group of checks under a spinner line that ends "<label>... ✅", or "❌" when the checks throw.
 *
 * @param spinner Spinner of the running command
 * @param show False when the output is JSON, so nothing is printed
 * @param label Line that names what is being checked
 * @param work Loads the records and runs the checks
 *
 */
export async function withCheckLine<T>(
  spinner: CheckSpinner,
  show: boolean,
  label: string,
  work: () => Promise<T>
): Promise<T> {
  if (show) spinner.start(label);
  try {
    const result = await work();
    if (show) finishCheckLine(spinner);
    return result;
  } catch (error) {
    if (show) spinner.stop('❌');
    throw error;
  }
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
 * Print the overall status, the summary, and where the HTML report was written. The success style is used only when every check passed.
 *
 * @param printer Output for the three lines
 * @param result Combined status and summary already computed for the command
 * @param reportFile Path of the HTML report, printed last
 *
 */
export function displayRunSummary(
  printer: Pick<CatalogPrinter, 'log' | 'logSuccess'>,
  result: Pick<DiagnosticResult, 'status' | 'summary'>,
  reportFile: string
): void {
  const statusLine = `${sharedMessages.getMessage('results.status')}: ${statusLabel(result.status)}`;
  const summaryLine = `${sharedMessages.getMessage('results.summary')}: ${result.summary}`;
  if (result.status === 'pass') {
    printer.logSuccess(statusLine);
    printer.logSuccess(summaryLine);
  } else {
    printer.log(statusLine);
    printer.log(summaryLine);
  }
  printer.log(sharedMessages.getMessage('results.reportFile', [reportFile]));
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
