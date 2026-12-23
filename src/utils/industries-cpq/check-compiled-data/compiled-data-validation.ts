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
import { escapeSoqlString, isFalse, isTrue } from '../salesforce-query.js';

Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
const sharedMessages = Messages.loadMessages('@salesforce/plugin-troubleshoot', 'shared');
const validationMessages = Messages.loadMessages(
  '@salesforce/plugin-troubleshoot',
  'troubleshoot.industries-cpq.check-compiled-data'
);

/** Look up the text of one validation or progress label. */
function validationLabel(key: string, tokens: string[] = []): string {
  return validationMessages.getMessage(`validation.${key}`, tokens);
}

const ID_CHUNK = 200;
const PAYLOAD_CHUNK = 20;
const MAX_CHILD_DEPTH = 12;

const HIERARCHY_CART = 'cartCompiledOfferHierarchy';
const HIERARCHY_DC = 'compiledOfferHierarchy';
const HIERARCHY_PRODUCTS = 'compiledOfferHierarchyProducts';
const PRICE_CART = 'cartCompiledPricingData';
const PRICE_DC = 'compiledPricingData';
const PROMO = 'compiledPromotionData';
const PROMO_CART = 'cartCompiledPromotionData';
const PROMO_ITEM = 'compiledPromoItemData';
const ADVANCED = 'compiledAdvancedRule';
const CONTEXT = 'compiledContextRule';
const CONTEXT_DIM = 'compiledContextDimension';
const CONTEXT_DIM_KEY = 'contextDimensions';
const GROUP_KEY_CACHE = 'ProductGroupKeysToRuleIdsMap';
const BUNDLE_KEYS = ['EligibilityRules', 'AvailabilityRules', 'OrderAttributesConfiguration'] as const;
const SEQUENCE_KEYS = ['pricelist-pbeid-sequence key', 'pricebook-pbeid-sequence key'] as const;
const CACHE_TYPES = [
  HIERARCHY_CART,
  HIERARCHY_DC,
  HIERARCHY_PRODUCTS,
  PRICE_CART,
  PRICE_DC,
  PROMO,
  PROMO_CART,
  PROMO_ITEM,
  ADVANCED,
  CONTEXT,
  CONTEXT_DIM,
] as const;
const RULE_TYPES = ['Configuration', 'Eligibility', 'Availability', 'Attributes Configuration'] as const;
const PRICE_BUCKETS = new Set(['charges', 'adjustments', 'overrides']);
const DIMENSION_KEYS = new Set(['contextDimensionId', 'dimensionId', 'dimensionCode', 'contextDimensionCode']);
const JOB_RULES = 'Compile Rules';
const JOB_CONTEXT = 'Compile Context Rules';
const JOB_PCP = 'Compile Product Configure Procedure';
const JOB_MAPPERS = 'Compile Mappers';
const JOB_HIERARCHY = 'Compile Product Hierarchy';
const JOB_RANGES = 'Create Compiled PriceList to PBE Ranges';
const JOB_PROMOTIONS = 'Compile Promotions';
const JOB_PROMO_ITEMS = 'Compile Promotion Items';
const JOB_PRICING = 'Compile Pricing';
const JOB_ORDER = [
  JOB_RULES,
  JOB_CONTEXT,
  JOB_PCP,
  JOB_MAPPERS,
  JOB_HIERARCHY,
  JOB_RANGES,
  JOB_PROMOTIONS,
  JOB_PROMO_ITEMS,
  JOB_PRICING,
];
const RULE_CACHE_TYPE = 'compiledAdvancedRule';
const RULE_CHECK_ORDER = [
  'Configuration rules',
  'Eligibility rules',
  'Availability rules',
  'Attribute configuration rules',
] as const;
const RULE_CHECKS = new Set<string>(RULE_CHECK_ORDER);

const CHECK_JOB: Record<string, string> = {
  'Configuration rules': JOB_RULES,
  'Product relationships': JOB_RULES,
  'Rule filters': JOB_RULES,
  'Eligibility rules': JOB_RULES,
  'Availability rules': JOB_RULES,
  'Attribute configuration rules': JOB_RULES,
  'Product group keys': JOB_RULES,
  'Context rules': JOB_CONTEXT,
  'Context dimensions': JOB_CONTEXT,
  'Standalone product configuration procedures': JOB_PCP,
  'Procedure entity filters': JOB_PCP,
  'Asset to Order': JOB_MAPPERS,
  'Asset to Quote': JOB_MAPPERS,
  'Opportunity to Quote': JOB_MAPPERS,
  'Quote to Order': JOB_MAPPERS,
  'Order to Asset': JOB_MAPPERS,
  'Offer hierarchy roots': JOB_HIERARCHY,
  'Offer hierarchy children': JOB_HIERARCHY,
  Overrides: JOB_HIERARCHY,
  Attributes: JOB_HIERARCHY,
  'Pricebook entries': JOB_RANGES,
  Promotions: JOB_PROMOTIONS,
  'Promotion items': JOB_PROMO_ITEMS,
  'Price list entries': JOB_PRICING,
  'Time plans': JOB_PRICING,
  'Time policies': JOB_PRICING,
};
const MAPPER_SCENARIOS: Array<{ id: string; label: string; sources: string[]; destinations: string[] }> = [
  { id: 'AssetToOrder', label: 'Asset to Order', sources: ['asset', 'account'], destinations: ['order', 'orderitem'] },
  {
    id: 'AssetToQuote',
    label: 'Asset to Quote',
    sources: ['asset', 'account'],
    destinations: ['quote', 'quotelineitem'],
  },
  {
    id: 'OpportunityToQuote',
    label: 'Opportunity to Quote',
    sources: ['opportunity', 'opportunitylineitem'],
    destinations: ['quote', 'quotelineitem'],
  },
  {
    id: 'QuoteToOrder',
    label: 'Quote to Order',
    sources: ['quote', 'quotelineitem'],
    destinations: ['order', 'orderitem'],
  },
  {
    id: 'OrderToAsset',
    label: 'Order to Asset',
    sources: ['order', 'orderitem'],
    destinations: ['asset', 'account'],
  },
];

export type SoqlRunner = (soql: string) => Promise<Array<Record<string, unknown>>>;

export type QueryLogEntry = {
  /** Compile job this read belongs to. Null for setup reads that happen before the jobs. */
  job: string | null;
  /** Step under the job. Null when one read serves every step in the job. */
  step: string | null;
  validation: string;
  reads: string;
  /** True when the key list already read at setup was searched for this cache type, so no query ran. */
  lookup?: boolean;
  /** True when the cache type was not compared because the database has no records to compare. */
  skipped?: boolean;
};

type LogScope = {
  job: string | null;
  step: string | null;
};

const PREPARE: LogScope = { job: null, step: null };

export type ProgressLog = (entry: QueryLogEntry) => void;

export type CompiledDataOptions = {
  priceListId: string;
  /**
   * When false, skip org-wide rule, mapper, and time-plan checks. Those checks do not read the price list.
   * Defaults to true.
   */
  includeOrgChecks?: boolean;
  now?: Date;
  /**
   * Holds the setup that does not depend on the price list: CPQ settings, snapshots, and the cache key
   * index. The first run fills it and later runs reuse it, so a many-price-list run reads it once.
   */
  shared?: SharedSetup;
  /** One line before each bulk job. Leave unset for quiet output, including JSON mode. */
  log?: ProgressLog;
};

type Setup = {
  features: Features;
  snapshots: SnapshotInfo[];
  active: number[];
  largest: number | null;
  index: CacheIndex;
  family: CompileFamily;
};

export type SharedSetup = { value?: Setup };

export type FeatureMode = 'custom-setting' | 'default';

export type CompileFamily = 'cart' | 'standard-dc';

export type SnapshotInfo = {
  recordId: string;
  snapshotId: string;
  status: string;
  name: string | null;
  effectiveEndDate: string | null;
};

export type CountScope = 'price-list' | 'org';

export type ExcludedId = {
  id: string;
  reason: string;
};

/** One printed step under a compile job. A step owns one or more count rows. */
export type CompiledStep = {
  /** Bullet text. The Rule__c step uses the object name; every other step uses the check name. */
  title: string;
  /** Set when several Rule__c types share one CachedAPIResponse__c Type__c. */
  cacheType: string | null;
  counts: CompiledCount[];
};

export type CompiledJobLayout = {
  job: string;
  steps: CompiledStep[];
};

/**
 * Group counts into compile jobs, then into steps.
 * Configuration, Eligibility, Availability, and Attributes Configuration share Type__c compiledAdvancedRule,
 * so they are one Rule__c step. Every other check stays its own step.
 */
export function layoutCompiledJobs(counts: CompiledCount[]): CompiledJobLayout[] {
  const jobs: string[] = [];
  for (const item of counts) {
    if (!jobs.includes(item.job)) jobs.push(item.job);
  }
  return jobs.map((job) => ({ job, steps: layoutJobSteps(counts.filter((item) => item.job === job)) }));
}

/**
 * Collapse the four advanced-rule types into one Rule__c step and leave every other check as its own
 * step.
 */
function layoutJobSteps(items: CompiledCount[]): CompiledStep[] {
  const rules = RULE_CHECK_ORDER.flatMap((check) => {
    const match = items.find((item) => item.check === check);
    return match ? [match] : [];
  });
  const steps: CompiledStep[] = [];
  let rulesPlaced = false;
  for (const item of items) {
    if (RULE_CHECKS.has(item.check)) {
      if (!rulesPlaced && rules.length > 0) {
        steps.push({ title: rules[0].entity, cacheType: RULE_CACHE_TYPE, counts: rules });
        rulesPlaced = true;
      }
      continue;
    }
    steps.push({ title: item.check, cacheType: null, counts: [item] });
  }
  return steps;
}

export type CompiledCount = {
  /** Compile job that owns this row. Sections are printed in job order. */
  job: string;
  check: string;
  /** Object API name in the vlocity_cmt namespace. Product2 and PricebookEntry are standard objects. */
  entity: string;
  /** Set when several checks read the same object, so the row stays distinct. */
  detail: string | null;
  scope: CountScope;
  source: number;
  cache: number;
  missing: number;
  excluded: number;
  snapshotScoped: boolean;
  snapshotId: string | null;
  missingIds: string[];
  excludedIds: ExcludedId[];
};

export type CompiledDataReport = {
  /** `error` means the price list could not be checked, so no pass or fail was reached. */
  status: 'pass' | 'fail' | 'error';
  summary: string;
  /** Why the price list could not be checked. Set only when status is `error`. */
  error?: string;
  priceListId: string;
  orderOnly: boolean;
  versioning: boolean;
  includeNonOrderableInPcp: boolean;
  enhancedCaching: boolean;
  compileFamily: CompileFamily;
  featureMode: FeatureMode;
  snapshots: SnapshotInfo[];
  selectedSnapshotIds: string[];
  largestSnapshotId: string | null;
  largestSnapshotStatus: string | null;
  counts: CompiledCount[];
  unreadableCacheKeys: string[];
  staleCacheKeys: string[];
  /**
   * The unreadable keys, stale keys, and snapshot ids found by the org-wide jobs alone. Present only on
   * the report that ran them. Later price lists copy these, and none of the first price list's own keys.
   */
  orgScope?: OrgScope;
};

type OrgScope = {
  unreadableCacheKeys: string[];
  staleCacheKeys: string[];
  selectedSnapshotIds: string[];
};

type Features = {
  orderOnly: boolean;
  versioning: boolean;
  includeNonOrderableInPcp: boolean;
  /** EnableEnhancedCompileCachingMode. Defaults to false when the setup row is absent. */
  enhancedCaching: boolean;
  featureMode: FeatureMode;
};

type ProductFact = {
  id: string;
  active: boolean;
  orderable: boolean;
  groupKey: string;
  lifecycle: string;
};

type PleFact = {
  id: string;
  productId: string;
  priceListId: string;
  active: boolean;
  promotionId: string;
  timePlanId: string;
  timePolicyId: string;
};

type ProcedureFact = {
  id: string;
  groupKey: string;
  filterId: string;
};

type CacheIndex = Map<string, Map<string, number[]>>;

/** The cache index of one run, which reports each cache type a compile job looks up. */
class ObservedIndex extends Map<string, Map<string, number[]>> {
  /**
   * Copy the index and call back whenever a cache type is searched.
   *
   * @param source Cache index read at setup
   * @param onLookup Called with the cache type each time it is searched
   *
   */
  public constructor(source: CacheIndex, private readonly onLookup: (typeName: string) => void) {
    super(source);
  }

  /** Report the cache type that is being searched, then return its keys. */
  public override get(typeName: string): Map<string, number[]> | undefined {
    this.onLookup(typeName);
    return super.get(typeName);
  }
}

type LoadedPayload = {
  snapshotId: number;
  /** Raw text. Kept only when the caller asked for it, because it doubles the memory of a large payload. */
  body: string | null;
  value: unknown;
};

type CheckContext = {
  query: SoqlRunner;
  now: Date;
  features: Features;
  priceListIds: Set<string>;
  active: number[];
  allowed: Set<number>;
  largest: number | null;
  index: CacheIndex;
  family: CompileFamily;
  selected: number[];
  unreadable: string[];
  stale: string[];
  /** True while the org-wide jobs run, so what they find is also recorded as org-scoped. */
  orgPhase: boolean;
  orgSelected: number[];
  orgUnreadable: string[];
  orgStale: string[];
  scopeLabel: string | null;
  payloads: PayloadStore;
  log?: ProgressLog;
  scope: LogScope;
};

