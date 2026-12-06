"use strict";
(() => {
  // prototype/monitor/chrome-companion/src/athenaOrigin.ts
  var PRODUCTION_ATHENA_ORIGIN = "https://athena-v2.getoblic.com";
  var LOCAL_HOSTS = /* @__PURE__ */ new Set(["localhost", "127.0.0.1"]);
  var COMPANION_API_PREFIX = "/api/monitor/companion/";
  function approvedAthenaOrigin(value) {
    let url;
    try {
      url = new URL(value);
    } catch {
      return null;
    }
    if (url.username !== "" || url.password !== "") return null;
    if (url.protocol === "https:" && url.hostname === "athena-v2.getoblic.com" && url.port === "") {
      return PRODUCTION_ATHENA_ORIGIN;
    }
    if ((url.protocol === "http:" || url.protocol === "https:") && LOCAL_HOSTS.has(url.hostname)) {
      return url.origin;
    }
    return null;
  }
  function acceptCompanionPairing(input) {
    if (typeof input.token !== "string" || !input.token.startsWith("amc_")) return null;
    if (typeof input.athenaOrigin !== "string") return null;
    const sender = approvedAthenaOrigin(input.senderUrl);
    const claimed = approvedAthenaOrigin(input.athenaOrigin);
    if (!sender || !claimed || sender !== claimed) return null;
    return { token: input.token, athenaOrigin: claimed };
  }
  function companionApiDestination(athenaOrigin, path) {
    const origin = approvedAthenaOrigin(athenaOrigin);
    if (!origin) return null;
    if (!path.startsWith(COMPANION_API_PREFIX)) return null;
    if (path.includes("\\") || path.includes("\n") || path.includes("\r") || path.includes("\0")) return null;
    let destination;
    try {
      destination = new URL(path, origin);
    } catch {
      return null;
    }
    if (destination.origin !== origin) return null;
    if (!destination.pathname.startsWith(COMPANION_API_PREFIX)) return null;
    return destination.toString();
  }

  // prototype/monitor/chrome-companion/src/copy.ts
  var COMPANION_LANGUAGES = ["en", "fr", "es", "it", "de", "pt"];
  var LANGUAGE_SET = new Set(COMPANION_LANGUAGES);
  function acceptedCompanionLanguage(value) {
    if (typeof value !== "string") return null;
    const code = value.trim().toLowerCase().split("-")[0] ?? "";
    return LANGUAGE_SET.has(code) ? code : null;
  }

  // prototype/monitor/limits.ts
  var MONITOR_LIMITS = {
    maxFamilies: 20,
    maxListingPages: 2,
    maxProductUrls: 80,
    maxRequests: 40,
    maxConcurrency: 1,
    delayMs: 400,
    pageTimeoutMs: 2e4,
    siteDeadlineMs: 8 * 6e4,
    maxHtmlBytes: 4e6,
    maxTextLength: 300
  };

  // prototype/monitor/chrome-companion/src/model.ts
  var LANGUAGE_KEY = "athenaCompanionLanguage";
  var SAMPLE_FAMILY_TARGET = MONITOR_LIMITS.maxFamilies;

  // prototype/monitor/chrome-companion/src/background.ts
  var STORAGE_KEY = "athenaCompanionCredential";
  function chromeApi() {
    return globalThis.chrome;
  }
  function senderUrl(sender) {
    return sender.tab?.url ?? sender.url ?? "";
  }
  async function readLanguage() {
    const stored = await chromeApi().storage.local.get(LANGUAGE_KEY);
    return acceptedCompanionLanguage(stored[LANGUAGE_KEY]);
  }
  async function rememberLanguage(value) {
    const language = acceptedCompanionLanguage(value);
    if (!language) return;
    await chromeApi().storage.local.set({ [LANGUAGE_KEY]: language });
  }
  async function readCredential() {
    const stored = await chromeApi().storage.local.get(STORAGE_KEY);
    const value = stored[STORAGE_KEY];
    if (!value || typeof value !== "object") return null;
    const record = value;
    if (typeof record.token !== "string" || typeof record.athenaOrigin !== "string") return null;
    const origin = approvedAthenaOrigin(record.athenaOrigin);
    if (!origin) return null;
    return { token: record.token, athenaOrigin: origin };
  }
  async function callAthena(message) {
    const credential = await readCredential();
    if (!credential) return { ok: false, error: { code: "CREDENTIAL_REQUIRED" } };
    const path = typeof message.path === "string" ? message.path : "";
    const destination = companionApiDestination(credential.athenaOrigin, path);
    if (!destination) return { ok: false, error: { code: "INVALID_REQUEST" } };
    const method = message.method === "POST" ? "POST" : "GET";
    const response = await fetch(destination, {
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
      const paired = acceptCompanionPairing({
        senderUrl: senderUrl(sender),
        token: message.token,
        athenaOrigin: message.athenaOrigin
      });
      if (!paired) {
        sendResponse({ ok: false });
        return false;
      }
      void Promise.all([
        chromeApi().storage.local.set({ [STORAGE_KEY]: paired }),
        rememberLanguage(message.language)
      ]).then(() => {
        sendResponse({ ok: true, connected: true });
      });
      return true;
    }
    if (message?.type === "revoke-local") {
      void chromeApi().storage.local.remove(STORAGE_KEY).then(() => sendResponse({ ok: true, connected: false }));
      return true;
    }
    if (message?.type === "connection-status") {
      void rememberLanguage(message.language).then(() => Promise.all([readCredential(), readLanguage()])).then(([credential, language]) => {
        sendResponse({
          ok: true,
          connected: credential != null,
          athenaOrigin: credential?.athenaOrigin ?? null,
          language
        });
      });
      return true;
    }
    if (message?.type === "companion-api") {
      void callAthena(message).then(sendResponse);
      return true;
    }
    return false;
  });
})();
