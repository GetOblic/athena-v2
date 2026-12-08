import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import vm from "node:vm";

import { browserAssistantBridgePresent, markBrowserAssistantPresence } from "../../lib/monitor/browserAssistantPresence";
import { createCompanionBridgeClient } from "../../lib/monitor/companionBridgeClient";
import { logoutSubmissionPlan } from "../../lib/monitor/companionLogout";
import { planCollectionSupervision, SUPERVISION_ALARM, SUPERVISION_STORAGE_KEY } from "../../prototype/monitor/chrome-companion/src/supervision";

const ROOT = join(import.meta.dirname, "../..");
const BRIDGE = join(ROOT, "prototype/monitor/chrome-companion/bridge.js");
const PRESENCE = join(ROOT, "prototype/monitor/chrome-companion/presence.js");
const BACKGROUND = join(ROOT, "prototype/monitor/chrome-companion/background.js");
const SOURCE = "athena-monitor-companion";
const ORIGIN = "http://127.0.0.1:3000";
const HREF = `${ORIGIN}/monitor`;

type PageMessage = Record<string, unknown>;
type Listener = (event: { origin: string; source: unknown; data: unknown }) => void;
type Sender = (message: unknown) => unknown;

function drain(turns = 24): Promise<void> {
  return new Promise((resolve) => {
    let left = turns;
    const step = () => {
      if (left === 0) resolve();
      else {
        left -= 1;
        setImmediate(step);
      }
    };
    step();
  });
}

function createBus() {
  const listeners: Listener[] = [];
  const posts: Array<{ message: PageMessage; origin: string }> = [];
  let delivered = 0;
  function fanout(message: PageMessage, origin: string) {
    const event = { origin, source: page, data: message };
    queueMicrotask(() => {
      if (delivered >= 60) return;
      delivered += 1;
      for (const listener of [...listeners]) listener(event);
    });
  }
  const page = {
    location: { href: HREF },
    addEventListener(_type: string, listener: Listener) {
      listeners.push(listener);
    },
    removeEventListener(_type: string, listener: Listener) {
      const index = listeners.indexOf(listener);
      if (index >= 0) listeners.splice(index, 1);
    },
    postMessage(message: PageMessage, origin: string) {
      posts.push({ message, origin });
      fanout(message, origin);
    },
  };
  return {
    page,
    posts,
    listeners,
    delivered: () => delivered,
    deliver(message: PageMessage, origin = ORIGIN) {
      fanout(message, origin);
    },
    install(sendMessage: Sender, realmError?: string) {
      const context = vm.createContext({ URL, console, window: page });
      const chrome = {
        runtime: {
          sendMessage(message: unknown) {
            const result = sendMessage(message);
            if (realmError) {
              vm.runInContext(`throw new Error(${JSON.stringify(realmError)})`, context);
            }
            return result;
          },
        },
      };
      (context as { chrome: typeof chrome }).chrome = chrome;
      vm.runInContext(readFileSync(BRIDGE, "utf8"), context, { filename: "bridge.js" });
    },
  };
}

function request(type: string, extra: PageMessage = {}): PageMessage {
  return { source: SOURCE, type, ...extra };
}

function statusPosts(posts: Array<{ message: PageMessage }>): PageMessage[] {
  return posts.filter((item) => item.message.type === "status").map((item) => item.message);
}

