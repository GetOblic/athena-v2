/**
 * Server-side intelligence scoring.
 * Qualification, filtering, and ordering use the complete fact set.
 * Raw observations and historical criteria are not rewritten.
 */
import "server-only";

import type {
  CustomerIntelligenceScore,
  ExactScoreTier,
  IntelligenceLevel,
  IntelligenceResultFacets,
  IntelligenceResultSort,
  IntelligenceScoreDistribution,
  IntelligenceScoreResult,
  ScoreClassificationKey,
} from "@/lib/monitor/intelligenceResult";
import { retailerName } from "@/lib/monitor/monitorWorkspaceModel";
import type { HistoricalIntelligenceEvent } from "@/lib/monitor/historicalIntelligence";
import { bestsellerScoreForDistinctColorPatternCount } from "@/services/monitor/bestsellerScoreContract";
import { BESTSELLER_SCORE_TYPE } from "@/services/monitor/intelligenceCapabilities";
import { MonitorOperationError } from "@/services/monitor/monitorErrors";
import {
  qualifiesUnderMaximumPrice,
  monitorResultPrice,
  type MaximumPriceEvidence,
  type MonitorObservationFact,
} from "@/services/monitor/monitorResultPage";

const LEVEL_MINIMUM: Record<IntelligenceLevel, 3 | 4 | 5> = {
  all: 3,
  strong_exceptional: 4,
  exceptional: 5,
};

export function assertServerScoringBoundary(): void {
  if (typeof globalThis !== "undefined" && "window" in globalThis && (globalThis as { window?: Window }).window) {
    throw new Error("Monitor scoring cannot run in a browser.");
  }
}

assertServerScoringBoundary();

export function assertSupportedScoreType(scoreType: string | null): typeof BESTSELLER_SCORE_TYPE {
  assertServerScoringBoundary();
  const requested = scoreType == null || scoreType === "" ? BESTSELLER_SCORE_TYPE : scoreType;
  if (requested !== BESTSELLER_SCORE_TYPE) {
    throw new MonitorOperationError("UNSUPPORTED_SCORE_TYPE", "This score type is not available.");
  }
  return BESTSELLER_SCORE_TYPE;
}

export function acceptsFutureScoreResult(result: IntelligenceScoreResult): string {
  return result.scoreType;
}

function classificationKey(score: 3 | 4 | 5): ScoreClassificationKey {
  if (score === 5) return "exceptional";
  if (score === 4) return "strong";
  return "emerging";
}

/**
 * Scores one already-normalized distinct color or pattern count.
 * Sizes, lengths, and separate color or pattern arrays are not inputs.
 */
export function deriveBestsellerScore(
  observationId: string,
  distinctColorPatternCount: number | null,
): CustomerIntelligenceScore | null {
  assertServerScoringBoundary();
  if (!observationId || distinctColorPatternCount == null) return null;
  const displayed = bestsellerScoreForDistinctColorPatternCount(distinctColorPatternCount);
  if (!displayed) return null;
  return {
    scoreType: displayed.scoreType,
    methodologyVersion: displayed.methodologyVersion,
    score: displayed.score,
    maximumScore: displayed.scale,
    classificationKey: classificationKey(displayed.score),
    derivation: "read_time_current_methodology",
  };
}

export type ScoredObservationFact = {
  fact: MonitorObservationFact;
  score: CustomerIntelligenceScore;
};

function levelAllows(score: number, level: IntelligenceLevel): boolean {
  return score >= LEVEL_MINIMUM[level];
}

function compareNullablePrice(
  leftAmount: string | null,
  rightAmount: string | null,
  direction: "price_asc" | "price_desc",
): number {
  const left = monitorResultPrice(leftAmount);
  const right = monitorResultPrice(rightAmount);
  if (left == null && right == null) return 0;
  if (left == null) return 1;
  if (right == null) return -1;
  return direction === "price_asc" ? left - right : right - left;
}

