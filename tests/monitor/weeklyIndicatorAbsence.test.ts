/**
 * V1 intelligence when the weekly indicators migration has not been applied.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import { createMemoryMonitorStore } from "../../services/monitor/monitorMemoryStore";
import { createMonitorService } from "../../services/monitor/monitorService";
import type { MonitorStore } from "../../services/monitor/monitorStore";
import { createSupabaseMonitorStore } from "../../services/monitor/monitorSupabaseStore";
import { readCommercialObservations, readResults } from "../../services/monitor/monitorCustomerApi";
import { normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import type { SharedMonitorSource } from "../../services/monitor/monitorTypes";
import { ORG_A, USER_A, completedCoverage, observationDraft, toscaneConfiguration } from "./helpers";

const SOURCE = "44444444-4444-4444-8444-444444444444";
const PANTALONS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const MISSING = {
  code: "PGRST205",
  message: "Could not find the table 'public.athena_monitor_weekly_indicators' in the schema cache",
};

function weeklyClient(error: { code: string; message: string } | null, data: unknown = []) {
  const result = { data: error ? null : data, error };
  return {
    from(table: string) {
      if (table !== "athena_monitor_weekly_indicators") throw new Error(`unexpected table ${table}`);
      const builder = {
        select() {
          return builder;
        },
        eq() {
          return builder;
        },
        is() {
          return builder;
        },
        order() {
          return builder;
        },
        maybeSingle() {
          return Promise.resolve(result);
        },
        then(resolve: (value: typeof result) => unknown, reject?: (reason: unknown) => unknown) {
          return Promise.resolve(result).then(resolve, reject);
        },
      };
      return builder;
    },
    rpc() {
      throw new Error("weekly absence check does not use rpc");
    },
  };
}

async function categoryService(error: { code: string; message: string } | null) {
  const memory = createMemoryMonitorStore();
  const remote = await createSupabaseMonitorStore(weeklyClient(error) as never);
  const store: MonitorStore = {
    ...memory,
    listWeeklyProductIndicators: (sourceId, cycleKey) => remote.listWeeklyProductIndicators(sourceId, cycleKey),
    getWeeklyManifest: (sourceId, cycleKey) => remote.getWeeklyManifest(sourceId, cycleKey),
  };
  const service = createMonitorService({
    store,
    resolvePlan: async () => "full",
    requireOrganizationContext: async () => ({ organizationId: ORG_A, userId: USER_A }),
  });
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
    createdAt: "2026-12-09T06:00:00.000Z",
    updatedAt: "2026-12-09T06:00:00.000Z",
  };
  await store.ensureSharedSource(source);
  const monitor = await service.createMonitor({
    organizationId: ORG_A,
    userId: USER_A,
    configuration: toscaneConfiguration({
      selection: { mode: "categories", categoryUrls: [PANTALONS] },
    }),
  });
  return { service, monitor };
}

describe("weekly indicators before migration", () => {
  it("treats only the absent weekly table as no V2 evidence", async () => {
    const missing = await createSupabaseMonitorStore(weeklyClient(MISSING) as never);
    assert.deepEqual(await missing.listWeeklyProductIndicators(SOURCE, "2026-W50"), []);
    const undefinedTable = await createSupabaseMonitorStore(
      weeklyClient({
        code: "42P01",
        message: 'relation "athena_monitor_weekly_indicators" does not exist',
      }) as never,
    );
    assert.deepEqual(await undefinedTable.listWeeklyProductIndicators(SOURCE, "2026-W50"), []);
    await assert.rejects(
      () => missing.getWeeklyManifest(SOURCE, "2026-W50"),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "PERSISTENCE_FAILED",
    );

    const denied = await createSupabaseMonitorStore(
      weeklyClient({
        code: "42501",
        message: "permission denied for table athena_monitor_weekly_indicators",
      }) as never,
    );
    await assert.rejects(
      () => denied.listWeeklyProductIndicators(SOURCE, "2026-W50"),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "PERSISTENCE_FAILED",
    );
    const otherTable = await createSupabaseMonitorStore(
      weeklyClient({
        code: "PGRST205",
        message: "Could not find the table 'public.athena_monitor_jobs' in the schema cache",
      }) as never,
    );
    await assert.rejects(
      () => otherTable.listWeeklyProductIndicators(SOURCE, "2026-W50"),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "PERSISTENCE_FAILED",
    );
  });

  it("keeps V1 picks, shortlist, and history filters when the weekly table is absent", async () => {
    const { service, monitor } = await categoryService(MISSING);
    const queued = await service.enqueueMonitorJob({
      organizationId: ORG_A,
      monitorId: monitor.id,
      forceFresh: true,
    });
    const claimed = await service.claimNextMonitorJob();
    assert.ok(claimed);
    await service.persistMonitorObservations({
      jobId: claimed.job.id,
      claimToken: claimed.job.claimToken!,
      observations: [observationDraft("leader", 4, { productName: "Leader", priceAmount: "80.00" })],
    });
    await service.finalizeMonitorJob({
      jobId: claimed.job.id,
      claimToken: claimed.job.claimToken!,
      status: "completed",
      sourceCoverage: completedCoverage(claimed.job),
    });

    const commercial = await readCommercialObservations(service, monitor.id);
    assert.deepEqual(commercial.readings, []);
    assert.equal(commercial.networkRequests, 0);
    const page = await readResults(
      service,
      queued.id,
      new URLSearchParams({ sort: "price_asc", level: "all", page: "1" }),
    );
    assert.equal(page.results.length, 1);
    assert.equal(page.results[0]?.productName, "Leader");
    assert.deepEqual(
      page.picks.map((item) => item.result.productName),
      ["Leader"],
    );
    assert.equal(page.picks[0]?.reading, null);
    assert.deepEqual(page.watching, []);
    assert.equal(page.networkRequests, 0);

    const denied = await categoryService({
      code: "42501",
      message: "permission denied for table athena_monitor_weekly_indicators",
    });
    await assert.rejects(
      () => readCommercialObservations(denied.service, denied.monitor.id),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "PERSISTENCE_FAILED",
    );
  });
});
