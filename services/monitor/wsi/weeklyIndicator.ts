/**
 * Weekly indicator records for five Fashion readings.
 * Color and pattern breadth, assortment evolution, variant availability,
 * popularity position, and price evolution.
 * Registry definitions stay DEFINED. This module does not score, and it does
 * not collect deferred signals. A weekly cycle does not insert a V1 public row.
 */

import type { CategoryCoverageDiagnostic } from "@/lib/monitor/coverageDiagnostic";
import { isCoverageReason } from "@/lib/monitor/coverageDiagnostic";
import { absoluteCardPosition } from "@/services/monitor/wsi/fashionEvidence";
import { interpretVariantAvailability } from "@/services/monitor/wsi/fashionEvidence";
import { MonitorOperationError } from "@/services/monitor/monitorErrors";
import { getMonitorSource } from "@/services/monitor/monitorSources";
import type { MonitorSelection } from "@/services/monitor/monitorTypes";
import { categoryKeyFromUrl } from "@/services/monitor/monitorWebsiteIdentity";
import { explicitInstantKey } from "@/services/monitor/scoreV2/time";
import {
  trustworthyColourLabel,
  trustworthySizeLabel,
  type SolusquareColourReading,
  type SolusquareVariantReading,
} from "@/services/monitor/solusquareProduct";

export const WEEKLY_INDICATOR_VERSION = 1 as const;
export const WEEKLY_PAYLOAD_MAX_BYTES = 32768;
/** One source/week execution. A dead process can be replaced after this lease. */
export const WEEKLY_OWNERSHIP_LEASE_MS = 15 * 60 * 1000;
/** Fetching attempts for one open cycle. The next claim closes the cycle without scraping. */
export const WEEKLY_OWNERSHIP_MAX_ATTEMPTS = 3;

export const WEEKLY_COVERAGE_STATUSES = ["open", "complete", "partial", "failed", "missed"] as const;
export type WeeklyCoverageStatus = (typeof WEEKLY_COVERAGE_STATUSES)[number];

export const WEEKLY_OBSERVATION_OUTCOMES = ["observed", "cached", "missing", "failed", "conflict"] as const;
export type WeeklyObservationOutcome = (typeof WEEKLY_OBSERVATION_OUTCOMES)[number];

export const WEEKLY_VARIANT_STATES = ["AVAILABLE", "UNAVAILABLE", "UNKNOWN", "CONFLICTING"] as const;
export type WeeklyVariantState = (typeof WEEKLY_VARIANT_STATES)[number];

export const POPULARITY_GRANULARITIES = ["color_card", "product_card"] as const;
export type PopularityGranularity = (typeof POPULARITY_GRANULARITIES)[number];
/** Existing color-card rankings keep this value. Product-card rankings name themselves. */
export const POPULARITY_GRANULARITY = "color_card" as const;

const FORBIDDEN_PAYLOAD_KEYS = new Set([
  "html",
  "rawhtml",
  "raw_html",
  "stock",
  "description",
  "composition",
  "organizationid",
  "organization_id",
  "imagebinary",
  "imagebytes",
  "script",
]);

export type WeeklyVariantFact = {
  optionId: string;
  ref: string | null;
  colorId: string;
  state: WeeklyVariantState;
  /** Present only when the retailer page exposes an explicit length id. */
  lengthId?: string | null;
  /**
   * Source-provided size display label.
   * Absent on historical rows and when the acquisition did not supply a trustworthy label.
   * This is not a size identity and does not replace optionId, colorId, or lengthId.
   */
  size?: string;
  values?: WeeklyVariantState[];
};

export type WeeklyPopularityFact = {
  scopeKey: string;
  position: number | null;
  denominator: number | null;
  granularity: PopularityGranularity;
  sortValidated: boolean;
  complete: boolean;
  acquiredAt: string;
  /**
   * Color cards are not one family. A product card may assert a unique family rank
   * only when the completed universe contains that family once.
   */
  representsUniqueFamilyRank: boolean;
  representsVerifiedSales: false;
};

export type WeeklyColorFact = {
  ids: string[];
  count: number;
  acquiredAt: string;
  origin: "observed" | "cached";
};

/**
 * Optional compact colour-label mapping keyed by existing colour identity.
 * Absent on historical rows and when no qualified source label exists.
 * Labels are stored once per identity and do not replace colour or variant identity.
 */
export type WeeklyColourLabelMap = Record<string, string>;

export type WeeklyAssortmentFact = {
  comparable: boolean;
  priorCycleKey: string | null;
  variantIds: string[] | null;
  added: string[] | null;
  removed: string[] | null;
  unchanged: true | null;
};

export const WEEKLY_REFERENCE_MEANINGS = ["compare_at", "previous_price", "list_price"] as const;
export type WeeklyReferenceMeaning = (typeof WEEKLY_REFERENCE_MEANINGS)[number];

export type WeeklyPriceFact = {
  amount: string | null;
  currency: string | null;
  acquiredAt: string | null;
  origin: "observed" | "cached" | null;
  priorAmount: string | null;
  priorAcquiredAt: string | null;
  comparable: boolean;
  direction: "reduced" | "increased" | null;
  /**
   * Present only when observed variant prices differ.
   * A single price and a historical row leave these absent.
   */
  minAmount?: string;
  maxAmount?: string;
  /** Prior range ends. Absent when the prior week was a single price or had no range. */
  priorMinAmount?: string;
  priorMaxAmount?: string;
  /**
   * Explicit reference price observed with the selling price.
   * Historical rows leave these absent. Missing is not a full price.
   */
  referenceAmount?: string;
  referenceOrigin?: "observed" | "cached";
  referenceMeaning?: WeeklyReferenceMeaning;
};

/**
 * Default catalogue position from the existing default listing walk.
 * First-seen unique product-family order. Not a popularity rank.
 * Historical rows leave this absent.
 */
export type WeeklyDefaultPositionFact = {
  scopeKey: string;
  position: number;
  /** Present only when the default walk completed and the unique family count is established. */
  denominator: number | null;
  complete: boolean;
  acquiredAt: string;
  defaultSortValidated: true;
  representsVerifiedSales: false;
};

export type DefaultListingWalk = {
  scopeKey: string;
  acquiredAt: string;
  complete: boolean;
  defaultSortValidated: boolean;
  familyIds: readonly string[];
};

export type WeeklyPriceSpan = {
  minAmount: string;
  maxAmount: string;
};

export type WeeklyProductPayload = {
  v: typeof WEEKLY_INDICATOR_VERSION;
  kind: "product";
  observation: WeeklyObservationOutcome;
  acquiredAt: string | null;
  reusedAt: string | null;
  coverage: {
    status: Exclude<WeeklyCoverageStatus, "open">;
    categoryKeys: string[];
  };
  colors: WeeklyColorFact | null;
  assortment: WeeklyAssortmentFact;
  variants: WeeklyVariantFact[] | null;
  popularity: WeeklyPopularityFact[] | null;
  price: WeeklyPriceFact | null;
  /** Absent on historical rows and on retailers whose default walk is not verified. */
  defaultPosition?: WeeklyDefaultPositionFact | null;
  /**
   * Optional source colour labels keyed by retained colour identity.
   * Omitted when no qualified labels exist. Historical payloads leave this absent.
   */
  colorLabels?: WeeklyColourLabelMap;
};

export type WeeklyManifestHold = {
  ownerId: string;
  leaseExpiresAt: string;
  attempts: number;
};

export type WeeklyManifestPayload = {
  v: typeof WEEKLY_INDICATOR_VERSION;
  kind: "manifest";
  status: WeeklyCoverageStatus;
  categoryKeys: string[];
  scheduledWindowStart: string | null;
  scheduledWindowEnd: string | null;
  acquiredAt: string | null;
  scopeComplete: boolean;
  /** Present only on an open manifest. A finalized manifest has no holder. */
  hold?: WeeklyManifestHold;
  /** One compact category diagnostic. Absent on public Toscane manifests and on 0.4.0 finishes. */
  coverageDiagnostic?: CategoryCoverageDiagnostic;
};

