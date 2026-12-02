import { generateReview, resolveModelForStage } from "@/services/aiService";
import { resolveGenerationLanguageForOrganization } from "@/services/generation/generationLanguageResolution";
import {
  appendBlueprintDebugMarker,
  hasBlueprintDebugMarker,
  hashContent,
  logPersistedRegenerationOutput,
  logRegenerationDiagnostic,
  logRegenerationEvent,
} from "@/lib/regenerationDiagnostics";
import {
  ATHENA_DEFAULT_LLM_TEMPERATURE,
  ATHENA_REVIEW_SYSTEM_PROMPT,
  isAthenaDebugPromptsEnabled,
  logAthenaPromptDebug,
} from "@/lib/athenaDebugPrompts";
import {
  normalizeStrategicBlueprintArtifact,
  strategicBlueprintReviewText,
  validateStrategicBlueprintArtifact,
  type StrategicBlueprintArtifact,
} from "@/services/assetBlueprints/strategicBlueprintArtifactContract";
import {
  runSimplifiedQualityGateLoop,
  validateArtifactOutput,
} from "@/services/brain/reasoningPipeline/simplifiedQualityGate";
import {
  safeParseStrategicBlueprint,
} from "@/services/assetBlueprints/safeParseStrategicBlueprintResponse";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import {
  ASSET_BLUEPRINT_PROMPT_VERSION,
  buildAssetBlueprintFromAnalysisPrompt,
  buildAssetBlueprintPrompt,
  getAssetBlueprintOutputSchemaForDebug,
} from "@/services/assetBlueprints/prompts/assetBlueprintPrompt";
import { assembleStrategicBlueprintPrompt } from "@/services/brain/generationContractService";
import type { ExecutiveGenerationMode } from "@/services/brain/generationContracts/executiveGenerationMode";
import { normalizeExecutiveGenerationMode } from "@/services/brain/generationContracts/executiveGenerationMode";
import { appendThinkDifferentlyInstruction } from "@/services/brain/generationContracts/thinkDifferentlyInstruction";
import type { GenerationBundle } from "@/services/brain/generationContracts/generationContractTypes";
import type { ExecutiveMarketingStrategy } from "@/services/brain/executiveCoherence/executiveCoherenceTypes";
import { applyMarketingStrategyRefresh } from "@/services/brain/executiveCoherence/executiveMarketingStrategyBuilder";
import type { DiscussionAnalysis } from "@/services/discussionAnalysisService";
import type { Discussion } from "@/services/discussionService";
import type { Opportunity } from "@/services/opportunityService";
import type { AthenaReview } from "@/services/reviewService";
import {
  appendTrendSocialPromptInstructionBlock,
  applyTrendSocialPromptMissingConfigGuard,
} from "@/services/assetBlueprints/trendSocialPromptInjection";
import {
  getActiveTrendSocialPromptInstruction,
  toTrendSocialPromptConfigProvenance,
  type ActiveStrategicBlueprintInstruction,
  type TrendSocialPromptConfigProvenance,
} from "@/services/superAdmin/strategicBlueprintInstructions";
import {
  executeStrategicBlueprintAttempts,
  isStrategicBlueprintOperationTimeoutError,
  normalizeStrategicBlueprintDeadlineError,
  resolveStrategicBlueprintOperationTimeoutMs,
  runStrategicBlueprintModelPhase,
  strategicBlueprintTimeoutFailure,
  StrategicBlueprintOperationTimeoutError,
} from "@/services/assetBlueprints/strategicBlueprintOperationDeadline";

export type { StrategicBlueprintArtifact } from "@/services/assetBlueprints/strategicBlueprintArtifactContract";

export type AthenaAssetBlueprint = {
  id: string;
  user_id: string | null;
  discussion_id: string | null;
  opportunity_id: string | null;
  briefing_id: string | null;
  asset_title: string;
  asset_type: string;
  business_goal: string | null;
  target_audience: string | null;
  priority: string | null;
  estimated_reuse: number | null;
  image_prompt: string | null;
  pdf_prompt: string | null;
  social_prompt: string | null;
  trend_social_prompt: string | null;
  notes: string | null;
  status: string;
  raw_json: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
};

type ParsedAssetBlueprint = StrategicBlueprintArtifact;

function applyBlueprintGenerationMode(
  standardPrompt: string,
  generationMode: ExecutiveGenerationMode,
): string {
  if (generationMode !== "think_differently") {
    return standardPrompt;
  }
  return appendThinkDifferentlyInstruction(standardPrompt);
}

async function resolveTrendSocialPromptGenerationContext(): Promise<{
  instruction: ActiveStrategicBlueprintInstruction;
  provenance: TrendSocialPromptConfigProvenance;
}> {
  const instruction = await getActiveTrendSocialPromptInstruction();
  return {
    instruction,
    provenance: toTrendSocialPromptConfigProvenance(instruction),
  };
}

function finalizeParsedBlueprintWithTrendGuard(
  parsed: ParsedAssetBlueprint,
  instruction: ActiveStrategicBlueprintInstruction,
): ParsedAssetBlueprint {
  const next: ParsedAssetBlueprint = { ...parsed };
  applyTrendSocialPromptMissingConfigGuard(next, instruction);
  return next;
}

function withTrendSocialPromptInstruction(
  prompt: string,
  instruction: ActiveStrategicBlueprintInstruction,
): string {
  return appendTrendSocialPromptInstructionBlock(prompt, instruction);
}

function normalizeParsedAssetBlueprint(
  parsed: Record<string, unknown>,
): ParsedAssetBlueprint {
  return normalizeStrategicBlueprintArtifact(parsed);
}

function extractStoredMarketingStrategy(
  rawJson: Record<string, unknown> | null,
): ExecutiveMarketingStrategy | null {
  const stored = rawJson?.executive_marketing_strategy;
  if (!stored || typeof stored !== "object") {
    return null;
  }

  return stored as ExecutiveMarketingStrategy;
}

function applyBlueprintRefreshToBundle(
  bundle: GenerationBundle,
  previousMarketingStrategy: ExecutiveMarketingStrategy,
): GenerationBundle {
  const refreshedMarketingStrategy = applyMarketingStrategyRefresh({
    candidate: bundle.executiveStrategy.marketingStrategy,
    previous: previousMarketingStrategy,
    understanding: bundle.executiveUnderstanding,
  });

  return {
    ...bundle,
    executiveStrategy: {
      ...bundle.executiveStrategy,
      marketingStrategy: refreshedMarketingStrategy,
    },
  };
}

