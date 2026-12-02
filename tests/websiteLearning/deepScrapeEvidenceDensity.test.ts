/**
 * Gate 10 — website intelligence density.
 * Deterministic fixtures only. No model calls.
 */

import "../licensee/licenseeAuthTestEnv";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { GETOBLIC_CONTENT_KNOWLEDGE_BASE_MAX_CHARS } from "../../lib/prospects/getoblicContentLimits";
import type { Discussion } from "../../services/discussionService";
import type { ExecutiveIntelligenceVersion } from "../../services/executiveVersions/executiveVersionTypes";
import {
  extractBoundedExecutiveFacts,
  GETOBLIC_CONTENT_EXECUTIVE_FACT_MAX_CHARS,
  loadGetoblicContentGenerationContext,
} from "../../services/prospects/getoblicContentGenerationContext";
import {
  formatGetoblicKnowledgeBaseDraftUserPrompt,
  generateProspectGetoblicDescriptionDraft,
  generateProspectGetoblicKnowledgeBaseDraft,
  GETOBLIC_KNOWLEDGE_BASE_MAX_CHARS,
} from "../../services/prospects/getoblicContentDraftGeneration";
import {
  extractUsableWebsiteIntelligence,
  formatGetoblicDescriptionUserPrompt,
  GETOBLIC_DESCRIPTION_MAX_CHARS,
} from "../../services/prospects/prospectGetoblicDescription";
import {
  formatNormalizedProspectInputForPipeline,
  normalizeProspectExecutiveInput,
} from "../../services/prospects/prospectNormalization";
import type { Prospect } from "../../services/prospects/prospectService";
import { DEEP_SCRAPE_CRAWL_POLICY } from "../../services/websiteLearning/deepScrape/crawlPolicy";
import { selectBoundedCorpusPages } from "../../services/websiteLearning/deepScrape/crawler/corpusSelection";
import type { NormalizedPageDocument } from "../../services/websiteLearning/deepScrape/crawler/crawlerTypes";
import { selectEvidenceText } from "../../services/websiteLearning/evidenceSelection";
import { extractWithReadability } from "../../services/websiteLearning/deepScrape/crawler/readabilityExtractor";
import {
  BRAIN_DEEP_INTELLIGENCE_PROMPT_MAX_CHARS,
  emptyBusinessKnowledge,
  formatDeepIntelligenceForBrainPrompt,
  type DeepWebsiteIntelligence,
} from "../../services/websiteLearning/deepScrape/deepWebsiteIntelligence";
import {
  buildDeepSynthesisPrompt,
  DEEP_SYNTHESIS_PAGE_CHAR_LIMIT,
} from "../../services/websiteLearning/deepScrape/synthesize";

const ROOT = process.cwd();
const ORG = "33333333-3333-4333-8333-333333333333";
const PROSPECT_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const DISCUSSION_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

function occurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

function frenchCommercialPage(): string {
  const navigation = "Accueil Collections Matériaux Projets Contact";
  const tiles = "Atelier Nord";
  const left = Array.from(
    { length: 36 },
    (item, index) =>
      `Collection saisonnière vitrine article ${index} reste disponible au catalogue général.`,
  ).join(" ");
  const right = Array.from(
    { length: 36 },
    (item, index) =>
      `Collection saisonnière vitrine article ${index + 36} reste disponible au catalogue général.`,
  ).join(" ");
  return [
    `${navigation} `.repeat(12),
    "Maison Lumière conçoit et fabrique des luminaires architecturaux pour les hôtels et les résidences.",
    `${tiles} `.repeat(80),
    "Catégorie distincte: appliques murales en verre soufflé.",
    "Catégorie distincte: suspensions linéaires en aluminium brossé.",
    left,
    "Fabricant partenaire: Fonderie Hélène, alliage de bronze certifié 1400.",
    "Alpha Mixer bronze mural avec spécification 12 cm.",
    "Alpha Basin ceramic diamètre 48 cm.",
    "Alpha Mirror LED température 4000 K.",
    right,
    "Showroom Lyon, 14 quai Saint-Vincent. Showroom Bordeaux, 8 rue Sainte-Colombe.",
    "Projet documenté: Hôtel des Chartreux avec l'architecte Inès Morel, température de couleur 2700 K, indice de rendu 95.",
    "Capacité: études techniques, prototypes en 6 semaines, installation sur site.",
    "Clientèle: hôteliers et architectes d'intérieur.",
  ].join(" ");
}

