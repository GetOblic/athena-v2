/**
 * Read-time score evolution for two persisted executions.
 * Observations, criterion snapshots, and baseline pointers are not rewritten.
 * Both sides are scored with one explicitly identified methodology.
 */
import "server-only";

import {
  CUSTOMER_RESULT_HISTORY_FILTERS,
  EMPTY_EVOLUTION_COUNTS,
  type CustomerEvolutionCounts,
  type CustomerEvolutionLimitation,
  type CustomerEvolutionSource,
  type CustomerEvolutionSummary,
  type HistoricalIntelligenceEvent,
  type HistoricalScoreDirection,
  type HistoricalScoreSnapshot,
  type MethodologyIdentity,
} from "@/lib/monitor/historicalIntelligence";
import { retailerName } from "@/lib/monitor/monitorWorkspaceModel";
import {
  BESTSELLER_METHODOLOGY_VERSION,
  BESTSELLER_SCORE_TYPE,
} from "@/services/monitor/intelligenceCapabilities";
import { deriveBestsellerScore } from "@/services/monitor/intelligenceScore";
import { compareObservationFacts } from "@/services/monitor/monitorResultPage";
import type { MonitorObservationFact } from "@/services/monitor/monitorResultPage";
import type { MonitorSourceComparison } from "@/services/monitor/monitorComparison";
import { priceCents } from "@/services/monitor/monitorObservation";
import type { MonitorJob } from "@/services/monitor/monitorTypes";

export const CURRENT_HISTORICAL_METHODOLOGY: MethodologyIdentity = {
  scoreType: BESTSELLER_SCORE_TYPE,
  methodologyVersion: BESTSELLER_METHODOLOGY_VERSION,
};

const SUPPORTED_METHODOLOGIES: readonly MethodologyIdentity[] = [CURRENT_HISTORICAL_METHODOLOGY];

export type HistoricalEvolutionProduct = {
  sourceId: string;
  familyId: string;
  earlierObservationId: string | null;
  laterObservationId: string | null;
  category: string | null;
  earlierPriceAmount: string | null;
  laterPriceAmount: string | null;
  currency: string | null;
  earlierScore: HistoricalScoreSnapshot | null;
  laterScore: HistoricalScoreSnapshot | null;
  events: HistoricalIntelligenceEvent[];
  direction: HistoricalScoreDirection | null;
};

export type HistoricalEvolution = CustomerEvolutionSummary & {
  earlierJobId: string | null;
  laterJobId: string | null;
  products: HistoricalEvolutionProduct[];
};

export function methodologiesCompatible(earlier: MethodologyIdentity, later: MethodologyIdentity): boolean {
  return (
    earlier.scoreType === later.scoreType &&
    earlier.methodologyVersion === later.methodologyVersion &&
    SUPPORTED_METHODOLOGIES.some(
      (supported) =>
        supported.scoreType === earlier.scoreType && supported.methodologyVersion === earlier.methodologyVersion,
    )
  );
}

function stamp(job: Pick<MonitorJob, "completedAt" | "createdAt">): string {
  return job.completedAt ?? job.createdAt;
}

function emptySummary(input: {
  earlier: MethodologyIdentity;
  later: MethodologyIdentity;
  earlierAt: string | null;
  laterAt: string | null;
  monitorName: string | null;
  reason: string | null;
  sources?: CustomerEvolutionSource[];
  limitations?: CustomerEvolutionLimitation[];
}): HistoricalEvolution {
  const methodologyCompatible = methodologiesCompatible(input.earlier, input.later);
  return {
    compatible: false,
    comprehensive: false,
    historicalComparisonAvailable: false,
    scoreType: input.earlier.scoreType,
    methodologyVersion: input.earlier.methodologyVersion,
    derivation: "read_time_current_methodology",
    historicallyStored: false,
    methodologyCompatible,
    reason: methodologyCompatible ? input.reason : "methodology_incompatible",
    earlierAt: input.earlierAt,
    laterAt: input.laterAt,
    monitorName: input.monitorName,
    sources: input.sources ?? [],
    limitations: input.limitations ?? [],
    counts: { ...EMPTY_EVOLUTION_COUNTS },
    earlierJobId: null,
    laterJobId: null,
    products: [],
  };
}

function familiesFor(facts: readonly MonitorObservationFact[], sourceId: string): Map<string, MonitorObservationFact> {
  const rows = new Map<string, MonitorObservationFact>();
  for (const fact of facts) {
    if (fact.sourceId === sourceId) rows.set(fact.familyId, fact);
  }
  return rows;
}

function snapshot(observationId: string, distinctVariationCount: number | null): HistoricalScoreSnapshot | null {
  const score = deriveBestsellerScore(observationId, distinctVariationCount);
  if (!score) return null;
  return {
    scoreType: score.scoreType,
    methodologyVersion: score.methodologyVersion,
    score: score.score,
    maximumScore: score.maximumScore,
    classificationKey: score.classificationKey,
    derivation: "read_time_current_methodology",
  };
}

