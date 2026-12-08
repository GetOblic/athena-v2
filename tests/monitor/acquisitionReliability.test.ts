import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { MonitorDashboard } from "../../components/monitor/MonitorDashboard";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { monitorCardFigures } from "../../lib/monitor/monitorDashboard";
import {
  retailerChecklist,
  retailerProgressSummary,
} from "../../lib/monitor/monitorNavigation";
import { presentMonitorProgress } from "../../lib/monitor/monitorWorkspaceModel";
import { getTenantMessages } from "../../lib/tenantI18n/getTenantMessages";
import { runAssignedCollection } from "../../prototype/monitor/chrome-companion/src/assignedCollection";
import {
  readRetailerDocument,
  retryAcquisition,
  timeoutWithinDeadline,
} from "../../prototype/monitor/chrome-companion/src/requestBounds";
import {
  planCollectionSupervision,
  type SupervisionRecord,
} from "../../prototype/monitor/chrome-companion/src/supervision";
import {
  BROWSER_COMPANION_COLLECTION_MS,
  BROWSER_COMPANION_FINALIZATION_GRACE_MS,
  BROWSER_COMPANION_WAITING_MS,
  browserCompanionAbsoluteCap,
} from "../../services/monitor/monitorAcquisition";
import { COMPANION_SEQUENTIAL_CONTRACT } from "../../services/monitor/monitorCompanionIngest";
import { ORGANIZATION_LANGUAGES } from "../../services/organizationLanguage";
import { createClock, createFoundation, ORG_A, USER_A } from "./helpers";

const ROOT = join(process.cwd());
const BONOBO = "https://www.bonoboplanet.com/robes-femme-sc_010800";
const BREAL = "https://www.breal.net/jeans-femme-sc_020100";
const PRODUCT = "https://www.bonoboplanet.com/robe-36125282222001111.html";

function listing(count: number, links: readonly string[]): string {
  const tiles = links
    .map((href) => `<div class="product-tile"><a href="${href}">Model</a></div>`)
    .join("");
  return `<div class="result-count">${count} produits</div><div class="product-grid">${tiles}</div>`;
}

function observation(sourceId: string, categoryUrl: string, familyId: string, productUrl: string, observedAt: string) {
  return {
    sourceId,
    familyId,
    productUrl,
    categoryUrl,
    productName: "Model",
    category: "Category",
    priceAmount: "49.99",
    currency: "EUR",
    colorPatternIds: ["100", "200", "300", "400"],
    colorPatternNames: ["NOIR", "BLEU", "GRIS", "ROUGE"],
    distinctVariationCount: 99,
    thresholdMatch: true,
    sizes: ["32"],
    lengths: [] as string[],
    imageUrl: null,
    observedAt,
  };
}

function complete(categoryUrl: string) {
  return { categoryUrl, pagesRead: 1, naturalEnd: true, safetyBoundHit: false, accessDenied: false };
}

function configuration(categories: Array<{ sourceId: string; websiteUrl: string; categoryUrls: string[] }>) {
  return {
    version: 1 as const,
    name: "tyest",
    objective: "Find families with several distinct colors.",
    sources: categories.map((source) => ({
      sourceId: source.sourceId,
      websiteUrl: source.websiteUrl,
      selection: { mode: "categories" as const, categoryUrls: source.categoryUrls },
    })),
    criterion: { id: "distinctColorPatternCount" as const, operator: "gte" as const, minimum: 4 },
  };
}

function supervision(patch: Partial<SupervisionRecord> = {}): SupervisionRecord {
  return {
    jobId: "job-1",
    sourceId: "bonobo",
    monitorId: "monitor-1",
    monitorName: "tyest",
    tabId: 7,
    generation: 1,
    contract: COMPANION_SEQUENTIAL_CONTRACT,
    startedAt: "2026-12-07T12:00:00.000Z",
    absoluteCapAt: "2026-12-07T14:00:00.000Z",
    lastProgressAt: "2026-12-07T12:05:00.000Z",
    phase: "collecting",
    finishAttempts: 0,
    ...patch,
  };
}