async function resolveBlueprintGenerationBundle(input: {
  generationBundle?: GenerationBundle;
  organizationId: string;
  discussionId: string;
  opportunityId?: string | null;
  briefingId?: string | null;
  explicitRegeneration?: boolean;
}): Promise<GenerationBundle | undefined> {
  if (!input.generationBundle) {
    return undefined;
  }

  if (input.explicitRegeneration) {
    return input.generationBundle;
  }

  const existingRows = await findExistingBlueprints({
    organizationId: input.organizationId,
    briefingId: input.briefingId,
    opportunityId: input.opportunityId,
    discussionId: input.discussionId,
  });
  const existing = selectCanonicalBlueprint(existingRows);
  const previousMarketingStrategy = extractStoredMarketingStrategy(
    existing?.raw_json ?? null,
  );

  if (!previousMarketingStrategy) {
    return input.generationBundle;
  }

  return applyBlueprintRefreshToBundle(
    input.generationBundle,
    previousMarketingStrategy,
  );
}

export type BlueprintGenerationOutcome = {
  blueprint: AthenaAssetBlueprint | null;
  blueprintGenerated: boolean;
  blueprintError?: string;
  parseFailed: boolean;
  preservedPrevious: boolean;
  fallbackUsed: boolean;
};

function emptyParsedBlueprint(): ParsedAssetBlueprint {
  return normalizeParsedAssetBlueprint({
    asset_title: "",
    asset_type: "",
    business_goal: "",
    target_audience: "",
    priority: "",
    estimated_reuse: "0",
    image_prompt: "",
    pdf_prompt: "",
    social_prompt: "",
    trend_social_prompt: "",
    notes: "",
  });
}

function parseJsonResponseForQualityGate(rawText: string): ParsedAssetBlueprint {
  const result = safeParseStrategicBlueprint(rawText);
  if (!result.ok) {
    return emptyParsedBlueprint();
  }
  return normalizeParsedAssetBlueprint(result.data);
}

function tryParseJsonResponse(rawText: string):
  | { ok: true; parsed: ParsedAssetBlueprint }
  | { ok: false; error: string } {
  const result = safeParseStrategicBlueprint(rawText);
  if (!result.ok) {
    return { ok: false, error: result.error };
  }
  return { ok: true, parsed: normalizeParsedAssetBlueprint(result.data) };
}

async function findPreservedBlueprint(input: {
  organizationId: string;
  briefingId?: string | null;
  opportunityId?: string | null;
  discussionId: string;
}): Promise<AthenaAssetBlueprint | null> {
  const existingRows = await findExistingBlueprints(input);
  const existing = selectCanonicalBlueprint(existingRows);
  if (existing && blueprintHasPrompts(existing)) {
    return existing;
  }
  return null;
}

export function blueprintHasPrompts(
  blueprint: Pick<
    AthenaAssetBlueprint,
    | "image_prompt"
    | "pdf_prompt"
    | "social_prompt"
    | "trend_social_prompt"
    | "notes"
  >,
): boolean {
  return Boolean(
    blueprint.image_prompt?.trim() ||
      blueprint.pdf_prompt?.trim() ||
      blueprint.social_prompt?.trim() ||
      blueprint.trend_social_prompt?.trim() ||
      blueprint.notes?.trim(),
  );
}

function blueprintRecencyMs(blueprint: AthenaAssetBlueprint): number {
  const updated = Date.parse(blueprint.updated_at ?? "");
  const created = Date.parse(blueprint.created_at ?? "");
  return Math.max(
    Number.isNaN(updated) ? 0 : updated,
    Number.isNaN(created) ? 0 : created,
  );
}

function sortBlueprintsByRecency(
  blueprints: AthenaAssetBlueprint[],
): AthenaAssetBlueprint[] {
  return [...blueprints].sort(
    (left, right) => blueprintRecencyMs(right) - blueprintRecencyMs(left),
  );
}

function pickBestBlueprint(
  blueprints: AthenaAssetBlueprint[],
): AthenaAssetBlueprint | null {
  if (blueprints.length === 0) {
    return null;
  }

  const sorted = sortBlueprintsByRecency(blueprints);
  return sorted.find(blueprintHasPrompts) ?? sorted[0];
}

export function selectCanonicalBlueprint(
  blueprints: AthenaAssetBlueprint[],
): AthenaAssetBlueprint | null {
  return pickBestBlueprint(blueprints);
}

export async function getAssetBlueprintsByOpportunityId(
  opportunityId: string,
  organizationId: string,
): Promise<AthenaAssetBlueprint[]> {
  const { data, error } = await supabaseAdmin
    .from("athena_asset_blueprints")
    .select("*")
    .eq("opportunity_id", opportunityId)
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Error fetching asset blueprints by opportunity:", error);
    return [];
  }

  return data ?? [];
}

