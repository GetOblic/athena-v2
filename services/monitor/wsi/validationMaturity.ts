/**
 * Internal validation maturity for Weak Signal Intelligence.
 * Technical, commercial, and predictive dimensions are independent.
 * A higher label on one dimension does not promote the others.
 * S3 and S4 require named evidence and are not assigned in this gate.
 */

export const MATURITY_LEVELS = ["S0", "S1", "S2", "S3", "S4"] as const;

export type MaturityLevel = (typeof MATURITY_LEVELS)[number];

export const MATURITY_DEFINITIONS = {
  S0: "Hypothesis.",
  S1: "Technically verified.",
  S2: "Commercially supported.",
  S3: "Empirically calibrated against a defined observable outcome or proxy.",
  S4: "Validated against independent actual commercial outcomes.",
} as const;

export type ValidationDimension = "technical" | "commercial" | "predictive";

export type MaturityAssignment = {
  dimension: ValidationDimension;
  level: MaturityLevel;
  evidenceIds: readonly string[];
};

export type ValidationProfile = {
  technical: MaturityAssignment;
  commercial: MaturityAssignment;
  predictive: MaturityAssignment;
  /** Dimensions are not collapsed into one ladder. */
  linearSummary: null;
};

export function maturityAssignment(input: {
  dimension: ValidationDimension;
  level: MaturityLevel;
  evidenceIds?: readonly string[];
}): MaturityAssignment {
  const evidenceIds = [...(input.evidenceIds ?? [])];
  if ((input.level === "S3" || input.level === "S4") && evidenceIds.length === 0) {
    throw new Error(`${input.level} requires validation evidence.`);
  }
  for (const evidenceId of evidenceIds) {
    if (evidenceId.trim().length === 0) throw new Error("Validation evidence identity is empty.");
  }
  return {
    dimension: input.dimension,
    level: input.level,
    evidenceIds,
  };
}

export function hypothesisProfile(): ValidationProfile {
  return {
    technical: maturityAssignment({ dimension: "technical", level: "S0" }),
    commercial: maturityAssignment({ dimension: "commercial", level: "S0" }),
    predictive: maturityAssignment({ dimension: "predictive", level: "S0" }),
    linearSummary: null,
  };
}

/**
 * V1 assortment scoring stays a legacy methodology.
 * Membership in the V2 registry is not a promotion to S3 or S4.
 */
export const V1_ASSORTMENT_SCORE_REFERENCE = {
  scoreType: "BESTSELLER_SCORE",
  methodologyVersion: 1,
  registryMembership: "excluded_legacy_methodology",
  promotedToPredictiveValidation: false,
  linearMaturity: null,
} as const;