/**
 * Compare eligible CPQ source records with compiled CachedAPIResponse__c rows.
 * Correlation rules are in validate-compile-data-plan.md.
 * Relationship fields must already be nested objects, which executeQuery does for bulk results.
 */
export async function validateCompiledData(
  query: SoqlRunner,
  options: CompiledDataOptions
): Promise<CompiledDataReport> {
  const now = options.now ?? new Date();
  let setup = options.shared?.value;
  const features = setup?.features ?? (await resolveFeatures(query, options));
  const priceListIds = await loadPriceListIds(query, options.priceListId, options.log);
  const includeOrg = options.includeOrgChecks !== false;
  if (!setup) {
    const loadedSnapshots = await loadSnapshots(query, now, options.log);
    const loadedActive = uniqueNumbers(loadedSnapshots.map((snapshot) => Number(snapshot.snapshotId)));
    const loadedIndex = await loadCacheIndex(query, loadedActive, options.log);
    setup = {
      features,
      snapshots: loadedSnapshots,
      active: loadedActive,
      largest: loadedActive[0] ?? null,
      index: loadedIndex,
      family: detectFamily(loadedIndex, loadedActive[0] ?? null),
    };
    if (options.shared) options.shared.value = setup;
  }
  const { snapshots, active, largest, index, family } = setup;
  const selected: number[] = [];
  const unreadable: string[] = [];
  const stale: string[] = [];
  const allowed = new Set(active);
  const largestInfo = snapshots.find((snapshot) => snapshot.snapshotId === formatDecimal(largest ?? NaN));
  const looked = new Set<string>();
  const ctx: CheckContext = {
    query,
    now,
    features,
    priceListIds,
    active,
    allowed,
    largest,
    index: new ObservedIndex(index, (typeName) => {
      const { job, step } = ctx.scope;
      if (job === null || looked.has(`${job}\n${typeName}`)) return;
      looked.add(`${job}\n${typeName}`);
      options.log?.({ job, step, validation: typeName, reads: typeName, lookup: true });
    }),
    family,
    selected,
    unreadable,
    stale,
    orgPhase: false,
    orgSelected: [],
    orgUnreadable: [],
    orgStale: [],
    scopeLabel: labelFor(active),
    payloads: new PayloadStore(
      query,
      active,
      allowed,
      (key) => {
        unreadable.push(key);
        if (ctx.orgPhase) ctx.orgUnreadable.push(key);
      },
      options.log
    ),
    log: options.log,
    scope: PREPARE,
  };
  const counts = orderCounts(await runChecks(ctx, includeOrg));
  const summarized = summarize(counts, unreadable);
  return {
    ...summarized,
    priceListId: options.priceListId,
    orderOnly: features.orderOnly,
    versioning: features.versioning,
    includeNonOrderableInPcp: features.includeNonOrderableInPcp,
    enhancedCaching: features.enhancedCaching,
    compileFamily: family,
    featureMode: features.featureMode,
    snapshots,
    selectedSnapshotIds: uniqueDecimals(selected),
    largestSnapshotId: largest === null ? null : formatDecimal(largest),
    largestSnapshotStatus: largestInfo?.status ?? null,
    counts,
    unreadableCacheKeys: [...new Set(unreadable)],
    staleCacheKeys: [...new Set(stale)].sort(),
    ...(includeOrg
      ? {
          orgScope: {
            unreadableCacheKeys: [...new Set(ctx.orgUnreadable)],
            staleCacheKeys: [...new Set(ctx.orgStale)].sort(),
            selectedSnapshotIds: uniqueDecimals(ctx.orgSelected),
          },
        }
      : {}),
  };
}

/**
 * Read order-only, versioning, non-orderable procedure, and enhanced-caching setup from
 * CpqConfigurationSetup__c, falling back to the defaults when it cannot be read.
 */
async function resolveFeatures(query: SoqlRunner, options: CompiledDataOptions): Promise<Features> {
  try {
    const rows = await runQuery(
      query,
      `SELECT Name, ${field('SetupValue__c')} FROM ${field('CpqConfigurationSetup__c')}`,
      options.log,
      PREPARE,
      validationLabel('read-whether-order-only-rules-product-versioning'),
      'CpqConfigurationSetup__c'
    );
    return { ...detectFeatures(rows), featureMode: 'custom-setting' };
  } catch (error) {
    // Only a missing object or field means CPQ settings are absent. A permission error, a timeout or a
    // transient bulk failure would give a confident result built on the wrong settings, so it propagates.
    if (!isMissingSetupError(error)) throw error;
    return {
      orderOnly: false,
      versioning: false,
      includeNonOrderableInPcp: true,
      enhancedCaching: false,
      featureMode: 'default',
    };
  }
}

/** True when the failure says the setup object or one of its fields does not exist in the org. */
function isMissingSetupError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /INVALID_TYPE|INVALID_FIELD|sObject type .* is not supported|No such column|doesn't exist|does not exist/i.test(
    message
  );
}

/** Derive compile features from CpqConfigurationSetup__c. Order-only is CPQNext without CPQNext1b. */
function detectFeatures(rows: Array<Record<string, unknown>>): {
  orderOnly: boolean;
  versioning: boolean;
  includeNonOrderableInPcp: boolean;
  enhancedCaching: boolean;
} {
  const nonOrderable = setupValue(rows, 'includenonorderableinpcpcompilation');
  return {
    orderOnly: isEnabled(rows, 'cpqnext') && !isEnabled(rows, 'cpqnext1b'),
    versioning: isEnabled(rows, 'versioning') && !isEnabled(rows, 'versioningtestmode'),
    includeNonOrderableInPcp: nonOrderable === null || nonOrderable.toLowerCase() === 'true',
    enhancedCaching: isEnabled(rows, 'enableenhancedcompilecachingmode'),
  };
}

/**
 * Run the compile jobs that apply to this price list, skipping org-wide jobs when the caller already
 * has that report.
 */
async function runChecks(ctx: CheckContext, includeOrg: boolean): Promise<CompiledCount[]> {
  const rules = includeOrg ? await inOrgPhase(ctx, () => compareOrg(ctx)) : [];
  const facts = await loadPriceListEntries(ctx);
  const promotions = await comparePromotions(ctx);
  const context = await compareContext(ctx, facts, promotions.eligibleIds);
  const procedures = await compareProcedures(ctx, facts.products);
  const mappers = includeOrg ? await inOrgPhase(ctx, () => compareMappers(ctx)) : [];
  const promoProducts = await loadPromoHierarchyProducts(ctx, facts.products);
  const hierarchy = hierarchyType(ctx.family);
  const roots = compareRoots(ctx, facts.products, hierarchy, promoProducts);
  const children = await compareChildren(ctx, roots.compiled, hierarchy);
  const overrides = await compareOverrides(ctx, roots.compiled, hierarchy);
  const attributes = await compareAttributes(ctx, roots.compiled, children.compiledIds, hierarchy);
  const ranges =
    ctx.features.enhancedCaching && !ctx.features.versioning ? [await comparePricebooks(ctx, roots.compiled)] : [];
  const items =
    ctx.features.versioning || ctx.features.enhancedCaching
      ? [await comparePromotionItems(ctx, promotions.foundIds)]
      : [];
  const prices = await comparePrices(ctx, facts.ples, roots.compiled);
  const time = includeOrg ? await inOrgPhase(ctx, () => compareTimeCatalog(ctx)) : [];
  return [
    ...rules,
    context.rules,
    context.dimensions,
    procedures.procedures,
    procedures.filters,
    ...mappers,
    roots.count,
    children.count,
    overrides,
    attributes,
    ...ranges,
    promotions.count,
    ...items,
    prices,
    ...time,
  ];
}

/** Run an org-wide job so the keys and snapshots it finds are recorded as org-scoped. */
async function inOrgPhase<T>(ctx: CheckContext, run: () => Promise<T>): Promise<T> {
  ctx.orgPhase = true;
  try {
    return await run();
  } finally {
    ctx.orgPhase = false;
  }
}

/** Build the report for a price list that could not be checked, so one failure does not hide the others. */
export function errorReport(priceListId: string, message: string): CompiledDataReport {
  return {
    status: 'error',
    summary: message,
    error: message,
    priceListId,
    orderOnly: false,
    versioning: false,
    includeNonOrderableInPcp: true,
    enhancedCaching: false,
    compileFamily: 'cart',
    featureMode: 'default',
    snapshots: [],
    selectedSnapshotIds: [],
    largestSnapshotId: null,
    largestSnapshotStatus: null,
    counts: [],
    unreadableCacheKeys: [],
    staleCacheKeys: [],
  };
}

/** Sort count rows into compile-job order. */
function orderCounts(counts: CompiledCount[]): CompiledCount[] {
  const rank = new Map(JOB_ORDER.map((job, index) => [job, index]));
  return [...counts].sort(
    (left, right) => (rank.get(left.job) ?? JOB_ORDER.length) - (rank.get(right.job) ?? JOB_ORDER.length)
  );
}

/** Read one CpqConfigurationSetup__c value by name. */
function setupValue(rows: Array<Record<string, unknown>>, name: string): string | null {
  const match = rows.find((row) => text(row.Name).toLowerCase() === name);
  if (!match) return null;
  return text(match[field('SetupValue__c')]);
}

/** True when the named setup value is the string true. */
function isEnabled(rows: Array<Record<string, unknown>>, name: string): boolean {
  return setupValue(rows, name)?.toLowerCase() === 'true';
}

/** Load the requested price list and its child price lists. */
async function loadPriceListIds(query: SoqlRunner, priceListId: string, log?: ProgressLog): Promise<Set<string>> {
  const id = escapeSoqlString(priceListId);
  const rows = await runQuery(
    query,
    `SELECT Id FROM ${field('PriceList__c')} WHERE Id = '${id}' OR (${field(
      'ParentPriceListId__c'
    )} = '${id}' AND ${field('IsActive__c')} = true)`,
    log,
    PREPARE,
    'Confirm this price list and include its active child price lists',
    'PriceList__c'
  );
  const ids = new Set(rows.map((row) => text(row.Id)).filter((value) => value !== ''));
  if (![...ids].some((candidate) => sameId(candidate, priceListId))) {
    throw sharedMessages.createError('error.PriceListNotFound', [priceListId]);
  }
  return ids;
}

/** Load configuration snapshots and keep the active snapshot ids. */
async function loadSnapshots(query: SoqlRunner, now: Date, log?: ProgressLog): Promise<SnapshotInfo[]> {
  const rows = await runQuery(
    query,
    `SELECT Id, Name, ${field('ConfigurationSnapshotId__c')}, ${field('Status__c')}, ${field(
      'EffectiveEndDate__c'
    )} FROM ${field('ConfigurationSnapshot__c')} WHERE ${field('Status__c')} IN ('Active', 'Processing') AND (${field(
      'EffectiveEndDate__c'
    )} = null OR ${field('EffectiveEndDate__c')} > ${soqlDateTime(now)})`,
    log,
    PREPARE,
    validationLabel('load-active-and-processing-snapshots-that-are'),
    'ConfigurationSnapshot__c'
  );
  const snapshots: SnapshotInfo[] = [];
  for (const row of rows) {
    const snapshotId = numberValue(row[field('ConfigurationSnapshotId__c')]);
    const recordId = text(row.Id);
    if (snapshotId === null || recordId === '') continue;
    const name = text(row.Name);
    const effectiveEndDate = text(row[field('EffectiveEndDate__c')]);
    snapshots.push({
      recordId,
      snapshotId: formatDecimal(snapshotId),
      status: text(row[field('Status__c')]),
      name: name === '' ? null : name,
      effectiveEndDate: effectiveEndDate === '' ? null : effectiveEndDate,
    });
  }
  snapshots.sort((left, right) => Number(right.snapshotId) - Number(left.snapshotId));
  return snapshots;
}

/** Index cache keys by type and the snapshots that contain each key. */
async function loadCacheIndex(query: SoqlRunner, active: number[], log?: ProgressLog): Promise<CacheIndex> {
  const snapshots = [...new Set([...active, 0])];
  const rows = await runQuery(
    query,
    `SELECT ${field('Type__c')}, ${field('CacheKey__c')}, ${field('ConfigurationSnapshotId__c')}, ${field(
      'OverflowSequence__c'
    )} FROM ${field('CachedAPIResponse__c')} WHERE ${snapshotClause(snapshots)} AND ${field(
      'Type__c'
    )} IN (${CACHE_TYPES.map((typeName) => `'${escapeSoqlString(typeName)}'`).join(', ')})`,
    log,
    PREPARE,
    validationLabel('list-compiled-cache-keys-on-those-snapshots'),
    'CachedAPIResponse__c'
  );
  const allowed = new Set(snapshots);
  const index: CacheIndex = new Map();
  for (const row of rows) {
    const typeName = text(row[field('Type__c')]);
    const key = text(row[field('CacheKey__c')]);
    const snapshotId = numberValue(row[field('ConfigurationSnapshotId__c')]);
    if (typeName === '' || key === '' || snapshotId === null || !allowed.has(snapshotId)) continue;
    const keys = index.get(typeName) ?? new Map<string, number[]>();
    const versions = keys.get(key) ?? [];
    if (!versions.includes(snapshotId)) versions.push(snapshotId);
    keys.set(key, versions);
    index.set(typeName, keys);
  }
  return index;
}