const WEEKLY_OWNER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type WeeklyRecordBase = {
  id: string;
  sourceId: string;
  registeredSourceId: string;
  /** Null is public evidence. A UUID is private browser evidence for that tenant. */
  organizationId?: string | null;
  cycleKey: string;
  scheduledWindowStart: string | null;
  scheduledWindowEnd: string | null;
  acquiredAt: string | null;
  reusedAt: string | null;
  categoryKeys: string[];
  finalizedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type WeeklyManifestRecord = WeeklyRecordBase & {
  recordKind: "manifest";
  familyId: null;
  canonicalUrl: null;
  observationOutcome: null;
  coverageStatus: WeeklyCoverageStatus;
  payload: WeeklyManifestPayload;
};

export type WeeklyProductRecord = WeeklyRecordBase & {
  recordKind: "product";
  familyId: string;
  canonicalUrl: string;
  observationOutcome: WeeklyObservationOutcome;
  coverageStatus: Exclude<WeeklyCoverageStatus, "open">;
  payload: WeeklyProductPayload;
};

export type WeeklyIndicatorRecord = WeeklyManifestRecord | WeeklyProductRecord;

export type WeeklyIndicatorWriteResult = {
  record: WeeklyIndicatorRecord;
  created: boolean;
  replaced: boolean;
};

export type WeeklyDemandMonitor = {
  organizationId: string;
  monitorId: string;
  plan: string;
  configuration: {
    sources: readonly { sourceId: string; selection: MonitorSelection }[];
  };
};

export type PopularityWalkCards = {
  scopeKey: string;
  acquiredAt: string;
  sortValidated: boolean;
  complete: boolean;
  denominator: number | null;
  pages: readonly { pageNumber: number; cardCount: number }[];
  cards: readonly {
    familyId: string;
    colorId: string;
    pageNumber: number;
    withinPagePosition: number;
  }[];
};

const CYCLE_KEY = /^[0-9]{4}-W(?:0[1-9]|[1-4][0-9]|5[0-3])$/;
const MONEY = /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/;

export function isoWeekCycleKey(instant: string): string {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) {
    throw new MonitorOperationError("INVALID_CONFIGURATION", "Cycle instant is invalid.");
  }
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const weekday = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - weekday);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export function sourceEligibleForWeeklyAcquisition(input: {
  registeredSourceId: string;
  accessStatus: "feasible" | "blocked" | "cooldown" | null;
}): boolean {
  const defined = getMonitorSource(input.registeredSourceId);
  if (!defined || defined.productionAccess !== "feasible") return false;
  if (input.accessStatus != null && input.accessStatus !== "feasible") return false;
  return true;
}

function categoryKeysOf(selection: MonitorSelection): string[] {
  if (selection.mode !== "categories") return [];
  const keys = new Set<string>();
  for (const url of selection.categoryUrls) {
    try {
      keys.add(categoryKeyFromUrl(url));
    } catch {
      // An invalid category URL is not expanded into a catalog walk.
    }
  }
  return [...keys];
}

export function weeklyAcquisitionScope(input: {
  registeredSourceId: string;
  sourceActive: boolean;
  customers: readonly {
    plan: string;
    active: boolean;
    sources: readonly { sourceId: string; selection: MonitorSelection }[];
  }[];
}): { acquire: boolean; reason: "inactive_source" | "no_eligible_demand" | "selected_categories"; categoryKeys: string[] } {
  if (!input.sourceActive) {
    return { acquire: false, reason: "inactive_source", categoryKeys: [] };
  }
  const keys = new Set<string>();
  for (const customer of input.customers) {
    if (!customer.active || customer.plan !== "full") continue;
    for (const source of customer.sources) {
      if (source.sourceId !== input.registeredSourceId) continue;
      for (const key of categoryKeysOf(source.selection)) keys.add(key);
    }
  }
  const categoryKeys = [...keys].sort();
  if (categoryKeys.length === 0) {
    return { acquire: false, reason: "no_eligible_demand", categoryKeys: [] };
  }
  return { acquire: true, reason: "selected_categories", categoryKeys };
}

export function weeklyScopeFromDemandMonitors(input: {
  registeredSourceId: string;
  sourceActive: boolean;
  monitors: readonly WeeklyDemandMonitor[];
}): ReturnType<typeof weeklyAcquisitionScope> {
  return weeklyAcquisitionScope({
    registeredSourceId: input.registeredSourceId,
    sourceActive: input.sourceActive,
    customers: input.monitors.map((monitor) => ({
      plan: monitor.plan,
      active: true,
      sources: monitor.configuration.sources,
    })),
  });
}

export function moneyAmount(value: string | number | null | undefined): string | null {
  if (value == null) return null;
  const text = typeof value === "number" ? value.toFixed(2) : value.trim();
  return MONEY.test(text) ? text : null;
}

function sortedCopy(values: readonly string[]): string[] {
  return [...values].sort();
}

function sameSet(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  const a = sortedCopy(left);
  const b = sortedCopy(right);
  return a.every((value, index) => value === b[index]);
}

export function resolveSolusquareVariants(
  rows: readonly SolusquareVariantReading[],
): WeeklyVariantFact[] {
  const groups = new Map<string, SolusquareVariantReading[]>();
  for (const row of rows) {
    const key = `${row.colorId}\u0000${row.optionId}`;
    const current = groups.get(key);
    if (current) current.push(row);
    else groups.set(key, [row]);
  }
  const facts: WeeklyVariantFact[] = [];
  for (const group of groups.values()) {
    const first = group[0];
    if (!first) continue;
    const explicit = new Set<WeeklyVariantState>();
    let unknown = false;
    for (const row of group) {
      const category = interpretVariantAvailability({
        rowPresent: true,
        explicitUnavailable: row.explicitUnavailable,
        hidden: row.hidden,
      });
      if (category === "AVAILABLE" || category === "UNAVAILABLE") explicit.add(category);
      else unknown = true;
    }
    let state: WeeklyVariantState = "UNKNOWN";
    let values: WeeklyVariantState[] | undefined;
    if (explicit.size > 1) {
      state = "CONFLICTING";
      values = [...explicit].sort();
    } else if (unknown) {
      state = "UNKNOWN";
    } else if (explicit.has("UNAVAILABLE")) {
      state = "UNAVAILABLE";
    } else if (explicit.has("AVAILABLE")) {
      state = "AVAILABLE";
    }
    const refs = new Set(group.map((row) => row.ref).filter((ref): ref is string => Boolean(ref)));
    const labels = new Set(
      group.map((row) => trustworthySizeLabel(row.size)).filter((label): label is string => Boolean(label)),
    );
    const size = labels.size === 1 ? [...labels][0] : undefined;
    facts.push({
      optionId: first.optionId,
      ref: refs.size === 1 ? ([...refs][0] ?? null) : null,
      colorId: first.colorId,
      state,
      ...(size ? { size } : {}),
      ...(values ? { values } : {}),
    });
  }
  facts.sort((left, right) =>
    `${left.colorId}:${left.optionId}`.localeCompare(`${right.colorId}:${right.optionId}`),
  );
  return facts;
}

export function variantIdentity(fact: Pick<WeeklyVariantFact, "colorId" | "optionId" | "lengthId">): string {
  return fact.lengthId ? `${fact.colorId}:${fact.optionId}:${fact.lengthId}` : `${fact.colorId}:${fact.optionId}`;
}

export function weeklyRecordOrganization(record: { organizationId?: string | null }): string | null {
  return record.organizationId ?? null;
}

function incomparableAssortment(variantIds: string[] | null): WeeklyAssortmentFact {
  return {
    comparable: false,
    priorCycleKey: null,
    variantIds,
    added: null,
    removed: null,
    unchanged: null,
  };
}

export function compareAssortment(input: {
  currentIds: readonly string[] | null;
  currentCategoryKeys: readonly string[];
  currentComplete: boolean;
  prior: WeeklyProductRecord | null;
}): WeeklyAssortmentFact {
  const currentIds = input.currentIds == null ? null : sortedCopy(input.currentIds);
  if (!input.currentComplete || currentIds == null || input.prior == null) {
    return incomparableAssortment(currentIds);
  }
  if (input.prior.coverageStatus !== "complete" || input.prior.observationOutcome === "failed") {
    return incomparableAssortment(currentIds);
  }
  if (input.prior.observationOutcome === "missing" || input.prior.observationOutcome === "cached") {
    return incomparableAssortment(currentIds);
  }
  const priorIds = input.prior.payload.assortment.variantIds;
  if (priorIds == null || !sameSet(input.currentCategoryKeys, input.prior.categoryKeys)) {
    return incomparableAssortment(currentIds);
  }
  const priorSet = new Set(priorIds);
  const currentSet = new Set(currentIds);
  const added = currentIds.filter((id) => !priorSet.has(id));
  const removed = sortedCopy(priorIds).filter((id) => !currentSet.has(id));
  return {
    comparable: true,
    priorCycleKey: input.prior.cycleKey,
    variantIds: currentIds,
    added,
    removed,
    unchanged: added.length === 0 && removed.length === 0 ? true : null,
  };
}

export function comparePrice(input: {
  amount: string | null;
  currency: string | null;
  acquiredAt: string | null;
  origin: "observed" | "cached" | null;
  currentCategoryKeys: readonly string[];
  currentComplete: boolean;
  prior: WeeklyProductRecord | null;
}): WeeklyPriceFact {
  const base: WeeklyPriceFact = {
    amount: input.amount,
    currency: input.currency,
    acquiredAt: input.acquiredAt,
    origin: input.origin,
    priorAmount: null,
    priorAcquiredAt: null,
    comparable: false,
    direction: null,
  };
  if (input.origin !== "observed" || !input.currentComplete || input.prior == null) return base;
  const priorPrice = input.prior.payload.price;
  if (
    input.prior.coverageStatus !== "complete" ||
    input.prior.observationOutcome !== "observed" ||
    priorPrice == null ||
    priorPrice.origin !== "observed" ||
    priorPrice.amount == null ||
    input.amount == null ||
    priorPrice.currency == null ||
    input.currency == null ||
    priorPrice.currency !== input.currency ||
    !sameSet(input.currentCategoryKeys, input.prior.categoryKeys)
  ) {
    return base;
  }
  const current = Number(input.amount);
  const previous = Number(priorPrice.amount);
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return base;
  return {
    ...base,
    priorAmount: priorPrice.amount,
    priorAcquiredAt: priorPrice.acquiredAt,
    comparable: true,
    direction: current < previous ? "reduced" : current > previous ? "increased" : null,
  };
}

const CURRENCY_CODE = /^[A-Z]{3}$/;

