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

import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Messages } from '@salesforce/core';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const sharedMessages = Messages.loadMessages('@salesforce/plugin-troubleshoot', 'shared');

/** Ids, keys, and related lines shown for one check before the terminal stops. */
export const FAIL_ID_PRINT_LIMIT = 100;

export type FailIdLog = {
  add(check: string, id: string, detail?: string): void;
  /** Write every collected id. Returns the path, or null when nothing failed or no output directory was given. */
  finish(): string | null;
};

/**
 * `<command>_fail-ids_<dd-mm-yyyy-hh-mm-ss>.txt` for the moment the command started. Hyphens keep the name valid on Windows.
 *
 * @param command Command name used as the file prefix
 * @param now Moment the command started. Defaults to the current time
 *
 */
export function failIdFileName(command: string, now: Date = new Date()): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  const stamp = `${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${now.getFullYear()}-${pad(now.getHours())}-${pad(
    now.getMinutes()
  )}-${pad(now.getSeconds())}`;
  return `${command}_fail-ids_${stamp}.txt`;
}

/**
 * Terminal suffix after a capped id list.
 *
 * The plus is added here. A leading `+` or `-` in the message file is a Markdown list marker, so the loader removes it.
 *
 * @param hidden Count of ids left off the terminal
 *
 */
export function moreText(hidden: number): string {
  return `+ ${sharedMessages.getMessage('results.moreLines', [String(hidden)])}`;
}

/**
 * Keep the first 100 lines and report how many were left off the terminal.
 *
 * @param lines Full list that may be longer than the terminal cap
 * @param limit Maximum lines kept on screen. Defaults to 100 and no caller overrides it
 *
 */
export function capPrintedLines(lines: string[], limit = FAIL_ID_PRINT_LIMIT): { shown: string[]; hidden: number } {
  if (lines.length <= limit) return { shown: lines, hidden: 0 };
  return { shown: lines.slice(0, limit), hidden: lines.length - limit };
}

/**
 * Join capped lines and append `+ <n> more` when the list is longer than the terminal limit.
 *
 * @param lines Full list joined for the terminal
 *
 */
export function capJoinedLines(lines: string[]): string {
  const { shown, hidden } = capPrintedLines(lines);
  if (hidden === 0) return shown.join('\n');
  return [...shown, moreText(hidden)].join('\n');
}

/**
 * Collect failure ids for one command run and write them once, only when an output directory is given.
 *
 * @param options Command name, optional output directory, and optional start time used in the file name
 *
 */
export function createFailIdLog(options: { command: string; directory?: string; now?: Date }): FailIdLog {
  const entries: string[] = [];
  let path: string | null = null;
  return {
    /**
     * Append one failed or warning id.
     *
     * @param check Check name written in the first column
     * @param id Salesforce id or other key written in the second column
     * @param detail Optional field text written in the third column
     *
     */
    add(check: string, id: string, detail?: string): void {
      entries.push(detail ? `${check}\t${id}\t${detail}` : `${check}\t${id}`);
    },
    finish(): string | null {
      if (path) return path;
      if (entries.length === 0 || !options.directory) return null;
      path = join(options.directory, failIdFileName(options.command, options.now ?? new Date()));
      writeFileSync(path, '');
      const chunkSize = 5000;
      for (let index = 0; index < entries.length; index += chunkSize) {
        appendFileSync(path, `${entries.slice(index, index + chunkSize).join('\n')}\n`);
      }
      return path;
    },
  };
}
