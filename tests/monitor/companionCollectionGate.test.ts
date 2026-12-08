import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, it } from "node:test";

import { FloatingIntelligenceTasks } from "../../components/monitor/FloatingIntelligenceTasks";
import {
  assistedAnalysisState,
  browserJobStartPlan,
  collectionCommandFailure,
  companionCollectionReadiness,
} from "../../lib/monitor/companionCollection";
import { floatingTaskResultJobId, opportunityBaselineJob } from "../../lib/monitor/monitorNavigation";
import type { MonitorProgressView } from "../../lib/monitor/monitorWorkspaceModel";
import { getTenantMessages } from "../../lib/tenantI18n/getTenantMessages";
import {
  claimCollectionTurn,
  collectionEpoch,
  planCollectionAdmission,
  planCollectionTab,
  planNavigationAbort,
  planServerContinuation,
  readServerAssignment,
  releaseCollectionTurn,
  resetCollectionAdmissionForTests,
  type CollectionOwnership,
} from "../../prototype/monitor/chrome-companion/src/collectionAdmission";
import { dispatchCompanionCommand, type CompanionCommandDeps } from "../../prototype/monitor/chrome-companion/src/commandDispatch";
import { COMPANION_PROTOCOL_VERSION } from "../../prototype/monitor/chrome-companion/src/commandProtocol";
import {
  continueSettledCollection,
  executeAssignedCollection,
  noteAssignedCancellation,
  type CollectionRuntimeDeps,
} from "../../prototype/monitor/chrome-companion/src/collectionRuntime";
import { ORGANIZATION_LANGUAGES } from "../../services/organizationLanguage";

const CREDENTIAL = "66666666-6666-4666-8666-666666666666";
const BONOBO = "https://bonoboplanet.com/femme/jeans";
const BREAL = "https://breal.net/bijoux-femme";
const CACHE = "https://cache-cache.fr/robes";
const SENDER = "https://athena-v2.getoblic.com/monitor";

beforeEach(() => resetCollectionAdmissionForTests());

function code(result: Record<string, unknown>): string | undefined {
  const error = result.error as { code?: string } | undefined;
  return error?.code;
}

function assignment(sourceId: string, url: string, patch: Record<string, unknown> = {}) {
  return {
    ok: true,
    assignment: {
      jobId: "job-1",
      sourceId,
      categoryUrls: [url],
      cancellationRequested: false,
      ...patch,
    },
  };
}

function binding(kind: "bound" | "mismatch" | "revoked" = "bound") {
  if (kind === "mismatch") return { ok: false, error: { code: "ACCOUNT_MISMATCH" } };
  if (kind === "revoked") return { ok: false, error: { code: "CREDENTIAL_REVOKED" } };
  return { ok: true, bound: true, credentialId: CREDENTIAL };
}

function ownership(patch: Partial<CollectionOwnership> = {}): CollectionOwnership {
  return {
    version: 1,
    requestId: "request-1",
    jobId: "job-1",
    sourceId: "bonobo",
    generation: 4,
    owner: "athena",
    phase: "running",
    tabId: 7,
    admittedAt: "2026-12-08T08:00:00.000Z",
    continuationAllowed: true,
    ...patch,
  };
}

function supervision(sourceId: string, phase: "collecting" | "finalizing" | "settled" | "interrupted", generation = 4) {
  return {
    jobId: "job-1",
    sourceId,
    monitorId: "monitor-1",
    monitorName: "Spring",
    tabId: 7,
    generation,
    contract: "m38j",
    startedAt: "2026-12-08T09:00:00.000Z",
    absoluteCapAt: null,
    lastProgressAt: "2026-12-08T09:10:00.000Z",
    phase,
    finishAttempts: 0,
  };
}