/**
 * A confirmed min/max is stored beside a null single amount.
 * It is not compared with a single price. Both range ends must move the same way.
 */
export function applyWeeklyPriceSpan(
  fact: WeeklyPriceFact,
  span: WeeklyPriceSpan | null,
  input: {
    currency: string | null;
    currentCategoryKeys: readonly string[];
    currentComplete: boolean;
    prior: WeeklyProductRecord | null;
  },
): WeeklyPriceFact {
  if (fact.amount != null || !span) return fact;
  const minimum = moneyAmount(span.minAmount);
  const maximum = moneyAmount(span.maxAmount);
  if (!minimum || !maximum || Number(minimum) >= Number(maximum)) return fact;
  if (!input.currency || !CURRENCY_CODE.test(input.currency)) return fact;
  const next: WeeklyPriceFact = {
    ...fact,
    amount: null,
    currency: input.currency,
    minAmount: minimum,
    maxAmount: maximum,
    comparable: false,
    direction: null,
    priorAmount: null,
    priorAcquiredAt: null,
  };
  if (fact.origin !== "observed" || !input.currentComplete || input.prior == null) return next;
  const priorPrice = input.prior.payload.price;
  if (
    input.prior.coverageStatus !== "complete" ||
    input.prior.observationOutcome !== "observed" ||
    priorPrice == null ||
    priorPrice.origin !== "observed" ||
    priorPrice.currency !== input.currency ||
    priorPrice.amount != null ||
    !priorPrice.minAmount ||
    !priorPrice.maxAmount ||
    !sameSet(input.currentCategoryKeys, input.prior.categoryKeys)
  ) {
    return next;
  }
  const minDelta = Number(minimum) - Number(priorPrice.minAmount);
  const maxDelta = Number(maximum) - Number(priorPrice.maxAmount);
  if (!Number.isFinite(minDelta) || !Number.isFinite(maxDelta)) return next;
  const reduced = minDelta <= 0 && maxDelta <= 0 && (minDelta < 0 || maxDelta < 0);
  const increased = minDelta >= 0 && maxDelta >= 0 && (minDelta > 0 || maxDelta > 0);
  const unchanged = minDelta === 0 && maxDelta === 0;
  if (!reduced && !increased && !unchanged) return next;
  return {
    ...next,
    comparable: true,
    direction: reduced ? "reduced" : increased ? "increased" : null,
    priorMinAmount: priorPrice.minAmount,
    priorMaxAmount: priorPrice.maxAmount,
  };
}

export function popularityFactForFamily(
  walk: PopularityWalkCards,
  familyId: string,
  granularity: PopularityGranularity = POPULARITY_GRANULARITY,
): WeeklyPopularityFact | null {
  const mine = walk.cards.filter((card) => card.familyId === familyId);
  if (mine.length === 0) return null;
  const usable = walk.complete && walk.sortValidated && walk.denominator != null;
  let position: number | null = null;
  if (usable) {
    const counts = new Map<number, number>();
    for (const page of walk.pages) counts.set(page.pageNumber, page.cardCount);
    const orderedPages = [...counts.keys()].sort((left, right) => left - right);
    const absolutes: number[] = [];
    for (const card of mine) {
      const priorPages = orderedPages.filter((page) => page < card.pageNumber);
      if (priorPages.length !== card.pageNumber - 1) {
        position = null;
        absolutes.length = 0;
        break;
      }
      const resolved = absoluteCardPosition({
        pageNumber: card.pageNumber,
        withinPagePosition: card.withinPagePosition,
        priorPageCardCounts: card.pageNumber === 1 ? null : priorPages.map((page) => counts.get(page) ?? 0),
      });
      if (resolved.kind !== "absolute_card_position") {
        absolutes.length = 0;
        break;
      }
      absolutes.push(resolved.position);
    }
    if (absolutes.length > 0) position = Math.min(...absolutes);
  }
  const productCard = granularity === "product_card";
  const uniqueFamily = mine.length === 1;
  const complete = usable && position != null && (!productCard || uniqueFamily);
  return {
    scopeKey: walk.scopeKey,
    position: complete ? position : null,
    denominator: complete ? walk.denominator : null,
    granularity,
    sortValidated: walk.sortValidated,
    complete,
    acquiredAt: walk.acquiredAt,
    representsUniqueFamilyRank: productCard && complete,
    representsVerifiedSales: false,
  };
}

/**
 * First-seen unique family order from a verified default listing walk.
 * Popularity rank and Shopify JSON order are not accepted here.
 */
export function defaultPositionFactForFamily(
  walk: DefaultListingWalk,
  familyId: string,
): WeeklyDefaultPositionFact | null {
  if (!walk.defaultSortValidated) return null;
  const index = walk.familyIds.indexOf(familyId);
  if (index < 0) return null;
  const denominator = walk.complete ? walk.familyIds.length : null;
  if (walk.complete && (denominator == null || denominator < 1 || index + 1 > denominator)) return null;
  return {
    scopeKey: walk.scopeKey,
    position: index + 1,
    denominator,
    complete: walk.complete && denominator != null,
    acquiredAt: walk.acquiredAt,
    defaultSortValidated: true,
    representsVerifiedSales: false,
  };
}

export function attachWeeklyReferencePrice(
  fact: WeeklyPriceFact,
  input: {
    referenceAmount: string | number | null | undefined;
    referenceMeaning: WeeklyReferenceMeaning | null | undefined;
    origin: "observed" | "cached" | null;
  },
): WeeklyPriceFact {
  if (fact.amount == null || fact.minAmount != null || fact.maxAmount != null) return fact;
  if (!fact.currency || !CURRENCY_CODE.test(fact.currency) || input.origin == null) return fact;
  if (!input.referenceMeaning || !WEEKLY_REFERENCE_MEANINGS.includes(input.referenceMeaning)) return fact;
  const referenceAmount = moneyAmount(input.referenceAmount);
  if (!referenceAmount || Number(referenceAmount) <= 0) return fact;
  return {
    ...fact,
    referenceAmount,
    referenceOrigin: input.origin,
    referenceMeaning: input.referenceMeaning,
  };
}

export function comparePopularityScopes(
  prior: readonly WeeklyPopularityFact[] | null,
  current: readonly WeeklyPopularityFact[] | null,
): Array<{
  scopeKey: string;
  comparable: boolean;
  priorPosition: number | null;
  position: number | null;
  denominator: number | null;
}> {
  const keys = new Set<string>();
  for (const fact of prior ?? []) keys.add(fact.scopeKey);
  for (const fact of current ?? []) keys.add(fact.scopeKey);
  return [...keys].sort().map((scopeKey) => {
    const earlier = (prior ?? []).find((fact) => fact.scopeKey === scopeKey) ?? null;
    const later = (current ?? []).find((fact) => fact.scopeKey === scopeKey) ?? null;
    const comparable = Boolean(
      earlier &&
        later &&
        earlier.complete &&
        later.complete &&
        earlier.sortValidated &&
        later.sortValidated &&
        earlier.position != null &&
        later.position != null &&
        earlier.denominator != null &&
        later.denominator != null &&
        earlier.denominator === later.denominator &&
        earlier.granularity === later.granularity &&
        earlier.representsUniqueFamilyRank === later.representsUniqueFamilyRank &&
        earlier.representsVerifiedSales === false &&
        later.representsVerifiedSales === false,
    );
    return {
      scopeKey,
      comparable,
      priorPosition: comparable ? earlier?.position ?? null : null,
      position: comparable ? later?.position ?? null : null,
      denominator: comparable ? later?.denominator ?? null : null,
    };
  });
}

function colorFact(
  ids: readonly string[] | null,
  acquiredAt: string,
  origin: "observed" | "cached",
): WeeklyColorFact | null {
  if (ids == null) return null;
  const distinct = [...new Set(ids.filter((id) => id.trim().length > 0))].sort();
  return { ids: distinct, count: distinct.length, acquiredAt, origin };
}

function colourIdentityKey(value: string): string | null {
  const id = value.trim();
  return id.length > 0 ? id : null;
}

/**
 * One qualified label per retained colour identity.
 * Conflicting, empty, invalid, or identity-duplicating labels are omitted.
 */
export function compactColourLabels(input: {
  colorIds: readonly string[] | null;
  readings?: readonly SolusquareColourReading[] | null;
  labels?: WeeklyColourLabelMap | null;
  omitWhenIdentityEqualsLabel?: boolean;
}): WeeklyColourLabelMap | undefined {
  if (input.colorIds == null) return undefined;
  const allowed = new Set(
    input.colorIds.map((id) => colourIdentityKey(id)).filter((id): id is string => Boolean(id)),
  );
  if (allowed.size === 0) return undefined;
  const collected = new Map<string, Set<string>>();
  const observe = (rawId: string | null | undefined, rawLabel: unknown) => {
    const id = rawId == null ? null : colourIdentityKey(rawId);
    if (!id || !allowed.has(id)) return;
    const label = trustworthyColourLabel(rawLabel);
    if (!label) return;
    if (input.omitWhenIdentityEqualsLabel && label === id) return;
    const current = collected.get(id);
    if (current) current.add(label);
    else collected.set(id, new Set([label]));
  };
  for (const reading of input.readings ?? []) observe(reading.id, reading.label);
  if (input.labels) {
    for (const [rawId, rawLabel] of Object.entries(input.labels)) observe(rawId, rawLabel);
  }
  const mapping = Object.create(null) as WeeklyColourLabelMap;
  for (const id of [...allowed].sort()) {
    const labels = collected.get(id);
    if (!labels || labels.size !== 1) continue;
    mapping[id] = [...labels][0]!;
  }
  return Object.keys(mapping).length > 0 ? { ...mapping } : undefined;
}

