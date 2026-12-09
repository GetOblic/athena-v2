/**
 * WSI-6E.1 weekly acquisition reliability.
 * Memory store only. The network double is the fixture fetch below.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import type { MonitorPageFetch } from "../../services/monitor/monitorAdapter";
import { createMemoryMonitorStore } from "../../services/monitor/monitorMemoryStore";
import type { MonitorJob, SharedMonitorSource } from "../../services/monitor/monitorTypes";
import { categoryKeyFromUrl, normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import { acquireWeeklySource } from "../../services/monitor/wsi/weeklyAcquisition";
import {
  applyWeeklyManifestHold,
  WEEKLY_OWNERSHIP_LEASE_MS,
  WEEKLY_OWNERSHIP_MAX_ATTEMPTS,
  weeklyManifestHold,
  type WeeklyProductRecord,
} from "../../services/monitor/wsi/weeklyIndicator";
import { runAthenaMonitorWorker } from "../../workers/athenaMonitorWorker";
import { ORG_A, USER_A, toscaneConfiguration } from "./helpers";

const SOURCE = "44444444-4444-4444-8444-444444444444";
const NOW = "2026-12-09T06:12:04.000Z";
const PANTALONS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const PAGE_2 = "https://www.toscane-boutique.fr/fr/pantalons-c-6-page-2.htm";
const PRODUCT_100 = "https://www.toscane-boutique.fr/fr/pantalons/toscane/a-p-100-coul-1.htm";
const PRODUCT_200 = "https://www.toscane-boutique.fr/fr/pantalons/toscane/b-p-200-coul-2.htm";
const OWNER = "55555555-5555-4555-8555-555555555555";

function productHtml(familyId: string, colorId: string): string {
  return `<html><head><script type="application/ld+json">{"@type":"Product","name":"Family ${familyId}","offers":{"price":"59.95","priceCurrency":"EUR"}}</script></head><body><ul>
<li id="p${familyId}-${colorId}" data-params="{ colorID: ${colorId}, colorLbl: 'Noir' }">Noir</li>
<li data-cID="${colorId}" class="btn btn-default" data-params="{ optionID: 10, ref: 'R10' }">38</li>
</ul></body></html>`;
}

function sortMarkup(): string {
  return `<ul id="tri"><li id="t-best" class="selected filter" data-value="ventes">Popularité</li></ul><input type="hidden" name="tri" value="ventes">`;
}

function catalog(requested: string[]): MonitorPageFetch {
  return async ({ url }) => {
    requested.push(url);
    const path = new URL(url).pathname;
    const tri = new URL(url).searchParams.get("tri");
    if (path.endsWith("/pantalons-c-6-page-2.htm")) {
      return { ok: true, finalUrl: url, status: 200, bodyText: `${sortMarkup()}<a href="${PRODUCT_200}">card</a>` };
    }
    if (path.endsWith("/pantalons-c-6.htm") && tri === "ventes") {
      return {
        ok: true,
        finalUrl: url,
        status: 200,
        bodyText: `${sortMarkup()}<a href="${PRODUCT_100}">card</a><link rel="next" href="${PAGE_2}">`,
      };
    }
    if (path.endsWith("/pantalons-c-6.htm")) {
      return { ok: true, finalUrl: url, status: 200, bodyText: `<a href="${PRODUCT_100}">a</a><a href="${PRODUCT_200}">b</a>` };
    }
    if (path.endsWith("-p-100-coul-1.htm")) return { ok: true, finalUrl: url, status: 200, bodyText: productHtml("100", "1") };
    if (path.endsWith("-p-200-coul-2.htm")) return { ok: true, finalUrl: url, status: 200, bodyText: productHtml("200", "2") };
    return { ok: false, finalUrl: url, status: 404, bodyText: null, errorCode: "FETCH_FAILED" };
  };
}

async function seededStore() {
  const store = createMemoryMonitorStore({ weeklyDemandPlans: { [ORG_A]: "full" } });
  const identity = normalizeSupportedWebsite("https://www.toscane-boutique.fr/");
  const source: SharedMonitorSource = {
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
  await store.ensureSharedSource(source);
  const configuration = toscaneConfiguration({
    selection: { mode: "categories", categoryUrls: [PANTALONS] },
  });
  await store.insertMonitor({
    id: "88888888-8888-4888-8888-888888888881",
    organizationId: ORG_A,
    name: configuration.name,
    configurationVersion: 1,
    configuration,
    lastSuccessfulJobId: null,
    lastSuccessfulAt: null,
    createdBy: USER_A,
    createdAt: NOW,
    updatedAt: NOW,
  });
  return store;
}

function later(milliseconds: number): string {
  return new Date(Date.parse(NOW) + milliseconds).toISOString();
}

describe("weekly acquisition reliability", () => {
  it("gives one owner the cycle and performs zero fetches for the loser", async () => {
    const store = await seededStore();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let ownerEntered = false;
    const counts = { owner: 0, loser: 0 };
    const owner = acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "toscane",
      fetchPage: async (page) => {
        counts.owner += 1;
        if (!ownerEntered) {
          ownerEntered = true;
          await held;
        }
        return catalog([])(page);
      },
    });
    await new Promise<void>((resolve) => {
      const timer = setInterval(() => {
        if (ownerEntered) {
          clearInterval(timer);
          resolve();
        }
      }, 5);
    });
    const loser = await acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "toscane",
      fetchPage: async (page) => {
        counts.loser += 1;
        return catalog([])(page);
      },
    });
    assert.equal(counts.loser, 0);
    assert.equal(loser.requests.length, 0);
    assert.equal(loser.reason, "ownership_held");
    assert.equal(loser.retryable, true);
    release();
    const owned = await owner;
    assert.equal(owned.action, "acquired");
    assert.ok(counts.owner > 0);
    const manifest = await store.getWeeklyManifest(SOURCE, "2026-W50");
    assert.equal(manifest?.coverageStatus, "complete");
    assert.ok(manifest?.finalizedAt);
  });

  it("recovers a crash before any product row is stored", async () => {
    const store = await seededStore();
    await assert.rejects(() =>
      acquireWeeklySource({
        store,
        now: NOW,
        registeredSourceId: "toscane",
        fetchPage: async (page) => {
          if (page.url.includes("-p-")) throw new Error("crash before product persistence");
          return catalog([])(page);
        },
      }),
    );
    assert.equal((await store.listWeeklyProductIndicators(SOURCE, "2026-W50")).length, 0);
    const open = await store.getWeeklyManifest(SOURCE, "2026-W50");
    assert.equal(open?.coverageStatus, "open");
    assert.equal(open?.finalizedAt, null);
    const closed = await acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "toscane",
      fetchPage: catalog([]),
    });
    assert.equal(closed.coverageStatus, "complete");
    assert.equal((await store.getWeeklyManifest(SOURCE, "2026-W50"))?.id, open?.id);
    assert.equal((await store.listWeeklyProductIndicators(SOURCE, "2026-W50")).length > 0, true);
  });

  it("keeps the first finalized product and finishes the cycle after a persistence crash", async () => {
    const store = await seededStore();
    const real = store.saveWeeklyIndicator.bind(store);
    let productSaves = 0;
    store.saveWeeklyIndicator = async (record) => {
      if (record.recordKind === "product") {
        productSaves += 1;
        if (productSaves === 1) {
          const saved = await real(record);
          throw new Error("persistence interrupted after first product");
        }
      }
      return real(record);
    };
    await assert.rejects(() =>
      acquireWeeklySource({
        store,
        now: NOW,
        registeredSourceId: "toscane",
        fetchPage: catalog([]),
      }),
    );
    store.saveWeeklyIndicator = real;
    const open = await store.getWeeklyManifest(SOURCE, "2026-W50");
    assert.equal(open?.coverageStatus, "open");
    const saved = (await store.listWeeklyProductIndicators(SOURCE, "2026-W50")).find(
      (record): record is WeeklyProductRecord => record.recordKind === "product",
    );
    assert.ok(saved?.finalizedAt);
    const before = JSON.stringify(saved);
    const retryRequests: string[] = [];
    const closed = await acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "toscane",
      fetchPage: catalog(retryRequests),
    });
    const after = (await store.listWeeklyProductIndicators(SOURCE, "2026-W50")).find(
      (record) => record.recordKind === "product" && record.familyId === saved?.familyId,
    );
    assert.equal(JSON.stringify(after), before);
    assert.equal(
      retryRequests.some((url) => url.includes(`-p-${saved?.familyId}-`)),
      false,
    );
    assert.equal(closed.coverageStatus, "complete");
    assert.notEqual(open?.coverageStatus, "complete");
    assert.equal((await store.listWeeklyProductIndicators(SOURCE, "2026-W50")).filter((record) => record.familyId === saved?.familyId).length, 1);
  });

  it("leaves a live lease untouched and resumes it after the lease expires", async () => {
    const store = await seededStore();
    const held = applyWeeklyManifestHold({
      existing: null,
      sourceId: SOURCE,
      registeredSourceId: "toscane",
      cycleKey: "2026-W50",
      categoryKeys: [categoryKeyFromUrl(PANTALONS)],
      ownerId: OWNER,
      now: NOW,
      leaseExpiresAt: later(WEEKLY_OWNERSHIP_LEASE_MS),
      attempts: 1,
      id: "66666666-6666-4666-8666-666666666666",
    });
    await store.saveWeeklyIndicator(held);
    const blocked: string[] = [];
    const busy = await acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "toscane",
      fetchPage: async ({ url }) => {
        blocked.push(url);
        throw new Error("loser fetched");
      },
    });
    assert.equal(blocked.length, 0);
    assert.equal(busy.reason, "ownership_held");
    assert.equal(weeklyManifestHold(await store.getWeeklyManifest(SOURCE, "2026-W50"))?.ownerId, OWNER);
    const recovered = await acquireWeeklySource({
      store,
      now: later(WEEKLY_OWNERSHIP_LEASE_MS + 1000),
      registeredSourceId: "toscane",
      fetchPage: catalog([]),
    });
    assert.equal(recovered.action, "acquired");
    assert.ok(recovered.requests.length > 0);
    const manifest = await store.getWeeklyManifest(SOURCE, "2026-W50");
    assert.equal(manifest?.finalizedAt != null, true);
    assert.equal(manifest?.coverageStatus, "complete");
  });

  it("reuses a finalized cycle without retailer requests", async () => {
    const store = await seededStore();
    const first = await acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "toscane",
      fetchPage: catalog([]),
    });
    assert.equal(first.action, "acquired");
    const again: string[] = [];
    const second = await acquireWeeklySource({
      store,
      now: later(60_000),
      registeredSourceId: "toscane",
      fetchPage: catalog(again),
    });
    assert.equal(second.action, "reused");
    assert.equal(again.length, 0);
    assert.equal(second.requests.length, 0);
  });

  it("stops scraping after the attempt bound and does not mark the cycle complete", async () => {
    const store = await seededStore();
    let fetches = 0;
    const fail: MonitorPageFetch = async () => {
      fetches += 1;
      throw new Error("retailer unavailable");
    };
    for (let attempt = 0; attempt < WEEKLY_OWNERSHIP_MAX_ATTEMPTS; attempt += 1) {
      await assert.rejects(() =>
        acquireWeeklySource({
          store,
          now: NOW,
          registeredSourceId: "toscane",
          fetchPage: fail,
        }),
      );
    }
    assert.equal(fetches, WEEKLY_OWNERSHIP_MAX_ATTEMPTS);
    const exhausted = await acquireWeeklySource({
      store,
      now: NOW,
      registeredSourceId: "toscane",
      fetchPage: fail,
    });
    assert.equal(fetches, WEEKLY_OWNERSHIP_MAX_ATTEMPTS);
    assert.equal(exhausted.reason, "retry_exhausted");
    assert.equal(exhausted.retryable, false);
    assert.equal(exhausted.coverageStatus, "failed");
    const manifest = await store.getWeeklyManifest(SOURCE, "2026-W50");
    assert.equal(manifest?.coverageStatus, "failed");
    assert.ok(manifest?.finalizedAt);
    const reused = await acquireWeeklySource({
      store,
      now: later(60_000),
      registeredSourceId: "toscane",
      fetchPage: fail,
    });
    assert.equal(fetches, WEEKLY_OWNERSHIP_MAX_ATTEMPTS);
    assert.equal(reused.action, "reused");
    assert.equal(reused.requests.length, 0);
  });

  it("keeps a delivered V1 job after a bounded manual weekly failure", async () => {
    const store = await seededStore();
    const jobId = "11111111-1111-4111-8111-111111111111";
    const delivered: MonitorJob = {
      id: jobId,
      organizationId: ORG_A,
      monitorId: "88888888-8888-4888-8888-888888888881",
      status: "completed",
      configurationVersion: 1,
      configurationSnapshot: toscaneConfiguration({
        selection: { mode: "categories", categoryUrls: [PANTALONS] },
      }),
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
      progress: { version: 1, familiesDiscovered: 0, familiesAnalyzed: 0, familiesPersisted: 0 },
      sourceCoverage: [],
      executionCursor: { version: 1, sources: [] },
      errorCode: null,
      errorMessage: null,
      errorMetadata: null,
      attemptCount: 1,
      startedAt: NOW,
      completedAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
    };
    await store.insertJob(delivered);
    let fetches = 0;
    let polls = 0;
    let stopping = false;
    const originalError = console.error;
    console.error = () => undefined;
    try {
      await runAthenaMonitorWorker({
        service: {
          async claimNextMonitorJob() {
            polls += 1;
            if (polls > WEEKLY_OWNERSHIP_MAX_ATTEMPTS + 1) {
              stopping = true;
              return null;
            }
            return { disposition: "claimed", job: { ...delivered, status: "processing" } };
          },
          async yieldMonitorJob() {
            return null;
          },
        } as never,
        store,
        weeklyAcquisition: { enabled: true, registeredSourceId: "toscane" },
        shouldStop: () => stopping,
        sleep: async () => undefined,
        pollIntervalMs: 1,
        now: () => new Date(NOW),
        fetchPage: async () => {
          fetches += 1;
          throw new Error("weekly fetch failed");
        },
        resources: { close() {} } as never,
        closeOnStop: false,
      });
    } finally {
      console.error = originalError;
    }
    assert.equal(fetches, WEEKLY_OWNERSHIP_MAX_ATTEMPTS);
    assert.equal((await store.getJobById(jobId))?.status, "completed");
    assert.equal((await store.getJobById(jobId))?.errorCode, null);
    const manifest = await store.getWeeklyManifest(SOURCE, "2026-W50");
    assert.equal(manifest?.coverageStatus, "failed");
    assert.notEqual(manifest?.coverageStatus, "complete");
  });

  it("preserves the accepted Athena Pick badge", () => {
    const card = readFileSync("components/monitor/IntelligenceProductCard.tsx", "utf8");
    const copy = readFileSync("lib/tenantI18n/monitorCopy.ts", "utf8");
    assert.match(card, /function PickBadge/);
    assert.match(copy, /pickBadge: "Athena Pick"/);
  });
});