describe("acquisition request bounds", () => {
  it("times out a product fetch and keeps coverage partial", async () => {
    const started = Date.now();
    const result = await runAssignedCollection({
      categoryUrls: [BONOBO],
      retailerId: "bonoboplanet.com",
      timeouts: { listingMs: 1000, productMs: 40, sessionMs: 1000, batchMs: 1000 },
      fetchPage: (url) =>
        url === BONOBO
          ? Promise.resolve({ status: 200, html: listing(1, ["/robe-longue-36125282222001111.html"]), url })
          : new Promise(() => undefined),
      readProduct: () => ({ error: "unread" }),
      submitBatch: async () => undefined,
      shouldStop: async () => "continue",
    });
    assert.ok(Date.now() - started < 1000);
    assert.equal(result.completeCategoryCoverage, false);
    assert.equal(result.stop, "partial_sample");
    assert.equal(result.errors.some((error) => error.message === "REQUEST_TIMEOUT"), true);
  });

  it("keeps the accepted batch when the next request stalls", async () => {
    let submitted = 0;
    const started = Date.now();
    const result = await runAssignedCollection({
      categoryUrls: [BONOBO, BREAL],
      retailerId: "bonoboplanet.com",
      timeouts: { listingMs: 40, productMs: 1000, sessionMs: 1000, batchMs: 1000 },
      fetchPage: (url) => {
        if (url === BREAL) return new Promise(() => undefined);
        if (url === BONOBO) {
          return Promise.resolve({ status: 200, html: listing(1, ["/robe-longue-36125282222001111.html"]), url });
        }
        return Promise.resolve({ status: 200, html: "<html></html>", url });
      },
      readProduct: (_html, url) => ({
        observation: {
          familyId: "3612528222200",
          canonicalProductUrl: url,
          productName: "Dress",
          category: "Dresses",
          price: 10,
          currency: "EUR",
          colorIdentifiers: ["100"],
          colorNames: ["NOIR"],
          patternLabels: [],
          sizeOptions: [],
          lengthOptions: [],
          imageUrl: null,
          observedAt: "2026-12-07T12:00:00.000Z",
          retailer: "bonoboplanet.com",
          brand: null,
          distinctColorOrPatternCount: 4,
        },
      }),
      submitBatch: async () => {
        submitted += 1;
      },
      shouldStop: async () => "continue",
    });
    assert.ok(Date.now() - started < 1000);
    assert.equal(submitted, 1);
    assert.equal(result.families.length, 1);
    assert.equal(result.completeCategoryCoverage, false);
    assert.notEqual(result.stop, "completed_category");
  });

  it("retries a transient retailer document once and does not retry access denial", async () => {
    assert.equal(retryAcquisition({ attempt: 1, failure: "timeout", target: "retailer" }), "retry");
    assert.equal(retryAcquisition({ attempt: 3, failure: "timeout", target: "retailer" }), "fail");
    assert.equal(retryAcquisition({ attempt: 1, failure: "http", httpStatus: 403, target: "retailer" }), "fail");
    assert.equal(retryAcquisition({ attempt: 1, failure: "http", httpStatus: 503, target: "retailer" }), "fail");
    assert.equal(retryAcquisition({ attempt: 1, failure: "http", httpStatus: 502, target: "athena" }), "retry");
    let calls = 0;
    const page = await readRetailerDocument({
      url: PRODUCT,
      timeoutMs: 200,
      sleep: async () => undefined,
      fetchImpl: async () => {
        calls += 1;
        if (calls === 1) throw new TypeError("network down");
        return new Response("<html></html>", { status: 200 });
      },
    });
    assert.equal(calls, 2);
    assert.equal(page.status, 200);
    assert.equal(timeoutWithinDeadline(20_000, 5_000, 4_000), 1_000);
    assert.equal(timeoutWithinDeadline(20_000, 1_000, 2_000), 0);
  });
});