export function retainedColourLabel(
  record: { payload: Pick<WeeklyProductPayload, "colorLabels"> },
  colorId: string,
): string | null {
  const labels = record.payload.colorLabels;
  if (!labels || typeof labels !== "object" || Array.isArray(labels)) return null;
  if (!Object.hasOwn(labels, colorId)) return null;
  return trustworthyColourLabel(labels[colorId]);
}

function stampProduct(input: {
  id: string;
  sourceId: string;
  registeredSourceId: string;
  familyId: string;
  canonicalUrl: string;
  cycleKey: string;
  scheduledWindowStart: string | null;
  scheduledWindowEnd: string | null;
  acquiredAt: string | null;
  reusedAt: string | null;
  observationOutcome: WeeklyObservationOutcome;
  coverageStatus: Exclude<WeeklyCoverageStatus, "open">;
  categoryKeys: readonly string[];
  payload: WeeklyProductPayload;
  finalizedAt: string | null;
  createdAt: string;
  organizationId?: string | null;
}): WeeklyProductRecord {
  const categoryKeys = sortedCopy(input.categoryKeys);
  return {
    id: input.id,
    sourceId: input.sourceId,
    registeredSourceId: input.registeredSourceId,
    organizationId: input.organizationId ?? null,
    recordKind: "product",
    familyId: input.familyId,
    canonicalUrl: input.canonicalUrl,
    cycleKey: input.cycleKey,
    scheduledWindowStart: input.scheduledWindowStart,
    scheduledWindowEnd: input.scheduledWindowEnd,
    acquiredAt: input.acquiredAt,
    reusedAt: input.reusedAt,
    observationOutcome: input.observationOutcome,
    coverageStatus: input.coverageStatus,
    categoryKeys,
    payload: {
      ...input.payload,
      coverage: { status: input.coverageStatus, categoryKeys },
    },
    finalizedAt: input.finalizedAt,
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
  };
}

export function weeklyProductFromObserved(input: {
  id: string;
  sourceId: string;
  registeredSourceId: string;
  familyId: string;
  canonicalUrl: string;
  cycleKey: string;
  acquiredAt: string;
  categoryKeys: readonly string[];
  coverageStatus: Exclude<WeeklyCoverageStatus, "open" | "missed">;
  colorIds: readonly string[] | null;
  /** Source colour readings used to retain one qualified label per identity. */
  colourReadings?: readonly SolusquareColourReading[] | null;
  /** Already retained colour labels, reused from a stored weekly row. */
  colorLabels?: WeeklyColourLabelMap | null;
  priceAmount: string | number | null;
  currency: string | null;
  variantRows: readonly SolusquareVariantReading[] | null;
  /** Explicit SFRA size states. When set, variantRows are not interpreted. */
  variants?: WeeklyVariantFact[] | null;
  organizationId?: string | null;
  popularity: readonly WeeklyPopularityFact[] | null;
  /** Confirmed differing variant prices. Ignored when a single amount is already set. */
  priceSpan?: WeeklyPriceSpan | null;
  /** Explicit reference price already parsed during this acquisition. */
  referenceAmount?: string | number | null;
  referenceMeaning?: WeeklyReferenceMeaning | null;
  defaultPosition?: WeeklyDefaultPositionFact | null;
  prior: WeeklyProductRecord | null;
  scheduledWindowStart?: string | null;
  scheduledWindowEnd?: string | null;
  finalizedAt?: string | null;
  createdAt: string;
}): WeeklyProductRecord {
  const variants =
    input.variants !== undefined ? input.variants : input.variantRows == null ? null : resolveSolusquareVariants(input.variantRows);
  const variantIds = variants == null || variants.length === 0 ? null : variants.map(variantIdentity);
  const conflicting = variants?.some((variant) => variant.state === "CONFLICTING") === true;
  const complete = input.coverageStatus === "complete";
  const colors = colorFact(input.colorIds, input.acquiredAt, "observed");
  const colorLabels = compactColourLabels({
    colorIds: colors?.ids ?? input.colorIds,
    readings: input.colourReadings,
    labels: input.colorLabels,
  });
  const payload: WeeklyProductPayload = {
    v: WEEKLY_INDICATOR_VERSION,
    kind: "product",
    observation: conflicting ? "conflict" : "observed",
    acquiredAt: input.acquiredAt,
    reusedAt: null,
    coverage: { status: input.coverageStatus, categoryKeys: sortedCopy(input.categoryKeys) },
    colors,
    assortment: compareAssortment({
      currentIds: variantIds,
      currentCategoryKeys: input.categoryKeys,
      currentComplete: complete,
      prior: input.prior,
    }),
    variants,
    popularity: input.popularity == null || input.popularity.length === 0 ? null : [...input.popularity],
    price: attachWeeklyReferencePrice(
      applyWeeklyPriceSpan(
        comparePrice({
          amount: moneyAmount(input.priceAmount),
          currency: input.currency,
          acquiredAt: input.acquiredAt,
          origin: "observed",
          currentCategoryKeys: input.categoryKeys,
          currentComplete: complete,
          prior: input.prior,
        }),
        input.priceSpan ?? null,
        {
          currency: input.currency,
          currentCategoryKeys: input.categoryKeys,
          currentComplete: complete,
          prior: input.prior,
        },
      ),
      {
        referenceAmount: input.referenceAmount,
        referenceMeaning: input.referenceMeaning,
        origin: "observed",
      },
    ),
    ...(input.defaultPosition ? { defaultPosition: input.defaultPosition } : {}),
    ...(colorLabels ? { colorLabels } : {}),
  };
  return stampProduct({
    ...input,
    scheduledWindowStart: input.scheduledWindowStart ?? null,
    scheduledWindowEnd: input.scheduledWindowEnd ?? null,
    reusedAt: null,
    observationOutcome: payload.observation,
    payload,
    finalizedAt: input.finalizedAt ?? null,
  });
}

export function weeklyProductFromCachedV1(input: {
  id: string;
  sourceId: string;
  registeredSourceId: string;
  familyId: string;
  canonicalUrl: string;
  cycleKey: string;
  observedAt: string;
  reusedAt: string;
  categoryKeys: readonly string[];
  coverageStatus: Exclude<WeeklyCoverageStatus, "open" | "missed">;
  colorIds: readonly string[] | null;
  priceAmount: string | null;
  currency: string | null;
  popularity?: readonly WeeklyPopularityFact[] | null;
  scheduledWindowStart?: string | null;
  scheduledWindowEnd?: string | null;
  finalizedAt?: string | null;
  createdAt: string;
}): WeeklyProductRecord {
  const payload: WeeklyProductPayload = {
    v: WEEKLY_INDICATOR_VERSION,
    kind: "product",
    observation: "cached",
    acquiredAt: input.observedAt,
    reusedAt: input.reusedAt,
    coverage: { status: input.coverageStatus, categoryKeys: sortedCopy(input.categoryKeys) },
    colors: colorFact(input.colorIds, input.observedAt, "cached"),
    assortment: incomparableAssortment(null),
    variants: null,
    popularity:
      input.popularity == null || input.popularity.length === 0 ? null : [...input.popularity],
    price: {
      amount: moneyAmount(input.priceAmount),
      currency: input.currency,
      acquiredAt: input.observedAt,
      origin: input.priceAmount == null ? null : "cached",
      priorAmount: null,
      priorAcquiredAt: null,
      comparable: false,
      direction: null,
    },
  };
  return stampProduct({
    id: input.id,
    sourceId: input.sourceId,
    registeredSourceId: input.registeredSourceId,
    familyId: input.familyId,
    canonicalUrl: input.canonicalUrl,
    cycleKey: input.cycleKey,
    scheduledWindowStart: input.scheduledWindowStart ?? null,
    scheduledWindowEnd: input.scheduledWindowEnd ?? null,
    acquiredAt: input.observedAt,
    reusedAt: input.reusedAt,
    observationOutcome: "cached",
    coverageStatus: input.coverageStatus,
    categoryKeys: input.categoryKeys,
    payload,
    finalizedAt: input.finalizedAt ?? null,
    createdAt: input.createdAt,
  });
}

export function weeklyProductFromFailed(input: {
  id: string;
  sourceId: string;
  registeredSourceId: string;
  familyId: string;
  canonicalUrl: string;
  cycleKey: string;
  categoryKeys: readonly string[];
  coverageStatus: Exclude<WeeklyCoverageStatus, "open" | "missed" | "complete">;
  createdAt: string;
  finalizedAt?: string | null;
}): WeeklyProductRecord {
  const payload: WeeklyProductPayload = {
    v: WEEKLY_INDICATOR_VERSION,
    kind: "product",
    observation: "failed",
    acquiredAt: null,
    reusedAt: null,
    coverage: { status: input.coverageStatus, categoryKeys: sortedCopy(input.categoryKeys) },
    colors: null,
    assortment: incomparableAssortment(null),
    variants: null,
    popularity: null,
    price: null,
  };
  return stampProduct({
    ...input,
    scheduledWindowStart: null,
    scheduledWindowEnd: null,
    acquiredAt: null,
    reusedAt: null,
    observationOutcome: "failed",
    coverageStatus: input.coverageStatus,
    payload,
    finalizedAt: input.finalizedAt ?? null,
  });
}