/** Choose cart or standard Digital Commerce from the hierarchy cache type on the largest snapshot. */
function detectFamily(index: CacheIndex, largest: number | null): CompileFamily {
  if (largest !== null && hasTypeOnSnapshot(index, HIERARCHY_CART, largest)) return 'cart';
  if (largest !== null && hasTypeOnSnapshot(index, HIERARCHY_DC, largest)) return 'standard-dc';
  return 'cart';
}

/** True when the cache index has this type on the given snapshot. */
function hasTypeOnSnapshot(index: CacheIndex, typeName: string, snapshotId: number): boolean {
  const keys = index.get(typeName);
  if (!keys) return false;
  for (const versions of keys.values()) {
    if (versions.includes(snapshotId)) return true;
  }
  return false;
}

/** Compare active rules with compiledAdvancedRule rows, including bundle and sequence keys. */
async function compareOrg(ctx: CheckContext): Promise<CompiledCount[]> {
  useStep(ctx, JOB_RULES, field('Rule__c'));
  const groups = groupRules(
    await ask(
      ctx,
      activeRuleSoql(ctx.features.orderOnly),
      validationLabel('load-active-configuration-eligibility-availability-and-attributes'),
      'Rule__c'
    )
  );
  const inactive = await inactiveRules(ctx);
  if (ctx.features.orderOnly) {
    const wrongObject = await wrongObjectRules(ctx);
    for (const [ruleType, ids] of wrongObject) {
      inactive.get(ruleType)?.push(...ids.map((id) => ({ id, reason: 'Object is not Order or OrderItem' })));
    }
  }
  const configIds = [...groups.config];
  const foundConfig = new Set<string>();
  for (const id of configIds) {
    const snapshotId = maxSnapshot(ctx.index, ADVANCED, id, ctx.allowed);
    if (snapshotId === null) continue;
    noteHit(ctx, id, snapshotId);
    foundConfig.add(id);
  }
  const bundleKeys = BUNDLE_KEYS.filter((key) => maxSnapshot(ctx.index, ADVANCED, key, ctx.allowed) !== null);
  for (const key of bundleKeys) {
    const snapshotId = maxSnapshot(ctx.index, ADVANCED, key, ctx.allowed);
    if (snapshotId !== null) noteHit(ctx, key, snapshotId);
  }
  const bundlePayloads = await ctx.payloads.load(
    ADVANCED,
    bundleKeys,
    validationLabel('read-the-compiled-eligibilityrules-availabilityrules-and-attribute')
  );
  useStep(ctx, JOB_RULES, 'Product relationships');
  const relationships = await relatedIds(
    ctx.query,
    configIds,
    `SELECT ${field('ProductRelationshipId__c')} FROM ${field('RuleAction__c')} WHERE ${field(
      'RuleId__c'
    )} IN (__IN__) AND ${field('ProductRelationshipId__c')} != null`,
    (row) => text(row[field('ProductRelationshipId__c')]),
    queryAnnounce(ctx, validationLabel('load-product-relationships-referenced-by-configuration-rules'), 'RuleAction__c')
  );
  const rulePayloads = await ctx.payloads.load(
    ADVANCED,
    [...foundConfig],
    validationLabel('read-compiled-configuration-rules-for-the-relationship')
  );
  const cachedRelationships = new Set<string>();
  const cachedFilters = new Set<string>();
  for (const id of foundConfig) {
    const rule = record(rulePayloads.get(id)?.value);
    if (!rule) continue;
    for (const relationshipId of relationshipIds(rule)) cachedRelationships.add(relationshipId);
    for (const filterId of compiledFilterIds(rule)) cachedFilters.add(filterId);
  }
  useStep(ctx, JOB_RULES, 'Rule filters');
  const filters = await relatedIds(
    ctx.query,
    configIds,
    `SELECT Id FROM ${field('RuleFilter__c')} WHERE ${field('RuleId__c')} IN (__IN__)`,
    (row) => text(row.Id),
    queryAnnounce(ctx, validationLabel('load-rule-filters-attached-to-configuration-rules'), 'RuleFilter__c')
  );
  useStep(ctx, JOB_RULES, 'Product group keys');
  const groupKeys = await productGroupKeys(ctx, configIds);
  const groupSnapshot = maxSnapshot(ctx.index, ADVANCED, GROUP_KEY_CACHE, ctx.allowed);
  if (groupSnapshot !== null) noteHit(ctx, GROUP_KEY_CACHE, groupSnapshot);
  const groupPayload = (
    await ctx.payloads.load(
      ADVANCED,
      groupSnapshot === null ? [] : [GROUP_KEY_CACHE],
      validationLabel('read-the-compiled-product-group-key-map')
    )
  ).get(GROUP_KEY_CACHE);
  if (groupPayload) bundlePayloads.set(GROUP_KEY_CACHE, groupPayload);
  return [
    tally(
      'Configuration rules',
      field('Rule__c'),
      'Configuration',
      'org',
      groups.config,
      foundConfig,
      inactive.get('Configuration') ?? [],
      ctx.scopeLabel
    ),
    tally(
      'Product relationships',
      field('ProductRelationship__c'),
      null,
      'org',
      relationships,
      cachedRelationships,
      [],
      payloadSnapshot(rulePayloads, [...foundConfig])
    ),
    tally(
      'Rule filters',
      field('RuleFilter__c'),
      null,
      'org',
      filters,
      cachedFilters,
      [],
      payloadSnapshot(rulePayloads, [...foundConfig])
    ),
    bundleCount(
      ctx,
      'Eligibility rules',
      'Eligibility',
      groups.eligibility,
      bundlePayloads,
      'EligibilityRules',
      inactive
    ),
    bundleCount(
      ctx,
      'Availability rules',
      'Availability',
      groups.availability,
      bundlePayloads,
      'AvailabilityRules',
      inactive
    ),
    bundleCount(
      ctx,
      'Attribute configuration rules',
      'Attributes Configuration',
      groups.attrConfig,
      bundlePayloads,
      'OrderAttributesConfiguration',
      inactive
    ),
    tally(
      'Product group keys',
      field('ProductRelationship__c'),
      field('ProductGroupKey__c'),
      'org',
      groupKeys,
      keySet(record(bundlePayloads.get(GROUP_KEY_CACHE)?.value)),
      [],
      payloadSnapshot(bundlePayloads, [GROUP_KEY_CACHE])
    ),
  ];
}

/** Count source rule ids against one compiled bundle key, recording inactive rules as excluded. */
function bundleCount(
  ctx: CheckContext,
  check: string,
  detail: string,
  source: Set<string>,
  payloads: Map<string, LoadedPayload>,
  cacheKey: string,
  inactive: Map<string, ExcludedId[]>
): CompiledCount {
  return tally(
    check,
    field('Rule__c'),
    detail,
    'org',
    source,
    keySet(record(payloads.get(cacheKey)?.value)),
    inactive.get(detail) ?? [],
    payloadSnapshot(payloads, [cacheKey]) ?? ctx.scopeLabel
  );
}

/** Group inactive rules by type so they can be reported as excluded rather than missing. */
async function inactiveRules(ctx: CheckContext): Promise<Map<string, ExcludedId[]>> {
  const grouped = new Map<string, ExcludedId[]>(RULE_TYPES.map((ruleType) => [ruleType, []]));
  const rows = await ask(
    ctx,
    `SELECT Id, ${field('Type__c')} FROM ${field('Rule__c')} WHERE ${field('IsActive__c')} = false AND ${field(
      'Type__c'
    )} IN ('Configuration', 'Eligibility', 'Availability', 'Attributes Configuration')`,
    validationLabel('load-inactive-rules-of-those-four-types'),
    'Rule__c'
  );
  for (const row of rows) {
    const id = text(row.Id);
    const ruleType = text(row[field('Type__c')]);
    if (id === '' || !grouped.has(ruleType)) continue;
    grouped.get(ruleType)?.push({ id, reason: 'Inactive' });
  }
  return grouped;
}

/** Group active rules whose object is not valid for the order-only or full compile mode. */
async function wrongObjectRules(ctx: CheckContext): Promise<Map<string, string[]>> {
  const grouped = new Map<string, string[]>(RULE_TYPES.map((ruleType) => [ruleType, []]));
  const rows = await ask(
    ctx,
    `SELECT Id, ${field('Type__c')} FROM ${field('Rule__c')} WHERE ${field('IsActive__c')} = true AND ${field(
      'Type__c'
    )} IN ('Configuration', 'Eligibility', 'Availability', 'Attributes Configuration') AND (${field(
      'ObjectName__c'
    )} = null OR (${field('ObjectName__c')} != 'Order' AND ${field('ObjectName__c')} != 'OrderItem'))`,
    validationLabel('load-active-rules-whose-object-is-not'),
    'Rule__c'
  );
  for (const row of rows) {
    const id = text(row.Id);
    const ruleType = text(row[field('Type__c')]);
    if (id === '' || !grouped.has(ruleType)) continue;
    grouped.get(ruleType)?.push(id);
  }
  return grouped;
}

/** Load active price list entries for this price list and the product facts those entries need. */
async function loadPriceListEntries(
  ctx: CheckContext
): Promise<{ products: Map<string, ProductFact>; ples: PleFact[] }> {
  useStep(ctx, JOB_PRICING, 'Price list entries');
  const lifecycle = ctx.features.versioning ? `, ${field('ProductId__r')}.${field('LifecycleStatus__c')}` : '';
  const rows = await chunked(
    ctx.query,
    [...ctx.priceListIds],
    ID_CHUNK,
    (quoted) =>
      `SELECT Id, ${field('ProductId__c')}, ${field('PriceListId__c')}, ${field('IsActive__c')}, ${field(
        'PromotionId__c'
      )}, ${field('TimePlanId__c')}, ${field('TimePolicyId__c')}, ${field('ProductId__r')}.IsActive, ${field(
        'ProductId__r'
      )}.${field('IsOrderable__c')}, ${field('ProductId__r')}.${field('GlobalGroupKey__c')}${lifecycle} FROM ${field(
        'PriceListEntry__c'
      )} WHERE ${field('PriceListId__c')} IN (${quoted})`,
    queryAnnounce(ctx, validationLabel('load-price-list-entries-on-this-price'), 'PriceListEntry__c')
  );
  const products = new Map<string, ProductFact>();
  const ples: PleFact[] = [];
  for (const row of rows) {
    const productId = text(row[field('ProductId__c')]);
    const product = record(row[field('ProductId__r')]);
    const entryId = text(row.Id);
    if (productId !== '' && product && !products.has(productId)) {
      products.set(productId, {
        id: productId,
        active: isTrue(product.IsActive),
        orderable: isTrue(product[field('IsOrderable__c')]),
        groupKey: text(product[field('GlobalGroupKey__c')]),
        lifecycle: text(product[field('LifecycleStatus__c')]),
      });
    }
    if (entryId === '' || productId === '') continue;
    ples.push({
      id: entryId,
      productId,
      priceListId: text(row[field('PriceListId__c')]),
      active: isTrue(row[field('IsActive__c')]),
      promotionId: text(row[field('PromotionId__c')]),
      timePlanId: text(row[field('TimePlanId__c')]),
      timePolicyId: text(row[field('TimePolicyId__c')]),
    });
  }
  return { products, ples };
}

/** Explain why a product is not eligible for pricing, or return null when it is eligible. */
function productReason(product: ProductFact, versioning: boolean): string | null {
  if (!product.active) return 'Inactive';
  if (versioning && product.lifecycle !== 'Released') return 'Unreleased';
  if (product.groupKey === '') return 'No global group key';
  if (!product.orderable) return 'Not orderable';
  return null;
}

/** Explain why a product is not an offer-hierarchy root, treating promotion-item products as orderable. */
function hierarchyReason(product: ProductFact, versioning: boolean, fromPromotionItem: boolean): string | null {
  if (!product.active) return 'Inactive';
  if (versioning && product.lifecycle !== 'Released') return 'Unreleased';
  if (product.groupKey === '') return 'No global group key';
  if (!product.orderable && !fromPromotionItem) return 'Not orderable';
  return null;
}

/** Load products referenced by promotion items so they can be hierarchy roots. */
async function loadPromoHierarchyProducts(ctx: CheckContext, products: Map<string, ProductFact>): Promise<Set<string>> {
  useStep(ctx, JOB_HIERARCHY, 'Offer hierarchy roots');
  const lifecycle = ctx.features.versioning ? `, ${field('ProductId__r')}.${field('LifecycleStatus__c')}` : '';
  const now = soqlDateTime(ctx.now);
  const rows = await chunked(
    ctx.query,
    [...ctx.priceListIds],
    ID_CHUNK,
    (quoted) =>
      `SELECT ${field('ProductId__c')}, ${field('ProductId__r')}.IsActive, ${field('ProductId__r')}.${field(
        'IsOrderable__c'
      )}, ${field('ProductId__r')}.${field('GlobalGroupKey__c')}${lifecycle} FROM ${field(
        'PromotionItem__c'
      )} WHERE ${field('PromotionId__r')}.${field('PriceListId__c')} IN (${quoted}) AND ${field(
        'ProductId__c'
      )} != null AND ${field('ProductId__r')}.IsActive = true AND ${field('ProductId__r')}.${field(
        'IsOrderable__c'
      )} = false AND ${field('ProductId__r')}.${field('GlobalGroupKey__c')} != null AND ${field(
        'PromotionId__r'
      )}.${field('Code__c')} != null AND ${field('PromotionId__r')}.${field('IsOrderable__c')} = true AND ${field(
        'PromotionId__r'
      )}.${field('IsActive__c')} = true AND (${field('PromotionId__r')}.${field(
        'EffectiveStartDate__c'
      )} = null OR ${field('PromotionId__r')}.${field('EffectiveStartDate__c')} <= ${now}) AND (${field(
        'PromotionId__r'
      )}.${field('EffectiveEndDate__c')} = null OR ${field('PromotionId__r')}.${field(
        'EffectiveEndDate__c'
      )} >= ${now})`,
    queryAnnounce(ctx, validationLabel('load-non-orderable-products-on-promotions-for'), 'PromotionItem__c')
  );
  const added = new Set<string>();
  for (const row of rows) {
    const productId = text(row[field('ProductId__c')]);
    const product = record(row[field('ProductId__r')]);
    if (productId === '' || !product) continue;
    if (!products.has(productId)) {
      products.set(productId, {
        id: productId,
        active: isTrue(product.IsActive),
        orderable: isTrue(product[field('IsOrderable__c')]),
        groupKey: text(product[field('GlobalGroupKey__c')]),
        lifecycle: text(product[field('LifecycleStatus__c')]),
      });
    }
    added.add(productId);
  }
  return added;
}

