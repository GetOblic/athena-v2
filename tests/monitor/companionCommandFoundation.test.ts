import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import vm from "node:vm";

import { PRODUCTION_ATHENA_ORIGIN, approvedAthenaOrigin } from "../../prototype/monitor/chrome-companion/src/athenaOrigin";
import { dispatchCompanionCommand, type CompanionCommandDeps } from "../../prototype/monitor/chrome-companion/src/commandDispatch";
import {
  ATHENA_BRIDGE_MATCH_PATTERNS,
  BRIDGE_COMMANDS,
  COMPANION_PROTOCOL_VERSION,
  COMPANION_VERSION,
  IMPLEMENTED_COMMANDS,
  RESERVED_COMMANDS,
  RETAILER_HOST_PERMISSIONS,
  bridgeInjectionPlan,
  exactRetailerPage,
  legacyConnectionStatus,
  omitSecrets,
  retailerInjectionTarget,
} from "../../prototype/monitor/chrome-companion/src/commandProtocol";

const ROOT = process.cwd();
const TOKEN = `amc_${"a".repeat(48)}`;
const SENDER = "https://athena-v2.getoblic.com/monitor";
function command(fields: Record<string, unknown>): Record<string, unknown> {
  return { type: "companion-command", protocol: COMPANION_PROTOCOL_VERSION, requestId: "request-0001", payload: {}, ...fields };
}

function deps(overrides: Partial<CompanionCommandDeps> = {}): CompanionCommandDeps {
  return {
    readCredential: async () => null,
    rememberPairing: async () => {
      throw new Error("rememberPairing");
    },
    forgetPairing: async () => {
      throw new Error("forgetPairing");
    },
    readSupervision: async () => null,
    probeCredential: async () => {
      throw new Error("probeCredential");
    },
    retailerPermission: async () => "granted",
    ...overrides,
  };
}

async function run(message: unknown, sender: string | null = SENDER, overrides: Partial<CompanionCommandDeps> = {}) {
  const calls = { probe: 0, remember: 0, forget: 0, permission: 0 };
  const result = await dispatchCompanionCommand({
    message,
    senderOrigin: sender,
    deps: deps({
      probeCredential: async () => {
        calls.probe += 1;
        return { ok: false, error: { code: "NOT_FOUND" } };
      },
      rememberPairing: async () => {
        calls.remember += 1;
      },
      forgetPairing: async () => {
        calls.forget += 1;
      },
      retailerPermission: async () => {
        calls.permission += 1;
        return "granted";
      },
      ...overrides,
    }),
  });
  return { result, calls };
}

function code(result: Record<string, unknown>): string | undefined {
  const error = result.error as { code?: string } | undefined;
  return error?.code;
}

describe("companion command origins and retailer targets", () => {
  it("accepts approved Athena origins and rejects foreign pages", () => {
    assert.equal(approvedAthenaOrigin(PRODUCTION_ATHENA_ORIGIN), PRODUCTION_ATHENA_ORIGIN);
    assert.equal(approvedAthenaOrigin("http://localhost:3000/monitor"), "http://localhost:3000");
    assert.equal(approvedAthenaOrigin("http://127.0.0.1:3000/monitor"), "http://127.0.0.1:3000");
    for (const foreign of ["https://www.bonoboplanet.com/", "https://athena-v2.getoblic.com.evil.com", "https://evil.example"]) {
      assert.equal(approvedAthenaOrigin(foreign), null, foreign);
    }
  });

  it("accepts only exact registered retailer origins", () => {
    assert.deepEqual(exactRetailerPage("https://www.bonoboplanet.com/fr/jeans"), {
      sourceId: "bonobo",
      origin: "https://www.bonoboplanet.com",
    });
    assert.equal(exactRetailerPage("https://bonoboplanet.com/")?.sourceId, "bonobo");
    assert.equal(exactRetailerPage("https://www.breal.net:443/c/robes")?.origin, "https://www.breal.net");
    assert.equal(exactRetailerPage("https://cache-cache.fr/path")?.sourceId, "cache-cache");
    assert.equal(exactRetailerPage("https://www.cache-cache.fr/")?.sourceId, "cache-cache");
    for (const rejected of [
      "https://shop.bonoboplanet.com/",
      "https://bonoboplanet.com.evil.com/",
      "https://www.bonoboplanet.com.evil.com/jeans",
      "https://not-www.breal.net/",
      "https://user:pass@www.bonoboplanet.com/",
      "https://www.bonoboplanet.com:8443/",
      "http://www.bonoboplanet.com/",
      "https://www.toscane-boutique.fr/",
      "https://toscane-boutique.fr/fr/robes-c-7.htm",
      "javascript:alert(1)",
    ]) {
      assert.equal(exactRetailerPage(rejected), null, rejected);
    }
  });

  it("revalidates the tab origin before a retailer could be injected", () => {
    assert.equal(retailerInjectionTarget("https://www.bonoboplanet.com/c/jeans", "bonobo"), "https://www.bonoboplanet.com");
    assert.equal(retailerInjectionTarget("https://bonoboplanet.com/", "breal"), null);
    assert.equal(retailerInjectionTarget("https://www.toscane-boutique.fr/", "toscane"), null);
    assert.equal(retailerInjectionTarget("https://shop.cache-cache.fr/", "cache-cache"), null);
  });
});

