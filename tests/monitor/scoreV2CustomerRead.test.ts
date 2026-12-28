/**
 * Score V2 customer read-path integration.
 * Deterministic local fixtures through the actual customer results contract.
 * No retailer requests and no production activation.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { numericalScoreOrder } from "../../services/monitor/scoreV2/compare";
import { evaluateScoreV2 } from "../../services/monitor/scoreV2/evaluate";
import {
  ATHENA_MONITOR_SCORE_V2_CUSTOMER_READ_ENV,
  scoreV2CustomerReadEnabled,
} from "../../services/monitor/scoreV2/customerReadGate";
import { readResults } from "../../services/monitor/monitorCustomerApi";
import { createMonitorService } from "../../services/monitor/monitorService";
import type { MonitorStore } from "../../services/monitor/monitorStore";
import type { SharedMonitorSource } from "../../services/monitor/monitorTypes";
import { categoryKeyFromUrl, normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import { weeklyCycleKeys } from "../../services/monitor/wsi/commercialProjection";
import {
  buildWeeklyManifest,
  isoWeekCycleKey,
  weeklyProductFromObserved,
  type WeeklyPopularityFact,
  type WeeklyVariantFact,
} from "../../services/monitor/wsi/weeklyIndicator";
import {
  ORG_A,
  ORG_B,
  USER_A,
  completedCoverage,
  createClock,
  createFoundation,
  observationDraft,
} from "./helpers";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const USER_B = "44444444-4444-4444-8444-444444444444";
const NOW = "2026-12-14T12:00:00.000Z";
const WEEKLY_AT = "2026-12-14T08:00:00.000Z";
const LATER = "2026-12-14T18:00:00.000Z";
const STALE_NOW = "2027-01-13T12:00:00.000Z";
const TOSCANE_PANTALONS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const TOSCANE_ROBES = "https://www.toscane-boutique.fr/fr/robes-c-4.htm";
const PAMELA_DRESSES = "https://www.pamelascott.com/collections/dresses";
const BONOBO_ROBES = "https://www.bonoboplanet.com/robes-femme-sc_010800";
const TOSCANE_CATEGORY = categoryKeyFromUrl(TOSCANE_PANTALONS);
const TOSCANE_ROBES_KEY = categoryKeyFromUrl(TOSCANE_ROBES);
const PAMELA_CATEGORY = categoryKeyFromUrl(PAMELA_DRESSES);
const BONOBO_CATEGORY = categoryKeyFromUrl(BONOBO_ROBES);

let nextId = 1;
function uuid(): string {
  const value = `00000000-0000-4000-8000-${String(nextId).padStart(12, "0")}`;
  nextId += 1;
  return value;
}

function variants(count: number, colorIds?: readonly string[]): WeeklyVariantFact[] {
  const palette = (colorIds ?? []).map((id) => id.trim()).filter((id) => id.length > 0);
  const colors = palette.length > 0 ? palette : ["c1", "c2", "c3", "c4"];
  return Array.from({ length: count }, (_, index) => ({
    optionId: `opt-${index + 1}`,
    ref: `ref-${index + 1}`,
    colorId: colors[index % colors.length]!,
    state: "AVAILABLE" as const,
  }));
}

function colourCardRank(scopeKey: string, acquiredAt: string): WeeklyPopularityFact {
  return {
    scopeKey,
    position: 8,
    denominator: 40,
    granularity: "color_card",
    sortValidated: true,
    complete: true,
    acquiredAt,
    representsUniqueFamilyRank: false,
    representsVerifiedSales: false,
  };
}

function productCardRank(scopeKey: string, acquiredAt: string): WeeklyPopularityFact {
  return {
    scopeKey,
    position: 4,
    denominator: 80,
    granularity: "product_card",
    sortValidated: true,
    complete: true,
    acquiredAt,
    representsUniqueFamilyRank: true,
    representsVerifiedSales: false,
  };
}

function sharedSource(websiteUrl: string, stamp: string): SharedMonitorSource {
  const identity = normalizeSupportedWebsite(websiteUrl);
  return {
    id: uuid(),
    normalizedHost: identity.normalizedHost,
    canonicalUrl: identity.canonicalUrl,
    registeredSourceId: identity.registeredSourceId,
    platform: identity.platform,
    adapterId: identity.adapterId,
    adapterVersion: identity.adapterVersion,
    extractionConfig: identity.extractionConfig,
    discoveryStatus: "pending",
    lastDiscoveredAt: null,
    accessStatus: "feasible",
    retryAfter: null,
    createdAt: stamp,
    updatedAt: stamp,
  };
}

function withGate<T>(value: string | undefined, work: () => Promise<T>): Promise<T> {
  const previous = process.env[ATHENA_MONITOR_SCORE_V2_CUSTOMER_READ_ENV];
  if (value === undefined) delete process.env[ATHENA_MONITOR_SCORE_V2_CUSTOMER_READ_ENV];
  else process.env[ATHENA_MONITOR_SCORE_V2_CUSTOMER_READ_ENV] = value;
  return work().finally(() => {
    if (previous === undefined) delete process.env[ATHENA_MONITOR_SCORE_V2_CUSTOMER_READ_ENV];
    else process.env[ATHENA_MONITOR_SCORE_V2_CUSTOMER_READ_ENV] = previous;
  });
}

function v1Signature(page: Awaited<ReturnType<typeof readResults>>) {
  return {
    total: page.total,
    page: page.page,
    pageSize: page.pageSize,
    pageCount: page.pageCount,
    distribution: page.distribution,
    results: page.results.map((result) => ({
      observationId: result.observationId,
      sourceId: result.sourceId,
      score: result.score,
      priceAmount: result.priceAmount,
    })),
    picks: page.picks.map((entry) => ({
      observationId: entry.result.observationId,
      score: entry.result.score,
    })),
    watching: page.watching.map((reading) => reading.productUrl),
  };
}

async function completeServerJob(input: {
  sourceId: "toscane" | "pamela-scott";
  websiteUrl: string;
  categoryUrls: string[];
  families: Array<{ familyId: string; colors: number; productUrl?: string }>;
}) {
  const clock = createClock(NOW);
  const foundation = createFoundation({ clock, plans: { [ORG_A]: "full", [ORG_B]: "full" } });
  const source = await foundation.store.ensureSharedSource(sharedSource(input.websiteUrl, NOW));
  const monitor = await foundation.service.createMonitor({
    organizationId: ORG_A,
    userId: USER_A,
    configuration: {
      version: 1,
      name: `${input.sourceId} score v2`,
      objective: "Find families with several distinct color patterns.",
      sources: [
        {
          sourceId: input.sourceId,
          websiteUrl: input.websiteUrl,
          selection: { mode: "categories", categoryUrls: input.categoryUrls },
        },
      ],
      criterion: { id: "distinctColorPatternCount", operator: "gte", minimum: 3 },
    },
  });
  const queued = await foundation.service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
  const claimed = await foundation.service.claimNextMonitorJob();
  const drafts = input.families.map((family) =>
    observationDraft(family.familyId, family.colors, {
      sourceId: input.sourceId,
      productUrl:
        family.productUrl ??
        (input.sourceId === "pamela-scott"
          ? `https://www.pamelascott.com/products/${family.familyId}`
          : `https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-${family.familyId}-coul-1.htm`),
      category: input.sourceId === "pamela-scott" ? "Dresses" : "Pantalons",
      observedAt: WEEKLY_AT,
    }),
  );
  for (let index = 0; index < drafts.length; index += 20) {
    await foundation.service.persistMonitorObservations({
      jobId: claimed!.job.id,
      claimToken: claimed!.job.claimToken!,
      observations: drafts.slice(index, index + 20),
    });
  }
  return { ...foundation, clock, source, monitor, jobId: queued.id, claimToken: claimed!.job.claimToken!, claimed: claimed!.job };
}

async function saveWeekly(input: {
  store: MonitorStore;
  source: SharedMonitorSource;
  registeredSourceId: string;
  familyId: string;
  canonicalUrl: string;
  categoryKey: string;
  acquiredAt: string;
  finalizedAt?: string;
  organizationId?: string | null;
  popularity?: WeeklyPopularityFact[] | null;
  colorIds?: string[];
  cycleKey?: string;
  skipManifest?: boolean;
}) {
  const cycleKey = input.cycleKey ?? isoWeekCycleKey(input.acquiredAt);
  if (!input.skipManifest) {
    await input.store.saveWeeklyIndicator(
      buildWeeklyManifest({
        id: uuid(),
        sourceId: input.source.id,
        registeredSourceId: input.registeredSourceId,
        cycleKey,
        coverageStatus: "complete",
        categoryKeys: [input.categoryKey],
        createdAt: input.acquiredAt,
        finalizedAt: input.finalizedAt ?? input.acquiredAt,
        organizationId: input.organizationId ?? null,
      }),
    );
  }
  await input.store.saveWeeklyIndicator(
    weeklyProductFromObserved({
      id: uuid(),
      sourceId: input.source.id,
      registeredSourceId: input.registeredSourceId,
      familyId: input.familyId,
      canonicalUrl: input.canonicalUrl,
      cycleKey,
      acquiredAt: input.acquiredAt,
      categoryKeys: [input.categoryKey],
      coverageStatus: "complete",
      colorIds: input.colorIds ?? ["c1", "c2", "c3", "c4"],
      priceAmount: "49.00",
      currency: "EUR",
      variantRows: null,
      variants: variants(8, input.colorIds ?? ["c1", "c2", "c3", "c4"]),
      organizationId: input.organizationId ?? null,
      popularity: input.popularity ?? null,
      prior: null,
      finalizedAt: input.finalizedAt ?? input.acquiredAt,
      createdAt: input.acquiredAt,
    }),
  );
}

async function finalize(service: ReturnType<typeof createFoundation>["service"], jobId: string, claimToken: string, job: { sourceCoverage: Parameters<typeof completedCoverage>[0]["sourceCoverage"] }) {
  await service.finalizeMonitorJob({
    jobId,
    claimToken,
    status: "completed",
    sourceCoverage: completedCoverage(job as never),
  });
}

describe("Score V2 customer read gate", () => {
  it("stays off unless the process value is exactly on", () => {
    assert.equal(scoreV2CustomerReadEnabled({}), false);
    assert.equal(scoreV2CustomerReadEnabled({ [ATHENA_MONITOR_SCORE_V2_CUSTOMER_READ_ENV]: undefined }), false);
    for (const value of ["", "1", "true", "yes", "ON", "On", " on ", "off"]) {
      assert.equal(scoreV2CustomerReadEnabled({ [ATHENA_MONITOR_SCORE_V2_CUSTOMER_READ_ENV]: value }), false, value);
    }
    assert.equal(scoreV2CustomerReadEnabled({ [ATHENA_MONITOR_SCORE_V2_CUSTOMER_READ_ENV]: "on" }), true);
    for (const relativePath of ["ecosystem.config.cjs", "ecosystem.monitor-worker.config.cjs"]) {
      assert.equal(readFileSync(path.join(ROOT, relativePath), "utf8").includes(ATHENA_MONITOR_SCORE_V2_CUSTOMER_READ_ENV), false);
    }
  });
});

describe("Score V2 customer read path", () => {
  it("leaves the existing customer response unchanged while the gate is disabled", async () => {
    const setup = await completeServerJob({
      sourceId: "toscane",
      websiteUrl: "https://www.toscane-boutique.fr/",
      categoryUrls: [TOSCANE_PANTALONS],
      families: [
        { familyId: "kept-four", colors: 4 },
        { familyId: "kept-two", colors: 2 },
      ],
    });
    await saveWeekly({
      store: setup.store,
      source: setup.source,
      registeredSourceId: "toscane",
      familyId: "kept-four",
      canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-kept-four-coul-1.htm",
      categoryKey: TOSCANE_CATEGORY,
      acquiredAt: WEEKLY_AT,
      popularity: [colourCardRank(TOSCANE_CATEGORY, WEEKLY_AT)],
    });
    await finalize(setup.service, setup.jobId, setup.claimToken, setup.claimed);
    const disabled = await withGate(undefined, () => readResults(setup.service, setup.jobId, new URLSearchParams({ sort: "score" })));
    const explicitOff = await withGate("off", () => readResults(setup.service, setup.jobId, new URLSearchParams({ sort: "score" })));
    assert.equal(JSON.stringify(disabled).includes("scoreV2"), false);
    assert.deepEqual(v1Signature(disabled), v1Signature(explicitOff));
    assert.equal(disabled.results[0]?.score.scoreType, "BESTSELLER_SCORE");
    assert.equal(disabled.results.every((result) => result.scoreV2 === undefined), true);
    assert.equal(disabled.picks.every((entry) => entry.result.scoreV2 === undefined), true);
  });

  it("evaluates eligible weekly evidence as an optional Score V2 contract when enabled", async () => {
    const setup = await completeServerJob({
      sourceId: "toscane",
      websiteUrl: "https://www.toscane-boutique.fr/",
      categoryUrls: [TOSCANE_PANTALONS],
      families: [{ familyId: "offer-four", colors: 4 }],
    });
    await saveWeekly({
      store: setup.store,
      source: setup.source,
      registeredSourceId: "toscane",
      familyId: "offer-four",
      canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-offer-four-coul-1.htm",
      categoryKey: TOSCANE_CATEGORY,
      acquiredAt: WEEKLY_AT,
      popularity: [colourCardRank(TOSCANE_CATEGORY, WEEKLY_AT)],
    });
    await finalize(setup.service, setup.jobId, setup.claimToken, setup.claimed);
    const disabled = await withGate(undefined, () => readResults(setup.service, setup.jobId, new URLSearchParams({ sort: "score", level: "all" })));
    const enabled = await withGate("on", () => readResults(setup.service, setup.jobId, new URLSearchParams({ sort: "score", level: "all" })));
    assert.deepEqual(v1Signature(enabled), v1Signature(disabled));
    const reading = enabled.results[0]?.scoreV2;
    assert.ok(reading);
    assert.equal(reading.withheld, false);
    assert.equal(reading.scoreType, "OFFER_AND_PURCHASABILITY_SCORE");
    assert.equal(reading.profileId, "CSS-SNAP-AB-v1");
    assert.equal(reading.methodologyVersion, 1);
    assert.equal(reading.methodologyRevision, "M8.3A");
    assert.equal(reading.interpretationRevision, "M8.5A");
    assert.equal(reading.adapterRevision, "M8.4C");
    assert.equal(reading.assessmentCutoff, NOW);
    assert.equal(reading.familyEligibility.A01.eligible, true);
    assert.equal(reading.familyEligibility.B01.eligible, true);
    assert.equal(reading.familyScores.S_A != null, true);
    assert.equal(reading.familyScores.S_B != null, true);
    assert.equal(reading.evidenceQuality.coverage > 0, true);
    assert.equal(reading.historicalDepth, "snapshot");
    assert.equal(reading.currentFreshness.latestAcquiredAt, WEEKLY_AT);
    assert.equal(reading.globalNumericalRanking, null);
    assert.equal(enabled.results[0]?.score.scoreType, "BESTSELLER_SCORE");
  });

  it("returns a withheld Score V2 reading for V1-only products", async () => {
    const setup = await completeServerJob({
      sourceId: "toscane",
      websiteUrl: "https://www.toscane-boutique.fr/",
      categoryUrls: [TOSCANE_PANTALONS],
      families: [{ familyId: "v1-only", colors: 4 }],
    });
    await finalize(setup.service, setup.jobId, setup.claimToken, setup.claimed);
    const enabled = await withGate("on", () => readResults(setup.service, setup.jobId, new URLSearchParams({ level: "all" })));
    const reading = enabled.results[0]?.scoreV2;
    assert.ok(reading);
    assert.equal(reading.withheld, true);
    assert.equal(reading.published, null);
    assert.equal(reading.v1Fallback, true);
    assert.equal(reading.withholdingReasons.length > 0, true);
    assert.equal(enabled.results[0]?.score.score, 5);
  });

  it("publishes a ranked Commercial Signal Score for eligible product-card evidence", async () => {
    const setup = await completeServerJob({
      sourceId: "pamela-scott",
      websiteUrl: "https://www.pamelascott.com/",
      categoryUrls: [PAMELA_DRESSES],
      families: [
        {
          familyId: "ranked-1001",
          colors: 4,
          productUrl: "https://www.pamelascott.com/products/ranked-1001",
        },
      ],
    });
    await saveWeekly({
      store: setup.store,
      source: setup.source,
      registeredSourceId: "pamela-scott",
      familyId: "ranked-1001",
      canonicalUrl: "https://www.pamelascott.com/products/ranked-1001",
      categoryKey: PAMELA_CATEGORY,
      acquiredAt: WEEKLY_AT,
      popularity: [productCardRank(PAMELA_CATEGORY, WEEKLY_AT)],
      colorIds: ["Navy", "Black", "Ivory", "Red"],
    });
    await finalize(setup.service, setup.jobId, setup.claimToken, setup.claimed);
    const enabled = await withGate("on", () => readResults(setup.service, setup.jobId, new URLSearchParams({ level: "all" })));
    const reading = enabled.results[0]?.scoreV2;
    assert.ok(reading);
    assert.equal(reading.withheld, false);
    assert.equal(reading.scoreType, "COMMERCIAL_SIGNAL_SCORE");
    assert.equal(reading.interpretation, "ranked_commercial_signal");
    assert.equal(reading.profileId, "CSS-SNAP-AMA-v1");
    assert.equal(reading.familyEligibility.C08.eligible, true);
  });

  it("withholds Score V2 when weekly availability is unknown", async () => {
    const setup = await completeServerJob({
      sourceId: "toscane",
      websiteUrl: "https://www.toscane-boutique.fr/",
      categoryUrls: [TOSCANE_PANTALONS],
      families: [{ familyId: "unknown-stock", colors: 4 }],
    });
    const cycleKey = isoWeekCycleKey(WEEKLY_AT);
    await setup.store.saveWeeklyIndicator(
      buildWeeklyManifest({
        id: uuid(),
        sourceId: setup.source.id,
        registeredSourceId: "toscane",
        cycleKey,
        coverageStatus: "complete",
        categoryKeys: [TOSCANE_CATEGORY],
        createdAt: WEEKLY_AT,
        finalizedAt: WEEKLY_AT,
      }),
    );
    await setup.store.saveWeeklyIndicator(
      weeklyProductFromObserved({
        id: uuid(),
        sourceId: setup.source.id,
        registeredSourceId: "toscane",
        familyId: "unknown-stock",
        canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-unknown-stock-coul-1.htm",
        cycleKey,
        acquiredAt: WEEKLY_AT,
        categoryKeys: [TOSCANE_CATEGORY],
        coverageStatus: "complete",
        colorIds: ["c1", "c2", "c3", "c4"],
        priceAmount: "49.00",
        currency: "EUR",
        variantRows: null,
        variants: variants(8).map((variant) => ({ ...variant, state: "UNKNOWN" as const })),
        popularity: [colourCardRank(TOSCANE_CATEGORY, WEEKLY_AT)],
        prior: null,
        finalizedAt: WEEKLY_AT,
        createdAt: WEEKLY_AT,
      }),
    );
    await finalize(setup.service, setup.jobId, setup.claimToken, setup.claimed);
    const enabled = await withGate("on", () => readResults(setup.service, setup.jobId, new URLSearchParams({ level: "all" })));
    const reading = enabled.results[0]?.scoreV2;
    assert.ok(reading);
    assert.equal(reading.withheld, true);
    assert.equal(reading.published, null);
    assert.equal(reading.withholdingReasons.includes("AVAILABILITY_UNKNOWN") || reading.familyEligibility.B01.reasons.includes("AVAILABILITY_UNKNOWN"), true);
  });

  it("preserves stale historical acquisition timestamps and reports aged freshness", async () => {
    const setup = await completeServerJob({
      sourceId: "toscane",
      websiteUrl: "https://www.toscane-boutique.fr/",
      categoryUrls: [TOSCANE_PANTALONS],
      families: [{ familyId: "stale-four", colors: 4 }],
    });
    await saveWeekly({
      store: setup.store,
      source: setup.source,
      registeredSourceId: "toscane",
      familyId: "stale-four",
      canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-stale-four-coul-1.htm",
      categoryKey: TOSCANE_CATEGORY,
      acquiredAt: WEEKLY_AT,
      popularity: [colourCardRank(TOSCANE_CATEGORY, WEEKLY_AT)],
    });
    await finalize(setup.service, setup.jobId, setup.claimToken, setup.claimed);
    setup.clock.advance(Date.parse(STALE_NOW) - Date.parse(NOW));
    const enabled = await withGate("on", () => readResults(setup.service, setup.jobId, new URLSearchParams({ level: "all" })));
    const reading = enabled.results[0]?.scoreV2;
    assert.ok(reading);
    assert.equal(reading.assessmentCutoff, NOW);
    assert.equal(reading.currentFreshness.latestAcquiredAt, WEEKLY_AT);
    assert.equal((reading.currentFreshness.ageDays ?? 0) > 21, true);
    assert.equal(reading.currentFreshness.freshness, 0.2);
    assert.equal(reading.evaluationTimestamp, STALE_NOW);
  });

  it("keeps private Bonobo evidence inside the owning organization", async () => {
    const clock = createClock(NOW);
    const foundation = createFoundation({ clock, plans: { [ORG_A]: "full", [ORG_B]: "full" } });
    const source = await foundation.store.ensureSharedSource(sharedSource("https://www.bonoboplanet.com/", NOW));
    const monitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: {
        version: 1,
        name: "Bonobo private score",
        objective: "Find families with several distinct colors.",
        sources: [
          {
            sourceId: "bonobo",
            websiteUrl: "https://www.bonoboplanet.com/",
            selection: { mode: "categories", categoryUrls: [BONOBO_ROBES] },
          },
        ],
        criterion: { id: "distinctColorPatternCount", operator: "gte", minimum: 3 },
      },
    });
    const issued = await foundation.service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    const job = await foundation.service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    await foundation.service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: job.id,
      batchId: "batch-private",
      observations: [
        {
          sourceId: "bonobo",
          familyId: "3612528222200",
          productUrl: "https://www.bonoboplanet.com/robe-longue-36125282222001111.html",
          categoryUrl: BONOBO_ROBES,
          productName: "Robe",
          category: "Robes",
          priceAmount: "49.99",
          currency: "EUR",
          colorPatternIds: ["100", "200", "300", "400"],
          colorPatternNames: ["NOIR", "BLEU", "GRIS", "ROUGE"],
          distinctVariationCount: 4,
          thresholdMatch: false,
          sizes: ["36"],
          lengths: null,
          imageUrl: null,
          observedAt: WEEKLY_AT,
          variants: [{ colorId: "5260", optionId: "36", lengthId: null, state: "AVAILABLE" }],
        },
      ],
    });
    const ownerWeeklyAt = "2026-12-14T07:00:00.000Z";
    await saveWeekly({
      store: foundation.store,
      source,
      registeredSourceId: "bonobo",
      familyId: "3612528222200",
      canonicalUrl: "https://www.bonoboplanet.com/robe-longue-36125282222001111.html",
      categoryKey: BONOBO_CATEGORY,
      acquiredAt: ownerWeeklyAt,
      organizationId: ORG_A,
      popularity: null,
    });
    const finished = await foundation.service.finishMonitorCompanionCollection({
      token: issued.token,
      jobId: job.id,
      report: {
        outcome: "complete",
        categories: [
          {
            categoryUrl: BONOBO_ROBES,
            reason: null,
            pagesRead: 1,
            declaredListingCount: 1,
            enumeratedProductLinks: 1,
            naturalEnd: true,
            safetyBoundHit: false,
            accessDenied: false,
          },
        ],
      },
    });
    const owner = await withGate("on", () => readResults(foundation.service, finished.id, new URLSearchParams({ level: "all" })));
    assert.equal(owner.results[0]?.scoreV2?.scope, "private");
    assert.equal(owner.results[0]?.scoreV2?.withheld, true);
    assert.equal(JSON.stringify(owner).includes(ORG_B), false);
    const foreign = createMonitorService({
      store: foundation.store,
      now: clock.now,
      resolvePlan: async () => "full",
      requireOrganizationContext: async () => ({ organizationId: ORG_B, userId: USER_B }),
    });
    await assert.rejects(() => withGate("on", () => readResults(foreign, finished.id, new URLSearchParams({ level: "all" }))));
    const otherMonitor = await foreign.createMonitor({
      organizationId: ORG_B,
      userId: USER_B,
      configuration: {
        version: 1,
        name: "Bonobo other org",
        objective: "Find families with several distinct colors.",
        sources: [
          {
            sourceId: "bonobo",
            websiteUrl: "https://www.bonoboplanet.com/",
            selection: { mode: "categories", categoryUrls: [BONOBO_ROBES] },
          },
        ],
        criterion: { id: "distinctColorPatternCount", operator: "gte", minimum: 3 },
      },
    });
    const otherIssued = await foreign.issueMonitorCompanionCredential({ organizationId: ORG_B, userId: USER_B });
    const otherJob = await foreign.enqueueBrowserCompanionJob({ organizationId: ORG_B, monitorId: otherMonitor.id });
    await foreign.ingestMonitorCompanionBatch({
      token: otherIssued.token,
      jobId: otherJob.id,
      batchId: "batch-foreign",
      observations: [
        {
          sourceId: "bonobo",
          familyId: "3612528222200",
          productUrl: "https://www.bonoboplanet.com/robe-longue-36125282222001111.html",
          categoryUrl: BONOBO_ROBES,
          productName: "Robe",
          category: "Robes",
          priceAmount: "49.99",
          currency: "EUR",
          colorPatternIds: ["100", "200", "300", "400"],
          colorPatternNames: ["NOIR", "BLEU", "GRIS", "ROUGE"],
          distinctVariationCount: 4,
          thresholdMatch: false,
          sizes: ["36"],
          lengths: null,
          imageUrl: null,
          observedAt: WEEKLY_AT,
          variants: [{ colorId: "5260", optionId: "36", lengthId: null, state: "AVAILABLE" }],
        },
      ],
    });
    const otherFinished = await foreign.finishMonitorCompanionCollection({
      token: otherIssued.token,
      jobId: otherJob.id,
      report: {
        outcome: "complete",
        categories: [
          {
            categoryUrl: BONOBO_ROBES,
            reason: null,
            pagesRead: 1,
            declaredListingCount: 1,
            enumeratedProductLinks: 1,
            naturalEnd: true,
            safetyBoundHit: false,
            accessDenied: false,
          },
        ],
      },
    });
    const foreignPage = await withGate("on", () => readResults(foreign, otherFinished.id, new URLSearchParams({ level: "all" })));
    assert.equal(foreignPage.results[0]?.scoreV2?.scope, "private");
    assert.notEqual(foreignPage.results[0]?.scoreV2?.currentFreshness.latestAcquiredAt, ownerWeeklyAt);
    assert.equal(JSON.stringify(foreignPage).includes(ORG_A), false);
    assert.equal(JSON.stringify(foreignPage).includes(ownerWeeklyAt), false);
    const leaked = await foundation.store.listWeeklyProductIndicators(source.id, isoWeekCycleKey(ownerWeeklyAt), ORG_B);
    assert.equal(leaked.length, 0);
  });

  it("excludes weekly rows established after the execution cutoff", async () => {
    const setup = await completeServerJob({
      sourceId: "toscane",
      websiteUrl: "https://www.toscane-boutique.fr/",
      categoryUrls: [TOSCANE_PANTALONS],
      families: [{ familyId: "cutoff-four", colors: 4 }],
    });
    await finalize(setup.service, setup.jobId, setup.claimToken, setup.claimed);
    await saveWeekly({
      store: setup.store,
      source: setup.source,
      registeredSourceId: "toscane",
      familyId: "cutoff-four",
      canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-cutoff-four-coul-1.htm",
      categoryKey: TOSCANE_CATEGORY,
      acquiredAt: LATER,
      finalizedAt: LATER,
      popularity: [colourCardRank(TOSCANE_CATEGORY, LATER)],
    });
    const enabled = await withGate("on", () => readResults(setup.service, setup.jobId, new URLSearchParams({ level: "all" })));
    const reading = enabled.results[0]?.scoreV2;
    assert.ok(reading);
    assert.equal(reading.assessmentCutoff, NOW);
    assert.equal(reading.v1Fallback, true);
    assert.equal(reading.coverage.weeklyCyclesUsed.length, 0);
    assert.equal(reading.withheld, true);
  });

  it("fails closed when overlapping category rows are incompatible", async () => {
    const setup = await completeServerJob({
      sourceId: "toscane",
      websiteUrl: "https://www.toscane-boutique.fr/",
      categoryUrls: [TOSCANE_PANTALONS, TOSCANE_ROBES],
      families: [{ familyId: "overlap-four", colors: 4 }],
    });
    await saveWeekly({
      store: setup.store,
      source: setup.source,
      registeredSourceId: "toscane",
      familyId: "overlap-four",
      canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-overlap-four-coul-1.htm",
      categoryKey: TOSCANE_CATEGORY,
      acquiredAt: WEEKLY_AT,
      popularity: [colourCardRank(TOSCANE_CATEGORY, WEEKLY_AT)],
    });
    await saveWeekly({
      store: setup.store,
      source: setup.source,
      registeredSourceId: "toscane",
      familyId: "overlap-four",
      canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-overlap-four-coul-1.htm",
      categoryKey: TOSCANE_ROBES_KEY,
      acquiredAt: "2026-12-14T09:00:00.000Z",
      popularity: [colourCardRank(TOSCANE_ROBES_KEY, "2026-12-14T09:00:00.000Z")],
    });
    await finalize(setup.service, setup.jobId, setup.claimToken, setup.claimed);
    const enabled = await withGate("on", () => readResults(setup.service, setup.jobId, new URLSearchParams({ level: "all" })));
    const reading = enabled.results[0]?.scoreV2;
    assert.ok(reading);
    assert.equal(reading.withheld, true);
    assert.equal(reading.adapterReasons.includes("OVERLAPPING_CATEGORY_INCOMPATIBLE"), true);
    assert.equal(reading.globalNumericalRanking, null);
  });

  it("does not convert incompatible Score V2 profiles into a customer ranking", async () => {
    const offer = evaluateScoreV2({
      assessmentCutoff: NOW,
      evaluationTimestamp: NOW,
      scope: "public",
      organizationId: null,
      familyIdentity: "toscane:offer",
      lifecycleAbsence: false,
      cycles: [
        {
          cycleId: isoWeekCycleKey(WEEKLY_AT),
          acquiredAt: WEEKLY_AT,
          coverage: "complete",
          origin: "observed",
          colour: {
            authority: "source_color_or_variant_id",
            identities: ["c1", "c2", "c3", "c4"],
            complete: true,
            conflict: false,
            origin: "observed",
            acquiredAt: WEEKLY_AT,
          },
          availability: {
            variants: variants(8).map((variant) => ({ variantId: variant.optionId, state: variant.state })),
            universeEstablished: true,
            origin: "observed",
            acquiredAt: WEEKLY_AT,
          },
          ranking: {
            support: "supported",
            position: 8,
            denominator: 40,
            uniqueFamilyRank: false,
            granularity: "color_card",
            rankingRule: "ventes",
            categoryIdentity: TOSCANE_CATEGORY,
            pagesComplete: true,
            origin: "observed",
            acquiredAt: WEEKLY_AT,
          },
          price: { sellingPriceObserved: true, origin: "observed", acquiredAt: WEEKLY_AT },
        },
      ],
    });
    const ranked = evaluateScoreV2({
      assessmentCutoff: NOW,
      evaluationTimestamp: NOW,
      scope: "public",
      organizationId: null,
      familyIdentity: "pamela-scott:ranked",
      lifecycleAbsence: false,
      cycles: [
        {
          cycleId: isoWeekCycleKey(WEEKLY_AT),
          acquiredAt: WEEKLY_AT,
          coverage: "complete",
          origin: "observed",
          colour: {
            authority: "source_provided_colour_name",
            identities: ["Navy", "Black", "Ivory", "Red"],
            complete: true,
            conflict: false,
            origin: "observed",
            acquiredAt: WEEKLY_AT,
          },
          availability: {
            variants: variants(8).map((variant) => ({ variantId: variant.optionId, state: variant.state })),
            universeEstablished: true,
            origin: "observed",
            acquiredAt: WEEKLY_AT,
          },
          ranking: {
            support: "supported",
            position: 4,
            denominator: 80,
            uniqueFamilyRank: true,
            granularity: "product_card",
            rankingRule: "best-selling",
            categoryIdentity: PAMELA_CATEGORY,
            pagesComplete: true,
            origin: "observed",
            acquiredAt: WEEKLY_AT,
          },
          price: { sellingPriceObserved: true, origin: "observed", acquiredAt: WEEKLY_AT },
        },
      ],
    });
    assert.equal(offer.published?.scoreType, "OFFER_AND_PURCHASABILITY_SCORE");
    assert.equal(ranked.published?.scoreType, "COMMERCIAL_SIGNAL_SCORE");
    assert.equal(numericalScoreOrder(offer, ranked).allowed, false);

    const setup = await completeServerJob({
      sourceId: "toscane",
      websiteUrl: "https://www.toscane-boutique.fr/",
      categoryUrls: [TOSCANE_PANTALONS],
      families: [
        { familyId: "rank-a", colors: 4 },
        { familyId: "rank-b", colors: 2 },
      ],
    });
    await saveWeekly({
      store: setup.store,
      source: setup.source,
      registeredSourceId: "toscane",
      familyId: "rank-a",
      canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-rank-a-coul-1.htm",
      categoryKey: TOSCANE_CATEGORY,
      acquiredAt: WEEKLY_AT,
      popularity: [colourCardRank(TOSCANE_CATEGORY, WEEKLY_AT)],
    });
    await finalize(setup.service, setup.jobId, setup.claimToken, setup.claimed);
    const disabled = await withGate(undefined, () =>
      readResults(setup.service, setup.jobId, new URLSearchParams({ sort: "score", level: "all" })),
    );
    const enabled = await withGate("on", () =>
      readResults(setup.service, setup.jobId, new URLSearchParams({ sort: "score", level: "all" })),
    );
    assert.deepEqual(
      enabled.results.map((result) => result.observationId),
      disabled.results.map((result) => result.observationId),
    );
    assert.equal(enabled.results[0]?.score.score, 5);
    assert.equal(enabled.results[1]?.score.score, 3);
    await assert.rejects(() =>
      withGate("on", () => readResults(setup.service, setup.jobId, new URLSearchParams({ scoreType: "COMMERCIAL_SIGNAL_SCORE" }))),
    );
  });

  it("keeps pagination, sorting, and customer thresholds unchanged and avoids per-product weekly queries", async () => {
    const families = Array.from({ length: 26 }, (_, index) => ({
      familyId: `page-${String(index + 1).padStart(2, "0")}`,
      colors: index < 20 ? 4 : 2,
    }));
    const setup = await completeServerJob({
      sourceId: "toscane",
      websiteUrl: "https://www.toscane-boutique.fr/",
      categoryUrls: [TOSCANE_PANTALONS],
      families,
    });
    for (const [index, family] of families.entries()) {
      await saveWeekly({
        store: setup.store,
        source: setup.source,
        registeredSourceId: "toscane",
        familyId: family.familyId,
        canonicalUrl: `https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-${family.familyId}-coul-1.htm`,
        categoryKey: TOSCANE_CATEGORY,
        acquiredAt: WEEKLY_AT,
        popularity: [colourCardRank(TOSCANE_CATEGORY, WEEKLY_AT)],
        skipManifest: index > 0,
      });
    }
    await finalize(setup.service, setup.jobId, setup.claimToken, setup.claimed);

    const weeklyLists: string[] = [];
    const manifestGets: string[] = [];
    const originalList = setup.store.listWeeklyProductIndicators.bind(setup.store);
    const originalManifest = setup.store.getWeeklyManifest.bind(setup.store);
    setup.store.listWeeklyProductIndicators = async (sourceId, cycleKey, organizationId) => {
      weeklyLists.push(`${sourceId}:${cycleKey}:${organizationId ?? "public"}`);
      return originalList(sourceId, cycleKey, organizationId);
    };
    setup.store.getWeeklyManifest = async (sourceId, cycleKey, categoryKey, organizationId) => {
      manifestGets.push(`${sourceId}:${cycleKey}:${categoryKey ?? ""}:${organizationId ?? "public"}`);
      return originalManifest(sourceId, cycleKey, categoryKey, organizationId);
    };

    const disabledFirst = await withGate(undefined, () =>
      readResults(setup.service, setup.jobId, new URLSearchParams({ page: "1", sort: "score", level: "all" })),
    );
    const disabledSecond = await withGate(undefined, () =>
      readResults(setup.service, setup.jobId, new URLSearchParams({ page: "2", sort: "price_asc", level: "all" })),
    );
    const enabledFirst = await withGate("on", () =>
      readResults(setup.service, setup.jobId, new URLSearchParams({ page: "1", sort: "score", level: "all" })),
    );
    const enabledSecond = await withGate("on", () =>
      readResults(setup.service, setup.jobId, new URLSearchParams({ page: "2", sort: "price_asc", level: "all" })),
    );
    const exceptional = await withGate("on", () =>
      readResults(setup.service, setup.jobId, new URLSearchParams({ level: "exceptional" })),
    );

    assert.equal(disabledFirst.pageSize, 24);
    assert.equal(disabledFirst.total, 26);
    assert.equal(disabledFirst.results.length, 24);
    assert.equal(disabledSecond.results.length, 2);
    assert.deepEqual(v1Signature(enabledFirst), v1Signature(disabledFirst));
    assert.deepEqual(v1Signature(enabledSecond), v1Signature(disabledSecond));
    assert.equal(enabledFirst.results.every((result) => result.scoreV2 != null), true);
    assert.equal(exceptional.results.every((result) => result.score.score === 5), true);
    assert.equal(exceptional.total, 20);
    const cycles = weeklyCycleKeys(NOW);
    assert.equal(weeklyLists.length <= 3 * 4, true);
    assert.equal(manifestGets.length <= 3 * 4, true);
    assert.equal(weeklyLists.length < families.length, true);
    assert.equal(new Set(weeklyLists).size <= 3, true);
    void cycles;
  });

  it("withholds Score V2 for a whole-catalog execution whose category scope cannot be established", async () => {
    const clock = createClock(NOW);
    const foundation = createFoundation({ clock, plans: { [ORG_A]: "full", [ORG_B]: "full" } });
    const source = await foundation.store.ensureSharedSource(sharedSource("https://www.toscane-boutique.fr/", NOW));
    const monitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: {
        version: 1,
        name: "Toscane whole catalog",
        objective: "Find families with several distinct color patterns.",
        sources: [
          {
            sourceId: "toscane",
            websiteUrl: "https://www.toscane-boutique.fr/",
            selection: { mode: "whole_catalog" },
          },
        ],
        criterion: { id: "distinctColorPatternCount", operator: "gte", minimum: 3 },
      },
    });
    const queued = await foundation.service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    const claimed = await foundation.service.claimNextMonitorJob();
    await foundation.service.persistMonitorObservations({
      jobId: claimed!.job.id,
      claimToken: claimed!.job.claimToken!,
      observations: [
        observationDraft("catalog-four", 4, {
          productUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-catalog-four-coul-1.htm",
          observedAt: WEEKLY_AT,
        }),
      ],
    });
    await saveWeekly({
      store: foundation.store,
      source,
      registeredSourceId: "toscane",
      familyId: "catalog-four",
      canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-catalog-four-coul-1.htm",
      categoryKey: TOSCANE_CATEGORY,
      acquiredAt: WEEKLY_AT,
      popularity: [colourCardRank(TOSCANE_CATEGORY, WEEKLY_AT)],
    });
    await finalize(foundation.service, queued.id, claimed!.job.claimToken!, claimed!.job);
    const enabled = await withGate("on", () =>
      readResults(foundation.service, queued.id, new URLSearchParams({ level: "all" })),
    );
    const reading = enabled.results[0]?.scoreV2;
    assert.ok(reading);
    assert.equal(reading.withheld, true);
    assert.equal(reading.published, null);
    assert.equal(reading.adapterReasons.includes("WHOLE_CATALOG_SCOPE_UNESTABLISHED"), true);
    assert.equal(enabled.results[0]?.score.scoreType, "BESTSELLER_SCORE");
    assert.equal(enabled.results[0]?.commercial ?? null, null);
  });

  it("retrieves whole-catalog weekly evidence only from execution-attributable category scope", async () => {
    const clock = createClock(NOW);
    const foundation = createFoundation({ clock, plans: { [ORG_A]: "full", [ORG_B]: "full" } });
    const source = await foundation.store.ensureSharedSource(sharedSource("https://www.toscane-boutique.fr/", NOW));
    const monitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: {
        version: 1,
        name: "Toscane whole catalog scoped",
        objective: "Find families with several distinct color patterns.",
        sources: [
          {
            sourceId: "toscane",
            websiteUrl: "https://www.toscane-boutique.fr/",
            selection: { mode: "whole_catalog" },
          },
        ],
        criterion: { id: "distinctColorPatternCount", operator: "gte", minimum: 3 },
      },
    });
    const queued = await foundation.service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    const claimed = await foundation.service.claimNextMonitorJob();
    await foundation.service.persistMonitorObservations({
      jobId: claimed!.job.id,
      claimToken: claimed!.job.claimToken!,
      observations: [
        observationDraft("catalog-scoped", 4, {
          productUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-catalog-scoped-coul-1.htm",
          observedAt: WEEKLY_AT,
        }),
      ],
    });
    await foundation.store.heartbeat({
      jobId: claimed!.job.id,
      claimToken: claimed!.job.claimToken!,
      leaseSeconds: 120,
      progress: {
        ...claimed!.job.progress,
        categoryCoverageDiagnostics: [
          {
            categoryUrl: TOSCANE_PANTALONS,
            reason: "natural_end",
            pagesRead: 1,
            declaredListingCount: 1,
            enumeratedProductLinks: 1,
          },
        ],
      },
      sourceCoverage: null,
      executionCursor: {
        ...claimed!.job.executionCursor,
        sources: claimed!.job.executionCursor.sources.map((item) =>
          item.sourceId === "toscane"
            ? { ...item, familyCategories: { "catalog-scoped": [TOSCANE_CATEGORY] } }
            : item,
        ),
      },
    });
    await saveWeekly({
      store: foundation.store,
      source,
      registeredSourceId: "toscane",
      familyId: "catalog-scoped",
      canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-catalog-scoped-coul-1.htm",
      categoryKey: TOSCANE_CATEGORY,
      acquiredAt: WEEKLY_AT,
      popularity: [colourCardRank(TOSCANE_CATEGORY, WEEKLY_AT)],
    });
    await saveWeekly({
      store: foundation.store,
      source,
      registeredSourceId: "toscane",
      familyId: "foreign-robes",
      canonicalUrl: "https://www.toscane-boutique.fr/fr/robes/toscane/modele-p-foreign-robes-coul-1.htm",
      categoryKey: TOSCANE_ROBES_KEY,
      acquiredAt: WEEKLY_AT,
      popularity: [colourCardRank(TOSCANE_ROBES_KEY, WEEKLY_AT)],
    });
    const weeklyLists: string[] = [];
    const originalList = foundation.store.listWeeklyProductIndicators.bind(foundation.store);
    foundation.store.listWeeklyProductIndicators = async (sourceId, cycleKey, organizationId) => {
      weeklyLists.push(`${sourceId}:${cycleKey}:${organizationId ?? "public"}`);
      return originalList(sourceId, cycleKey, organizationId);
    };
    await finalize(foundation.service, queued.id, claimed!.job.claimToken!, claimed!.job);
    const enabled = await withGate("on", () =>
      readResults(foundation.service, queued.id, new URLSearchParams({ level: "all" })),
    );
    const reading = enabled.results[0]?.scoreV2;
    assert.ok(reading);
    assert.equal(reading.adapterReasons.includes("WHOLE_CATALOG_SCOPE_UNESTABLISHED"), false);
    assert.equal(reading.withheld, false);
    assert.equal(reading.scoreType, "OFFER_AND_PURCHASABILITY_SCORE");
    assert.equal(enabled.results[0]?.commercial ?? null, null);
    assert.equal(weeklyLists.length <= 3, true);
    assert.equal(weeklyLists.length < 10, true);
  });
});