async function updateAssetBlueprint(
  id: string,
  organizationId: string,
  input: {
    parsed: ParsedAssetBlueprint;
    rawBlueprint: string;
    source: string;
    opportunityId?: string | null;
    briefingId?: string | null;
    executiveMarketingStrategy?: ExecutiveMarketingStrategy | null;
    regenerationRunId?: string | null;
    trendSocialPromptConfig?: TrendSocialPromptConfigProvenance | null;
  },
): Promise<AthenaAssetBlueprint | null> {
  const { data, error } = await supabaseAdmin
    .from("athena_asset_blueprints")
    .update({
      opportunity_id: input.opportunityId ?? null,
      briefing_id: input.briefingId ?? null,
      asset_title: input.parsed.asset_title,
      asset_type: input.parsed.asset_type,
      business_goal: input.parsed.business_goal,
      target_audience: input.parsed.target_audience,
      priority: input.parsed.priority,
      estimated_reuse: input.parsed.estimated_reuse,
      image_prompt: input.parsed.image_prompt,
      pdf_prompt: input.parsed.pdf_prompt,
      social_prompt: input.parsed.social_prompt,
      trend_social_prompt: input.parsed.trend_social_prompt,
      notes: input.parsed.notes,
      status: "ready",
      raw_json: {
        prompt_version: ASSET_BLUEPRINT_PROMPT_VERSION,
        source: input.source,
        parsed: input.parsed,
        raw_ai_response: input.rawBlueprint,
        executive_marketing_strategy: input.executiveMarketingStrategy ?? null,
        regeneration_run_id: input.regenerationRunId ?? null,
        trend_social_prompt_config: input.trendSocialPromptConfig ?? null,
      },
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("organization_id", organizationId)
    .select("*")
    .single();

  if (error) {
    console.error("Error updating asset blueprint:", error);
    return null;
  }

  return data;
}

async function insertAssetBlueprint(input: {
  organizationId: string;
  userId: string | null;
  discussionId: string;
  opportunityId?: string | null;
  briefingId?: string | null;
  parsed: ParsedAssetBlueprint;
  rawBlueprint: string;
  source: string;
  executiveMarketingStrategy?: ExecutiveMarketingStrategy | null;
  regenerationRunId?: string | null;
  trendSocialPromptConfig?: TrendSocialPromptConfigProvenance | null;
}): Promise<AthenaAssetBlueprint | null> {
  if (!blueprintHasPrompts(input.parsed)) {
    console.warn(
      `Skipping asset blueprint insert for discussion ${input.discussionId}: no prompts generated`,
    );
    return null;
  }

  const { data, error } = await supabaseAdmin
    .from("athena_asset_blueprints")
    .insert({
      organization_id: input.organizationId,
      user_id: input.userId,
      discussion_id: input.discussionId,
      opportunity_id: input.opportunityId ?? null,
      briefing_id: input.briefingId ?? null,
      asset_title: input.parsed.asset_title,
      asset_type: input.parsed.asset_type,
      business_goal: input.parsed.business_goal,
      target_audience: input.parsed.target_audience,
      priority: input.parsed.priority,
      estimated_reuse: input.parsed.estimated_reuse,
      image_prompt: input.parsed.image_prompt,
      pdf_prompt: input.parsed.pdf_prompt,
      social_prompt: input.parsed.social_prompt,
      trend_social_prompt: input.parsed.trend_social_prompt,
      notes: input.parsed.notes,
      status: "ready",
      raw_json: {
        prompt_version: ASSET_BLUEPRINT_PROMPT_VERSION,
        source: input.source,
        parsed: input.parsed,
        raw_ai_response: input.rawBlueprint,
        executive_marketing_strategy: input.executiveMarketingStrategy ?? null,
        regeneration_run_id: input.regenerationRunId ?? null,
        trend_social_prompt_config: input.trendSocialPromptConfig ?? null,
      },
    })
    .select("*")
    .single();

  if (error) {
    console.error("Error creating asset blueprint:", error);
    return null;
  }

  return data;
}

async function findExistingBlueprints(input: {
  organizationId: string;
  briefingId?: string | null;
  opportunityId?: string | null;
  discussionId: string;
}): Promise<AthenaAssetBlueprint[]> {
  const rows: AthenaAssetBlueprint[] = [];
  const seen = new Set<string>();

  const addRows = (nextRows: AthenaAssetBlueprint[]) => {
    for (const row of nextRows) {
      if (!seen.has(row.id)) {
        seen.add(row.id);
        rows.push(row);
      }
    }
  };

  if (input.briefingId) {
    addRows(
      await getAssetBlueprintsByBriefingId(
        input.briefingId,
        input.organizationId,
      ),
    );
  }

  if (input.opportunityId) {
    addRows(
      await getAssetBlueprintsByOpportunityId(
        input.opportunityId,
        input.organizationId,
      ),
    );
  }

  addRows(
    await getAssetBlueprintsByDiscussionId(
      input.discussionId,
      input.organizationId,
    ),
  );

  return rows;
}

async function upsertAssetBlueprint(input: {
  organizationId: string;
  userId: string | null;
  discussionId: string;
  opportunityId?: string | null;
  briefingId?: string | null;
  parsed: ParsedAssetBlueprint;
  rawBlueprint: string;
  source: string;
  executiveMarketingStrategy?: ExecutiveMarketingStrategy | null;
  forceInsert?: boolean;
  regenerationRunId?: string | null;
  trendSocialPromptConfig?: TrendSocialPromptConfigProvenance | null;
}): Promise<AthenaAssetBlueprint | null> {
  const parsedWithDebugMarker: ParsedAssetBlueprint = {
    ...input.parsed,
    notes: appendBlueprintDebugMarker(input.parsed.notes),
  };

  if (!blueprintHasPrompts(parsedWithDebugMarker)) {
    console.warn(
      `Skipping asset blueprint save for discussion ${input.discussionId}: no prompts generated`,
    );
    logRegenerationDiagnostic("BLUEPRINT_SAVE_SKIPPED", {
      discussionId: input.discussionId,
      reason: "no_prompts_generated",
      assetTitle: parsedWithDebugMarker.asset_title,
    });
    return null;
  }

  if (input.forceInsert) {
    const inserted = await insertAssetBlueprint({
      organizationId: input.organizationId,
      userId: input.userId,
      discussionId: input.discussionId,
      opportunityId: input.opportunityId,
      briefingId: input.briefingId,
      parsed: parsedWithDebugMarker,
      rawBlueprint: input.rawBlueprint,
      source: input.source,
      executiveMarketingStrategy: input.executiveMarketingStrategy,
      regenerationRunId: input.regenerationRunId,
      trendSocialPromptConfig: input.trendSocialPromptConfig,
    });

    logRegenerationDiagnostic("BLUEPRINT_ROW_INSERTED", {
      blueprintId: inserted?.id ?? null,
      discussionId: input.discussionId,
      operation: "insert_forced",
      assetTitle: parsedWithDebugMarker.asset_title,
      createdAt: inserted?.created_at ?? null,
      hasDebugMarker: hasBlueprintDebugMarker(inserted?.notes),
      fallbackUsed: false,
    });

    return inserted;
  }

  const existingRows = await findExistingBlueprints({
    organizationId: input.organizationId,
    briefingId: input.briefingId,
    opportunityId: input.opportunityId,
    discussionId: input.discussionId,
  });
  const existing = selectCanonicalBlueprint(existingRows);

  if (existing) {
    const updated = await updateAssetBlueprint(existing.id, input.organizationId, {
      parsed: parsedWithDebugMarker,
      rawBlueprint: input.rawBlueprint,
      source: input.source,
      opportunityId: input.opportunityId,
      briefingId: input.briefingId,
      executiveMarketingStrategy: input.executiveMarketingStrategy,
      regenerationRunId: input.regenerationRunId,
      trendSocialPromptConfig: input.trendSocialPromptConfig,
    });

    logRegenerationDiagnostic("BLUEPRINT_ROW_UPDATED", {
      blueprintId: updated?.id ?? existing.id,
      discussionId: input.discussionId,
      previousBlueprintId: existing.id,
      operation: "update",
      assetTitle: parsedWithDebugMarker.asset_title,
      createdAt: updated?.created_at ?? existing.created_at,
      updatedAt: updated?.updated_at ?? null,
      hasDebugMarker: hasBlueprintDebugMarker(updated?.notes),
      fallbackUsed: false,
    });

    return updated;
  }

  const inserted = await insertAssetBlueprint({
    ...input,
    parsed: parsedWithDebugMarker,
    regenerationRunId: input.regenerationRunId,
  });

  logRegenerationDiagnostic("BLUEPRINT_ROW_INSERTED", {
    blueprintId: inserted?.id ?? null,
    discussionId: input.discussionId,
    operation: "insert",
    assetTitle: parsedWithDebugMarker.asset_title,
    createdAt: inserted?.created_at ?? null,
    hasDebugMarker: hasBlueprintDebugMarker(inserted?.notes),
    fallbackUsed: false,
  });

  return inserted;
}

export async function getCanonicalBlueprintCount(
  organizationId: string,
): Promise<number> {
  const { data, error } = await supabaseAdmin
    .from("athena_asset_blueprints")
    .select("id, briefing_id, opportunity_id, discussion_id, created_at")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Error counting canonical blueprints:", error);
    return 0;
  }

  const seen = new Set<string>();

  for (const blueprint of data ?? []) {
    const key =
      blueprint.briefing_id ??
      blueprint.opportunity_id ??
      (blueprint.discussion_id
        ? `discussion:${blueprint.discussion_id}`
        : blueprint.id);
    seen.add(key);
  }

  return seen.size;
}

const LEGACY_PRODUCTION_SPECS_PROMPT =
  "Legacy fallback mode: produce production-ready asset specifications using available business context only.";


function blueprintReviewText(parsed: ParsedAssetBlueprint): string {
  return strategicBlueprintReviewText(parsed);
}

function enrichBlueprintFromDecision(
  parsed: ParsedAssetBlueprint,
  bundle: GenerationBundle,
): ParsedAssetBlueprint {
  const decision = bundle.reasoningPipeline.decision;
  const notesParts = [
    parsed.notes,
    decision.whyThisAsset ? `Why this asset: ${decision.whyThisAsset}` : "",
    decision.rationale ? `Evidence basis: ${decision.rationale}` : "",
  ].filter(Boolean);

  return {
    ...parsed,
    business_goal: parsed.business_goal || decision.intendedOutcome,
    target_audience: parsed.target_audience || decision.targetAudience,
    notes: notesParts.join("\n\n"),
    executive_rationale: parsed.executive_rationale || decision.whyThisBeatsAlternatives,
  };
}

function blueprintGenerationContractForDebug(
  bundle?: GenerationBundle,
): Record<string, unknown> | undefined {
  if (!bundle?.generationContract) {
    return undefined;
  }

  return bundle.generationContract as unknown as Record<string, unknown>;
}

async function generateBlueprintReview(input: {
  stage: string;
  userPrompt: string;
  generationBundle?: GenerationBundle;
  regenerationRunId?: string;
  discussionId?: string;
  explicitRegeneration?: boolean;
  signal: AbortSignal;
  timeoutMs: number;
}): Promise<string> {
  if (input.signal.aborted) {
    throw new StrategicBlueprintOperationTimeoutError(input.timeoutMs);
  }

  logRegenerationDiagnostic("BLUEPRINT_LLM_CALL_START", {
    stage: input.stage,
    promptSource:
      "services/brain/generationContracts/generationPromptAssembly.ts::assembleStrategicBlueprintPrompt → services/assetBlueprints/prompts/assetBlueprintPrompt.ts",
    model: resolveModelForStage("strategic_blueprint").model,
    athenaStage: "strategic_blueprint",
  });

  if (isAthenaDebugPromptsEnabled()) {
    logAthenaPromptDebug({
      stage: input.stage,
      model: resolveModelForStage("strategic_blueprint").model,
      temperature: ATHENA_DEFAULT_LLM_TEMPERATURE,
      max_tokens: null,
      systemPrompt: ATHENA_REVIEW_SYSTEM_PROMPT,
      userPrompt: input.userPrompt,
      outputSchema: getAssetBlueprintOutputSchemaForDebug(),
      jsonContract: blueprintGenerationContractForDebug(input.generationBundle),
    });
  }

  let content: string;
  try {
    content = await generateReview(input.userPrompt, {
      stage: input.stage,
      promptSource:
        "services/brain/generationContracts/generationPromptAssembly.ts::assembleStrategicBlueprintPrompt → services/assetBlueprints/prompts/assetBlueprintPrompt.ts",
      generationKind: "strategic_blueprint",
      athenaStage: "strategic_blueprint",
      regenerationRunId: input.regenerationRunId,
      discussionId: input.discussionId,
      explicitRegeneration: input.explicitRegeneration,
      signal: input.signal,
    });
  } catch (error) {
    throw normalizeStrategicBlueprintDeadlineError(
      error,
      input.signal,
      input.timeoutMs,
    );
  }

  if (input.signal.aborted) {
    throw new StrategicBlueprintOperationTimeoutError(input.timeoutMs);
  }

  logRegenerationDiagnostic("BLUEPRINT_LLM_CALL_COMPLETED", {
    stage: input.stage,
    responseCharCount: content.length,
  });

  return content;
}

async function generateBlueprintWithQualityGate(input: {
  stagePrefix: string;
  effectiveBundle: GenerationBundle;
  buildPrompt: (refinementSuffix: string) => string;
  regenerationRunId?: string;
  discussionId?: string;
  explicitRegeneration?: boolean;
  signal: AbortSignal;
  timeoutMs: number;
}): Promise<
  | { ok: true; parsed: ParsedAssetBlueprint; rawBlueprint: string }
  | { ok: false; error: string; rawBlueprint?: string }
> {
  let attempt = 0;

  try {
    const gated = await runSimplifiedQualityGateLoop({
      generate: async (refinementSuffix) => {
        if (input.signal.aborted) {
          throw new StrategicBlueprintOperationTimeoutError(input.timeoutMs);
        }
        attempt += 1;
        const prompt = input.buildPrompt(refinementSuffix);
        return generateBlueprintReview({
          stage: `${input.stagePrefix}.quality_gate.attempt_${attempt}`,
          userPrompt: prompt,
          generationBundle: input.effectiveBundle,
          regenerationRunId: input.regenerationRunId,
          discussionId: input.discussionId,
          explicitRegeneration: input.explicitRegeneration,
          signal: input.signal,
          timeoutMs: input.timeoutMs,
        });
      },
      parse: parseJsonResponseForQualityGate,
      validate: (parsed, text) => {
        const validation = validateStrategicBlueprintArtifact(
          parsed as unknown as Record<string, unknown>,
        );
        if (!validation.valid) {
          return validation;
        }
        return validateArtifactOutput({
          text,
          businessDecision: input.effectiveBundle.reasoningPipeline.decision,
        });
      },
      toReviewText: blueprintReviewText,
    });

    return {
      ok: true,
      parsed: enrichBlueprintFromDecision(gated.parsed, input.effectiveBundle),
      rawBlueprint: gated.raw,
    };
  } catch (error) {
    if (
      isStrategicBlueprintOperationTimeoutError(error) ||
      input.signal.aborted
    ) {
      throw new StrategicBlueprintOperationTimeoutError(input.timeoutMs);
    }
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Strategic blueprint quality gate failed",
    };
  }
}

