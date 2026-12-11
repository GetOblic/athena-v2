/**
 * M6.7C L20. Explicit weekly provenance stays on the execution progress document.
 * Historical executions without it keep the completion-time cutoff.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";

import { buildInitialCursor, buildInitialSourceCoverage, emptyMonitorProgress } from "../../services/monitor/monitorExecution";
import { monitorContinuationProgress } from "../../services/monitor/monitorEngine";
import type { MonitorJob, WeeklyEvidenceProvenance } from "../../services/monitor/monitorTypes";
import { normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import { categoryKeyFromUrl } from "../../services/monitor/monitorWebsiteIdentity";
import type { SharedMonitorSource } from "../../services/monitor/monitorTypes";
import { weeklyCycleKeys } from "../../services/monitor/wsi/commercialProjection";
import {
  attachWeeklyEvidence,
  readWeeklyEvidence,
  retainWeeklyEvidence,
  weeklyRowsForExplicitEvidence,
} from "../../services/monitor/wsi/weeklyEvidenceProvenance";
import {
  buildWeeklyManifest,
  isoWeekCycleKey,
  weeklyProductFromObserved,
  type WeeklyIndicatorRecord,
} from "../../services/monitor/wsi/weeklyIndicator";
import { ORG_A, ORG_B, USER_A, completedCoverage, createClock, createFoundation, toscaneConfiguration } from "./helpers";

const NOW = "2026-12-17T08:00:00.000Z";
const LATER = "2026-12-18T08:00:00.000Z";
const PANTALONS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const SOURCE = "44444444-4444-4444-8444-444444444444";
const MANIFEST = "16161616-1616-4161-8161-161616161616";
const OTHER_MANIFEST = "17171717-1717-4171-8171-171717171717";

function provenance(manifestId: string, categoryKey: string, cycleKey: string, organizationId: string | null = null): WeeklyEvidenceProvenance {
  return {
    version: 1,
    sealedAt: NOW,
    refs: [
      {
        manifestId,
        sourceId: SOURCE,
        registeredSourceId: "toscane",
        organizationId,
        cycleKey,
        categoryKey,
      },
    ],
  };
}

function source(identity = normalizeSupportedWebsite("https://www.toscane-boutique.fr/")): SharedMonitorSource {
  return {
    id: SOURCE,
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
    createdAt: NOW,
    updatedAt: NOW,
  };
}

describe("weekly evidence provenance", () => {
  it("keeps explicit manifest identity across continuation and rejects a substitute", () => {
    const categoryKey = categoryKeyFromUrl(PANTALONS);
    const cycleKey = isoWeekCycleKey(NOW);
    const evidence = provenance(MANIFEST, categoryKey, cycleKey);
    const job = {
      sourceCoverage: [{ familiesDiscovered: 4, familiesAnalyzed: 2 }],
      progress: { ...emptyMonitorProgress(), familiesPersisted: 1, forceFresh: true, weeklyEvidence: evidence },
    } as MonitorJob;
    const continued = monitorContinuationProgress(job, LATER);
    assert.equal(continued.familiesDiscovered, 4);
    assert.equal(continued.forceFresh, true);
    assert.equal(continued.weeklyEvidence?.refs[0]?.manifestId, MANIFEST);
    assert.equal(continued.weeklyEvidence?.sealedAt, NOW);
    const substituted = retainWeeklyEvidence(
      { ...continued, weeklyEvidence: provenance(OTHER_MANIFEST, categoryKey, cycleKey) },
      job.progress,
    );
    assert.equal(substituted.weeklyEvidence?.refs[0]?.manifestId, MANIFEST);
    const bare = emptyMonitorProgress();
    assert.equal(retainWeeklyEvidence({ ...bare, weeklyEvidence: evidence }, bare).weeklyEvidence, undefined);
    assert.equal(readWeeklyEvidence(bare).kind, "legacy");
    assert.equal(readWeeklyEvidence({ weeklyEvidence: { version: 1, sealedAt: "later", refs: [] } }).kind, "unusable");
    const rows = [
      { categoryKeys: [categoryKey], createdAt: NOW, finalizedAt: NOW, reusedAt: null },
    ] as WeeklyIndicatorRecord[];
    assert.equal(
      weeklyRowsForExplicitEvidence({
        rows,
        sealedAt: NOW,
        allowedCategoryKeys: [categoryKey],
        manifestIdByCategory: new Map([[categoryKey, MANIFEST]]),
      }).length,
      1,
    );
    assert.equal(
      weeklyRowsForExplicitEvidence({
        rows,
        sealedAt: NOW,
        allowedCategoryKeys: [categoryKey],
        manifestIdByCategory: new Map([[categoryKey, null]]),
      }).length,
      0,
    );
  });

  it("seals the manifest a new execution consumed and leaves a historical execution on the cutoff", async () => {
    const clock = createClock(NOW);
    const { service, store } = createFoundation({
      clock,
      plans: { [ORG_A]: "full", [ORG_B]: "full" },
    });
    await store.ensureSharedSource(source());
    const categoryKey = categoryKeyFromUrl(PANTALONS);
    const cycleKey = isoWeekCycleKey(NOW);
    const manifest = buildWeeklyManifest({
      id: MANIFEST,
      sourceId: SOURCE,
      registeredSourceId: "toscane",
      cycleKey,
      coverageStatus: "complete",
      categoryKeys: [categoryKey],
      createdAt: NOW,
      finalizedAt: NOW,
    });
    const product = weeklyProductFromObserved({
      id: "18181818-1818-4181-8181-181818181818",
      sourceId: SOURCE,
      registeredSourceId: "toscane",
      familyId: "family-coat",
      canonicalUrl: "https://www.toscane-boutique.fr/fr/manteau.htm",
      cycleKey,
      acquiredAt: NOW,
      categoryKeys: [categoryKey],
      coverageStatus: "complete",
      colorIds: ["navy"],
      priceAmount: "80.00",
      currency: "EUR",
      variantRows: [],
      variants: [{ colorId: "navy", optionId: "38", ref: null, state: "AVAILABLE" }],
      popularity: null,
      prior: null,
      finalizedAt: NOW,
      createdAt: NOW,
    });
    await store.saveWeeklyIndicator(manifest);
    await store.saveWeeklyIndicator(product);
    const configuration = toscaneConfiguration({
      selection: { mode: "categories", categoryUrls: [PANTALONS] },
    });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration,
    });
    const historicalId = randomUUID();
    const historical: MonitorJob = {
      id: historicalId,
      organizationId: ORG_A,
      monitorId: monitor.id,
      status: "completed",
      configurationVersion: 1,
      configurationSnapshot: configuration,
      claimedBy: null,
      claimToken: null,
      claimedAt: null,
      claimExpiresAt: null,
      heartbeatAt: null,
      executionDeadlineAt: null,
      batchDeadlineAt: null,
      requestTimeoutMs: null,
      batchCompletedAt: null,
      cancellationRequestedAt: null,
      progress: emptyMonitorProgress(),
      sourceCoverage: buildInitialSourceCoverage(configuration),
      executionCursor: buildInitialCursor(configuration),
      errorCode: null,
      errorMessage: null,
      errorMetadata: null,
      attemptCount: 1,
      startedAt: NOW,
      completedAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
    };
    await store.insertJob(historical);
    const before = await service.readCommercialFamilyReadings(ORG_A, monitor.id, historicalId);
    assert.equal(before.some((item) => item.familyId === "family-coat"), true);
    const storedHistorical = await store.getJob(ORG_A, historicalId);
    assert.equal(storedHistorical?.progress.weeklyEvidence, undefined);

    const mismatched: MonitorJob = {
      ...historical,
      id: randomUUID(),
      progress: { ...emptyMonitorProgress(), weeklyEvidence: provenance(OTHER_MANIFEST, categoryKey, cycleKey) },
    };
    await store.insertJob(mismatched);
    const substituted = await service.readCommercialFamilyReadings(ORG_A, monitor.id, mismatched.id);
    assert.equal(substituted.some((item) => item.familyId === "family-coat"), false);
    assert.equal((await store.getJob(ORG_A, mismatched.id))?.progress.weeklyEvidence?.refs[0]?.manifestId, OTHER_MANIFEST);

    await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    const claimed = await service.claimNextMonitorJob();
    assert.ok(claimed);
    const sealed = await service.finalizeMonitorJob({
      jobId: claimed.job.id,
      claimToken: claimed.job.claimToken!,
      status: "completed",
      sourceCoverage: completedCoverage(claimed.job),
      progress: { ...claimed.job.progress, weeklyEvidence: provenance(OTHER_MANIFEST, categoryKey, cycleKey) },
    });
    assert.equal(sealed.progress.weeklyEvidence?.refs[0]?.manifestId, MANIFEST);
    assert.equal(sealed.progress.weeklyEvidence?.refs[0]?.organizationId, null);
    assert.equal(sealed.progress.weeklyEvidence?.refs[0]?.cycleKey, cycleKey);
    assert.equal(sealed.progress.weeklyEvidence?.refs[0]?.categoryKey, categoryKey);
    const sealedRead = await service.readCommercialFamilyReadings(ORG_A, monitor.id, sealed.id);
    assert.equal(sealedRead.some((item) => item.familyId === "family-coat"), true);

    const other = await service.createMonitor({
      organizationId: ORG_B,
      userId: USER_A,
      configuration: toscaneConfiguration({
        name: "Second tenant",
        selection: { mode: "categories", categoryUrls: [PANTALONS] },
      }),
    });
    await service.enqueueMonitorJob({ organizationId: ORG_B, monitorId: other.id });
    const otherClaim = await service.claimNextMonitorJob();
    assert.ok(otherClaim);
    const reused = await service.finalizeMonitorJob({
      jobId: otherClaim.job.id,
      claimToken: otherClaim.job.claimToken!,
      status: "cancelled",
      errorCode: "CANCELLED",
      errorMessage: "Cancellation was requested.",
      sourceCoverage: otherClaim.job.sourceCoverage,
    });
    assert.equal(reused.progress.weeklyEvidence?.refs[0]?.manifestId, MANIFEST);
    assert.equal((await store.listWeeklyProductIndicators(SOURCE, cycleKey, null)).length, 1);
    const continued = monitorContinuationProgress(reused, LATER);
    assert.equal(continued.weeklyEvidence?.refs[0]?.manifestId, MANIFEST);
  });

  it("does not expose private weekly evidence to another organization", async () => {
    const clock = createClock(NOW);
    const { service, store } = createFoundation({ clock, plans: { [ORG_A]: "full", [ORG_B]: "full" } });
    const identity = normalizeSupportedWebsite("https://www.bonoboplanet.com/");
    const sourceId = "19191919-1919-4191-8191-191919191919";
    await store.ensureSharedSource({
      id: sourceId,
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
      createdAt: NOW,
      updatedAt: NOW,
    });
    const categoryUrl = "https://www.bonoboplanet.com/robes-femme-sc_010800";
    const categoryKey = categoryKeyFromUrl(categoryUrl);
    const cycleKey = isoWeekCycleKey(NOW);
    const manifestId = "20202020-2020-4202-8202-202020202020";
    await store.saveWeeklyIndicator(
      buildWeeklyManifest({
        id: manifestId,
        sourceId,
        registeredSourceId: "bonobo",
        organizationId: ORG_A,
        cycleKey,
        coverageStatus: "complete",
        categoryKeys: [categoryKey],
        createdAt: NOW,
        finalizedAt: NOW,
      }),
    );
    await store.saveWeeklyIndicator(
      weeklyProductFromObserved({
        id: "21212121-2121-4121-8121-212121212121",
        sourceId,
        registeredSourceId: "bonobo",
        organizationId: ORG_A,
        familyId: "3612528222200",
        canonicalUrl: "https://www.bonoboplanet.com/robe-longue-36125282222001111.html",
        cycleKey,
        acquiredAt: NOW,
        categoryKeys: [categoryKey],
        coverageStatus: "complete",
        colorIds: ["noir"],
        priceAmount: "40.00",
        currency: "EUR",
        variantRows: [],
        variants: [{ colorId: "noir", optionId: "38", ref: null, state: "AVAILABLE" }],
        popularity: null,
        prior: null,
        finalizedAt: NOW,
        createdAt: NOW,
      }),
    );
    const configuration = {
      version: 1 as const,
      name: "Private Bonobo",
      objective: "Find families with several distinct colors.",
      sources: [
        {
          sourceId: "bonobo" as const,
          websiteUrl: "https://www.bonoboplanet.com/",
          selection: { mode: "categories" as const, categoryUrls: [categoryUrl] },
        },
      ],
      criterion: { id: "distinctColorPatternCount" as const, operator: "gte" as const, minimum: 3 },
    };
    const owned = await service.createMonitor({ organizationId: ORG_A, userId: USER_A, configuration });
    const foreign = await service.createMonitor({
      organizationId: ORG_B,
      userId: USER_A,
      configuration: { ...configuration, name: "Foreign Bonobo" },
    });
    const ownedJob: MonitorJob = {
      id: randomUUID(),
      organizationId: ORG_A,
      monitorId: owned.id,
      status: "completed",
      configurationVersion: 1,
      configurationSnapshot: configuration,
      claimedBy: null,
      claimToken: null,
      claimedAt: null,
      claimExpiresAt: null,
      heartbeatAt: null,
      executionDeadlineAt: null,
      batchDeadlineAt: null,
      requestTimeoutMs: null,
      batchCompletedAt: null,
      cancellationRequestedAt: null,
      progress: {
        ...emptyMonitorProgress(),
        weeklyEvidence: {
          version: 1,
          sealedAt: NOW,
          refs: [
            {
              manifestId,
              sourceId,
              registeredSourceId: "bonobo",
              organizationId: ORG_A,
              cycleKey,
              categoryKey,
            },
          ],
        },
      },
      sourceCoverage: buildInitialSourceCoverage(configuration),
      executionCursor: buildInitialCursor(configuration),
      errorCode: null,
      errorMessage: null,
      errorMetadata: null,
      attemptCount: 1,
      startedAt: NOW,
      completedAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
    };
    const foreignJob: MonitorJob = {
      ...ownedJob,
      id: randomUUID(),
      organizationId: ORG_B,
      monitorId: foreign.id,
      configurationSnapshot: { ...configuration, name: "Foreign Bonobo" },
    };
    await store.insertJob(ownedJob);
    await store.insertJob(foreignJob);
    const visible = await service.readCommercialFamilyReadings(ORG_A, owned.id, ownedJob.id);
    assert.equal(visible.some((item) => item.familyId === "3612528222200"), true);
    const hidden = await service.readCommercialFamilyReadings(ORG_B, foreign.id, foreignJob.id);
    assert.equal(hidden.some((item) => item.familyId === "3612528222200"), false);
    assert.equal((await store.listWeeklyProductIndicators(sourceId, cycleKey, ORG_A)).length, 1);
    assert.equal((await store.listWeeklyProductIndicators(sourceId, cycleKey, ORG_B)).length, 0);
  });

  it("keeps an oversized reference list intact and does not apply a shortened set", async () => {
    const cycles = weeklyCycleKeys(NOW);
    const cycleList = [cycles.current, cycles.previous, cycles.earlier];
    const urls = Array.from({ length: 33 }, (_, index) => `https://www.pamelascott.com/collections/c${index}`);
    const manifests = new Map<string, ReturnType<typeof buildWeeklyManifest>>();
    for (const url of urls) {
      const categoryKey = categoryKeyFromUrl(url);
      for (const cycleKey of cycleList) {
        manifests.set(
          `${cycleKey}\u0000${categoryKey}`,
          buildWeeklyManifest({
            id: randomUUID(),
            sourceId: SOURCE,
            registeredSourceId: "pamela-scott",
            cycleKey,
            coverageStatus: "complete",
            categoryKeys: [categoryKey],
            createdAt: NOW,
            finalizedAt: NOW,
          }),
        );
      }
    }
    assert.equal(manifests.size, 99);
    const job = {
      organizationId: ORG_A,
      configurationSnapshot: {
        sources: [{ sourceId: "pamela-scott", selection: { mode: "categories", categoryUrls: urls } }],
      },
      progress: emptyMonitorProgress(),
    } as MonitorJob;
    const sealed = await attachWeeklyEvidence({
      job,
      progress: emptyMonitorProgress(),
      sealedAt: NOW,
      store: {
        getSharedSourceByRegisteredId: async (registeredSourceId: string) =>
          registeredSourceId === "pamela-scott" ? { id: SOURCE, registeredSourceId: "pamela-scott" } : null,
        getWeeklyManifest: async (_sourceId: string, cycleKey: string, categoryKey?: string) =>
          manifests.get(`${cycleKey}\u0000${categoryKey ?? ""}`) ?? null,
      } as Parameters<typeof attachWeeklyEvidence>[0]["store"],
    });
    assert.equal(sealed.weeklyEvidence?.refs.length, 99);
    assert.equal(readWeeklyEvidence(sealed).kind, "unusable");
    const duplicate = provenance(MANIFEST, categoryKeyFromUrl(PANTALONS), cycles.current);
    const duplicated = readWeeklyEvidence({ weeklyEvidence: { ...duplicate, refs: [duplicate.refs[0], duplicate.refs[0]] } });
    assert.equal(duplicated.kind, "unusable");
    const invalid = readWeeklyEvidence({
      weeklyEvidence: { version: 1, sealedAt: NOW, refs: [{ ...duplicate.refs[0], manifestId: "not-a-uuid" }] },
    });
    assert.equal(invalid.kind, "unusable");
    const mixed = readWeeklyEvidence({
      weeklyEvidence: {
        version: 1,
        sealedAt: NOW,
        refs: [
          { ...duplicate.refs[0], organizationId: null },
          { ...provenance(OTHER_MANIFEST, categoryKeyFromUrl(PANTALONS), cycles.current, ORG_A).refs[0] },
        ],
      },
    });
    assert.equal(mixed.kind, "explicit");
    if (mixed.kind === "explicit") assert.equal(mixed.provenance.refs.length, 2);
    const continued = monitorContinuationProgress(
      { sourceCoverage: [], progress: sealed } as unknown as MonitorJob,
      LATER,
    );
    assert.equal(continued.weeklyEvidence?.refs.length, 99);
    assert.equal(
      weeklyRowsForExplicitEvidence({
        rows: [{ categoryKeys: [categoryKeyFromUrl(PANTALONS)], createdAt: NOW, finalizedAt: NOW, reusedAt: null }] as WeeklyIndicatorRecord[],
        sealedAt: NOW,
        allowedCategoryKeys: [categoryKeyFromUrl(PANTALONS)],
        manifestIdByCategory: new Map([[categoryKeyFromUrl(PANTALONS), null]]),
      }).length,
      0,
    );
  });
});