function pricesDiffer(earlier: MonitorObservationFact, later: MonitorObservationFact): boolean {
  if (!earlier.priceAmount || !later.priceAmount || !earlier.currency || !later.currency) return false;
  if (earlier.currency !== later.currency) return false;
  const from = priceCents(earlier.priceAmount);
  const to = priceCents(later.priceAmount);
  if (from == null || to == null) return false;
  return from !== to;
}

function scoreComparisonMode(source: MonitorSourceComparison): CustomerEvolutionSource["scoreComparison"] {
  if (source.comparable) return "full";
  if (source.reason === "coverage_incomplete") return "overlap";
  return "blocked";
}

function pairEvents(
  earlier: MonitorObservationFact | undefined,
  later: MonitorObservationFact | undefined,
  mode: CustomerEvolutionSource["scoreComparison"],
): Pick<HistoricalEvolutionProduct, "events" | "earlierScore" | "laterScore" | "direction"> | null {
  if (mode === "blocked" || (!earlier && !later)) return null;
  const earlierScore = earlier ? snapshot(earlier.id, earlier.distinctVariationCount) : null;
  const laterScore = later ? snapshot(later.id, later.distinctVariationCount) : null;
  const events: HistoricalIntelligenceEvent[] = [];
  let direction: HistoricalScoreDirection | null = null;

  if (!earlier && later) {
    if (mode === "full" && laterScore) events.push("newly_observed");
  } else if (earlier && !later) {
    if (mode === "full" && earlierScore) events.push("no_longer_observed");
  } else if (earlier && later) {
    if (!earlierScore && laterScore) events.push("new_opportunity");
    else if (earlierScore && !laterScore) events.push("no_longer_qualifying");
    else if (earlierScore && laterScore) {
      if (laterScore.score > earlierScore.score) {
        events.push("rising_signal");
        direction = "up";
      } else if (laterScore.score < earlierScore.score) {
        events.push("declining_signal");
        direction = "down";
      } else {
        events.push("stable_signal");
      }
    }
    if (pricesDiffer(earlier, later)) events.push("price_change");
  }

  if (events.length === 0) return null;
  return { events, earlierScore, laterScore, direction };
}

function countEvents(products: readonly HistoricalEvolutionProduct[]): CustomerEvolutionCounts {
  const counts = { ...EMPTY_EVOLUTION_COUNTS };
  for (const product of products) {
    if (product.events.includes("rising_signal")) counts.risingSignals += 1;
    if (product.events.includes("declining_signal")) counts.decliningSignals += 1;
    if (product.events.includes("new_opportunity")) counts.newOpportunities += 1;
    if (product.events.includes("no_longer_qualifying")) counts.noLongerQualifying += 1;
    if (product.events.includes("stable_signal")) counts.stableSignals += 1;
    if (product.events.includes("newly_observed")) counts.newlyObserved += 1;
    if (product.events.includes("no_longer_observed")) counts.noLongerObserved += 1;
    if (product.events.includes("price_change")) counts.priceChanges += 1;
  }
  return counts;
}

const EVENT_RANK: Record<HistoricalIntelligenceEvent, number> = {
  rising_signal: 1,
  declining_signal: 2,
  new_opportunity: 3,
  no_longer_qualifying: 4,
  newly_observed: 5,
  no_longer_observed: 6,
  price_change: 7,
  stable_signal: 8,
};

function productRank(events: readonly HistoricalIntelligenceEvent[]): number {
  return Math.min(...events.map((event) => EVENT_RANK[event]));
}