/** Compare eligible products with offer-hierarchy roots in the compiled cache. */
function compareRoots(
  ctx: CheckContext,
  products: Map<string, ProductFact>,
  hierarchy: string,
  promoProductIds: Set<string>
): { count: CompiledCount; compiled: ProductFact[] } {
  const source = new Set<string>();
  const found = new Set<string>();
  const excluded: ExcludedId[] = [];
  const compiled: ProductFact[] = [];
  for (const product of products.values()) {
    const reason = hierarchyReason(product, ctx.features.versioning, promoProductIds.has(product.id));
    if (reason) {
      excluded.push({ id: product.id, reason });
      continue;
    }
    source.add(product.id);
    const hit = findKey(ctx.index, hierarchy, product.groupKey, ctx.allowed, ctx.features.versioning);
    if (!hit) continue;
    noteHit(ctx, hit.key, hit.snapshot);
    found.add(product.id);
    compiled.push(product);
  }
  return {
    compiled,
    count: tally('Offer hierarchy roots', 'Product2', null, 'price-list', source, found, excluded, ctx.scopeLabel),
  };
}

/** Walk child products under compiled roots and compare them with the hierarchy payload. */
async function compareChildren(
  ctx: CheckContext,
  roots: ProductFact[],
  hierarchy: string
): Promise<{ count: CompiledCount; compiledIds: Set<string> }> {
  useStep(ctx, JOB_HIERARCHY, 'Offer hierarchy children');
  const compiledIds = new Set(roots.map((root) => root.id));
  const source = new Set<string>();
  const found = new Set<string>();
  const excluded: ExcludedId[] = [];
  if (roots.length === 0) {
    return {
      compiledIds,
      count: tally(
        'Offer hierarchy children',
        'Product2',
        'Child',
        'price-list',
        source,
        found,
        excluded,
        ctx.scopeLabel
      ),
    };
  }
  const links = await loadChildLinks(
    ctx,
    roots.map((root) => root.id)
  );
  const byParent = new Map<string, Array<{ id: string; active: boolean }>>();
  for (const link of links) {
    const children = byParent.get(link.parentId) ?? [];
    children.push({ id: link.childId, active: link.active });
    byParent.set(link.parentId, children);
  }
  const missingChildren = new Set<string>();
  const rootsWithChildren = roots.filter((root) => descendants(root.id, byParent).length > 0);
  const compiledSets = await loadProductIdSets(
    ctx,
    rootsWithChildren,
    hierarchy,
    validationLabel('read-the-compiled-list-of-product-ids'),
    validationLabel('read-the-hierarchy-json-when-the-compiled')
  );
  for (const root of rootsWithChildren) {
    const ids = compiledSets.get(root.id) ?? new Set<string>();
    for (const child of descendants(root.id, byParent)) {
      if (!child.active) {
        excluded.push({ id: child.id, reason: 'Inactive' });
        continue;
      }
      source.add(child.id);
      if (ids.has(child.id)) found.add(child.id);
      else missingChildren.add(child.id);
    }
  }
  for (const id of missingChildren) found.delete(id);
  for (const id of found) compiledIds.add(id);
  return {
    compiledIds,
    count: tally(
      'Offer hierarchy children',
      'Product2',
      'Child',
      'price-list',
      source,
      found,
      excluded,
      ctx.scopeLabel
    ),
  };
}

/** Load parent-child product links, following children out to the hierarchy depth limit. */
async function loadChildLinks(
  ctx: CheckContext,
  parentIds: string[]
): Promise<Array<{ parentId: string; childId: string; active: boolean }>> {
  const links: Array<{ parentId: string; childId: string; active: boolean }> = [];
  let frontier = [...new Set(parentIds)];
  const seen = new Set(frontier);
  for (let depth = 0; depth < MAX_CHILD_DEPTH && frontier.length > 0; depth += 1) {
    // Each level is one bulk query per id chunk. The next level waits so the walk stays in order.
    // eslint-disable-next-line no-await-in-loop
    const rows = await chunked(
      ctx.query,
      frontier,
      ID_CHUNK,
      (quoted) =>
        `SELECT ${field('ParentProductId__c')}, ${field('ChildProductId__c')}, ${field(
          'ChildProductId__r'
        )}.IsActive FROM ${field('ProductChildItem__c')} WHERE ${field(
          'IsRootProductChildItem__c'
        )} = false AND ${field('ParentProductId__c')} IN (${quoted})`,
      queryAnnounce(
        ctx,
        validationLabel('load-child-products-at-hierarchy-level', [String(depth + 1)]),
        'ProductChildItem__c'
      )
    );
    const next: string[] = [];
    for (const row of rows) {
      const parentId = text(row[field('ParentProductId__c')]);
      const childId = text(row[field('ChildProductId__c')]);
      if (parentId === '' || childId === '') continue;
      const child = record(row[field('ChildProductId__r')]);
      const active = child ? !isFalse(child.IsActive) : true;
      links.push({ parentId, childId, active });
      if (seen.has(childId)) continue;
      seen.add(childId);
      next.push(childId);
    }
    frontier = next;
  }
  return links;
}

/** List child products under one root, including deeper descendants. */
function descendants(
  rootId: string,
  byParent: Map<string, Array<{ id: string; active: boolean }>>
): Array<{ id: string; active: boolean }> {
  const collected: Array<{ id: string; active: boolean }> = [];
  const pending = [...(byParent.get(rootId) ?? [])];
  const seen = new Set<string>();
  while (pending.length > 0) {
    const child = pending.shift();
    if (!child || seen.has(child.id)) continue;
    seen.add(child.id);
    collected.push(child);
    pending.push(...(byParent.get(child.id) ?? []));
  }
  return collected;
}

/** Read compiled hierarchy payloads and collect the product ids stored for each root. */
async function loadProductIdSets(
  ctx: CheckContext,
  roots: ProductFact[],
  hierarchy: string,
  productValidation: string,
  hierarchyValidation: string
): Promise<Map<string, Set<string>>> {
  const sets = new Map<string, Set<string>>();
  const productKeyByRoot = new Map<string, string>();
  for (const root of roots) {
    const hit = findKey(ctx.index, HIERARCHY_PRODUCTS, root.groupKey, ctx.allowed, ctx.features.versioning);
    if (!hit) continue;
    noteHit(ctx, hit.key, hit.snapshot);
    productKeyByRoot.set(root.id, hit.key);
  }
  const productPayloads = await ctx.payloads.load(
    HIERARCHY_PRODUCTS,
    [...productKeyByRoot.values()],
    productValidation
  );
  const needsHierarchy: ProductFact[] = [];
  for (const root of roots) {
    const ids = idsFromProducts(productPayloads.get(productKeyByRoot.get(root.id) ?? '')?.value);
    if (ids.size > 0) sets.set(root.id, ids);
    else needsHierarchy.push(root);
  }
  const hierarchyKeyByRoot = new Map<string, string>();
  for (const root of needsHierarchy) {
    const hit = findKey(ctx.index, hierarchy, root.groupKey, ctx.allowed, ctx.features.versioning);
    if (!hit) {
      sets.set(root.id, new Set([root.id]));
      continue;
    }
    noteHit(ctx, hit.key, hit.snapshot);
    hierarchyKeyByRoot.set(root.id, hit.key);
  }
  const hierarchyPayloads = await ctx.payloads.load(hierarchy, [...hierarchyKeyByRoot.values()], hierarchyValidation);
  for (const root of needsHierarchy) {
    if (sets.has(root.id)) continue;
    const ids = idsFromHierarchy(hierarchyPayloads.get(hierarchyKeyByRoot.get(root.id) ?? '')?.value);
    if (ids.size === 0) ids.add(root.id);
    sets.set(root.id, ids);
  }
  return sets;
}

/** Compare eligible price list entries with compiled pricing keys for the products in the hierarchy. */
async function comparePrices(ctx: CheckContext, ples: PleFact[], roots: ProductFact[]): Promise<CompiledCount> {
  useStep(ctx, JOB_PRICING, 'Price list entries');
  const compiledProducts = new Set(roots.map((root) => root.id));
  const source = new Set<string>();
  const found = new Set<string>();
  const excluded: ExcludedId[] = [];
  const byKey = new Map<string, PleFact[]>();
  const priceTypeName = priceType(ctx.family);
  for (const ple of ples) {
    if (!compiledProducts.has(ple.productId)) continue;
    if (!ple.active) {
      excluded.push({ id: ple.id, reason: 'Inactive price list entry' });
      continue;
    }
    const key = priceCacheKey(ctx, priceTypeName, ple);
    if (key === null) {
      source.add(ple.id);
      continue;
    }
    source.add(ple.id);
    const group = byKey.get(key) ?? [];
    group.push(ple);
    byKey.set(key, group);
  }
  for (const key of byKey.keys()) {
    const snapshotId = maxSnapshot(ctx.index, priceTypeName, key, ctx.allowed);
    if (snapshotId !== null) noteHit(ctx, key, snapshotId);
  }
  const payloads = await ctx.payloads.load(
    priceTypeName,
    [...byKey.keys()],
    validationLabel('read-compiled-price-json-and-look-for')
  );
  for (const [key, group] of byKey) {
    const ids = collectPriceIds(payloads.get(key)?.value);
    for (const ple of group) {
      if (ids.has(ple.id)) found.add(ple.id);
    }
  }
  return tally(
    'Price list entries',
    field('PriceListEntry__c'),
    null,
    'price-list',
    source,
    found,
    excluded,
    ctx.scopeLabel
  );
}

/** Build the cache key for a price list entry, including promotion and time-plan segments when present. */
function priceCacheKey(ctx: CheckContext, priceTypeName: string, ple: PleFact): string | null {
  if (ple.promotionId === '') {
    const key = `${ple.productId};;;${ple.priceListId}`;
    return maxSnapshot(ctx.index, priceTypeName, key, ctx.allowed) === null ? null : key;
  }
  const needle = `;${ple.promotionId};${ple.priceListId}`;
  const keys = ctx.index.get(priceTypeName);
  if (!keys) return null;
  for (const [key, versions] of keys) {
    if (!versions.some((snapshotId) => ctx.allowed.has(snapshotId))) continue;
    if (key.startsWith(`${ple.productId};`) && key.includes(needle)) return key;
  }
  return null;
}

/** Compare promotions on this price list with compiled promotion payloads. */
async function comparePromotions(ctx: CheckContext): Promise<{
  count: CompiledCount;
  eligibleIds: Set<string>;
  foundIds: Set<string>;
}> {
  useStep(ctx, JOB_PROMOTIONS, 'Promotions');
  const rows = await chunked(
    ctx.query,
    [...ctx.priceListIds],
    ID_CHUNK,
    (quoted) =>
      `SELECT Id, ${field('IsActive__c')}, ${field('IsOrderable__c')}, ${field('Code__c')}, ${field(
        'EffectiveStartDate__c'
      )}, ${field('EffectiveEndDate__c')}, RecordType.DeveloperName FROM ${field('Promotion__c')} WHERE ${field(
        'PriceListId__c'
      )} IN (${quoted})`,
    queryAnnounce(ctx, validationLabel('load-promotions-on-this-price-list'), 'Promotion__c')
  );
  const source = new Set<string>();
  const found = new Set<string>();
  const excluded: ExcludedId[] = [];
  for (const row of rows) {
    const id = text(row.Id);
    if (id === '' || developerName(row) === 'Discount') continue;
    const reason = promotionReason(row, ctx.now);
    if (reason) {
      excluded.push({ id, reason });
      continue;
    }
    source.add(id);
    const snapshotId = promotionSnapshot(ctx, id);
    if (snapshotId === null) continue;
    noteHit(ctx, id, snapshotId);
    found.add(id);
  }
  if (source.size === 0) skipCompare(ctx, PROMO, PROMO_CART);
  return {
    eligibleIds: source,
    foundIds: found,
    count: tally('Promotions', field('Promotion__c'), null, 'price-list', source, found, excluded, ctx.scopeLabel),
  };
}

/**
 * Explain why a promotion is not eligible, or return null when it is active, orderable, and in its
 * effective window.
 */
function promotionReason(row: Record<string, unknown>, now: Date): string | null {
  if (!isTrue(row[field('IsActive__c')])) return 'Inactive';
  if (!isTrue(row[field('IsOrderable__c')])) return 'Not orderable';
  if (text(row[field('Code__c')]) === '') return 'No promotion code';
  if (!withinWindow(row[field('EffectiveStartDate__c')], row[field('EffectiveEndDate__c')], now)) {
    return 'Outside the effective window';
  }
  return null;
}

