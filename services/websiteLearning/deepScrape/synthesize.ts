/**
 * Gemini 2.5 Flash synthesis of Deep Website Intelligence.
 */

import { generateReview } from "@/services/aiService";
import { selectEvidenceText } from "@/services/websiteLearning/evidenceSelection";
import { withGenerationLanguage } from "@/services/generation/generationLanguage";
import {
  type DeepBusinessKnowledge,
  type DeepCrawledPage,
  type DeepCrawlSummary,
  type DeepWebsiteIntelligence,
  DEEP_WEBSITE_INTELLIGENCE_PROVIDER,
  emptyBusinessKnowledge,
  flattenDeepIntelligenceForCompat,
} from "@/services/websiteLearning/deepScrape/deepWebsiteIntelligence";

function parseJsonObject(raw: string): Record<string, unknown> {
  const cleaned = raw
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();
  return JSON.parse(cleaned) as Record<string, unknown>;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function mergeKnowledge(
  parsed: Record<string, unknown>,
): DeepBusinessKnowledge {
  const base = emptyBusinessKnowledge();
  for (const key of Object.keys(base) as Array<keyof DeepBusinessKnowledge>) {
    base[key] = asString(parsed[key]);
  }
  return base;
}

type SynthesisPageRecord = {
  url: string;
  title: string | null;
  pageType: string;
  text: string;
  metaDescription?: string | null;
  headingEntries?: Array<{ level: number; text: string }>;
  declaredCanonicalUrl?: string | null;
  selfCanonical?: boolean;
  httpStatus?: number;
  redirectCount?: number;
  htmlLanguage?: string | null;
  contentChars?: number;
  schemaSummary?: { types: string[]; rawJsonLdCount: number } | null;
  internalLinkCount?: number;
  internalLinksSample?: Array<{
    url: string;
    anchor: string | null;
    provenance: string | null;
  }>;
  robotsMeta?: string | null;
  imageAltCoverage?: {
    total: number;
    withAlt: number;
    missingAlt: number;
  } | null;
  hreflangAlternates?: Array<{ hreflang: string; href: string }>;
};

/** Map crawl synthesis pages to persisted DeepCrawledPage records (additive technical fields). */
export function mapSynthesisPagesToDeepCrawledPages(
  pages: SynthesisPageRecord[],
): DeepCrawledPage[] {
  return pages.map((page) => {
    const record: DeepCrawledPage = {
      url: page.url,
      title: page.title,
      page_type: page.pageType,
      excerpt: page.text.slice(0, 400),
    };

    if (page.metaDescription !== undefined) {
      record.meta_description = page.metaDescription;
    }
    if (page.headingEntries && page.headingEntries.length > 0) {
      record.headings = page.headingEntries.map((entry) => ({
        level: entry.level,
        text: entry.text,
      }));
    }
    if (page.declaredCanonicalUrl !== undefined) {
      record.canonical_url = page.declaredCanonicalUrl;
    }
    if (typeof page.selfCanonical === "boolean") {
      record.self_canonical = page.selfCanonical;
    }
    if (typeof page.httpStatus === "number") {
      record.http_status = page.httpStatus;
    }
    if (typeof page.redirectCount === "number") {
      record.redirect_count = page.redirectCount;
    }
    if (page.htmlLanguage !== undefined) {
      record.html_language = page.htmlLanguage;
    }
    if (typeof page.contentChars === "number") {
      record.content_chars = page.contentChars;
    }
    if (page.schemaSummary) {
      record.schema_summary = {
        types: page.schemaSummary.types,
        raw_json_ld_count: page.schemaSummary.rawJsonLdCount,
      };
    }
    if (typeof page.internalLinkCount === "number") {
      record.internal_link_count = page.internalLinkCount;
    }
    if (page.internalLinksSample && page.internalLinksSample.length > 0) {
      record.internal_links_sample = page.internalLinksSample.map((link) => ({
        url: link.url,
        anchor: link.anchor,
        provenance: link.provenance,
      }));
    }
    if (page.robotsMeta !== undefined) {
      record.robots_meta = page.robotsMeta;
    }
    if (page.imageAltCoverage) {
      record.image_alt = {
        total: page.imageAltCoverage.total,
        with_alt: page.imageAltCoverage.withAlt,
        missing_alt: page.imageAltCoverage.missingAlt,
      };
    }
    if (page.hreflangAlternates && page.hreflangAlternates.length > 0) {
      record.hreflang = page.hreflangAlternates.map((entry) => ({
        hreflang: entry.hreflang,
        href: entry.href,
      }));
    }

    return record;
  });
}

/** Per-page evidence ceiling inside the synthesis prompt. Crawl limits are unchanged. */
export const DEEP_SYNTHESIS_PAGE_CHAR_LIMIT = 6_000;

const DEEP_SYNTHESIS_JSON_SCHEMA = `{
  "positioning": "",
  "about": "",
  "products": "",
  "services": "",
  "solutions": "",
  "pricing": "",
  "training": "",
  "faq": "",
  "team": "",
  "testimonials": "",
  "case_studies": "",
  "target_audience": "",
  "messaging": "",
  "value_proposition": "",
  "differentiators": "",
  "trust_signals": "",
  "contact_information": "",
  "brand_tone": "",
  "cta": ""
}`;

function sourceWebsiteLanguageMetadata(pages: SynthesisPageRecord[]): string {
  const counts = new Map<string, number>();
  for (const page of pages) {
    const declared = page.htmlLanguage?.trim();
    if (!declared) continue;
    counts.set(declared, (counts.get(declared) ?? 0) + 1);
  }
  if (counts.size === 0) {
    return "SOURCE WEBSITE LANGUAGE: not declared on the crawled pages.";
  }
  const parts = [...counts.entries()].map(
    ([language, count]) => `${language} (${count} pages)`,
  );
  return `SOURCE WEBSITE LANGUAGE (metadata only; do not use it as the output language): ${parts.join(", ")}`;
}

export function buildDeepSynthesisPrompt(input: {
  rootUrl: string;
  pages: SynthesisPageRecord[];
  generationLanguage?: unknown;
}): string {
  const pageBlocks = input.pages
    .map((page, index) => {
      return [
        `PAGE ${index + 1}`,
        `URL: ${page.url}`,
        `TYPE: ${page.pageType}`,
        `TITLE: ${page.title ?? ""}`,
        `HTML_LANGUAGE: ${page.htmlLanguage?.trim() || "not declared"}`,
        `CONTENT:`,
        selectEvidenceText(page.text, DEEP_SYNTHESIS_PAGE_CHAR_LIMIT),
      ].join("\n");
    })
    .join("\n\n---\n\n");

  return withGenerationLanguage(`
You are Athena's website intelligence synthesizer.

Given crawled pages from ONE business website, write comprehensive, evidence-grounded business knowledge.
This is a business record, not a short editorial summary and not a sales pitch.
Describe only the crawled business. Do not recommend a product, write a sales pitch, or mention GetOblic.

Use the existing fields below. Put each fact in the field that describes it, and leave a field empty when the pages do not support it.
Do not force a fact into an unrelated field.
Cover every dimension the pages actually document:
1. Precise business positioning.
2. Detailed product families and specializations, including distinct products that share a brand or category.
3. Specific service capabilities.
4. Named brands, manufacturers, and partners, each with the fact that makes the name meaningful.
5. The documented business model.
6. Customer and professional segments.
7. Verified geographic coverage and locations.
8. Materials and technical expertise, including specifications that are written on the pages.
9. Named projects and collaborations.
10. Documented competitive differentiators.
11. Credentials and trust signals.
12. Commercial processes and delivery capabilities.

Write information-dense prose. Use a compact semicolon-separated enumeration for names, locations, products, materials, or specifications.
Keep proper names and the specific fact attached to each name.
Distinguish documented facts from inference. When you infer, say that it is an inference.
If a field is not documented and cannot be inferred from these pages, use an empty string.
Do not invent missing information.
Do not fabricate names, relationships, locations, credentials, customer segments, or partnerships.
Do not add an empty section or a heading that the pages do not support.

Return ONLY valid JSON with exactly these string fields:
${DEEP_SYNTHESIS_JSON_SCHEMA}

ROOT URL:
${input.rootUrl}

${sourceWebsiteLanguageMetadata(input.pages)}

CRAWLED PAGES:
${pageBlocks}
`.trim(),
    { language: input.generationLanguage, surface: "internal" },
  );
}

export async function synthesizeDeepWebsiteIntelligence(input: {
  rootUrl: string;
  pages: SynthesisPageRecord[];
  crawlSummary: DeepCrawlSummary;
  generationLanguage?: unknown;
}): Promise<DeepWebsiteIntelligence> {
  if (input.pages.length === 0) {
    throw new Error("INSUFFICIENT_USEFUL_CONTENT");
  }

  const prompt = buildDeepSynthesisPrompt({
    rootUrl: input.rootUrl,
    pages: input.pages,
    generationLanguage: input.generationLanguage,
  });

  const raw = await generateReview(prompt, {
    stage: "deep_scrape.synthesize",
    promptSource: "services/websiteLearning/deepScrape/synthesize.ts",
    generationKind: "identity_profile",
    athenaStage: "identity_profile",
    reasoningProfile: "FAST",
  });

  let knowledge: DeepBusinessKnowledge;
  try {
    knowledge = mergeKnowledge(parseJsonObject(raw));
  } catch {
    throw new Error("SYNTHESIS_PARSE_FAILED");
  }

  const usable = Object.values(knowledge).some((value) => value.trim().length > 0);
  if (!usable) {
    throw new Error("INSUFFICIENT_USEFUL_CONTENT");
  }

  const pageRecords = mapSynthesisPagesToDeepCrawledPages(input.pages);

  const flat = flattenDeepIntelligenceForCompat(knowledge, pageRecords);

  return {
    provider: DEEP_WEBSITE_INTELLIGENCE_PROVIDER,
    url: input.rootUrl,
    scraped_at: new Date().toISOString(),
    pages_analyzed: input.pages.length,
    pages: pageRecords,
    business_knowledge: knowledge,
    crawl_summary: input.crawlSummary,
    ...flat,
  };
}