function harness(input: {
  session: unknown;
  binding?: unknown;
  supervision?: unknown;
  ownership?: unknown;
  discovery?: unknown;
  alive?: boolean | "unknown";
  epoch?: number;
  tabUrl?: string;
  quarantine?: unknown;
  onSession?: () => void;
}) {
  const opened: string[] = [];
  const navigated: string[] = [];
  const injected: number[] = [];
  const started: number[] = [];
  let stored = input.ownership ?? null;
  let currentUrl = input.tabUrl ?? BONOBO;
  const deps: CollectionRuntimeDeps = {
    readSession: async () => {
      input.onSession?.();
      return input.session;
    },
    ...(input.quarantine ? { readQuarantine: async () => input.quarantine } : {}),
    readBinding: async () => input.binding ?? binding(),
    readCredential: async () => ({ token: "stored" }),
    permission: async () => "granted",
    readSupervision: async () => input.supervision ?? null,
    ping: async () => input.alive === true,
    readOwnership: async () => stored,
    writeOwnership: async (record) => {
      stored = record;
    },
    readDiscovery: async () => input.discovery ?? null,
    readOwnedTab: async () => null,
    writeOwnedTab: async () => undefined,
    readTab: async (tabId) => ({ id: tabId, url: currentUrl, status: "complete" }),
    openTab: async (url) => {
      opened.push(url);
      currentUrl = url;
      return 11;
    },
    navigateTab: async (_tabId, url) => {
      navigated.push(url);
      currentUrl = url;
      return true;
    },
    focusTab: async () => true,
    readPageToken: async () => null,
    stampToken: async () => undefined,
    inject: async (tabId) => {
      injected.push(tabId);
      return true;
    },
    startCollector: (tabId) => {
      started.push(tabId);
    },
    epoch: () => input.epoch ?? collectionEpoch(),
    now: () => Date.parse("2026-12-08T10:00:00.000Z"),
    delay: async () => undefined,
    readyMs: 20,
    newToken: () => "a".repeat(32),
  };
  return { deps, opened, navigated, injected, started, ownership: () => stored };
}

describe("pre-execution validation", () => {
  const ready = {
    version: "0.4.0",
    protocolVersion: 1,
    workspaceBinding: "bound",
    connectionState: "accepted",
    retailerPermissions: { bonobo: "granted", breal: "granted", "cache-cache": "granted" },
    requiredSourceIds: ["bonobo", "breal"],
    activeCollection: false,
    activeDiscovery: false,
  };

  it("blocks enqueue when a known companion prerequisite fails", () => {
    assert.equal(companionCollectionReadiness(ready).ok, true);
    assert.equal(companionCollectionReadiness({ ...ready, version: "0.3.5" }).ok, false);
    assert.equal(companionCollectionReadiness({ ...ready, protocolVersion: 2 }).ok, false);
    assert.equal(companionCollectionReadiness({ ...ready, workspaceBinding: "unverified" }).ok, false);
    assert.equal(companionCollectionReadiness({ ...ready, retailerPermissions: { ...ready.retailerPermissions, breal: "missing" } }).ok, false);
    assert.equal(companionCollectionReadiness({ ...ready, activeCollection: true }).ok, false);
    assert.equal(companionCollectionReadiness({ ...ready, activeDiscovery: true }).ok, false);
    assert.equal(browserJobStartPlan({ readinessOk: false, activeJob: null }).action, "blocked");
  });

  it("resumes a created job instead of enqueueing another after a failed start", () => {
    const plan = browserJobStartPlan({
      readinessOk: true,
      activeJob: { id: "job-1", status: "processing", cancellationRequested: false },
    });
    assert.deepEqual(plan, { action: "resume", jobId: "job-1" });
    assert.equal(browserJobStartPlan({ readinessOk: true, activeJob: null }).action, "enqueue");
  });
});

describe("server assignment authority", () => {
  it("rejects a foreign retailer URL before any tab is opened", async () => {
    const foreign = harness({ session: assignment("bonobo", "https://evil.example/jeans") });
    const result = await executeAssignedCollection({
      command: "collect-assigned",
      requestId: "foreign",
      owner: "athena",
      epoch: 0,
      deps: foreign.deps,
    });
    assert.equal(code(result), "ASSIGNMENT_REJECTED");
    assert.deepEqual(foreign.opened, []);
    assert.deepEqual(foreign.injected, []);
    const parsed = readServerAssignment(assignment("breal", "https://bonoboplanet.com/femme"));
    assert.equal(parsed.ok, false);
  });

  it("does not open a tab or read the assignment while a quarantine record is present", async () => {
    let sessions = 0;
    const run = harness({
      session: assignment("bonobo", BONOBO),
      supervision: supervision("bonobo", "settled"),
      quarantine: {
        version: 1,
        reason: "revocation_unconfirmed",
        athenaOrigin: "https://athena-v2.getoblic.com",
        credentialId: null,
        quarantinedAt: "2026-12-08T12:00:00.000Z",
      },
      onSession: () => {
        sessions += 1;
      },
    });
    const started = await executeAssignedCollection({
      command: "collect-assigned",
      requestId: "quarantine-start",
      owner: "athena",
      epoch: 0,
      deps: run.deps,
    });
    const continued = await continueSettledCollection({
      requestId: "quarantine-continue",
      jobId: "job-1",
      sourceId: "breal",
      generation: 4,
      deps: run.deps,
    });
    assert.equal(code(started), "CREDENTIAL_QUARANTINED");
    assert.equal(code(continued), "CREDENTIAL_QUARANTINED");
    assert.equal(sessions, 0);
    assert.deepEqual(run.opened, []);
    assert.deepEqual(run.injected, []);
  });

  it("opens only the server category URL and starts the existing collector", async () => {
    const run = harness({ session: assignment("bonobo", BONOBO) });
    const result = await executeAssignedCollection({
      command: "collect-assigned",
      requestId: "start-1",
      owner: "athena",
      epoch: 0,
      deps: run.deps,
    });
    assert.equal(result.ok, true);
    assert.deepEqual(run.opened, [BONOBO]);
    assert.deepEqual(run.injected, [11]);
    assert.deepEqual(run.started, [11]);
    assert.equal((run.ownership() as CollectionOwnership).continuationAllowed, true);
    assert.equal((run.ownership() as CollectionOwnership).sourceId, "bonobo");
  });
});