describe("status reply guard", () => {
  it("answers one genuine status request with one runtime call and one response", async () => {
    const bus = createBus();
    const calls: PageMessage[] = [];
    bus.install((message) => {
      calls.push(message as PageMessage);
      return Promise.resolve({ connected: true });
    });
    await drain(4);
    const before = calls.length;
    bus.deliver(request("status", { language: "en" }));
    bus.deliver(request("status", { language: "en" }), "https://evil.example");
    await drain();
    assert.equal(calls.length - before, 1);
    assert.equal(calls.at(-1)?.type, "connection-status");
    assert.equal(calls.at(-1)?.language, "en");
    const replies = statusPosts(bus.posts);
    assert.equal(replies.length, 1);
    assert.equal(replies[0]?.connected, true);
    assert.equal(replies[0]?.reason, null);
    assert.ok(bus.delivered() < 20);
  });

  it("does not call the runtime again when that response is delivered back", async () => {
    const bus = createBus();
    const calls: unknown[] = [];
    bus.install((message) => {
      calls.push(message);
      return Promise.resolve({ connected: true });
    });
    await drain(4);
    bus.deliver(request("status"));
    await drain();
    const reply = statusPosts(bus.posts)[0];
    assert.ok(reply);
    const afterReply = calls.length;
    bus.listeners[0]?.({ origin: ORIGIN, source: bus.page, data: reply });
    bus.deliver(reply);
    await drain();
    assert.equal(calls.length, afterReply);
    assert.equal(statusPosts(bus.posts).length, 1);
  });

  it("treats connected: false as a reply", async () => {
    const bus = createBus();
    const calls: unknown[] = [];
    bus.install((message) => {
      calls.push(message);
      return Promise.resolve({ connected: false });
    });
    await drain(4);
    bus.deliver(request("status"));
    await drain();
    assert.equal(calls.length, 1);
    const reply = statusPosts(bus.posts)[0];
    assert.equal(reply?.connected, false);
    assert.equal(Object.prototype.hasOwnProperty.call(reply, "connected"), true);
    bus.deliver(request("status", { connected: false }));
    bus.deliver(request("status", { connected: false, reason: null }));
    await drain();
    assert.equal(calls.length, 1);
    assert.equal(statusPosts(bus.posts).length, 1);
  });

  it("does not turn a context-invalidated status response into another request", async () => {
    const bus = createBus();
    const calls: unknown[] = [];
    bus.install(() => {
      calls.push("invalidated");
    }, "Extension context invalidated.");
    await drain(4);
    bus.deliver(request("status"));
    await drain();
    assert.equal(calls.length, 1);
    const reply = statusPosts(bus.posts)[0];
    assert.equal(reply?.connected, false);
    assert.equal(reply?.reason, "context-invalidated");
    await drain();
    assert.equal(calls.length, 1);

    const live = createBus();
    const liveCalls: unknown[] = [];
    live.install((message) => {
      liveCalls.push(message);
      return Promise.resolve({ connected: true });
    });
    await drain(4);
    live.deliver(request("status", { connected: false, reason: "context-invalidated" }));
    await drain();
    assert.equal(liveCalls.length, 0);
    assert.equal(statusPosts(live.posts).length, 0);
  });

  it("keeps one invalidated listener and one live listener bounded", async () => {
    const bus = createBus();
    const live: unknown[] = [];
    const stale: unknown[] = [];
    bus.install((message) => {
      live.push(message);
      return Promise.resolve({ connected: true });
    });
    bus.install(() => {
      stale.push("invalidated");
    }, "Extension context invalidated.");
    await drain(4);
    assert.equal(bus.listeners.length, 2);
    bus.deliver(request("status", { language: "fr" }));
    await drain();
    assert.equal(live.length, 1);
    assert.equal(stale.length, 1);
    assert.equal(statusPosts(bus.posts).length, 2);
    const reasons = statusPosts(bus.posts).map((item) => item.reason);
    assert.equal(reasons.includes("context-invalidated"), true);
    assert.equal(reasons.includes(null), true);
    await drain();
    assert.equal(live.length, 1);
    assert.equal(stale.length, 1);
    assert.ok(bus.delivered() < 30);
  });

  it("lets a protocol-1 status win over the legacy reply from the same probe", async () => {
    const bus = createBus();
    const calls: PageMessage[] = [];
    bus.install((message) => {
      const record = message as PageMessage;
      calls.push(record);
      if (record.type === "companion-command") {
        return Promise.resolve({
          protocol: 1,
          requestId: record.requestId,
          command: record.command,
          ok: true,
          status: {
            credentialPresent: false,
            companion: { version: "0.4.0", protocolVersion: 1 },
            connection: { state: "absent", workspaceBinding: "unverified" },
          },
        });
      }
      return Promise.resolve({ connected: false });
    });
    const page = {} as Record<string, unknown>;
    markBrowserAssistantPresence(page);
    const client = createCompanionBridgeClient({
      origin: ORIGIN,
      timeoutMs: 200,
      connectionTimeoutMs: 400,
      bridgePresent: () => browserAssistantBridgePresent(page),
      postMessage: (message, origin) => bus.page.postMessage(message as PageMessage, origin),
      addEventListener: (type, listener) => bus.page.addEventListener(type, listener as Listener),
      removeEventListener: (type, listener) => bus.page.removeEventListener(type, listener as Listener),
    });
    const pending = client.probe({ checkConnection: true });
    const result = await pending;
    await drain();
    assert.equal(result.kind, "status");
    if (result.kind === "status") {
      assert.equal(result.report.version, "0.4.0");
      assert.equal(result.report.protocolVersion, 1);
    }
    assert.equal(calls.filter((item) => item.type === "companion-command").length, 1);
    assert.equal(calls.filter((item) => item.type === "connection-status").length, 1);
    client.dispose();
  });

  it("does not turn repeated bridge-ready events into a status probe loop", async () => {
    const bus = createBus();
    const calls: unknown[] = [];
    bus.install((message) => {
      calls.push(message);
      return Promise.resolve({ connected: true });
    });
    await drain(4);
    for (let index = 0; index < 20; index += 1) {
      bus.page.postMessage(request("bridge-ready", { protocol: 1 }), ORIGIN);
    }
    await drain();
    assert.equal(calls.length, 0);
    assert.equal(statusPosts(bus.posts).length, 0);

    const posted: PageMessage[] = [];
    const listeners: Listener[] = [];
    let ready = 0;
    const client = createCompanionBridgeClient({
      origin: ORIGIN,
      timeoutMs: 200,
      bridgePresent: () => true,
      onBridgeReady: () => {
        ready += 1;
        void client.probe();
      },
      postMessage: (message) => {
        posted.push(message as PageMessage);
      },
      addEventListener: (_type, listener) => {
        listeners.push(listener as Listener);
      },
      removeEventListener: () => undefined,
    });
    const listener = listeners[0];
    assert.equal(typeof listener, "function");
    for (let index = 0; index < 20; index += 1) {
      listener?.({ origin: ORIGIN, source: null, data: request("bridge-ready", { protocol: 1 }) });
    }
    assert.equal(ready, 20);
    assert.equal(posted.filter((item) => item.type === "status").length, 1);
    assert.equal(posted.filter((item) => item.type === "command" && item.command === "status").length, 1);
    client.dispose();
  });

  it("still pairs and revokes once when their status reply comes back", async () => {
    const bus = createBus();
    const calls: PageMessage[] = [];
    bus.install((message) => {
      const record = message as PageMessage;
      calls.push(record);
      return Promise.resolve({ connected: true, token: `amc_${"c".repeat(48)}` });
    });
    await drain(4);
    bus.deliver(request("pair", { token: `amc_${"d".repeat(48)}` }));
    bus.deliver(request("revoke"));
    await drain();
    assert.equal(calls.filter((item) => item.type === "pair").length, 1);
    assert.equal(calls.filter((item) => item.type === "connection-status").length, 1);
    assert.equal(JSON.stringify(bus.posts).includes("amc_"), false);
    const paired = bus.posts.filter((item) => item.message.type === "paired");
    assert.equal(paired.length, 1);
    await drain();
    assert.equal(calls.length, 2);
  });
});