/** Pick the snapshot that holds this promotion, preferring the family that actually compiled it. */
function promotionSnapshot(ctx: CheckContext, id: string): number | null {
  const onStandard = maxSnapshot(ctx.index, PROMO, id, ctx.allowed);
  const onCart = maxSnapshot(ctx.index, PROMO_CART, id, ctx.allowed);
  if (onStandard === null) return onCart;
  if (onCart === null) return onStandard;
  return Math.max(onStandard, onCart);
}

/** Compare promotion items for the eligible promotions with compiled promotion-item payloads. */
async function comparePromotionItems(ctx: CheckContext, promotionIds: Set<string>): Promise<CompiledCount> {
  useStep(ctx, JOB_PROMO_ITEMS, 'Promotion items');
  const source = new Set<string>();
  const found = new Set<string>();
  const excluded: ExcludedId[] = [];
  if (promotionIds.size === 0) {
    skipCompare(ctx, PROMO_ITEM);
    return tally(
      'Promotion items',
      field('PromotionItem__c'),
      null,
      'price-list',
      source,
      found,
      excluded,
      ctx.scopeLabel
    );
  }
  const rows = await chunked(
    ctx.query,
    [...promotionIds],
    ID_CHUNK,
    (quoted) =>
      `SELECT Id, ${field('IsActive__c')} FROM ${field('PromotionItem__c')} WHERE ${field(
        'PromotionId__c'
      )} IN (${quoted})`,
    queryAnnounce(ctx, validationLabel('load-items-of-promotions-that-were-found'), 'PromotionItem__c')
  );
  for (const row of rows) {
    const id = text(row.Id);
    if (id === '') continue;
    if (!isTrue(row[field('IsActive__c')])) {
      excluded.push({ id, reason: 'Inactive' });
      continue;
    }
    source.add(id);
    const hit = findPromoItem(ctx, id);
    if (!hit) continue;
    noteHit(ctx, hit.key, hit.snapshot);
    found.add(id);
  }
  if (source.size === 0) skipCompare(ctx, PROMO_ITEM);
  return tally(
    'Promotion items',
    field('PromotionItem__c'),
    null,
    'price-list',
    source,
    found,
    excluded,
    ctx.scopeLabel
  );
}

/** Find a compiled promotion item by id, or by a key that starts with that id. */
function findPromoItem(ctx: CheckContext, id: string): { key: string; snapshot: number } | null {
  const exact = maxSnapshot(ctx.index, PROMO_ITEM, id, ctx.allowed);
  if (exact !== null) return { key: id, snapshot: exact };
  const prefix = `${id};`;
  let best: { key: string; snapshot: number } | null = null;
  for (const key of ctx.index.get(PROMO_ITEM)?.keys() ?? []) {
    if (!key.startsWith(prefix)) continue;
    const snapshotId = maxSnapshot(ctx.index, PROMO_ITEM, key, ctx.allowed);
    if (snapshotId === null) continue;
    if (!best || snapshotId > best.snapshot) best = { key, snapshot: snapshotId };
  }
  return best;
}

/** Compare context rules for products and promotions on this price list, then compare their dimensions. */
async function compareContext(
  ctx: CheckContext,
  facts: { products: Map<string, ProductFact>; ples: PleFact[] },
  promotionIds: Set<string>
): Promise<{ rules: CompiledCount; dimensions: CompiledCount }> {
  useStep(ctx, JOB_CONTEXT, 'Context rules');
  const objectIds = new Set<string>(promotionIds);
  for (const product of facts.products.values()) {
    if (productReason(product, ctx.features.versioning)) continue;
    objectIds.add(product.id);
  }
  for (const ple of facts.ples) {
    const product = facts.products.get(ple.productId);
    if (!product || productReason(product, ctx.features.versioning)) continue;
    objectIds.add(ple.id);
  }
  const classes = await ask(
    ctx,
    `SELECT Id FROM ${field('ObjectClass__c')} WHERE ${field('IsVirtual__c')} = true AND ${field(
      'IsActive__c'
    )} = true AND (${field('EffectiveFromDate__c')} = null OR ${field('EffectiveFromDate__c')} <= TODAY) AND (${field(
      'EffectiveUntilDate__c'
    )} = null OR ${field('EffectiveUntilDate__c')} >= TODAY)`,
    validationLabel('load-active-virtual-object-classes-that-can'),
    'ObjectClass__c'
  );
  for (const row of classes) {
    const classId = text(row.Id);
    if (classId !== '') objectIds.add(classId);
  }
  const source = new Set<string>();
  const found = new Set<string>();
  if (objectIds.size > 0) {
    const assigned = await relatedIds(
      ctx.query,
      [...objectIds],
      `SELECT ${field('RuleId__c')} FROM ${field('RuleAssignment__c')} WHERE ${field('ObjectId__c')} IN (__IN__)`,
      (row) => text(row[field('RuleId__c')]),
      queryAnnounce(ctx, validationLabel('load-context-rules-assigned-to-products-prices'), 'RuleAssignment__c')
    );
    const active = await chunked(
      ctx.query,
      [...assigned],
      ID_CHUNK,
      (quoted) => `SELECT Id FROM ${field('Rule__c')} WHERE Id IN (${quoted}) AND ${field('IsActive__c')} = true`,
      queryAnnounce(ctx, validationLabel('keep-the-assigned-context-rules-that-are'), 'Rule__c')
    );
    for (const row of active) {
      const id = text(row.Id);
      if (id !== '') source.add(id);
    }
    for (const id of source) {
      const snapshotId = maxSnapshot(ctx.index, CONTEXT, id, ctx.allowed);
      if (snapshotId === null) continue;
      noteHit(ctx, id, snapshotId);
      found.add(id);
    }
  }
  if (source.size === 0) skipCompare(ctx, CONTEXT);
  const dimensions = await compareDimensions(ctx, found);
  return {
    rules: tally('Context rules', field('Rule__c'), 'Context', 'price-list', source, found, [], ctx.scopeLabel),
    dimensions,
  };
}

/** Compare context dimensions referenced by the compiled context rules. */
async function compareDimensions(ctx: CheckContext, ruleIds: Set<string>): Promise<CompiledCount> {
  useStep(ctx, JOB_CONTEXT, 'Context dimensions');
  const source = new Set<string>();
  const found = new Set<string>();
  if (ruleIds.size === 0) {
    skipCompare(ctx, CONTEXT_DIM);
    return tally(
      'Context dimensions',
      field('ContextDimension__c'),
      null,
      'price-list',
      source,
      found,
      [],
      ctx.scopeLabel
    );
  }
  const payloads = await ctx.payloads.load(
    CONTEXT,
    [...ruleIds],
    validationLabel('read-compiled-context-rules-and-collect-dimension')
  );
  const refs = new Set<string>();
  for (const payload of payloads.values()) collectDimensionRefs(payload.value, refs);
  if (refs.size === 0) {
    skipCompare(ctx, CONTEXT_DIM);
    return tally(
      'Context dimensions',
      field('ContextDimension__c'),
      null,
      'price-list',
      source,
      found,
      [],
      ctx.scopeLabel
    );
  }
  const snapshotId = maxSnapshot(ctx.index, CONTEXT_DIM, CONTEXT_DIM_KEY, ctx.allowed);
  let blob: unknown = null;
  if (snapshotId !== null) {
    noteHit(ctx, CONTEXT_DIM_KEY, snapshotId);
    const loaded = await ctx.payloads.load(
      CONTEXT_DIM,
      [CONTEXT_DIM_KEY],
      validationLabel('read-the-compiled-contextdimensions-payload-and-look')
    );
    blob = loaded.get(CONTEXT_DIM_KEY)?.value ?? null;
  }
  const body = JSON.stringify(blob ?? '');
  for (const ref of refs) {
    source.add(ref);
    if (hasToken(body, ref)) found.add(ref);
  }
  return tally(
    'Context dimensions',
    field('ContextDimension__c'),
    null,
    'price-list',
    source,
    found,
    [],
    ctx.scopeLabel
  );
}

/**
 * Compare standalone product configuration procedures and their entity filters with compiled procedure
 * payloads.
 */
async function compareProcedures(
  ctx: CheckContext,
  products: Map<string, ProductFact>
): Promise<{ procedures: CompiledCount; filters: CompiledCount }> {
  useStep(ctx, JOB_PCP, 'Standalone product configuration procedures');
  const groupKeys = procedureGroupKeys(ctx, products);
  const found = new Set<string>();
  const filterSource = new Set<string>();
  const filterFound = new Set<string>();
  if (groupKeys.size === 0) {
    skipCompare(ctx, ADVANCED);
    return procedureCounts(ctx, new Set(), found, [], filterSource, filterFound);
  }
  const classified = classifyProcedures(await loadProcedureRows(ctx, groupKeys), await attributeOwnedProcedures(ctx));
  const byGroup = new Map<string, ProcedureFact[]>();
  for (const procedure of classified.procedures) {
    const group = byGroup.get(procedure.groupKey) ?? [];
    group.push(procedure);
    byGroup.set(procedure.groupKey, group);
  }
  if (byGroup.size === 0) skipCompare(ctx, ADVANCED);
  await matchProcedureGroups(ctx, byGroup, found, filterSource, filterFound);
  for (const procedure of classified.procedures) {
    if (found.has(procedure.id) || procedure.filterId === '') continue;
    filterSource.add(procedure.filterId);
  }
  return procedureCounts(ctx, classified.source, found, classified.excluded, filterSource, filterFound);
}

/**
 * Collect procedures that belong to an Attributes Configuration rule so standalone procedure checks
 * can skip them.
 */
async function attributeOwnedProcedures(ctx: CheckContext): Promise<Set<string>> {
  const rows = await ask(
    ctx,
    `SELECT ${field('ProductConfigurationProcedureId__c')} FROM ${field('RuleAction__c')} WHERE ${field(
      'RuleId__r'
    )}.${field('Type__c')} = 'Attributes Configuration' AND ${field('RuleId__r')}.${field(
      'IsActive__c'
    )} = true AND ${field('ProductConfigurationProcedureId__c')} != null`,
    validationLabel('find-procedures-used-by-an-attribute-configuration'),
    'RuleAction__c'
  );
  return new Set(rows.map((row) => text(row[field('ProductConfigurationProcedureId__c')])).filter((id) => id !== ''));
}

/** Load product configuration procedures for the product group keys on this price list. */
async function loadProcedureRows(ctx: CheckContext, groupKeys: Set<string>): Promise<Array<Record<string, unknown>>> {
  return chunked(
    ctx.query,
    [...groupKeys],
    ID_CHUNK,
    (quoted) =>
      `SELECT Id, ${field('ProductGroupKey__c')}, ${field('EntityFilterId__c')} FROM ${field(
        'ProductConfigurationProcedure__c'
      )} WHERE ${field('ProductGroupKey__c')} IN (${quoted})`,
    queryAnnounce(
      ctx,
      validationLabel('load-procedures-for-the-product-group-keys'),
      'ProductConfigurationProcedure__c'
    )
  );
}

/**
 * Split procedure rows into eligible procedures and excluded ones, such as procedures owned by
 * attribute rules.
 */
function classifyProcedures(
  rows: Array<Record<string, unknown>>,
  excludedIds: Set<string>
): { procedures: ProcedureFact[]; source: Set<string>; excluded: ExcludedId[] } {
  const procedures: ProcedureFact[] = [];
  const source = new Set<string>();
  const excluded: ExcludedId[] = [];
  for (const row of rows) {
    const id = text(row.Id);
    const groupKey = text(row[field('ProductGroupKey__c')]);
    if (id === '' || groupKey === '') continue;
    if (excludedIds.has(id)) {
      excluded.push({ id, reason: 'Used by an attribute configuration rule' });
      continue;
    }
    procedures.push({ id, groupKey, filterId: text(row[field('EntityFilterId__c')]) });
    source.add(id);
  }
  return { procedures, source, excluded };
}

/** Match each product-group procedure set to its compiled PCP payload and record filter hits. */
async function matchProcedureGroups(
  ctx: CheckContext,
  byGroup: Map<string, ProcedureFact[]>,
  found: Set<string>,
  filterSource: Set<string>,
  filterFound: Set<string>
): Promise<void> {
  const present: Array<{ cacheKey: string; group: ProcedureFact[] }> = [];
  for (const [groupKey, group] of byGroup) {
    const cacheKey = `${groupKey}PCP`;
    const snapshotId = maxSnapshot(ctx.index, ADVANCED, cacheKey, ctx.allowed);
    if (snapshotId === null) continue;
    noteHit(ctx, cacheKey, snapshotId);
    present.push({ cacheKey, group });
  }
  const loaded = await ctx.payloads.load(
    ADVANCED,
    present.map((item) => item.cacheKey),
    validationLabel('read-the-compiled-procedure-map-and-match')
  );
  for (const item of present) {
    recordProcedureHits(record(loaded.get(item.cacheKey)?.value), item.group, found, filterSource, filterFound);
  }
}

/**
 * Mark procedures present in a compiled map, and mark their entity filters when the payload includes
 * them.
 */