describe("serialized admission and durable ownership", () => {
  it("serializes two admissions in one worker", async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const deps = {
      readCredential: async () => null,
      rememberPairing: async () => undefined,
      forgetPairing: async () => undefined,
      readSupervision: async () => null,
      probeCredential: async () => ({ ok: true }),
      retailerPermission: async () => "granted" as const,
      runCollection: async () => {
        await gate;
        return { protocol: COMPANION_PROTOCOL_VERSION, requestId: "held", command: "collect-assigned", ok: true };
      },
    } satisfies Partial<CompanionCommandDeps>;
    const first = dispatchCompanionCommand({
      message: { type: "companion-command", protocol: COMPANION_PROTOCOL_VERSION, requestId: "tab-a", command: "collect-assigned", payload: {} },
      senderOrigin: SENDER,
      deps: deps as CompanionCommandDeps,
    });
    const second = await dispatchCompanionCommand({
      message: { type: "companion-command", protocol: COMPANION_PROTOCOL_VERSION, requestId: "tab-b", command: "collect-assigned", payload: {} },
      senderOrigin: SENDER,
      deps: deps as CompanionCommandDeps,
    });
    assert.equal(code(second), "COLLECTION_ACTIVE");
    release();
    assert.equal((await first).ok, true);
  });

  it("does not replace a live collector because its ownership is old", () => {
    const decision = planCollectionAdmission({
      existing: ownership({ admittedAt: "2026-12-07T00:00:00.000Z" }),
      supervision: { phase: "collecting", jobId: "job-1", sourceId: "bonobo", generation: 4 },
      collectorAlive: true,
      requestId: "other-tab",
      owner: "popup",
      command: "collect-assigned",
      server: { jobId: "job-1", sourceId: "bonobo", cancelled: false },
      discoveryActive: false,
      nowIso: "2026-12-08T12:00:00.000Z",
    });
    assert.equal(decision.action, "reject");
  });

  it("recovers a stale collector and rejects discovery and popup races", () => {
    const stale = planCollectionAdmission({
      existing: ownership(),
      supervision: { phase: "collecting", jobId: "job-1", sourceId: "bonobo", generation: 4 },
      collectorAlive: false,
      requestId: "resume",
      owner: "athena",
      command: "collect-assigned",
      server: { jobId: "job-1", sourceId: "bonobo", cancelled: false },
      discoveryActive: false,
      nowIso: "2026-12-08T12:00:00.000Z",
    });
    assert.equal(stale.action, "admit");
    const discovery = planCollectionAdmission({
      existing: null,
      supervision: null,
      collectorAlive: false,
      requestId: "discover-race",
      owner: "athena",
      command: "collect-assigned",
      server: { jobId: "job-1", sourceId: "bonobo", cancelled: false },
      discoveryActive: true,
      nowIso: "2026-12-08T12:00:00.000Z",
    });
    assert.deepEqual(discovery, { action: "reject", code: "DISCOVERY_ACTIVE" });
    const duplicate = planCollectionAdmission({
      existing: ownership({ requestId: "athena-start" }),
      supervision: { phase: "collecting", jobId: "job-1", sourceId: "bonobo", generation: 4 },
      collectorAlive: true,
      requestId: "popup-start",
      owner: "popup",
      command: "collect-assigned",
      server: { jobId: "job-1", sourceId: "bonobo", cancelled: false },
      discoveryActive: false,
      nowIso: "2026-12-08T12:00:00.000Z",
    });
    assert.equal(duplicate.action, "reject");
  });

  it("joins the same request without a second collector", () => {
    const joined = planCollectionAdmission({
      existing: ownership({ requestId: "same" }),
      supervision: { phase: "collecting", jobId: "job-1", sourceId: "bonobo", generation: 4 },
      collectorAlive: true,
      requestId: "same",
      owner: "athena",
      command: "collect-assigned",
      server: { jobId: "job-1", sourceId: "bonobo", cancelled: false },
      discoveryActive: false,
      nowIso: "2026-12-08T12:00:00.000Z",
    });
    assert.equal(joined.action, "join");
  });
});

