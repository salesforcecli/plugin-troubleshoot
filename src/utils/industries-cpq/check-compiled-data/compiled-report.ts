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
import type { ReportBlock, ReportList, ReportSection, ReportTable } from '../html-report.js';
import {
  CompiledCount,
  CompiledDataReport,
  CompiledStep,
  layoutCompiledJobs,
  SnapshotInfo,
} from './compiled-data-validation.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const messages = Messages.loadMessages(
  '@salesforce/plugin-troubleshoot',
  'troubleshoot.industries-cpq.check-compiled-data'
);

const STANDARD_OBJECTS = new Set(['Product2', 'PricebookEntry']);

export type PriceListRef = {
  id: string;
  name: string;
};

/** One price list's report, with the label shown in its section heading. */
export type PriceListReport = {
  label: string;
  report: CompiledDataReport;
  /** True when this report also carries the org-wide jobs. */
  showOrgJobs: boolean;
};

export type CompiledReportInput = {
  namespace: string;
  priceLists: PriceListReport[];
  /** Org-wide report with the stale and unreadable keys merged across price lists. */
  orgReport: CompiledDataReport | undefined;
  inactive: string[];
};

/**
 * Prefer the price list name with its id, or the id alone when the name is blank.
 *
 * @param priceList Price list id and name used in headings
 *
 */