export function buildMissingProductRecord(input: {
  id: string;
  sourceId: string;
  registeredSourceId: string;
  familyId: string;
  canonicalUrl: string;
  cycleKey: string;
  categoryKeys: readonly string[];
  coverageStatus: WeeklyCoverageStatus;
  createdAt: string;
  finalizedAt?: string | null;
  organizationId?: string | null;
}): WeeklyProductRecord {
  if (input.coverageStatus !== "complete") {
    throw new MonitorOperationError(
      "INVALID_CONFIGURATION",
      "Incomplete scope cannot establish disappearance.",
    );
  }
  const payload: WeeklyProductPayload = {
    v: WEEKLY_INDICATOR_VERSION,
    kind: "product",
    observation: "missing",
    acquiredAt: null,
    reusedAt: null,
    coverage: { status: "complete", categoryKeys: sortedCopy(input.categoryKeys) },
    colors: null,
    assortment: incomparableAssortment(null),
    variants: null,
    popularity: null,
    price: null,
  };
  return stampProduct({
    ...input,
    canonicalUrl: input.canonicalUrl,
    scheduledWindowStart: null,
    scheduledWindowEnd: null,
    acquiredAt: null,
    reusedAt: null,
    observationOutcome: "missing",
    coverageStatus: "complete",
    payload,
    finalizedAt: input.finalizedAt ?? null,
  });
}

export function missingFamilyIds(input: {
  coverageStatus: WeeklyCoverageStatus;
  priorFamilyIds: readonly string[];
  currentFamilyIds: readonly string[];
}): string[] {
  if (input.coverageStatus !== "complete") return [];
  const current = new Set(input.currentFamilyIds);
  return input.priorFamilyIds.filter((id) => !current.has(id));
}

export function buildWeeklyManifest(input: {
  id: string;
  sourceId: string;
  registeredSourceId: string;
  cycleKey: string;
  coverageStatus: WeeklyCoverageStatus;
  categoryKeys: readonly string[];
  scheduledWindowStart?: string | null;
  scheduledWindowEnd?: string | null;
  acquiredAt?: string | null;
  finalizedAt?: string | null;
  createdAt: string;
  organizationId?: string | null;
  coverageDiagnostic?: CategoryCoverageDiagnostic | null;
}): WeeklyManifestRecord {
  const categoryKeys = sortedCopy(input.categoryKeys);
  const finalizedAt =
    input.coverageStatus === "open" ? null : (input.finalizedAt ?? input.createdAt);
  const payload: WeeklyManifestPayload = {
    v: WEEKLY_INDICATOR_VERSION,
    kind: "manifest",
    status: input.coverageStatus,
    categoryKeys,
    scheduledWindowStart: input.scheduledWindowStart ?? null,
    scheduledWindowEnd: input.scheduledWindowEnd ?? null,
    acquiredAt: input.acquiredAt ?? null,
    scopeComplete: input.coverageStatus === "complete",
    ...(input.coverageDiagnostic ? { coverageDiagnostic: input.coverageDiagnostic } : {}),
  };
  return {
    id: input.id,
    sourceId: input.sourceId,
    registeredSourceId: input.registeredSourceId,
    organizationId: input.organizationId ?? null,
    recordKind: "manifest",
    familyId: null,
    canonicalUrl: null,
    cycleKey: input.cycleKey,
    scheduledWindowStart: input.scheduledWindowStart ?? null,
    scheduledWindowEnd: input.scheduledWindowEnd ?? null,
    acquiredAt: input.acquiredAt ?? null,
    reusedAt: null,
    observationOutcome: null,
    coverageStatus: input.coverageStatus,
    categoryKeys,
    payload,
    finalizedAt,
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
  };
}

export function weeklyManifestHold(record: WeeklyIndicatorRecord | null): WeeklyManifestHold | null {
  if (!record || record.recordKind !== "manifest" || record.payload.hold == null) return null;
  const hold = record.payload.hold;
  if (!WEEKLY_OWNER_ID.test(hold.ownerId)) return null;
  if (Number.isNaN(Date.parse(hold.leaseExpiresAt))) return null;
  if (!Number.isInteger(hold.attempts) || hold.attempts < 1 || hold.attempts > 9) return null;
  return {
    ownerId: hold.ownerId,
    leaseExpiresAt: hold.leaseExpiresAt,
    attempts: hold.attempts,
  };
}

export function weeklyHoldIsLive(hold: WeeklyManifestHold | null, now: string): boolean {
  if (!hold) return false;
  const until = Date.parse(hold.leaseExpiresAt);
  const instant = Date.parse(now);
  return Number.isFinite(until) && Number.isFinite(instant) && until > instant;
}

export type WeeklyCycleReleaseInput = {
  sourceId: string;
  cycleKey: string;
  categoryKey: string;
  ownerId: string;
  now: string;
  organizationId?: string | null;
};

export type WeeklyCycleClaimInput = {
  sourceId: string;
  registeredSourceId: string;
  cycleKey: string;
  categoryKeys: readonly string[];
  ownerId: string;
  now: string;
  leaseExpiresAt: string;
  organizationId?: string | null;
};

export type WeeklyCycleClaim =
  | { outcome: "owned"; record: WeeklyManifestRecord; attempts: number }
  | { outcome: "busy"; record: WeeklyManifestRecord }
  | { outcome: "finalized"; record: WeeklyManifestRecord }
  | { outcome: "exhausted"; record: WeeklyManifestRecord; attempts: number };

export function decideWeeklyCycleClaim(input: {
  existing: WeeklyIndicatorRecord | null;
  ownerId: string;
  now: string;
  maxAttempts: number;
}):
  | { action: "insert"; attempts: number }
  | { action: "update"; attempts: number }
  | { action: "busy" }
  | { action: "exhausted"; attempts: number }
  | { action: "finalized" } {
  const existing = input.existing?.recordKind === "manifest" ? input.existing : null;
  if (existing?.finalizedAt) return { action: "finalized" };
  const hold = weeklyManifestHold(existing);
  const live = weeklyHoldIsLive(hold, input.now);
  if (existing && live && hold?.ownerId !== input.ownerId) return { action: "busy" };
  if (existing && live && hold?.ownerId === input.ownerId) {
    return { action: "update", attempts: hold.attempts };
  }
  if (!existing) return { action: "insert", attempts: 1 };
  const attempts = (hold?.attempts ?? 0) + 1;
  if (attempts > input.maxAttempts) return { action: "exhausted", attempts: hold?.attempts ?? input.maxAttempts };
  return { action: "update", attempts };
}

export function applyWeeklyManifestHold(input: {
  existing: WeeklyManifestRecord | null;
  sourceId: string;
  registeredSourceId: string;
  cycleKey: string;
  categoryKeys: readonly string[];
  ownerId: string;
  now: string;
  leaseExpiresAt: string;
  attempts: number;
  id: string;
}): WeeklyManifestRecord {
  const base = buildWeeklyManifest({
    id: input.existing?.id ?? input.id,
    sourceId: input.sourceId,
    registeredSourceId: input.registeredSourceId,
    organizationId: input.existing?.organizationId ?? null,
    cycleKey: input.cycleKey,
    coverageStatus: "open",
    categoryKeys: input.categoryKeys,
    createdAt: input.existing?.createdAt ?? input.now,
  });
  const record: WeeklyManifestRecord = {
    ...base,
    updatedAt: input.now,
    payload: {
      ...base.payload,
      hold: {
        ownerId: input.ownerId,
        leaseExpiresAt: input.leaseExpiresAt,
        attempts: input.attempts,
      },
    },
  };
  assertWeeklyRecord(record);
  return record;
}

export function releaseWeeklyManifestHold(
  record: WeeklyManifestRecord,
  ownerId: string,
  now: string,
): WeeklyManifestRecord | null {
  if (record.finalizedAt != null || record.coverageStatus !== "open") return null;
  const hold = weeklyManifestHold(record);
  if (!hold || hold.ownerId !== ownerId) return null;
  const released: WeeklyManifestRecord = {
    ...record,
    updatedAt: now,
    payload: {
      ...record.payload,
      hold: { ...hold, leaseExpiresAt: now },
    },
  };
  assertWeeklyRecord(released);
  return released;
}

export function weeklyPersistencePlan(records: readonly WeeklyIndicatorRecord[]): {
  weeklyRecords: readonly WeeklyIndicatorRecord[];
  publicObservationInserts: readonly [];
} {
  return { weeklyRecords: records, publicObservationInserts: [] };
}

const WEEKLY_PAYLOAD_REJECTED = "Weekly payload is not accepted.";
const WEEKLY_FINALIZED_EXISTS = "A finalized weekly record already exists.";

type WeeklyRefusalContext = {
  registeredSourceId?: string;
  categoryKeys?: readonly string[];
  cycleKey?: string;
  recordKind?: string;
};