describe("automatic retailer transitions", () => {
  it("continues only after the server assigns the next retailer", async () => {
    const urls = [BONOBO, BREAL, CACHE];
    const sources = ["bonobo", "breal", "cache-cache"] as const;
    const opened: string[] = [];
    for (let index = 0; index < sources.length; index += 1) {
      const current = sources[index]!;
      const next = sources[index + 1];
      const run = harness({
        session: next ? assignment(next, urls[index + 1]!) : { ok: false, error: { code: "NOT_FOUND" } },
        supervision: supervision(current, "settled"),
        ownership: ownership({ sourceId: current, continuationAllowed: true }),
        alive: false,
      });
      const result = await continueSettledCollection({
        requestId: `next-${current}`,
        jobId: "job-1",
        sourceId: current,
        generation: 4,
        deps: run.deps,
      });
      if (next) {
        assert.equal(result.ok, true, current);
        opened.push(...run.opened);
      } else {
        assert.equal(code(result), "EXECUTION_STOPPED");
        assert.deepEqual(run.opened, []);
      }
    }
    assert.deepEqual(opened, [BREAL, CACHE]);
  });

  it("does not treat a partial retailer as the next one", () => {
    assert.equal(
      planServerContinuation({
        continuationAllowed: true,
        supervision: { phase: "settled", jobId: "job-1", sourceId: "bonobo", generation: 4 },
        collectorAlive: false,
        server: { jobId: "job-1", sourceId: "bonobo", cancelled: false },
        bindingOk: true,
      }),
      "stop",
    );
    assert.equal(
      planServerContinuation({
        continuationAllowed: true,
        supervision: { phase: "settled", jobId: "job-1", sourceId: "bonobo", generation: 4 },
        collectorAlive: false,
        server: { jobId: "job-1", sourceId: "breal", cancelled: false },
        bindingOk: true,
      }),
      "continue",
    );
  });

  it("rejects a second continuation while the next collector is already owned", () => {
    const decision = planCollectionAdmission({
      existing: ownership({ sourceId: "breal", requestId: "first-continue" }),
      supervision: { phase: "settled", jobId: "job-1", sourceId: "bonobo", generation: 4 },
      collectorAlive: false,
      requestId: "second-continue",
      owner: "continuation",
      command: "continue-assigned",
      server: { jobId: "job-1", sourceId: "breal", cancelled: false },
      discoveryActive: false,
      nowIso: "2026-12-08T12:00:00.000Z",
    });
    assert.equal(decision.action, "reject");
  });

  it("navigates the owned tab across retailers and leaves an unrelated tab alone", () => {
    const crossOrigin = planCollectionTab({
      ownedTabId: 7,
      ownedSourceId: "bonobo",
      liveTabId: 7,
      liveUrl: BONOBO,
      storedToken: "a".repeat(32),
      pageToken: null,
      assignedSourceId: "breal",
      assignedUrl: BREAL,
      manualTabId: null,
      manualUrl: null,
    });
    assert.deepEqual(crossOrigin, { action: "navigate", tabId: 7 });
    const unrelated = planCollectionTab({
      ownedTabId: 7,
      ownedSourceId: "bonobo",
      liveTabId: 7,
      liveUrl: "https://mail.example/inbox",
      storedToken: "a".repeat(32),
      pageToken: null,
      assignedSourceId: "breal",
      assignedUrl: BREAL,
      manualTabId: null,
      manualUrl: null,
    });
    assert.deepEqual(unrelated, { action: "create" });
  });
});

