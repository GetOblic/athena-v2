import type { AthenaGenerationKind } from "@/lib/reasoningProfiles";

export type AthenaLLMRole = "analysis" | "premiumStrategicOutput";

export type AthenaLLMStage =
  | "discussion_analysis"
  | "opportunity_generation"
  | "executive_briefing"
  | "deployment_assets"
  | "strategic_blueprint";

/** Additional pipeline stages routed through the analysis role until split further. */
export type AthenaExtendedLLMStage =
  | AthenaLLMStage
  | "deployment_assets_think_differently"
  | "community_intelligence"
  | "production_intelligence"
  | "identity_profile"
  | "generic_review"
  | "ad_campaign_strategy"
  | "ad_platform_assets"
  | "ad_keyword_themes"
  | "seo_executive_assessment"
  | "seo_section_analysis"
  | "seo_roadmap"
  | "seo_accompanying_email"
  | "estimate_package"
  | "social_calendar_strategy"
  | "social_calendar_assets"
  | "social_calendar_repair"
  | "social_calendar_evergreen_strategy"
  | "social_calendar_evergreen_assets"
  | "social_calendar_evergreen_repair"
  | "social_calendar_diversity_repair"
  | "social_calendar_think_differently_repair"
  | "social_calendar_conversation"
  | "social_calendar_revision_brief"
  | "social_calendar_conversation_revision"
  | "social_calendar_conversation_revision_repair";

export type LLMModelRoleConfig = {
  model: string;
  reasoningEffort: string;
};

export type ResolvedModelRoute = {
  stage: AthenaExtendedLLMStage;
  role: AthenaLLMRole;
  model: string;
  reasoningEffort: string;
};

const DEFAULT_ANALYSIS_MODEL = "google/gemini-3.8-flash";
const DEFAULT_PREMIUM_MODEL = "google/gemini-3.8-flash";

/**
 * Evergreen Social Planner only. OpenRouter id verified against the public
 * model catalog. Daily Social Planner stays on the shared premium route.
 * This model accepts response_format and structured_outputs. It does not
 * accept temperature. Completion cap is 128000 tokens.
 */
export const EVERGREEN_SOCIAL_PLANNER_MODEL = "anthropic/claude-sonnet-5.5";

const EVERGREEN_SOCIAL_PLANNER_STAGES = new Set<AthenaExtendedLLMStage>([
  "social_calendar_evergreen_strategy",
  "social_calendar_evergreen_assets",
  "social_calendar_evergreen_repair",
]);

export function openRouterModelAcceptsTemperature(model: string): boolean {
  return model.trim() !== EVERGREEN_SOCIAL_PLANNER_MODEL;
}

/** Fallback for calls without an explicit Athena stage (legacy / unspecified). */
export function resolveOpenRouterFallbackModel(): string {
  return process.env.OPENROUTER_MODEL?.trim() || DEFAULT_PREMIUM_MODEL;
}

/**
 * Interactive conversations follow the analysis role.
 * Resolved on the server at request time so env overrides stay ahead of the default.
 */
export function resolveInteractiveConversationModel(): string {
  return getLLMModelRoles().analysis.model;
}

export function getLLMModelRoles(): Record<AthenaLLMRole, LLMModelRoleConfig> {
  const premiumFallback = resolveOpenRouterFallbackModel();

  return {
    analysis: {
      model:
        process.env.OPENROUTER_ANALYSIS_MODEL?.trim() || DEFAULT_ANALYSIS_MODEL,
      reasoningEffort:
        process.env.OPENROUTER_ANALYSIS_REASONING_EFFORT?.trim() || "medium",
    },
    premiumStrategicOutput: {
      model:
        process.env.OPENROUTER_PREMIUM_MODEL?.trim() || premiumFallback,
      reasoningEffort:
        process.env.OPENROUTER_PREMIUM_REASONING_EFFORT?.trim() || "high",
    },
  };
}

export function getLLMStageRoutes(): Record<
  AthenaLLMStage,
  LLMModelRoleConfig
> {
  const roles = getLLMModelRoles();

  return {
    discussion_analysis: roles.analysis,
    opportunity_generation: roles.analysis,
    executive_briefing: roles.analysis,
    deployment_assets: roles.analysis,
    strategic_blueprint: roles.premiumStrategicOutput,
  };
}

const STAGE_TO_ROLE: Record<AthenaLLMStage, AthenaLLMRole> = {
  discussion_analysis: "analysis",
  opportunity_generation: "analysis",
  executive_briefing: "analysis",
  deployment_assets: "analysis",
  strategic_blueprint: "premiumStrategicOutput",
};

const EXTENDED_STAGE_ROLE: Record<
  Exclude<AthenaExtendedLLMStage, AthenaLLMStage>,
  AthenaLLMRole