function weeklyRefusalMetadata(
  reason: string,
  context?: WeeklyRefusalContext | null,
  extra?: Record<string, unknown>,
): Record<string, unknown> {
  const metadata: Record<string, unknown> = { reason };
  if (context?.registeredSourceId) metadata.registeredSourceId = context.registeredSourceId;
  const category = context?.categoryKeys?.length === 1 ? context.categoryKeys[0] : undefined;
  if (category) metadata.category = category;
  if (context?.cycleKey) metadata.cycleKey = context.cycleKey;
  if (context?.recordKind) metadata.recordKind = context.recordKind;
  if (extra) {
    for (const [key, value] of Object.entries(extra)) {
      if (value !== undefined) metadata[key] = value;
    }
  }
  return metadata;
}

function rejectWeeklyPayload(
  reason: string,
  context?: WeeklyRefusalContext | null,
  extra?: Record<string, unknown>,
): never {
  throw new MonitorOperationError(
    "CONSTRAINT_VIOLATION",
    WEEKLY_PAYLOAD_REJECTED,
    weeklyRefusalMetadata(reason, context, extra),
  );
}

export function rejectOversizedWeeklyPayload(record: WeeklyIndicatorRecord): void {
  const payloadBytes = Buffer.byteLength(JSON.stringify(record.payload));
  if (payloadBytes > WEEKLY_PAYLOAD_MAX_BYTES) {
    rejectWeeklyPayload("payload_too_large", record, {
      payloadBytes,
      payloadLimit: WEEKLY_PAYLOAD_MAX_BYTES,
    });
  }
}

/**
 * Count JSON structural `:` and `,` outside strings.
 * PostgreSQL jsonb::text inserts one space after each of those separators.
 */
export function jsonStructuralSeparatorCount(encoded: string): number {
  let count = 0;
  let inString = false;
  let escaped = false;
  for (let index = 0; index < encoded.length; index += 1) {
    const character = encoded[index]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === "\"") inString = false;
      continue;
    }
    if (character === "\"") inString = true;
    else if (character === ":" || character === ",") count += 1;
  }
  return count;
}

export type WeeklyPayloadByteMeasurements = {
  applicationBytes: number;
  sqlCompatibleUpperBound: number;
};

export type WeeklyPayloadCapacityQualification = WeeklyPayloadByteMeasurements & {
  qualification: "qualified" | "unqualified";
  databaseCompatibleBytes: number | null;
};

const ORDINARY_INTEGER_JSON = /^-?(?:0|[1-9]\d*)$/;

/**
 * Weekly payload numbers that JSON.stringify emits as ordinary decimal integers.
 * PostgreSQL jsonb::text can rewrite non-integers and exponent forms, so those
 * measurements stay unqualified. Prices remain strings and are not rewritten.
 */
export function weeklyPayloadNumericSerializationQualified(payload: unknown): boolean {
  if (typeof payload === "number") {
    return Number.isFinite(payload) && Number.isInteger(payload) && ORDINARY_INTEGER_JSON.test(JSON.stringify(payload));
  }
  if (Array.isArray(payload)) return payload.every((item) => weeklyPayloadNumericSerializationQualified(item));
  if (payload != null && typeof payload === "object") {
    return Object.values(payload).every((item) => weeklyPayloadNumericSerializationQualified(item));
  }
  return true;
}

/**
 * Application bytes are Buffer.byteLength(JSON.stringify(payload)).
 * The SQL-compatible spacing estimate adds one byte per structural separator to
 * reconstruct PostgreSQL jsonb::text spacing. For weekly payloads whose numbers
 * are ordinary integers, the six CTO PostgreSQL fixtures matched this estimate.
 * Arbitrary JSON is not assumed equivalent. The estimate is not a generic
 * PostgreSQL serializer.
 */
export function weeklyPayloadByteMeasurements(payload: unknown): WeeklyPayloadByteMeasurements {
  const encoded = JSON.stringify(payload);
  const applicationBytes = Buffer.byteLength(encoded);
  return {
    applicationBytes,
    sqlCompatibleUpperBound: applicationBytes + jsonStructuralSeparatorCount(encoded),
  };
}

export function weeklyPayloadCapacityQualification(payload: unknown): WeeklyPayloadCapacityQualification {
  const measurements = weeklyPayloadByteMeasurements(payload);
  const qualified = weeklyPayloadNumericSerializationQualified(payload);
  return {
    ...measurements,
    qualification: qualified ? "qualified" : "unqualified",
    databaseCompatibleBytes: qualified ? measurements.sqlCompatibleUpperBound : null,
  };
}

export function weeklyPayloadFitsApplicationCapacity(payload: unknown): boolean {
  return weeklyPayloadByteMeasurements(payload).applicationBytes <= WEEKLY_PAYLOAD_MAX_BYTES;
}

export function weeklyPayloadFitsSqlCompatibleCapacity(payload: unknown): boolean {
  const qualification = weeklyPayloadCapacityQualification(payload);
  return qualification.qualification === "qualified" && qualification.databaseCompatibleBytes != null
    ? qualification.databaseCompatibleBytes <= WEEKLY_PAYLOAD_MAX_BYTES
    : false;
}

function productHasOptionalDescriptiveEnrichment(record: WeeklyProductRecord): boolean {
  if (record.payload.colorLabels && Object.keys(record.payload.colorLabels).length > 0) return true;
  return (record.payload.variants ?? []).some((variant) => variant.size != null);
}

export function withoutOptionalDescriptiveEnrichment(record: WeeklyProductRecord): WeeklyProductRecord {
  const payload = { ...record.payload };
  delete payload.colorLabels;
  return {
    ...record,
    payload: {
      ...payload,
      variants: payload.variants
        ? payload.variants.map((variant) => {
            const rest = { ...variant };
            delete rest.size;
            return rest;
          })
        : payload.variants,
    },
  };
}

export type WeeklyOptionalEnrichmentDiagnostic = {
  registeredSourceId: string;
  familyId: string;
  cycleKey: string;
  observationId: string;
  mandatoryPayloadBytes: number;
  enrichedPayloadBytes: number;
  payloadLimit: number;
  optionalEnrichment: "withheld";
  reason: "optional_enrichment_capacity";
  outcome: "mandatory_candidate_selected";
};

export type WeeklyCapacityDiagnostic = {
  registeredSourceId: string;
  familyId: string | null;
  cycleKey: string;
  observationId: string;
  recordKind: WeeklyIndicatorRecord["recordKind"];
  applicationBytes: number;
  databaseCompatibleBytes: number | null;
  payloadLimit: number;
  reason: "payload_database_capacity" | "capacity_qualification_unresolved";
  capacityQualification: "qualified" | "unqualified";
  persistenceAttempted: false;
};

export type WeeklyPersistenceQualification = {
  record: WeeklyIndicatorRecord;
  enrichment: "retained" | "withheld" | "absent";
  diagnostic: WeeklyOptionalEnrichmentDiagnostic | null;
  capacityDiagnostic: WeeklyCapacityDiagnostic | null;
};

function weeklyCapacityDiagnostic(
  record: WeeklyIndicatorRecord,
  qualification: WeeklyPayloadCapacityQualification,
  reason: WeeklyCapacityDiagnostic["reason"],
): WeeklyCapacityDiagnostic {
  return {
    registeredSourceId: record.registeredSourceId,
    familyId: record.familyId,
    cycleKey: record.cycleKey,
    observationId: record.id,
    recordKind: record.recordKind,
    applicationBytes: qualification.applicationBytes,
    databaseCompatibleBytes: qualification.databaseCompatibleBytes,
    payloadLimit: WEEKLY_PAYLOAD_MAX_BYTES,
    reason,
    capacityQualification: qualification.qualification,
    persistenceAttempted: false,
  };
}

function rejectMandatoryDatabaseCapacity(
  record: WeeklyIndicatorRecord,
  qualification: WeeklyPayloadCapacityQualification,
): never {
  rejectWeeklyPayload("payload_database_capacity", record, {
    payloadBytes: qualification.applicationBytes,
    sqlCompatibleBytes: qualification.databaseCompatibleBytes,
    payloadLimit: WEEKLY_PAYLOAD_MAX_BYTES,
    persistenceAttempted: false,
    capacityQualification: qualification.qualification,
  });
}

function unresolvedCapacityDiagnostic(
  record: WeeklyIndicatorRecord,
  qualification: WeeklyPayloadCapacityQualification,
): WeeklyCapacityDiagnostic | null {
  if (qualification.qualification === "qualified") return null;
  return weeklyCapacityDiagnostic(record, qualification, "capacity_qualification_unresolved");
}

function enrichmentFitsPersistenceCapacity(record: WeeklyProductRecord): boolean {
  try {
    assertWeeklyRecord(record);
  } catch (error) {
    if (error instanceof MonitorOperationError && error.metadata?.reason === "payload_too_large") {
      return false;
    }
    throw error;
  }
  const qualification = weeklyPayloadCapacityQualification(record.payload);
  if (qualification.qualification !== "qualified") return true;
  return qualification.databaseCompatibleBytes != null && qualification.databaseCompatibleBytes <= WEEKLY_PAYLOAD_MAX_BYTES;
}

function qualifyMandatoryCandidate(record: WeeklyIndicatorRecord): WeeklyCapacityDiagnostic | null {
  assertWeeklyRecord(record);
  const qualification = weeklyPayloadCapacityQualification(record.payload);
  if (
    qualification.qualification === "qualified" &&
    qualification.databaseCompatibleBytes != null &&
    qualification.databaseCompatibleBytes > WEEKLY_PAYLOAD_MAX_BYTES
  ) {
    rejectMandatoryDatabaseCapacity(record, qualification);
  }
  return unresolvedCapacityDiagnostic(record, qualification);
}

