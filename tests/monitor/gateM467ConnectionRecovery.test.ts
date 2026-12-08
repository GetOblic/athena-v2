import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";
import vm from "node:vm";

import { BrowserAssistant } from "../../components/monitor/BrowserAssistant";
import {
  classifyBrowserAssistant,
  companionLinkFor,
  type AssistantReport,
} from "../../lib/monitor/browserAssistant";
import { createCompanionBridgeClient } from "../../lib/monitor/companionBridgeClient";
import { assistantCollectionMode, companionCollectionReadiness } from "../../lib/monitor/companionCollection";
import { monitorCopyDe, monitorCopyEn, monitorCopyEs, monitorCopyFr, monitorCopyIt, monitorCopyPt } from "../../lib/tenantI18n/monitorCopy";
import { PRODUCTION_ATHENA_ORIGIN } from "../../prototype/monitor/chrome-companion/src/athenaOrigin";
import { dispatchCompanionCommand, type CompanionCommandDeps } from "../../prototype/monitor/chrome-companion/src/commandDispatch";
import {
  COMPANION_PROTOCOL_VERSION,
  legacyConnectionStatus,
  resolveLegacyPairing,
} from "../../prototype/monitor/chrome-companion/src/commandProtocol";
import type { ConnectionQuarantine } from "../../lib/monitor/companionLogout";

const LOCAL = "http://localhost:3000";
const PRODUCTION = PRODUCTION_ATHENA_ORIGIN;
const PRODUCTION_TOKEN = `amc_${"p".repeat(48)}`;
const LOCAL_TOKEN = `amc_${"l".repeat(48)}`;
const REPLACEMENT_TOKEN = `amc_${"r".repeat(48)}`;
const BOUND_ID = "66666666-6666-4666-8666-666666666666";
const NEW_ID = "77777777-7777-4777-8777-777777777777";
const BACKGROUND = join(import.meta.dirname, "../../prototype/monitor/chrome-companion/background.js");
const BRIDGE = join(import.meta.dirname, "../../prototype/monitor/chrome-companion/src/bridge.ts");

function command(commandName: string, requestId: string, payload: Record<string, unknown> = {}) {
  return { type: "companion-command", protocol: COMPANION_PROTOCOL_VERSION, requestId, command: commandName, payload };
}

function report(patch: Partial<AssistantReport> = {}): AssistantReport {
  return {
    version: "0.4.0",
    protocolVersion: 1,
    credentialPresent: true,
    connectionState: "accepted",
    workspaceBinding: "bound",
    credentialId: BOUND_ID,
    activeCollection: false,
    activeDiscovery: false,
    retailerMissing: false,
    retailerPermissions: { bonobo: "granted", breal: "granted", "cache-cache": "granted" },
    connectionRecovery: null,
    ...patch,
  };
}

function classify(patch: Partial<AssistantReport>) {
  return classifyBrowserAssistant({ browserSupported: true, phase: "ready", probe: { kind: "status", report: report(patch) } });
}

