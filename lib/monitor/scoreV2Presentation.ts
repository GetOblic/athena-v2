/**
 * Customer-facing Score V2 presentation mapping.
 * Keeps Commercial Signal Score and Offer and Purchasability Score distinct.
 * Does not rank across profiles or claim verified sales.
 */

import type { CustomerScoreV2Reading } from "@/lib/monitor/scoreV2Result";
import type { ScoreV2FamilyId, ScoreV2Qualifier, ScoreV2WithholdingReason } from "@/services/monitor/scoreV2/types";

export type ScoreV2PresentationCopy = {
  methodologyName: string;
  bestsellerExplanation: string;
  commercialSignalExplanation: string;
  offerPurchasabilityExplanation: string;
  coverageNote: string;
  commercialSignal: string;
  offerPurchasability: string;
  unavailable: string;
  insufficient: string;
  evidenceQuality: string;
  historicalDepth: string;
  freshness: string;
  contributing: string;
  details: string;
  methodology: string;
  interpretationRevision: string;
  profileQualification: string;
  coverage: string;
  withheldSignals: string;
  incomparable: string;
  contradictory: string;
  notVerifiedSales: string;
  stale: string;
  snapshot: string;
  twoCycle: string;
  threeCycle: string;
  depthNone: string;
  qualityHigh: string;
  qualityMedium: string;
  qualityLow: string;
  qualityInsufficient: string;
  familyAssortment: string;
  familyAvailability: string;
  familyPopularity: string;
  rankedLimited: string;
  rankedModerate: string;
  rankedStrong: string;
  rankedPronounced: string;
  offerLimited: string;
  offerModerate: string;
  offerBroad: string;
  offerFull: string;
  observedOn: string;
  ageDays: string;
  qualifiedSnapshot: string;
  qualifiedEvolution: string;
  qualifiedPersistence: string;
  wholeCatalogUnestablished: string;
  withheldSignalsPresent: string;
  incomparablePresent: string;
  contradictoryPresent: string;
};

const INCOMPARABLE_REASONS = new Set([
  "COLOUR_SET_INCOMPARABLE",
  "RANKING_MOVEMENT_INCOMPARABLE",
  "RANKING_DENOMINATOR_CHANGED",
  "AVAILABILITY_UNIVERSE_CHANGED",
  "OVERLAPPING_CATEGORY_INCOMPATIBLE",
  "RANKING_UNIVERSE_AMBIGUOUS",
]);

const CONTRADICTORY_REASONS = new Set([
  "IDENTITY_CONFLICT",
  "AVAILABILITY_CONFLICTING",
]);

const CONTRADICTORY_QUALIFIERS = new Set<ScoreV2Qualifier>([
  "STRONG_RANK_LOW_PURCHASABILITY",
  "BROAD_ASSORTMENT_WEAK_RANK",
  "RANK_DETERIORATION",
  "PERSISTENT_UNPURCHASABLE",
]);

export function scoreV2CustomerLabel(
  reading: CustomerScoreV2Reading,
  copy: ScoreV2PresentationCopy,
): string {
  if (reading.published?.customerLabel === "Commercial Signal Score") return copy.commercialSignal;
  if (reading.published?.customerLabel === "Offer and Purchasability Score") return copy.offerPurchasability;
  return copy.unavailable;
}

export function scoreV2Interpretation(
  reading: CustomerScoreV2Reading,
  copy: ScoreV2PresentationCopy,
): string {
  const band = reading.published?.band;
  if (!band) return copy.insufficient;
  if (band === "Limited commercial signal") return copy.rankedLimited;
  if (band === "Pronounced") return copy.rankedPronounced;
  if (band === "Limited offer/purchasability") return copy.offerLimited;
  if (band === "Broad") return copy.offerBroad;
  if (band === "Full") return copy.offerFull;
  if (band === "Strong") return copy.rankedStrong;
  if (reading.published?.scoreType === "OFFER_AND_PURCHASABILITY_SCORE") return copy.offerModerate;
  return copy.rankedModerate;
}

export function scoreV2QualityLabel(
  reading: CustomerScoreV2Reading,
  copy: ScoreV2PresentationCopy,
): string {
  const band = reading.evidenceQuality.profileBand;
  if (band === "High") return copy.qualityHigh;
  if (band === "Medium") return copy.qualityMedium;
  if (band === "Low") return copy.qualityLow;
  return copy.qualityInsufficient;
}

export function scoreV2DepthLabel(
  reading: CustomerScoreV2Reading,
  copy: ScoreV2PresentationCopy,
): string {
  if (reading.historicalDepth === "snapshot") return copy.snapshot;
  if (reading.historicalDepth === "two-cycle") return copy.twoCycle;
  if (reading.historicalDepth === "three-cycle") return copy.threeCycle;
  return copy.depthNone;
}

export function scoreV2FamilyLabel(family: ScoreV2FamilyId, copy: ScoreV2PresentationCopy): string {
  if (family === "A") return copy.familyAssortment;
  if (family === "B") return copy.familyAvailability;
  return copy.familyPopularity;
}

export function scoreV2IsStale(reading: CustomerScoreV2Reading): boolean {
  const age = reading.currentFreshness.ageDays;
  return age != null && age > 8;
}

export function scoreV2ProfileQualification(
  reading: CustomerScoreV2Reading,
  copy: ScoreV2PresentationCopy,
): string {
  if (reading.withheld || !reading.published) return copy.insufficient;
  if (reading.historicalDepth === "three-cycle") return copy.qualifiedPersistence;
  if (reading.historicalDepth === "two-cycle") return copy.qualifiedEvolution;
  return copy.qualifiedSnapshot;
}

export function scoreV2WithheldSummary(
  reading: CustomerScoreV2Reading,
  copy: ScoreV2PresentationCopy,
): string {
  if (reading.adapterReasons.includes("WHOLE_CATALOG_SCOPE_UNESTABLISHED")) {
    return copy.wholeCatalogUnestablished;
  }
  return copy.insufficient;
}

export function scoreV2WithheldSignals(reading: CustomerScoreV2Reading): ScoreV2WithholdingReason[] {
  const reasons = new Set<ScoreV2WithholdingReason>();
  for (const family of Object.values(reading.familyEligibility)) {
    if (!family.eligible) {
      for (const reason of family.reasons) reasons.add(reason);
    }
  }
  for (const reason of reading.withholdingReasons) reasons.add(reason);
  return [...reasons];
}

export function scoreV2IncomparableSignals(reading: CustomerScoreV2Reading): string[] {
  return [...reading.withholdingReasons, ...reading.adapterReasons].filter((reason) =>
    INCOMPARABLE_REASONS.has(reason),
  );
}

export function scoreV2ContradictorySignals(reading: CustomerScoreV2Reading): string[] {
  const reasons = [...reading.withholdingReasons, ...reading.adapterReasons].filter((reason) =>
    CONTRADICTORY_REASONS.has(reason),
  );
  const qualifiers = reading.qualifiers.filter((qualifier) => CONTRADICTORY_QUALIFIERS.has(qualifier));
  return [...reasons, ...qualifiers];
}

export function scoreV2CoverageLabel(reading: CustomerScoreV2Reading): string {
  const coverage = reading.evidenceQuality.coverage;
  if (!Number.isFinite(coverage)) return "—";
  return `${Math.round(coverage * 100)}%`;
}