describe("bounded reload lifecycle", () => {
  it("does not inject again for connection-status, and a settled record performs no reconcile write", async () => {
    const injections: Array<{ files?: string[]; world?: string }> = [];
    const writes: Array<Record<string, unknown>> = [];
    const storage: Record<string, unknown> = {
      [SUPERVISION_STORAGE_KEY]: {
        jobId: "job-1",
        sourceId: "bonobo",
        tabId: 4,
        generation: 2,
        phase: "settled",
        finishAttempts: 1,
        startedAt: "2026-12-08T00:00:00.000Z",
        lastProgressAt: "2026-12-08T00:00:00.000Z",
      },
    };
    let fetches = 0;
    const listeners: Record<string, Array<(...args: never[]) => unknown>> = {
      onMessage: [],
      onInstalled: [],
      onStartup: [],
      onRemoved: [],
      onUpdated: [],
      onAlarm: [],
    };
    const chrome = {
      runtime: {
        onMessage: { addListener: (fn: (typeof listeners.onMessage)[number]) => listeners.onMessage.push(fn) },
        onInstalled: { addListener: (fn: (typeof listeners.onInstalled)[number]) => listeners.onInstalled.push(fn) },
        onStartup: { addListener: (fn: (typeof listeners.onStartup)[number]) => listeners.onStartup.push(fn) },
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
            writes.push(items);
            Object.assign(storage, items);
          },
          remove: async (key: string) => {
            delete storage[key];
          },
        },
      },
      tabs: {
        query: async () => [{ id: 7, url: `${ORIGIN}/monitor` }],
        sendMessage: async () => ({}),
        onRemoved: { addListener: (fn: (typeof listeners.onRemoved)[number]) => listeners.onRemoved.push(fn) },
        onUpdated: { addListener: (fn: (typeof listeners.onUpdated)[number]) => listeners.onUpdated.push(fn) },
      },
      scripting: {
        executeScript: async (details: { files?: string[]; world?: string }) => {
          injections.push(details);
        },
      },
      alarms: {
        create: () => undefined,
        onAlarm: { addListener: (fn: (typeof listeners.onAlarm)[number]) => listeners.onAlarm.push(fn) },
      },
    };
    const context = vm.createContext({
      URL,
      console,
      chrome,
      fetch: () => {
        fetches += 1;
        return Promise.reject(new Error("network"));
      },
    });
    vm.runInContext(readFileSync(BACKGROUND, "utf8"), context, { filename: "background.js" });
    await drain();
    assert.deepEqual(
      injections.map((item) => ({ files: Array.from(item.files ?? []), world: item.world ?? null })),
      [
        { files: ["bridge.js"], world: null },
        { files: ["presence.js"], world: "MAIN" },
      ],
    );
    const started = injections.length;
    const onMessage = listeners.onMessage[0];
    assert.equal(typeof onMessage, "function");
    for (let index = 0; index < 6; index += 1) {
      onMessage?.({ type: "connection-status", language: "en" } as never, {} as never, (() => undefined) as never);
    }
    await drain();
    assert.equal(injections.length, started);
    assert.equal(fetches, 0);
    assert.equal(writes.some((item) => SUPERVISION_STORAGE_KEY in item), false);

    const onInstalled = listeners.onInstalled[0];
    const onAlarm = listeners.onAlarm[0];
    assert.equal(typeof onInstalled, "function");
    assert.equal(typeof onAlarm, "function");
    onInstalled?.({ reason: "update" } as never);
    onAlarm?.({ name: SUPERVISION_ALARM } as never);
    await drain();
    assert.equal(injections.length, started + 2);
    assert.equal(fetches, 0);
    assert.equal(writes.some((item) => SUPERVISION_STORAGE_KEY in item), false);
    assert.equal(
      planCollectionSupervision({
        record: storage[SUPERVISION_STORAGE_KEY] as {
          jobId: string;
          sourceId: string;
          monitorId: string | null;
          monitorName: string | null;
          tabId: number;
          generation: number;
          contract: string | null;
          startedAt: string;
          absoluteCapAt: string | null;
          lastProgressAt: string;
          phase: "settled";
          finishAttempts: number;
        },
        event: "wake",
        pingAlive: false,
        session: "none",
      }).action,
      "ignore",
    );
  });
});