async function runBlueprintFallbackGeneration(input: {
  stage: string;
  discussionId: string;
  path: "briefing" | "analysis";
  effectiveBundle: GenerationBundle;
  buildPrompt: () => string;
  regenerationRunId?: string;
  explicitRegeneration?: boolean;
  signal: AbortSignal;
  timeoutMs: number;
}): Promise<
  | { ok: true; parsed: ParsedAssetBlueprint; rawBlueprint: string }
  | { ok: false; error: string; rawBlueprint?: string }
> {
  logRegenerationDiagnostic("BLUEPRINT_LLM_FALLBACK_STARTED", {
    discussionId: input.discussionId,
    path: input.path,
    stage: input.stage,
  });

  try {
    const prompt = input.buildPrompt();
    const rawBlueprint = await generateBlueprintReview({
      stage: input.stage,
      userPrompt: prompt,
      generationBundle: input.effectiveBundle,
      regenerationRunId: input.regenerationRunId,
      discussionId: input.discussionId,
      explicitRegeneration: input.explicitRegeneration,
      signal: input.signal,
      timeoutMs: input.timeoutMs,
    });
    const parsedResult = tryParseJsonResponse(rawBlueprint);

    if (!parsedResult.ok) {
      logRegenerationDiagnostic("BLUEPRINT_LLM_FALLBACK_PARSE_FAILED", {
        discussionId: input.discussionId,
        path: input.path,
        error: parsedResult.error,
      });
      return {
        ok: false,
        error: parsedResult.error,
        rawBlueprint,
      };
    }

    const parsed = enrichBlueprintFromDecision(
      parsedResult.parsed,
      input.effectiveBundle,
    );

    logRegenerationDiagnostic("BLUEPRINT_LLM_FALLBACK_COMPLETED", {
      discussionId: input.discussionId,
      path: input.path,
      assetTitle: parsed.asset_title,
    });

    return { ok: true, parsed, rawBlueprint };
  } catch (error) {
    if (
      isStrategicBlueprintOperationTimeoutError(error) ||
      input.signal.aborted
    ) {
      throw new StrategicBlueprintOperationTimeoutError(input.timeoutMs);
    }
    const message =
      error instanceof Error ? error.message : "Blueprint fallback generation failed";
    logRegenerationDiagnostic("BLUEPRINT_LLM_FALLBACK_FAILED", {
      discussionId: input.discussionId,
      path: input.path,
      error: message,
    });
    return { ok: false, error: message };
  }
}