function recordProcedureHits(
  map: Record<string, unknown> | null,
  group: ProcedureFact[],
  found: Set<string>,
  filterSource: Set<string>,
  filterFound: Set<string>
): void {
  for (const procedure of group) {
    if (!map || !Object.prototype.hasOwnProperty.call(map, procedure.id)) continue;
    found.add(procedure.id);
    if (procedure.filterId === '') continue;
    filterSource.add(procedure.filterId);
    const entry = record(map[procedure.id]);
    if (entry && text(entry.filterId) === procedure.filterId) filterFound.add(procedure.filterId);
  }
}

/** Build the procedure and entity-filter count rows from the ids that were eligible and found. */
function procedureCounts(
  ctx: CheckContext,
  source: Set<string>,
  found: Set<string>,
  excluded: ExcludedId[],
  filterSource: Set<string>,
  filterFound: Set<string>
): { procedures: CompiledCount; filters: CompiledCount } {
  return {
    procedures: tally(
      'Standalone product configuration procedures',
      field('ProductConfigurationProcedure__c'),
      null,
      'price-list',
      source,
      found,
      excluded,
      ctx.scopeLabel
    ),
    filters: tally(
      'Procedure entity filters',
      field('EntityFilter__c'),
      'Procedure',
      'price-list',
      filterSource,
      filterFound,
      [],
      ctx.scopeLabel
    ),
  };
}

/** Collect global group keys for products that the procedure compile includes. */
function procedureGroupKeys(ctx: CheckContext, products: Map<string, ProductFact>): Set<string> {
  const keys = new Set<string>();
  for (const product of products.values()) {
    if (!product.active || product.groupKey === '') continue;
    if (ctx.features.versioning && product.lifecycle !== 'Released') continue;
    if (!ctx.features.includeNonOrderableInPcp && !product.orderable) continue;
    keys.add(product.groupKey);
  }
  return keys;
}

/** Compare override definitions on compiled hierarchy roots with override ids in the hierarchy payload. */
async function compareOverrides(ctx: CheckContext, roots: ProductFact[], hierarchy: string): Promise<CompiledCount> {
  const source = new Set<string>();
  const found = new Set<string>();
  if (roots.length === 0) {
    return tally('Overrides', field('OverrideDefinition__c'), null, 'price-list', source, found, [], ctx.scopeLabel);
  }
  useStep(ctx, JOB_HIERARCHY, 'Overrides');
  const rows = await chunked(
    ctx.query,
    roots.map((root) => root.id),
    ID_CHUNK,
    (quoted) =>
      `SELECT Id, ${field('ProductId__c')}, ${field('OverridingProductChildItemId__c')}, ${field(
        'OverridingProductChildItemId__r'
      )}.${field('ChildProductId__c')} FROM ${field('OverrideDefinition__c')} WHERE ${field(
        'PromotionId__c'
      )} = null AND ${field('ProductId__c')} IN (${quoted})`,
    queryAnnounce(ctx, validationLabel('load-overrides-for-compiled-root-products-that'), 'OverrideDefinition__c')
  );
  const byProduct = new Map<string, Array<Record<string, unknown>>>();
  for (const row of rows) {
    const productId = text(row[field('ProductId__c')]);
    if (productId === '') continue;
    const group = byProduct.get(productId) ?? [];
    group.push(row);
    byProduct.set(productId, group);
  }
  const rootsWithOverrides = roots.filter((root) => (byProduct.get(root.id) ?? []).length > 0);
  const proofs = await loadHierarchyProofs(
    ctx,
    rootsWithOverrides,
    hierarchy,
    validationLabel('read-compiled-product-ids-for-roots-that'),
    validationLabel('read-hierarchy-json-to-confirm-the-overriding')
  );
  for (const root of rootsWithOverrides) {
    const proof = proofs.get(root.id) ?? { ids: new Set<string>([root.id]), body: '' };
    for (const row of byProduct.get(root.id) ?? []) {
      const id = text(row.Id);
      if (id === '') continue;
      source.add(id);
      if (overrideTookEffect(row, proof)) found.add(id);
    }
  }
  return tally('Overrides', field('OverrideDefinition__c'), null, 'price-list', source, found, [], ctx.scopeLabel);
}

/** Load compiled hierarchy bodies so override and attribute checks can see which ids were compiled. */
async function loadHierarchyProofs(
  ctx: CheckContext,
  roots: ProductFact[],
  hierarchy: string,
  productValidation: string,
  hierarchyValidation: string
): Promise<Map<string, { ids: Set<string>; body: string }>> {
  const productIds = await loadProductIdSets(ctx, roots, hierarchy, productValidation, hierarchyValidation);
  const keyByRoot = new Map<string, string>();
  for (const root of roots) {
    const hit = findKey(ctx.index, hierarchy, root.groupKey, ctx.allowed, ctx.features.versioning);
    if (!hit) continue;
    noteHit(ctx, hit.key, hit.snapshot);
    keyByRoot.set(root.id, hit.key);
  }
  const loaded = await ctx.payloads.load(hierarchy, [...keyByRoot.values()], hierarchyValidation, true);
  const proofs = new Map<string, { ids: Set<string>; body: string }>();
  for (const root of roots) {
    const key = keyByRoot.get(root.id);
    proofs.set(root.id, {
      ids: productIds.get(root.id) ?? new Set([root.id]),
      body: key ? loaded.get(key)?.body ?? '' : '',
    });
  }
  return proofs;
}

/** True when the overriding child product or product child item appears in the compiled hierarchy. */
function overrideTookEffect(row: Record<string, unknown>, proof: { ids: Set<string>; body: string }): boolean {
  const child = record(row[field('OverridingProductChildItemId__r')]);
  const childProductId = child ? text(child[field('ChildProductId__c')]) : '';
  const pciId = text(row[field('OverridingProductChildItemId__c')]);
  const productHit = childProductId !== '' && proof.ids.has(childProductId);
  if (proof.body === '') return productHit;
  const pciHit = pciId !== '' && hasToken(proof.body, pciId);
  if (childProductId === '') return pciHit;
  return productHit && pciHit;
}

/** Compare attribute assignments on compiled products with attribute ids in the hierarchy payload. */
async function compareAttributes(
  ctx: CheckContext,
  roots: ProductFact[],
  compiledIds: Set<string>,
  hierarchy: string
): Promise<CompiledCount> {
  const source = new Set<string>();
  const found = new Set<string>();
  if (compiledIds.size === 0) {
    return tally('Attributes', field('Attribute__c'), null, 'price-list', source, found, [], ctx.scopeLabel);
  }
  useStep(ctx, JOB_HIERARCHY, 'Attributes');
  const rows = await chunked(
    ctx.query,
    [...compiledIds],
    ID_CHUNK,
    (quoted) =>
      `SELECT Id, ${field('ObjectId__c')}, ${field('AttributeId__c')}, ${field('AttributeId__r')}.${field(
        'Code__c'
      )} FROM ${field('AttributeAssignment__c')} WHERE ${field('ObjectId__c')} IN (${quoted})`,
    queryAnnounce(ctx, validationLabel('load-attribute-assignments-for-compiled-products'), 'AttributeAssignment__c')
  );
  if (rows.length === 0) {
    return tally('Attributes', field('Attribute__c'), null, 'price-list', source, found, [], ctx.scopeLabel);
  }
  const bodies = new Map<string, string>();
  const proofs = await loadHierarchyProofs(
    ctx,
    roots,
    hierarchy,
    validationLabel('read-compiled-product-ids-for-products-whose'),
    validationLabel('read-hierarchy-json-and-look-for-each')
  );
  for (const root of roots) {
    const proof = proofs.get(root.id);
    if (!proof) continue;
    bodies.set(root.id, proof.body);
    for (const id of proof.ids) {
      if (!bodies.has(id)) bodies.set(id, proof.body);
    }
  }
  for (const row of rows) {
    const productId = text(row[field('ObjectId__c')]);
    const attributeId = text(row[field('AttributeId__c')]);
    const attribute = record(row[field('AttributeId__r')]);
    const code = attribute ? text(attribute[field('Code__c')]) : '';
    const token = code || attributeId;
    if (productId === '' || token === '') continue;
    const label = `${productId}:${token}`;
    source.add(label);
    const body = bodies.get(productId) ?? '';
    if (hasToken(body, token)) found.add(label);
  }
  return tally('Attributes', field('Attribute__c'), null, 'price-list', source, found, [], ctx.scopeLabel);
}

/** Compare active pricebook entries for compiled products with the compiled pricebook sequence keys. */
async function comparePricebooks(ctx: CheckContext, roots: ProductFact[]): Promise<CompiledCount> {
  const source = new Set<string>();
  const found = new Set<string>();
  const excluded: ExcludedId[] = [];
  if (roots.length === 0) {
    return tally('Pricebook entries', 'PricebookEntry', null, 'price-list', source, found, excluded, ctx.scopeLabel);
  }
  useStep(ctx, JOB_RANGES, 'Pricebook entries');
  const rows = await chunked(
    ctx.query,
    roots.map((root) => root.id),
    ID_CHUNK,
    (quoted) => `SELECT Id, Product2Id, IsActive FROM PricebookEntry WHERE Product2Id IN (${quoted})`,
    queryAnnounce(ctx, validationLabel('load-price-book-entries-for-compiled-products'), 'PricebookEntry')
  );
  for (const row of rows) {
    const id = text(row.Id);
    if (id === '') continue;
    if (!isTrue(row.IsActive)) {
      excluded.push({ id, reason: 'Inactive' });
      continue;
    }
    source.add(id);
  }
  if (source.size === 0) {
    return tally('Pricebook entries', 'PricebookEntry', null, 'price-list', source, found, excluded, ctx.scopeLabel);
  }
  const location = sequenceLocation(ctx);
  if (!location) {
    return tally('Pricebook entries', 'PricebookEntry', null, 'price-list', source, found, excluded, ctx.scopeLabel);
  }
  noteHit(ctx, location.key, location.snapshot);
  const sequence = await ctx.payloads.load(
    location.type,
    [location.key],
    validationLabel('read-the-compiled-price-book-entry-sequence')
  );
  const rangeKeys = rangeKeysFrom(sequence.get(location.key)?.value).filter(
    (key) => maxSnapshot(ctx.index, location.type, key, ctx.allowed) !== null
  );
  const ranges = await ctx.payloads.load(
    location.type,
    rangeKeys,
    validationLabel('read-compiled-price-book-entry-ranges-and')
  );
  for (const id of source) {
    for (const payload of ranges.values()) {
      if (containsId(payload.value, id)) {
        found.add(id);
        break;
      }
    }
  }
  return tally('Pricebook entries', 'PricebookEntry', null, 'price-list', source, found, excluded, ctx.scopeLabel);
}

/** Find the compiled sequence key that holds pricebook-entry ranges. */
function sequenceLocation(ctx: CheckContext): { type: string; key: string; snapshot: number } | null {
  const types = [...new Set([hierarchyType(ctx.family), HIERARCHY_CART, HIERARCHY_DC])];
  for (const typeName of types) {
    for (const key of SEQUENCE_KEYS) {
      const snapshotId = maxSnapshot(ctx.index, typeName, key, ctx.allowed);
      if (snapshotId !== null) return { type: typeName, key, snapshot: snapshotId };
    }
  }
  return null;
}

/** Compare the five object-map scenarios with compiled mapper keys. */
async function compareMappers(ctx: CheckContext): Promise<CompiledCount[]> {
  useStep(ctx, JOB_MAPPERS, null);
  const rows = await ask(
    ctx,
    `SELECT ${field('SourceParentObject__c')}, ${field('DestinationParentObject__c')} FROM ${field(
      'CustomObjectMap__c'
    )}`,
    validationLabel('load-object-maps-for-the-five-compile'),
    'CustomObjectMap__c'
  );
  const present = new Set<string>();
  for (const row of rows) {
    const source = text(row[field('SourceParentObject__c')]).toLowerCase();
    const destination = text(row[field('DestinationParentObject__c')]).toLowerCase();
    for (const scenario of MAPPER_SCENARIOS) {
      if (scenario.sources.includes(source) && scenario.destinations.includes(destination)) present.add(scenario.id);
    }
  }
  if (present.size === 0) skipCompare(ctx, HIERARCHY_CART);
  return MAPPER_SCENARIOS.map((scenario) => mapperCount(ctx, scenario, present.has(scenario.id)));
}

/** Count one mapper scenario as eligible only when that source and destination map exists. */
function mapperCount(ctx: CheckContext, scenario: { id: string; label: string }, eligible: boolean): CompiledCount {
  const source = new Set<string>();
  const found = new Set<string>();
  if (eligible) {
    source.add(scenario.id);
    const key = `compiledMapper_${scenario.id}`;
    const snapshotId = maxSnapshot(ctx.index, HIERARCHY_CART, key, ctx.allowed);
    if (snapshotId !== null) {
      noteHit(ctx, key, snapshotId);
      found.add(scenario.id);
    }
  }
  return tally(scenario.label, field('CustomObjectMap__c'), scenario.id, 'org', source, found, [], ctx.scopeLabel);
}

/** Compare time plans and time policies with the compiled pricing cache. */
async function compareTimeCatalog(ctx: CheckContext): Promise<CompiledCount[]> {
  const typeName = priceType(ctx.family);
  return [
    await compareDatedRecords(ctx, 'Time plans', 'TimePlan__c', typeName),
    await compareDatedRecords(ctx, 'Time policies', 'TimePolicy__c', typeName),
  ];
}

/**
 * Keep active records whose effective dates include now, and compare those ids with the compiled
 * cache.
 */