describe("companion command envelope", () => {
  it("rejects an incompatible protocol and correlates the request", async () => {
    for (const protocol of [0, 2, "1", null]) {
      const { result } = await run(command({ protocol, requestId: "proto-request", command: "status" }));
      assert.equal(result.ok, false);
      assert.equal(result.requestId, "proto-request");
      assert.equal(result.command, "status");
      assert.equal(result.protocol, COMPANION_PROTOCOL_VERSION);
      assert.equal(code(result), "PROTOCOL_UNSUPPORTED");
    }
  });

  it("rejects an unknown command, including a generic execute command", async () => {
    for (const name of ["execute", "eval", "fetch", "collect"]) {
      const { result, calls } = await run(command({ requestId: "unknown-request", command: name }));
      assert.equal(result.ok, false);
      assert.equal(result.requestId, "unknown-request");
      assert.equal(result.command, null);
      assert.equal(code(result), "UNKNOWN_COMMAND");
      assert.equal(calls.remember, 0);
      assert.equal(calls.probe, 0);
    }
  });

  it("rejects unexpected envelope and payload fields", async () => {
    const script = await run(command({ requestId: "field-request", script: "chrome.scripting.executeScript()" }));
    assert.equal(code(script.result), "UNEXPECTED_FIELD");
    assert.equal(script.result.requestId, "field-request");
    const payload = await run(
      command({
        requestId: "payload-request",
        command: "collect-assigned",
        payload: { jobId: "job-1", categories: ["jeans"], outcome: "complete", organizationId: "org-1", url: "https://evil.example" },
      }),
    );
    assert.equal(payload.result.ok, false);
    assert.equal(payload.result.requestId, "payload-request");
    assert.equal(code(payload.result), "UNEXPECTED_FIELD");
    assert.equal(payload.calls.probe, 0);
  });

  it("does not echo a credential-shaped request id", async () => {
    const { result } = await run(command({ requestId: TOKEN, command: "status" }));
    assert.equal(result.requestId, null);
    assert.equal(code(result), "INVALID_REQUEST");
    assert.equal(JSON.stringify(result).includes(TOKEN), false);
  });
});

