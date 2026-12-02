/**
 * Interactive conversation callers use the configured analysis model.
 * No paid OpenRouter completion: fetch is mocked.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import {
  EVERGREEN_SOCIAL_PLANNER_MODEL,
  resolveInteractiveConversationModel,
  resolveModelForStage,
} from "../../lib/llm/modelRouting";
import { DEFAULT_COMMUNITY_QUALIFICATION_MODEL } from "../../services/communityDiscovery/communityQualificationModel";
import { callGeminiViaOpenRouter as callAthenaConversation } from "../../services/athenaConversation/athenaConversationProvider";

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "https://example.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-role-key";

type ConversationCaller = (input: {
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  requestId: string;
  organizationId: string;
  promptHash: string;
  contextHash: string;
  promptCharCount: number;
  contextCharCount: number;
  fetchImpl?: typeof fetch;
  prospectId?: string;
  personaId?: string;
  executiveVersionId?: string | null;
}) => Promise<string>;

async function loadConversationCallers(): Promise<{
  callProspectConversation: ConversationCaller;
  callPersonaConversation: ConversationCaller;
}> {
  const prospect = await import(
    "../../services/prospectConversation/prospectConversationService"
  );
  const persona = await import(
    "../../services/personaConversation/personaConversationService"
  );
  return {
    callProspectConversation: prospect.callGeminiViaOpenRouter,
    callPersonaConversation: persona.callGeminiViaOpenRouter,
  };
}

const DEFAULT_MODEL = "google/gemini-3.8-flash";
const ANALYSIS_OVERRIDE = "openai/gpt-test-analysis";
const PREMIUM_OVERRIDE = "anthropic/claude-sonnet-4";
const ENV_KEYS = [
  "OPENROUTER_ANALYSIS_MODEL",
  "OPENROUTER_PREMIUM_MODEL",
  "OPENROUTER_MODEL",
  "OPENROUTER_STRATEGIC_BLUEPRINT_MODEL",
  "OPENROUTER_API_KEY",
  "OPENROUTER_COMMUNITY_QUALIFICATION_MODEL",
] as const;

const originalEnv = new Map<string, string | undefined>();

function rememberEnv(): void {
  for (const key of ENV_KEYS) originalEnv.set(key, process.env[key]);
}

function restoreEnv(): void {
  for (const key of ENV_KEYS) {
    const value = originalEnv.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function clearModelEnv(): void {
  for (const key of ENV_KEYS) delete process.env[key];
  process.env.OPENROUTER_API_KEY = "test-openrouter-key";
}

async function captureModel(
  call: (fetchImpl: typeof fetch) => Promise<string>,
): Promise<string> {
  let model = "";
  const fetchImpl: typeof fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { model?: string };
    model = body.model ?? "";
    return new Response(
      JSON.stringify({ choices: [{ message: { content: "ok" } }] }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };
  const content = await call(fetchImpl);
  assert.equal(content, "ok");
  return model;
}

describe("interactive conversation analysis model", () => {
  before(() => {
    rememberEnv();
  });

  after(() => {
    restoreEnv();
  });

  it("uses the built-in Gemini 3.8 Flash analysis model when selectors are absent", async () => {
    clearModelEnv();

    assert.equal(resolveInteractiveConversationModel(), DEFAULT_MODEL);
    assert.equal(resolveModelForStage("discussion_analysis").model, DEFAULT_MODEL);
    assert.equal(resolveModelForStage("ad_campaign_strategy").model, DEFAULT_MODEL);
    assert.equal(
      resolveModelForStage("social_calendar_conversation").model,
      DEFAULT_MODEL,
    );
    assert.equal(
      resolveModelForStage("social_calendar_evergreen_strategy").model,
      EVERGREEN_SOCIAL_PLANNER_MODEL,
    );
    assert.equal(
      DEFAULT_COMMUNITY_QUALIFICATION_MODEL,
      "openai/gpt-4.1-nano",
    );

    const shared = {
      messages: [{ role: "user" as const, content: "Hello" }],
      requestId: "req-default",
      organizationId: "org-1",
      promptHash: "p",
      contextHash: "c",
      promptCharCount: 5,
      contextCharCount: 5,
    };
    const { callProspectConversation, callPersonaConversation } =
      await loadConversationCallers();

    assert.equal(
      await captureModel((fetchImpl) =>
        callAthenaConversation({
          ...shared,
          scope: "identity",
          fetchImpl,
        }),
      ),
      DEFAULT_MODEL,
    );
    assert.equal(
      await captureModel((fetchImpl) =>
        callAthenaConversation({
          ...shared,
          scope: "getting-started",
          fetchImpl,
        }),
      ),
      DEFAULT_MODEL,
    );
    assert.equal(
      await captureModel((fetchImpl) =>
        callAthenaConversation({
          ...shared,
          scope: "estimate",
          fetchImpl,
        }),
      ),
      DEFAULT_MODEL,
    );
    assert.equal(
      await captureModel((fetchImpl) =>
        callProspectConversation({
          ...shared,
          prospectId: "prospect-1",
          executiveVersionId: null,
          fetchImpl,
        }),
      ),
      DEFAULT_MODEL,
    );
    assert.equal(
      await captureModel((fetchImpl) =>
        callPersonaConversation({
          ...shared,
          personaId: "persona-1",
          executiveVersionId: null,
          fetchImpl,
        }),
      ),
      DEFAULT_MODEL,
    );
  });

  it("follows OPENROUTER_ANALYSIS_MODEL and ignores the premium override", async () => {
    clearModelEnv();
    process.env.OPENROUTER_ANALYSIS_MODEL = ANALYSIS_OVERRIDE;
    process.env.OPENROUTER_PREMIUM_MODEL = PREMIUM_OVERRIDE;
    process.env.OPENROUTER_MODEL = PREMIUM_OVERRIDE;

    assert.equal(resolveInteractiveConversationModel(), ANALYSIS_OVERRIDE);
    assert.equal(
      resolveModelForStage("discussion_analysis").model,
      ANALYSIS_OVERRIDE,
    );
    assert.equal(
      resolveModelForStage("strategic_blueprint").model,
      PREMIUM_OVERRIDE,
    );
    assert.equal(
      resolveModelForStage("social_calendar_evergreen_assets").model,
      EVERGREEN_SOCIAL_PLANNER_MODEL,
    );

    const model = await captureModel((fetchImpl) =>
      callAthenaConversation({
        messages: [{ role: "user", content: "Hello" }],
        requestId: "req-override",
        organizationId: "org-1",
        scope: "estimate",
        promptHash: "p",
        contextHash: "c",
        promptCharCount: 5,
        contextCharCount: 5,
        fetchImpl,
      }),
    );
    assert.equal(model, ANALYSIS_OVERRIDE);

    const stageModel = resolveModelForStage("social_calendar_conversation").model;
    const socialModel = await captureModel((fetchImpl) =>
      callAthenaConversation({
        messages: [{ role: "user", content: "Hello" }],
        requestId: "req-social",
        organizationId: "org-1",
        scope: "social-planner",
        model: stageModel,
        promptHash: "p",
        contextHash: "c",
        promptCharCount: 5,
        contextCharCount: 5,
        fetchImpl,
      }),
    );
    assert.equal(socialModel, ANALYSIS_OVERRIDE);
    assert.equal(stageModel, socialModel);
  });

  it("keeps the strategic blueprint override local and wires Social Planner to the logged route", () => {
    clearModelEnv();
    process.env.OPENROUTER_STRATEGIC_BLUEPRINT_MODEL = "anthropic/claude-sonnet-4.6";
    process.env.OPENROUTER_PREMIUM_MODEL = PREMIUM_OVERRIDE;
    process.env.OPENROUTER_ANALYSIS_MODEL = ANALYSIS_OVERRIDE;

    assert.equal(
      resolveModelForStage("strategic_blueprint").model,
      "anthropic/claude-sonnet-4.6",
    );
    assert.equal(resolveModelForStage("ad_campaign_strategy").model, PREMIUM_OVERRIDE);
    assert.equal(
      resolveModelForStage("social_calendar_conversation").model,
      ANALYSIS_OVERRIDE,
    );

    const service = readFileSync(
      join(process.cwd(), "services/socialPlanner/conversation/socialPlannerConversationService.ts"),
      "utf8",
    );
    assert.match(service, /const route = resolveModelForStage\(CONVERSATION_STAGE\)/);
    assert.match(service, /model: route\.model/);
    assert.equal(EVERGREEN_SOCIAL_PLANNER_MODEL, "anthropic/claude-sonnet-5.5");
    assert.equal(DEFAULT_COMMUNITY_QUALIFICATION_MODEL, "openai/gpt-4.1-nano");
  });
});