function compareScored(
  left: ScoredObservationFact,
  right: ScoredObservationFact,
  sort: IntelligenceResultSort,
): number {
  let primary = 0;
  if (sort === "score") primary = right.score.score - left.score.score;
  else if (sort === "price_asc" || sort === "price_desc") {
    primary = compareNullablePrice(left.fact.priceAmount, right.fact.priceAmount, sort);
  } else primary = right.fact.observedAt.localeCompare(left.fact.observedAt);
  if (primary !== 0) return primary;
  if (sort !== "observed") {
    const observed = right.fact.observedAt.localeCompare(left.fact.observedAt);
    if (observed !== 0) return observed;
  }
  return left.fact.id.localeCompare(right.fact.id);
}

type IntelligenceBusinessQuery = {
  facts: readonly MonitorObservationFact[];
  website: string | null;
  category: string | null;
  maxPrice: number | null;
  observedAfter: string | null;
  change: HistoricalIntelligenceEvent | null;
  changesByObservationId: ReadonlyMap<string, readonly HistoricalIntelligenceEvent[]>;
  /** Assigned category key to the analyzed sources that own that single category. */
  assignedCategorySources?: ReadonlyMap<string, readonly string[]>;
  /**
   * Confirmed variable-price evidence keyed by source and family.
   * Used only when the observation has no single amount.
   */
  priceEvidenceByFamily?: ReadonlyMap<string, MaximumPriceEvidence>;
};

function matchesBusinessFilters(fact: MonitorObservationFact, input: IntelligenceBusinessQuery): boolean {
  if (input.website) {
    const retailer = retailerName(fact.sourceId);
    if (fact.sourceId !== input.website && retailer !== input.website) return false;
  }
  if (input.category) {
    const ids = fact.categoryIds ?? [];
    const byAssignment = ids.includes(input.category);
    const byBreadcrumb = fact.category === input.category;
    const soleSource = ids.length === 0 && (input.assignedCategorySources?.get(input.category) ?? []).includes(fact.sourceId);
    if (!byAssignment && !byBreadcrumb && !soleSource) return false;
  }
  if (input.maxPrice != null) {
    const range =
      fact.priceAmount == null
        ? input.priceEvidenceByFamily?.get(`${fact.sourceId}\u0000${fact.familyId}`)
        : undefined;
    if (
      !qualifiesUnderMaximumPrice(
        {
          amount: fact.priceAmount,
          minAmount: range?.minAmount,
          maxAmount: range?.maxAmount,
          currency: fact.currency ?? range?.currency,
        },
        input.maxPrice,
      )
    ) {
      return false;
    }
  }
  if (input.observedAfter) {
    const observed = Date.parse(fact.observedAt);
    const bound = Date.parse(input.observedAfter);
    if (!Number.isFinite(observed) || !Number.isFinite(bound) || observed < bound) return false;
  }
  if (input.change) {
    const changes = input.changesByObservationId.get(fact.id) ?? [];
    if (!changes.includes(input.change)) return false;
  }
  return true;
}

function scoredBusinessMatches(input: IntelligenceBusinessQuery): ScoredObservationFact[] {
  const selected: ScoredObservationFact[] = [];
  for (const fact of input.facts) {
    const score = deriveBestsellerScore(fact.id, fact.distinctVariationCount);
    if (!score || !matchesBusinessFilters(fact, input)) continue;
    selected.push({ fact, score });
  }
  return selected;
}

export function countScoreTiers(input: IntelligenceBusinessQuery): IntelligenceScoreDistribution {
  assertServerScoringBoundary();
  const distribution: IntelligenceScoreDistribution = { exceptional: 0, strong: 0, emerging: 0 };
  for (const item of scoredBusinessMatches(input)) {
    if (item.score.score === 5) distribution.exceptional += 1;
    else if (item.score.score === 4) distribution.strong += 1;
    else distribution.emerging += 1;
  }
  return distribution;
}

export type CurrentOpportunitySet = {
  monitorId: string;
  /** Creation time of the latest execution supplied for this monitor. Earlier executions are not included. */
  executedAt: string;
  facts: readonly Pick<MonitorObservationFact, "id" | "sourceId" | "familyId" | "distinctVariationCount">[];
};

export type ConsolidatedCurrentOpportunities = {
  detectedOpportunities: number;
  distribution: IntelligenceScoreDistribution;
  overlappingFamilies: number;
};

