import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { FloatingIntelligenceTasks } from "../../components/monitor/FloatingIntelligenceTasks";
import { presentMonitorProgress } from "../../lib/monitor/monitorWorkspaceModel";
import { monitorCopyEn } from "../../lib/tenantI18n/monitorCopy";
import { en } from "../../lib/tenantI18n/messages/en";
import {
  BROWSER_COMPANION_COLLECTION_MS,
  BROWSER_COMPANION_FINALIZATION_GRACE_MS,
  BROWSER_COMPANION_WAITING_MS,
  browserCompanionAbsoluteCap,
  browserCompanionRetailerCount,
} from "../../services/monitor/monitorAcquisition";
import {
  COMPANION_SEQUENTIAL_CONTRACT,
  companionContinuation,
} from "../../services/monitor/monitorCompanionIngest";
import { companionFinishDisposition, companionServerStatus } from "../../prototype/monitor/chrome-companion/src/finalization";
import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import type { MonitorService } from "../../services/monitor/monitorService";
import { createClock, createFoundation, ORG_A, ORG_B, toscaneConfiguration, USER_A } from "./helpers";

const USER_B = "44444444-4444-4444-8444-444444444444";
const BREAL = "https://www.breal.net/jeans-femme-sc_020100";
const BREAL_DRESSES = "https://www.breal.net/robes-femme-sc_020200";
const BONOBO = "https://www.bonoboplanet.com/robes-femme-sc_010800";
const BONOBO_JEANS = "https://www.bonoboplanet.com/jeans-femme-sc_010300";
const CACHE = "https://www.cache-cache.fr/robes-femme-sc_030100";

function configuration(sources: Array<{ sourceId: string; websiteUrl: string; categoryUrls: string[] }>) {
  return {
    version: 1 as const,
    name: "Sequential retailers",
    objective: "Find families with several distinct colors.",
    sources: sources.map((source) => ({
      sourceId: source.sourceId,
      websiteUrl: source.websiteUrl,
      selection: { mode: "categories" as const, categoryUrls: source.categoryUrls },
    })),
    criterion: { id: "distinctColorPatternCount" as const, operator: "gte" as const, minimum: 4 },
  };
}

function threeRetailers() {
  return configuration([
    { sourceId: "breal", websiteUrl: "https://www.breal.net/", categoryUrls: [BREAL] },
    { sourceId: "bonobo", websiteUrl: "https://www.bonoboplanet.com/", categoryUrls: [BONOBO] },
    { sourceId: "cache-cache", websiteUrl: "https://www.cache-cache.fr/", categoryUrls: [CACHE] },
  ]);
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
  return { categoryUrl, pagesRead: 2, naturalEnd: true, safetyBoundHit: false, accessDenied: false };
}

async function ingest(
  service: MonitorService,
  token: string,
  jobId: string,
  batchId: string,
  rows: ReturnType<typeof observation>[],
  contract: unknown = COMPANION_SEQUENTIAL_CONTRACT,
) {
  return service.ingestMonitorCompanionBatch({
    token,
    jobId,
    batchId,
    observations: rows,
    contract,
  });
}

async function finish(
  service: MonitorService,
  token: string,
  jobId: string,
  sourceId: string,
  outcome: string,
  categories: unknown[],
  contract: unknown = COMPANION_SEQUENTIAL_CONTRACT,
) {
  return service.finishMonitorCompanionCollection({
    token,
    jobId,
    report: { outcome, categories, contract, sourceId },
  });
}

