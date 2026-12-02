import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { runAssignedCollection } from "../../prototype/monitor/chrome-companion/src/assignedCollection";
import { confirmCompanionFinish } from "../../prototype/monitor/chrome-companion/src/finalization";
import type { FamilyObservation } from "../../prototype/monitor/chrome-companion/src/model";
import {
  classifyAssignedStop,
  discoverSupportedCategoryLinks,
  listingContinuation,
} from "../../prototype/monitor/chrome-companion/src/collectionPlan";
import {
  BROWSER_COMPANION_COLLECTION_MS,
  BROWSER_COMPANION_FINALIZATION_GRACE_MS,
  BROWSER_COMPANION_WAITING_MS,
} from "../../services/monitor/monitorAcquisition";
import { resolveColorIdentity } from "../../services/monitor/monitorColorIdentity";
import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import { compareMonitorExecutions } from "../../services/monitor/monitorComparison";
import { ATHENA_MONITOR_WORKER_DEFAULTS } from "../../services/monitor/monitorRuntime";
import { getMonitorSource } from "../../services/monitor/monitorSources";
import {
  completedCoverage,
  createClock,
  createFoundation,
  ORG_A,
  ORG_B,
  toscaneConfiguration,
  USER_A,
} from "./helpers";

const CATEGORY = "https://www.bonoboplanet.com/robes-femme-sc_010800";

function companionFamily(url: string, familyId: string): FamilyObservation {
  return {
    retailer: "bonoboplanet.com",
    familyId,
    productName: "Robe",
    canonicalProductUrl: url,
    category: "Robes",
    price: 49.99,
    currency: "EUR",
    imageUrl: null,
    colorIdentifiers: ["100"],
    colorNames: ["NOIR"],
    patternLabels: [],
    distinctColorOrPatternCount: 1,
    sizeOptions: [],
    lengthOptions: null,
    observedAt: "2026-12-01T00:00:00.000Z",
    thresholdMatch: false,
    brand: "Bonobo",
  };
}
const OTHER = "https://www.bonoboplanet.com/jeans-femme-sc_010300";
const PRODUCT = "https://www.bonoboplanet.com/robe-longue-36125282222001111.html";
const FAMILY = "3612528222200";
const USER_B = "44444444-4444-4444-8444-444444444444";

function bonoboConfiguration() {
  return {
    version: 1 as const,
    name: "Bonobo colors",
    objective: "Find families with several distinct colors.",
    sources: [
      {
        sourceId: "bonobo",
        websiteUrl: "https://www.bonoboplanet.com/",
        selection: { mode: "categories" as const, categoryUrls: [CATEGORY] },
      },
    ],
    criterion: { id: "distinctColorPatternCount" as const, operator: "gte" as const, minimum: 4 },
  };
}

function observation(overrides: Record<string, unknown> = {}) {
  return {
    sourceId: "bonobo",
    familyId: FAMILY,
    productUrl: PRODUCT,
    categoryUrl: CATEGORY,
    productName: "Robe longue",
    category: "Robes",
    priceAmount: "49.99",
    currency: "EUR",
    colorPatternIds: ["100", "100", "200", "300", "400"],
    colorPatternNames: ["NOIR", "BLEU", "NOIR", "BLEU MARINE", "GRIS"],
    distinctVariationCount: 99,
    thresholdMatch: false,
    sizes: ["32", "34", "36"],
    lengths: ["32"],
    imageUrl: "https://www.bonoboplanet.com/robe.jpg",
    observedAt: "2026-11-24T12:00:00.000Z",
    ...overrides,
  };
}