export function evolveHistoricalScores(input: {
  baselineJob: MonitorJob;
  currentJob: MonitorJob;
  baselineFacts: readonly MonitorObservationFact[];
  currentFacts: readonly MonitorObservationFact[];
  earlierMethodology?: MethodologyIdentity;
  laterMethodology?: MethodologyIdentity;
}): HistoricalEvolution {
  const earlierMethodology = input.earlierMethodology ?? CURRENT_HISTORICAL_METHODOLOGY;
  const laterMethodology = input.laterMethodology ?? CURRENT_HISTORICAL_METHODOLOGY;
  const baselineFirst = Date.parse(stamp(input.baselineJob)) <= Date.parse(stamp(input.currentJob));
  const earlierJob = baselineFirst ? input.baselineJob : input.currentJob;
  const laterJob = baselineFirst ? input.currentJob : input.baselineJob;
  const earlierFacts = baselineFirst ? input.baselineFacts : input.currentFacts;
  const laterFacts = baselineFirst ? input.currentFacts : input.baselineFacts;
  const earlierAt = stamp(earlierJob);
  const laterAt = stamp(laterJob);
  const monitorName = laterJob.configurationSnapshot.name;

  if (earlierJob.organizationId !== laterJob.organizationId) {
    return emptySummary({
      earlier: earlierMethodology,
      later: laterMethodology,
      earlierAt,
      laterAt,
      monitorName,
      reason: "tenant_mismatch",
    });
  }

  if (!methodologiesCompatible(earlierMethodology, laterMethodology)) {
    return emptySummary({
      earlier: earlierMethodology,
      later: laterMethodology,
      earlierAt,
      laterAt,
      monitorName,
      reason: "methodology_incompatible",
    });
  }

  const internal = compareObservationFacts({
    baselineJob: earlierJob,
    currentJob: laterJob,
    baselineFacts: earlierFacts,
    currentFacts: laterFacts,
  });
  const sources: CustomerEvolutionSource[] = internal.sources.map((source) => ({
    sourceId: source.sourceId,
    retailer: retailerName(source.sourceId),
    comparable: source.comparable,
    reason: source.reason === "threshold_differs" ? null : source.reason,
    scoreComparison: scoreComparisonMode(source),
  }));
  const limitations: CustomerEvolutionLimitation[] = sources
    .filter((source) => source.scoreComparison !== "full")
    .map((source) => ({
      sourceId: source.sourceId,
      retailer: source.retailer,
      reason: source.reason ?? "coverage_incomplete",
    }));
  const products: HistoricalEvolutionProduct[] = [];
  for (const source of sources) {
    if (source.scoreComparison === "blocked") continue;
    const earlierRows = familiesFor(earlierFacts, source.sourceId);
    const laterRows = familiesFor(laterFacts, source.sourceId);
    const familyIds = new Set<string>([...earlierRows.keys(), ...laterRows.keys()]);
    for (const familyId of familyIds) {
      const earlier = earlierRows.get(familyId);
      const later = laterRows.get(familyId);
      const paired = pairEvents(earlier, later, source.scoreComparison);
      if (!paired) continue;
      const priceFact = later ?? earlier;
      products.push({
        sourceId: source.sourceId,
        familyId,
        earlierObservationId: earlier?.id ?? null,
        laterObservationId: later?.id ?? null,
        category: later?.category ?? earlier?.category ?? null,
        earlierPriceAmount: earlier?.priceAmount ?? null,
        laterPriceAmount: later?.priceAmount ?? null,
        currency: priceFact?.currency ?? null,
        earlierScore: paired.earlierScore,
        laterScore: paired.laterScore,
        events: paired.events,
        direction: paired.direction,
      });
    }
  }
  products.sort((left, right) => {
    const rank = productRank(left.events) - productRank(right.events);
    if (rank !== 0) return rank;
    const name = left.familyId.localeCompare(right.familyId);
    if (name !== 0) return name;
    return left.sourceId.localeCompare(right.sourceId);
  });
  const comparable = sources.some((source) => source.scoreComparison !== "blocked");
  const comprehensive =
    methodologyIdentityReady(earlierMethodology, laterMethodology) &&
    sources.length > 0 &&
    sources.every((source) => source.scoreComparison === "full");
  return {
    compatible: comparable,
    comprehensive,
    historicalComparisonAvailable: comparable,
    scoreType: earlierMethodology.scoreType,
    methodologyVersion: earlierMethodology.methodologyVersion,
    derivation: "read_time_current_methodology",
    historicallyStored: false,
    methodologyCompatible: true,
    reason: comparable ? (comprehensive ? null : "coverage_limited") : (internal.reason === "criterion_changed" ? "scope_incompatible" : limitations[0]?.reason ?? "incompatible"),
    earlierAt,
    laterAt,
    monitorName,
    sources,
    limitations,
    counts: countEvents(products),
    earlierJobId: earlierJob.id,
    laterJobId: laterJob.id,
    products,
  };
}

function methodologyIdentityReady(earlier: MethodologyIdentity, later: MethodologyIdentity): boolean {
  return methodologiesCompatible(earlier, later);
}

export function changesForCurrentResults(
  products: readonly HistoricalEvolutionProduct[],
): Map<string, HistoricalIntelligenceEvent[]> {
  const changes = new Map<string, HistoricalIntelligenceEvent[]>();
  for (const product of products) {
    if (!product.laterObservationId || !product.laterScore) continue;
    const visible = product.events.filter((event) =>
      (CUSTOMER_RESULT_HISTORY_FILTERS as readonly HistoricalIntelligenceEvent[]).includes(event),
    );
    if (visible.length > 0) changes.set(product.laterObservationId, visible);
  }
  return changes;
}

export function toEvolutionSummary(evolution: HistoricalEvolution): CustomerEvolutionSummary {
  return {
    compatible: evolution.compatible,
    comprehensive: evolution.comprehensive,
    historicalComparisonAvailable: evolution.historicalComparisonAvailable,
    scoreType: evolution.scoreType,
    methodologyVersion: evolution.methodologyVersion,
    derivation: evolution.derivation,
    historicallyStored: false,
    methodologyCompatible: evolution.methodologyCompatible,
    reason: evolution.reason,
    earlierAt: evolution.earlierAt,
    laterAt: evolution.laterAt,
    monitorName: evolution.monitorName,
    sources: evolution.sources,
    limitations: evolution.limitations,
    counts: evolution.counts,
  };
}