async function persistBlueprintOrPreserve(input: {
  organizationId: string;
  userId: string | null;
  discussionId: string;
  opportunityId?: string | null;
  briefingId?: string | null;
  parsed: ParsedAssetBlueprint | null;
  rawBlueprint: string | null;
  source: string;
  path: "briefing" | "analysis";
  executiveMarketingStrategy?: ExecutiveMarketingStrategy | null;
  parseFailed: boolean;
  blueprintError?: string;
  explicitRegeneration?: boolean;
  regenerationRunId?: string;
  trendSocialPromptConfig?: TrendSocialPromptConfigProvenance | null;
  /**
   * Think Differently inserts a new blueprint row so a partial failure cannot
   * overwrite the blueprint still referenced by the previous Current version.
   * Standard callers keep the existing upsert behavior (forceInsert false).
   */
  forceInsert?: boolean;
}): Promise<BlueprintGenerationOutcome> {
  if (input.explicitRegeneration && (input.parseFailed || !input.parsed || !input.rawBlueprint)) {
    logRegenerationEvent("BLUEPRINT_REGENERATION_FAILED", {
      discussionId: input.discussionId,
      path: input.path,
      regenerationRunId: input.regenerationRunId ?? null,
      error:
        input.blueprintError ??
        "Strategic Blueprint response could not be parsed during explicit regeneration.",
    });
    return {
      blueprint: null,
      blueprintGenerated: false,
      blueprintError:
        input.blueprintError ??
        "Strategic Blueprint response could not be parsed during explicit regeneration.",
      parseFailed: input.parseFailed,
      preservedPrevious: false,
      fallbackUsed: false,
    };
  }

  const preserved = input.explicitRegeneration
    ? null
    : await findPreservedBlueprint({
        organizationId: input.organizationId,
        briefingId: input.briefingId,
        opportunityId: input.opportunityId,
        discussionId: input.discussionId,
      });

  if (input.parseFailed || !input.parsed || !input.rawBlueprint) {
    if (input.explicitRegeneration) {
      logRegenerationEvent("BLUEPRINT_REGENERATION_FAILED", {
        discussionId: input.discussionId,
        path: input.path,
        regenerationRunId: input.regenerationRunId ?? null,
        error:
          input.blueprintError ??
          "Strategic Blueprint response could not be parsed during explicit regeneration.",
      });
      return {
        blueprint: null,
        blueprintGenerated: false,
        blueprintError:
          input.blueprintError ??
          "Strategic Blueprint response could not be parsed during explicit regeneration.",
        parseFailed: input.parseFailed,
        preservedPrevious: false,
        fallbackUsed: false,
      };
    }

    logRegenerationEvent("BLUEPRINT_PARSE_FAILED_PRESERVED_PREVIOUS", {
      discussionId: input.discussionId,
      path: input.path,
      preservedBlueprintId: preserved?.id ?? null,
      fallbackUsed: Boolean(preserved),
    });
    return {
      blueprint: preserved,
      blueprintGenerated: false,
      blueprintError:
        input.blueprintError ??
        "Strategic Blueprint response could not be parsed",
      parseFailed: input.parseFailed,
      preservedPrevious: Boolean(preserved),
      fallbackUsed: Boolean(preserved),
    };
  }

  const saved = await upsertAssetBlueprint({
    organizationId: input.organizationId,
    userId: input.userId,
    discussionId: input.discussionId,
    opportunityId: input.opportunityId,
    briefingId: input.briefingId,
    parsed: input.parsed,
    rawBlueprint: input.rawBlueprint,
    source: input.source,
    executiveMarketingStrategy: input.executiveMarketingStrategy,
    forceInsert: Boolean(input.forceInsert),
    regenerationRunId: input.regenerationRunId,
    trendSocialPromptConfig: input.trendSocialPromptConfig,
  });

  if (!saved || !hasBlueprintDebugMarker(saved.notes)) {
    if (input.explicitRegeneration) {
      logRegenerationEvent("BLUEPRINT_REGENERATION_FAILED", {
        discussionId: input.discussionId,
        path: input.path,
        regenerationRunId: input.regenerationRunId ?? null,
        error: "Strategic blueprint save did not produce valid prompts",
      });
      return {
        blueprint: null,
        blueprintGenerated: false,
        blueprintError: "Strategic blueprint save did not produce valid prompts",
        parseFailed: false,
        preservedPrevious: false,
        fallbackUsed: false,
      };
    }

    logRegenerationEvent("BLUEPRINT_PARSE_FAILED_PRESERVED_PREVIOUS", {
      discussionId: input.discussionId,
      path: input.path,
      preservedBlueprintId: preserved?.id ?? null,
      fallbackUsed: Boolean(preserved),
    });
    return {
      blueprint: preserved,
      blueprintGenerated: false,
      blueprintError: "Strategic blueprint save did not produce valid prompts",
      parseFailed: false,
      preservedPrevious: Boolean(preserved),
      fallbackUsed: Boolean(preserved),
    };
  }

  logPersistedRegenerationOutput({
    regenerationRunId: input.regenerationRunId,
    discussionId: input.discussionId,
    organizationId: input.organizationId,
    stage: "blueprint",
    persistedHash: hashContent(
      [
        saved.asset_title,
        saved.pdf_prompt,
        saved.image_prompt,
        saved.social_prompt,
        saved.trend_social_prompt,
      ].join("|"),
    ),
    recordId: saved.id,
  });

  logRegenerationDiagnostic("STRATEGIC_BLUEPRINT_ID_SAVED", {
    discussionId: input.discussionId,
    path: input.path,
    blueprintId: saved.id,
    blueprintTitle: saved.asset_title,
    fallbackUsed: false,
  });

  return {
    blueprint: saved,
    blueprintGenerated: true,
    parseFailed: false,
    preservedPrevious: false,
    fallbackUsed: false,
  };
}