function pageDocument(url: string, text: string): NormalizedPageDocument {
  return {
    url,
    canonicalUrl: url,
    finalUrl: url,
    title: url,
    description: null,
    headings: [],
    readableText: text,
    meaningfulText: text,
    htmlLanguage: "fr",
    pageType: "products",
    statusCode: 200,
    contentType: "text/html",
    extractionMethod: "cheerio_readability",
    renderedWithBrowser: false,
    discoveredLinks: [],
    structuredBusinessData: {
      types: [],
      organizationName: null,
      businessName: null,
      description: null,
      telephone: null,
      email: null,
      address: null,
      openingHours: [],
      socialLinks: [],
      services: [],
      products: [],
      people: [],
      faqs: [],
      reviews: [],
      rawJsonLdCount: 0,
    },
    contentHash: `hash:${url}`,
    fetchedAt: "2026-12-02T00:00:00.000Z",
    responseBytes: text.length,
    redirectCount: 0,
    selfCanonical: true,
    discoveryProvenance: "sitemap",
    rankScore: 1,
    rankedPlanIndex: 1,
  };
}

describe("Deep scrape evidence density", () => {
  it("reduces repeated navigation and tiles without dropping distinct commercial facts", () => {
    const source = frenchCommercialPage();
    const selected = selectEvidenceText(source, DEEP_SYNTHESIS_PAGE_CHAR_LIMIT);
    const prefix = source.slice(0, DEEP_SYNTHESIS_PAGE_CHAR_LIMIT);

    assert.ok(selected.length <= DEEP_SYNTHESIS_PAGE_CHAR_LIMIT);
    assert.ok(occurrences(selected, "Accueil") < occurrences(source, "Accueil"));
    assert.ok(occurrences(selected, "Atelier Nord") <= 2);
    assert.ok(occurrences(source, "Atelier Nord") > 20);
    assert.match(selected, /Fonderie Hélène/);
    assert.match(selected, /appliques murales en verre soufflé/);
    assert.match(selected, /suspensions linéaires en aluminium brossé/);
    assert.match(selected, /Alpha Mixer/);
    assert.match(selected, /Alpha Basin/);
    assert.match(selected, /Alpha Mirror/);
    assert.ok(occurrences(selected, "Alpha") >= 3);
    assert.match(selected, /Bordeaux/);
    assert.match(selected, /Inès Morel/);
    assert.match(selected, /2700 K/);
    assert.match(selected, /prototypes en 6 semaines/);
    assert.match(selected, /hôteliers et architectes/);
    assert.equal(prefix.includes("Inès Morel"), false);
  });

  it("keeps evidence near the end of a long page", () => {
    const opening = Array.from(
      { length: 160 },
      (item, index) =>
        `Ouverture ${index} présente un fait distinct et déjà conservé.`,
    ).join(" ");
    const ending =
      "Projet final: Atelier Cèdre, collaboration avec Inès Morel, spécification 48 volts.";
    const source = `${opening} ${ending}`;
    const selected = selectEvidenceText(source, 1_500);

    assert.ok(selected.length <= 1_500);
    assert.match(selected, /Ouverture 0/);
    assert.match(selected, /Inès Morel/);
    assert.equal(source.slice(0, 1_500).includes("Inès Morel"), false);
  });

  it("keeps a late fact when the combined corpus budget shortens a page", () => {
    const home = "https://lumiere.example/";
    const catalog = "https://lumiere.example/catalogue/";
    const ending = "Projet final Atelier Cèdre avec Inès Morel.";
    const filler = Array.from(
      { length: 40 },
      (item, index) => `Notice catalogue ${index} décrit une finition disponible.`,
    ).join(" ");
    const result = selectBoundedCorpusPages({
      pages: [
        pageDocument(home, "Maison Lumière, showroom à Lyon."),
        pageDocument(catalog, `${filler} ${ending}`),
      ],
      homepageUrl: home,
      rankedSelected: [],
      maxPages: 50,
      maxCombinedChars: 900,
    });

    const kept = result.pages.map((entry) => entry.meaningfulText).join("\n");
    assert.ok(result.combinedChars <= 900);
    assert.match(kept, /Inès Morel/);
    assert.match(kept, /Maison Lumière/);
  });

  it("preserves crawl, corpus, and synthesis ceilings", () => {
    assert.equal(DEEP_SCRAPE_CRAWL_POLICY.maxMeaningfulPages, 50);
    assert.equal(DEEP_SCRAPE_CRAWL_POLICY.maxFetchAttempts, 100);
    assert.equal(DEEP_SCRAPE_CRAWL_POLICY.maxExtractedCharsPerPage, 12_000);
    assert.equal(DEEP_SCRAPE_CRAWL_POLICY.maxCombinedSourceChars, 240_000);
    assert.equal(DEEP_SYNTHESIS_PAGE_CHAR_LIMIT, 6_000);
    assert.equal(BRAIN_DEEP_INTELLIGENCE_PROMPT_MAX_CHARS, 48_000);
    assert.ok(50 * 6_000 / 4 < 100_000);
  });

  it("selects late page evidence inside the 12,000 character extraction ceiling", () => {
    const filler = Array.from(
      { length: 80 },
      (item, index) =>
        `<p>Notice technique ${index} décrit une finition disponible au catalogue.</p>`,
    ).join("");
    const html = `<!doctype html><html lang="fr"><head><title>Maison Lumière</title></head><body>
      <nav>Accueil Collections Matériaux Projets Contact</nav>
      <main>
        <h1>Luminaires architecturaux</h1>
        <p>${"Atelier Nord ".repeat(100)}</p>
        ${filler}
        <p>Fabricant partenaire: Fonderie Hélène, alliage de bronze certifié 1400.</p>
        <p>Projet documenté: Hôtel des Chartreux avec l'architecte Inès Morel.</p>
      </main>
    </body></html>`;
    const extracted = extractWithReadability({
      html,
      url: "https://lumiere.example/catalogue/",
      registrableDomain: "lumiere.example",
    });

    assert.ok(extracted.meaningfulText.length <= 12_000);
    assert.ok(extracted.readableText.length <= 12_000);
    assert.match(extracted.meaningfulText, /Fonderie Hélène/);
    assert.match(extracted.meaningfulText, /Inès Morel/);
    assert.ok(occurrences(extracted.meaningfulText, "Atelier Nord") <= 2);
  });
});

