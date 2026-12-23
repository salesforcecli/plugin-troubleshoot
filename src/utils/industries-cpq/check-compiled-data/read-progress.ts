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
import { applyCpqNamespace } from '../cpq-namespace.js';
import { QueryLogEntry } from './compiled-data-validation.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages(
  '@salesforce/plugin-troubleshoot',
  'troubleshoot.industries-cpq.check-compiled-data'
);

type Spinner = { start: (message: string) => void; stop: (message?: string) => void };

/** A cache type such as compiledAdvancedRule or cartCompiledOfferHierarchy, as opposed to an object name. */
const CACHE_TYPE = /^(cart)?compiled/i;

/** Drop the chunk and key-range suffixes, so every read of one object has the same name. */
const RANGE_SUFFIX = / \(\d+ of \d+\)$| keys \d+-\d+ of \d+$/;

/**
 * One spinner line for each object a compile job fetches, in the order the reads start, then one line naming the
 * CachedAPIResponse__c types the job was compared with. Each line ends with a check mark when the next one starts,
 * and a blank line separates the jobs.
 */
export class ReadProgress {
  private started = false;
  private printed = false;
  private active = false;
  private job: string | null = null;
  private readonly objects = new Set<string>();
  private readonly cacheTypes: string[] = [];
  private readonly skipped: string[] = [];

  /**
   * Track the job being read and show each read as it starts.
   *
   * @param spinner Spinner of the running command
   * @param print Writes one plain line to the terminal
   * @param enabled False when the output is JSON, so nothing is printed
   * @param namespace Package namespace applied to object names
   *
   */
  public constructor(
    private readonly spinner: Spinner,
    private readonly print: (line: string) => void,
    private readonly enabled: boolean,
    private readonly namespace: string
  ) {}

  /**
   * Show a fetch line for an object not yet named in this job, and note cache types for the comparison line.
   *
   * @param entry Read the validation is about to start
   *
   */
  public advance(entry: QueryLogEntry): void {
    if (!this.enabled) return;
    if (this.started && entry.job !== this.job) {
      this.compare();
      this.close('✅');
      this.print('');
    }
    this.started = true;
    this.job = entry.job;
    const reads = entry.reads.replace(RANGE_SUFFIX, '');
    const name = applyCpqNamespace(reads, this.namespace);
    if (entry.skipped) {
      if (!this.skipped.includes(name)) this.skipped.push(name);
      return;
    }
    if (CACHE_TYPE.test(reads)) {
      if (!this.cacheTypes.includes(name)) this.cacheTypes.push(name);
      return;
    }
    if (this.objects.has(name)) return;
    this.objects.add(name);
    this.open(messages.getMessage('progress.fetch', [name]));
  }

  /**
   * Start the block of one price list with its own heading, after closing the previous block.
   *
   * @param label Price list name and id
   *
   */
  public priceList(label: string): void {
    if (!this.enabled) return;
    this.compare();
    this.close('✅');
    if (this.printed) this.print('');
    this.print(messages.getMessage('progress.priceList', [label]));
    this.printed = true;
    this.started = false;
    this.job = null;
  }

  /**
   * Close the line that is running, after naming the cache types of the last job when the run succeeded.
   *
   * @param mark Text printed after the label
   *
   */
  public finish(mark = '✅'): void {
    if (!this.enabled) return;
    if (mark === '✅') this.compare();
    this.close(mark);
    this.objects.clear();
    this.cacheTypes.length = 0;
    this.skipped.length = 0;
  }

  /** Show the line that names the cache types the finished job was compared with. */
  private compare(): void {
    if (this.cacheTypes.length > 0) {
      const key = this.cacheTypes.length === 1 ? 'progress.compare' : 'progress.compare.many';
      this.open(messages.getMessage(key, [this.cacheTypes.join(', ')]));
    }
    for (const name of this.skipped) {
      if (this.cacheTypes.includes(name)) continue;
      this.close('✅');
      this.print(messages.getMessage('progress.skipped', [name]));
      this.printed = true;
    }
    this.objects.clear();
    this.cacheTypes.length = 0;
    this.skipped.length = 0;
  }

  /**
   * Close the running line, then start a new one.
   *
   * @param label Text of the new spinner line
   *
   */
  private open(label: string): void {
    this.close('✅');
    this.spinner.start(label);
    this.active = true;
    this.printed = true;
  }

  /**
   * Stop the running spinner line.
   *
   * @param mark Text printed after the label
   *
   */
  private close(mark: string): void {
    if (!this.active) return;
    this.spinner.stop(mark);
    this.active = false;
  }
}