describe("origin mismatch before any remote probe", () => {
  function memory(origin: string, token: string = PRODUCTION_TOKEN) {
    let credential: { token: string; athenaOrigin: string } | null = { token, athenaOrigin: origin };
    let quarantine: ConnectionQuarantine | null = null;
    const calls = { probe: 0, binding: 0, release: 0, forget: 0, remember: 0, quarantineWrites: 0, halt: 0 };
    const deps = (): CompanionCommandDeps => ({
      readCredential: async () => credential,
      rememberPairing: async (paired) => {
        calls.remember += 1;
        credential = paired;
      },
      forgetPairing: async () => {
        calls.forget += 1;
        credential = null;
      },
      readSupervision: async () => null,
      probeCredential: async () => {
        calls.probe += 1;
        return { ok: true };
      },
      probeWorkspaceBinding: async () => {
        calls.binding += 1;
        return { ok: true, bound: true, credentialId: NEW_ID };
      },
      retailerPermission: async () => "granted",
      releaseOnServer: async () => {
        calls.release += 1;
        return { ok: true, revoked: true, cancellation: "none" };
      },
      readQuarantine: async () => quarantine,
      writeQuarantine: async (record) => {
        calls.quarantineWrites += 1;
        quarantine = record;
      },
      haltCollector: () => {
        calls.halt += 1;
      },
    });
    return {
      calls,
      deps,
      read: () => credential,
      quarantine: () => quarantine,
      setQuarantine(record: ConnectionQuarantine | null) {
        quarantine = record;
      },
    };
  }

  async function status(sender: string, store: ReturnType<typeof memory>, checkConnection = true) {
    return dispatchCompanionCommand({
      message: command("status", `status-${sender.includes("localhost") ? "local" : "production"}`, { checkConnection }),
      senderOrigin: `${sender}/monitor`,
      deps: store.deps(),
    });
  }

  it("reports localhost status for a production credential as a mismatch and does not probe", async () => {
    const store = memory(PRODUCTION);
    const result = await status(LOCAL, store);
    const body = result.status as {
      credentialPresent: boolean;
      connection: { state: string; workspaceBinding: string; credentialAccepted: boolean };
      bindingCredentialId: string | null;
      connectionRecovery?: string;
    };
    assert.equal(result.ok, true);
    assert.equal(body.credentialPresent, true);
    assert.equal(body.connection.workspaceBinding, "mismatch");
    assert.equal(body.connection.credentialAccepted, false);
    assert.equal(body.bindingCredentialId, null);
    assert.equal(body.connectionRecovery, undefined);
    assert.equal(store.calls.probe, 0);
    assert.equal(store.calls.binding, 0);
    assert.equal(store.calls.release, 0);
    assert.equal(store.calls.forget, 0);
    assert.equal(store.calls.remember, 0);
    assert.equal(store.calls.quarantineWrites, 0);
    assert.equal(store.read()?.token, PRODUCTION_TOKEN);
    assert.equal(JSON.stringify(result).includes(PRODUCTION_TOKEN), false);
    assert.equal(JSON.stringify(result).includes(PRODUCTION), false);
    assert.equal(JSON.stringify(result).includes(LOCAL), false);
    assert.equal(classify({ workspaceBinding: "mismatch", connectionState: "unavailable", credentialId: null }), "different_account");
    assert.notEqual(classify({ workspaceBinding: "mismatch", connectionState: "unavailable", credentialId: null }), "connected");
  });

  it("reports production status for a localhost credential as a mismatch and does not probe", async () => {
    const store = memory(LOCAL, LOCAL_TOKEN);
    const result = await status(PRODUCTION, store);
    const body = result.status as { connection: { workspaceBinding: string; credentialAccepted: boolean } };
    assert.equal(body.connection.workspaceBinding, "mismatch");
    assert.equal(body.connection.credentialAccepted, false);
    assert.equal(store.calls.probe, 0);
    assert.equal(store.calls.binding, 0);
    assert.equal(store.calls.release, 0);
    assert.equal(store.read()?.token, LOCAL_TOKEN);
    assert.equal(JSON.stringify(result).includes(LOCAL), false);
    assert.notEqual(classify({ workspaceBinding: "mismatch", connectionState: "unavailable" }), "connected");
  });

  it("keeps a matching-origin binding connected and still probes that origin", async () => {
    const store = memory(PRODUCTION);
    const result = await status(PRODUCTION, store);
    const body = result.status as { connection: { state: string; workspaceBinding: string }; bindingCredentialId: string | null };
    assert.equal(store.calls.probe, 1);
    assert.equal(store.calls.binding, 1);
    assert.equal(body.connection.state, "accepted");
    assert.equal(body.connection.workspaceBinding, "bound");
    assert.equal(body.bindingCredentialId, NEW_ID);
    assert.equal(classify({ workspaceBinding: "bound", connectionState: "accepted", credentialId: NEW_ID }), "connected");
    assert.equal(companionLinkFor("connected"), "connected");
  });

  it("does not discover, collect, continue, focus, revoke, or release a foreign credential", async () => {
    const store = memory(PRODUCTION);
    const sender = `${LOCAL}/monitor`;
    const names = ["discover-registered-retailer", "collect-assigned", "continue-assigned", "cancel-assigned", "focus-owned-retailer", "revoke"] as const;
    for (const name of names) {
      const payload = name === "discover-registered-retailer" ? { sourceId: "bonobo" } : name === "revoke" ? { credentialId: BOUND_ID } : {};
      const result = await dispatchCompanionCommand({
        message: command(name, `foreign-${name}`, payload),
        senderOrigin: sender,
        deps: store.deps(),
      });
      assert.equal((result.error as { code?: string }).code, "ACCOUNT_MISMATCH", name);
    }
    const released = await dispatchCompanionCommand({
      message: command("release-connection", "foreign-release"),
      senderOrigin: sender,
      deps: store.deps(),
    });
    assert.equal(released.ok, false);
    assert.equal(released.revoked, false);
    assert.equal(released.localRemoved, false);
    assert.equal(released.quarantined, false);
    assert.equal(released.stopped, false);
    assert.equal((released.error as { code?: string }).code, "ACCOUNT_MISMATCH");
    assert.equal(store.calls.probe, 0);
    assert.equal(store.calls.binding, 0);
    assert.equal(store.calls.release, 0);
    assert.equal(store.calls.forget, 0);
    assert.equal(store.calls.halt, 0);
    assert.equal(store.calls.quarantineWrites, 0);
    assert.equal(store.read()?.token, PRODUCTION_TOKEN);
    assert.equal(store.read()?.athenaOrigin, PRODUCTION);
  });
});

