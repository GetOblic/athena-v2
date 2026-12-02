"use strict";
(() => {
  // prototype/monitor/chrome-companion/src/background.ts
  var STORAGE_KEY = "athenaCompanionCredential";
  function chromeApi() {
    return globalThis.chrome;
  }
  function athenaOrigin(value) {
    try {
      const url = new URL(value);
      if (url.protocol !== "http:" && url.protocol !== "https:") return null;
      if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") return null;
      return url.origin;
    } catch {
      return null;
    }
  }
  function senderIsAthena(sender) {
    const raw = sender.tab?.url ?? sender.url ?? "";
    return athenaOrigin(raw) != null;
  }
  async function readCredential() {
    const stored = await chromeApi().storage.local.get(STORAGE_KEY);
    const value = stored[STORAGE_KEY];
    if (!value || typeof value !== "object") return null;
    const record = value;
    if (typeof record.token !== "string" || typeof record.athenaOrigin !== "string") return null;
    if (!athenaOrigin(record.athenaOrigin)) return null;
    return { token: record.token, athenaOrigin: record.athenaOrigin };
  }
  async function callAthena(message) {
    const credential = await readCredential();
    if (!credential) return { ok: false, error: { code: "CREDENTIAL_REQUIRED" } };
    const path = typeof message.path === "string" && message.path.startsWith("/api/monitor/companion/") ? message.path : "";
    if (!path) return { ok: false, error: { code: "INVALID_REQUEST" } };
    const method = message.method === "POST" ? "POST" : "GET";
    const response = await fetch(`${credential.athenaOrigin}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${credential.token}`,
        ...method === "POST" ? { "Content-Type": "application/json" } : {}
      },
      body: method === "POST" ? JSON.stringify(message.body ?? {}) : void 0
    });
    return response.json();
  }
  chromeApi().runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === "pair") {
      if (!senderIsAthena(sender)) {
        sendResponse({ ok: false });
        return false;
      }
      const origin = typeof message.athenaOrigin === "string" ? athenaOrigin(message.athenaOrigin) : null;
      if (!origin || typeof message.token !== "string" || !message.token.startsWith("amc_")) {
        sendResponse({ ok: false });
        return false;
      }
      void chromeApi().storage.local.set({ [STORAGE_KEY]: { token: message.token, athenaOrigin: origin } }).then(() => {
        sendResponse({ ok: true, connected: true });
      });
      return true;
    }
    if (message?.type === "revoke-local") {
      void chromeApi().storage.local.remove(STORAGE_KEY).then(() => sendResponse({ ok: true, connected: false }));
      return true;
    }
    if (message?.type === "connection-status") {
      void readCredential().then((credential) => sendResponse({ ok: true, connected: credential != null }));
      return true;
    }
    if (message?.type === "companion-api") {
      void callAthena(message).then(sendResponse);
      return true;
    }
    return false;
  });
})();