describe("browser companion integration", () => {
  it("keeps Toscane on server acquisition and blocks server-side SFRA", () => {
    assert.equal(getMonitorSource("toscane")?.acquisitionMode, "SERVER");
    assert.equal(getMonitorSource("toscane")?.productionAccess, "feasible");
    for (const sourceId of ["bonobo", "breal", "cache-cache"]) {
      assert.equal(getMonitorSource(sourceId)?.acquisitionMode, "BROWSER_COMPANION");
      assert.equal(getMonitorSource(sourceId)?.productionAccess, "blocked");
    }
  });

  it("does not let the server worker claim a browser collection, and still claims Toscane", async () => {
    const { service } = createFoundation({ plans: { [ORG_A]: "full" } });
    const bonobo = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: bonoboConfiguration(),
    });
    const browserJob = await service.enqueueBrowserCompanionJob({
      organizationId: ORG_A,
      monitorId: bonobo.id,
    });
    assert.equal(browserJob.status, "processing");
    assert.equal(browserJob.progress.acquisitionMode, "BROWSER_COMPANION");
    assert.equal(await service.claimNextMonitorJob(), null);
    assert.equal((await service.getMonitorJob(ORG_A, browserJob.id)).claimedBy, "browser-companion");

    const toscane = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration(),
    });
    await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: toscane.id });
    const claimed = await service.claimNextMonitorJob();
    assert.equal(claimed?.disposition, "claimed");
    assert.equal(claimed?.job.monitorId, toscane.id);
    assert.notEqual(claimed?.job.progress.acquisitionMode, "BROWSER_COMPANION");
  });

  it("blocks a server enqueue of SFRA without a network request", async () => {
    const { service } = createFoundation({ plans: { [ORG_A]: "full" } });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: {
        ...bonoboConfiguration(),
        sources: [
          {
            sourceId: "bonobo",
            websiteUrl: "https://www.bonoboplanet.com/",
            selection: { mode: "whole_catalog" },
          },
        ],
      },
    });
    await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    const claimed = await service.claimNextMonitorJob();
    assert.equal(claimed?.disposition, "blocked");
    assert.equal(claimed?.job.errorCode, "PRODUCTION_ACCESS_BLOCKED");
  });

  it("rejects free accounts, other organizations, expired credentials, and revoked credentials", async () => {
    const denied = createFoundation({ plans: { [ORG_A]: "full", [ORG_B]: "free" } });
    await assert.rejects(
      () => denied.service.issueMonitorCompanionCredential({ organizationId: ORG_B, userId: USER_B }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ENTITLEMENT_REQUIRED",
    );
    const clock = createClock();
    const { service } = createFoundation({
      plans: { [ORG_A]: "full", [ORG_B]: "full" },
      clock,
    });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: bonoboConfiguration(),
    });
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    const foreign = await service.issueMonitorCompanionCredential({
      organizationId: ORG_B,
      userId: USER_B,
    });
    await assert.rejects(
      () =>
        service.ingestMonitorCompanionBatch({
          token: foreign.token,
          jobId: job.id,
          batchId: "batch-cross-org-01",
          observations: [observation()],
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "CROSS_ORGANIZATION",
    );

    const revoked = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    await service.revokeMonitorCompanionCredential({
      organizationId: ORG_A,
      userId: USER_A,
      credentialId: revoked.credential.id,
    });
    await assert.rejects(
      () =>
        service.ingestMonitorCompanionBatch({
          token: revoked.token,
          jobId: job.id,
          batchId: "batch-revoked-001",
          observations: [observation()],
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "CREDENTIAL_REVOKED",
    );

    clock.advance(8 * 24 * 60 * 60 * 1000);
    await assert.rejects(
      () =>
        service.ingestMonitorCompanionBatch({
          token: issued.token,
          jobId: job.id,
          batchId: "batch-expired-001",
          observations: [observation()],
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "CREDENTIAL_EXPIRED",
    );
  });

  it("recomputes the threshold, keeps distinct color ids, and replays a batch once", async () => {
    const { service, calls, store } = createFoundation({ plans: { [ORG_A]: "full" } });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: bonoboConfiguration(),
    });
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    const first = await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: job.id,
      batchId: "batch-colors-0001",
      observations: [observation()],
    });
    assert.equal(first.inserted, 1);
    assert.equal(first.duplicate, false);
    assert.deepEqual(first.repeatedLabels, ["NOIR"]);
    assert.equal(first.thresholdMatches, 1);
    const stored = await store.listObservations(ORG_A, job.id);
    assert.equal(stored.length, 1);
    assert.equal(stored[0]?.payload.distinctVariationCount, 4);
    assert.deepEqual(stored[0]?.payload.colorPatternIds, ["100", "200", "300", "400"]);
    assert.equal(stored[0]?.payload.thresholdMatch, true);
    assert.equal(stored[0]?.acquisitionChannel, "browser_companion");
    assert.equal(stored[0]?.publicObservationId, "");
    assert.equal(calls.includes("publishObservations"), false);

    const replay = await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: job.id,
      batchId: "batch-colors-0001",
      observations: [observation()],
    });
    assert.equal(replay.duplicate, true);
    assert.equal((await store.listObservations(ORG_A, job.id)).length, 1);

    const below = await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: job.id,
      batchId: "batch-colors-0002",
      observations: [
        observation({
          familyId: "3612528222201",
          productUrl: "https://www.bonoboplanet.com/robe-courte-36125282222011111.html",
          colorPatternIds: ["100", "200"],
          colorPatternNames: ["NOIR", "BLANC"],
          distinctVariationCount: 8,
          thresholdMatch: true,
        }),
      ],
    });
    assert.equal(below.thresholdMatches, 0);
    const rows = await store.listObservations(ORG_A, job.id);
    assert.equal(rows.find((row) => row.familyId === "3612528222201")?.thresholdMatch, false);
  });

  it("rejects another retailer and a category outside the monitor", async () => {
    const { service } = createFoundation({ plans: { [ORG_A]: "full" } });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: bonoboConfiguration(),
    });
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    await assert.rejects(
      () =>
        service.ingestMonitorCompanionBatch({
          token: issued.token,
          jobId: job.id,
          batchId: "batch-retailer-01",
          observations: [
            observation({
              sourceId: "breal",
              productUrl: "https://www.breal.net/robe-longue-36125282222001111.html",
              categoryUrl: "https://www.breal.net/robes-femme-sc_010800",
            }),
          ],
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "UNSUPPORTED_SOURCE",
    );
    await assert.rejects(
      () =>
        service.ingestMonitorCompanionBatch({
          token: issued.token,
          jobId: job.id,
          batchId: "batch-category-01",
          observations: [observation({ categoryUrl: OTHER })],
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "INVALID_OBSERVATION",
    );
  });

  it("does not treat a partial collection as a disappearance or a new baseline", async () => {
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" } });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: bonoboConfiguration(),
    });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    const first = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: first.id,
      batchId: "batch-complete-01",
      observations: [observation()],
    });
    const completed = await service.finishMonitorCompanionCollection({
      token: issued.token,
      jobId: first.id,
      report: {
        outcome: "completed_category",
        categories: [{ categoryUrl: CATEGORY, pagesRead: 2, naturalEnd: true, safetyBoundHit: false, accessDenied: false }],
      },
    });
    assert.equal(completed.status, "completed");
    assert.equal(completed.progress.coverageClass, "completed_category");
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, first.id);

    const second = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const partial = await service.finishMonitorCompanionCollection({
      token: issued.token,
      jobId: second.id,
      report: {
        outcome: "completed_category",
        categories: [{ categoryUrl: CATEGORY, pagesRead: 1, naturalEnd: false, safetyBoundHit: true, accessDenied: false }],
      },
    });
    assert.equal(partial.status, "partial");
    assert.equal(partial.progress.coverageClass, "partial_sample");
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, first.id);
    const comparison = compareMonitorExecutions(
      { job: completed, observations: await store.listObservations(ORG_A, first.id) },
      { job: partial, observations: [] },
    );
    assert.equal(comparison.sources[0]?.comparable, false);
    assert.equal(comparison.sources[0]?.reason, "coverage_incomplete");
    assert.deepEqual(comparison.sources[0]?.notFound, []);
  });

  it("stops an interrupted collection without marking it complete", async () => {
    const { service } = createFoundation({ plans: { [ORG_A]: "full" } });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: bonoboConfiguration(),
    });
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    await service.requestMonitorCancellation({ organizationId: ORG_A, jobId: job.id });
    const finished = await service.finishMonitorCompanionCollection({
      token: issued.token,
      jobId: job.id,
      report: { outcome: "completed_category", categories: [] },
    });
    assert.equal(finished.status, "cancelled");
    assert.equal(finished.progress.coverageClass, "interrupted");
  });

  it("counts distinct color ids without collapsing repeated labels", () => {
    const resolved = resolveColorIdentity({
      colorPatternIds: ["10", "11"],
      colorPatternNames: ["NOIR", "NOIR"],
      sizes: ["S", "M"],
      lengths: ["32"],
    });
    assert.equal(resolved.distinctVariationCount, 2);
    assert.deepEqual(resolved.repeatedLabels, ["NOIR"]);
  });

  it("discovers category links and refuses to call a bounded page complete", () => {
    const html = `
      <nav><a href="/robes-femme-sc_010800">Robes</a><a href="/jeans-femme-sc_010300">Jeans</a></nav>
      <a href="/carte-cadeau-sc_999999">Carte cadeau</a>
      <a rel="next" href="/robes-femme-sc_010800?start=40">Next</a>
    `;
    const links = discoverSupportedCategoryLinks(html, "https://www.bonoboplanet.com/");
    assert.deepEqual(
      links.map((link) => link.url),
      [
        "https://www.bonoboplanet.com/robes-femme-sc_010800",
        "https://www.bonoboplanet.com/jeans-femme-sc_010300",
      ],
    );
    assert.equal(
      listingContinuation(html, "https://www.bonoboplanet.com/robes-femme-sc_010800").kind,
      "next",
    );
    assert.equal(
      classifyAssignedStop({
        categoriesRequested: 1,
        categoriesEnded: 0,
        safetyBoundHit: true,
        unresolvedContinuation: false,
        accessDenied: false,
        cancelled: false,
      }).completeCategoryCoverage,
      false,
    );
  });

  it("does not treat a missing next control as complete category coverage", () => {
    const tile = `<div class="product-grid"><div class="product-tile"><a href="/robe-longue-36125282222001111.html">Robe</a></div></div>`;
    assert.equal(listingContinuation(tile, CATEGORY).kind, "unresolved");
    assert.equal(
      listingContinuation(
        `${tile}<button>Voir plus</button>`,
        CATEGORY,
      ).kind,
      "unresolved",
    );
    assert.equal(
      listingContinuation(
        `<div class="result-count"><span class="count">128</span> produits</div>${tile}`,
        CATEGORY,
      ).kind,
      "unresolved",
    );
    assert.equal(
      listingContinuation(
        `<div class="result-count">1 produits</div>${tile}<div class="product-grid"><div class="product-tile"><a href="/robe-courte-36125282222002222.html">Robe courte</a></div></div>`,
        CATEGORY,
      ).kind,
      "unresolved",
    );
    assert.equal(
      classifyAssignedStop({
        categoriesRequested: 1,
        categoriesEnded: 1,
        safetyBoundHit: false,
        unresolvedContinuation: true,
        accessDenied: false,
        cancelled: false,
      }).completeCategoryCoverage,
      false,
    );
  });

  it("keeps ordinary pagination and accepts a listing count only when it matches enumerated products", () => {
    const first = `
      <div class="product-grid"><div class="product-tile"><a href="/robe-longue-36125282222001111.html">Robe</a></div></div>
      <a rel="next" href="/robes-femme-sc_010800?start=24">Suivant</a>
    `;
    assert.equal(listingContinuation(first, CATEGORY).kind, "next");
    const countedAndLinked = `
      <div class="result-count" data-product-count="1">1 produits</div>
      <div class="product-grid"><div class="product-tile"><a href="/robe-longue-36125282222001111.html">Robe</a></div></div>
      <a href="/robes-femme-sc_010800?start=24">2</a>
    `;
    assert.equal(listingContinuation(countedAndLinked, CATEGORY).kind, "next");
    const lastPage = `
      <div class="product-grid"><div class="product-tile"><a href="/robe-courte-36125282222002222.html">Robe courte</a></div></div>
      <a href="/robes-femme-sc_010800?start=0">1</a>
    `;
    assert.equal(
      listingContinuation(lastPage, `${CATEGORY}?start=24`).kind,
      "end",
    );
    const verifiedCount = `
      <div class="result-count">2 produits</div>
      <div class="product-grid">
        <div class="product-tile"><a href="/robe-longue-36125282222001111.html">Robe</a></div>
        <div class="product-tile"><a href="/robe-courte-36125282222002222.html">Robe courte</a></div>
      </div>
    `;
    assert.equal(listingContinuation(verifiedCount, CATEGORY).kind, "end");
    const singlePager = `
      <div class="pagination"><span aria-current="page">1</span><button class="page-next" disabled>Next</button></div>
      <div class="product-grid"><div class="product-tile"><a href="/robe-longue-36125282222001111.html">Robe</a></div></div>
    `;
    assert.equal(listingContinuation(singlePager, CATEGORY).kind, "end");
    const disabledWithForwardHref = `
      <span aria-current="page">1</span>
      <a class="page-next disabled" href="/robes-femme-sc_010800?start=24">Next</a>
      <div class="product-grid"><div class="product-tile"><a href="/robe-longue-36125282222001111.html">Robe</a></div></div>
    `;
    assert.equal(listingContinuation(disabledWithForwardHref, CATEGORY).kind, "unresolved");
  });

  it("classifies ambiguous termination as partial and verified enumeration as complete", async () => {
    const ambiguous = await runAssignedCollection({
      categoryUrls: [CATEGORY],
      retailerId: "bonoboplanet.com",
      fetchPage: async (url) => ({
        status: 200,
        html: url === CATEGORY
          ? `<div class="product-grid"><div class="product-tile"><a href="/robe-longue-36125282222001111.html">Robe</a></div></div>`
          : "<html></html>",
        url,
      }),
      readProduct: () => ({ observation: companionFamily(PRODUCT, FAMILY) }),
      submitBatch: async () => undefined,
      shouldStop: async () => "continue",
    });
    assert.equal(ambiguous.stop, "partial_sample");
    assert.equal(ambiguous.completeCategoryCoverage, false);
    assert.equal(ambiguous.categories[0]?.naturalEnd, false);
    assert.equal(ambiguous.categories[0]?.safetyBoundHit, false);

    const verified = await runAssignedCollection({
      categoryUrls: [CATEGORY],
      retailerId: "bonoboplanet.com",
      fetchPage: async (url) => ({
        status: 200,
        html: url === CATEGORY
          ? `<div class="result-count">2 produits</div>
             <div class="product-grid">
               <div class="product-tile"><a href="/robe-longue-36125282222001111.html">Robe</a></div>
               <div class="product-tile"><a href="/robe-courte-36125282222002222.html">Robe courte</a></div>
             </div>`
          : "<html></html>",
        url,
      }),
      readProduct: (_html, url) => ({ observation: companionFamily(url, FAMILY) }),
      submitBatch: async () => undefined,
      shouldStop: async () => "continue",
    });
    assert.equal(verified.stop, "completed_category");
    assert.equal(verified.completeCategoryCoverage, true);
    assert.equal(verified.families.length, 1);
    assert.equal(verified.categories[0]?.naturalEnd, true);
  });

  it("stops assigned collection on an access challenge and does not claim completion", async () => {
    const result = await runAssignedCollection({
      categoryUrls: [CATEGORY],
      retailerId: "bonoboplanet.com",
      fetchPage: async () => ({
        status: 403,
        html: "<title>Access denied</title>",
        url: CATEGORY,
      }),
      readProduct: () => ({ error: "unread" }),
      submitBatch: async () => undefined,
      shouldStop: async () => "continue",
    });
    assert.equal(result.stop, "access_denied");
    assert.equal(result.completeCategoryCoverage, false);
    assert.equal(result.families.length, 0);
  });

  it("persists the companion claim and does not let later batches move the deadline later", async () => {
    const clock = createClock();
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: bonoboConfiguration(),
    });
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const waitingDeadline = new Date(Date.parse(job.createdAt) + BROWSER_COMPANION_WAITING_MS).toISOString();
    assert.match(job.claimToken ?? "", /^[0-9a-f-]{36}$/i);
    assert.equal(job.claimedBy, "browser-companion");
    assert.equal(job.claimedAt, job.createdAt);
    assert.equal(job.startedAt, job.createdAt);
    assert.equal(job.executionDeadlineAt, waitingDeadline);
    assert.equal(job.batchDeadlineAt, waitingDeadline);
    assert.equal(job.claimExpiresAt, waitingDeadline);
    assert.equal((await store.getJob(ORG_A, job.id))?.claimToken, job.claimToken);

    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: job.id,
      batchId: "batch-claim-01",
      observations: [observation()],
    });
    const collecting = await store.getJob(ORG_A, job.id);
    const collectionDeadline = new Date(
      Date.parse(job.createdAt) + BROWSER_COMPANION_COLLECTION_MS + BROWSER_COMPANION_FINALIZATION_GRACE_MS,
    ).toISOString();
    assert.equal(collecting?.claimToken, job.claimToken);
    assert.equal(collecting?.progress.companionPhase, "collecting");
    assert.equal(collecting?.executionDeadlineAt, collectionDeadline);
    assert.equal(collecting?.batchDeadlineAt, collectionDeadline);
    assert.ok(Date.parse(collectionDeadline) < Date.parse(waitingDeadline));

    await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: job.id,
      batchId: "batch-claim-02",
      observations: [
        observation({
          familyId: "3612528222201",
          productUrl: "https://www.bonoboplanet.com/robe-longue-36125282222011111.html",
        }),
      ],
    });
    const again = await store.getJob(ORG_A, job.id);
    assert.equal(again?.executionDeadlineAt, collectionDeadline);
    assert.equal(again?.claimToken, job.claimToken);
    assert.equal(again?.progress.familiesPersisted, 2);
  });

  it("finalizes completed coverage, ignores a duplicate finish, and rejects a later batch", async () => {
    const clock = createClock();
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: bonoboConfiguration(),
    });
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: job.id,
      batchId: "batch-final-01",
      observations: [observation()],
    });
    const completed = await service.finishMonitorCompanionCollection({
      token: issued.token,
      jobId: job.id,
      report: {
        outcome: "completed_category",
        categories: [{ categoryUrl: CATEGORY, pagesRead: 2, naturalEnd: true, safetyBoundHit: false, accessDenied: false }],
      },
    });
    assert.equal(completed.status, "completed");
    assert.equal(completed.progress.coverageClass, "completed_category");
    const saved = await store.getMonitor(ORG_A, monitor.id);
    assert.equal(saved?.lastSuccessfulJobId, job.id);
    const repeated = await service.finishMonitorCompanionCollection({
      token: issued.token,
      jobId: job.id,
      report: {
        outcome: "completed_category",
        categories: [{ categoryUrl: CATEGORY, pagesRead: 2, naturalEnd: true, safetyBoundHit: false, accessDenied: false }],
      },
    });
    assert.equal(repeated.status, "completed");
    assert.equal(repeated.id, completed.id);
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulAt, saved?.lastSuccessfulAt);
    const before = await store.listObservations(ORG_A, job.id);
    await assert.rejects(
      () =>
        service.ingestMonitorCompanionBatch({
          token: issued.token,
          jobId: job.id,
          batchId: "batch-final-02",
          observations: [
            observation({
              familyId: "3612528222201",
              productUrl: "https://www.bonoboplanet.com/robe-longue-36125282222011111.html",
            }),
          ],
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "NOT_CANCELLABLE",
    );
    const after = await store.listObservations(ORG_A, job.id);
    assert.equal(after.length, before.length);
    assert.equal(after[0]?.createdAt, before[0]?.createdAt);
    assert.equal(after[0]?.observedAt, before[0]?.observedAt);
  });

  it("expires a companion that never started and one that stopped without finish", async () => {
    const clock = createClock();
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const waitingMonitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: { ...bonoboConfiguration(), name: "Waiting Bonobo" },
    });
    const waiting = await service.enqueueBrowserCompanionJob({
      organizationId: ORG_A,
      monitorId: waitingMonitor.id,
    });
    const activeMonitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: { ...bonoboConfiguration(), name: "Active Bonobo" },
    });
    const active = await service.enqueueBrowserCompanionJob({
      organizationId: ORG_A,
      monitorId: activeMonitor.id,
    });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: active.id,
      batchId: "batch-expire-01",
      observations: [observation()],
    });
    const kept = (await store.listObservations(ORG_A, active.id))[0];
    clock.advance(BROWSER_COMPANION_WAITING_MS + 1000);
    const recovered = await service.recoverMonitorJobs();
    assert.ok(recovered.recovered >= 2);

    const waitingJob = await store.getJob(ORG_A, waiting.id);
    assert.equal(waitingJob?.status, "partial");
    assert.equal(waitingJob?.progress.coverageClass, "partial_sample");
    assert.equal(waitingJob?.errorCode, "COLLECTION_INTERRUPTED");
    assert.equal((await store.listObservations(ORG_A, waiting.id)).length, 0);
    assert.equal((await store.getMonitor(ORG_A, waitingMonitor.id))?.lastSuccessfulJobId, null);
    assert.ok(waitingJob?.sourceCoverage.every((source) => source.discoveryStatus !== "completed"));

    const activeJob = await store.getJob(ORG_A, active.id);
    const observations = await store.listObservations(ORG_A, active.id);
    assert.equal(activeJob?.status, "partial");
    assert.equal(activeJob?.progress.coverageClass, "partial_sample");
    assert.notEqual(activeJob?.progress.coverageClass, "completed_category");
    assert.equal(activeJob?.errorCode, "COLLECTION_INTERRUPTED");
    assert.equal(observations.length, 1);
    assert.equal(observations[0]?.createdAt, kept?.createdAt);
    assert.equal(observations[0]?.observedAt, kept?.observedAt);
    assert.equal(observations[0]?.provenance?.channel, "browser_companion");
    assert.equal((await store.getMonitor(ORG_A, activeMonitor.id))?.lastSuccessfulJobId, null);
    assert.ok(activeJob?.sourceCoverage.every((source) => source.discoveryStatus === "partial"));
  });

  it("keeps a partial companion from replacing a completed baseline when recovery and finish overlap", async () => {
    const clock = createClock();
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: bonoboConfiguration(),
    });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    const first = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: first.id,
      batchId: "batch-base-01",
      observations: [observation()],
    });
    const completed = await service.finishMonitorCompanionCollection({
      token: issued.token,
      jobId: first.id,
      report: {
        outcome: "completed_category",
        categories: [{ categoryUrl: CATEGORY, pagesRead: 1, naturalEnd: true, safetyBoundHit: false, accessDenied: false }],
      },
    });
    const baselineAt = (await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulAt;
    const second = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: second.id,
      batchId: "batch-base-02",
      observations: [observation()],
    });
    const originalFinalize = store.finalize.bind(store);
    store.finalize = async (input) => {
      clock.advance(BROWSER_COMPANION_COLLECTION_MS + BROWSER_COMPANION_FINALIZATION_GRACE_MS + 1000);
      await store.recoverExpired();
      return originalFinalize(input);
    };
    await assert.rejects(
      () =>
        service.finishMonitorCompanionCollection({
          token: issued.token,
          jobId: second.id,
          report: {
            outcome: "completed_category",
            categories: [{ categoryUrl: CATEGORY, pagesRead: 1, naturalEnd: true, safetyBoundHit: false, accessDenied: false }],
          },
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "STALE_CLAIM",
    );
    const raced = await store.getJob(ORG_A, second.id);
    assert.equal(raced?.status, "partial");
    assert.equal(raced?.progress.coverageClass, "partial_sample");
    assert.equal((await store.listObservations(ORG_A, second.id)).length, 1);
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, completed.id);
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulAt, baselineAt);

    store.finalize = originalFinalize;
    const thirdMonitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: { ...bonoboConfiguration(), name: "Finish then recover" },
    });
    const third = await service.enqueueBrowserCompanionJob({
      organizationId: ORG_A,
      monitorId: thirdMonitor.id,
    });
    await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: third.id,
      batchId: "batch-base-03",
      observations: [observation()],
    });
    store.finalize = async (input) => {
      const result = await originalFinalize(input);
      clock.advance(BROWSER_COMPANION_WAITING_MS + BROWSER_COMPANION_COLLECTION_MS + 1000);
      await store.recoverExpired();
      return result;
    };
    const finished = await service.finishMonitorCompanionCollection({
      token: issued.token,
      jobId: third.id,
      report: {
        outcome: "completed_category",
        categories: [{ categoryUrl: CATEGORY, pagesRead: 1, naturalEnd: true, safetyBoundHit: false, accessDenied: false }],
      },
    });
    assert.equal(finished.status, "completed");
    assert.equal((await store.getJob(ORG_A, third.id))?.status, "completed");
    assert.equal((await store.getMonitor(ORG_A, thirdMonitor.id))?.lastSuccessfulJobId, third.id);
    assert.equal((await store.getMonitor(ORG_A, monitor.id))?.lastSuccessfulJobId, completed.id);
  });

  it("leaves an existing Toscane execution failed at its deadline and keeps its baseline", async () => {
    const clock = createClock();
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const toscane = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration(),
    });
    await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: toscane.id });
    const claimed = await service.claimNextMonitorJob();
    assert.equal(claimed?.disposition, "claimed");
    const baseline = await service.finalizeMonitorJob({
      jobId: claimed!.job.id,
      claimToken: claimed!.job.claimToken!,
      status: "completed",
      sourceCoverage: completedCoverage(claimed!.job),
    });
    const baselineAt = (await store.getMonitor(ORG_A, toscane.id))?.lastSuccessfulAt;
    await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: toscane.id });
    const processing = await service.claimNextMonitorJob();
    assert.equal(processing?.disposition, "claimed");
    const browserMonitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: bonoboConfiguration(),
    });
    const browserJob = await service.enqueueBrowserCompanionJob({
      organizationId: ORG_A,
      monitorId: browserMonitor.id,
    });
    clock.advance(ATHENA_MONITOR_WORKER_DEFAULTS.executionDeadlineSeconds * 1000 + 1000);
    await service.recoverMonitorJobs();
    const expiredServer = await store.getJob(ORG_A, processing!.job.id);
    const expiredBrowser = await store.getJob(ORG_A, browserJob.id);
    assert.equal(expiredServer?.status, "failed");
    assert.equal(expiredServer?.errorCode, "EXECUTION_DEADLINE");
    assert.equal((await store.getJob(ORG_A, baseline.id))?.status, "completed");
    assert.equal((await store.getMonitor(ORG_A, toscane.id))?.lastSuccessfulJobId, baseline.id);
    assert.equal((await store.getMonitor(ORG_A, toscane.id))?.lastSuccessfulAt, baselineAt);
    assert.equal(expiredBrowser?.status, "partial");
    assert.equal(expiredBrowser?.progress.coverageClass, "partial_sample");
    assert.equal((await store.getMonitor(ORG_A, browserMonitor.id))?.lastSuccessfulJobId, null);
  });

  it("retries a transient finish failure and stops on a permanent validation failure", async () => {
    const sleep = async () => undefined;
    let transientAttempts = 0;
    const transient = await confirmCompanionFinish({
      sleep,
      send: async () => {
        transientAttempts += 1;
        if (transientAttempts < 3) throw new Error("network");
        return { ok: true, job: { id: "job", status: "completed" } };
      },
    });
    assert.equal(transient.confirmed, true);
    assert.equal(transient.attempts, 3);
    assert.equal(transient.error, null);

    let permanentAttempts = 0;
    const permanent = await confirmCompanionFinish({
      sleep,
      send: async () => {
        permanentAttempts += 1;
        return { ok: false, error: { code: "STALE_CLAIM", message: "Claim missing." } };
      },
    });
    assert.equal(permanent.confirmed, false);
    assert.equal(permanentAttempts, 1);
    assert.match(permanent.error ?? "", /Open Monitor and check this execution/);

    let serverAttempts = 0;
    const server = await confirmCompanionFinish({
      sleep,
      send: async () => {
        serverAttempts += 1;
        return { ok: false, error: { code: "REQUEST_FAILED" } };
      },
    });
    assert.equal(server.confirmed, false);
    assert.equal(serverAttempts, 3);
    assert.match(server.error ?? "", /could not confirm the end of this collection/i);
  });
});