describe("collection supervision", () => {
  it("finalizes the open retailer when the content script is gone and ignores a closed popup", () => {
    const lost = planCollectionSupervision({
      record: supervision(),
      event: "tab-removed",
      tabId: 7,
      pingAlive: false,
      session: { jobId: "job-1", sourceId: "bonobo" },
    });
    assert.deepEqual(lost, { action: "finalize", jobId: "job-1", sourceId: "bonobo", outcome: "interrupted" });
    const popup = planCollectionSupervision({
      record: supervision(),
      event: "popup-closed",
      pingAlive: false,
      session: { jobId: "job-1", sourceId: "bonobo" },
    });
    assert.equal(popup.action, "ignore");
  });

  it("keeps a restarted worker from finalizing a live collection or a newer assignment", () => {
    const alive = planCollectionSupervision({
      record: supervision(),
      event: "wake",
      pingAlive: true,
      session: { jobId: "job-1", sourceId: "bonobo" },
    });
    assert.equal(alive.action, "ignore");
    const stale = planCollectionSupervision({
      record: supervision(),
      event: "wake",
      pingAlive: false,
      session: { jobId: "job-1", sourceId: "breal" },
    });
    assert.equal(stale.action, "ignore");
    const unavailable = planCollectionSupervision({
      record: supervision(),
      event: "wake",
      pingAlive: false,
      session: "unavailable",
    });
    assert.deepEqual(unavailable, { action: "retain", reason: "athena-unavailable" });
    const ended = planCollectionSupervision({
      record: supervision(),
      event: "document-changed",
      tabId: 7,
      pingAlive: false,
      session: "none",
    });
    assert.equal(ended.action, "settle-terminal");
    assert.equal(ended.action === "settle-terminal" ? ended.jobId : "", "job-1");
    assert.equal(ended.action === "settle-terminal" ? ended.sourceId : "", "bonobo");
    const background = readFileSync(join(ROOT, "prototype/monitor/chrome-companion/src/background.ts"), "utf8");
    assert.match(background, /alarms\.create/);
    assert.doesNotMatch(background, /setInterval/);
    assert.match(background, /storage\.local/);
  });
});

