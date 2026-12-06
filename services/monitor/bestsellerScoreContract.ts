/**
 * Private Bestseller Score contract.
 * The server scoring module applies this mapping when it reads observations.
 * Stored observations and historical threshold matches are not rewritten.
 * Sizes and lengths are not inputs. The caller supplies one already-distinct color or pattern count.
 * This module must not be imported by client or companion bundles.
 */
import "server-only";

import {
  BESTSELLER_INTELLIGENCE_ID,
  BESTSELLER_METHODOLOGY_VERSION,
  BESTSELLER_SCORE_TYPE,
  getIntelligenceCapability,
} from "@/services/monitor/intelligenceCapabilities";

const SCALE = 5 as const;

const capability = getIntelligenceCapability(BESTSELLER_INTELLIGENCE_ID);
if (
  !capability ||
  capability.availability !== "available" ||
  capability.scoreType !== BESTSELLER_SCORE_TYPE ||
  capability.methodologyVersion !== BESTSELLER_METHODOLOGY_VERSION
) {
  throw new Error("Bestseller score contract does not match the capability registry.");
}

export const BESTSELLER_SCORE_CONTRACT = {
  scoreType: BESTSELLER_SCORE_TYPE,
  methodologyVersion: BESTSELLER_METHODOLOGY_VERSION,
  scale: SCALE,
  input: "distinct_color_or_pattern_count",
  sizesIncluded: false,
  lengthsIncluded: false,
  countEachVariationOnce: true,
  compositeScore: false,
  omitDisplayedScoreWhenCountIsAtMost: 1,
  preserveRawObservations: true,
  appliedToCustomerResults: true,
  appliedToHistoricalThresholdMatches: false,
  representsVerifiedSalesVolume: false,
  representsStatisticalConfidence: false,
} as const;

export type BestsellerScoreLabel = "Exceptional signal" | "Strong signal" | "Emerging signal";

export type BestsellerDisplayedScore = {
  scoreType: typeof BESTSELLER_SCORE_TYPE;
  methodologyVersion: typeof BESTSELLER_METHODOLOGY_VERSION;
  score: 3 | 4 | 5;
  scale: typeof SCALE;
  label: BestsellerScoreLabel;
  representsVerifiedSalesVolume: false;
  representsStatisticalConfidence: false;
};

function displayed(score: 3 | 4 | 5, label: BestsellerScoreLabel): BestsellerDisplayedScore {
  return {
    scoreType: BESTSELLER_SCORE_TYPE,
    methodologyVersion: BESTSELLER_METHODOLOGY_VERSION,
    score,
    scale: SCALE,
    label,
    representsVerifiedSalesVolume: false,
    representsStatisticalConfidence: false,
  };
}

/**
 * Approved methodology version 1 mapping.
 * 4 or more distinct colors or patterns: 5/5 Exceptional signal.
 * 3: 4/5 Strong signal.
 * 2: 3/5 Emerging signal.
 * 0 or 1: no displayed score.
 */
export function bestsellerScoreForDistinctColorPatternCount(
  distinctColorPatternCount: number,
): BestsellerDisplayedScore | null {
  if (!Number.isInteger(distinctColorPatternCount) || distinctColorPatternCount < 0) return null;
  if (distinctColorPatternCount >= 4) return displayed(5, "Exceptional signal");
  if (distinctColorPatternCount === 3) return displayed(4, "Strong signal");
  if (distinctColorPatternCount === 2) return displayed(3, "Emerging signal");
  return null;
}
