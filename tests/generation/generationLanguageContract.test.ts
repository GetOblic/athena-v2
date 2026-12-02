import "../organization/organizationLanguageTestEnv";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { buildDiscussionAnalysisPrompt } from "../../services/ai/prompts/discussionAnalysisPrompt";
import { buildAssetBlueprintPrompt } from "../../services/assetBlueprints/prompts/assetBlueprintPrompt";
import {
  ORGANIZATION_LANGUAGE_LABELS,
  ORGANIZATION_LANGUAGES,
} from "../../services/organizationLanguage";
import {
  buildGenerationLanguageInstruction,
  readExplicitContentLanguage,
  resolveGenerationLanguage,
} from "../../services/generation/generationLanguage";
import { buildProspectConversationPrompt } from "../../services/prospectConversation/prospectConversationPrompt";
import { buildGetoblicKnowledgeBaseSystemPrompt } from "../../services/prospects/getoblicContentDraftGeneration";
import { buildGetoblicDescriptionSystemPrompt } from "../../services/prospects/prospectGetoblicDescription";
import { buildDeepSynthesisPrompt } from "../../services/websiteLearning/deepScrape/synthesize";
import type { Discussion } from "../../services/discussionService";

const ROOT = process.cwd();

function read(relativePath: string): string {
  return readFileSync(join(ROOT, relativePath), "utf8");
}

const discussion = {
  id: "discussion-1",
  title: "David B",
  body: "Prospect intelligence source",
  status: "open",
  opportunity_score: 1,
  community_id: null,
  platform: "prospect_intelligence",
} as Discussion;

