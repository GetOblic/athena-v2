/**
 * M6.3H4E default Latest Intelligence.
 * The completed analysis stays on screen. A newer partial must not supply its evidence.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { IntelligenceResults } from "../../components/monitor/IntelligenceResults";
import type { PickEntry } from "../../lib/monitor/athenaPicks";
import type { CommercialReading } from "../../lib/monitor/commercialIntelligence";
import type { CustomerIntelligenceResult } from "../../lib/monitor/intelligenceResult";
import { describeResultsScope } from "../../lib/monitor/monitorDashboard";
import {
  monitorIntelligenceSelection,
  parseMonitorLocation,
  serializeMonitorLocation,
  workspaceLocation,
} from "../../lib/monitor/monitorNavigation";
import { getTenantMessages } from "../../lib/tenantI18n/getTenantMessages";
import {
  monitorCopyDe,
  monitorCopyEn,
  monitorCopyEs,
  monitorCopyFr,
  monitorCopyIt,
  monitorCopyPt,
} from "../../lib/tenantI18n/monitorCopy";
import { readCommercialObservations, readResults } from "../../services/monitor/monitorCustomerApi";
import { normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import { createClock, createFoundation, ORG_A, USER_A } from "./helpers";

const ROOT = join(process.cwd());
const CATEGORY = "https://www.bonoboplanet.com/robes-femme-sc_010800";
const SESSION = "collector-default";
const DECEMBER_2 = "2026-12-02T14:31:30.000Z";
const DECEMBER_10 = "2026-12-10T18:37:57.000Z";
const EIGHT_DAYS_MS = Date.parse(DECEMBER_10) - Date.parse(DECEMBER_2);
const FAMILY = "3612526281120";
const URL = "https://www.bonoboplanet.com/robe-sans-manches-36125262811201080.html";

function configuration() {
  return {
    version: 1 as const,
    name: "Bonobo QA",
    objective: "Find families with several distinct colors.",
    sources: [
      {
        sourceId: "bonobo",
        websiteUrl: "https://www.bonoboplanet.com/",
        selection: { mode: "categories" as const, categoryUrls: [CATEGORY] },
      },
    ],
    criterion: { id: "distinctColorPatternCount" as const, operator: "gte" as const, minimum: 2 },
  };
}

describe("M6.3H4E default latest intelligence", () => {
  it("keeps December 2 intelligence and does not attach the newer partial reading", async () => {
    const clock = createClock(DECEMBER_2);
    const { service, store } = createFoundation({ clock, plans: { [ORG_A]: "full" } });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: configuration(),
    });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    const completedJob = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: completedJob.id,
      batchId: "dec2-batch",
      collectorSession: SESSION,
      extensionVersion: "0.4.0",
      observations: [
        {
          sourceId: "bonobo",
          familyId: FAMILY,
          productUrl: URL,
          categoryUrl: CATEGORY,
          productName: "Robe velours",
          category: "Robes",
          priceAmount: "49.99",
          currency: "EUR",
          colorPatternIds: ["1080", "2040"],
          colorPatternNames: ["VERT OLIVE", "BLEU"],
          distinctVariationCount: 2,
          thresholdMatch: true,
          sizes: ["36"],
          lengths: null,
          imageUrl: null,
          observedAt: "2026-12-02T14:34:11.000Z",
        },
      ],
    });
    const completed = await service.finishMonitorCompanionCollection({
      token: issued.token,
      jobId: completedJob.id,
      collectorSession: SESSION,
      extensionVersion: "0.4.0",
      report: {
        outcome: "completed_category",
        categories: [
          {
            categoryUrl: CATEGORY,
            pagesRead: 12,
            naturalEnd: true,
            safetyBoundHit: false,
            accessDenied: false,
            reason: "natural_end",
          },
        ],
      },
    });
    assert.equal(completed.status, "completed");
    clock.advance(EIGHT_DAYS_MS);
    const renewed = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    const partialJob = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    await service.ingestMonitorCompanionBatch({
      token: renewed.token,
      jobId: partialJob.id,
      batchId: "dec10-batch",
      collectorSession: SESSION,
      extensionVersion: "0.4.1",
      observations: [
        {
          sourceId: "bonobo",
          familyId: FAMILY,
          productUrl: URL,
          categoryUrl: CATEGORY,
          productName: "Robe velours",
          category: "Robes",
          priceAmount: "77.77",
          currency: "EUR",
          colorPatternIds: ["1080"],
          colorPatternNames: ["VERT OLIVE"],
          distinctVariationCount: 1,
          thresholdMatch: true,
          sizes: ["36"],
          lengths: null,
          imageUrl: null,
          observedAt: "2026-12-10T18:38:11.000Z",
          variants: [{ colorId: "1080", optionId: "36", lengthId: null, state: "AVAILABLE" as const }],
        },
      ],
    });
    await service.finishMonitorCompanionCollection({
      token: renewed.token,
      jobId: partialJob.id,
      collectorSession: SESSION,
      extensionVersion: "0.4.1",
      report: {
        outcome: "partial_sample",
        categories: [
          {
            categoryUrl: CATEGORY,
            pagesRead: 3,
            naturalEnd: false,
            safetyBoundHit: false,
            accessDenied: false,
            declaredListingCount: 134,
            enumeratedProductLinks: 134,
            reason: "declared_mismatch",
          },
        ],
      },
    });
    const identity = normalizeSupportedWebsite("https://www.bonoboplanet.com/");
    await store.ensureSharedSource({
      id: "88888888-8888-4888-8888-888888888888",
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
      createdAt: DECEMBER_2,
      updatedAt: DECEMBER_10,
    });
    const current = await service.getMonitor(ORG_A, monitor.id);
    const jobs = await service.listMonitorJobs(ORG_A, monitor.id);
    const listed = jobs.map((job) => ({
      id: job.id,
      status: job.status,
      createdAt: job.createdAt,
      familiesAnalyzed: job.progress.familiesAnalyzed,
    }));
    const displayed = monitorIntelligenceSelection({
      explicitJobId: null,
      lastSuccessfulJobId: current.lastSuccessfulJobId,
      jobs: listed,
    });
    assert.equal(displayed.displayedJobId, completed.id);
    assert.equal(displayed.fallbackJobId, completed.id);
    assert.equal(displayed.authority, "baseline");
    assert.equal(displayed.newerPartialJobId, partialJob.id);
    const opened = monitorIntelligenceSelection({
      explicitJobId: partialJob.id,
      lastSuccessfulJobId: current.lastSuccessfulJobId,
      jobs: listed,
    });
    assert.equal(opened.displayedJobId, partialJob.id);
    assert.equal(opened.newerPartialJobId, null);
    const direct = workspaceLocation(monitor.id, "latest", displayed.newerPartialJobId);
    const roundTrip = parseMonitorLocation(serializeMonitorLocation(direct));
    assert.equal(roundTrip.surface, "workspace");
    if (roundTrip.surface === "workspace") assert.equal(roundTrip.jobId, partialJob.id);

    const selectedShape = {
      id: completed.id,
      monitorId: monitor.id,
      createdAt: completed.createdAt,
      configurationSnapshot: { name: completed.configurationSnapshot.name },
      progress: {
        wholeCatalog: false,
        categories: [CATEGORY],
        sources: [{ retailer: "Bonobo" }],
      },
    };
    const scopeJobs = [
      { id: completed.id, monitorId: monitor.id, createdAt: completed.createdAt },
      { id: partialJob.id, monitorId: monitor.id, createdAt: partialJob.createdAt },
    ];
    assert.equal(
      describeResultsScope({ selectedJob: selectedShape, jobs: scopeJobs }).execution,
      "historical",
    );
    assert.equal(
      describeResultsScope({
        selectedJob: selectedShape,
        jobs: scopeJobs,
        fallbackJobId: displayed.fallbackJobId,
      }).execution,
      "latest",
    );
    assert.equal(
      describeResultsScope({
        selectedJob: { ...selectedShape, id: partialJob.id, createdAt: partialJob.createdAt },
        jobs: scopeJobs,
        fallbackJobId: displayed.fallbackJobId,
      }).execution,
      "latest",
    );

    const monitorLevel = await readCommercialObservations(service, monitor.id);
    assert.equal(monitorLevel.readings.some((reading) => reading.price.amount === "77.77"), true);
    const executionLevel = await readCommercialObservations(service, monitor.id, {
      executionJobId: displayed.displayedJobId,
    });
    assert.equal(executionLevel.readings.some((reading) => reading.price.amount === "77.77"), false);
    const explicitLevel = await readCommercialObservations(service, monitor.id, {
      executionJobId: partialJob.id,
    });
    assert.equal(explicitLevel.readings.some((reading) => reading.price.amount === "77.77"), true);
    const page = await readResults(
      service,
      completed.id,
      new URLSearchParams("page=1&sort=score&scoreType=BESTSELLER_SCORE&level=all"),
    );
    assert.equal(page.results.some((result) => result.commercial?.price.amount === "77.77"), false);
    assert.equal(page.picks.some((entry) => entry.reading?.price.amount === "77.77"), false);

    const card: CustomerIntelligenceResult = {
      observationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      sourceId: "bonobo",
      retailer: "Bonobo",
      productName: "Robe velours",
      category: "Robes",
      priceAmount: "49.99",
      currency: "EUR",
      observedAt: "2026-12-02T14:34:11.000Z",
      productUrl: URL,
      imageUrl: null,
      score: {
        scoreType: "BESTSELLER_SCORE",
        methodologyVersion: 1,
        score: 5,
        maximumScore: 5,
        classificationKey: "exceptional",
        derivation: "read_time_current_methodology",
      },
      changes: [],
      commercial: null,
    };
    const newer = monitorLevel.readings[0] as CommercialReading;
    const pick: PickEntry = { result: { ...card, commercial: undefined }, reading: null };
    const markup = renderToStaticMarkup(
      createElement(IntelligenceResults, {
        copy: getTenantMessages("en").monitor,
        locale: "en",
        loading: false,
        results: [card],
        total: 1,
        page: 1,
        pageCount: 1,
        level: "all",
        sort: "score",
        website: "",
        category: "",
        maxPrice: "",
        change: "",
        exactScore: null,
        distribution: { exceptional: 1, strong: 0, emerging: 0 },
        filterSources: [],
        filterCategories: [],
        scope: {
          monitorName: "Bonobo QA",
          execution: "latest",
          retailers: ["Bonobo"],
          categories: ["Robes"],
          wholeCatalog: false,
          executedAt: DECEMBER_2,
        },
        onLevel: () => undefined,
        onSort: () => undefined,
        onWebsite: () => undefined,
        onCategory: () => undefined,
        onMaxPrice: () => undefined,
        onChange: () => undefined,
        onExactScore: () => undefined,
        onApply: () => undefined,
        onReset: () => undefined,
        onPage: () => undefined,
        selection: "ready",
        commercialReadings: [newer],
        analysisPicks: [pick],
        modelsAnalyzed: 115,
        detectedOpportunities: 1,
        executionSourceIds: ["bonobo"],
        popularityStates: [],
      }),
    );
    assert.match(markup, /data-commercial-summary/);
    assert.match(markup, /data-athena-picks/);
    assert.equal(markup.includes("77.77"), false);
    assert.match(markup, /49\.99/);

    const workspace = readFileSync(join(ROOT, "components/monitor/MonitorWorkspace.tsx"), "utf8");
    assert.match(workspace, /params\.set\("execution", executionJobId\)/);
    assert.match(workspace, /data-view-latest-available=\{newerPartialJobId\}/);
    assert.match(workspace, /openHistoricalIntelligence\(newerPartialJobId\)/);
    assert.match(workspace, /data-limited-coverage/);
    const route = readFileSync(join(ROOT, "app/api/monitor/[id]/commercial/route.ts"), "utf8");
    assert.match(route, /executionJobId/);
  });

  it("names the direct action in six languages", () => {
    const copies = [monitorCopyEn, monitorCopyFr, monitorCopyEs, monitorCopyIt, monitorCopyDe, monitorCopyPt];
    const labels = new Set(copies.map((copy) => copy.intelligence.viewLatestAvailable));
    assert.equal(labels.size, copies.length);
    assert.equal(monitorCopyEn.intelligence.viewLatestAvailable, "View latest available intelligence");
    for (const copy of copies) {
      assert.equal(copy.intelligence.viewLatestAvailable.trim().length > 0, true);
      assert.equal(copy.intelligence.newerPartialAvailable.trim().length > 0, true);
      assert.equal(copy.intelligence.limitedCoverage.trim().length > 0, true);
    }
  });
});