describe("companion status contract", () => {
  it("reports the companion without treating a stored token as this workspace", async () => {
    let probed = false;
    const { result } = await run(command({ requestId: "status-request", command: "status", payload: { checkConnection: true } }), SENDER, {
      readCredential: async () => ({ token: TOKEN, athenaOrigin: PRODUCTION_ATHENA_ORIGIN }),
      readSupervision: async () => ({
        jobId: "job-1",
        sourceId: "bonobo",
        tabId: 7,
        phase: "collecting",
        generation: 3,
      }),
      probeCredential: async () => {
        probed = true;
        return { ok: true, token: TOKEN, assignment: { outcome: "complete", token: TOKEN } };
      },
      retailerPermission: async (sourceId) => (sourceId === "breal" ? "missing" : "granted"),
    });
    assert.equal(probed, true);
    assert.equal(result.ok, true);
    assert.equal(result.requestId, "status-request");
    const status = result.status as {
      companion: { responding: boolean; version: string; protocolVersion: number; contracts: string[] };
      credentialPresent: boolean;
      connection: { checked: boolean; state: string; credentialAccepted: boolean; workspaceBinding: string };
      retailerPermissions: { bonobo: string; breal: string; "cache-cache": string };
      activeCollection: { known: boolean; phase?: string; jobId?: string; outcome?: string };
      connected?: boolean;
    };
    assert.equal(status.companion.responding, true);
    assert.equal(status.companion.version, COMPANION_VERSION);
    assert.equal(status.companion.protocolVersion, 1);
    assert.deepEqual(status.companion.contracts, ["m36", "m38j"]);
    assert.equal(status.credentialPresent, true);
    assert.equal(status.connection.checked, true);
    assert.equal(status.connection.state, "accepted");
    assert.equal(status.connection.credentialAccepted, true);
    assert.equal(status.connection.workspaceBinding, "unverified");
    assert.equal(status.connected, undefined);
    assert.deepEqual(status.retailerPermissions, { bonobo: "granted", breal: "missing", "cache-cache": "granted" });
    assert.deepEqual(status.activeCollection, { known: true, phase: "collecting", jobId: "job-1", sourceId: "bonobo" });
    assert.equal(JSON.stringify(result).includes(TOKEN), false);
    assert.equal(JSON.stringify(result).includes("complete"), false);
  });

  it("distinguishes a missing, expired, revoked, and unchecked credential", async () => {
    const absent = await run(command({ command: "status", payload: { checkConnection: true }, requestId: "absent-request" }));
    assert.equal(absent.calls.probe, 0);
    assert.equal((absent.result.status as { connection: { state: string } }).connection.state, "absent");

    const unchecked = await run(
      command({ command: "status", payload: {}, requestId: "stored-request" }),
      SENDER,
      { readCredential: async () => ({ token: TOKEN, athenaOrigin: PRODUCTION_ATHENA_ORIGIN }) },
    );
    assert.equal(unchecked.calls.probe, 0);
    const stored = unchecked.result.status as { credentialPresent: boolean; connection: { state: string; credentialAccepted: boolean } };
    assert.equal(stored.credentialPresent, true);
    assert.equal(stored.connection.state, "not_checked");
    assert.equal(stored.connection.credentialAccepted, false);

    for (const [probeCode, state] of [
      ["CREDENTIAL_EXPIRED", "expired"],
      ["CREDENTIAL_REVOKED", "revoked"],
      ["CREDENTIAL_REQUIRED", "rejected"],
      ["REQUEST_NETWORK", "unavailable"],
    ] as const) {
      const { result } = await run(command({ command: "status", payload: { checkConnection: true }, requestId: `${state}-request` }), SENDER, {
        readCredential: async () => ({ token: TOKEN, athenaOrigin: PRODUCTION_ATHENA_ORIGIN }),
        probeCredential: async () => ({ ok: false, error: { code: probeCode }, token: TOKEN }),
      });
      const status = result.status as { credentialPresent: boolean; connection: { state: string; credentialAccepted: boolean; workspaceBinding: string } };
      assert.equal(status.connection.state, state, probeCode);
      assert.equal(status.connection.credentialAccepted, false);
      assert.equal(status.connection.workspaceBinding, "unverified");
      assert.equal(status.credentialPresent, true);
      assert.equal(JSON.stringify(result).includes(TOKEN), false);
    }
  });

  it("keeps the 0.3.5 connection status free of the bearer token", () => {
    const legacy = legacyConnectionStatus({
      credentialPresent: true,
      athenaOrigin: PRODUCTION_ATHENA_ORIGIN,
      language: "fr",
    });
    assert.deepEqual(legacy, {
      ok: true,
      connected: true,
      athenaOrigin: PRODUCTION_ATHENA_ORIGIN,
      language: "fr",
    });
    assert.equal(JSON.stringify(legacy).includes("amc_"), false);
    assert.equal(JSON.stringify(omitSecrets({ token: TOKEN, note: `prefix ${TOKEN} suffix`, authorization: TOKEN })).includes(TOKEN), false);
  });
});

