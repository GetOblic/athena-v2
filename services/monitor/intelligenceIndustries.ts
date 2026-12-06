/**
 * Customer-facing industries for Market Intelligence.
 * Additional industries are new entries. They do not require a workspace redesign.
 * This module does not name retailers, adapters, or analytical thresholds.
 */

export const FASHION_AND_APPAREL_INDUSTRY_ID = "fashion-apparel";

export type IntelligenceIndustry = {
  id: string;
  displayName: string;
};

const INTELLIGENCE_INDUSTRIES: readonly IntelligenceIndustry[] = [
  {
    id: FASHION_AND_APPAREL_INDUSTRY_ID,
    displayName: "Fashion & Apparel",
  },
];

export function listIntelligenceIndustries(): readonly IntelligenceIndustry[] {
  return INTELLIGENCE_INDUSTRIES.map((industry) => ({ ...industry }));
}

export function getIntelligenceIndustry(industryId: string): IntelligenceIndustry | null {
  const industry = INTELLIGENCE_INDUSTRIES.find((item) => item.id === industryId) ?? null;
  return industry ? { ...industry } : null;
}
