/**
 * Read-only association between an existing Monitor configuration and Bestseller Intelligence.
 * Historical criteria stay stored as threshold comparisons.
 * This module does not rewrite a configuration, assign a versioned score, or migrate persistence.
 */

import {
  BESTSELLER_INTELLIGENCE_ID,
  BESTSELLER_METHODOLOGY_VERSION,
  BESTSELLER_SCORE_TYPE,
  getIntelligenceCapability,
} from "@/services/monitor/intelligenceCapabilities";
import { getIntelligenceSource, type PublicIntelligenceSource } from "@/services/monitor/intelligenceNetwork";
import type { MonitorConfiguration, MonitorCriterion } from "@/services/monitor/monitorTypes";

export const HISTORICAL_SCORE_COMPATIBILITY_RULE = {
  reinterpretThresholdMatchAsVersionedScore: false,
  rewriteStoredCriterion: false,
  persistenceMigration: false,
  historicalComparisonSemantics: "threshold_match",
} as const;

export type DerivedIntelligenceAssociation = {
  capabilityId: typeof BESTSELLER_INTELLIGENCE_ID;
  scoreType: typeof BESTSELLER_SCORE_TYPE;
  methodologyVersion: typeof BESTSELLER_METHODOLOGY_VERSION;
  historicalCriterionPreserved: true;
  historicalComparisonSemantics: "threshold_match";
  scoreApplied: false;
};

export function isHistoricalBestsellerCriterion(criterion: MonitorCriterion): boolean {
  return criterion.id === "distinctColorPatternCount" && criterion.operator === "gte";
}

export function deriveCapabilityAssociation(
  configuration: MonitorConfiguration,
): DerivedIntelligenceAssociation | null {
  if (!isHistoricalBestsellerCriterion(configuration.criterion)) return null;
  const capability = getIntelligenceCapability(BESTSELLER_INTELLIGENCE_ID);
  if (!capability || capability.availability !== "available") return null;
  const compatible = capability.compatibleSourceIds;
  if (configuration.sources.some((source) => !compatible.includes(source.sourceId))) return null;
  return {
    capabilityId: BESTSELLER_INTELLIGENCE_ID,
    scoreType: BESTSELLER_SCORE_TYPE,
    methodologyVersion: BESTSELLER_METHODOLOGY_VERSION,
    historicalCriterionPreserved: true,
    historicalComparisonSemantics: "threshold_match",
    scoreApplied: false,
  };
}

export function presentExistingMonitorIntelligence(configuration: MonitorConfiguration): {
  name: string;
  association: DerivedIntelligenceAssociation | null;
  sources: readonly PublicIntelligenceSource[];
  historicalCriterionPreserved: true;
  scored: false;
} {
  return {
    name: configuration.name,
    association: deriveCapabilityAssociation(configuration),
    sources: configuration.sources.flatMap((source) => {
      const listed = getIntelligenceSource(source.sourceId);
      return listed ? [listed] : [];
    }),
    historicalCriterionPreserved: true,
    scored: false,
  };
}