> = {
  // Think Differently DA only — Standard deployment_assets stays on analysis/Gemini.
  deployment_assets_think_differently: "premiumStrategicOutput",
  community_intelligence: "analysis",
  production_intelligence: "analysis",
  identity_profile: "analysis",
  generic_review: "analysis",
  // Organization-level Ads (V18) — additive; does not alter existing stage mappings.
  ad_campaign_strategy: "premiumStrategicOutput",
  ad_platform_assets: "analysis",
  ad_keyword_themes: "analysis",
  // Organization-level SEO Intelligence (V19) — additive; does not alter existing stage mappings.
  seo_executive_assessment: "premiumStrategicOutput",
  seo_section_analysis: "analysis",
  seo_roadmap: "premiumStrategicOutput",
  // Accompanying email for a Ready SEO report. Analysis role only.
  seo_accompanying_email: "analysis",
  // Licensee Athena Estimate package (V26) — additive; does not alter existing stage mappings.
  estimate_package: "premiumStrategicOutput",
  // Organization-level Social Planner (V29 L4) — additive; does not alter existing stage mappings.
  social_calendar_strategy: "premiumStrategicOutput",
  social_calendar_assets: "premiumStrategicOutput",
  social_calendar_repair: "analysis",
  // Evergreen-only. Daily strategy, assets, and repair stay on the mappings above.
  social_calendar_evergreen_strategy: "premiumStrategicOutput",
  social_calendar_evergreen_assets: "premiumStrategicOutput",
  social_calendar_evergreen_repair: "premiumStrategicOutput",
  // Organization-level Social Planner (V29 L5) — additive; does not alter existing stage mappings.
  social_calendar_diversity_repair: "analysis",
  // Organization-level Social Planner (V29 L8) — additive; does not alter existing stage mappings.
  social_calendar_think_differently_repair: "analysis",
  // Organization-level Social Planner (V29 L9) — additive; does not alter existing stage mappings.
  social_calendar_conversation: "analysis",
  social_calendar_revision_brief: "analysis",
  social_calendar_conversation_revision: "premiumStrategicOutput",
  social_calendar_conversation_revision_repair: "analysis",
};

/** Stage used for Think Differently Deployment Assets (premium strategic output). */
export const THINK_DIFFERENTLY_DEPLOYMENT_ASSETS_STAGE: AthenaExtendedLLMStage =
  "deployment_assets_think_differently";

export function resolveAthenaStageFromGenerationKind(
  kind: AthenaGenerationKind,
): AthenaExtendedLLMStage {
  switch (kind) {
    case "discussion_analysis":
      return "discussion_analysis";
    case "executive_briefing":
      return "executive_briefing";
    case "opportunity_review":
      return "opportunity_generation";
    case "strategic_blueprint":
      return "strategic_blueprint";
    case "community_intelligence":
      return "community_intelligence";
    case "production_intelligence":
      return "production_intelligence";
    case "identity_profile":
      return "identity_profile";
    case "generic_review":
      return "generic_review";
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

export function resolveRoleForStage(
  stage: AthenaExtendedLLMStage,
): AthenaLLMRole {
  if (stage in STAGE_TO_ROLE) {
    return STAGE_TO_ROLE[stage as AthenaLLMStage];
  }

  return EXTENDED_STAGE_ROLE[stage as Exclude<AthenaExtendedLLMStage, AthenaLLMStage>];
}

export function resolveModelForStage(
  stage: AthenaExtendedLLMStage,
): ResolvedModelRoute {
  const role = resolveRoleForStage(stage);
  const config = getLLMModelRoles()[role];
  // Stage-local model only. Blank or absent keeps premium routing.
  // Role, reasoning effort, and every other premium consumer stay unchanged.
  const strategicBlueprintModel =
    stage === "strategic_blueprint"
      ? process.env.OPENROUTER_STRATEGIC_BLUEPRINT_MODEL?.trim() || ""
      : "";
  const evergreenModel = EVERGREEN_SOCIAL_PLANNER_STAGES.has(stage)
    ? EVERGREEN_SOCIAL_PLANNER_MODEL
    : "";

  return {
    stage,
    role,
    model: evergreenModel || strategicBlueprintModel || config.model,
    reasoningEffort: config.reasoningEffort,
  };
}

export function resolveModelForGenerationKind(
  kind: AthenaGenerationKind,
): ResolvedModelRoute {
  return resolveModelForStage(resolveAthenaStageFromGenerationKind(kind));
}

export function logAthenaLlmRouting(
  route: ResolvedModelRoute,
  reasoning?: string | null,
): void {
  const reasoningLabel = reasoning ?? route.reasoningEffort;
  console.log(
    `[Athena LLM] stage=${route.stage} role=${route.role} model=${route.model} reasoning=${reasoningLabel}`,
  );
}

/** @deprecated Use getLLMModelRoles() */
export const LLM_MODEL_ROLES = getLLMModelRoles();

/** @deprecated Use getLLMStageRoutes() */
export const LLM_STAGE_ROUTES = getLLMStageRoutes();
