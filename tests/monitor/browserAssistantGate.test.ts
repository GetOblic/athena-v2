import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { BrowserAssistant } from "../../components/monitor/BrowserAssistant";
import {
  activationCleanup,
  beginActivation,
  canReplaceCredential,
  classifyBrowserAssistant,
  companionLinkFor,
  disconnectPlan,
  failedPairCleanup,
  legacyCompanionSupportsIntegratedWorkflow,
  supportedChromeEnvironment,
  type AssistantReport,
} from "../../lib/monitor/browserAssistant";
import { BROWSER_ASSISTANT_DISTRIBUTION_URL, publishedDistributionUrl } from "../../lib/monitor/browserAssistantDistribution";
import { createCompanionBridgeClient } from "../../lib/monitor/companionBridgeClient";
import { monitorCopyDe, monitorCopyEn, monitorCopyEs, monitorCopyFr, monitorCopyIt, monitorCopyPt } from "../../lib/tenantI18n/monitorCopy";
import { injectApprovedAthenaBridges } from "../../prototype/monitor/chrome-companion/src/bridgeInjection";
import { dispatchCompanionCommand, type CompanionCommandDeps } from "../../prototype/monitor/chrome-companion/src/commandDispatch";
import {
  ATHENA_BRIDGE_MATCH_PATTERNS,
  COMPANION_PROTOCOL_VERSION,
  interpretBindingResponse,
  selectBridgeInjectionTabs,
} from "../../prototype/monitor/chrome-companion/src/commandProtocol";
import {
  COMPANION_CREDENTIAL_TTL_MS,
  companionTokenHash,
  createCompanionToken,
  issueCompanionCredential,
  rejectUntrustedBindingRequest,
  verifyCompanionWorkspaceBinding,
} from "../../services/monitor/monitorCompanionAuth";
import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import { createMemoryMonitorStore } from "../../services/monitor/monitorMemoryStore";
import { createMonitorService } from "../../services/monitor/monitorService";
import { ORG_A, USER_A } from "./helpers";

const ORG_B = "22222222-2222-4222-8222-222222222222";
const ORG_FREE = "55555555-5555-4555-8555-555555555555";
const USER_B = "44444444-4444-4444-8444-444444444444";
const CREDENTIAL_ID = "66666666-6666-4666-8666-666666666666";
const NOW = new Date("2026-12-08T10:00:00.000Z");
const PRODUCTION = "https://athena-v2.getoblic.com";
const TOKEN = `amc_${"b".repeat(48)}`;

function plans(extra: Record<string, "full" | "free"> = {}) {
  const table = new Map<string, "full" | "free">([
    [ORG_A, "full"],
    [ORG_B, "full"],
    [ORG_FREE, "free"],
    ...Object.entries(extra),
  ] as Array<[string, "full" | "free"]>);
  return async (organizationId: string) => table.get(organizationId) ?? "free";
}

