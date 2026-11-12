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

import { clearScreenDown, cursorTo, moveCursor } from 'node:readline';
import ansis from 'ansis';
import { applyCpqNamespace } from '../cpq-namespace.js';
import type { QueryLogEntry } from './compiled-data-validation.js';

/** Print compile-job progress on stderr, one line per query. */
export class CompiledStepLog {
  private pending: string | undefined;
  private job: string | null | undefined;
  private step: string | null | undefined;

  /** Remember whether progress lines should be written. */
  public constructor(private readonly enabled: boolean) {}

  /** Finish the previous progress line and start the line for this query. */
  public advance(entry: QueryLogEntry, namespace = 'vlocity_cmt'): void {
    if (!this.enabled) return;
    this.finishPending(true);
    this.writeGroup(entry, namespace);
    this.pending = progressLine(entry);
    if (process.stderr.isTTY) process.stderr.write(this.pending);
  }

  /** Mark the current progress line as finished. */
  public complete(): void {
    this.finishPending(true);
  }

  /** Clear the current progress line without a success mark. */
  public abandon(): void {
    this.finishPending(false);
  }

  /** Print the compile job and step headings when the query moves to a new group. */
  private writeGroup(entry: QueryLogEntry, namespace: string): void {
    if (entry.job !== this.job) {
      this.job = entry.job;
      this.step = undefined;
      if (entry.job) process.stderr.write(`\n${entry.job}\n`);
    }
    const step = entry.step === null ? null : applyCpqNamespace(entry.step, namespace);
    if (step !== null && step !== this.step) {
      this.step = step;
      process.stderr.write(`- ${step}\n`);
    }
  }

  /** Replace the in-progress line with a finished line, adding a tick when the query succeeded. */
  private finishPending(succeeded: boolean): void {
    if (!this.enabled || this.pending === undefined) return;
    const shown = this.pending;
    this.pending = undefined;
    const mark = succeeded ? ` ${greenTick()}` : '';
    if (!process.stderr.isTTY) {
      process.stderr.write(`${shown}${mark}\n`);
      return;
    }
    const width = process.stderr.columns ?? 80;
    const up = width > 0 ? Math.floor((shown.length - 1) / width) : 0;
    if (up > 0) moveCursor(process.stderr, 0, -up);
    cursorTo(process.stderr, 0);
    clearScreenDown(process.stderr);
    process.stderr.write(`${shown}${mark}\n`);
  }
}

/** Format one query as a bullet of the validation and the object it reads. */
function progressLine(entry: QueryLogEntry): string {
  const text = bullet(`${entry.validation} (${entry.reads})`);
  return entry.job === null ? text : `  ${text}`;
}

/** Prefix a progress line with a bullet. */
function bullet(text: string): string {
  return `• ${text}`;
}

/** Return a green check mark on a color terminal, or a plain mark otherwise. */
function greenTick(): string {
  if (process.env.NO_COLOR || !process.stderr.isTTY) return '✔';
  return ansis.green('✔');
}