async function compareDatedRecords(
  ctx: CheckContext,
  check: string,
  objectName: string,
  typeName: string
): Promise<CompiledCount> {
  useStep(ctx, JOB_PRICING, check);
  const rows = await ask(
    ctx,
    `SELECT Id, ${field('IsActive__c')}, ${field('EffectiveStartDate__c')}, ${field(
      'EffectiveEndDate__c'
    )} FROM ${field(objectName)}`,
    validationLabel('load-and-keep-active-effective', [check.toLowerCase()]),
    objectName
  );
  const source = new Set<string>();
  const found = new Set<string>();
  const excluded: ExcludedId[] = [];
  for (const row of rows) {
    const id = text(row.Id);
    if (id === '') continue;
    if (!isTrue(row[field('IsActive__c')])) {
      excluded.push({ id, reason: 'Inactive' });
      continue;
    }
    if (!withinWindow(row[field('EffectiveStartDate__c')], row[field('EffectiveEndDate__c')], ctx.now)) {
      excluded.push({ id, reason: 'Outside the effective window' });
      continue;
    }
    source.add(id);
    const snapshotId = maxSnapshot(ctx.index, typeName, id, ctx.allowed);
    if (snapshotId === null) continue;
    noteHit(ctx, id, snapshotId);
    found.add(id);
  }
  return tally(check, field(objectName), null, 'org', source, found, excluded, ctx.scopeLabel);
}

/**
 * Reads compiled payload bodies and keeps them only while the compile job that asked for them runs.
 * A later job that needs the same key reads it again, so memory stays at one job's payloads instead of
 * growing with every key the run touches.
 */
export class PayloadStore {
  private readonly loaded = new Map<string, LoadedPayload | null>();
  private readonly reported = new Set<string>();
  private scope: LogScope = PREPARE;

  /** Keep the query runner and the snapshots this store may read. */
  public constructor(
    private readonly query: SoqlRunner,
    private readonly active: number[],
    private readonly allowed: Set<number>,
    private readonly onUnreadable: (key: string) => void,
    private readonly log?: ProgressLog
  ) {}

  /** Attach later payload reads to the compile job and step that requested them. A new job drops the last job's payloads. */
  public use(scope: LogScope): void {
    if (scope.job !== this.scope.job) this.loaded.clear();
    this.scope = scope;
  }

  /**
   * Read CachedAPIResponse__c bodies for the requested keys, assembling overflow sequences into one
   * payload. Pass keepBody when the caller searches the raw text; otherwise only the parsed value is kept.
   */
  public async load(
    typeName: string,
    keys: string[],
    label = typeName,
    keepBody = false
  ): Promise<Map<string, LoadedPayload>> {
    const pending = [...new Set(keys)].filter((key) => {
      if (key === '') return false;
      const cached = this.loaded.get(storeKey(typeName, key));
      return cached === undefined || (keepBody && cached !== null && cached.body === null);
    });
    if (pending.length > 0 && this.active.length > 0) {
      const rows = await chunked(
        this.query,
        pending,
        PAYLOAD_CHUNK,
        (quoted) =>
          `SELECT ${field('CacheKey__c')}, ${field('OverflowSequence__c')}, ${field(
            'ConfigurationSnapshotId__c'
          )}, CreatedDate, ${field('ApiResponse__c')} FROM ${field('CachedAPIResponse__c')} WHERE ${field(
            'Type__c'
          )} = '${escapeSoqlString(typeName)}' AND ${field('CacheKey__c')} IN (${quoted}) AND ${snapshotClause(
            this.active
          )}`,
        (_step, _steps, from, to) => announcePayload(this.log, this.scope, label, typeName, from, to, pending.length)
      );
      const assembled = assemblePayloads(rows, this.allowed);
      for (const key of pending) {
        const payload = assembled.get(key);
        if (!payload) {
          this.loaded.set(storeKey(typeName, key), null);
          continue;
        }
        const parsed = parseBody(payload.body);
        // A key read again after a job change is still one unreadable payload.
        if (!parsed.ok && !this.reported.has(storeKey(typeName, key))) {
          this.reported.add(storeKey(typeName, key));
          this.onUnreadable(key);
        }
        this.loaded.set(storeKey(typeName, key), {
          snapshotId: payload.snapshotId,
          body: keepBody ? payload.body : null,
          value: parsed.ok ? parsed.value : null,
        });
      }
    }
    const result = new Map<string, LoadedPayload>();
    for (const key of keys) {
      const payload = this.loaded.get(storeKey(typeName, key));
      if (payload) result.set(key, payload);
    }
    return result;
  }
}

/** Build the map key for a cache type and cache key. */
function storeKey(typeName: string, key: string): string {
  return `${typeName}\u0000${key}`;
}

/** Join overflow rows for the same cache key into one body and keep the newest allowed snapshot. */
function assemblePayloads(
  rows: Array<Record<string, unknown>>,
  allowed: Set<number>
): Map<string, { snapshotId: number; body: string }> {
  const grouped = new Map<string, Array<{ snapshotId: number; overflow: number; body: string; created: string }>>();
  for (const row of rows) {
    const key = text(row[field('CacheKey__c')]);
    const snapshotId = numberValue(row[field('ConfigurationSnapshotId__c')]);
    if (key === '' || snapshotId === null || !allowed.has(snapshotId)) continue;
    const parts = grouped.get(key) ?? [];
    parts.push({
      snapshotId,
      overflow: numberValue(row[field('OverflowSequence__c')]) ?? 0,
      body: text(row[field('ApiResponse__c')]),
      created: text(row.CreatedDate),
    });
    grouped.set(key, parts);
  }
  const payloads = new Map<string, { snapshotId: number; body: string }>();
  for (const [key, parts] of grouped) {
    const snapshotId = Math.max(...parts.map((part) => part.snapshotId));
    const newest = new Map<number, { body: string; created: string }>();
    for (const part of parts) {
      if (part.snapshotId !== snapshotId) continue;
      const current = newest.get(part.overflow);
      if (!current || part.created >= current.created) newest.set(part.overflow, part);
    }
    const body = [...newest.entries()]
      .sort((left, right) => left[0] - right[0])
      .map((entry) => entry[1].body)
      .join('');
    payloads.set(key, { snapshotId, body });
  }
  return payloads;
}

/** Parse a cache body as JSON, including a JSON string stored inside another JSON string. */
function parseBody(body: string): { ok: true; value: unknown } | { ok: false; value: null } {
  const trimmed = body.trim();
  if (trimmed === '') return { ok: true, value: null };
  try {
    let value: unknown = JSON.parse(trimmed);
    if (typeof value === 'string') {
      try {
        value = JSON.parse(value);
      } catch {
        // A plain string is a valid payload. Callers decide what they can read from it.
      }
    }
    return { ok: true, value };
  } catch {
    return { ok: false, value: null };
  }
}

/**
 * Select active Configuration, Eligibility, Availability, and Attributes Configuration rules, limited
 * to Order objects when order-only is on.
 */
function activeRuleSoql(orderOnly: boolean): string {
  const objectFilter = orderOnly
    ? ` AND (${field('ObjectName__c')} = 'Order' OR ${field('ObjectName__c')} = 'OrderItem')`
    : '';
  return `SELECT Id, ${field('Type__c')} FROM ${field('Rule__c')} WHERE ${field('IsActive__c')} = true AND ${field(
    'Type__c'
  )} IN ('Configuration', 'Eligibility', 'Availability', 'Attributes Configuration')${objectFilter}`;
}

/**
 * Split active rules into configuration, eligibility, availability, and attributes-configuration id
 * sets.
 */
function groupRules(rows: Array<Record<string, unknown>>): {
  config: Set<string>;
  eligibility: Set<string>;
  availability: Set<string>;
  attrConfig: Set<string>;
} {
  const groups = {
    config: new Set<string>(),
    eligibility: new Set<string>(),
    availability: new Set<string>(),
    attrConfig: new Set<string>(),
  };
  for (const row of rows) {
    const id = text(row.Id);
    if (id === '') continue;
    const ruleType = text(row[field('Type__c')]);
    if (ruleType === RULE_TYPES[0]) groups.config.add(id);
    else if (ruleType === RULE_TYPES[1]) groups.eligibility.add(id);
    else if (ruleType === RULE_TYPES[2]) groups.availability.add(id);
    else if (ruleType === RULE_TYPES[3]) groups.attrConfig.add(id);
  }
  return groups;
}

/** Query related ids in chunks and return the non-blank values. */
async function relatedIds(
  query: SoqlRunner,
  ids: string[],
  template: string,
  valueFrom: (row: Record<string, unknown>) => string,
  announce?: ChunkAnnounce
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await chunked(query, ids, ID_CHUNK, (quoted) => template.replace('__IN__', quoted), announce);
  return new Set(rows.map(valueFrom).filter((value) => value !== ''));
}

/** Load product and related-product group keys from the rule actions of the given configuration rules. */
async function productGroupKeys(ctx: CheckContext, configIds: string[]): Promise<Set<string>> {
  const keys = new Set<string>();
  if (configIds.length === 0) return keys;
  const rows = await chunked(
    ctx.query,
    configIds,
    ID_CHUNK,
    (quoted) =>
      `SELECT ${field('ProductRelationshipId__r')}.${field('ProductGroupKey__c')}, ${field(
        'ProductRelationshipId__r'
      )}.${field('RelatedProductGroupKey__c')} FROM ${field('RuleAction__c')} WHERE ${field(
        'RuleId__c'
      )} IN (${quoted}) AND ${field('ProductRelationshipId__c')} != null`,
    queryAnnounce(ctx, validationLabel('load-product-group-keys-referenced-by-configuration'), 'RuleAction__c')
  );
  for (const row of rows) {
    const relationship = record(row[field('ProductRelationshipId__r')]);
    if (!relationship) continue;
    const left = text(relationship[field('ProductGroupKey__c')]);
    const right = text(relationship[field('RelatedProductGroupKey__c')]);
    if (left !== '') keys.add(left);
    if (right !== '') keys.add(right);
  }
  return keys;
}

/** Read product relationship ids from the rule actions in a compiled rule payload. */
function relationshipIds(rule: Record<string, unknown>): string[] {
  if (!Array.isArray(rule.ruleActions)) return [];
  const ids: string[] = [];
  for (const action of rule.ruleActions) {
    if (typeof action !== 'object' || action === null) continue;
    const relationshipId = (action as Record<string, unknown>).productRelationshipId;
    if (typeof relationshipId === 'string' && relationshipId !== '') ids.push(relationshipId);
  }
  return ids;
}

/** Read rule filter ids from a compiled rule, including keys in the compiled-filter map. */
function compiledFilterIds(rule: Record<string, unknown>): string[] {
  const ids = new Set<string>(stringList(rule.ruleFilterIds));
  const mapped = record(rule.filterIdToCompiledFilter);
  if (mapped) {
    for (const id of Object.keys(mapped)) {
      if (id !== '') ids.add(id);
    }
  }
  return [...ids];
}

/** Keep only non-empty strings from an array. */
function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item !== '');
}

/** Return the keys of an object, or an empty set when the value is missing. */
function keySet(value: Record<string, unknown> | null): Set<string> {
  return new Set(value ? Object.keys(value) : []);
}

/** Collect product id strings from a compiled product list. */
function idsFromProducts(value: unknown): Set<string> {
  const ids = new Set<string>();
  if (!Array.isArray(value)) return ids;
  for (const item of value) {
    if (typeof item === 'string' && item !== '') ids.add(item);
  }
  return ids;
}

/** Collect product ids from the results object of a compiled hierarchy payload. */
function idsFromHierarchy(value: unknown): Set<string> {
  const ids = new Set<string>();
  const results = record(record(value)?.results);
  if (!results) return ids;
  for (const id of Object.keys(results)) {
    if (id !== '') ids.add(id);
  }
  return ids;
}

/** Walk a compiled price payload and collect price list entry ids. */
function collectPriceIds(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) collectPriceIds(item, into);
    return into;
  }
  const row = record(value);
  if (!row) return into;
  for (const [key, child] of Object.entries(row)) {
    if (PRICE_BUCKETS.has(key.toLowerCase()) && Array.isArray(child)) {
      for (const item of child) {
        const entry = record(item);
        const id = entry ? text(entry.id) || text(entry.Id) : '';
        if (id !== '') into.add(id);
      }
    } else {
      collectPriceIds(child, into);
    }
  }
  return into;
}

/** Walk a payload and collect context dimension ids and codes. */
function collectDimensionRefs(value: unknown, into: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) collectDimensionRefs(item, into);
    return;
  }
  const row = record(value);
  if (!row) return;
  for (const [key, child] of Object.entries(row)) {
    if (DIMENSION_KEYS.has(key) && typeof child === 'string' && child !== '') into.add(child);
    else collectDimensionRefs(child, into);
  }
}

/** Flatten compiled price-range keys, parsing a JSON string when the cache stores one. */
function rangeKeysFrom(value: unknown): string[] {
  if (typeof value === 'string') {
    try {
      return rangeKeysFrom(JSON.parse(value));
    } catch {
      return value === '' ? [] : [value];
    }
  }
  if (Array.isArray(value)) return value.flatMap((item) => rangeKeysFrom(item));
  return [];
}

/** True for a character that continues an identifier, so a match next to it is part of a longer code. */
function isTokenChar(char: string | undefined): boolean {
  return char !== undefined && /[\w-]/.test(char);
}

/**
 * True when the token appears in the payload text as a whole code or id, not inside a longer one.
 * `SIZE` matches `"SIZE"` but not `SIZE_XL` or `SIZE-XL`.
 */