describe("deterministic multi-retailer outcomes", () => {
  it("retries an identical batch without a second accepted observation and repeats finish once", async () => {
    const clock = createClock("2026-12-07T12:00:00.000Z");
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: configuration([
        { sourceId: "bonobo", websiteUrl: "https://www.bonoboplanet.com/", categoryUrls: [BONOBO] },
        { sourceId: "breal", websiteUrl: "https://www.breal.net/", categoryUrls: [BREAL] },
      ]),
    });
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    const row = observation("bonobo", BONOBO, "3612528222200", PRODUCT, clock.now().toISOString());
    const first = await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: job.id,
      batchId: "batch-belt-01",
      observations: [row],
      contract: COMPANION_SEQUENTIAL_CONTRACT,
    });
    const retry = await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: job.id,
      batchId: "batch-belt-01",
      observations: [row],
      contract: COMPANION_SEQUENTIAL_CONTRACT,
    });
    assert.equal(first.inserted, 1);
    assert.equal(retry.duplicate, true);
    assert.equal(retry.inserted, 0);
    assert.equal((await store.listObservations(ORG_A, job.id)).length, 1);
    const finished = await service.finishMonitorCompanionCollection({
      token: issued.token,
      jobId: job.id,
      report: { outcome: "completed_category", categories: [complete(BONOBO)], contract: COMPANION_SEQUENTIAL_CONTRACT, sourceId: "bonobo" },
    });
    const repeated = await service.finishMonitorCompanionCollection({
      token: issued.token,
      jobId: job.id,
      report: { outcome: "interrupted", categories: [], contract: COMPANION_SEQUENTIAL_CONTRACT, sourceId: "bonobo" },
    });
    assert.equal(finished.status, "processing");
    assert.equal(finished.progress.currentSourceId, "breal");
    assert.equal(repeated.status, "processing");
    assert.equal(repeated.progress.currentSourceId, "breal");
    assert.equal(repeated.sourceCoverage.find((source) => source.sourceId === "bonobo")?.status, "completed");
    assert.equal((await store.listJobs({ organizationId: ORG_A, monitorId: monitor.id, limit: 10 })).length, 1);
  });

  it("gives a late collection its window and does not recover during that window", async () => {
    const clock = createClock("2026-12-07T12:00:00.000Z");
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: configuration([
        { sourceId: "bonobo", websiteUrl: "https://www.bonoboplanet.com/", categoryUrls: [BONOBO] },
        { sourceId: "breal", websiteUrl: "https://www.breal.net/", categoryUrls: [BREAL] },
      ]),
    });
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    clock.advance(BROWSER_COMPANION_WAITING_MS - 60_000);
    await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: job.id,
      batchId: "batch-late-01",
      observations: [observation("bonobo", BONOBO, "3612528222200", PRODUCT, clock.now().toISOString())],
      contract: COMPANION_SEQUENTIAL_CONTRACT,
    });
    const collecting = await store.getJob(ORG_A, job.id);
    const deadline = Date.parse(collecting?.executionDeadlineAt ?? "");
    const cap = browserCompanionAbsoluteCap(job.createdAt, 2);
    assert.ok(deadline - clock.now().getTime() >= BROWSER_COMPANION_COLLECTION_MS);
    assert.ok(deadline <= cap);
    clock.advance(60_000);
    assert.equal(await store.recoverExpired(), 0);
    assert.equal((await store.getJob(ORG_A, job.id))?.status, "processing");
  });

  it("completes both retailers on one job and advances the baseline", async () => {
    const clock = createClock("2026-12-07T12:00:00.000Z");
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: configuration([
        { sourceId: "bonobo", websiteUrl: "https://www.bonoboplanet.com/", categoryUrls: [BONOBO] },
        { sourceId: "breal", websiteUrl: "https://www.breal.net/", categoryUrls: [BREAL] },
      ]),
    });
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: job.id,
      batchId: "batch-bonobo-01",
      observations: [observation("bonobo", BONOBO, "3612528222200", PRODUCT, clock.now().toISOString())],
      contract: COMPANION_SEQUENTIAL_CONTRACT,
    });
    const afterBonobo = await service.finishMonitorCompanionCollection({
      token: issued.token,
      jobId: job.id,
      report: { outcome: "completed_category", categories: [complete(BONOBO)], contract: COMPANION_SEQUENTIAL_CONTRACT, sourceId: "bonobo" },
    });
    assert.equal(afterBonobo.status, "processing");
    assert.equal(afterBonobo.progress.currentSourceId, "breal");
    await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: job.id,
      batchId: "batch-breal-01",
      observations: [observation("breal", BREAL, "3612528222300", "https://www.breal.net/ceinture-36125282223001111.html", clock.now().toISOString())],
      contract: COMPANION_SEQUENTIAL_CONTRACT,
    });
    const completed = await service.finishMonitorCompanionCollection({
      token: issued.token,
      jobId: job.id,
      report: { outcome: "completed_category", categories: [complete(BREAL)], contract: COMPANION_SEQUENTIAL_CONTRACT, sourceId: "breal" },
    });
    assert.equal(completed.status, "completed");
    assert.equal((await store.listJobs({ organizationId: ORG_A, monitorId: monitor.id, limit: 10 })).length, 1);
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, job.id);
    const terminal = await service.readMonitorCompanionTerminal({ token: issued.token, jobId: job.id });
    assert.equal(terminal?.status, "completed");
    assert.equal(terminal?.acceptedTotal, 2);
    assert.equal(terminal?.jobId, job.id);
    assert.deepEqual(terminal?.analyzedRetailers, ["Bonobo", "Bréal"]);
  });

  it("keeps a partial first retailer from advancing the comprehensive baseline", async () => {
    const clock = createClock("2026-12-07T12:00:00.000Z");
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: configuration([
        { sourceId: "bonobo", websiteUrl: "https://www.bonoboplanet.com/", categoryUrls: [BONOBO] },
        { sourceId: "breal", websiteUrl: "https://www.breal.net/", categoryUrls: [BREAL] },
      ]),
    });
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: job.id,
      batchId: "batch-bonobo-01",
      observations: [observation("bonobo", BONOBO, "3612528222200", PRODUCT, clock.now().toISOString())],
      contract: COMPANION_SEQUENTIAL_CONTRACT,
    });
    const afterBonobo = await service.finishMonitorCompanionCollection({
      token: issued.token,
      jobId: job.id,
      report: { outcome: "partial_sample", categories: [], contract: COMPANION_SEQUENTIAL_CONTRACT, sourceId: "bonobo" },
    });
    assert.equal(afterBonobo.progress.currentSourceId, "breal");
    await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: job.id,
      batchId: "batch-breal-01",
      observations: [observation("breal", BREAL, "3612528222300", "https://www.breal.net/ceinture-36125282223001111.html", clock.now().toISOString())],
      contract: COMPANION_SEQUENTIAL_CONTRACT,
    });
    const finished = await service.finishMonitorCompanionCollection({
      token: issued.token,
      jobId: job.id,
      report: { outcome: "completed_category", categories: [complete(BREAL)], contract: COMPANION_SEQUENTIAL_CONTRACT, sourceId: "breal" },
    });
    assert.equal(finished.status, "partial");
    assert.equal((await store.listJobs({ organizationId: ORG_A, monitorId: monitor.id, limit: 10 })).length, 1);
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, null);
  });

  it("shows an unreached second retailer after recovery and keeps the accepted count", async () => {
    const clock = createClock("2026-12-07T12:00:00.000Z");
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: configuration([
        { sourceId: "bonobo", websiteUrl: "https://www.bonoboplanet.com/", categoryUrls: [BONOBO] },
        { sourceId: "breal", websiteUrl: "https://www.breal.net/", categoryUrls: [BREAL] },
      ]),
    });
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: job.id,
      batchId: "batch-bonobo-01",
      observations: [observation("bonobo", BONOBO, "3612528222200", PRODUCT, clock.now().toISOString())],
      contract: COMPANION_SEQUENTIAL_CONTRACT,
    });
    clock.advance(BROWSER_COMPANION_COLLECTION_MS + BROWSER_COMPANION_FINALIZATION_GRACE_MS + 1000);
    assert.equal(await store.recoverExpired(), 1);
    const recovered = await store.getJob(ORG_A, job.id);
    assert.equal(recovered?.status, "partial");
    assert.equal((await store.listObservations(ORG_A, job.id)).length, 1);
    const view = presentMonitorProgress(recovered!, clock.now());
    assert.equal(view.currentRetailer, null);
    assert.equal(view.terminal, true);
    assert.equal(view.familiesAnalyzed, 1);
    const checklist = retailerChecklist({
      status: view.status,
      terminal: view.terminal,
      acquisitionMode: "BROWSER_COMPANION",
      companionPhase: null,
      currentSourceId: view.currentSourceId,
      sources: view.sources,
    });
    assert.equal(checklist.every((item) => item.current === false), true);
    assert.equal(checklist.find((item) => item.sourceId === "bonobo")?.state, "interrupted");
    assert.equal(checklist.find((item) => item.sourceId === "breal")?.state, "not_reached");
    const summary = retailerProgressSummary(checklist);
    assert.equal(summary.processed, 1);
    assert.equal(summary.required, 2);
    assert.equal(summary.notReached, 1);
    const terminal = await service.readMonitorCompanionTerminal({ token: issued.token, jobId: job.id });
    assert.equal(terminal?.status, "partial");
    assert.equal(terminal?.acceptedTotal, 1);
    assert.equal(terminal?.monitorId, monitor.id);
    const html = renderToStaticMarkup(
      createElement(MonitorDashboard, {
        copy: getTenantMessages("en").monitor,
        loaded: true,
        metrics: null,
        cards: [
          {
            id: monitor.id,
            name: "tyest",
            capability: "Bestseller Intelligence",
            retailers: "Bonobo, Bréal",
            scope: "Dresses",
            status: "Partial",
            statusCode: "partial",
            lastAnalysis: null,
            modelsAnalyzed: 1,
            detectedOpportunities: 1,
            coverageLimited: true,
            collectedRetailers: ["Bonobo"],
            notReachedRetailers: ["Bréal"],
            acquisition: "companion",
          },
        ],
        onRun: () => undefined,
        onView: () => undefined,
        onEdit: () => undefined,
        onCreate: () => undefined,
        onOpenNetwork: () => undefined,
        onRequestSource: () => undefined,
      }),
    );
    assert.match(html, /Limited coverage/);
    assert.match(html, /Not a comprehensive analysis/);
    assert.match(html, /Collected: Bonobo/);
    assert.match(html, /Not reached: Bréal/);
    const figures = monitorCardFigures({
      monitorId: monitor.id,
      lastSuccessfulJobId: null,
      jobs: [
        {
          id: job.id,
          monitorId: monitor.id,
          status: "completed",
          createdAt: "2026-12-01T00:00:00.000Z",
          progress: { familiesAnalyzed: 40, sources: [] },
        },
        {
          id: "partial-job",
          monitorId: monitor.id,
          status: "partial",
          createdAt: "2026-12-07T00:00:00.000Z",
          progress: { familiesAnalyzed: 1, sources: view.sources },
        },
      ],
    });
    assert.equal(figures.modelsAnalyzed, 40);
    assert.equal(figures.comprehensive, true);
    const preserved = monitorCardFigures({
      monitorId: monitor.id,
      lastSuccessfulJobId: job.id,
      jobs: [
        {
          id: job.id,
          monitorId: monitor.id,
          status: "completed",
          createdAt: "2026-12-01T00:00:00.000Z",
          progress: { familiesAnalyzed: 40, sources: [] },
        },
        {
          id: "partial-job",
          monitorId: monitor.id,
          status: "partial",
          createdAt: "2026-12-07T00:00:00.000Z",
          progress: { familiesAnalyzed: 1, sources: view.sources },
        },
      ],
    });
    assert.equal(preserved.comprehensive, true);
    assert.equal(preserved.modelsAnalyzed, 40);
    assert.equal(preserved.limited, false);
  });
});