export async function createAssetBlueprintForBriefing(input: {
  discussion: Discussion;
  opportunity: Opportunity;
  briefing: AthenaReview;
  brainContextPrompt?: string;
  generationBundle?: GenerationBundle;
  regenerationRunId?: string;
  explicitRegeneration?: boolean;
  generationMode?: ExecutiveGenerationMode;
  generationLanguage?: unknown;
}): Promise<BlueprintGenerationOutcome> {
  try {
    const generationMode = normalizeExecutiveGenerationMode(input.generationMode);
    const organizationId = input.discussion.organization_id ?? "";
    const generationLanguage =
      input.generationLanguage !== undefined
        ? input.generationLanguage
        : await resolveGenerationLanguageForOrganization(organizationId);
    const trendContext = await resolveTrendSocialPromptGenerationContext();
    const effectiveBundle = await resolveBlueprintGenerationBundle({
      generationBundle: input.generationBundle,
      organizationId,
      discussionId: input.discussion.id,
      opportunityId: input.opportunity.id,
      briefingId: input.briefing.id,
      explicitRegeneration: input.explicitRegeneration,
    });

    const operationTimeoutMs = resolveStrategicBlueprintOperationTimeoutMs();
    const modelPhase = await runStrategicBlueprintModelPhase({
      timeoutMs: operationTimeoutMs,
      operation: async (signal) => {
        let parsed: ParsedAssetBlueprint | null = null;
        let rawBlueprint: string | null = null;
        let parseFailed = false;
        let blueprintError: string | undefined;

        if (effectiveBundle) {
          const attempt = await executeStrategicBlueprintAttempts({
            signal,
            timeoutMs: operationTimeoutMs,
            runQualityGate: async () => {
              const gated = await generateBlueprintWithQualityGate({
                stagePrefix: "strategic_blueprint.briefing",
                effectiveBundle,
                regenerationRunId: input.regenerationRunId,
                discussionId: input.discussion.id,
                explicitRegeneration: input.explicitRegeneration,
                signal,
                timeoutMs: operationTimeoutMs,
                buildPrompt: (refinementSuffix) =>
                  withTrendSocialPromptInstruction(
                    applyBlueprintGenerationMode(
                      assembleStrategicBlueprintPrompt({
                        bundle: effectiveBundle,
                        discussion: input.discussion as unknown as Record<string, unknown>,
                        opportunity: input.opportunity as unknown as Record<string, unknown>,
                        briefing: input.briefing as unknown as Record<string, unknown>,
                        qualityRefinementSuffix: refinementSuffix,
                        regenerationRunId: input.regenerationRunId,
                        generationLanguage,
                      }),
                      generationMode,
                    ),
                    trendContext.instruction,
                  ),
              });
              return gated.ok
                ? { ok: true as const, value: gated }
                : { ok: false as const, error: gated.error };
            },
            runFallback: async () => {
              const recovered = await runBlueprintFallbackGeneration({
                stage: "strategic_blueprint.briefing.fallback_single_generation",
                discussionId: input.discussion.id,
                path: "briefing",
                effectiveBundle,
                regenerationRunId: input.regenerationRunId,
                explicitRegeneration: input.explicitRegeneration,
                signal,
                timeoutMs: operationTimeoutMs,
                buildPrompt: () =>
                  withTrendSocialPromptInstruction(
                    applyBlueprintGenerationMode(
                      assembleStrategicBlueprintPrompt({
                        bundle: effectiveBundle,
                        discussion: input.discussion as unknown as Record<string, unknown>,
                        opportunity: input.opportunity as unknown as Record<string, unknown>,
                        briefing: input.briefing as unknown as Record<string, unknown>,
                        regenerationRunId: input.regenerationRunId,
                        generationLanguage,
                      }),
                      generationMode,
                    ),
                    trendContext.instruction,
                  ),
              });
              return recovered.ok
                ? { ok: true as const, value: recovered }
                : {
                    ok: false as const,
                    error: recovered.error,
                    rawBlueprint: recovered.rawBlueprint,
                  };
            },
          });

          if (!attempt.ok) {
            parseFailed = true;
            blueprintError = attempt.error;
            rawBlueprint = attempt.rawBlueprint ?? null;
          } else {
            parsed = finalizeParsedBlueprintWithTrendGuard(
              attempt.value.parsed,
              trendContext.instruction,
            );
            rawBlueprint = attempt.value.rawBlueprint;
          }
        } else {
          try {
            const prompt = withTrendSocialPromptInstruction(
              applyBlueprintGenerationMode(
                buildAssetBlueprintPrompt({
                  executiveContextPrompt: input.brainContextPrompt ?? "",
                  productionSpecsPrompt: LEGACY_PRODUCTION_SPECS_PROMPT,
                  discussion: input.discussion as unknown as Record<string, unknown>,
                  opportunity: input.opportunity as unknown as Record<string, unknown>,
                  briefing: input.briefing as unknown as Record<string, unknown>,
                  generationLanguage,
                }),
                generationMode,
              ),
              trendContext.instruction,
            );
            rawBlueprint = await generateBlueprintReview({
              stage: "strategic_blueprint.briefing.legacy",
              userPrompt: prompt,
              regenerationRunId: input.regenerationRunId,
              discussionId: input.discussion.id,
              explicitRegeneration: input.explicitRegeneration,
              signal,
              timeoutMs: operationTimeoutMs,
            });
            const parsedResult = tryParseJsonResponse(rawBlueprint);
            if (!parsedResult.ok) {
              parseFailed = true;
              blueprintError = parsedResult.error;
            } else {
              parsed = finalizeParsedBlueprintWithTrendGuard(
                parsedResult.parsed,
                trendContext.instruction,
              );
            }
          } catch (error) {
            if (
              isStrategicBlueprintOperationTimeoutError(error) ||
              signal.aborted
            ) {
              throw new StrategicBlueprintOperationTimeoutError(operationTimeoutMs);
            }
            parseFailed = true;
            blueprintError =
              error instanceof Error
                ? error.message
                : "Legacy strategic blueprint generation failed";
          }
        }

        return { parsed, rawBlueprint, parseFailed, blueprintError };
      },
    });
    const { parsed, rawBlueprint, parseFailed, blueprintError } = modelPhase;

    return persistBlueprintOrPreserve({
      organizationId,
      userId: input.discussion.user_id ?? null,
      discussionId: input.discussion.id,
      opportunityId: input.opportunity.id,
      briefingId: input.briefing.id,
      parsed,
      rawBlueprint,
      source: "briefing",
      path: "briefing",
      executiveMarketingStrategy:
        effectiveBundle?.executiveStrategy.marketingStrategy ?? null,
      parseFailed,
      blueprintError,
      explicitRegeneration: input.explicitRegeneration,
      regenerationRunId: input.regenerationRunId,
      trendSocialPromptConfig: trendContext.provenance,
      forceInsert: generationMode === "think_differently",
    });
  } catch (error) {
    if (isStrategicBlueprintOperationTimeoutError(error)) {
      return strategicBlueprintTimeoutFailure(error.timeoutMs);
    }
    console.error("createAssetBlueprintForBriefing failed:", error);
    if (input.explicitRegeneration) {
      return {
        blueprint: null,
        blueprintGenerated: false,
        blueprintError:
          error instanceof Error
            ? error.message
            : "Strategic blueprint generation failed",
        parseFailed: true,
        preservedPrevious: false,
        fallbackUsed: false,
      };
    }

    return persistBlueprintOrPreserve({
      organizationId: input.discussion.organization_id ?? "",
      userId: input.discussion.user_id ?? null,
      discussionId: input.discussion.id,
      opportunityId: input.opportunity.id,
      briefingId: input.briefing.id,
      parsed: null,
      rawBlueprint: null,
      source: "briefing",
      path: "briefing",
      parseFailed: true,
      blueprintError:
        error instanceof Error
          ? error.message
          : "Strategic blueprint generation failed",
    });
  }
}