describe("companion command authorization", () => {
  it("rejects a foreign sender before reading a credential", async () => {
    const { result } = await run(command({ command: "status", requestId: "foreign-request" }), "https://www.bonoboplanet.com/jeans", {
      readCredential: async () => {
        throw new Error("credential read");
      },
    });
    assert.equal(result.ok, false);
    assert.equal(result.requestId, "foreign-request");
    assert.equal(code(result), "FOREIGN_ORIGIN");
    assert.equal(result.status, undefined);
  });

  it("pairs and revokes through the validated envelope without returning the token", async () => {
    const stored: { token?: string; athenaOrigin?: string } = {};
    const paired = await run(command({ command: "pair", requestId: "pair-request", payload: { token: TOKEN, language: "fr" } }), SENDER, {
      rememberPairing: async (value) => {
        stored.token = value.token;
        stored.athenaOrigin = value.athenaOrigin;
      },
    });
    assert.equal(paired.result.ok, true);
    assert.equal(paired.result.requestId, "pair-request");
    assert.equal(paired.result.credentialPresent, true);
    assert.equal(stored.token, TOKEN);
    assert.equal(stored.athenaOrigin, PRODUCTION_ATHENA_ORIGIN);
    assert.equal(JSON.stringify(paired.result).includes(TOKEN), false);

    const weak = await run(command({ command: "pair", requestId: "weak-request", payload: { token: "amc_short" } }));
    assert.equal(weak.result.ok, false);
    assert.equal(code(weak.result), "INVALID_PAYLOAD");
    assert.equal(weak.calls.remember, 0);

    const credentialId = "66666666-6666-4666-8666-666666666666";
    const revoked = await run(command({ command: "revoke", requestId: "revoke-request", payload: { credentialId } }), SENDER, {
      readBoundCredential: async () => credentialId,
    });
    assert.equal(revoked.result.ok, true);
    assert.equal(revoked.result.credentialPresent, false);
    assert.equal(revoked.calls.forget, 1);
    const unmatched = await run(command({ command: "revoke", requestId: "other-credential", payload: { credentialId } }), SENDER, {
      readBoundCredential: async () => "77777777-7777-4777-8777-777777777777",
    });
    assert.equal(code(unmatched.result), "CREDENTIAL_MISMATCH");
    assert.equal(unmatched.calls.forget, 0);

    const dirty = await run(command({ command: "revoke", requestId: "dirty-request", payload: { organizationId: "org-1" } }));
    assert.equal(code(dirty.result), "UNEXPECTED_FIELD");
    assert.equal(dirty.calls.forget, 0);
  });

  it("validates registered retailers and fails closed when host permission is missing", async () => {
    const toscane = await run(command({ command: "open-registered-retailer", requestId: "toscane-request", payload: { sourceId: "toscane" } }), SENDER, {
      retailerPermission: async () => {
        throw new Error("permission");
      },
    });
    assert.equal(code(toscane.result), "UNSUPPORTED_RETAILER");

    const bound = {
      readCredential: async () => ({ token: TOKEN, athenaOrigin: SENDER }),
      probeCredential: async () => ({ ok: true }),
      probeWorkspaceBinding: async () => ({ ok: true, bound: true, credentialId: "66666666-6666-4666-8666-666666666666" }),
    };
    const missing = await run(command({ command: "discover-registered-retailer", requestId: "missing-request", payload: { sourceId: "bonobo" } }), SENDER, {
      ...bound,
      retailerPermission: async () => "missing",
    });
    assert.equal(missing.result.ok, false);
    assert.equal(code(missing.result), "HOST_PERMISSION_REQUIRED");

    const unknown = await run(command({ command: "open-registered-retailer", requestId: "unknown-permission", payload: { sourceId: "cache-cache" } }), SENDER, {
      ...bound,
      retailerPermission: async () => "unknown",
    });
    assert.equal(code(unknown.result), "HOST_PERMISSION_UNKNOWN");
  });

  it("rejects client-supplied assignment authority", async () => {
    for (const name of ["collect-assigned", "continue-assigned", "cancel-assigned"] as const) {
      const dirty = await run(
        command({
          command: name,
          requestId: `${name}-request`,
          payload: {
            jobId: "job-1",
            categoryUrls: ["https://evil.example/sale"],
            url: "https://evil.example/sale",
            organizationId: "org-1",
            outcome: "completed",
          },
        }),
      );
      assert.equal(dirty.result.ok, false, name);
      assert.equal(code(dirty.result), "UNEXPECTED_FIELD");
      assert.equal(dirty.calls.probe, 0);
    }
    const unavailable = await run(command({ command: "collect-assigned", requestId: "empty-collect", payload: {} }));
    assert.equal(code(unavailable.result), "UNAVAILABLE");
    assert.deepEqual(IMPLEMENTED_COMMANDS, [
      "status",
      "pair",
      "revoke",
      "open-registered-retailer",
      "discover-registered-retailer",
      "collect-assigned",
      "continue-assigned",
      "cancel-assigned",
      "focus-owned-retailer",
      "release-connection",
    ]);
    assert.deepEqual(RESERVED_COMMANDS, []);
    assert.equal((BRIDGE_COMMANDS as readonly string[]).includes("execute"), false);
  });
});