describe("legacy status and pairing", () => {
  it("does not report a foreign-origin credential as connected", () => {
    const local = legacyConnectionStatus({
      credentialPresent: true,
      athenaOrigin: PRODUCTION,
      language: "en",
      senderOrigin: `${LOCAL}/monitor`,
    });
    assert.equal(local.connected, false);
    assert.equal(local.athenaOrigin, null);
    const production = legacyConnectionStatus({
      credentialPresent: true,
      athenaOrigin: LOCAL,
      language: "fr",
      senderOrigin: `${PRODUCTION}/monitor`,
    });
    assert.equal(production.connected, false);
    assert.equal(production.athenaOrigin, null);
    const same = legacyConnectionStatus({
      credentialPresent: true,
      athenaOrigin: PRODUCTION,
      language: "fr",
      senderOrigin: `${PRODUCTION}/monitor`,
    });
    assert.deepEqual(same, { ok: true, connected: true, athenaOrigin: PRODUCTION, language: "fr" });
    const popup = legacyConnectionStatus({
      credentialPresent: true,
      athenaOrigin: PRODUCTION,
      language: "en",
      senderOrigin: "chrome-extension://companion/popup.html",
    });
    assert.equal(popup.connected, true);
    assert.equal(popup.athenaOrigin, PRODUCTION);
  });

  it("refuses a legacy overwrite and keeps the same credential idempotent", () => {
    const stored = { token: PRODUCTION_TOKEN, athenaOrigin: PRODUCTION };
    const foreign = resolveLegacyPairing({
      quarantined: false,
      stored,
      incoming: { token: LOCAL_TOKEN, athenaOrigin: LOCAL },
      activeCollection: false,
    });
    assert.equal(foreign.action, "refuse");
    assert.deepEqual(foreign.response, { ok: false, connected: false });
    const sameTokenOtherOrigin = resolveLegacyPairing({
      quarantined: false,
      stored,
      incoming: { token: PRODUCTION_TOKEN, athenaOrigin: LOCAL },
      activeCollection: false,
    });
    assert.equal(sameTokenOtherOrigin.action, "refuse");
    assert.equal(sameTokenOtherOrigin.response.connected, false);
    const same = resolveLegacyPairing({
      quarantined: false,
      stored,
      incoming: { token: PRODUCTION_TOKEN, athenaOrigin: PRODUCTION },
      activeCollection: false,
    });
    assert.equal(same.action, "keep");
    assert.deepEqual(same.response, { ok: true, connected: true });
    const running = resolveLegacyPairing({
      quarantined: false,
      stored,
      incoming: { token: LOCAL_TOKEN, athenaOrigin: PRODUCTION },
      activeCollection: true,
    });
    assert.equal(running.action, "refuse");
    const fresh = resolveLegacyPairing({
      quarantined: false,
      stored: null,
      incoming: { token: LOCAL_TOKEN, athenaOrigin: LOCAL },
      activeCollection: false,
    });
    assert.equal(fresh.action, "store");
    assert.equal(fresh.response.connected, true);
  });
});