describe("Deep synthesis evidence prompt", () => {
  it("demands detailed evidence and keeps the JSON schema and French output contract", () => {
    const prompt = buildDeepSynthesisPrompt({
      rootUrl: "https://lumiere.example/",
      generationLanguage: "fr",
      pages: [
        {
          url: "https://lumiere.example/catalogue/",
          title: "Catalogue",
          pageType: "products",
          htmlLanguage: "fr",
          text: frenchCommercialPage(),
        },
      ],
    });
    const schema = prompt.match(/\{\s*"positioning": ""[\s\S]*?"cta": ""\s*\}/);
    assert.ok(schema);
    assert.deepEqual(
      Object.keys(JSON.parse(schema[0]) as Record<string, string>),
      Object.keys(emptyBusinessKnowledge()),
    );

    assert.ok(prompt.indexOf("OUTPUT LANGUAGE") < prompt.indexOf("CRAWLED PAGES"));
    assert.match(prompt, /Write human-readable prose in Français/);
    assert.doesNotMatch(prompt, /Write human-readable prose in English/);
    assert.match(prompt, /HTML_LANGUAGE: fr/);
    assert.match(prompt, /SOURCE WEBSITE LANGUAGE \(metadata only/);
    assert.match(prompt, /does not change this output language/);
    assert.match(prompt, /evidence-grounded business knowledge/);
    assert.match(prompt, /not a short editorial summary/);
    assert.match(prompt, /Named brands, manufacturers, and partners/);
    assert.match(prompt, /Named projects and collaborations/);
    assert.match(prompt, /semicolon-separated enumeration/);
    assert.match(prompt, /Distinguish documented facts from inference/);
    assert.match(prompt, /Do not invent missing information/);
    assert.match(prompt, /Do not fabricate names/);
    assert.match(prompt, /or mention GetOblic/);
    assert.match(prompt, /Fonderie Hélène/);
    assert.match(prompt, /Inès Morel/);
    assert.ok(prompt.split("CONTENT:")[1]!.trim().length <= DEEP_SYNTHESIS_PAGE_CHAR_LIMIT);
  });

  it("does not invent facts for a sparse page", () => {
    const prompt = buildDeepSynthesisPrompt({
      rootUrl: "https://sparse.example/",
      generationLanguage: "fr",
      pages: [
        {
          url: "https://sparse.example/",
          title: "Accueil",
          pageType: "homepage",
          htmlLanguage: "fr",
          text: "Bonjour.",
        },
      ],
    });

    assert.match(prompt, /CONTENT:\nBonjour\./);
    assert.match(prompt, /use an empty string/);
    assert.match(prompt, /Do not invent missing information/);
    assert.match(prompt, /leave a field empty when the pages do not support it/);
    assert.doesNotMatch(prompt, /Fonderie Hélène|Inès Morel|Bordeaux|GetOblic directory/);
    assert.match(prompt, /Write human-readable prose in Français/);
  });
});

describe("Downstream evidence retention", () => {
  it("keeps late commercial facts inside the existing public and knowledge limits", () => {
    const products = `${"Catalogue général disponible en showroom. ".repeat(80)} MARQUE_FINALE Fonderie Hélène.`;
    const studies = `${"Référence interne du bureau d'études. ".repeat(70)} PROJET_FINAL Inès Morel.`;
    assert.ok(products.length > 1_600);
    assert.ok(studies.length > 1_200);
    assert.equal(products.slice(0, 1_600).includes("Fonderie Hélène"), false);
    assert.equal(studies.slice(0, 1_200).includes("Inès Morel"), false);

    const extracted = extractUsableWebsiteIntelligence({
      provider: "deep_v1",
      products,
      business_knowledge: { case_studies: studies },
    });

    assert.ok((extracted.products ?? "").length <= 1_600);
    assert.match(extracted.products ?? "", /Fonderie Hélène/);
    assert.match(extracted.business_knowledge ?? "", /Inès Morel/);
    const knowledgeLine = (extracted.business_knowledge ?? "")
      .split("\n")
      .find((line) => line.startsWith("case_studies:"));
    assert.ok(knowledgeLine);
    assert.ok(knowledgeLine.slice("case_studies:".length).trim().length <= 1_200);
  });

  it("keeps every long knowledge section inside the 48,000 character brain ceiling", () => {
    const knowledge = emptyBusinessKnowledge();
    for (const key of Object.keys(knowledge) as Array<keyof typeof knowledge>) {
      knowledge[key] = `${"Section courante du dossier. ".repeat(160)} END_${key}.`;
    }
    const formatted = formatDeepIntelligenceForBrainPrompt({
      provider: "deep_v1",
      pages_analyzed: 12,
      url: "https://lumiere.example/",
      business_knowledge: knowledge,
    } as DeepWebsiteIntelligence);

    assert.ok(formatted.length <= BRAIN_DEEP_INTELLIGENCE_PROMPT_MAX_CHARS);
    for (const key of Object.keys(knowledge)) {
      assert.match(formatted, new RegExp(`END_${key}`));
    }
  });

  it("keeps a late executive fact inside the 1,000 character limit", () => {
    const summary = `${"Le visiteur compare plusieurs ateliers. ".repeat(40)} EXEC_TAIL Inès Morel.`;
    assert.ok(summary.length > 1_000);
    assert.equal(summary.slice(0, 1_000).includes("EXEC_TAIL"), false);
    const facts = extractBoundedExecutiveFacts({
      analysis: { summary },
    });
    assert.ok((facts.summary ?? "").length <= GETOBLIC_CONTENT_EXECUTIVE_FACT_MAX_CHARS);
    assert.match(facts.summary ?? "", /EXEC_TAIL/);
    assert.equal(GETOBLIC_CONTENT_EXECUTIVE_FACT_MAX_CHARS, 1_000);
  });

  it("passes enriched website intelligence into description, knowledge base, and executive input", () => {
    const website = extractUsableWebsiteIntelligence({
      provider: "deep_v1",
      positioning: "Maison de luminaires architecturaux.",
      products: "Appliques en verre soufflé; fabricant Fonderie Hélène.",
      services: "Études techniques et installation sur site.",
      business_knowledge: {
        case_studies: "Hôtel des Chartreux avec Inès Morel.",
        contact_information: "Showrooms à Lyon et Bordeaux.",
      },
    });
    const description = formatGetoblicDescriptionUserPrompt({
      identity: { name: "Maison Lumière", city: "Lyon", state: null, country: "France" },
      websiteIntelligence: website,
    });
    const knowledgeBase = formatGetoblicKnowledgeBaseDraftUserPrompt({
      sourceOrganizationId: ORG,
      prospectId: PROSPECT_ID,
      discussionId: DISCUSSION_ID,
      executiveVersionId: "ev-current",
      identity: { name: "Maison Lumière", city: "Lyon", state: null, country: "France" },
      businessFacts: {
        industry: null,
        category: null,
        website: "https://lumiere.example",
        phone: null,
        email: null,
        address: null,
        notes: null,
        additionalContext: null,
      },
      websiteIntelligence: website,
      usesDeepWebsiteIntelligence: true,
      executiveFacts: {
        summary: "Les architectes demandent une étude technique.",
        painPoints: null,
        intent: null,
        opportunityTitle: null,
        opportunityReason: null,
        briefingSummary: null,
      },
    });
    const pipeline = formatNormalizedProspectInputForPipeline(
      normalizeProspectExecutiveInput({
        business_name: "Maison Lumière",
        website: "https://lumiere.example",
        linkedin: null,
        facebook: null,
        instagram: null,
        industry: null,
        category: null,
        country: "France",
        state: null,
        city: "Lyon",
        address: null,
        company_size: null,
        revenue: null,
        employee_count: null,
        technologies: null,
        pain_points: null,
        decision_maker: null,
        job_title: null,
        email: null,
        phone: null,
        google_business_url: null,
        notes: null,
        additional_context: null,
        ads_content: null,
        source: "manual",
        website_intelligence: {
          provider: "deep_v1",
          pages_analyzed: 4,
          positioning: "Maison de luminaires architecturaux.",
          products: "Appliques en verre soufflé; fabricant Fonderie Hélène.",
          business_knowledge: {
            case_studies: "Hôtel des Chartreux avec Inès Morel.",
          },
        },
      }),
    );

    assert.match(description, /Fonderie Hélène/);
    assert.match(description, /Inès Morel/);
    assert.match(knowledgeBase, /Fonderie Hélène/);
    assert.match(knowledgeBase, /Inès Morel/);
    assert.match(knowledgeBase, /Stored website research includes deep website intelligence/);
    assert.match(pipeline, /NORMALIZED DEEP WEBSITE INTELLIGENCE/);
    assert.match(pipeline, /Fonderie Hélène/);
    assert.match(pipeline, /Inès Morel/);
  });

  it("still reads a homepage_only record without adding deep sections", () => {
    const extracted = extractUsableWebsiteIntelligence({
      provider: "homepage_only",
      about: "Studio indépendant à Lyon.",
      services: "Études et installation.",
    });
    assert.equal(extracted.about, "Studio indépendant à Lyon.");
    assert.equal(extracted.services, "Études et installation.");
    assert.equal(extracted.products, undefined);
    assert.equal(extracted.business_knowledge, undefined);

    const pipeline = formatNormalizedProspectInputForPipeline(
      normalizeProspectExecutiveInput({
        business_name: "Studio",
        website: "https://studio.example",
        linkedin: null,
        facebook: null,
        instagram: null,
        industry: null,
        category: null,
        country: null,
        state: null,
        city: null,
        address: null,
        company_size: null,
        revenue: null,
        employee_count: null,
        technologies: null,
        pain_points: null,
        decision_maker: null,
        job_title: null,
        email: null,
        phone: null,
        google_business_url: null,
        notes: null,
        additional_context: null,
        ads_content: null,
        source: "manual",
        website_intelligence: {
          provider: "homepage_only",
          about: "Studio indépendant à Lyon.",
        },
      }),
    );
    assert.match(pipeline, /NORMALIZED HOMEPAGE INTELLIGENCE/);
    assert.match(pipeline, /Studio indépendant à Lyon/);
    assert.doesNotMatch(pipeline, /NORMALIZED DEEP WEBSITE INTELLIGENCE/);
  });

  it("keeps the public description and knowledge base output limits", () => {
    assert.equal(GETOBLIC_DESCRIPTION_MAX_CHARS, 4_000);
    assert.equal(GETOBLIC_KNOWLEDGE_BASE_MAX_CHARS, 20_000);
    assert.equal(GETOBLIC_CONTENT_KNOWLEDGE_BASE_MAX_CHARS, 20_000);
    const descriptionSource = readFileSync(
      join(ROOT, "services/prospects/prospectGetoblicDescription.ts"),
      "utf8",
    );
    const knowledgeSource = readFileSync(
      join(ROOT, "services/prospects/getoblicContentDraftGeneration.ts"),
      "utf8",
    );
    assert.match(descriptionSource, /sanitized\.slice\(0, GETOBLIC_DESCRIPTION_MAX_CHARS\)/);
    assert.match(knowledgeSource, /GETOBLIC_KNOWLEDGE_BASE_MAX_CHARS/);
    assert.match(knowledgeSource, /OUTPUT_LIMIT_EXCEEDED/);
  });
});

describe("Fresh website intelligence without overwriting saved content", () => {
  it("builds a new draft from the current stored record and leaves the saved description in place", async () => {
    const saved = {
      id: PROSPECT_ID,
      organization_id: ORG,
      linked_discussion_id: DISCUSSION_ID,
      business_name: "Maison Lumière",
      city: "Lyon",
      state: null,
      country: "France",
      industry: null,
      category: null,
      website: "https://lumiere.example",
      phone: null,
      email: null,
      address: null,
      notes: null,
      additional_context: null,
      generated_listing_description: "SAVED_DESCRIPTION",
      website_intelligence: {
        provider: "homepage_only",
        about: "OLD_MARKER homepage seulement.",
      },
    } as Prospect;
    const discussion = {
      id: DISCUSSION_ID,
      organization_id: ORG,
      platform: "prospect_intelligence",
    } as Discussion;
    const version = {
      id: "ev-current",
      discussion_id: DISCUSSION_ID,
      organization_id: ORG,
      is_current: true,
      intelligence: {
        analysis: { summary: "Les architectes demandent une étude." },
      },
    } as ExecutiveIntelligenceVersion;

    const first = await loadGetoblicContentGenerationContext(
      { prospectId: PROSPECT_ID, sourceOrganizationId: ORG },
      {
        getProspect: async () => saved,
        getDiscussion: async () => discussion,
        listExecutiveVersions: async () => [version],
      },
    );
    assert.equal(first.usesDeepWebsiteIntelligence, false);
    assert.match(first.websiteIntelligence.about ?? "", /OLD_MARKER/);

    saved.website_intelligence = {
      provider: "deep_v1",
      products: `${"Catalogue général disponible en showroom. ".repeat(80)} NEW_MARKER Fonderie Hélène.`,
      business_knowledge: {
        case_studies: "Hôtel des Chartreux avec Inès Morel.",
      },
    };

    const prompts: string[] = [];
    const description = await generateProspectGetoblicDescriptionDraft(
      { prospectId: PROSPECT_ID, sourceOrganizationId: ORG, generationLanguage: "fr" },
      {
        getProspect: async () => saved,
        getDiscussion: async () => discussion,
        listExecutiveVersions: async () => [version],
        generateReview: async (prompt: string) => {
          prompts.push(prompt);
          return "Maison Lumière fabrique des luminaires architecturaux pour les hôtels.";
        },
      },
    );
    const knowledge = await generateProspectGetoblicKnowledgeBaseDraft(
      { prospectId: PROSPECT_ID, sourceOrganizationId: ORG, generationLanguage: "fr" },
      {
        getProspect: async () => saved,
        getDiscussion: async () => discussion,
        listExecutiveVersions: async () => [version],
        generateReview: async (prompt: string) => {
          prompts.push(prompt);
          return "## Activité\n- Luminaires architecturaux pour les hôtels et les architectes.";
        },
      },
    );

    assert.match(prompts[0] ?? "", /NEW_MARKER/);
    assert.match(prompts[0] ?? "", /Fonderie Hélène/);
    assert.doesNotMatch(prompts[0] ?? "", /OLD_MARKER/);
    assert.match(prompts[1] ?? "", /Inès Morel/);
    assert.equal(description.artifact, "description");
    assert.equal(knowledge.artifact, "knowledge_base");
    assert.equal(saved.generated_listing_description, "SAVED_DESCRIPTION");
    assert.equal(description.text.includes("SAVED_DESCRIPTION"), false);

    const executor = readFileSync(
      join(ROOT, "services/websiteLearning/deepScrape/deepScrapeExecutor.ts"),
      "utf8",
    );
    const drafts = readFileSync(
      join(ROOT, "services/prospects/getoblicContentDraftGeneration.ts"),
      "utf8",
    );
    assert.match(executor, /website_intelligence: input\.intelligence/);
    assert.doesNotMatch(executor, /generated_listing_description|knowledge_base/);
    assert.doesNotMatch(drafts, /updateProspect\(/);
  });
});