/**
 * All-or-nothing optional size and colour labels.
 * Enriched and mandatory candidates use the same database-compatible capacity
 * qualification. When enrichment alone exceeds a qualified capacity, the
 * mandatory candidate is selected. A qualified mandatory overflow is refused
 * before persistence. Unqualified measurements do not claim database
 * compatibility and do not reject otherwise valid mandatory evidence.
 * This qualification happens before persistence and does not confirm a write.
 * An invalid mandatory payload keeps the established rejection.
 */
export function qualifyWeeklyRecordForPersistence(
  record: WeeklyIndicatorRecord,
): WeeklyPersistenceQualification {
  if (record.recordKind !== "product" || !productHasOptionalDescriptiveEnrichment(record)) {
    return {
      record,
      enrichment: "absent",
      diagnostic: null,
      capacityDiagnostic: qualifyMandatoryCandidate(record),
    };
  }
  const mandatory = withoutOptionalDescriptiveEnrichment(record);
  if (enrichmentFitsPersistenceCapacity(record)) {
    return {
      record,
      enrichment: "retained",
      diagnostic: null,
      capacityDiagnostic: unresolvedCapacityDiagnostic(record, weeklyPayloadCapacityQualification(record.payload)),
    };
  }
  const capacityDiagnostic = qualifyMandatoryCandidate(mandatory);
  const enrichedBytes = weeklyPayloadByteMeasurements(record.payload);
  const mandatoryBytes = weeklyPayloadByteMeasurements(mandatory.payload);
  return {
    record: mandatory,
    enrichment: "withheld",
    diagnostic: {
      registeredSourceId: record.registeredSourceId,
      familyId: record.familyId,
      cycleKey: record.cycleKey,
      observationId: record.id,
      mandatoryPayloadBytes: mandatoryBytes.applicationBytes,
      enrichedPayloadBytes: enrichedBytes.applicationBytes,
      payloadLimit: WEEKLY_PAYLOAD_MAX_BYTES,
      optionalEnrichment: "withheld",
      reason: "optional_enrichment_capacity",
      outcome: "mandatory_candidate_selected",
    },
    capacityDiagnostic,
  };
}

export function weeklyOptionalEnrichmentLogFields(
  diagnostic: WeeklyOptionalEnrichmentDiagnostic,
): Record<string, unknown> {
  return {
    registeredSourceId: diagnostic.registeredSourceId,
    familyId: diagnostic.familyId,
    cycleKey: diagnostic.cycleKey,
    observationId: diagnostic.observationId,
    mandatoryPayloadBytes: diagnostic.mandatoryPayloadBytes,
    enrichedPayloadBytes: diagnostic.enrichedPayloadBytes,
    payloadLimit: diagnostic.payloadLimit,
    optionalEnrichment: diagnostic.optionalEnrichment,
    reason: diagnostic.reason,
    outcome: diagnostic.outcome,
  };
}

export function weeklyCapacityLogFields(diagnostic: WeeklyCapacityDiagnostic): Record<string, unknown> {
  return {
    registeredSourceId: diagnostic.registeredSourceId,
    familyId: diagnostic.familyId,
    cycleKey: diagnostic.cycleKey,
    observationId: diagnostic.observationId,
    recordKind: diagnostic.recordKind,
    applicationBytes: diagnostic.applicationBytes,
    databaseCompatibleBytes: diagnostic.databaseCompatibleBytes,
    payloadLimit: diagnostic.payloadLimit,
    reason: diagnostic.reason,
    capacityQualification: diagnostic.capacityQualification,
    persistenceAttempted: diagnostic.persistenceAttempted,
  };
}

const WEEKLY_REFUSAL_LOG_KEYS = [
  "reason",
  "registeredSourceId",
  "category",
  "cycleKey",
  "recordKind",
  "payloadBytes",
  "payloadLimit",
  "payloadKey",
  "sqlCompatibleBytes",
  "persistenceAttempted",
  "capacityQualification",
] as const;

/** Safe internal fields for existing worker error logs. Omits payload content. */
export function weeklyRefusalLogFields(error: unknown): Record<string, unknown> {
  if (!(error instanceof MonitorOperationError) || error.metadata == null) return {};
  const fields: Record<string, unknown> = { errorCode: error.code };
  for (const key of WEEKLY_REFUSAL_LOG_KEYS) {
    const value = error.metadata[key];
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") fields[key] = value;
  }
  return fields;
}

function rejectPayloadKeys(value: unknown, context?: WeeklyRefusalContext | null): void {
  if (Array.isArray(value)) {
    for (const item of value) rejectPayloadKeys(item, context);
    return;
  }
  if (value == null || typeof value !== "object") {
    if (typeof value === "string" && value.includes("<")) {
      rejectWeeklyPayload("payload_markup", context);
    }
    return;
  }
  for (const [key, nested] of Object.entries(value)) {
    if (FORBIDDEN_PAYLOAD_KEYS.has(key.toLowerCase())) {
      rejectWeeklyPayload("payload_forbidden_key", context, { payloadKey: key.toLowerCase() });
    }
    rejectPayloadKeys(nested, context);
  }
}

export function weeklyCategoryKey(categoryKeys: readonly string[]): string {
  const key = categoryKeys.length === 1 ? categoryKeys[0] : undefined;
  if (!key) {
    rejectWeeklyPayload("category_key_count", { categoryKeys });
  }
  return key;
}

export function assertWeeklyRecord(record: WeeklyIndicatorRecord): void {
  const reject = (reason: string, extra?: Record<string, unknown>): never =>
    rejectWeeklyPayload(reason, record, extra);
  if (!CYCLE_KEY.test(record.cycleKey)) {
    reject("cycle_key");
  }
  if (record.categoryKeys.length !== 1) {
    reject("category_key_count");
  }
  const encoded = JSON.stringify(record.payload);
  const payloadBytes = Buffer.byteLength(encoded);
  if (payloadBytes > WEEKLY_PAYLOAD_MAX_BYTES) {
    reject("payload_too_large", { payloadBytes, payloadLimit: WEEKLY_PAYLOAD_MAX_BYTES });
  }
  if (encoded.includes("<")) {
    reject("payload_markup");
  }
  rejectPayloadKeys(record.payload, record);
  if (record.recordKind === "manifest") {
    if (record.familyId !== null || record.observationOutcome !== null) {
      reject("manifest_identity");
    }
    if (record.payload.kind !== "manifest" || record.payload.status !== record.coverageStatus) {
      reject("manifest_status");
    }
    if (record.coverageStatus === "open" && record.finalizedAt != null) {
      reject("manifest_open_finalized");
    }
    if (record.coverageStatus !== "open" && record.finalizedAt == null) {
      reject("manifest_closed_unfinalized");
    }
    if (record.payload.scopeComplete !== (record.coverageStatus === "complete")) {
      reject("manifest_scope_complete");
    }
    if (record.payload.hold != null) {
      if (record.coverageStatus !== "open" || weeklyManifestHold(record) == null) {
        reject("manifest_hold");
      }
    }
    const diagnostic = record.payload.coverageDiagnostic;
    if (diagnostic) {
      if (
        !isCoverageReason(diagnostic.reason) ||
        !diagnostic.categoryUrl.startsWith("https://") ||
        diagnostic.categoryUrl.includes("<") ||
        diagnostic.categoryUrl.length > 300 ||
        typeof diagnostic.pagesRead !== "number" ||
        !Number.isInteger(diagnostic.pagesRead) ||
        diagnostic.pagesRead < 0 ||
        diagnostic.pagesRead > 25 ||
        typeof diagnostic.enumeratedProductLinks !== "number"
      ) {
        reject("manifest_coverage_diagnostic");
      }
    }
    return;
  }
  if (record.payload.kind !== "product" || record.payload.observation !== record.observationOutcome) {
    reject("product_observation");
  }
  if (record.payload.acquiredAt !== record.acquiredAt) {
    reject("product_acquired_at");
  }
  const { assortment, variants, popularity, price, colors } = record.payload;
  if (record.coverageStatus !== "complete") {
    if (
      assortment.comparable ||
      assortment.added != null ||
      assortment.removed != null ||
      assortment.unchanged != null ||
      record.observationOutcome === "missing" ||
      price?.comparable ||
      price?.direction != null ||
      price?.priorAmount != null
    ) {
      throw new MonitorOperationError(
        "CONSTRAINT_VIOLATION",
        "Incomplete scope cannot establish disappearance or an unchanged state.",
      );
    }
  }
  if (record.observationOutcome === "cached") {
    if (variants != null) {
      throw new MonitorOperationError("CONSTRAINT_VIOLATION", "Cached V1 data cannot invent variant states.");
    }
    if (assortment.comparable || assortment.unchanged != null) {
      throw new MonitorOperationError("CONSTRAINT_VIOLATION", "Cached V1 data cannot invent an unchanged assortment.");
    }
    if (colors && colors.origin !== "cached") {
      reject("cached_color_origin");
    }
    if (colors && colors.acquiredAt !== record.acquiredAt) {
      reject("cached_color_acquired_at");
    }
  }
  if (variants) {
    for (const variant of variants) {
      if (!WEEKLY_VARIANT_STATES.includes(variant.state)) {
        reject("variant_state");
      }
      if (variant.state === "CONFLICTING" && (!variant.values || variant.values.length < 2)) {
        reject("variant_conflict_values");
      }
      if (variant.lengthId != null && !/^[A-Za-z0-9_-]{1,40}$/.test(variant.lengthId)) {
        reject("variant_length_id");
      }
      if (variant.size != null && trustworthySizeLabel(variant.size) !== variant.size) {
        reject("variant_size");
      }
    }
  }
  if (record.payload.colorLabels != null) {
    const labels = record.payload.colorLabels;
    if (typeof labels !== "object" || Array.isArray(labels) || labels == null) {
      reject("color_labels");
    }
    const known = new Set(colors?.ids ?? []);
    const entries = Object.entries(labels);
    if (entries.length === 0) {
      reject("color_labels");
    }
    for (const [colorId, label] of entries) {
      if (!known.has(colorId) || trustworthyColourLabel(label) !== label) {
        reject("color_labels");
      }
    }
  }
  if (record.observationOutcome === "conflict") {
    if (!variants?.some((variant) => variant.state === "CONFLICTING")) {
      reject("observation_conflict");
    }
  }
  if (price) assertWeeklyPrice(price, record);
  if (record.payload.defaultPosition) assertWeeklyDefaultPosition(record.payload.defaultPosition, record);
  if (popularity) {
    for (const fact of popularity) {
      if (
        (fact.granularity !== "color_card" && fact.granularity !== "product_card") ||
        fact.representsVerifiedSales !== false
      ) {
        reject("popularity_granularity");
      }
      if (fact.granularity === "color_card" && fact.representsUniqueFamilyRank !== false) {
        reject("popularity_color_card_rank");
      }
      if (fact.granularity === "product_card" && fact.complete && fact.representsUniqueFamilyRank !== true) {
        reject("popularity_product_card_rank");
      }
      if (fact.granularity === "product_card" && !fact.complete && fact.representsUniqueFamilyRank !== false) {
        reject("popularity_product_card_incomplete");
      }
      if (fact.complete && (fact.position == null || fact.denominator == null || !fact.sortValidated)) {
        reject("popularity_complete_rank");
      }
      if (!fact.complete && fact.position != null) {
        reject("popularity_incomplete_position");
      }
    }
  }
}