export function hasToken(body: string, token: string): boolean {
  if (token === '') return false;
  let from = body.indexOf(token);
  while (from !== -1) {
    if (!isTokenChar(body[from - 1]) && !isTokenChar(body[from + token.length])) return true;
    from = body.indexOf(token, from + 1);
  }
  return false;
}

/** True when an id appears as a value, as a token in a string, or anywhere in a nested payload. */
function containsId(value: unknown, id: string): boolean {
  if (value === id) return true;
  if (typeof value === 'string') return value.split(/[^\w]+/).includes(id);
  if (Array.isArray(value)) return value.some((item) => containsId(item, id));
  const row = record(value);
  if (!row) return false;
  if (Object.prototype.hasOwnProperty.call(row, id)) return true;
  return Object.values(row).some((child) => containsId(child, id));
}

/** Find an exact cache key, or the versioned key that contains the id, on an allowed snapshot. */
function findKey(
  index: CacheIndex,
  typeName: string,
  exact: string,
  allowed: Set<number>,
  versioning: boolean
): { key: string; snapshot: number } | null {
  const exactSnapshot = maxSnapshot(index, typeName, exact, allowed);
  if (exactSnapshot !== null) return { key: exact, snapshot: exactSnapshot };
  if (!versioning || exact === '') return null;
  const prefix = `${exact};`;
  let best: { key: string; snapshot: number } | null = null;
  for (const key of index.get(typeName)?.keys() ?? []) {
    if (!key.startsWith(prefix)) continue;
    const snapshotId = maxSnapshot(index, typeName, key, allowed);
    if (snapshotId === null) continue;
    if (!best || snapshotId > best.snapshot) best = { key, snapshot: snapshotId };
  }
  return best;
}

/** Return the newest allowed snapshot that contains this cache key. */
function maxSnapshot(index: CacheIndex, typeName: string, key: string, allowed: Set<number>): number | null {
  const versions = index.get(typeName)?.get(key);
  if (!versions) return null;
  const matches = versions.filter((snapshotId) => allowed.has(snapshotId));
  if (matches.length === 0) return null;
  return Math.max(...matches);
}

/** Record the snapshot that held a hit, and mark the key stale when that snapshot is not the largest. */
function noteHit(ctx: CheckContext, key: string, snapshotId: number): void {
  if (snapshotId > 0) {
    ctx.selected.push(snapshotId);
    if (ctx.orgPhase) ctx.orgSelected.push(snapshotId);
  }
  if (ctx.largest !== null && snapshotId > 0 && snapshotId < ctx.largest) {
    ctx.stale.push(key);
    if (ctx.orgPhase) ctx.orgStale.push(key);
  }
}

/** Format the snapshot ids of the payloads that were read for these keys. */
function payloadSnapshot(payloads: Map<string, LoadedPayload>, keys: string[]): string | null {
  const snapshots: number[] = [];
  for (const key of keys) {
    const snapshotId = payloads.get(key)?.snapshotId;
    if (snapshotId !== undefined) snapshots.push(snapshotId);
  }
  return labelFor(snapshots);
}

/** Pick the cart or Digital Commerce hierarchy cache type for this compile family. */
function hierarchyType(family: CompileFamily): string {
  return family === 'cart' ? HIERARCHY_CART : HIERARCHY_DC;
}

/** Pick the cart or Digital Commerce pricing cache type for this compile family. */
function priceType(family: CompileFamily): string {
  return family === 'cart' ? PRICE_CART : PRICE_DC;
}

/** Count source ids against found ids and build the missing and excluded lists for one check. */
function tally(
  check: string,
  entity: string,
  detail: string | null,
  scope: CountScope,
  source: Set<string>,
  found: Set<string>,
  excluded: ExcludedId[],
  snapshotId: string | null
): CompiledCount {
  const missingIds = [...source].filter((id) => !found.has(id)).sort();
  const excludedIds = dedupeExcluded(excluded);
  return {
    job: CHECK_JOB[check] ?? JOB_PRICING,
    check,
    entity,
    detail,
    scope,
    source: source.size,
    cache: source.size - missingIds.length,
    missing: missingIds.length,
    excluded: excludedIds.length,
    snapshotScoped: true,
    snapshotId,
    missingIds,
    excludedIds,
  };
}

/** Keep the first exclusion reason for each id and sort the result by id. */
function dedupeExcluded(excluded: ExcludedId[]): ExcludedId[] {
  const byId = new Map<string, ExcludedId>();
  for (const item of excluded) {
    if (item.id === '' || byId.has(item.id)) continue;
    byId.set(item.id, item);
  }
  return [...byId.values()].sort((left, right) => left.id.localeCompare(right.id));
}

/**
 * Copy org-wide checks onto a price-list report that was run with includeOrgChecks false. Only what the
 * org-wide jobs found is carried over. The first price list's own unreadable keys, stale keys, and
 * snapshots stay with that price list, so one bad payload does not fail every later report.
 */
export function combineCompiledReports(org: CompiledDataReport, catalog: CompiledDataReport): CompiledDataReport {
  const counts = [
    ...org.counts.filter((item) => item.scope === 'org'),
    ...catalog.counts.filter((item) => item.scope === 'price-list'),
  ];
  const orgScope: OrgScope = org.orgScope ?? { unreadableCacheKeys: [], staleCacheKeys: [], selectedSnapshotIds: [] };
  const unreadable = [...new Set([...orgScope.unreadableCacheKeys, ...catalog.unreadableCacheKeys])];
  const stale = [...new Set([...orgScope.staleCacheKeys, ...catalog.staleCacheKeys])].sort();
  const { orgScope: ignored, ...catalogReport } = catalog;
  void ignored;
  return {
    ...summarize(counts, unreadable),
    priceListId: catalogReport.priceListId,
    orderOnly: catalogReport.orderOnly,
    versioning: catalogReport.versioning,
    includeNonOrderableInPcp: catalogReport.includeNonOrderableInPcp,
    enhancedCaching: catalogReport.enhancedCaching,
    compileFamily: catalogReport.compileFamily,
    featureMode: catalogReport.featureMode,
    snapshots: org.snapshots,
    selectedSnapshotIds: uniqueDecimals(
      [...orgScope.selectedSnapshotIds, ...catalogReport.selectedSnapshotIds].map((snapshotId) => Number(snapshotId))
    ),
    largestSnapshotId: org.largestSnapshotId,
    largestSnapshotStatus: org.largestSnapshotStatus,
    counts,
    unreadableCacheKeys: unreadable,
    staleCacheKeys: stale,
  };
}

/** Pass when nothing is missing and every cache body was readable. */
function summarize(counts: CompiledCount[], unreadable: string[]): Pick<CompiledDataReport, 'status' | 'summary'> {
  const missingSets = counts.filter((item) => item.missing > 0).length;
  if (missingSets === 0 && unreadable.length === 0) {
    return { status: 'pass', summary: `Compiled cache matches all ${counts.length} source sets` };
  }
  const parts: string[] = [];
  if (missingSets > 0) {
    parts.push(
      missingSets === 1
        ? '1 source set has records missing from the compiled cache'
        : `${missingSets} source sets have records missing from the compiled cache`
    );
  }
  if (unreadable.length > 0) {
    parts.push(
      unreadable.length === 1
        ? '1 compiled payload could not be read'
        : `${unreadable.length} compiled payloads could not be read`
    );
  }
  return { status: 'fail', summary: parts.join('. ') };
}

type ChunkAnnounce = (step: number, steps: number, from: number, to: number) => void;

/** Tell the progress log that a cache type was not compared in the current job because no source records exist. */
function skipCompare(ctx: CheckContext, ...typeNames: string[]): void {
  const { job, step } = ctx.scope;
  if (job === null) return;
  for (const typeName of typeNames) ctx.log?.({ job, step, validation: typeName, reads: typeName, skipped: true });
}

/** Point subsequent queries and payload reads at this compile job and step. */
function useStep(ctx: CheckContext, job: string, step: string | null): void {
  ctx.scope = { job, step };
  ctx.payloads.use(ctx.scope);
}

/** Run one SOQL query and record it on the current job and step. */
function ask(
  ctx: CheckContext,
  soql: string,
  label: string,
  objectName: string
): Promise<Array<Record<string, unknown>>> {
  return runQuery(ctx.query, soql, ctx.log, ctx.scope, label, objectName);
}

/** Run one SOQL query and announce it once. */
async function runQuery(
  query: SoqlRunner,
  soql: string,
  log: ProgressLog | undefined,
  scope: LogScope,
  label: string,
  objectName: string
): Promise<Array<Record<string, unknown>>> {
  announceQuery(log, scope, label, objectName, 1, 1);
  return query(soql);
}

/** Build the progress callback for a query that is split across several chunks. */
function queryAnnounce(ctx: CheckContext, label: string, objectName: string): ChunkAnnounce {
  return (step, steps) => announceQuery(ctx.log, ctx.scope, label, objectName, step, steps);
}

/** Record one query on the progress log, including the chunk number when the read is split. */
function announceQuery(
  log: ProgressLog | undefined,
  scope: LogScope,
  validation: string,
  reads: string,
  step: number,
  steps: number
): void {
  if (!log) return;
  log({
    job: scope.job,
    step: scope.step,
    validation,
    reads: steps <= 1 ? reads : `${reads} (${step} of ${steps})`,
  });
}

/** Record a payload read, including the key range when many keys are loaded together. */
function announcePayload(
  log: ProgressLog | undefined,
  scope: LogScope,
  validation: string,
  typeName: string,
  from: number,
  to: number,
  total: number
): void {
  const reads = total <= 1 ? typeName : `${typeName} keys ${from}-${to} of ${total}`;
  log?.({ job: scope.job, step: scope.step, validation, reads });
}

/** Run a SOQL template once per slice of ids so each statement stays within the length limit. */
async function chunked(
  query: SoqlRunner,
  values: string[],
  size: number,
  soqlFor: (quoted: string) => string,
  announce?: ChunkAnnounce
): Promise<Array<Record<string, unknown>>> {
  if (values.length === 0) return [];
  const records: Array<Record<string, unknown>> = [];
  const steps = Math.ceil(values.length / size);
  for (let index = 0, step = 1; index < values.length; index += size, step += 1) {
    const slice = values.slice(index, index + size);
    announce?.(step, steps, index + 1, index + slice.length);
    // Each IN list is its own bulk job, sent one after another so the org is not flooded.
    // eslint-disable-next-line no-await-in-loop
    records.push(...(await query(soqlFor(quotedIn(slice)))));
  }
  return records;
}

/** Build the snapshot filter, matching none when there is no active snapshot. */
function snapshotClause(snapshotIds: number[]): string {
  const ids = uniqueNumbers(snapshotIds);
  if (ids.length === 0) return `${field('ConfigurationSnapshotId__c')} = -1`;
  if (ids.length === 1) return `${field('ConfigurationSnapshotId__c')} = ${ids[0]}`;
  return `${field('ConfigurationSnapshotId__c')} IN (${ids.join(',')})`;
}

/** Quote SOQL string values for an IN list. */
function quotedIn(values: string[]): string {
  return values.map((value) => `'${escapeSoqlString(value)}'`).join(', ');
}

/**
 * Prefix a CPQ field or object name with vlocity_cmt. This is the canonical name, not the org's namespace:
 * `withCpqNamespace` rewrites queries to the --namespace value and maps result keys back to vlocity_cmt__.
 * Do not pass the namespace in here, or the row keys read by the checks will no longer match.
 */
function field(name: string): string {
  return `vlocity_cmt__${name}`;
}

/** Read a SOQL value as text, using an empty string for null and objects. */
function text(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

/** Parse a finite number, or return null when the value is blank or not numeric. */
function numberValue(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Render a snapshot id as text. */
function formatDecimal(value: number): string {
  return String(value);
}

/** Keep finite numbers once, highest first. */
function uniqueNumbers(values: number[]): number[] {
  return [...new Set(values.filter((value) => Number.isFinite(value)))].sort((left, right) => right - left);
}

/** Format the unique snapshot ids, highest first. */
function uniqueDecimals(values: number[]): string[] {
  return uniqueNumbers(values).map(formatDecimal);
}

/** Join snapshot ids for display, or return null when there are none. */
function labelFor(values: number[]): string | null {
  const labels = uniqueDecimals(values);
  return labels.length > 0 ? labels.join(', ') : null;
}

/** Return a plain object, or null for arrays and non-objects. */
function record(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** Read RecordType.DeveloperName from a row. */
function developerName(row: Record<string, unknown>): string {
  const recordType = record(row.RecordType);
  return recordType ? text(recordType.DeveloperName) : '';
}

/**
 * True when now is on or after the start and on or before the end. A blank date does not constrain
 * that side.
 */
function withinWindow(start: unknown, end: unknown, now: Date): boolean {
  const starts = parseDate(start);
  const ends = parseDate(end);
  if (starts && starts.getTime() > now.getTime()) return false;
  if (ends && ends.getTime() < now.getTime()) return false;
  return true;
}

/** Parse a date value, or return null when it is blank or invalid. */
function parseDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const raw = text(value);
  if (raw === '') return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** True when two Salesforce ids are equal, or when one is the 15-character form of the other. */
function sameId(candidate: string, wanted: string): boolean {
  return candidate === wanted || candidate.startsWith(wanted) || wanted.startsWith(candidate);
}

/** Format a date for a SOQL datetime literal. */
function soqlDateTime(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}