describe("companion post-install bridge filter", () => {
  it("keeps injection inside approved Athena origins", () => {
    const plan = bridgeInjectionPlan([
      "https://athena-v2.getoblic.com/monitor",
      "https://athena-v2.getoblic.com/monitor?surface=network",
      "http://localhost:3000/monitor",
      "https://www.bonoboplanet.com/jeans",
      "https://www.breal.net/",
      "https://www.toscane-boutique.fr/",
      "https://evil.example/monitor",
      12,
    ]);
    assert.deepEqual(plan.origins, [PRODUCTION_ATHENA_ORIGIN, "http://localhost:3000"]);
    assert.equal(plan.rejected, 5);
    assert.deepEqual([...ATHENA_BRIDGE_MATCH_PATTERNS], [
      "http://localhost/*",
      "http://127.0.0.1/*",
      "https://athena-v2.getoblic.com/*",
    ]);
  });
});

describe("companion manifest and preserved popup path", () => {
  it("adds retailer host permissions without broadening the extension", () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, "prototype/monitor/chrome-companion/manifest.json"), "utf8")) as {
      version: string;
      permissions: string[];
      host_permissions: string[];
      action: { default_popup?: string };
      externally_connectable?: unknown;
    };
    assert.equal(manifest.version, "0.4.1");
    assert.deepEqual(manifest.permissions, ["activeTab", "alarms", "storage", "scripting"]);
    assert.equal(manifest.action.default_popup, "popup.html");
    assert.equal(manifest.externally_connectable, undefined);
    assert.equal(JSON.stringify(manifest).includes("toscane"), false);
    assert.equal(JSON.stringify(manifest).includes("all_urls"), false);
    for (const forbidden of ["tabs", "cookies", "webRequest", "debugger", "history"]) {
      assert.equal(manifest.permissions.includes(forbidden), false, forbidden);
    }
    for (const pattern of RETAILER_HOST_PERMISSIONS) assert.equal(manifest.host_permissions.includes(pattern), true, pattern);
    const popup = readFileSync(join(ROOT, "prototype/monitor/chrome-companion/src/popup.ts"), "utf8");
    const background = readFileSync(join(ROOT, "prototype/monitor/chrome-companion/src/background.ts"), "utf8");
    const dispatch = readFileSync(join(ROOT, "prototype/monitor/chrome-companion/src/commandDispatch.ts"), "utf8");
    assert.match(popup, /connection-status/);
    assert.doesNotMatch(popup, /revoke-local/);
    assert.match(popup, /disconnectInAthena/);
    assert.match(popup, /collect-assigned/);
    assert.match(background, /connection-status/);
    assert.match(background, /type === "pair"/);
    assert.match(background, /injectApprovedAthenaBridges/);
    assert.equal((background.match(/injectApprovedAthenaBridges\(/g) ?? []).length >= 2, true);
    assert.match(background, /credentials: "include"/);
    assert.equal(background.includes("commandLease"), false);
    assert.equal(background.includes("tabs.create"), false);
    assert.equal(dispatch.includes("executeScript"), false);
    const injection = readFileSync(join(ROOT, "prototype/monitor/chrome-companion/src/bridgeInjection.ts"), "utf8");
    assert.match(injection, /executeScript/);
    assert.match(injection, /bridge\.js/);
    assert.doesNotMatch(injection, /bonobo|breal|cache-cache|tabs\.create/);
    assert.equal(dispatch.includes("tabs.create"), false);
    assert.equal(dispatch.includes("commandLease"), false);
  });
});