/**
 * Aggregation semantics for the Market Intelligence dashboard.
 *
 * A current opportunity is a qualifying observation from the latest execution of a configured monitor.
 * The caller supplies only that latest execution. Earlier executions are omitted, so repeated historical
 * observations are not added to the current total.
 *
 * Each monitor card counts every qualifying observation in its own latest execution.
 * The consolidated total counts a retailer product family (source and family) once when that family
 * appears in more than one monitor's latest execution. The classification kept is the one from the
 * later execution. When those execution times are equal, the higher displayed tier is kept.
 * Observations of a family that appears in only one monitor stay in that monitor's own count, including
 * repeated observations inside that single execution.
 *
 * An execution whose result set could not be read in full must not be passed here. The caller presents
 * that dashboard total as unavailable rather than as a partial sum.
 */
export function consolidateCurrentOpportunities(
  sets: readonly CurrentOpportunitySet[],
): ConsolidatedCurrentOpportunities {
  assertServerScoringBoundary();
  type KeptObservation = {
    monitorId: string;
    executedAt: number;
    tier: ScoreClassificationKey;
    tierRank: number;
  };
  const grouped = new Map<string, KeptObservation[]>();
  for (const set of sets) {
    const executedAt = Date.parse(set.executedAt);
    const when = Number.isFinite(executedAt) ? executedAt : 0;
    for (const fact of set.facts) {
      const score = deriveBestsellerScore(fact.id, fact.distinctVariationCount);
      if (!score) continue;
      const key = `${fact.sourceId}\u0000${fact.familyId}`;
      const rows = grouped.get(key) ?? [];
      rows.push({
        monitorId: set.monitorId,
        executedAt: when,
        tier: score.classificationKey,
        tierRank: score.score,
      });
      grouped.set(key, rows);
    }
  }
  const distribution: IntelligenceScoreDistribution = { exceptional: 0, strong: 0, emerging: 0 };
  let overlappingFamilies = 0;
  let detectedOpportunities = 0;
  for (const rows of grouped.values()) {
    const monitors = new Set(rows.map((row) => row.monitorId));
    if (monitors.size > 1) {
      overlappingFamilies += 1;
      const kept = rows.reduce((best, row) => {
        if (row.executedAt > best.executedAt) return row;
        if (row.executedAt === best.executedAt && row.tierRank > best.tierRank) return row;
        return best;
      });
      distribution[kept.tier] += 1;
      detectedOpportunities += 1;
      continue;
    }
    for (const row of rows) {
      distribution[row.tier] += 1;
      detectedOpportunities += 1;
    }
  }
  return { detectedOpportunities, distribution, overlappingFamilies };
}

export type IntelligenceFacetScope = {
  sourceId: string;
  familiesAnalyzed: number;
  selection:
    | { mode: "whole_catalog" }
    | { mode: "categories"; categoryUrls: readonly string[]; categoryIds?: readonly string[] };
};

function stableCategoryKey(rawUrl: string): string | null {
  try {
    const key = decodeURIComponent(new URL(rawUrl).pathname).replace(/^\/+/, "").toLowerCase();
    if (!/^[a-z0-9][a-z0-9./_-]{0,199}$/.test(key) || key === "whole_catalog") return null;
    return key;
  } catch {
    return null;
  }
}

function assignedCategoryKey(url: string, categoryId: string | undefined): string | null {
  const explicit = categoryId?.trim().toLowerCase();
  if (explicit && /^[a-z0-9][a-z0-9./_-]{0,199}$/.test(explicit)) return explicit;
  return stableCategoryKey(url);
}

/**
 * Source filters come from the execution scope and analyzed observations.
 * Category filters come from assigned market-scope categories that observations associate with.
 * Qualifying scores, sort order, and the current page are not inputs.
 */
