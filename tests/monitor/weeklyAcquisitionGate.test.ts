/**
 * WSI-6D weekly acquisition gate.
 * The worker stays on V1 claims unless the process gate is Toscane.
 * An enabled gate does not acquire while idle.
 * Memory store only. No network.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createMemoryMonitorStore } from "../../services/monitor/monitorMemoryStore";
import {
  weeklyAcquisitionGate,
  weeklyScheduleEnabled,
  weeklyScheduledAcquisitionDue,
  type WeeklyAcquisitionGate,
} from "../../services/monitor/wsi/weeklyAcquisitionGate";
import { runAthenaMonitorWorker } from "../../workers/athenaMonitorWorker";

function gateEnv(value: string | undefined): Record<string, string | undefined> {
  return { ATHENA_MONITOR_WEEKLY_ACQUISITION: value };
}

async function idlePolls(weekly: WeeklyAcquisitionGate | undefined): Promise<{ reads: number; fetches: number }> {
  const store = createMemoryMonitorStore();
  const original = store.listWeeklyDemandMonitors.bind(store);
  let reads = 0;
  store.listWeeklyDemandMonitors = async () => {
    reads += 1;
    return original();
  };
  let fetches = 0;
  let polls = 0;
  let stopping = false;
  await runAthenaMonitorWorker({
    service: {
      async claimNextMonitorJob() {
        polls += 1;
        if (polls >= 2) stopping = true;
        return null;
      },
      async yieldMonitorJob() {
        return null;
      },
    } as never,
    store,
    weeklyAcquisition: weekly,
    shouldStop: () => stopping,
    sleep: async () => undefined,
    pollIntervalMs: 1,
    fetchPage: async () => {
      fetches += 1;
      throw new Error("network");
    },
    resources: { close() {} } as never,
    closeOnStop: false,
  });
  return { reads, fetches };
}

describe("weekly acquisition gate", () => {
  it("stays off unless the value is exactly Toscane", () => {
    assert.deepEqual(weeklyAcquisitionGate({}), { enabled: false, registeredSourceId: null, registeredSourceIds: [] });
    assert.deepEqual(weeklyAcquisitionGate(gateEnv(undefined)), { enabled: false, registeredSourceId: null, registeredSourceIds: [] });
    for (const value of ["", "1", "true", "yes", "on", "all", "breal", "bonobo", "cache-cache", "toscane,breal", "weekly"]) {
      assert.equal(weeklyAcquisitionGate(gateEnv(value)).enabled, false, value);
    }
    assert.deepEqual(weeklyAcquisitionGate(gateEnv("toscane")), {
      enabled: true,
      registeredSourceId: "toscane",
      registeredSourceIds: ["toscane"],
    });
    assert.deepEqual(weeklyAcquisitionGate(gateEnv("  Toscane  ")), {
      enabled: true,
      registeredSourceId: "toscane",
      registeredSourceIds: ["toscane"],
    });
    assert.deepEqual(weeklyAcquisitionGate(gateEnv("toscane,armand-thiery")), {
      enabled: true,
      registeredSourceId: "toscane",
      registeredSourceIds: ["toscane", "armand-thiery"],
    });
    assert.deepEqual(weeklyAcquisitionGate(gateEnv("armand-thiery")), {
      enabled: true,
      registeredSourceId: "armand-thiery",
      registeredSourceIds: ["armand-thiery"],
    });
  });

  it("does not leave the V1 claim loop when the gate is off", async () => {
    const absent = await idlePolls(undefined);
    assert.deepEqual(absent, { reads: 0, fetches: 0 });
    const disabled = await idlePolls({ enabled: false, registeredSourceId: null });
    assert.deepEqual(disabled, { reads: 0, fetches: 0 });
    const other = await idlePolls({ enabled: true, registeredSourceId: "breal" } as unknown as WeeklyAcquisitionGate);
    assert.deepEqual(other, { reads: 0, fetches: 0 });
  });

  it("does not acquire while idle when the Toscane gate is on", async () => {
    const enabled = await idlePolls({ enabled: true, registeredSourceId: "toscane" });
    assert.deepEqual(enabled, { reads: 0, fetches: 0 });
  });

  it("keeps the schedule switch off unless the value is exactly on", () => {
    assert.equal(weeklyScheduleEnabled({}), false);
    assert.equal(weeklyScheduleEnabled({ ATHENA_MONITOR_WEEKLY_SCHEDULE: undefined }), false);
    for (const value of ["", "1", "true", "yes", "ON", "On", "off", "weekly", "toscane"]) {
      assert.equal(weeklyScheduleEnabled({ ATHENA_MONITOR_WEEKLY_SCHEDULE: value }), false, value);
    }
    assert.equal(weeklyScheduleEnabled({ ATHENA_MONITOR_WEEKLY_SCHEDULE: "on" }), true);
  });

  it("opens the Paris weekly window at Monday 14:00 and stays closed before it", () => {
    assert.equal(weeklyScheduledAcquisitionDue(new Date("2026-01-12T12:59:00.000Z")), false);
    assert.equal(weeklyScheduledAcquisitionDue(new Date("2026-01-12T13:00:00.000Z")), true);
    assert.equal(weeklyScheduledAcquisitionDue(new Date("2026-07-13T11:59:00.000Z")), false);
    assert.equal(weeklyScheduledAcquisitionDue(new Date("2026-07-13T12:00:00.000Z")), true);
    assert.equal(weeklyScheduledAcquisitionDue(new Date("2026-01-11T23:30:00.000Z")), false);
    assert.equal(weeklyScheduledAcquisitionDue(new Date("2026-07-12T22:30:00.000Z")), false);
    assert.equal(weeklyScheduledAcquisitionDue(new Date("2026-01-14T10:00:00.000Z")), true);
    assert.equal(weeklyScheduledAcquisitionDue(new Date("2026-01-18T22:59:00.000Z")), true);
    assert.equal(weeklyScheduledAcquisitionDue(new Date("2026-01-18T23:00:00.000Z")), false);
  });

  it("does not acquire while idle when the allowlist is on and the schedule is off", async () => {
    const store = createMemoryMonitorStore();
    const original = store.listWeeklyDemandMonitors.bind(store);
    let reads = 0;
    store.listWeeklyDemandMonitors = async () => {
      reads += 1;
      return original();
    };
    let fetches = 0;
    let polls = 0;
    let stopping = false;
    await runAthenaMonitorWorker({
      service: {
        async claimNextMonitorJob() {
          polls += 1;
          if (polls >= 2) stopping = true;
          return null;
        },
        async yieldMonitorJob() {
          return null;
        },
      } as never,
      store,
      weeklyAcquisition: {
        enabled: true,
        registeredSourceId: "toscane",
        registeredSourceIds: ["toscane", "armand-thiery", "pamela-scott"],
      },
      weeklySchedule: false,
      shouldStop: () => stopping,
      sleep: async () => undefined,
      pollIntervalMs: 1,
      now: () => new Date("2026-01-12T13:00:00.000Z"),
      fetchPage: async () => {
        fetches += 1;
        throw new Error("network");
      },
      resources: { close() {} } as never,
      closeOnStop: false,
    });
    assert.equal(reads, 0);
    assert.equal(fetches, 0);
  });

  it("does not acquire for a terminal claim", async () => {
    const store = createMemoryMonitorStore();
    const original = store.listWeeklyDemandMonitors.bind(store);
    let reads = 0;
    store.listWeeklyDemandMonitors = async () => {
      reads += 1;
      return original();
    };
    let polls = 0;
    let stopping = false;
    await runAthenaMonitorWorker({
      service: {
        async claimNextMonitorJob() {
          polls += 1;
          if (polls >= 2) {
            stopping = true;
            return null;
          }
          return {
            disposition: "claimed",
            job: {
              id: "11111111-1111-4111-8111-111111111111",
              status: "completed",
              progress: {},
            },
          };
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
      fetchPage: async () => {
        throw new Error("network");
      },
      resources: { close() {} } as never,
      closeOnStop: false,
    });
    assert.equal(reads, 0);
  });
});
