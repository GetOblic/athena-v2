/**
 * Residual Deep Scrape errors stay visible until the failed operation
 * itself has a newer authoritative recovery. Tenant responses never
 * include raw provider text.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { de } from "../../lib/tenantI18n/messages/de";
import { en } from "../../lib/tenantI18n/messages/en";
import { es } from "../../lib/tenantI18n/messages/es";
import { fr } from "../../lib/tenantI18n/messages/fr";
import { it as italian } from "../../lib/tenantI18n/messages/it";
import { pt } from "../../lib/tenantI18n/messages/pt";
import type { PublishedGenerationRecoveryLookup } from "../../services/generationJobs/generationJobService";
import {
  classifyPersistedDeepScrapeFailure,
  presentProspectDeepScrapeJobError,
} from "../../services/websiteLearning/deepScrape/deepScrapeErrorPresentation";
import {
  DEEP_SCRAPE_GENERIC_FAILURE_MESSAGE,
  TENANT_SAFE_DEEP_SCRAPE_ERROR_CODE,
  formatDeepScrapeErrorMessage,
  formatTenantDeepScrapeError,
} from "../../services/websiteLearning/deepScrape/deepScrapeJobTypes";

const ORG = "14f6345a-c832-4152-be59-9f3d4a5a7dc2";
const PROSPECT = "edc6c6c8-1451-4497-9f88-6cfc787cbea9";
const DISCUSSION = "a9d08f17-9d05-4402-a65c-9a992a733d38";
const OTHER_ORG = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_DISCUSSION = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const FAILURE_AT = "2026-12-02T11:26:11.000Z";
const LATER_RESEARCH_AT = "2026-12-02T11:58:39.000Z";
const LATER_GENERATION_AT = "2026-12-02T11:48:32.000Z";
const PUBLISHED_VERSION = "e1aa3dfe-5a26-4138-ab60-f18f81266a32";
const LEGACY_CODE =
  "OPENROUTER_API_ERROR_404_ERRORMESSAGEGOOGLEGEMINI25FLASH_IS";
const RAW_MESSAGE =
  'OpenRouter API error: 404 {"error":{"message":"google/gemini-2.5-flash is not a valid model","user":"acct_9f3d4a5a7dc2"}}';

function prospect(intelligence: Record<string, unknown> | null = null) {
  return {
    id: PROSPECT,
    organizationId: ORG,
    discussionId: DISCUSSION,
    websiteIntelligence: intelligence,
  };
}

function failedJob(overrides: Record<string, unknown> = {}) {
  return {
    status: "failed",
    errorCode: LEGACY_CODE,
    errorMessage: RAW_MESSAGE,
    completedAt: FAILURE_AT,
    updatedAt: FAILURE_AT,
    prospectId: PROSPECT,
    organizationId: ORG,
    ...overrides,
  };
}

function usableResearch(scrapedAt: string): Record<string, unknown> {
  return {
    provider: "homepage_only",
    url: "https://example.com",
    scraped_at: scrapedAt,
    paragraphs: "The business publishes its services and positioning.",
  };
}

function deepResearch(
  scrapedAt: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    provider: "deep_v1",
    url: "https://www.davidb.paris/",
    pages_analyzed: 33,
    scraped_at: scrapedAt,
    business_knowledge: {
      positioning:
        "Prestigious, sophisticated, architectural, expert, and attentive.",
    },
    ...overrides,
  };
}

function publishedGeneration(
  overrides: Partial<Extract<PublishedGenerationRecoveryLookup, { outcome: "found" }>> = {},
): PublishedGenerationRecoveryLookup {
  return {
    outcome: "found",
    organizationId: ORG,
    discussionId: DISCUSSION,
    completedAt: LATER_GENERATION_AT,
    publishedVersionId: PUBLISHED_VERSION,
    ...overrides,
  };
}

describe("prospect deep scrape residual error presentation", () => {
  it("treats the legacy OpenRouter synthesis code as website research", () => {
    assert.equal(
      classifyPersistedDeepScrapeFailure(LEGACY_CODE),
      "website_research",
    );
    assert.equal(
      classifyPersistedDeepScrapeFailure("PROSPECT_GENERATION_FAILED"),
      "follow_on_generation",
    );
    assert.equal(
      classifyPersistedDeepScrapeFailure("RETRYABLE_GENERATION_ERROR"),
      "follow_on_generation",
    );
  });

  it("supersedes a historical provider failure after newer usable deep_v1 research", async () => {
    let recoveryReads = 0;
    const presented = await presentProspectDeepScrapeJobError({
      job: failedJob(),
      prospect: prospect(deepResearch(LATER_RESEARCH_AT)),
      loadGenerationRecovery: async () => {
        recoveryReads += 1;
        return publishedGeneration();
      },
    });

    assert.equal(presented.errorSuperseded, true);
    assert.equal(presented.errorMessage, null);
    assert.equal(presented.errorCode, null);
    assert.equal(recoveryReads, 0);
  });

  it("does not let homepage_only research supersede a failed full Deep Scrape", async () => {
    let recoveryReads = 0;
    const presented = await presentProspectDeepScrapeJobError({
      job: failedJob(),
      prospect: prospect(usableResearch(LATER_RESEARCH_AT)),
      loadGenerationRecovery: async () => {
        recoveryReads += 1;
        return publishedGeneration();
      },
    });

    assert.equal(presented.errorSuperseded, false);
    assert.equal(presented.errorCode, TENANT_SAFE_DEEP_SCRAPE_ERROR_CODE);
    assert.equal(presented.errorMessage, DEEP_SCRAPE_GENERIC_FAILURE_MESSAGE);
    assert.equal(recoveryReads, 0);
  });

  it("rejects deep_v1 recovery that is empty, unpaged, unknown, or not strictly newer", async () => {
    const cases = [
      deepResearch(LATER_RESEARCH_AT, { pages_analyzed: 0 }),
      deepResearch(LATER_RESEARCH_AT, {
        business_knowledge: { positioning: "   ", about: "" },
      }),
      deepResearch(LATER_RESEARCH_AT, { provider: "custom_archive" }),
      deepResearch(LATER_RESEARCH_AT, { scraped_at: undefined }),
      deepResearch(LATER_RESEARCH_AT, { scraped_at: "not-a-timestamp" }),
      deepResearch(FAILURE_AT),
      deepResearch("2026-12-02T11:26:10.000Z"),
    ];

    for (const intelligence of cases) {
      const presented = await presentProspectDeepScrapeJobError({
        job: failedJob(),
        prospect: prospect(intelligence),
        loadGenerationRecovery: async () => publishedGeneration(),
      });
      assert.equal(presented.errorSuperseded, false);
      assert.equal(presented.errorCode, TENANT_SAFE_DEEP_SCRAPE_ERROR_CODE);
    }
  });

  it("keeps the David B historical synthesis failure superseded by the stored deep_v1 research", async () => {
    const presented = await presentProspectDeepScrapeJobError({
      job: failedJob({
        completedAt: "2026-12-02T11:26:11Z",
        updatedAt: "2026-12-02T11:26:11Z",
      }),
      prospect: prospect(
        deepResearch("2026-12-02T12:34:43.359Z", {
          pages_analyzed: 33,
          url: "https://www.davidb.paris/",
        }),
      ),
    });

    assert.equal(presented.errorSuperseded, true);
    assert.equal(presented.errorCode, null);
    assert.equal(presented.errorMessage, null);
  });

  it("keeps a newer genuine failure visible beside an older Ready version", async () => {
    const presented = await presentProspectDeepScrapeJobError({
      job: failedJob({
        errorCode: "PROSPECT_GENERATION_FAILED",
        errorMessage: RAW_MESSAGE,
        completedAt: "2026-12-02T12:10:00.000Z",
      }),
      prospect: prospect(usableResearch(LATER_RESEARCH_AT)),
      loadGenerationRecovery: async () => publishedGeneration(),
    });

    assert.equal(presented.errorSuperseded, false);
    assert.equal(presented.errorCode, "PROSPECT_GENERATION_FAILED");
    assert.equal(presented.errorMessage, DEEP_SCRAPE_GENERIC_FAILURE_MESSAGE);
    assert.doesNotMatch(presented.errorMessage ?? "", /OpenRouter|gemini-2\.5-flash|acct_/);
  });

  it("does not hide an unresolved website research failure behind generation success", async () => {
    const presented = await presentProspectDeepScrapeJobError({
      job: failedJob(),
      prospect: prospect(null),
      loadGenerationRecovery: async () => publishedGeneration(),
    });

    assert.equal(presented.errorSuperseded, false);
    assert.equal(presented.errorCode, TENANT_SAFE_DEEP_SCRAPE_ERROR_CODE);
    assert.equal(presented.errorMessage, DEEP_SCRAPE_GENERIC_FAILURE_MESSAGE);
  });

  it("keeps an unrecovered failure visible with the safe localized message", async () => {
    const presented = await presentProspectDeepScrapeJobError({
      job: failedJob(),
      prospect: prospect(usableResearch("2026-12-02T11:00:00.000Z")),
      loadGenerationRecovery: async () => ({ outcome: "none" }),
    });

    assert.equal(presented.errorSuperseded, false);
    assert.equal(presented.errorMessage, en.prospects.deepScrape.genericError);
    assert.equal(
      presented.errorMessage,
      DEEP_SCRAPE_GENERIC_FAILURE_MESSAGE,
    );
  });

  it("maps a legacy OPENROUTER_API_ERROR_404 code to the safe tenant code", () => {
    const tenant = formatTenantDeepScrapeError(LEGACY_CODE, RAW_MESSAGE);
    assert.equal(tenant.errorCode, TENANT_SAFE_DEEP_SCRAPE_ERROR_CODE);
    assert.equal(tenant.errorMessage, DEEP_SCRAPE_GENERIC_FAILURE_MESSAGE);
    assert.equal(
      formatDeepScrapeErrorMessage(LEGACY_CODE, RAW_MESSAGE),
      RAW_MESSAGE,
    );
  });

  it("never returns raw provider text or account identifiers", () => {
    const tenant = formatTenantDeepScrapeError(
      "OPENROUTER_API_ERROR_404_USERACCT9F3D4A5A7DC2",
      RAW_MESSAGE,
    );
    const visible = `${tenant.errorCode} ${tenant.errorMessage}`;
    assert.doesNotMatch(visible, /OpenRouter|gemini-2\.5-flash|acct_|sk-or|\{"error"/);
    assert.equal(tenant.errorCode, TENANT_SAFE_DEEP_SCRAPE_ERROR_CODE);
  });

  it("ignores recovery records from another organization or discussion", async () => {
    const otherOrg = await presentProspectDeepScrapeJobError({
      job: failedJob({ errorCode: "PROSPECT_GENERATION_FAILED" }),
      prospect: prospect(),
      loadGenerationRecovery: async () =>
        publishedGeneration({ organizationId: OTHER_ORG }),
    });
    const otherDiscussion = await presentProspectDeepScrapeJobError({
      job: failedJob({ errorCode: "MISSING_FOLLOW_ON_JOB" }),
      prospect: prospect(),
      loadGenerationRecovery: async () =>
        publishedGeneration({ discussionId: OTHER_DISCUSSION }),
    });
    const otherProspectResearch = await presentProspectDeepScrapeJobError({
      job: failedJob({ prospectId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }),
      prospect: prospect(usableResearch(LATER_RESEARCH_AT)),
    });

    assert.equal(otherOrg.errorSuperseded, false);
    assert.equal(otherDiscussion.errorSuperseded, false);
    assert.equal(otherProspectResearch.errorSuperseded, false);
  });

  it("does not suppress the error when recovery evidence is missing or the lookup fails", async () => {
    const missing = await presentProspectDeepScrapeJobError({
      job: failedJob({ completedAt: null, updatedAt: null }),
      prospect: prospect(usableResearch(LATER_RESEARCH_AT)),
    });
    const lookupError = await presentProspectDeepScrapeJobError({
      job: failedJob({ errorCode: "PIPELINE_FAILED" }),
      prospect: prospect(usableResearch(LATER_RESEARCH_AT)),
      loadGenerationRecovery: async () => ({ outcome: "error" }),
    });
    const thrown = await presentProspectDeepScrapeJobError({
      job: failedJob({ errorCode: "RETRYABLE_GENERATION_ERROR" }),
      prospect: prospect(),
      loadGenerationRecovery: async () => {
        throw new Error("generation lookup failed");
      },
    });
    const researchLookupFailed = await presentProspectDeepScrapeJobError({
      job: failedJob(),
      prospect: prospect(
        new Proxy({ scraped_at: LATER_RESEARCH_AT }, {
          get() {
            throw new Error("website intelligence lookup failed");
          },
        }) as Record<string, unknown>,
      ),
    });

    assert.equal(missing.errorSuperseded, false);
    assert.equal(lookupError.errorSuperseded, false);
    assert.equal(thrown.errorSuperseded, false);
    assert.equal(researchLookupFailed.errorSuperseded, false);
    assert.doesNotMatch(
      `${lookupError.errorMessage} ${thrown.errorMessage}`,
      /OpenRouter|acct_/,
    );
  });

  it("leaves active Deep Scrape polling states unsuperseded", async () => {
    for (const status of [
      "queued",
      "processing",
      "awaiting_follow_on",
      "retryable",
    ]) {
      const presented = await presentProspectDeepScrapeJobError({
        job: failedJob({ status, errorCode: LEGACY_CODE }),
        prospect: prospect(usableResearch(LATER_RESEARCH_AT)),
        loadGenerationRecovery: async () => {
          throw new Error("active jobs must not query recovery");
        },
      });
      assert.equal(presented.errorSuperseded, false);
    }

    const button = readFileSync(
      join(process.cwd(), "components/prospects/ProspectDeepScrapeWebsiteButton.tsx"),
      "utf8",
    );
    const route = readFileSync(
      join(process.cwd(), "app/api/prospects/[id]/deep-scrape/status/route.ts"),
      "utf8",
    );
    assert.match(button, /5_000/);
    assert.match(button, /if \(!available \|\| !isActive\) return/);
    assert.match(button, /errorSuperseded/);
    assert.match(button, /visibleDeepScrapeError/);
    assert.match(button, /messages\.genericError/);
    assert.match(route, /"awaiting_follow_on"/);
    assert.match(route, /errorSuperseded: presented\?\.errorSuperseded/);
    assert.doesNotMatch(route, /status: presented\?\.errorSuperseded \? "completed"/);
  });

  it("uses the localized generic failure in EN, FR, ES, IT, DE, and PT", () => {
    const messages = [
      en.prospects.deepScrape.genericError,
      fr.prospects.deepScrape.genericError,
      es.prospects.deepScrape.genericError,
      italian.prospects.deepScrape.genericError,
      de.prospects.deepScrape.genericError,
      pt.prospects.deepScrape.genericError,
    ];
    assert.equal(messages.length, 6);
    for (const message of messages) {
      assert.ok(message.trim().length > 0);
      assert.doesNotMatch(message, /OpenRouter|gemini-2\.5-flash|acct_/);
    }
    assert.equal(messages[0], DEEP_SCRAPE_GENERIC_FAILURE_MESSAGE);
    assert.equal(new Set(messages).size, 6);
  });

  it("keeps known crawl errors on their existing messages", () => {
    const tenant = formatTenantDeepScrapeError("ROBOTS_DENIED", RAW_MESSAGE);
    assert.equal(tenant.errorCode, "ROBOTS_DENIED");
    assert.match(tenant.errorMessage, /does not permit automated crawling/);
    assert.doesNotMatch(tenant.errorMessage, /OpenRouter/);
  });
});