export function intelligenceResultFacets(
  facts: readonly MonitorObservationFact[],
  scope: readonly IntelligenceFacetScope[] = [],
): IntelligenceResultFacets {
  assertServerScoringBoundary();
  if (scope.length === 0) {
    const sources = new Map<string, string>();
    const categories = new Map<string, IntelligenceResultFacets["categories"][number]>();
    for (const fact of facts) {
      if (!deriveBestsellerScore(fact.id, fact.distinctVariationCount)) continue;
      sources.set(fact.sourceId, retailerName(fact.sourceId));
      if (!fact.category) continue;
      categories.set(`${fact.sourceId}\u0000${fact.category}`, { sourceId: fact.sourceId, value: fact.category });
    }
    return {
      sources: [...sources.entries()]
        .map(([id, name]) => ({ id, name, analyzed: true }))
        .sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id)),
      categories: [...categories.values()].sort(
        (left, right) => left.value.localeCompare(right.value) || left.sourceId.localeCompare(right.sourceId),
      ),
    };
  }
  const factsBySource = new Map<string, MonitorObservationFact[]>();
  for (const fact of facts) {
    const rows = factsBySource.get(fact.sourceId) ?? [];
    rows.push(fact);
    factsBySource.set(fact.sourceId, rows);
  }
  const sources: IntelligenceResultFacets["sources"] = [];
  const categories: IntelligenceResultFacets["categories"] = [];
  const seenCategories = new Set<string>();
  for (const source of scope) {
    const observed = factsBySource.get(source.sourceId) ?? [];
    const analyzed = source.familiesAnalyzed > 0 || observed.length > 0;
    sources.push({ id: source.sourceId, name: retailerName(source.sourceId), analyzed });
    if (!analyzed) continue;
    if (source.selection.mode !== "categories") {
      for (const fact of observed) {
        if (!fact.category || !deriveBestsellerScore(fact.id, fact.distinctVariationCount)) continue;
        const key = `${source.sourceId}\u0000${fact.category}`;
        if (seenCategories.has(key)) continue;
        seenCategories.add(key);
        categories.push({ sourceId: source.sourceId, value: fact.category });
      }
      continue;
    }
    const assigned = source.selection.categoryUrls.flatMap((url, index) => {
      const value = assignedCategoryKey(url, source.selection.mode === "categories" ? source.selection.categoryIds?.[index] : undefined);
      return value ? [{ value }] : [];
    });
    const associated = new Set<string>();
    for (const fact of observed) {
      for (const id of fact.categoryIds ?? []) {
        if (assigned.some((item) => item.value === id)) associated.add(id);
      }
    }
    const visible = assigned.length === 1 ? assigned : assigned.filter((item) => associated.has(item.value));
    for (const item of visible) {
      const key = `${source.sourceId}\u0000${item.value}`;
      if (seenCategories.has(key)) continue;
      seenCategories.add(key);
      categories.push({ sourceId: source.sourceId, value: item.value });
    }
  }
  sources.sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
  categories.sort((left, right) => left.value.localeCompare(right.value) || left.sourceId.localeCompare(right.sourceId));
  return { sources, categories };
}

/** Sources whose only assigned category is this key. Used when observation rows omit category ids. */
export function soleAssignedCategorySources(
  scope: readonly IntelligenceFacetScope[],
  facts: readonly MonitorObservationFact[],
): Map<string, string[]> {
  const observed = new Set(facts.map((fact) => fact.sourceId));
  const map = new Map<string, string[]>();
  for (const source of scope) {
    const analyzed = source.familiesAnalyzed > 0 || observed.has(source.sourceId);
    if (!analyzed || source.selection.mode !== "categories" || source.selection.categoryUrls.length !== 1) continue;
    const url = source.selection.categoryUrls[0] ?? "";
    const value = assignedCategoryKey(url, source.selection.categoryIds?.[0]);
    if (!value) continue;
    const owners = map.get(value) ?? [];
    owners.push(source.sourceId);
    map.set(value, owners);
  }
  return map;
}

export function selectIntelligenceFacts(input: IntelligenceBusinessQuery & {
  level: IntelligenceLevel;
  exactScore?: ExactScoreTier | null;
  sort: IntelligenceResultSort;
}): ScoredObservationFact[] {
  assertServerScoringBoundary();
  const selected = scoredBusinessMatches(input).filter((item) => {
    if (input.exactScore != null) return item.score.score === input.exactScore;
    return levelAllows(item.score.score, input.level);
  });
  selected.sort((left, right) => compareScored(left, right, input.sort));
  return selected;
}

export function countQualifyingBestsellerObservations(
  facts: readonly Pick<MonitorObservationFact, "id" | "distinctVariationCount">[],
): number {
  let qualifying = 0;
  for (const fact of facts) {
    if (deriveBestsellerScore(fact.id, fact.distinctVariationCount)) qualifying += 1;
  }
  return qualifying;
}