describe("explicit replacement and quarantine recovery", () => {
  function store(input?: { token?: string; origin?: string; quarantine?: boolean; binding?: "bound" | "unavailable"; collecting?: boolean }) {
    let credential: { token: string; athenaOrigin: string } | null = {
      token: input?.token ?? PRODUCTION_TOKEN,
      athenaOrigin: input?.origin ?? PRODUCTION,
    };
    let quarantine: ConnectionQuarantine | null = input?.quarantine
      ? {
          version: 1,
          reason: "revocation_unconfirmed",
          athenaOrigin: input.origin ?? PRODUCTION,
          credentialId: BOUND_ID,
          quarantinedAt: "2026-12-08T12:00:00.000Z",
        }
      : null;
    const calls = { probe: 0, binding: 0, release: 0, discovery: 0, collection: 0 };
    const deps = (): CompanionCommandDeps => ({
      readCredential: async () => credential,
      rememberPairing: async (paired) => {
        credential = paired;
      },
      forgetPairing: async () => {
        credential = null;
      },
      readSupervision: async () =>
        input?.collecting ? { jobId: "job-1", sourceId: "bonobo", tabId: 4, phase: "collecting", generation: 1 } : null,
      probeCredential: async () => {
        calls.probe += 1;
        return input?.binding === "unavailable" ? { ok: false, error: { code: "REQUEST_NETWORK" } } : { ok: true };
      },
      probeWorkspaceBinding: async () => {
        calls.binding += 1;
        if (input?.binding === "unavailable") return { ok: false, error: { code: "REQUEST_NETWORK" } };
        return { ok: true, bound: true, credentialId: NEW_ID };
      },
      retailerPermission: async () => "granted",
      releaseOnServer: async () => {
        calls.release += 1;
        throw new Error("foreign credential must not be revoked");
      },
      readQuarantine: async () => quarantine,
      writeQuarantine: async (record) => {
        quarantine = record;
      },
      readBoundCredential: async () => BOUND_ID,
      runDiscovery: async () => {
        calls.discovery += 1;
        return { ok: true, opened: true, synchronized: true, categoryCount: 1 };
      },
      runCollection: async () => {
        calls.collection += 1;
        return { ok: true };
      },
      now: () => Date.parse("2026-12-08T12:00:00.000Z"),
    });
    return { deps, calls, read: () => ({ credential, quarantine }) };
  }

  it("replaces only with explicit authorization and reports connected only after the current origin binds", async () => {
    const current = store();
    const refused = await dispatchCompanionCommand({
      message: command("pair", "pair-silent", { token: REPLACEMENT_TOKEN }),
      senderOrigin: `${LOCAL}/monitor`,
      deps: current.deps(),
    });
    assert.equal((refused.error as { code?: string }).code, "CREDENTIAL_MISMATCH");
    assert.equal(current.read().credential?.token, PRODUCTION_TOKEN);
    assert.equal(current.calls.release, 0);

    const replaced = await dispatchCompanionCommand({
      message: command("pair", "pair-replace", { token: REPLACEMENT_TOKEN, replace: true, language: "en" }),
      senderOrigin: `${LOCAL}/monitor`,
      deps: current.deps(),
    });
    assert.equal(replaced.ok, true);
    assert.equal(replaced.revoked, undefined);
    assert.equal(current.read().credential?.token, REPLACEMENT_TOKEN);
    assert.equal(current.read().credential?.athenaOrigin, LOCAL);
    assert.equal(current.calls.release, 0);
    assert.equal(JSON.stringify(replaced).includes(REPLACEMENT_TOKEN), false);

    const verified = await dispatchCompanionCommand({
      message: command("status", "pair-verified", { checkConnection: true }),
      senderOrigin: `${LOCAL}/monitor`,
      deps: current.deps(),
    });
    const bound = verified.status as { connection: { workspaceBinding: string; state: string }; bindingCredentialId: string | null };
    assert.equal(bound.connection.workspaceBinding, "bound");
    assert.equal(bound.bindingCredentialId, NEW_ID);
    assert.equal(classify({ workspaceBinding: "bound", connectionState: "accepted", credentialId: NEW_ID }), "connected");
    assert.equal(current.calls.probe, 1);
    assert.equal(current.read().credential?.athenaOrigin, LOCAL);
  });

  it("stays unconnected when replacement binding fails and does not revoke the previous credential", async () => {
    const current = store({ binding: "unavailable" });
    const replaced = await dispatchCompanionCommand({
      message: command("pair", "pair-unbound", { token: REPLACEMENT_TOKEN, replace: true }),
      senderOrigin: `${LOCAL}/monitor`,
      deps: current.deps(),
    });
    assert.equal(replaced.ok, true);
    assert.notEqual(replaced.revoked, true);
    const verified = await dispatchCompanionCommand({
      message: command("status", "pair-unbound-status", { checkConnection: true }),
      senderOrigin: `${LOCAL}/monitor`,
      deps: current.deps(),
    });
    const body = verified.status as { connection: { state: string; workspaceBinding: string } };
    assert.equal(body.connection.state, "unavailable");
    assert.notEqual(body.connection.workspaceBinding, "bound");
    assert.equal(classify({ workspaceBinding: "unavailable", connectionState: "unavailable", credentialId: null }), "temporarily_unavailable");
    assert.notEqual(classify({ workspaceBinding: "unavailable", connectionState: "unavailable", credentialId: null }), "connected");
    assert.equal(current.calls.release, 0);
    assert.equal(current.read().credential?.token, REPLACEMENT_TOKEN);
  });

  it("blocks replacement while a collection is active", async () => {
    const current = store({ collecting: true });
    const blocked = await dispatchCompanionCommand({
      message: command("pair", "pair-active", { token: REPLACEMENT_TOKEN, replace: true }),
      senderOrigin: `${LOCAL}/monitor`,
      deps: current.deps(),
    });
    assert.equal((blocked.error as { code?: string }).code, "COLLECTION_ACTIVE");
    assert.equal(current.read().credential?.token, PRODUCTION_TOKEN);
    assert.equal(current.read().credential?.athenaOrigin, PRODUCTION);
    assert.equal(current.calls.probe, 0);
    assert.equal(current.calls.release, 0);
  });

  it("classifies quarantine as renewal and blocks operational requests without probing", async () => {
    const current = store({ quarantine: true, origin: PRODUCTION });
    const status = await dispatchCompanionCommand({
      message: command("status", "quarantine-status", { checkConnection: true }),
      senderOrigin: `${PRODUCTION}/monitor`,
      deps: current.deps(),
    });
    const body = status.status as { connectionRecovery?: string; connection: { workspaceBinding: string } };
    assert.equal(body.connectionRecovery, "renew");
    assert.equal(body.connection.workspaceBinding, "unverified");
    assert.equal(current.calls.probe, 0);
    assert.equal(current.calls.binding, 0);
    assert.equal(
      classify({ connectionRecovery: "renew", connectionState: "unavailable", workspaceBinding: "unverified", credentialId: null }),
      "connection_renewal",
    );
    assert.notEqual(
      classify({ connectionRecovery: "renew", connectionState: "unavailable", workspaceBinding: "unverified" }),
      "temporarily_unavailable",
    );
    assert.notEqual(classify({ connectionRecovery: "renew", connectionState: "unavailable", workspaceBinding: "unverified" }), "connected");
    assert.equal(assistantCollectionMode("connection_renewal"), "reconnect");
    assert.equal(
      companionCollectionReadiness({
        version: "0.4.0",
        protocolVersion: 1,
        workspaceBinding: "unverified",
        connectionState: "unavailable",
        retailerPermissions: { bonobo: "granted" },
        requiredSourceIds: ["bonobo"],
        activeCollection: false,
        activeDiscovery: false,
        connectionRecovery: "renew",
      }).ok,
      false,
    );
    for (const name of ["discover-registered-retailer", "collect-assigned", "continue-assigned"] as const) {
      const payload = name === "discover-registered-retailer" ? { sourceId: "bonobo" } : {};
      const blocked = await dispatchCompanionCommand({
        message: command(name, `quarantine-${name}`, payload),
        senderOrigin: `${PRODUCTION}/monitor`,
        deps: current.deps(),
      });
      assert.equal((blocked.error as { code?: string }).code, "CREDENTIAL_QUARANTINED", name);
    }
    assert.equal(current.calls.probe, 0);
    assert.equal(current.calls.discovery, 0);
    assert.equal(current.calls.collection, 0);
    assert.equal(current.read().credential?.token, PRODUCTION_TOKEN);
    assert.equal(current.read().quarantine != null, true);
  });

  it("clears quarantine only after a new credential binds, and restores it when binding fails", async () => {
    const failed = store({ quarantine: true, origin: LOCAL, token: LOCAL_TOKEN, binding: "unavailable" });
    const unsuccessful = await dispatchCompanionCommand({
      message: command("pair", "quarantine-fail", { token: REPLACEMENT_TOKEN, replace: true }),
      senderOrigin: `${LOCAL}/monitor`,
      deps: failed.deps(),
    });
    assert.equal(unsuccessful.ok, false);
    assert.equal((unsuccessful.error as { code?: string }).code, "UNAVAILABLE");
    assert.notEqual((unsuccessful.error as { code?: string }).code, "CREDENTIAL_REVOKED");
    assert.equal(failed.read().credential?.token, LOCAL_TOKEN);
    assert.equal(failed.read().quarantine != null, true);
    assert.equal(failed.calls.release, 0);
    const stillBlocked = await dispatchCompanionCommand({
      message: command("discover-registered-retailer", "quarantine-still", { sourceId: "bonobo" }),
      senderOrigin: `${LOCAL}/monitor`,
      deps: failed.deps(),
    });
    assert.equal((stillBlocked.error as { code?: string }).code, "CREDENTIAL_QUARANTINED");
    assert.equal(failed.calls.discovery, 0);

    const same = await dispatchCompanionCommand({
      message: command("pair", "quarantine-same", { token: LOCAL_TOKEN, replace: true }),
      senderOrigin: `${LOCAL}/monitor`,
      deps: failed.deps(),
    });
    assert.equal((same.error as { code?: string }).code, "CREDENTIAL_QUARANTINED");
    assert.equal(failed.read().credential?.token, LOCAL_TOKEN);

    const recovered = store({ quarantine: true, origin: LOCAL, token: LOCAL_TOKEN, binding: "bound" });
    const success = await dispatchCompanionCommand({
      message: command("pair", "quarantine-ok", { token: REPLACEMENT_TOKEN, replace: true }),
      senderOrigin: `${LOCAL}/monitor`,
      deps: recovered.deps(),
    });
    assert.equal(success.ok, true);
    assert.equal(success.revoked, undefined);
    assert.equal(recovered.read().credential?.token, REPLACEMENT_TOKEN);
    assert.equal(recovered.read().credential?.athenaOrigin, LOCAL);
    assert.equal(recovered.read().quarantine, null);
    assert.equal(recovered.calls.release, 0);
    assert.equal(recovered.calls.probe, 1);
    assert.equal(recovered.calls.binding, 1);
  });

  it("keeps a missing credential, a revoked credential, and a network failure distinct", async () => {
    const missing = await dispatchCompanionCommand({
      message: command("status", "missing", { checkConnection: true }),
      senderOrigin: `${LOCAL}/monitor`,
      deps: {
        readCredential: async () => null,
        rememberPairing: async () => undefined,
        forgetPairing: async () => undefined,
        readSupervision: async () => null,
        probeCredential: async () => {
          throw new Error("probe");
        },
        retailerPermission: async () => "unknown",
      },
    });
    const absent = missing.status as { credentialPresent: boolean; connection: { state: string } };
    assert.equal(absent.credentialPresent, false);
    assert.equal(absent.connection.state, "absent");
    assert.equal(classify({ credentialPresent: false, connectionState: "absent", workspaceBinding: "unverified", credentialId: null }), "activation_required");

    const revoked = await dispatchCompanionCommand({
      message: command("status", "revoked", { checkConnection: true }),
      senderOrigin: `${LOCAL}/monitor`,
      deps: {
        readCredential: async () => ({ token: LOCAL_TOKEN, athenaOrigin: LOCAL }),
        rememberPairing: async () => undefined,
        forgetPairing: async () => undefined,
        readSupervision: async () => null,
        probeCredential: async () => ({ ok: false, error: { code: "CREDENTIAL_REVOKED" } }),
        retailerPermission: async () => "granted",
      },
    });
    assert.equal((revoked.status as { connection: { state: string } }).connection.state, "revoked");
    assert.equal(classify({ connectionState: "revoked", workspaceBinding: "unverified", credentialId: null }), "expired_or_revoked");

    const offline = await dispatchCompanionCommand({
      message: command("status", "offline", { checkConnection: true }),
      senderOrigin: `${LOCAL}/monitor`,
      deps: {
        readCredential: async () => ({ token: LOCAL_TOKEN, athenaOrigin: LOCAL }),
        rememberPairing: async () => undefined,
        forgetPairing: async () => undefined,
        readSupervision: async () => null,
        probeCredential: async () => ({ ok: false, error: { code: "REQUEST_NETWORK" } }),
        retailerPermission: async () => "granted",
      },
    });
    const network = offline.status as { connection: { state: string; workspaceBinding: string }; connectionRecovery?: string };
    assert.equal(network.connection.state, "unavailable");
    assert.equal(network.connection.workspaceBinding, "unverified");
    assert.equal(network.connectionRecovery, undefined);
    assert.equal(classify({ connectionState: "unavailable", workspaceBinding: "unavailable", connectionRecovery: null }), "temporarily_unavailable");
    assert.equal(companionLinkFor("temporarily_unavailable"), "unavailable");
  });
});

