/**
 * Score V2 engine, adapter, and optional customer-read mapping.
 * Customer execution stays behind a default-off feature gate.
 * V1 Bestseller Score remains the executed customer score.
 */

export {
  SCORE_V2_METHODOLOGY,
  SCORE_V2_PROFILE_CATALOGUE,
  SCORE_V2_WEIGHT_AUTHORITY,
  SNAPSHOT_PRECEDENCE,
  TWO_CYCLE_PRECEDENCE,
  PERSISTENCE_PRECEDENCE,
  WITHDRAWN_PROFILE_IDS,
  assertCatalogueIntegrity,
  getScoreV2Profile,
  listScoreV2Profiles,
} from "@/services/monitor/scoreV2/methodology";
export {
  assortmentScore,
  availabilityEvolutionScore,
  clip,
  freshnessFactor,
  halfUpDisplay,
  purchasabilityScore,
  rankingEvolutionScore,
  rankingMovement,
  rankingPersistenceScore,
  rankingScore,
  weightedRawScore,
} from "@/services/monitor/scoreV2/math";
export { evaluateScoreV2 } from "@/services/monitor/scoreV2/evaluate";
export { compareScoreV2Readings, numericalScoreOrder } from "@/services/monitor/scoreV2/compare";
export {
  SCORE_V2_ADAPTER_REVISION,
  adaptScoreV2Evidence,
  colourIdentityAuthorityForSource,
  evaluateLocalScoreV2,
  rankingRuleForSource,
  rankingSupportForSource,
  scoreV2FamilyIdentity,
} from "@/services/monitor/scoreV2/adapter";
export type {
  ScoreV2AdapterDiagnostics,
  ScoreV2AdapterInput,
  ScoreV2AdapterReason,
  ScoreV2AdapterResult,
  ScoreV2LocalEvaluation,
} from "@/services/monitor/scoreV2/adapter";
export type {
  ScoreV2EvaluationInput,
  ScoreV2EvaluationResult,
  ScoreV2ProfileId,
  ScoreV2ScoreType,
} from "@/services/monitor/scoreV2/types";
export {
  COMMERCIAL_SIGNAL_SCORE_TYPE,
  OFFER_AND_PURCHASABILITY_SCORE_TYPE,
  SCORE_V2_METHODOLOGY_ID,
  SCORE_V2_METHODOLOGY_REVISION,
  SCORE_V2_METHODOLOGY_VERSION,
  SCORE_V2_PROFILE_IDS,
} from "@/services/monitor/scoreV2/types";