export async function createAssetBlueprintForDiscussionAnalysis(input: {
  discussion: Discussion;
  analysis: DiscussionAnalysis;
  brainContextPrompt?: string;
  generationBundle?: GenerationBundle;
  regenerationRunId?: string;
  explicitRegeneration?: boolean;
  generationMode?: ExecutiveGenerationMode;
  generationLanguage?: unknown;
}): Promise<BlueprintGenerationOutcome> {
  try {
    const generationMode = normalizeExecutiveGenerationMode(input.generationMode);
    const organizationId = input.discussion.organization_id ?? "";
    const generationLanguage =
      input.generationLanguage !== undefined
        ? input.generationLanguage
        : await resolveGenerationLanguageForOrganization(organizationId);
    const trendContext = await resolveTrendSocialPromptGenerationContext();
    const effectiveBundle = await resolveBlueprintGenerationBundle({
      generationBundle: input.generationBundle,
      organizationId,
      discussionId: input.discussion.id,
      explicitRegeneration: input.explicitRegeneration,
    });

    const operationTimeoutMs = resolveStrategicBlueprintOperationTimeoutMs();
    const modelPhase = await runStrategicBlueprintModelPhase({
      timeoutMs: operationTimeoutMs,
      operation: async (signal) => {
        let parsed: ParsedAssetBlueprint | null = null;
        let rawBlueprint: string | null = null;
        let parseFailed = false;
        let blueprintError: string | undefined;

        if (effectiveBundle) {
          const attempt = await executeStrategicBlueprintAttempts({
            signal,
            timeoutMs: operationTimeoutMs,
            runQualityGate: async () => {
              const gated = await generateBlueprintWithQualityGate({
                stagePrefix: "strategic_blueprint.analysis",
                effectiveBundle,
                regenerationRunId: input.regenerationRunId,
                discussionId: input.discussion.id,
                explicitRegeneration: input.explicitRegeneration,
                signal,
                timeoutMs: operationTimeoutMs,
                buildPrompt: (refinementSuffix) =>
                  withTrendSocialPromptInstruction(
                    applyBlueprintGenerationMode(
                      assembleStrategicBlueprintPrompt({
                        bundle: effectiveBundle,
                        discussion: input.discussion as unknown as Record<string, unknown>,
                        analysis: input.analysis as unknown as Record<string, unknown>,
                        qualityRefinementSuffix: refinementSuffix,
                        regenerationRunId: input.regenerationRunId,
                        generationLanguage,
                      }),
                      generationMode,
                    ),
                    trendContext.instruction,
                  ),
              });
              return gated.ok
                ? { ok: true as const, value: gated }
                : { ok: false as const, error: gated.error };
            },
            runFallback: async () => {
              const recovered = await runBlueprintFallbackGeneration({
                stage: "strategic_blueprint.analysis.fallback_single_generation",
                discussionId: input.discussion.id,
                path: "analysis",
                effectiveBundle,
                regenerationRunId: input.regenerationRunId,
                explicitRegeneration: input.explicitRegeneration,
                signal,
                timeoutMs: operationTimeoutMs,
                buildPrompt: () =>
                  withTrendSocialPromptInstruction(
                    applyBlueprintGenerationMode(
                      assembleStrategicBlueprintPrompt({
                        bundle: effectiveBundle,
                        discussion: input.discussion as unknown as Record<string, unknown>,
                        analysis: input.analysis as unknown as Record<string, unknown>,
                        regenerationRunId: input.regenerationRunId,
                        generationLanguage,
                      }),
                      generationMode,
                    ),
                    trendContext.instruction,
                  ),
              });
              return recovered.ok
                ? { ok: true as const, value: recovered }
                : {
                    ok: false as const,
                    error: recovered.error,
                    rawBlueprint: recovered.rawBlueprint,
                  };
            },
          });

          if (!attempt.ok) {
            parseFailed = true;
            blueprintError = attempt.error;
            rawBlueprint = attempt.rawBlueprint ?? null;
          } else {
            parsed = finalizeParsedBlueprintWithTrendGuard(
              attempt.value.parsed,
              trendContext.instruction,
            );
            rawBlueprint = attempt.value.rawBlueprint;
          }
        } else {
          try {
            const prompt = withTrendSocialPromptInstruction(
              applyBlueprintGenerationMode(
                buildAssetBlueprintFromAnalysisPrompt({
                  executiveContextPrompt: input.brainContextPrompt ?? "",
                  productionSpecsPrompt: LEGACY_PRODUCTION_SPECS_PROMPT,
                  discussion: input.discussion as unknown as Record<string, unknown>,
                  analysis: input.analysis as unknown as Record<string, unknown>,
                  generationLanguage,
                }),
                generationMode,
              ),
              trendContext.instruction,
            );
            rawBlueprint = await generateBlueprintReview({
              stage: "strategic_blueprint.analysis.legacy",
              userPrompt: prompt,
              regenerationRunId: input.regenerationRunId,
              discussionId: input.discussion.id,
              explicitRegeneration: input.explicitRegeneration,
              signal,
              timeoutMs: operationTimeoutMs,
            });
            const parsedResult = tryParseJsonResponse(rawBlueprint);
            if (!parsedResult.ok) {
              parseFailed = true;
              blueprintError = parsedResult.error;
            } else {
              parsed = finalizeParsedBlueprintWithTrendGuard(
                parsedResult.parsed,
                trendContext.instruction,
              );
            }
          } catch (error) {
            if (
              isStrategicBlueprintOperationTimeoutError(error) ||
              signal.aborted
            ) {
              throw new StrategicBlueprintOperationTimeoutError(operationTimeoutMs);
            }
            parseFailed = true;
            blueprintError =
              error instanceof Error
                ? error.message
                : "Legacy strategic blueprint generation failed";
          }
        }

        return { parsed, rawBlueprint, parseFailed, blueprintError };
      },
    });
    const { parsed, rawBlueprint, parseFailed, blueprintError } = modelPhase;

    return persistBlueprintOrPreserve({
      organizationId,
      userId: input.discussion.user_id ?? null,
      discussionId: input.discussion.id,
      parsed,
      rawBlueprint,
      source: "discussion_analysis",
      path: "analysis",
      executiveMarketingStrategy:
        effectiveBundle?.executiveStrategy.marketingStrategy ?? null,
      parseFailed,
      blueprintError,
      explicitRegeneration: input.explicitRegeneration,
      regenerationRunId: input.regenerationRunId,
      trendSocialPromptConfig: trendContext.provenance,
      forceInsert: generationMode === "think_differently",
    });
  } catch (error) {
    if (isStrategicBlueprintOperationTimeoutError(error)) {
      return strategicBlueprintTimeoutFailure(error.timeoutMs);
    }
    console.error("createAssetBlueprintForDiscussionAnalysis failed:", error);
    if (input.explicitRegeneration) {
      return {
        blueprint: null,
        blueprintGenerated: false,
        blueprintError:
          error instanceof Error
            ? error.message
            : "Strategic blueprint generation failed",
        parseFailed: true,
        preservedPrevious: false,
        fallbackUsed: false,
      };
    }

    return persistBlueprintOrPreserve({
      organizationId: input.discussion.organization_id ?? "",
      userId: input.discussion.user_id ?? null,
      discussionId: input.discussion.id,
      parsed: null,
      rawBlueprint: null,
      source: "discussion_analysis",
      path: "analysis",
      parseFailed: true,
      blueprintError:
        error instanceof Error
          ? error.message
          : "Strategic blueprint generation failed",
    });
  }
}