describe("cancellation, credentials, and results", () => {
  it("stops before opening a tab when cancellation wins the epoch", async () => {
    const run = harness({ session: assignment("bonobo", BONOBO), epoch: 2 });
    const result = await executeAssignedCollection({
      command: "collect-assigned",
      requestId: "late",
      owner: "athena",
      epoch: 1,
      deps: run.deps,
    });
    assert.equal(code(result), "EXECUTION_STOPPED");
    assert.deepEqual(run.opened, []);
    assert.equal(planNavigationAbort({ startedEpoch: 1, currentEpoch: 2, serverCancelled: false }), true);
  });

  it("does not fabricate a cancelled server outcome", async () => {
    let finishCalls = 0;
    const result = await noteAssignedCancellation({
      requestId: "cancel-1",
      readOwnership: async () => ownership(),
      writeOwnership: async (record) => {
        assert.equal(record?.continuationAllowed, false);
        assert.equal(JSON.stringify(record).includes("cancelled"), false);
      },
    });
    assert.equal(result.ok, true);
    assert.equal(result.continuation, false);
    assert.equal(finishCalls, 0);
    assert.equal(JSON.stringify(result).includes("cancelled"), false);
    assert.equal(
      planServerContinuation({
        continuationAllowed: false,
        supervision: { phase: "settled", jobId: "job-1", sourceId: "bonobo", generation: 1 },
        collectorAlive: false,
        server: { jobId: "job-1", sourceId: "breal", cancelled: true },
        bindingOk: true,
      }),
      "stop",
    );
  });

  it("stops continuation when the credential or account is no longer valid", () => {
    assert.equal(
      planServerContinuation({
        continuationAllowed: true,
        supervision: { phase: "settled", jobId: "job-1", sourceId: "bonobo", generation: 1 },
        collectorAlive: false,
        server: { jobId: "job-1", sourceId: "breal", cancelled: false },
        bindingOk: false,
      }),
      "stop",
    );
    const revoked = harness({ session: { ok: false, error: { code: "CREDENTIAL_REVOKED" } }, binding: binding("revoked") });
    return executeAssignedCollection({
      command: "continue-assigned",
      requestId: "revoked",
      owner: "athena",
      epoch: 0,
      deps: revoked.deps,
    }).then((result) => {
      assert.equal(code(result), "CREDENTIAL_REVOKED");
      assert.deepEqual(revoked.opened, []);
    });
  });

  it("keeps the completed baseline and the exact result target", () => {
    const jobs = [
      { id: "done", monitorId: "m", status: "completed", createdAt: "2026-12-01T00:00:00.000Z" },
      { id: "partial", monitorId: "m", status: "partial", createdAt: "2026-12-08T00:00:00.000Z" },
    ];
    assert.equal(opportunityBaselineJob(jobs, { id: "m", lastSuccessfulJobId: "done" })?.id, "done");
    assert.equal(floatingTaskResultJobId({ phase: "completed", jobId: "done" }), "done");
    assert.equal(floatingTaskResultJobId({ phase: "partial", jobId: "partial" }), "partial");
    assert.equal(floatingTaskResultJobId({ phase: "failed", jobId: "failed" }), null);
    assert.equal(floatingTaskResultJobId({ phase: "cancelled", jobId: "cancelled" }), null);
  });

  it("stops a cancelled navigation and rejects an account or permission failure", async () => {
    let reads = 0;
    const navigating = harness({ session: assignment("bonobo", BONOBO) });
    navigating.deps.readSession = async () => {
      reads += 1;
      return reads === 1 ? assignment("bonobo", BONOBO) : assignment("bonobo", BONOBO, { cancellationRequested: true });
    };
    const mid = await executeAssignedCollection({
      command: "collect-assigned",
      requestId: "mid-cancel",
      owner: "athena",
      epoch: 0,
      deps: navigating.deps,
    });
    assert.equal(code(mid), "EXECUTION_STOPPED");
    assert.deepEqual(navigating.opened, [BONOBO]);
    assert.deepEqual(navigating.injected, []);
    assert.equal(navigating.ownership(), null);

    const mismatch = harness({ session: assignment("breal", BREAL), binding: binding("mismatch") });
    const account = await executeAssignedCollection({
      command: "continue-assigned",
      requestId: "account",
      owner: "continuation",
      epoch: 0,
      deps: mismatch.deps,
    });
    assert.equal(code(account), "ACCOUNT_MISMATCH");
    assert.deepEqual(mismatch.opened, []);

    const denied = harness({ session: assignment("cache-cache", CACHE) });
    denied.deps.permission = async () => "missing";
    const access = await executeAssignedCollection({
      command: "collect-assigned",
      requestId: "denied",
      owner: "athena",
      epoch: 0,
      deps: denied.deps,
    });
    assert.equal(code(access), "HOST_PERMISSION_REQUIRED");
    assert.deepEqual(denied.opened, []);
    assert.equal(collectionCommandFailure("ACCESS_DENIED"), "attention");
    assert.equal(collectionCommandFailure("ACCOUNT_MISMATCH"), "account");
    assert.equal(
      assistedAnalysisState({
        acquisitionMode: "BROWSER_COMPANION",
        status: "processing",
        terminal: false,
        companionPhase: "collecting",
        cancellationRequested: false,
        coverageClass: null,
        sources: [{ status: "blocked", errorCode: "ACCESS_DENIED" }],
        delivery: "started",
        assistant: "connected",
        attention: false,
      }),
      "attention",
    );
    assert.equal(
      assistedAnalysisState({
        acquisitionMode: "BROWSER_COMPANION",
        status: "processing",
        terminal: false,
        companionPhase: "collecting",
        cancellationRequested: true,
        coverageClass: null,
        sources: [{ status: "extracting" }],
        delivery: "started",
        assistant: "connected",
        attention: false,
      }),
      "cancellation_requested",
    );
  });
});