describe("generated language contract", () => {
  it("resolves all six workspace languages and the normalized default", () => {
    for (const language of ORGANIZATION_LANGUAGES) {
      assert.equal(resolveGenerationLanguage(language), language);
      assert.equal(resolveGenerationLanguage(` ${language.toUpperCase()} `), language);
      const instruction = buildGenerationLanguageInstruction({
        language,
        surface: "internal",
      });
      assert.match(
        instruction,
        new RegExp(
          `Write human-readable prose in ${ORGANIZATION_LANGUAGE_LABELS[language].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`,
        ),
      );
      assert.match(instruction, /JSON property names/);
      assert.match(instruction, /required English structural headings/);
    }
    assert.equal(resolveGenerationLanguage(undefined), "en");
    assert.equal(resolveGenerationLanguage(null), "en");
    assert.equal(resolveGenerationLanguage(""), "en");
    assert.equal(resolveGenerationLanguage("english"), "en");
    assert.equal(resolveGenerationLanguage("fr-FR"), "en");
  });

  it("puts an explicit French prose instruction on Prospect intelligence", () => {
    const prompt = buildDiscussionAnalysisPrompt(discussion, "Business context", "fr");
    assert.match(prompt, /OUTPUT LANGUAGE/);
    assert.match(prompt, /Write human-readable prose in Français/);
    assert.match(prompt, /"summary": "Concise summary\."/);
    assert.match(prompt, /English examples in this prompt do not override/);
    assert.doesNotMatch(prompt, /Write human-readable prose in English/);
  });

  it("puts the French output instruction on Deep Scrape synthesis without letting page language override it", () => {
    const prompt = buildDeepSynthesisPrompt({
      rootUrl: "https://www.davidb.paris/",
      generationLanguage: "fr",
      pages: [
        {
          url: "https://www.davidb.paris/",
          title: "davidB",
          pageType: "homepage",
          text: "Salle de bain",
          htmlLanguage: "fr",
        },
      ],
    });
    assert.match(prompt, /Write human-readable prose in Français/);
    assert.match(prompt, /HTML_LANGUAGE: fr/);
    assert.match(prompt, /SOURCE WEBSITE LANGUAGE \(metadata only/);
    assert.match(prompt, /does not change this output language/);
    assert.match(prompt, /"positioning": ""/);
    assert.match(prompt, /"brand_tone": ""/);
  });

  it("puts the workspace instruction on GetOblic description and Knowledge Base prompts", () => {
    const description = buildGetoblicDescriptionSystemPrompt({
      generationLanguage: "fr",
    });
    const knowledgeBase = buildGetoblicKnowledgeBaseSystemPrompt(true, "fr");
    assert.match(description, /Write audience-facing prose in Français/);
    assert.match(description, /public business description/);
    assert.match(knowledgeBase, /Write audience-facing prose in Français/);
    assert.match(knowledgeBase, /## Business Overview/);
    assert.match(knowledgeBase, /required English structural headings/);
  });

  it("keeps an explicit English recipient requirement in a French workspace", () => {
    const description = buildGetoblicDescriptionSystemPrompt({
      generationLanguage: "fr",
      explicitLanguage: "en",
    });
    assert.match(
      description,
      /An explicit recipient, audience, or business-language requirement is English/,
    );
    assert.match(description, /Write audience-facing prose in English/);
    assert.doesNotMatch(description, /Write audience-facing prose in Français/);

    const blueprint = buildAssetBlueprintPrompt({
      executiveContextPrompt: `"content_language": "ignored by this argument"`,
      productionSpecsPrompt: "specs",
      discussion: { title: "David B" },
      opportunity: { title: "Showroom" },
      briefing: { summary: "Brief" },
      generationLanguage: "fr",
      explicitContentLanguage: "en",
    });
    assert.match(blueprint, /Write explanatory and analytical prose in Français/);
    assert.match(blueprint, /Write audience-facing production copy in English/);
    assert.match(blueprint, /"asset_title"/);
    assert.equal(
      readExplicitContentLanguage(`{"content_language":"en","city":"Paris"}`),
      "en",
    );
    assert.equal(
      readExplicitContentLanguage(`{"html_language":"fr","country":"France"}`),
      null,
    );
  });

  it("lets an explicit conversation language request take precedence in the instruction", () => {
    const built = buildProspectConversationPrompt({
      assembled: {
        prospectId: "prospect-1",
        organizationId: "org-fr",
        executiveVersionId: null,
        versionState: "current",
        versionLabel: null,
        sections: [],
        referencedAsset: null,
        missingNotes: [],
      },
      history: [],
      userMessage: "Reply in English please",
      generationLanguage: "fr",
    });
    assert.match(built.systemPrompt, /Write human-readable prose in Français/);
    assert.match(
      built.systemPrompt,
      /If the authenticated user explicitly requests a different language/,
    );
    assert.match(built.messages.at(-1)?.content ?? "", /Reply in English please/);
    assert.doesNotMatch(built.systemPrompt, /keyword/);
  });

  it("resolves durable worker generation from the target organization", () => {
    const executor = read("services/generationJobs/generationJobExecutor.ts");
    const workflow = read("services/workflows/discussionWorkflow.ts");
    const helper = read("services/generation/generationLanguageResolution.ts");
    assert.match(
      executor,
      /processDiscussionEndToEnd\(\s*job\.discussion_id,\s*job\.organization_id/,
    );
    assert.match(
      workflow,
      /resolveGenerationLanguageForOrganization\(organizationId\)/,
    );
    assert.doesNotMatch(helper, /tenantI18n|cookie|navigator\.language/);
    assert.doesNotMatch(workflow, /getTenantLocalization|navigator\.language/);
    assert.match(helper, /resolveOrganizationLanguage\(id\)/);
  });

  it("leaves Master Estimate language and Social Planner generation contracts in place", () => {
    const estimatePrompt = read(
      "services/estimateConversation/estimateConversationPrompt.ts",
    );
    const estimateExecutor = read(
      "services/estimate/estimateGenerationJobs/estimateGenerationJobExecutor.ts",
    );
    const socialGeneration = read(
      "services/socialPlanner/generation/socialPlannerGenerationPrompts.ts",
    );
    assert.match(estimatePrompt, /responseLanguageInstruction/);
    assert.doesNotMatch(estimatePrompt, /generationLanguage/);
    assert.match(estimateExecutor, /default_language/);
    assert.doesNotMatch(socialGeneration, /generationLanguage/);
  });

  it("does not import presentation catalogs from generation modules", () => {
    const files = [
      "services/generation/generationLanguage.ts",
      "services/generation/generationLanguageResolution.ts",
      "services/ai/prompts/discussionAnalysisPrompt.ts",
      "services/ai/prompts/opportunityReviewPrompt.ts",
      "services/websiteLearning/deepScrape/synthesize.ts",
      "services/prospects/prospectGetoblicDescription.ts",
      "services/prospects/getoblicContentDraftGeneration.ts",
      "services/brain/generationContracts/deploymentAssetsPromptAssembly.ts",
      "services/assetBlueprints/prompts/assetBlueprintPrompt.ts",
    ];
    for (const file of files) {
      assert.doesNotMatch(
        read(file),
        /from ["']@\/lib\/tenantI18n/,
        file,
      );
    }
  });
});
