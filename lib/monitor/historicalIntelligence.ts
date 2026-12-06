/**
 * Customer-facing historical intelligence events.
 * Scores are derived when a comparison is read. This module has no scoring formula.
 */

export const HISTORICAL_INTELLIGENCE_EVENTS = [
  "rising_signal",
  "declining_signal",
  "new_opportunity",
  "no_longer_qualifying",
  "stable_signal",
  "newly_observed",
  "no_longer_observed",
  "price_change",
] as const;

export type HistoricalIntelligenceEvent = (typeof HISTORICAL_INTELLIGENCE_EVENTS)[number];

/**
 * Events that can appear on a current qualifying result.
 * Products that no longer qualify or are no longer observed stay in the comparison view.
 */
export const CUSTOMER_RESULT_HISTORY_FILTERS = [
  "rising_signal",
  "declining_signal",
  "new_opportunity",
  "stable_signal",
  "newly_observed",
  "price_change",
] as const satisfies readonly HistoricalIntelligenceEvent[];

export type CustomerHistoryFilter = (typeof CUSTOMER_RESULT_HISTORY_FILTERS)[number];

export type HistoricalScoreSnapshot = {
  scoreType: "BESTSELLER_SCORE";
  methodologyVersion: number;
  score: 3 | 4 | 5;
  maximumScore: 5;
  classificationKey: "exceptional" | "strong" | "emerging";
  derivation: "read_time_current_methodology";
};

export type HistoricalScoreDirection = "up" | "down";

export type MethodologyIdentity = {
  scoreType: string;
  methodologyVersion: number;
};

export type CustomerEvolutionCounts = {
  risingSignals: number;
  decliningSignals: number;
  newOpportunities: number;
  noLongerQualifying: number;
  stableSignals: number;
  newlyObserved: number;
  noLongerObserved: number;
  priceChanges: number;
};

export type CustomerEvolutionSource = {
  sourceId: string;
  retailer: string;
  comparable: boolean;
  reason: string | null;
  scoreComparison: "full" | "overlap" | "blocked";
};

export type CustomerEvolutionLimitation = {
  sourceId: string;
  retailer: string;
  reason: string;
};

export type CustomerEvolutionProduct = {
  key: string;
  sourceId: string;
  retailer: string;
  productName: string;
  category: string | null;
  earlierPriceAmount: string | null;
  laterPriceAmount: string | null;
  currency: string | null;
  productUrl: string | null;
  imageUrl: string | null;
  earlierScore: HistoricalScoreSnapshot | null;
  laterScore: HistoricalScoreSnapshot | null;
  events: HistoricalIntelligenceEvent[];
  direction: HistoricalScoreDirection | null;
};

export type CustomerEvolutionSummary = {
  compatible: boolean;
  comprehensive: boolean;
  historicalComparisonAvailable: boolean;
  scoreType: string;
  methodologyVersion: number;
  derivation: "read_time_current_methodology";
  historicallyStored: false;
  methodologyCompatible: boolean;
  reason: string | null;
  earlierAt: string | null;
  laterAt: string | null;
  monitorName: string | null;
  sources: CustomerEvolutionSource[];
  limitations: CustomerEvolutionLimitation[];
  counts: CustomerEvolutionCounts;
};

export const EMPTY_EVOLUTION_COUNTS: CustomerEvolutionCounts = {
  risingSignals: 0,
  decliningSignals: 0,
  newOpportunities: 0,
  noLongerQualifying: 0,
  stableSignals: 0,
  newlyObserved: 0,
  noLongerObserved: 0,
  priceChanges: 0,
};

export function isHistoricalIntelligenceEvent(value: string): value is HistoricalIntelligenceEvent {
  return (HISTORICAL_INTELLIGENCE_EVENTS as readonly string[]).includes(value);
}

export function isCustomerHistoryFilter(value: string): value is CustomerHistoryFilter {
  return (CUSTOMER_RESULT_HISTORY_FILTERS as readonly string[]).includes(value);
}