describe("hydration-safe presence and logout release", () => {
  it("sets the page flag without touching the document and releases without a bearer", async () => {
    const page = {} as Record<string, unknown>;
    const context = vm.createContext({ window: page, console });
    vm.runInContext(readFileSync(PRESENCE, "utf8"), context, { filename: "presence.js" });
    assert.equal(browserAssistantBridgePresent(page), true);
    assert.equal("document" in context, false);
    assert.equal(logoutSubmissionPlan(browserAssistantBridgePresent({})), "immediate");
    assert.equal(logoutSubmissionPlan(browserAssistantBridgePresent(page)), "release");

    const bus = createBus();
    const calls: PageMessage[] = [];
    const token = `amc_${"e".repeat(48)}`;
    bus.install((message) => {
      const record = message as PageMessage;
      calls.push(record);
      return Promise.resolve({
        protocol: 1,
        requestId: record.requestId,
        command: "release-connection",
        ok: true,
        revoked: true,
        localRemoved: true,
        token,
        authorization: `Bearer ${token}`,
      });
    });
    const client = createCompanionBridgeClient({
      origin: ORIGIN,
      timeoutMs: 200,
      bridgePresent: () => browserAssistantBridgePresent(page),
      postMessage: (message, origin) => bus.page.postMessage(message as PageMessage, origin),
      addEventListener: (type, listener) => bus.page.addEventListener(type, listener as Listener),
      removeEventListener: (type, listener) => bus.page.removeEventListener(type, listener as Listener),
    });
    const released = await client.release();
    await drain();
    assert.equal(released.revoked, true);
    assert.equal(released.localRemoved, true);
    const command = calls.find((item) => item.type === "companion-command");
    assert.equal(command?.command, "release-connection");
    assert.equal(JSON.stringify(command).includes(token), false);
    assert.equal(JSON.stringify(command).toLowerCase().includes("bearer"), false);
    assert.equal(JSON.stringify(bus.posts).includes(token), false);
    assert.equal(calls.filter((item) => item.type === "companion-command").length, 1);
    client.dispose();
  });
});