describe("customer copy and preserved protocol guards", () => {
  const copies = [monitorCopyEn, monitorCopyFr, monitorCopyEs, monitorCopyIt, monitorCopyDe, monitorCopyPt];

  it("publishes the recovery sentences in all six languages", () => {
    assert.equal(monitorCopyEn.assistant.mismatchTitle, "Browser Assistant is connected elsewhere.");
    assert.equal(monitorCopyEn.assistant.reconnect, "Reconnect to this workspace");
    assert.equal(monitorCopyEn.assistant.renewalTitle, "Secure connection renewal required.");
    assert.equal(monitorCopyEn.assistant.renewalBody, "Your Browser Assistant connection needs to be renewed.");
    const seen = new Set<string>();
    for (const copy of copies) {
      for (const value of [copy.assistant.mismatchTitle, copy.assistant.mismatchBody, copy.assistant.reconnect, copy.assistant.renewalTitle, copy.assistant.renewalBody]) {
        assert.equal(value.trim().length > 0, true);
        assert.equal(/credential|bearer|protocol|amc_|localhost|getoblic|quarantine/i.test(value), false);
        seen.add(value);
      }
      const renewal = renderToStaticMarkup(
        createElement(BrowserAssistant, {
          copy: copy.assistant,
          state: "connection_renewal",
          collectionProtected: false,
          onActivate: () => undefined,
          onDisconnect: () => undefined,
          onReload: () => undefined,
        }),
      );
      assert.match(renewal, /data-assistant-state="connection_renewal"/);
      assert.match(renewal, /data-assistant-activate/);
      assert.equal(renewal.includes("data-assistant-reload"), false);
      assert.match(renewal, new RegExp(copy.assistant.renewalBody.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
      assert.match(renewal, new RegExp(copy.assistant.reconnect.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
      const elsewhere = renderToStaticMarkup(
        createElement(BrowserAssistant, {
          copy: copy.assistant,
          state: "different_account",
          collectionProtected: false,
          onActivate: () => undefined,
          onDisconnect: () => undefined,
          onReload: () => undefined,
        }),
      );
      assert.match(elsewhere, /data-assistant-activate/);
      assert.equal(elsewhere.includes("data-assistant-reload"), false);
      const expired = renderToStaticMarkup(
        createElement(BrowserAssistant, {
          copy: copy.assistant,
          state: "expired_or_revoked",
          collectionProtected: false,
          onActivate: () => undefined,
          onDisconnect: () => undefined,
          onReload: () => undefined,
        }),
      );
      assert.match(expired, /data-assistant-activate/);
      const unavailable = renderToStaticMarkup(
        createElement(BrowserAssistant, {
          copy: copy.assistant,
          state: "temporarily_unavailable",
          collectionProtected: false,
          onActivate: () => undefined,
          onDisconnect: () => undefined,
          onReload: () => undefined,
        }),
      );
      assert.match(unavailable, /data-assistant-reload/);
      assert.equal(unavailable.includes("data-assistant-activate"), false);
    }
    assert.equal(seen.size, copies.length * 5);
  });

  it("keeps protocol-1 ahead of a legacy connected reply", async () => {
    const listeners: Array<(event: { origin?: string; data?: unknown }) => void> = [];
    const posted: Array<Record<string, unknown>> = [];
    const client = createCompanionBridgeClient({
      origin: LOCAL,
      timeoutMs: 200,
      bridgePresent: () => true,
      postMessage: (message) => {
        posted.push(message as Record<string, unknown>);
      },
      addEventListener: (_type, listener) => {
        listeners.push(listener);
      },
      removeEventListener: () => undefined,
    });
    const pending = client.probe({ checkConnection: true });
    const requestId = posted.find((item) => item.type === "command")?.requestId;
    for (const listener of listeners) {
      listener({ origin: LOCAL, data: { source: "athena-monitor-companion", type: "status", connected: true } });
    }
    for (const listener of listeners) {
      listener({
        origin: LOCAL,
        data: {
          source: "athena-monitor-companion",
          type: "command-result",
          protocol: 1,
          requestId,
          command: "status",
          ok: true,
          status: {
            credentialPresent: true,
            companion: { version: "0.4.0", protocolVersion: 1 },
            connection: { state: "unavailable", credentialAccepted: false, workspaceBinding: "mismatch" },
            retailerPermissions: { bonobo: "unknown", breal: "unknown", "cache-cache": "unknown" },
            activeCollection: { known: false },
          },
        },
      });
    }
    const result = await pending;
    assert.equal(result.kind, "status");
    if (result.kind === "status") {
      assert.equal(result.report.workspaceBinding, "mismatch");
      assert.equal(classifyBrowserAssistant({ browserSupported: true, phase: "ready", probe: result }), "different_account");
    }
    client.dispose();
  });

  it("keeps the legacy status reply guard and bounded listener replacement", () => {
    const bridge = readFileSync(BRIDGE, "utf8");
    const status = bridge.slice(bridge.indexOf('if (data.type === "status")'), bridge.indexOf("function announce"));
    assert.match(status, /isLegacyStatusReply\(data\)\) return/);
    assert.ok(status.indexOf("isLegacyStatusReply") < status.indexOf("sendRuntime"));
    assert.match(bridge, /context-invalidated/);
    assert.match(bridge, /removeEventListener/);
    assert.match(bridge, /BRIDGE_INSTALL_KEY/);
    const background = readFileSync("prototype/monitor/chrome-companion/src/background.ts", "utf8");
    const pair = background.slice(background.indexOf('message?.type === "pair"'), background.indexOf('message?.type === "revoke-local"'));
    assert.match(pair, /resolveLegacyPairing/);
    assert.ok(pair.indexOf("resolveLegacyPairing") < pair.indexOf("storage.local.set"));
    const legacy = background.slice(background.indexOf('message?.type === "connection-status"'), background.indexOf('message?.type === "companion-api"'));
    assert.match(legacy, /senderOrigin: senderUrl\(sender\)/);
  });
});

describe("built companion legacy path", () => {
  it("refuses a Monitor-3 overwrite from the other origin and does not fetch", async () => {
    const storage: Record<string, unknown> = {
      athenaCompanionCredential: { token: PRODUCTION_TOKEN, athenaOrigin: PRODUCTION },
    };
    let fetches = 0;
    const listeners: Array<(message: unknown, sender: unknown, sendResponse: (value: unknown) => void) => boolean> = [];
    const chrome = {
      runtime: {
        onMessage: { addListener: (fn: (typeof listeners)[number]) => listeners.push(fn) },
        onInstalled: { addListener: () => undefined },
        onStartup: { addListener: () => undefined },
      },
      storage: {
        local: {
          get: async (keys: string | string[]) => {
            const names = Array.isArray(keys) ? keys : [keys];
            const result: Record<string, unknown> = {};
            for (const key of names) if (key in storage) result[key] = storage[key];
            return result;
          },
          set: async (items: Record<string, unknown>) => {
            Object.assign(storage, items);
          },
          remove: async (key: string) => {
            delete storage[key];
          },
        },
      },
      tabs: {
        query: async () => [],
        sendMessage: async () => ({}),
        onRemoved: { addListener: () => undefined },
        onUpdated: { addListener: () => undefined },
      },
      scripting: { executeScript: async () => undefined },
      alarms: { create: () => undefined, onAlarm: { addListener: () => undefined } },
    };
    const context = vm.createContext({
      URL,
      console,
      crypto,
      AbortController,
      setTimeout,
      clearTimeout,
      chrome,
      fetch: () => {
        fetches += 1;
        return Promise.reject(new Error("network"));
      },
    });
    vm.runInContext(readFileSync(BACKGROUND, "utf8"), context, { filename: "background.js" });
    const onMessage = listeners[0];
    assert.equal(typeof onMessage, "function");
    function ask(message: unknown, sender: unknown): Promise<Record<string, unknown>> {
      return new Promise((resolve) => {
        onMessage?.(message, sender, (value) => resolve(value as Record<string, unknown>));
      });
    }
    function inside(source: string): Record<string, unknown> {
      return vm.runInContext(`(${source})`, context) as Record<string, unknown>;
    }
    const localSender = { tab: { url: `${LOCAL}/monitor` } };
    const productionSender = { tab: { url: `${PRODUCTION}/monitor` } };
    const overwrite = await ask({ type: "pair", token: LOCAL_TOKEN, athenaOrigin: LOCAL }, localSender);
    assert.equal(overwrite.ok, false);
    assert.equal(overwrite.connected, false);
    assert.equal((storage.athenaCompanionCredential as { token: string }).token, PRODUCTION_TOKEN);
    assert.equal(fetches, 0);
    const same = await ask({ type: "pair", token: PRODUCTION_TOKEN, athenaOrigin: PRODUCTION }, productionSender);
    assert.equal(same.ok, true);
    assert.equal(same.connected, true);
    assert.equal((storage.athenaCompanionCredential as { token: string }).token, PRODUCTION_TOKEN);
    assert.equal(fetches, 0);
    const localStatus = await ask({ type: "connection-status", language: "en" }, localSender);
    assert.equal(localStatus.connected, false);
    assert.equal(localStatus.athenaOrigin, null);
    const productionStatus = await ask({ type: "connection-status", language: "en" }, productionSender);
    assert.equal(productionStatus.connected, true);
    assert.equal(productionStatus.athenaOrigin, PRODUCTION);
    const protocolMismatch = await ask(
      inside(`{ type: "companion-command", protocol: 1, requestId: "bundle-mismatch", command: "status", payload: { checkConnection: true } }`),
      localSender,
    );
    const mismatch = protocolMismatch.status as { connection: { workspaceBinding: string } };
    assert.equal(protocolMismatch.ok, true, JSON.stringify(protocolMismatch));
    assert.equal(mismatch.connection.workspaceBinding, "mismatch");
    assert.equal(fetches, 0);
    assert.equal(JSON.stringify(protocolMismatch).includes(PRODUCTION_TOKEN), false);
    storage.athenaCompanionCredential = { token: LOCAL_TOKEN, athenaOrigin: LOCAL };
    const reverse = await ask(
      inside(`{ type: "companion-command", protocol: 1, requestId: "bundle-reverse", command: "status", payload: { checkConnection: true } }`),
      productionSender,
    );
    assert.equal((reverse.status as { connection: { workspaceBinding: string } }).connection.workspaceBinding, "mismatch");
    assert.equal(fetches, 0);
    const reverseLegacy = await ask({ type: "connection-status" }, productionSender);
    assert.equal(reverseLegacy.connected, false);
    assert.equal(reverseLegacy.athenaOrigin, null);
    const home = await ask(
      inside(`{ type: "companion-command", protocol: 1, requestId: "bundle-home", command: "status", payload: { checkConnection: true } }`),
      localSender,
    );
    assert.equal(fetches > 0, true);
    assert.notEqual((home.status as { connection: { workspaceBinding: string } }).connection.workspaceBinding, "mismatch");
    assert.equal((storage.athenaCompanionCredential as { token: string }).token, LOCAL_TOKEN);
  });
});