function assertWeeklyPrice(price: WeeklyPriceFact, record: WeeklyProductRecord): void {
  const reject = (reason: string): never => rejectWeeklyPayload(reason, record);
  const ranged = price.minAmount != null || price.maxAmount != null;
  if (ranged) {
    if (
      price.amount != null ||
      !price.minAmount ||
      !price.maxAmount ||
      !moneyAmount(price.minAmount) ||
      !moneyAmount(price.maxAmount) ||
      Number(price.minAmount) >= Number(price.maxAmount) ||
      !price.currency ||
      !CURRENCY_CODE.test(price.currency) ||
      price.origin !== "observed"
    ) {
      reject("price_range");
    }
  }
  const priorRange = price.priorMinAmount != null || price.priorMaxAmount != null;
  if (priorRange) {
    if (
      !price.comparable ||
      price.priorAmount != null ||
      !price.priorMinAmount ||
      !price.priorMaxAmount ||
      Number(price.priorMinAmount) >= Number(price.priorMaxAmount)
    ) {
      reject("price_prior_range");
    }
  }
  if (price.comparable && ranged && !priorRange) {
    reject("price_range_comparable");
  }
  const referenced = price.referenceAmount != null || price.referenceOrigin != null || price.referenceMeaning != null;
  if (referenced) {
    if (
      !price.referenceAmount ||
      !moneyAmount(price.referenceAmount) ||
      Number(price.referenceAmount) <= 0 ||
      (price.referenceOrigin !== "observed" && price.referenceOrigin !== "cached") ||
      !price.referenceMeaning ||
      !WEEKLY_REFERENCE_MEANINGS.includes(price.referenceMeaning) ||
      price.amount == null ||
      price.minAmount != null ||
      price.maxAmount != null ||
      !price.currency ||
      !CURRENCY_CODE.test(price.currency)
    ) {
      reject("price_reference");
    }
  }
}

function assertWeeklyDefaultPosition(
  fact: WeeklyDefaultPositionFact,
  record: WeeklyProductRecord,
): void {
  const reject = (reason: string): never => rejectWeeklyPayload(reason, record);
  if (
    fact.defaultSortValidated !== true ||
    fact.representsVerifiedSales !== false ||
    !Number.isInteger(fact.position) ||
    fact.position < 1 ||
    typeof fact.scopeKey !== "string" ||
    fact.scopeKey.trim() === "" ||
    fact.scopeKey !== record.categoryKeys[0] ||
    typeof fact.acquiredAt !== "string" ||
    !Number.isFinite(Date.parse(fact.acquiredAt))
  ) {
    reject("default_position");
  }
  if (fact.complete) {
    if (fact.denominator == null || !Number.isInteger(fact.denominator) || fact.denominator < fact.position) {
      reject("default_position_denominator");
    }
  } else if (fact.denominator != null) {
    reject("default_position_incomplete");
  }
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  if (value != null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) =>
      left.localeCompare(right),
    );
    return `{${entries.map(([key, nested]) => `${JSON.stringify(key)}:${stableStringify(nested)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

const WEEKLY_IDENTITY_TIMESTAMP_KEYS = new Set([
  "scheduledWindowStart",
  "scheduledWindowEnd",
  "acquiredAt",
  "reusedAt",
  "priorAcquiredAt",
  "leaseExpiresAt",
]);

function canonicalIdentityTimestamp(value: unknown): unknown {
  if (typeof value !== "string") return value;
  return explicitInstantKey(value) ?? value;
}

function canonicalizeIdentityTimestamps(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => canonicalizeIdentityTimestamps(item));
  if (value != null && typeof value === "object") {
    const canonical: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      canonical[key] = WEEKLY_IDENTITY_TIMESTAMP_KEYS.has(key)
        ? canonicalIdentityTimestamp(nested)
        : canonicalizeIdentityTimestamps(nested);
    }
    return canonical;
  }
  return value;
}

function contentIdentity(record: WeeklyIndicatorRecord): string {
  return stableStringify(
    canonicalizeIdentityTimestamps({
      organizationId: record.organizationId ?? null,
      sourceId: record.sourceId,
      registeredSourceId: record.registeredSourceId,
      recordKind: record.recordKind,
      familyId: record.familyId,
      canonicalUrl: record.canonicalUrl,
      cycleKey: record.cycleKey,
      scheduledWindowStart: record.scheduledWindowStart,
      scheduledWindowEnd: record.scheduledWindowEnd,
      acquiredAt: record.acquiredAt,
      reusedAt: record.reusedAt,
      observationOutcome: record.observationOutcome,
      coverageStatus: record.coverageStatus,
      categoryKeys: sortedCopy(record.categoryKeys),
      payload: record.payload,
      finalized: record.finalizedAt != null,
    }),
  );
}

export function decideWeeklyWrite(
  existing: WeeklyIndicatorRecord | null,
  incoming: WeeklyIndicatorRecord,
): { action: "insert" } | { action: "update"; id: string } | { action: "keep"; id: string } | { action: "reject" } {
  if (
    existing &&
    (weeklyRecordOrganization(existing) !== weeklyRecordOrganization(incoming) ||
      existing.sourceId !== incoming.sourceId ||
      existing.cycleKey !== incoming.cycleKey ||
      existing.recordKind !== incoming.recordKind ||
      existing.familyId !== incoming.familyId ||
      existing.categoryKeys.join("\u0000") !== incoming.categoryKeys.join("\u0000"))
  ) {
    return { action: "reject" };
  }
  if (!existing) return { action: "insert" };
  if (existing.finalizedAt != null) {
    return contentIdentity(existing) === contentIdentity(incoming)
      ? { action: "keep", id: existing.id }
      : { action: "reject" };
  }
  return { action: "update", id: existing.id };
}

export function weeklyWriteRejectReason(
  existing: WeeklyIndicatorRecord | null,
  incoming: WeeklyIndicatorRecord,
): "finalized_identity_mismatch" | "finalized_content_conflict" | "weekly_write_conflict" {
  if (
    existing &&
    (weeklyRecordOrganization(existing) !== weeklyRecordOrganization(incoming) ||
      existing.sourceId !== incoming.sourceId ||
      existing.cycleKey !== incoming.cycleKey ||
      existing.recordKind !== incoming.recordKind ||
      existing.familyId !== incoming.familyId ||
      existing.categoryKeys.join("\u0000") !== incoming.categoryKeys.join("\u0000"))
  ) {
    return "finalized_identity_mismatch";
  }
  if (existing?.finalizedAt != null && contentIdentity(existing) !== contentIdentity(incoming)) {
    return "finalized_content_conflict";
  }
  return "weekly_write_conflict";
}

export function rejectWeeklyWrite(
  existing: WeeklyIndicatorRecord | null,
  incoming: WeeklyIndicatorRecord,
): never {
  throw new MonitorOperationError(
    "CONSTRAINT_VIOLATION",
    WEEKLY_FINALIZED_EXISTS,
    weeklyRefusalMetadata(weeklyWriteRejectReason(existing, incoming), incoming),
  );
}
