/**
 * Customer-facing intelligence result shape.
 * This module contains no scoring formula and no variation identifiers.
 */

import type { CommercialReading } from "@/lib/monitor/commercialIntelligence";
import type { HistoricalIntelligenceEvent } from "@/lib/monitor/historicalIntelligence";
import type { CustomerCataloguePositionReading } from "@/lib/monitor/cataloguePosition";
import type { CustomerProductLifecycleReading } from "@/lib/monitor/productLifecycle";
import type { CustomerPricingIntelligenceReading } from "@/lib/monitor/pricingIntelligence";
import type { CustomerScoreV2Reading } from "@/lib/monitor/scoreV2Result";
import { interpolateTenantMessage } from "@/lib/tenantI18n/interpolate";

export const CUSTOMER_INTELLIGENCE_LEVELS = ["all", "strong_exceptional", "exceptional"] as const;

export type IntelligenceLevel = (typeof CUSTOMER_INTELLIGENCE_LEVELS)[number];

export const CUSTOMER_INTELLIGENCE_SORTS = ["score", "price_asc", "price_desc", "observed"] as const;

export type IntelligenceResultSort = (typeof CUSTOMER_INTELLIGENCE_SORTS)[number];

export type ExactScoreTier = 3 | 4 | 5;

export type ScoreClassificationKey = "exceptional" | "strong" | "emerging";

export type IntelligenceScoreDistribution = {
  exceptional: number;
  strong: number;
  emerging: number;
};

export type IntelligenceResultSource = {
  id: string;
  name: string;
  /** False when the retailer was configured and not analyzed. Absent means analyzed. */
  analyzed?: boolean;
};

export type IntelligenceResultCategory = {
  sourceId: string;
  value: string;
};

export type IntelligenceResultFacets = {
  sources: IntelligenceResultSource[];
  categories: IntelligenceResultCategory[];
};

export const EMPTY_SCORE_DISTRIBUTION: IntelligenceScoreDistribution = {
  exceptional: 0,
  strong: 0,
  emerging: 0,
};

/**
 * Consolidated current opportunities for the dashboard.
 * Counts come from latest executions only. Null means the figure is not a completed total.
 */
export type ConsolidatedIntelligenceOverview = {
  complete: boolean;
  detectedOpportunities: number | null;
  distribution: IntelligenceScoreDistribution | null;
  overlappingFamilies: number;
};

export type CustomerIntelligenceScore = {
  scoreType: "BESTSELLER_SCORE";
  methodologyVersion: number;
  score: 3 | 4 | 5;
  maximumScore: 5;
  classificationKey: ScoreClassificationKey;
  derivation: "read_time_current_methodology";
};

export type CustomerIntelligenceResult = {
  observationId: string;
  sourceId: string;
  retailer: string;
  productName: string;
  category: string | null;
  priceAmount: string | null;
  currency: string | null;
  observedAt: string;
  productUrl: string | null;
  imageUrl: string | null;
  score: CustomerIntelligenceScore;
  changes: HistoricalIntelligenceEvent[];
  /** Weekly evidence for this family. Null when this product has no compatible V2 reading. */
  commercial?: CommercialReading | null;
  /** Optional Score V2 reading. Absent unless the customer Score V2 read gate is on. */
  scoreV2?: CustomerScoreV2Reading;
  /** E01/E02 retained observation span. Unknown fields stay null. */
  lifecycle?: CustomerProductLifecycleReading;
  /** D01/D02/D05/D07 retained pricing intelligence. Selling price stays on the card. */
  pricing?: CustomerPricingIntelligenceReading;
  /** C01 default catalogue position. Absent when the default walk is not retained. */
  catalogue?: CustomerCataloguePositionReading;
};

export function formatOpportunityCount(count: number, singular: string, plural: string): string {
  return interpolateTenantMessage(count === 1 ? singular : plural, { count: String(count) });
}

export type IntelligenceScoreResult = {
  scoreType: string;
  methodologyVersion: number;
  score: number;
  maximumScore: number;
  classificationKey: string;
  observationId: string;
};