describe("new acquisition copy", () => {
  it("resolves the new strings in all six languages", () => {
    const paths = [
      ["tasks", "retailerCompleteCoverage"],
      ["tasks", "retailerInterrupted"],
      ["tasks", "retailerInterruptedLimited"],
      ["tasks", "retailerNotReached"],
      ["tasks", "retailerUnknown"],
      ["tasks", "retailerCurrentlyCollecting"],
      ["tasks", "coverageInterrupted"],
      ["tasks", "coverageNotReached"],
      ["intelligence", "limitedCoverage"],
      ["intelligence", "notComprehensiveAnalysis"],
      ["intelligence", "collectedRetailers"],
      ["intelligence", "notReachedRetailers"],
      ["actions", "cancel"],
    ] as const;
    for (const language of ORGANIZATION_LANGUAGES) {
      const monitor = getTenantMessages(language).monitor;
      for (const [group, key] of paths) {
        const section = monitor[group] as Record<string, string>;
        const value = section[key] ?? "";
        assert.equal(typeof value, "string", `${language} ${group}.${key}`);
        assert.equal(value.length > 0, true, `${language} ${group}.${key}`);
        assert.equal(value.includes("undefined"), false, `${language} ${key}`);
        assert.equal(/\{(?!count|retailers|processed|required)[a-z]+\}/.test(value), false, value);
      }
      assert.equal(monitor.actions.cancel.toLowerCase().includes("search"), false, language);
      assert.equal(monitor.actions.cancel.toLowerCase().includes("recherche"), false, language);
    }
    assert.equal(getTenantMessages("en").monitor.actions.cancel, "Cancel analysis");
    const manifest = JSON.parse(readFileSync(join(ROOT, "prototype/monitor/chrome-companion/manifest.json"), "utf8")) as { version: string; permissions: string[] };
    assert.equal(manifest.version, "0.4.0");
    assert.ok(manifest.permissions.includes("alarms"));
  });
});