describe("companion bridge command wiring", () => {
  const bundle = join(ROOT, "prototype/monitor/chrome-companion/bridge.js");

  function install(sendMessage: (message: unknown) => unknown): {
    posted: Array<{ message: { type?: string; requestId?: string; source?: string }; origin: string }>;
    listeners: number;
    deliver: (data: unknown, origin?: string) => void;
  } {
    const posted: Array<{ message: { type?: string; requestId?: string; source?: string }; origin: string }> = [];
    const listeners: Array<(event: { origin: string; source: unknown; data: unknown }) => void> = [];
    const page = {
      location: { href: "http://localhost:3000/monitor" },
      addEventListener(_type: string, listener: (event: { origin: string; source: unknown; data: unknown }) => void) {
        listeners.push(listener);
      },
      postMessage(message: { type?: string; requestId?: string; source?: string }, origin: string) {
        posted.push({ message, origin });
      },
    };
    const sandbox = vm.createContext({ URL, console, window: page });
    (sandbox as { chrome?: unknown }).chrome = { runtime: { sendMessage } };
    vm.runInContext(readFileSync(bundle, "utf8"), sandbox, { filename: "bridge.js" });
    return {
      posted,
      get listeners() {
        return listeners.length;
      },
      deliver(data: unknown, origin = "http://localhost:3000") {
        listeners[0]?.({ origin, source: page, data });
      },
    };
  }

  it("correlates a command result and drops a bearer token", async () => {
    const seen: unknown[] = [];
    const bridge = install((message) => {
      seen.push(message);
      return Promise.resolve({
        protocol: 1,
        requestId: "bridge-request",
        command: "status",
        ok: true,
        token: TOKEN,
        status: { note: TOKEN },
      });
    });
    bridge.deliver({
      source: "athena-monitor-companion",
      type: "command",
      protocol: 1,
      requestId: "bridge-request",
      command: "status",
      payload: {},
      token: TOKEN,
    });
    await new Promise((resolve) => setImmediate(resolve));
    const result = bridge.posted.find((item) => item.message.type === "command-result");
    assert.ok(result);
    assert.equal(result?.origin, "http://localhost:3000");
    assert.equal(result?.message.requestId, "bridge-request");
    assert.equal(result?.message.source, "athena-monitor-companion");
    assert.equal(JSON.stringify(result?.message).includes(TOKEN), false);
    assert.equal(JSON.stringify(seen).includes(TOKEN), false);
  });

  it("ignores a foreign page and a second bridge installation", async () => {
    const bridge = install(() => Promise.resolve({ connected: true }));
    const before = bridge.posted.length;
    bridge.deliver({ source: "athena-monitor-companion", type: "status" }, "https://evil.example");
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(bridge.posted.length, before);
    assert.equal(bridge.listeners, 1);
    const pageListeners: unknown[] = [];
    const page = {
      location: { href: "http://127.0.0.1:3000/monitor" },
      addEventListener(_type: string, listener: unknown) {
        pageListeners.push(listener);
      },
      removeEventListener(_type: string, listener: unknown) {
        const index = pageListeners.indexOf(listener);
        if (index >= 0) pageListeners.splice(index, 1);
      },
      postMessage() {
        return undefined;
      },
    };
    const context = vm.createContext({ URL, console, window: page });
    vm.runInContext(readFileSync(bundle, "utf8"), context, { filename: "bridge.js" });
    vm.runInContext(readFileSync(bundle, "utf8"), context, { filename: "bridge.js" });
    assert.equal(pageListeners.length, 1);
  });
});