describe("sequential multi-retailer companion collection", () => {
  it("keeps a single retailer on the original contract and completes it once", async () => {
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" } });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: configuration([
        { sourceId: "bonobo", websiteUrl: "https://www.bonoboplanet.com/", categoryUrls: [BONOBO] },
      ]),
    });
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    const assignment = await service.readMonitorCompanionAssignment(issued.token);
    assert.equal(assignment.contract, "m36");
    assert.equal(assignment.sourceId, "bonobo");
    assert.deepEqual(assignment.categoryUrls, [BONOBO]);
    assert.equal(assignment.requiredRetailers, 1);
    await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: job.id,
      batchId: "batch-single-01",
      observations: [observation("bonobo", BONOBO, "3612528222200", "https://www.bonoboplanet.com/robe-36125282222001111.html", "2026-11-24T12:00:00.000Z")],
    });
    const completed = await service.finishMonitorCompanionCollection({
      token: issued.token,
      jobId: job.id,
      report: { outcome: "completed_category", categories: [complete(BONOBO)] },
    });
    assert.equal(completed.status, "completed");
    assert.equal(completed.progress.coverageClass, "completed_category");
    assert.equal(companionContinuation(completed).kind, "execution_complete");
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, job.id);
  });

  it("collects three retailers in order and finalizes only after the last one", async () => {
    const clock = createClock();
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: threeRetailers(),
    });
    const prior = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: configuration([
        { sourceId: "bonobo", websiteUrl: "https://www.bonoboplanet.com/", categoryUrls: [BONOBO] },
      ]),
    });
    const priorJob = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: prior.id });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: priorJob.id,
      batchId: "batch-prior-01",
      observations: [observation("bonobo", BONOBO, "3612528222200", "https://www.bonoboplanet.com/robe-36125282222001111.html", clock.now().toISOString())],
    });
    await service.finishMonitorCompanionCollection({
      token: issued.token,
      jobId: priorJob.id,
      report: { outcome: "completed_category", categories: [complete(BONOBO)] },
    });
    const baselineAt = (await store.getMonitor(ORG_A, prior.id))?.lastSuccessfulAt;

    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const first = await service.readMonitorCompanionAssignment(issued.token);
    assert.equal(first.contract, COMPANION_SEQUENTIAL_CONTRACT);
    assert.equal(first.sourceId, "breal");
    assert.deepEqual(first.categoryUrls, [BREAL]);
    assert.equal(first.completedRetailers, 0);
    assert.equal(first.requiredRetailers, 3);
    assert.equal(JSON.stringify(first).includes("criterion"), false);

    await assert.rejects(
      () =>
        service.finishMonitorCompanionCollection({
          token: issued.token,
          jobId: job.id,
          report: { outcome: "completed_category", categories: [complete(BREAL), complete(BONOBO), complete(CACHE)] },
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "COMPANION_UPDATE_REQUIRED",
    );
    assert.equal((await store.getJob(ORG_A, job.id))?.status, "processing");
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, null);

    await assert.rejects(
      () =>
        ingest(service, issued.token, job.id, "batch-old-01", [
          observation("breal", BREAL, "3612528222300", "https://www.breal.net/jean-36125282223001111.html", clock.now().toISOString()),
        ], "m36"),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "COMPANION_UPDATE_REQUIRED",
    );
    assert.equal((await store.listObservations(ORG_A, job.id)).length, 0);

    const brealObservation = observation(
      "breal",
      BREAL,
      "3612528222300",
      "https://www.breal.net/jean-36125282223001111.html",
      clock.now().toISOString(),
    );
    const inserted = await ingest(service, issued.token, job.id, "batch-breal-01", [brealObservation]);
    assert.equal(inserted.inserted, 1);
    const repeated = await ingest(service, issued.token, job.id, "batch-breal-02", [brealObservation]);
    assert.equal(repeated.inserted, 0);
    assert.equal((await store.listObservations(ORG_A, job.id)).length, 1);
    const collecting = await store.getJob(ORG_A, job.id);
    assert.equal(collecting?.status, "processing");
    assert.equal(collecting?.sourceCoverage.find((source) => source.sourceId === "breal")?.status, "extracting");
    assert.equal(collecting?.sourceCoverage.find((source) => source.sourceId === "bonobo")?.status, "pending");
    assert.notEqual(collecting?.sourceCoverage.find((source) => source.sourceId === "breal")?.discoveryStatus, "completed");

    const afterBreal = await finish(service, issued.token, job.id, "breal", "completed_category", [complete(BREAL)]);
    assert.equal(afterBreal.status, "processing");
    assert.equal(afterBreal.progress.companionPhase, "awaiting");
    assert.equal(afterBreal.progress.currentSourceId, "bonobo");
    assert.equal(afterBreal.sourceCoverage.find((source) => source.sourceId === "breal")?.status, "completed");
    assert.equal(companionContinuation(afterBreal).kind, "next_retailer");
    assert.equal(companionContinuation(afterBreal).sourceId, "bonobo");
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, null);
    assert.equal((await store.getMonitor(ORG_A, prior.id))?.lastSuccessfulJobId, priorJob.id);
    assert.equal((await store.getMonitor(ORG_A, prior.id))?.lastSuccessfulAt, baselineAt);

    const refreshed = await service.readMonitorCompanionAssignment(issued.token);
    assert.equal(refreshed.sourceId, "bonobo");
    assert.deepEqual(refreshed.categoryUrls, [BONOBO]);
    assert.equal(refreshed.completedRetailers, 1);
    const reconnected = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    const again = await service.readMonitorCompanionAssignment(reconnected.token);
    assert.equal(again.sourceId, "bonobo");
    assert.equal(again.jobId, job.id);

    const duplicate = await finish(service, reconnected.token, job.id, "breal", "interrupted", []);
    assert.equal(duplicate.status, "processing");
    assert.equal(duplicate.progress.currentSourceId, "bonobo");
    assert.equal(duplicate.sourceCoverage.find((source) => source.sourceId === "breal")?.status, "completed");
    assert.equal((await store.listObservations(ORG_A, job.id)).length, 1);

    await assert.rejects(
      () =>
        ingest(service, reconnected.token, job.id, "batch-stale-01", [
          observation("breal", BREAL, "3612528222310", "https://www.breal.net/jean-36125282223101111.html", clock.now().toISOString()),
        ]),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "STALE_ASSIGNMENT",
    );
    await assert.rejects(
      () =>
        ingest(service, reconnected.token, job.id, "batch-wrong-01", [
          observation("cache-cache", CACHE, "3612528222400", "https://www.cache-cache.fr/robe-36125282224001111.html", clock.now().toISOString()),
        ]),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "WRONG_RETAILER",
    );
    await assert.rejects(
      () => finish(service, reconnected.token, job.id, "cache-cache", "completed_category", [complete(CACHE)]),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "WRONG_RETAILER",
    );
    assert.equal((await store.listObservations(ORG_A, job.id)).length, 1);

    await ingest(service, reconnected.token, job.id, "batch-bonobo-01", [
      observation("bonobo", BONOBO, "3612528222200", "https://www.bonoboplanet.com/robe-36125282222001111.html", clock.now().toISOString()),
    ]);
    const afterBonobo = await finish(service, reconnected.token, job.id, "bonobo", "completed_category", [complete(BONOBO)]);
    assert.equal(afterBonobo.status, "processing");
    assert.equal(afterBonobo.progress.currentSourceId, "cache-cache");
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, null);

    await ingest(service, reconnected.token, job.id, "batch-cache-01", [
      observation("cache-cache", CACHE, "3612528222400", "https://www.cache-cache.fr/robe-36125282224001111.html", clock.now().toISOString()),
    ]);
    const completed = await finish(service, reconnected.token, job.id, "cache-cache", "completed_category", [complete(CACHE)]);
    assert.equal(completed.status, "completed");
    assert.equal(completed.progress.coverageClass, "completed_category");
    assert.equal(companionContinuation(completed).kind, "execution_complete");
    assert.equal(completed.sourceCoverage.every((source) => source.status === "completed"), true);
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, job.id);
    const observations = await store.listObservations(ORG_A, job.id);
    assert.deepEqual(observations.map((row) => row.sourceId).sort(), ["bonobo", "breal", "cache-cache"]);
    assert.equal((await store.getMonitor(ORG_A, prior.id))?.lastSuccessfulJobId, priorJob.id);
    assert.equal((await store.getMonitor(ORG_A, prior.id))?.lastSuccessfulAt, baselineAt);
  });

  it("requires every selected category and does not promote a partial retailer", async () => {
    const clock = createClock();
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: configuration([
        { sourceId: "breal", websiteUrl: "https://www.breal.net/", categoryUrls: [BREAL, BREAL_DRESSES] },
        { sourceId: "bonobo", websiteUrl: "https://www.bonoboplanet.com/", categoryUrls: [BONOBO, BONOBO_JEANS] },
      ]),
    });
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    await ingest(service, issued.token, job.id, "batch-two-cat-01", [
      observation("breal", BREAL, "3612528222300", "https://www.breal.net/jean-36125282223001111.html", clock.now().toISOString()),
      observation("breal", BREAL_DRESSES, "3612528222320", "https://www.breal.net/robe-36125282223201111.html", clock.now().toISOString()),
    ]);
    const partialRetailer = await finish(service, issued.token, job.id, "breal", "completed_category", [complete(BREAL)]);
    assert.equal(partialRetailer.status, "processing");
    assert.equal(partialRetailer.sourceCoverage.find((source) => source.sourceId === "breal")?.status, "partial");
    assert.equal(partialRetailer.sourceCoverage.find((source) => source.sourceId === "breal")?.discoveryStatus, "partial");
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, null);
    await ingest(service, issued.token, job.id, "batch-two-cat-02", [
      observation("bonobo", BONOBO, "3612528222200", "https://www.bonoboplanet.com/robe-36125282222001111.html", clock.now().toISOString()),
      observation("bonobo", BONOBO_JEANS, "3612528222210", "https://www.bonoboplanet.com/jean-36125282222101111.html", clock.now().toISOString()),
    ]);
    const limited = await finish(service, issued.token, job.id, "bonobo", "completed_category", [complete(BONOBO), complete(BONOBO_JEANS)]);
    assert.equal(limited.status, "partial");
    assert.equal(limited.progress.coverageClass, "partial_sample");
    assert.equal(companionContinuation(limited).kind, "execution_limited");
    assert.equal((await store.listObservations(ORG_A, job.id)).length, 4);
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, null);
  });

  it("continues after a retailer failure, preserves observations, and does not move the baseline", async () => {
    const clock = createClock();
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const baselineMonitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: configuration([
        { sourceId: "cache-cache", websiteUrl: "https://www.cache-cache.fr/", categoryUrls: [CACHE] },
      ]),
    });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    const baselineJob = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: baselineMonitor.id });
    await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: baselineJob.id,
      batchId: "batch-base-cache",
      observations: [observation("cache-cache", CACHE, "3612528222400", "https://www.cache-cache.fr/robe-36125282224001111.html", clock.now().toISOString())],
    });
    await service.finishMonitorCompanionCollection({
      token: issued.token,
      jobId: baselineJob.id,
      report: { outcome: "completed_category", categories: [complete(CACHE)] },
    });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: configuration([
        { sourceId: "breal", websiteUrl: "https://www.breal.net/", categoryUrls: [BREAL] },
        { sourceId: "bonobo", websiteUrl: "https://www.bonoboplanet.com/", categoryUrls: [BONOBO] },
      ]),
    });
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    await ingest(service, issued.token, job.id, "batch-fail-01", [
      observation("breal", BREAL, "3612528222300", "https://www.breal.net/jean-36125282223001111.html", clock.now().toISOString()),
    ]);
    const failed = await finish(service, issued.token, job.id, "breal", "access_denied", []);
    assert.equal(failed.status, "processing");
    assert.equal(failed.sourceCoverage.find((source) => source.sourceId === "breal")?.status, "blocked");
    assert.equal(failed.progress.currentSourceId, "bonobo");
    await ingest(service, issued.token, job.id, "batch-fail-02", [
      observation("bonobo", BONOBO, "3612528222200", "https://www.bonoboplanet.com/robe-36125282222001111.html", clock.now().toISOString()),
    ]);
    const finished = await finish(service, issued.token, job.id, "bonobo", "completed_category", [complete(BONOBO)]);
    assert.equal(finished.status, "partial");
    assert.notEqual(finished.progress.coverageClass, "completed_category");
    assert.equal((await store.listObservations(ORG_A, job.id)).map((row) => row.sourceId).sort().join(","), "bonobo,breal");
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, null);
    assert.equal((await store.getMonitor(ORG_A, baselineMonitor.id))?.lastSuccessfulJobId, baselineJob.id);
  });

  it("cancels between retailers without collecting the completed retailer again", async () => {
    const clock = createClock();
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: threeRetailers(),
    });
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    await ingest(service, issued.token, job.id, "batch-cancel-01", [
      observation("breal", BREAL, "3612528222300", "https://www.breal.net/jean-36125282223001111.html", clock.now().toISOString()),
    ]);
    await finish(service, issued.token, job.id, "breal", "completed_category", [complete(BREAL)]);
    await service.requestMonitorCancellation({ organizationId: ORG_A, jobId: job.id });
    const cancelled = await finish(service, issued.token, job.id, "bonobo", "completed_category", [complete(BONOBO)]);
    assert.equal(cancelled.status, "cancelled");
    assert.equal(cancelled.progress.coverageClass, "interrupted");
    assert.equal(cancelled.sourceCoverage.find((source) => source.sourceId === "breal")?.status, "completed");
    assert.equal(cancelled.sourceCoverage.find((source) => source.sourceId === "bonobo")?.status, "cancelled");
    assert.equal(cancelled.sourceCoverage.find((source) => source.sourceId === "cache-cache")?.status, "cancelled");
    assert.equal((await store.listObservations(ORG_A, job.id)).length, 1);
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, null);
    assert.equal(companionContinuation(cancelled).kind, "execution_stopped");
  });

  it("recovers an abandoned execution without recollecting a finished retailer or moving the baseline", async () => {
    const clock = createClock();
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: configuration([
        { sourceId: "breal", websiteUrl: "https://www.breal.net/", categoryUrls: [BREAL] },
        { sourceId: "bonobo", websiteUrl: "https://www.bonoboplanet.com/", categoryUrls: [BONOBO] },
      ]),
    });
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    await ingest(service, issued.token, job.id, "batch-abandon-01", [
      observation("breal", BREAL, "3612528222300", "https://www.breal.net/jean-36125282223001111.html", clock.now().toISOString()),
    ]);
    const advanced = await finish(service, issued.token, job.id, "breal", "completed_category", [complete(BREAL)]);
    assert.equal(advanced.progress.currentSourceId, "bonobo");
    const deadline = Date.parse(advanced.executionDeadlineAt ?? "");
    clock.advance(deadline - clock.now().getTime() + 1000);
    await service.recoverMonitorJobs();
    const recovered = await store.getJob(ORG_A, job.id);
    assert.equal(recovered?.status, "partial");
    assert.equal(recovered?.progress.coverageClass, "partial_sample");
    assert.equal(recovered?.sourceCoverage.find((source) => source.sourceId === "breal")?.status, "completed");
    assert.notEqual(recovered?.sourceCoverage.find((source) => source.sourceId === "bonobo")?.status, "completed");
    assert.equal((await store.listObservations(ORG_A, job.id)).length, 1);
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, null);
    await assert.rejects(
      () => service.readMonitorCompanionAssignment(issued.token),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "NOT_FOUND",
    );
  });

  it("extends the deadline per retailer and still stops at the snapshot cap", async () => {
    const clock = createClock();
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    assert.equal(browserCompanionRetailerCount(1), 1);
    const createdAt = clock.now().toISOString();
    const singleCap = browserCompanionAbsoluteCap(createdAt, 1);
    const multiCap = browserCompanionAbsoluteCap(createdAt, 2);
    assert.equal(
      multiCap - Date.parse(createdAt),
      2 * (BROWSER_COMPANION_WAITING_MS + BROWSER_COMPANION_COLLECTION_MS + BROWSER_COMPANION_FINALIZATION_GRACE_MS),
    );
    assert.ok(multiCap > singleCap);
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: configuration([
        { sourceId: "breal", websiteUrl: "https://www.breal.net/", categoryUrls: [BREAL] },
        { sourceId: "bonobo", websiteUrl: "https://www.bonoboplanet.com/", categoryUrls: [BONOBO] },
      ]),
    });
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    clock.advance(20 * 60 * 1000);
    await ingest(service, issued.token, job.id, "batch-deadline-01", [
      observation("breal", BREAL, "3612528222300", "https://www.breal.net/jean-36125282223001111.html", clock.now().toISOString()),
    ]);
    const collecting = await store.getJob(ORG_A, job.id);
    const collectionDeadline = Date.parse(collecting?.executionDeadlineAt ?? "");
    clock.advance(20 * 60 * 1000);
    assert.ok(clock.now().getTime() < collectionDeadline);
    const advanced = await finish(service, issued.token, job.id, "breal", "completed_category", [complete(BREAL)]);
    const nextDeadline = Date.parse(advanced.executionDeadlineAt ?? "");
    assert.ok(nextDeadline > singleCap);
    assert.ok(nextDeadline <= multiCap);
    assert.equal(advanced.status, "processing");
    clock.advance(5 * 60 * 1000);
    await ingest(service, issued.token, job.id, "batch-deadline-02", [
      observation("bonobo", BONOBO, "3612528222200", "https://www.bonoboplanet.com/robe-36125282222001111.html", clock.now().toISOString()),
    ]);
    const second = await store.getJob(ORG_A, job.id);
    const secondDeadline = second?.executionDeadlineAt;
    await ingest(service, issued.token, job.id, "batch-deadline-03", [
      observation("bonobo", BONOBO, "3612528222210", "https://www.bonoboplanet.com/jean-36125282222101111.html", clock.now().toISOString()),
    ]);
    assert.equal((await store.getJob(ORG_A, job.id))?.executionDeadlineAt, secondDeadline);
    assert.ok(Date.parse(secondDeadline ?? "") <= multiCap);
    clock.advance(BROWSER_COMPANION_WAITING_MS + BROWSER_COMPANION_COLLECTION_MS + BROWSER_COMPANION_FINALIZATION_GRACE_MS);
    await service.recoverMonitorJobs();
    const expired = await store.getJob(ORG_A, job.id);
    assert.equal(expired?.status, "partial");
    assert.notEqual(expired?.progress.coverageClass, "completed_category");
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, null);
  });

  it("rejects another organization and a free account", async () => {
    const { service } = createFoundation({ plans: { [ORG_A]: "full", [ORG_B]: "free" } });
    await assert.rejects(
      () => service.issueMonitorCompanionCredential({ organizationId: ORG_B, userId: USER_B }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ENTITLEMENT_REQUIRED",
    );
    await assert.rejects(
      () => service.enqueueBrowserCompanionJob({ organizationId: ORG_B, monitorId: "00000000-0000-4000-8000-000000000001" }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ENTITLEMENT_REQUIRED",
    );
    const allowed = createFoundation({ plans: { [ORG_A]: "full", [ORG_B]: "full" } });
    const monitor = await allowed.service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: threeRetailers(),
    });
    const job = await allowed.service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const foreign = await allowed.service.issueMonitorCompanionCredential({ organizationId: ORG_B, userId: USER_B });
    await assert.rejects(
      () =>
        ingest(allowed.service, foreign.token, job.id, "batch-cross-01", [
          observation("breal", BREAL, "3612528222300", "https://www.breal.net/jean-36125282223001111.html", "2026-11-24T12:00:00.000Z"),
        ]),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "CROSS_ORGANIZATION",
    );
  });

  it("still claims Toscane on the server and refuses an older finish as completion", async () => {
    const { service } = createFoundation({ plans: { [ORG_A]: "full" } });
    const toscane = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration(),
    });
    await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: toscane.id });
    const claimed = await service.claimNextMonitorJob();
    assert.equal(claimed?.disposition, "claimed");
    assert.notEqual(claimed?.job.progress.acquisitionMode, "BROWSER_COMPANION");
    assert.equal(
      companionFinishDisposition({ ok: false, error: { code: "COMPANION_UPDATE_REQUIRED" } }),
      "rejected",
    );
    assert.equal(
      companionServerStatus({
        ok: true,
        job: { status: "processing" },
        continuation: { kind: "next_retailer", categoryUrls: [BONOBO], retailer: "Bonobo" },
      }),
      "next_retailer",
    );
    assert.equal(
      companionServerStatus({
        ok: true,
        job: { status: "completed" },
        continuation: { kind: "execution_complete", categoryUrls: [], retailer: null },
      }),
      "completed",
    );
  });

  it("shows retailer coverage on the floating task without a product percentage", () => {
    const html = renderToStaticMarkup(
      createElement(FloatingIntelligenceTasks, {
        copy: en.monitor,
        companionConnected: true,
        onCancel: () => undefined,
        onConnect: () => undefined,
        onView: () => undefined,
        onDismiss: () => undefined,
        tasks: [
          {
            id: "job-sequence",
            monitorId: "monitor-1",
            monitorName: "Sequential",
            capability: "Bestseller Intelligence",
            retailer: "Bonobo",
            active: true,
            cancellationRequested: false,
            progress: {
              jobId: "job-sequence",
              monitorId: "monitor-1",
              status: "processing",
              terminal: false,
              catalogComplete: false,
              elapsedSeconds: 12,
              currentSourceId: "bonobo",
              currentRetailer: "Bonobo",
              phase: "extract",
              categories: ["Robes"],
              wholeCatalog: false,
              familiesDiscovered: 4,
              familiesAnalyzed: 4,
              familiesMatching: 2,
              familiesExtracted: 4,
              familiesReused: 0,
              familiesFailed: 0,
              acquisitionMode: "BROWSER_COMPANION",
              coverageClass: null,
              companionPhase: "awaiting",
              sources: [
                { sourceId: "breal", retailer: "Bréal", status: "completed", familiesDiscovered: 2, familiesAnalyzed: 2, familiesMatching: 1, familiesExtracted: 2, familiesReused: 0, familiesFailed: 0 },
                { sourceId: "bonobo", retailer: "Bonobo", status: "pending", familiesDiscovered: 0, familiesAnalyzed: 0, familiesMatching: 0, familiesExtracted: 0, familiesReused: 0, familiesFailed: 0 },
                { sourceId: "cache-cache", retailer: "Cache Cache", status: "pending", familiesDiscovered: 0, familiesAnalyzed: 0, familiesMatching: 0, familiesExtracted: 0, familiesReused: 0, familiesFailed: 0 },
              ],
            },
            sources: [
              { sourceId: "breal", websiteUrl: "https://www.breal.net/", selection: { mode: "categories", categoryUrls: [BREAL] } },
              { sourceId: "bonobo", websiteUrl: "https://www.bonoboplanet.com/", selection: { mode: "categories", categoryUrls: [BONOBO] } },
              { sourceId: "cache-cache", websiteUrl: "https://www.cache-cache.fr/", selection: { mode: "categories", categoryUrls: [CACHE] } },
            ],
          },
        ],
      }),
    );
    assert.match(html, /data-retailer-checklist/);
    assert.match(html, /1 of 3 retailers/);
    assert.match(html, /data-retailer-state="completed"/);
    assert.match(html, /data-retailer-state="interaction_required"/);
    assert.match(html, /data-retailer-state="awaiting"/);
    assert.match(html, /data-retailer-current="true"/);
    assert.match(html, /Athena is continuing with Bonobo/);
    assert.equal(html.match(/data-primary-retailer-action/g)?.length ?? 0, 0);
    assert.doesNotMatch(html, new RegExp(BREAL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.doesNotMatch(html, /%|familiesMatching|threshold|estimated/i);
    assert.equal(monitorCopyEn.tasks.retailersProgress.includes("{completed}"), true);
    assert.match(html, /max-w-md/);
  });

  it("keeps the 52-minute retailer slot and the 156-minute three-retailer cap", async () => {
    const clock = createClock();
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const slot =
      BROWSER_COMPANION_WAITING_MS + BROWSER_COMPANION_COLLECTION_MS + BROWSER_COMPANION_FINALIZATION_GRACE_MS;
    assert.equal(slot, 52 * 60 * 1000);
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: threeRetailers(),
    });
    const first = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    assert.equal(browserCompanionAbsoluteCap(first.createdAt, 1) - Date.parse(first.createdAt), slot);
    assert.equal(browserCompanionAbsoluteCap(first.createdAt, 3) - Date.parse(first.createdAt), 3 * slot);
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    assert.equal((await service.readMonitorCompanionAssignment(issued.token)).contract, "m38j");
    const cap = browserCompanionAbsoluteCap(first.createdAt, 3);
    await ingest(service, issued.token, first.id, "batch-cap-01", [
      observation("breal", BREAL, "3612528222300", "https://www.breal.net/jean-36125282223001111.html", clock.now().toISOString()),
    ]);
    const afterBreal = await finish(service, issued.token, first.id, "breal", "completed_category", [complete(BREAL)]);
    assert.ok(Date.parse(afterBreal.executionDeadlineAt ?? "") <= cap);
    const heldDeadline = afterBreal.executionDeadlineAt;
    const duplicate = await finish(service, issued.token, first.id, "breal", "interrupted", []);
    assert.equal(duplicate.status, "processing");
    assert.equal(duplicate.executionDeadlineAt, heldDeadline);
    assert.equal(duplicate.progress.currentSourceId, "bonobo");
    assert.equal(duplicate.sourceCoverage.find((source) => source.sourceId === "breal")?.status, "completed");
    assert.equal(duplicate.progress.retailerOutcomes?.breal, "completed");
    await assert.rejects(
      () => finish(service, issued.token, first.id, "cache-cache", "completed_category", [complete(CACHE)]),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "WRONG_RETAILER",
    );
    assert.equal((await store.getJob(ORG_A, first.id))?.progress.currentSourceId, "bonobo");
    assert.equal((await store.getJob(ORG_A, first.id))?.status, "processing");
    await ingest(service, issued.token, first.id, "batch-cap-02", [
      observation("bonobo", BONOBO, "3612528222200", "https://www.bonoboplanet.com/robe-36125282222001111.html", clock.now().toISOString()),
    ]);
    const afterBonobo = await finish(service, issued.token, first.id, "bonobo", "completed_category", [complete(BONOBO)]);
    assert.equal(afterBonobo.status, "processing");
    assert.equal(afterBonobo.progress.currentSourceId, "cache-cache");
    assert.ok(Date.parse(afterBonobo.executionDeadlineAt ?? "") <= cap);
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, null);
    await ingest(service, issued.token, first.id, "batch-cap-03", [
      observation("cache-cache", CACHE, "3612528222400", "https://www.cache-cache.fr/robe-36125282224001111.html", clock.now().toISOString()),
    ]);
    const completed = await finish(service, issued.token, first.id, "cache-cache", "completed_category", [complete(CACHE)]);
    assert.equal(completed.status, "completed");
    assert.ok(Date.parse(completed.executionDeadlineAt ?? "") <= cap);
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, first.id);

    const second = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const secondCap = browserCompanionAbsoluteCap(second.createdAt, 3);
    assert.equal(secondCap - Date.parse(second.createdAt), 3 * slot);
    await finish(service, issued.token, second.id, "breal", "completed_category", [complete(BREAL)]);
    await finish(service, issued.token, second.id, "bonobo", "completed_category", [complete(BONOBO)]);
    const open = await store.getJob(ORG_A, second.id);
    assert.equal(open?.status, "processing");
    assert.ok(Date.parse(open?.executionDeadlineAt ?? "") <= secondCap);
    const baselineAt = (await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulAt;
    clock.advance(Date.parse(open?.executionDeadlineAt ?? "") - clock.now().getTime() + 1000);
    await service.recoverMonitorJobs();
    const recovered = await store.getJob(ORG_A, second.id);
    assert.equal(recovered?.status, "partial");
    assert.equal(recovered?.sourceCoverage.find((source) => source.sourceId === "breal")?.status, "completed");
    assert.equal(recovered?.sourceCoverage.find((source) => source.sourceId === "bonobo")?.status, "completed");
    assert.equal(recovered?.sourceCoverage.find((source) => source.sourceId === "cache-cache")?.status, "partial");
    assert.equal(recovered?.sourceCoverage.find((source) => source.sourceId === "cache-cache")?.errorCode, "COLLECTION_INTERRUPTED");
    assert.equal(recovered?.progress.retailerOutcomes?.breal, "completed");
    assert.equal(recovered?.progress.retailerOutcomes?.bonobo, "completed");
    assert.equal(recovered?.progress.retailerOutcomes?.["cache-cache"], "partial");
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, first.id);
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulAt, baselineAt);
    const again = await service.recoverMonitorJobs();
    assert.equal(again.recovered, 0);
    assert.equal((await store.getJob(ORG_A, second.id))?.updatedAt, recovered?.updatedAt);
    const masked = structuredClone(recovered);
    if (masked) masked.progress.retailerOutcomes = { breal: "partial", bonobo: "partial", "cache-cache": "completed" };
    const view = presentMonitorProgress(masked ?? recovered!, clock.now());
    assert.equal(view.sources.find((source) => source.sourceId === "breal")?.status, "completed");
    assert.equal(view.sources.find((source) => source.sourceId === "cache-cache")?.status, "partial");
    const released = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    assert.equal(released.status, "processing");
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, first.id);
  });

  it("preserves a partial retailer and interrupts only the retailer still pending", async () => {
    const clock = createClock();
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: threeRetailers(),
    });
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    await ingest(service, issued.token, job.id, "batch-partial-01", [
      observation("breal", BREAL, "3612528222300", "https://www.breal.net/jean-36125282223001111.html", clock.now().toISOString()),
    ]);
    await finish(service, issued.token, job.id, "breal", "completed_category", [complete(BREAL)]);
    await ingest(service, issued.token, job.id, "batch-partial-02", [
      observation("bonobo", BONOBO, "3612528222200", "https://www.bonoboplanet.com/robe-36125282222001111.html", clock.now().toISOString()),
    ]);
    const limited = await finish(service, issued.token, job.id, "bonobo", "completed_category", []);
    assert.equal(limited.sourceCoverage.find((source) => source.sourceId === "bonobo")?.status, "partial");
    assert.equal(limited.sourceCoverage.find((source) => source.sourceId === "bonobo")?.errorCode, "PARTIAL_COVERAGE");
    assert.equal(limited.status, "processing");
    const kept = await store.listObservations(ORG_A, job.id);
    clock.advance(Date.parse(limited.executionDeadlineAt ?? "") - clock.now().getTime() + 1000);
    await service.recoverMonitorJobs();
    const recovered = await store.getJob(ORG_A, job.id);
    assert.equal(recovered?.status, "partial");
    assert.equal(recovered?.sourceCoverage.find((source) => source.sourceId === "breal")?.status, "completed");
    assert.equal(recovered?.sourceCoverage.find((source) => source.sourceId === "bonobo")?.status, "partial");
    assert.equal(recovered?.sourceCoverage.find((source) => source.sourceId === "bonobo")?.errorCode, "PARTIAL_COVERAGE");
    assert.equal(recovered?.sourceCoverage.find((source) => source.sourceId === "bonobo")?.discoveryCoverageId ?? null, null);
    assert.equal(recovered?.sourceCoverage.find((source) => source.sourceId === "cache-cache")?.errorCode, "COLLECTION_INTERRUPTED");
    assert.equal(recovered?.progress.retailerOutcomes?.breal, "completed");
    assert.equal(recovered?.progress.retailerOutcomes?.bonobo, "partial");
    assert.equal(recovered?.progress.retailerOutcomes?.["cache-cache"], "partial");
    assert.equal((await store.listObservations(ORG_A, job.id)).length, kept.length);
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, null);
  });

  it("keeps a failed retailer when a later retailer is abandoned", async () => {
    const clock = createClock();
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: threeRetailers(),
    });
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    const blocked = await finish(service, issued.token, job.id, "breal", "access_denied", []);
    assert.equal(blocked.sourceCoverage.find((source) => source.sourceId === "breal")?.status, "blocked");
    assert.equal(blocked.progress.currentSourceId, "bonobo");
    assert.equal(blocked.status, "processing");
    await ingest(service, issued.token, job.id, "batch-failed-01", [
      observation("bonobo", BONOBO, "3612528222200", "https://www.bonoboplanet.com/robe-36125282222001111.html", clock.now().toISOString()),
    ]);
    const open = await store.getJob(ORG_A, job.id);
    clock.advance(Date.parse(open?.executionDeadlineAt ?? "") - clock.now().getTime() + 1000);
    await service.recoverMonitorJobs();
    const recovered = await store.getJob(ORG_A, job.id);
    assert.equal(recovered?.status, "partial");
    assert.equal(recovered?.sourceCoverage.find((source) => source.sourceId === "breal")?.status, "blocked");
    assert.equal(recovered?.sourceCoverage.find((source) => source.sourceId === "breal")?.errorCode, "ACCESS_DENIED");
    assert.equal(recovered?.sourceCoverage.find((source) => source.sourceId === "bonobo")?.status, "partial");
    assert.equal(recovered?.sourceCoverage.find((source) => source.sourceId === "bonobo")?.errorCode, "COLLECTION_INTERRUPTED");
    assert.equal(recovered?.sourceCoverage.find((source) => source.sourceId === "cache-cache")?.errorCode, "COLLECTION_INTERRUPTED");
    assert.equal(recovered?.progress.retailerOutcomes?.breal, "blocked");
    assert.equal(recovered?.progress.retailerOutcomes?.bonobo, "partial");
    assert.equal((await store.listObservations(ORG_A, job.id)).length, 1);
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, null);
  });

  it("expires one retailer and a server acquisition without rewriting finished coverage", async () => {
    const clock = createClock();
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const single = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: configuration([
        { sourceId: "bonobo", websiteUrl: "https://www.bonoboplanet.com/", categoryUrls: [BONOBO] },
      ]),
    });
    const companion = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: single.id });
    assert.equal(browserCompanionAbsoluteCap(companion.createdAt, 1) - Date.parse(companion.createdAt), 52 * 60 * 1000);
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    assert.equal((await service.readMonitorCompanionAssignment(issued.token)).contract, "m36");
    clock.advance(BROWSER_COMPANION_WAITING_MS + 1000);
    const toscane = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration(),
    });
    await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: toscane.id });
    const claimed = await service.claimNextMonitorJob();
    assert.equal(claimed?.disposition, "claimed");
    const serverJob = await store.getJob(ORG_A, claimed?.job.id ?? "");
    const serverCoverage = serverJob?.sourceCoverage.map((source) => source.status);
    clock.advance(Date.parse(serverJob?.executionDeadlineAt ?? "") - clock.now().getTime() + 1000);
    await service.recoverMonitorJobs();
    const expiredCompanion = await store.getJob(ORG_A, companion.id);
    assert.equal(expiredCompanion?.status, "partial");
    assert.equal(expiredCompanion?.errorCode, "COLLECTION_INTERRUPTED");
    assert.equal(expiredCompanion?.sourceCoverage[0]?.status, "partial");
    assert.equal(expiredCompanion?.sourceCoverage[0]?.errorCode, "COLLECTION_INTERRUPTED");
    assert.equal(expiredCompanion?.progress.retailerOutcomes?.bonobo, "partial");
    assert.match(expiredCompanion?.errorMessage ?? "", /did not start before the waiting deadline/);
    assert.equal((await store.getMonitor(ORG_A, single.id))?.lastSuccessfulJobId, null);
    const expiredServer = await store.getJob(ORG_A, serverJob?.id ?? "");
    assert.equal(expiredServer?.status, "failed");
    assert.equal(expiredServer?.errorCode, "EXECUTION_DEADLINE");
    assert.deepEqual(expiredServer?.sourceCoverage.map((source) => source.status), serverCoverage);
    assert.equal((await store.getMonitor(ORG_A, toscane.id))?.lastSuccessfulJobId, null);
    assert.equal((await service.recoverMonitorJobs()).recovered, 0);
  });
});