describe("customer state and languages", () => {
  it("uses server phase for the visible analysis and offers resume without a percentage", () => {
    assert.equal(
      assistedAnalysisState({
        acquisitionMode: "BROWSER_COMPANION",
        status: "processing",
        terminal: false,
        companionPhase: "collecting",
        cancellationRequested: false,
        coverageClass: null,
        sources: [{ status: "extracting" }],
        delivery: "started",
        assistant: "connected",
        attention: false,
      }),
      "analyzing",
    );
    assert.equal(
      assistedAnalysisState({
        acquisitionMode: "BROWSER_COMPANION",
        status: "processing",
        terminal: false,
        companionPhase: "awaiting",
        cancellationRequested: false,
        coverageClass: null,
        sources: [{ status: "pending" }],
        delivery: "failed",
        assistant: "connected",
        attention: false,
      }),
      "resume",
    );
    const progress = {
      jobId: "job-1",
      monitorId: "m",
      status: "processing",
      terminal: false,
      catalogComplete: false,
      elapsedSeconds: null,
      currentSourceId: "bonobo",
      currentRetailer: "Bonobo",
      phase: "extract",
      categories: [],
      wholeCatalog: false,
      familiesDiscovered: 0,
      familiesAnalyzed: 3,
      familiesMatching: 0,
      familiesExtracted: 0,
      familiesReused: 0,
      familiesFailed: 0,
      acquisitionMode: "BROWSER_COMPANION",
      coverageClass: null,
      companionPhase: "awaiting",
      sources: [{ sourceId: "bonobo", retailer: "Bonobo", status: "pending", familiesDiscovered: 0, familiesAnalyzed: 0, familiesMatching: 0, familiesExtracted: 0, familiesReused: 0, familiesFailed: 0 }],
    } satisfies MonitorProgressView;
    const html = renderToStaticMarkup(
      createElement(FloatingIntelligenceTasks, {
        copy: getTenantMessages("en").monitor,
        companionConnected: true,
        tasks: [
          {
            id: "job-1",
            monitorId: "m",
            monitorName: "Spring",
            capability: null,
            retailer: "Bonobo",
            active: true,
            cancellationRequested: false,
            progress,
            sources: [],
            analysisState: "resume",
          },
        ],
        onCancel: () => undefined,
        onConnect: () => undefined,
        onView: () => undefined,
        onDismiss: () => undefined,
        onResume: () => undefined,
      }),
    );
    assert.match(html, /Resume analysis/);
    assert.equal(html.includes("%"), false);
  });

  it("has the new customer sentences in all six languages", () => {
    const seen = new Set<string>();
    for (const language of ORGANIZATION_LANGUAGES) {
      const tasks = getTenantMessages(language).monitor.tasks;
      for (const value of [
        tasks.preparingAnalysis,
        tasks.openingRetailer,
        tasks.analyzingRetailer,
        tasks.preparingNextRetailer,
        tasks.analysisComplete,
        tasks.analysisPartial,
        tasks.analysisInterrupted,
        tasks.retailerNeedsAttention,
        tasks.reconnectRequired,
        tasks.resumeAnalysis,
        tasks.showRetailer,
      ]) {
        assert.equal(value.trim().length > 0, true, language);
        seen.add(value);
      }
    }
    assert.equal(seen.size >= 11, true);
  });
});
