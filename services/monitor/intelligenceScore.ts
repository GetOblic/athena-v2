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
import { monitorResultPrice, type MonitorObservationFact } from "@/services/monitor/monitorResultPage";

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
};

function matchesBusinessFilters(fact: MonitorObservationFact, input: IntelligenceBusinessQuery): boolean {
  if (input.website) {
    const retailer = retailerName(fact.sourceId);
    if (fact.sourceId !== input.website && retailer !== input.website) return false;
  }
  if (input.category && fact.category !== input.category) return false;
  if (input.maxPrice != null) {
    const price = monitorResultPrice(fact.priceAmount);
    if (price == null || price > input.maxPrice) return false;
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

export function intelligenceResultFacets(facts: readonly MonitorObservationFact[]): IntelligenceResultFacets {
  assertServerScoringBoundary();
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
      .map(([id, name]) => ({ id, name }))
      .sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id)),
    categories: [...categories.values()].sort(
      (left, right) => left.value.localeCompare(right.value) || left.sourceId.localeCompare(right.sourceId),
    ),
  };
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