function report(patch: Partial<AssistantReport> = {}): AssistantReport {
  return {
    version: "0.4.0",
    protocolVersion: 1,
    credentialPresent: true,
    connectionState: "accepted",
    workspaceBinding: "bound",
    credentialId: CREDENTIAL_ID,
    activeCollection: false,
    activeDiscovery: false,
    retailerMissing: false,
    retailerPermissions: { bonobo: "granted", breal: "granted", "cache-cache": "granted" },
    ...patch,
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function installedReport(): Record<string, unknown> {
  return statusBody({
    credentialPresent: false,
    connectionState: "absent",
    workspaceBinding: "unverified",
    credentialId: null,
  });
}

function statusResult(requestId: unknown, status: Record<string, unknown>): Record<string, unknown> {
  return {
    source: "athena-monitor-companion",
    type: "command-result",
    protocol: 1,
    requestId,
    command: "status",
    ok: true,
    status,
  };
}

describe("versioned companion client", () => {
  function harness(timeoutMs = 40, options?: { bridgePresent?: boolean; connectionTimeoutMs?: number }) {
    const listeners: Array<(event: { origin?: string; data?: unknown }) => void> = [];
    const posted: Array<Record<string, unknown>> = [];
    let removed = 0;
    const client = createCompanionBridgeClient({
      origin: "http://localhost:3000",
      timeoutMs,
      connectionTimeoutMs: options?.connectionTimeoutMs,
      bridgePresent: options?.bridgePresent ? () => true : undefined,
      createId: () => `id-${posted.length}-${Math.random().toString(16).slice(2)}`,
      postMessage: (message) => {
        posted.push(message as Record<string, unknown>);
      },
      addEventListener: (_type, listener) => {
        listeners.push(listener);
      },
      removeEventListener: () => {
        removed += 1;
      },
    });
    return {
      client,
      posted,
      removed: () => removed,
      deliver(data: Record<string, unknown>, origin = "http://localhost:3000") {
        for (const listener of [...listeners]) listener({ origin, data });
      },
    };
  }

  async function answeredProbe(
    bridge: ReturnType<typeof harness>,
    status: Record<string, unknown>,
    legacyFirst: boolean,
  ) {
    const pending = bridge.client.probe({ checkConnection: true });
    const requestId = bridge.posted.filter((item) => item.type === "command").at(-1)?.requestId;
    if (legacyFirst) bridge.deliver({ source: "athena-monitor-companion", type: "status", connected: false });
    if (legacyFirst) await delay(60);
    bridge.deliver(statusResult(requestId, status));
    return pending;
  }

  it("correlates responses and ignores a stale or foreign reply", async () => {
    const bridge = harness();
    const pending = bridge.client.probe({ checkConnection: true });
    const request = bridge.posted.find((item) => item.type === "command");
    assert.equal(request?.protocol, COMPANION_PROTOCOL_VERSION);
    assert.equal(typeof request?.requestId, "string");
    bridge.deliver({ source: "athena-monitor-companion", type: "command-result", protocol: 1, requestId: "other", command: "status", ok: true, status: { credentialPresent: false } });
    bridge.deliver({ source: "athena-monitor-companion", type: "command-result", protocol: 1, requestId: request?.requestId, command: "status", ok: true, status: statusBody() }, "https://evil.example");
    bridge.deliver({ source: "athena-monitor-companion", type: "command-result", protocol: 1, requestId: request?.requestId, command: "status", ok: true, status: statusBody() });
    const first = await pending;
    assert.equal(first.kind, "status");
    bridge.deliver({
      source: "athena-monitor-companion",
      type: "command-result",
      protocol: 1,
      requestId: request?.requestId,
      command: "status",
      ok: true,
      status: statusBody({ workspaceBinding: "mismatch" }),
    });
    assert.equal(first.kind === "status" ? first.report.workspaceBinding : "", "bound");
  });

  it("keeps waiting after an invalidated reply until a valid bridge answers", async () => {
    const bridge = harness(200);
    const pending = bridge.client.probe();
    const requestId = bridge.posted.find((item) => item.type === "command")?.requestId;
    bridge.deliver({
      source: "athena-monitor-companion",
      type: "command-result",
      protocol: 1,
      requestId,
      command: "status",
      ok: false,
      error: { code: "CONTEXT_INVALIDATED" },
    });
    bridge.deliver({
      source: "athena-monitor-companion",
      type: "command-result",
      protocol: 1,
      requestId,
      command: "status",
      ok: true,
      status: statusBody({ credentialPresent: false, connectionState: "absent", workspaceBinding: "unverified", credentialId: null }),
    });
    const result = await pending;
    assert.equal(result.kind, "status");
  });

  it("does not treat a timeout as proof the assistant is installed or connected", async () => {
    const bridge = harness(20);
    const result = await bridge.client.probe();
    assert.equal(result.kind, "no_signal");
    assert.equal(classifyBrowserAssistant({ browserSupported: true, phase: "ready", probe: result }), "not_detected");
    assert.notEqual(classifyBrowserAssistant({ browserSupported: true, phase: "ready", probe: { kind: "timeout" } }), "not_detected");
    assert.equal(classifyBrowserAssistant({ browserSupported: true, phase: "ready", probe: { kind: "timeout" } }), "temporarily_unavailable");
    assert.equal(classifyBrowserAssistant({ browserSupported: true, phase: "ready", probe: { kind: "invalidated" } }), "temporarily_unavailable");
  });

  it("prevents a duplicate status request and rejects an incompatible protocol", async () => {
    const bridge = harness(100);
    const first = bridge.client.probe();
    const second = bridge.client.probe();
    const commands = bridge.posted.filter((item) => item.type === "command" && item.command === "status");
    assert.equal(commands.length, 1);
    bridge.deliver({
      source: "athena-monitor-companion",
      type: "command-result",
      protocol: 2,
      requestId: commands[0]?.requestId,
      command: "status",
      ok: false,
      error: { code: "PROTOCOL_UNSUPPORTED" },
    });
    assert.equal((await first).kind, "incompatible");
    assert.equal((await second).kind, "incompatible");
    bridge.client.dispose();
    assert.equal(bridge.removed() > 0, true);
  });

  it("records a legacy companion without treating it as ready", async () => {
    const bridge = harness(30);
    const pending = bridge.client.probe();
    bridge.deliver({ source: "athena-monitor-companion", type: "status", connected: true });
    const result = await pending;
    assert.equal(result.kind, "legacy");
    assert.equal(legacyCompanionSupportsIntegratedWorkflow(), false);
    assert.equal(classifyBrowserAssistant({ browserSupported: true, phase: "ready", probe: result }), "update_required");
  });

  it("does not treat the page's own status probe as a legacy companion", async () => {
    const bridge = harness(30);
    const pending = bridge.client.probe();
    bridge.deliver({ source: "athena-monitor-companion", type: "status" });
    const result = await pending;
    assert.equal(result.kind, "no_signal");
    assert.equal(classifyBrowserAssistant({ browserSupported: true, phase: "ready", probe: result }), "not_detected");
  });

  it("keeps Companion 0.4.0 eligible when a legacy status follows the protocol-1 result", async () => {
    const bridge = harness(80, { bridgePresent: true, connectionTimeoutMs: 200 });
    const pending = bridge.client.probe({ checkConnection: true });
    const requestId = bridge.posted.find((item) => item.type === "command")?.requestId;
    bridge.deliver(statusResult(requestId, installedReport()));
    bridge.deliver({ source: "athena-monitor-companion", type: "status", connected: false, reason: null });
    const result = await pending;
    assert.equal(result.kind, "status");
    if (result.kind !== "status") return;
    assert.equal(result.report.version, "0.4.0");
    assert.equal(result.report.protocolVersion, 1);
    assert.equal(classifyBrowserAssistant({ browserSupported: true, phase: "ready", probe: result }), "activation_required");
    bridge.deliver(statusResult(requestId, statusBody({ workspaceBinding: "mismatch" })));
    assert.equal(result.report.workspaceBinding, "unverified");
  });

  it("accepts a protocol-1 status that arrives after the legacy reply on the same probe", async () => {
    const bridge = harness(40, { bridgePresent: true, connectionTimeoutMs: 300 });
    const pending = bridge.client.probe({ checkConnection: true });
    const requestId = bridge.posted.find((item) => item.type === "command")?.requestId;
    bridge.deliver({ source: "athena-monitor-companion", type: "status", connected: true });
    await delay(90);
    bridge.deliver(statusResult(requestId, installedReport()));
    const result = await pending;
    assert.equal(result.kind, "status");
    assert.equal(classifyBrowserAssistant({ browserSupported: true, phase: "ready", probe: result }), "activation_required");
  });

  it("does not turn a missing protocol-1 response into an update requirement", async () => {
    const bridge = harness(30, { bridgePresent: true, connectionTimeoutMs: 80 });
    const pending = bridge.client.probe();
    bridge.deliver({ source: "athena-monitor-companion", type: "status", connected: false });
    const result = await pending;
    assert.equal(result.kind, "timeout");
    assert.equal(classifyBrowserAssistant({ browserSupported: true, phase: "ready", probe: result }), "temporarily_unavailable");
  });

  it("keeps repeated protocol-1 probes eligible after legacy replies", async () => {
    const bridge = harness(40, { bridgePresent: true, connectionTimeoutMs: 250 });
    const first = await answeredProbe(bridge, installedReport(), true);
    assert.equal(first.kind, "status");
    assert.equal(classifyBrowserAssistant({ browserSupported: true, phase: "ready", probe: first }), "activation_required");
    const second = await answeredProbe(bridge, statusBody(), true);
    assert.equal(second.kind, "status");
    assert.equal(classifyBrowserAssistant({ browserSupported: true, phase: "ready", probe: second }), "connected");
  });

  it("still requires an update when the companion confirms an incompatible protocol", async () => {
    const bridge = harness(40, { bridgePresent: true, connectionTimeoutMs: 600 });
    const pending = bridge.client.probe();
    const requestId = bridge.posted.find((item) => item.type === "command")?.requestId;
    bridge.deliver({ source: "athena-monitor-companion", type: "status", connected: true });
    const started = Date.now();
    bridge.deliver({
      source: "athena-monitor-companion",
      type: "command-result",
      protocol: 2,
      requestId,
      command: "status",
      ok: false,
      error: { code: "PROTOCOL_UNSUPPORTED" },
    });
    const result = await pending;
    assert.equal(result.kind, "incompatible");
    assert.ok(Date.now() - started < 300);
    assert.equal(classifyBrowserAssistant({ browserSupported: true, phase: "ready", probe: result }), "update_required");
  });

  it("accepts a later protocol-1 status after an invalidated bridge on the same request", async () => {
    const bridge = harness(40, { bridgePresent: true, connectionTimeoutMs: 300 });
    const pending = bridge.client.probe();
    const requestId = bridge.posted.find((item) => item.type === "command")?.requestId;
    bridge.deliver({
      source: "athena-monitor-companion",
      type: "command-result",
      protocol: 1,
      requestId,
      command: "status",
      ok: false,
      error: { code: "CONTEXT_INVALIDATED" },
    });
    bridge.deliver({ source: "athena-monitor-companion", type: "status", connected: false, reason: "context-invalidated" });
    await delay(70);
    bridge.deliver(statusResult(requestId, installedReport()));
    const result = await pending;
    assert.equal(result.kind, "status");
    assert.equal(classifyBrowserAssistant({ browserSupported: true, phase: "ready", probe: result }), "activation_required");
  });

  it("keeps an invalidated bridge on the unavailable recovery state", async () => {
    const bridge = harness(30, { bridgePresent: true, connectionTimeoutMs: 80 });
    const pending = bridge.client.probe();
    const requestId = bridge.posted.find((item) => item.type === "command")?.requestId;
    bridge.deliver({
      source: "athena-monitor-companion",
      type: "command-result",
      protocol: 1,
      requestId,
      command: "status",
      ok: false,
      error: { code: "CONTEXT_INVALIDATED" },
    });
    bridge.deliver({ source: "athena-monitor-companion", type: "status", connected: false, reason: "context-invalidated" });
    const result = await pending;
    assert.equal(result.kind, "invalidated");
    assert.equal(classifyBrowserAssistant({ browserSupported: true, phase: "ready", probe: result }), "temporarily_unavailable");
  });
});

describe("post-install bridge injection", () => {
  it("rejects retailer and foreign tabs and injects only approved Athena tabs", async () => {
    const executed: Array<{ tabId: number; files: string[]; world: string | null }> = [];
    let queried: string[] = [];
    const result = await injectApprovedAthenaBridges({
      tabs: {
        query: async (query) => {
          queried = query.url;
          return [
            { id: 1, url: "https://athena-v2.getoblic.com/monitor" },
            { id: 2, url: "http://localhost:3000/monitor" },
            { id: 3, url: "https://www.bonoboplanet.com/jeans" },
            { id: 4, url: "https://evil.example/monitor" },
            { id: 5 },
            { id: 1, url: "https://athena-v2.getoblic.com/monitor?again=1" },
          ];
        },
      },
      scripting: {
        executeScript: async (details) => {
          executed.push({ tabId: details.target.tabId, files: details.files, world: details.world ?? null });
        },
      },
    });
    assert.deepEqual(queried, [...ATHENA_BRIDGE_MATCH_PATTERNS]);
    assert.deepEqual(executed, [
      { tabId: 1, files: ["bridge.js"], world: null },
      { tabId: 1, files: ["presence.js"], world: "MAIN" },
      { tabId: 2, files: ["bridge.js"], world: null },
      { tabId: 2, files: ["presence.js"], world: "MAIN" },
    ]);
    assert.equal(result.rejected, 4);
    assert.deepEqual(
      selectBridgeInjectionTabs([{ id: 9, url: "https://www.breal.net/" }]),
      { targets: [], rejected: 1 },
    );
  });
});

describe("workspace binding", () => {
  it("accepts the current workspace and rejects the wrong organization, user, plan, expiry, and revocation", async () => {
    const store = createMemoryMonitorStore({ now: () => NOW });
    const resolvePlan = plans();
    const issued = await issueCompanionCredential({
      store,
      resolvePlan,
      organizationId: ORG_A,
      userId: USER_A,
      now: NOW,
      id: CREDENTIAL_ID,
    });
    const bound = await verifyCompanionWorkspaceBinding({
      store,
      resolvePlan,
      token: issued.token,
      organizationId: ORG_A,
      userId: USER_A,
      now: NOW,
    });
    assert.deepEqual(Object.keys(bound).sort(), ["bound", "credentialId", "expiresAt"]);
    assert.equal(bound.bound, true);
    assert.equal(bound.credentialId, CREDENTIAL_ID);
    assert.equal(JSON.stringify(bound).includes(issued.token), false);
    assert.equal(JSON.stringify(bound).includes("tokenHash"), false);

    await assert.rejects(
      () => verifyCompanionWorkspaceBinding({ store, resolvePlan, token: issued.token, organizationId: ORG_B, userId: USER_A, now: NOW }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ACCOUNT_MISMATCH" && !error.message.includes(issued.token),
    );
    await assert.rejects(
      () => verifyCompanionWorkspaceBinding({ store, resolvePlan, token: issued.token, organizationId: ORG_A, userId: USER_B, now: NOW }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ACCOUNT_MISMATCH",
    );
    await assert.rejects(
      () =>
        verifyCompanionWorkspaceBinding({
          store,
          resolvePlan,
          token: issued.token,
          organizationId: ORG_A,
          userId: USER_A,
          now: new Date(NOW.getTime() + COMPANION_CREDENTIAL_TTL_MS + 1000),
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "CREDENTIAL_EXPIRED",
    );
    await store.revokeCompanionCredential({
      organizationId: ORG_A,
      userId: USER_A,
      credentialId: CREDENTIAL_ID,
      revokedAt: NOW.toISOString(),
    });
    await assert.rejects(
      () => verifyCompanionWorkspaceBinding({ store, resolvePlan, token: issued.token, organizationId: ORG_A, userId: USER_A, now: NOW }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "CREDENTIAL_REVOKED",
    );

    const freeToken = createCompanionToken();
    await store.saveCompanionCredential({
      id: "77777777-7777-4777-8777-777777777777",
      organizationId: ORG_FREE,
      userId: USER_A,
      tokenHash: companionTokenHash(freeToken),
      scopes: ["monitor:collect"],
      expiresAt: new Date(NOW.getTime() + 60_000).toISOString(),
      revokedAt: null,
      createdAt: NOW.toISOString(),
      lastUsedAt: null,
    });
    await assert.rejects(
      () => verifyCompanionWorkspaceBinding({ store, resolvePlan, token: freeToken, organizationId: ORG_A, userId: USER_A, now: NOW }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ENTITLEMENT_REQUIRED" && !String(error.message).includes(freeToken),
    );
  });

  it("uses the authenticated session and rejects a page-supplied organization", async () => {
    assert.throws(
      () => rejectUntrustedBindingRequest(new URL("http://localhost:3000/api/monitor/companion/binding?organizationId=" + ORG_B)),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "INVALID_REQUEST",
    );
    const service = createMonitorService({
      store: createMemoryMonitorStore({ now: () => NOW }),
      now: () => NOW,
      resolvePlan: plans(),
      requireOrganizationContext: async () => ({ organizationId: ORG_FREE, userId: USER_A }),
    });
    await assert.rejects(
      () => service.authorizeOperator(),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ENTITLEMENT_REQUIRED" && !String(error).includes(TOKEN),
    );
    const source = await import("node:fs").then((fs) =>
      fs.readFileSync("services/monitor/monitorCustomerApi.ts", "utf8"),
    );
    const binding = source.slice(source.indexOf("export async function readCompanionBinding"));
    assert.ok(binding.indexOf("rejectUntrustedBindingRequest") < binding.indexOf("authorizeOperator"));
    assert.ok(binding.indexOf("authorizeOperator") < binding.indexOf("verifyMonitorCompanionBinding"));
    assert.equal(binding.includes("searchParams.get(\"organizationId\")"), false);
  });

  it("does not describe a stored or leaked credential as the current workspace", async () => {
    const leaked = interpretBindingResponse({ ok: true, bound: true, credentialId: TOKEN, token: TOKEN });
    assert.equal(leaked.workspaceBinding, "unavailable");
    assert.equal(leaked.credentialId, null);
    assert.equal(JSON.stringify(leaked).includes(TOKEN), false);
    const deps = baseDeps({
      readCredential: async () => ({ token: TOKEN, athenaOrigin: PRODUCTION }),
      probeCredential: async () => ({ ok: true, token: TOKEN }),
      probeWorkspaceBinding: async () => ({ ok: false, error: { code: "REQUEST_NETWORK" }, token: TOKEN }),
    });
    const result = await dispatchCompanionCommand({
      message: { type: "companion-command", protocol: 1, requestId: "bind-request", command: "status", payload: { checkConnection: true } },
      senderOrigin: `${PRODUCTION}/monitor`,
      deps,
    });
    const status = result.status as { connection: { workspaceBinding: string; state: string }; bindingCredentialId: string | null };
    assert.equal(status.connection.workspaceBinding, "unavailable");
    assert.equal(status.bindingCredentialId, null);
    assert.notEqual(classifyBrowserAssistant({ browserSupported: true, phase: "ready", probe: { kind: "status", report: report({ workspaceBinding: "unavailable" }) } }), "connected");
    assert.equal(JSON.stringify(result).includes(TOKEN), false);
  });
});

describe("activation, disconnect, and account protection", () => {
  it("starts one activation, cleans up a failed pair, and keeps a transient check unconnected", () => {
    assert.equal(beginActivation(false), "start");
    assert.equal(beginActivation(true), "ignore");
    assert.deepEqual(failedPairCleanup(true), { revokeIssued: true, forgetLocal: false });
    assert.deepEqual(activationCleanup({ issued: true, pairStored: true, binding: "mismatch" }), {
      revokeIssued: true,
      forgetLocal: true,
      connected: false,
    });
    assert.deepEqual(activationCleanup({ issued: true, pairStored: true, binding: "unavailable" }), {
      revokeIssued: false,
      forgetLocal: false,
      connected: false,
    });
    assert.equal(activationCleanup({ issued: true, pairStored: true, binding: "bound" }).connected, true);
  });

  it("disconnects from the reported credential after reload and blocks an active collection", async () => {
    assert.deepEqual(
      disconnectPlan({ rememberedId: null, reportedId: CREDENTIAL_ID, activeCollection: false, workspaceBinding: "bound" }),
      {
        action: "revoke-server",
        credentialId: CREDENTIAL_ID,
      },
    );
    assert.deepEqual(
      disconnectPlan({ rememberedId: "old-credential", reportedId: null, activeCollection: false, workspaceBinding: "bound" }),
      { action: "unavailable" },
    );
    assert.deepEqual(disconnectPlan({ rememberedId: "old", reportedId: null, activeCollection: true }), { action: "blocked" });
    assert.equal(canReplaceCredential(true), false);
    const deps = baseDeps({
      readCredential: async () => ({ token: TOKEN, athenaOrigin: PRODUCTION }),
      readSupervision: async () => ({ jobId: "job-1", sourceId: "bonobo", tabId: 4, phase: "collecting", generation: 1 }),
      rememberPairing: async () => {
        throw new Error("replaced");
      },
      forgetPairing: async () => {
        throw new Error("removed");
      },
    });
    const paired = await dispatchCompanionCommand({
      message: { type: "companion-command", protocol: 1, requestId: "pair-active", command: "pair", payload: { token: TOKEN } },
      senderOrigin: `${PRODUCTION}/monitor`,
      deps,
    });
    assert.equal((paired.error as { code?: string }).code, "COLLECTION_ACTIVE");
    const revoked = await dispatchCompanionCommand({
      message: { type: "companion-command", protocol: 1, requestId: "revoke-active", command: "revoke", payload: {} },
      senderOrigin: `${PRODUCTION}/monitor`,
      deps,
    });
    assert.equal((revoked.error as { code?: string }).code, "COLLECTION_ACTIVE");
    assert.equal(
      classifyBrowserAssistant({
        browserSupported: true,
        phase: "ready",
        probe: { kind: "status", report: report({ workspaceBinding: "mismatch", activeCollection: true }) },
      }),
      "different_account",
    );
  });
});

describe("customer Browser Assistant copy", () => {
  const copies = [monitorCopyEn, monitorCopyFr, monitorCopyEs, monitorCopyIt, monitorCopyDe, monitorCopyPt];

  it("opens the official Chrome Web Store listing from the not-installed state", () => {
    assert.equal(
      BROWSER_ASSISTANT_DISTRIBUTION_URL,
      "https://chromewebstore.google.com/detail/iddklmkangpkoodmhmkhkeogimaahnoc",
    );
    assert.equal(publishedDistributionUrl(BROWSER_ASSISTANT_DISTRIBUTION_URL), BROWSER_ASSISTANT_DISTRIBUTION_URL);
    assert.equal(publishedDistributionUrl(""), null);
    assert.equal(publishedDistributionUrl("http://chrome.google.com/webstore/detail/example"), null);
    const html = renderToStaticMarkup(
      createElement(BrowserAssistant, {
        copy: monitorCopyEn.assistant,
        state: "not_detected",
        collectionProtected: false,
        onActivate: () => undefined,
        onDisconnect: () => undefined,
        onReload: () => undefined,
      }),
    );
    assert.match(html, /data-assistant-state="not_detected"/);
    assert.match(html, /data-assistant-install/);
    assert.match(html, /target="_blank"/);
    assert.match(html, /rel="noreferrer"/);
    assert.match(html, /bg-\[#ff6600\]/);
    assert.match(html, /href="https:\/\/chromewebstore\.google\.com\/detail\/iddklmkangpkoodmhmkhkeogimaahnoc"/);
    assert.match(html, /Install Athena Browser Assistant/);
    assert.equal(html.includes("not available to install yet"), false);
    assert.equal(html.includes("chrome://extensions"), false);
  });

  it("renders the connected and recovery states in all six languages", () => {
    const keys = Object.keys(monitorCopyEn.assistant);
    for (const copy of copies) {
      assert.deepEqual(Object.keys(copy.assistant), keys);
      for (const value of Object.values(copy.assistant)) {
        assert.equal(typeof value, "string");
        assert.equal(value.trim().length > 0, true);
        assert.equal(/credential|bearer|protocol|amc_|extension id/i.test(value), false);
      }
      const connected = visibleText(renderToStaticMarkup(
        createElement(BrowserAssistant, {
          copy: copy.assistant,
          state: "connected",
          collectionProtected: false,
          onActivate: () => undefined,
          onDisconnect: () => undefined,
          onReload: () => undefined,
        }),
      ));
      assert.match(connected, new RegExp(escapeRegExp(copy.assistant.connectedBody)));
      assert.match(connected, /data-assistant-state="connected"/);
      assert.match(connected, /data-assistant-disconnect/);
      const unsupported = visibleText(renderToStaticMarkup(
        createElement(BrowserAssistant, {
          copy: copy.assistant,
          state: "unsupported_browser",
          collectionProtected: false,
          onActivate: () => undefined,
          onDisconnect: () => undefined,
          onReload: () => undefined,
        }),
      ));
      assert.match(unsupported, new RegExp(escapeRegExp(copy.assistant.unsupportedBody)));
    }
    assert.notEqual(monitorCopyFr.assistant.activate, monitorCopyEn.assistant.activate);
    assert.equal(supportedChromeEnvironment("Mozilla/5.0 Chrome/158.0.0.0 Safari/537.36"), true);
    assert.equal(supportedChromeEnvironment("Mozilla/5.0 Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0"), false);
    assert.equal(companionLinkFor("connected"), "connected");
    assert.notEqual(companionLinkFor("activation_required"), "connected");
  });
});

function statusBody(patch: Partial<AssistantReport> = {}): Record<string, unknown> {
  const value = report(patch);
  return {
    companion: { responding: true, version: value.version, protocolVersion: value.protocolVersion, contracts: ["m36", "m38j"] },
    credentialPresent: value.credentialPresent,
    connection: { checked: true, state: value.connectionState, credentialAccepted: value.workspaceBinding === "bound", workspaceBinding: value.workspaceBinding },
    retailerPermissions: { bonobo: "granted", breal: "granted", "cache-cache": "granted" },
    activeCollection: { known: value.activeCollection },
    bindingCredentialId: value.credentialId,
  };
}

function baseDeps(overrides: Partial<CompanionCommandDeps>): CompanionCommandDeps {
  return {
    readCredential: async () => null,
    rememberPairing: async () => undefined,
    forgetPairing: async () => undefined,
    readSupervision: async () => null,
    probeCredential: async () => ({ ok: false, error: { code: "NOT_FOUND" } }),
    retailerPermission: async () => "granted",
    ...overrides,
  };
}

function visibleText(html: string): string {
  return html.replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