export async function getAssetBlueprintsByBriefingId(
  briefingId: string,
  organizationId: string,
): Promise<AthenaAssetBlueprint[]> {
  const { data, error } = await supabaseAdmin
    .from("athena_asset_blueprints")
    .select("*")
    .eq("briefing_id", briefingId)
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Error fetching asset blueprints:", error);
    return [];
  }

  return data ?? [];
}

export async function getAssetBlueprintsByDiscussionId(
  discussionId: string,
  organizationId: string,
): Promise<AthenaAssetBlueprint[]> {
  const { data, error } = await supabaseAdmin
    .from("athena_asset_blueprints")
    .select("*")
    .eq("discussion_id", discussionId)
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Error fetching asset blueprints by discussion:", error);
    return [];
  }

  return data ?? [];
}

/**
 * Load a single blueprint by id with tenant isolation.
 * Used by Executive Version display to honor version.blueprint_id.
 */
export async function getAssetBlueprintById(
  blueprintId: string,
  organizationId: string,
): Promise<AthenaAssetBlueprint | null> {
  if (!blueprintId?.trim()) {
    return null;
  }

  const { data, error } = await supabaseAdmin
    .from("athena_asset_blueprints")
    .select("*")
    .eq("id", blueprintId)
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (error) {
    console.error("Error fetching asset blueprint by id:", {
      blueprintId,
      organizationId,
      error: error.message,
    });
    return null;
  }

  return data ?? null;
}

export async function getLatestAssetBlueprintByBriefingId(
  briefingId: string,
  organizationId: string,
): Promise<AthenaAssetBlueprint | null> {
  const blueprints = await getAssetBlueprintsByBriefingId(
    briefingId,
    organizationId,
  );
  return blueprints[0] ?? null;
}

export async function getDisplayAssetBlueprintByBriefingId(
  briefingId: string,
  organizationId: string,
): Promise<AthenaAssetBlueprint | null> {
  const blueprints = await getAssetBlueprintsByBriefingId(
    briefingId,
    organizationId,
  );
  return pickBestBlueprint(blueprints);
}

export async function getLatestAssetBlueprintByDiscussionId(
  discussionId: string,
  organizationId: string,
): Promise<AthenaAssetBlueprint | null> {
  const blueprints = await getAssetBlueprintsByDiscussionId(
    discussionId,
    organizationId,
  );
  return blueprints[0] ?? null;
}

export async function getDisplayAssetBlueprintByDiscussionId(
  discussionId: string,
  organizationId: string,
): Promise<AthenaAssetBlueprint | null> {
  const blueprints = await getAssetBlueprintsByDiscussionId(
    discussionId,
    organizationId,
  );
  const newest = sortBlueprintsByRecency(blueprints)[0] ?? null;

  return newest;
}

export async function getDisplayAssetBlueprintForBriefing(input: {
  briefingId: string;
  organizationId: string;
  discussionId?: string | null;
}): Promise<AthenaAssetBlueprint | null> {
  const byBriefing = await getDisplayAssetBlueprintByBriefingId(
    input.briefingId,
    input.organizationId,
  );

  if (byBriefing) {
    return byBriefing;
  }

  if (input.discussionId) {
    return getDisplayAssetBlueprintByDiscussionId(
      input.discussionId,
      input.organizationId,
    );
  }

  return null;
}