export function priceListLabel(priceList: PriceListRef): string {
  if (priceList.name === '') return priceList.id;
  return `${priceList.name} (${priceList.id})`;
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
 * Use the step title, rewriting the namespace when the step names a cache type.
 *
 * @param step Compile step whose title is the heading
 * @param namespace Package namespace substituted into a cache-type title
 *
 */
function stepHeading(step: CompiledStep, namespace: string): string {
  if (step.cacheType) return applyCpqNamespace(step.title, namespace);
  return step.title;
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
 * Eligible, compiled, missing, excluded, and snapshot values for one count row.
 *
 * @param item Count row converted into table cells
 *
 */
function metricCells(item: CompiledCount): string[] {
  return [String(item.source), String(item.cache), String(item.missing), String(item.excluded), snapshotCell(item)];
}

/** Column headings for the eligible, compiled, missing, excluded, and snapshot counts. */
function metricColumns(): string[] {
  return [
    messages.getMessage('table.eligible'),
    messages.getMessage('table.compiled'),
    messages.getMessage('table.missing'),
    messages.getMessage('table.excluded'),
    messages.getMessage('table.snapshot'),
  ];
}

/**
 * Missing and excluded id lists for one count row, left out when empty.
 *
 * @param item Count row whose ids are listed
 * @param groupedRule When true, headings name the rule type instead of the object
 * @param namespace Package namespace applied to the object label
 *
 */
function idLists(item: CompiledCount, groupedRule: boolean, namespace: string): ReportList[] {
  const label = groupedRule ? item.detail ?? item.check : entityLabel(item, namespace);
  const lists: ReportList[] = [
    {
      label: groupedRule
        ? messages.getMessage('results.missingRule', [label])
        : `${messages.getMessage('results.missingHeading')}: ${label}`,
      items: item.missingIds,
    },
    {
      label: groupedRule
        ? messages.getMessage('results.excludedRule', [label])
        : `${messages.getMessage('results.excludedHeading')}: ${label}`,
      items: item.excludedIds.map((excluded) => `${excluded.id} (${excluded.reason})`),
    },
  ];
  return lists.filter((list) => list.items.length > 0);
}

/**
 * One block per step: its counts as a table, and the missing and excluded ids.
 *
 * @param step Compile step whose counts are shown
 * @param namespace Package namespace applied to titles and object names
 *
 */
function stepBlock(step: CompiledStep, namespace: string): ReportBlock {
  const grouped = step.cacheType !== null;
  const table: ReportTable = grouped
    ? {
        columns: [messages.getMessage('table.ruleType'), ...metricColumns()],
        rows: step.counts.map((item) => [item.detail ?? item.check, ...metricCells(item)]),
      }
    : { columns: metricColumns(), rows: [metricCells(step.counts[0])] };
  return {
    heading: stepHeading(step, namespace),
    notes: [],
    table,
    lists: step.counts.flatMap((item) => idLists(item, grouped, namespace)),
  };
}

/**
 * Compile settings, then each job's steps, for one price list.
 *
 * @param entry Price list report to show
 * @param namespace Package namespace applied to titles and object names
 *
 */
function priceListSection(entry: PriceListReport, namespace: string): ReportSection {
  const { report } = entry;
  const section: ReportSection = {
    heading: messages.getMessage('results.header', [entry.label]),
    facts: [],
    notes: [],
    tables: [],
    blocks: [],
  };
  if (report.error) section.notes.push(report.error);
  const counts = report.counts.filter((item) => entry.showOrgJobs || item.scope === 'price-list');
  for (const layout of layoutCompiledJobs(counts)) {
    section.blocks.push({ heading: layout.job, major: true, notes: [], table: null, lists: [] });
    for (const step of layout.steps) section.blocks.push(stepBlock(step, namespace));
  }
  if (report.status !== 'error' && !counts.some((item) => item.missingIds.length > 0)) {
    section.notes.push(messages.getMessage('results.noneMissing'));
  }
  return section;
}

/**
 * Snapshot status, snapshot usage, and the stale and unreadable cache keys that belong to no price list.
 *
 * @param report Org-wide report, with stale and unreadable keys merged across price lists
 *
 */
function orgSection(report: CompiledDataReport): ReportSection {
  const snapshots: ReportTable = {
    columns: [
      messages.getMessage('table.snapshotId'),
      messages.getMessage('table.recordId'),
      messages.getMessage('table.status'),
      messages.getMessage('table.name'),
      messages.getMessage('table.effectiveEnd'),
    ],
    rows: report.snapshots.map((snapshot) => [
      snapshot.snapshotId,
      snapshot.recordId,
      snapshot.status,
      snapshot.name ?? '',
      snapshot.effectiveEndDate ?? '',
    ]),
  };
  const notes = [messages.getMessage('results.snapshotUsage')];
  if (report.selectedSnapshotIds.length === 0) notes.push(messages.getMessage('results.noSelectedSnapshot'));
  for (const snapshotId of report.selectedSnapshotIds) {
    const match = report.snapshots.find((snapshot) => snapshot.snapshotId === snapshotId);
    notes.push(
      match
        ? messages.getMessage('results.selectedSnapshotDetail', [snapshotId, snapshotDetail(match)])
        : messages.getMessage('results.selectedSnapshot', [snapshotId])
    );
  }
  const keys: ReportList[] = [
    { label: messages.getMessage('results.stale'), items: report.staleCacheKeys },
    { label: messages.getMessage('results.unreadable'), items: report.unreadableCacheKeys },
  ];
  return {
    heading: messages.getMessage('results.orgHeader'),
    facts: [],
    notes: [],
    tables: [],
    blocks: [
      {
        heading: messages.getMessage('results.snapshots'),
        major: true,
        notes: [...(report.snapshots.length === 0 ? [messages.getMessage('results.noSnapshots')] : []), ...notes],
        table: report.snapshots.length === 0 ? null : snapshots,
        lists: [],
      },
      { heading: '', notes: [], table: null, lists: keys.filter((list) => list.items.length > 0) },
    ],
  };
}

/**
 * Every section of the compiled-data report: price lists, org-wide data, and skipped price lists.
 *
 * @param input Reports and skipped price lists from one run
 *
 */
export function compiledReportSections(input: CompiledReportInput): ReportSection[] {
  const sections = input.priceLists.map((entry) => priceListSection(entry, input.namespace));
  if (input.orgReport) sections.push(orgSection(input.orgReport));
  if (input.inactive.length > 0) {
    sections.push({
      heading: messages.getMessage('results.inactivePriceLists', [String(input.inactive.length)]),
      facts: [],
      notes: [],
      tables: [],
      blocks: [
        {
          heading: '',
          notes: [],
          table: null,
          lists: [{ label: messages.getMessage('results.priceLists'), items: input.inactive }],
        },
      ],
    });
  }
  return sections;
}
