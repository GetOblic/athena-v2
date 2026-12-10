"use strict";
(() => {
  // prototype/monitor/chrome-companion/src/distributionProfile.ts
  var COMMERCIAL = false;
  function developmentOrigin(url) {
    if (COMMERCIAL) return null;
    if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") return null;
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin;
  }
  var DEVELOPMENT_ATHENA_MATCHES = COMMERCIAL ? [] : ["http://localhost/*", "http://127.0.0.1/*"];

  // prototype/monitor/chrome-companion/src/athenaOrigin.ts
  var PRODUCTION_ATHENA_ORIGIN = "https://athena-v2.getoblic.com";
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
    return developmentOrigin(url);
  }
  function bridgePairingTarget(pageHref, eventOrigin, sameWindow) {
    if (!sameWindow) return null;
    const pageOrigin = approvedAthenaOrigin(pageHref);
    if (!pageOrigin || eventOrigin !== pageOrigin) return null;
    return pageOrigin;
  }

  // lib/monitor/companionCommandProtocol.ts
  var COMPANION_PROTOCOL_VERSION = 1;

  // prototype/monitor/chrome-companion/src/commandProtocol.ts
  var ATHENA_BRIDGE_MATCH_PATTERNS = [
    ...DEVELOPMENT_ATHENA_MATCHES,
    `${PRODUCTION_ATHENA_ORIGIN}/*`
  ];
  var IMPLEMENTED_COMMANDS = [
    "status",
    "pair",
    "revoke",
    "open-registered-retailer",
    "discover-registered-retailer",
    "collect-assigned",
    "continue-assigned",
    "cancel-assigned",
    "focus-owned-retailer",
    "release-connection"
  ];
  var RESERVED_COMMANDS = [];
  var BRIDGE_COMMANDS = [...IMPLEMENTED_COMMANDS, ...RESERVED_COMMANDS];
  var REGISTERED_RETAILERS = [
    { sourceId: "bonobo", hosts: ["bonoboplanet.com", "www.bonoboplanet.com"] },
    { sourceId: "breal", hosts: ["breal.net", "www.breal.net"] },
    { sourceId: "cache-cache", hosts: ["cache-cache.fr", "www.cache-cache.fr"] }
  ];
  var HOST_TO_SOURCE = new Map(
    REGISTERED_RETAILERS.flatMap((retailer) => retailer.hosts.map((host) => [host, retailer.sourceId]))
  );
  var RETAILER_HOST_PERMISSIONS = REGISTERED_RETAILERS.flatMap(
    (retailer) => retailer.hosts.map((host) => `https://${host}/*`)
  );
  var SECRET_KEY = /token|authorization|bearer|cookie|password|secret/i;
  var REQUEST_ID = /^[A-Za-z0-9_-]{1,64}$/;
  function safeRequestId(value) {
    if (typeof value !== "string" || !REQUEST_ID.test(value)) return null;
    if (value.startsWith("amc_")) return null;
    return value;
  }
  function commandFailure(requestId, command, code) {
    return {
      protocol: COMPANION_PROTOCOL_VERSION,
      requestId,
      command,
      ok: false,
      error: { code }
    };
  }
  function isCommandResult(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const record = value;
    const requestIdOk = record.requestId == null || typeof record.requestId === "string";
    const commandOk = record.command == null || typeof record.command === "string";
    return typeof record.ok === "boolean" && record.protocol === COMPANION_PROTOCOL_VERSION && requestIdOk && commandOk;
  }
  function omitSecrets(value) {
    if (typeof value === "string") return value.replace(/amc_[A-Za-z0-9_-]{40,80}/g, "[redacted]");
    if (Array.isArray(value)) return value.map((item) => omitSecrets(item));
    if (!value || typeof value !== "object") return value;
    const output = {};
    for (const [key, item] of Object.entries(value)) {
      if (SECRET_KEY.test(key)) continue;
      output[key] = omitSecrets(item);
    }
    return output;
  }

  // prototype/monitor/chrome-companion/src/extensionContext.ts
  function extensionContextMessage(error) {
    if (error instanceof Error) return error.message;
    if (typeof error === "string") return error;
    return "";
  }
  function isExtensionContextInvalidated(error) {
    return /extension context invalidated/i.test(extensionContextMessage(error));
  }

  // prototype/monitor/chrome-companion/src/bridge.ts
  var SOURCE = "athena-monitor-companion";
  var BRIDGE_INSTALL_KEY = "__athenaMonitorCompanionBridge";
  function chromeApi() {
    return globalThis.chrome;
  }
  function postStatus(pageOrigin, connected, reason) {
    window.postMessage({ source: SOURCE, type: "status", connected, reason }, pageOrigin);
  }
  async function sendRuntime(message) {
    try {
      const runtime = chromeApi()?.runtime ?? null;
      if (!runtime || typeof runtime.sendMessage !== "function") return "unavailable";
      const response = await runtime.sendMessage(message);
      if (!response || typeof response !== "object") return { connected: false };
      return response;
    } catch (error) {
      return isExtensionContextInvalidated(error) ? "invalidated" : "unavailable";
    }
  }
  function publish(pageOrigin, reply) {
    if (reply === "invalidated") {
      postStatus(pageOrigin, false, "context-invalidated");
      return;
    }
    if (reply === "unavailable") {
      postStatus(pageOrigin, false, null);
      return;
    }
    postStatus(pageOrigin, reply.connected === true, null);
  }
  function isLegacyStatusReply(data) {
    return Object.prototype.hasOwnProperty.call(data, "connected") || Object.prototype.hasOwnProperty.call(data, "reason");
  }
  function postCommand(pageOrigin, result) {
    const body = omitSecrets(isCommandResult(result) ? result : commandFailure(null, null, "UNAVAILABLE"));
    const record = body && typeof body === "object" && !Array.isArray(body) ? body : {};
    window.postMessage({ ...record, source: SOURCE, type: "command-result" }, pageOrigin);
  }
  function onPageMessage(event) {
    const pageOrigin = bridgePairingTarget(window.location.href, event.origin, event.source === window);
    if (!pageOrigin) return;
    const data = event.data;
    if (!data || data.source !== SOURCE) return;
    if (data.type === "command") {
      const requestId = safeRequestId(data.requestId);
      void sendRuntime({
        type: "companion-command",
        protocol: data.protocol,
        requestId: data.requestId,
        command: data.command,
        payload: data.payload
      }).then((reply) => {
        if (reply === "invalidated") {
          postCommand(pageOrigin, commandFailure(requestId, null, "CONTEXT_INVALIDATED"));
          return;
        }
        if (reply === "unavailable") {
          postCommand(pageOrigin, commandFailure(requestId, null, "UNAVAILABLE"));
          return;
        }
        postCommand(pageOrigin, reply);
      });
      return;
    }
    if (data.type === "pair" && typeof data.token === "string") {
      void sendRuntime({
        type: "pair",
        token: data.token,
        athenaOrigin: pageOrigin,
        language: data.language
      }).then((reply) => {
        if (reply === "invalidated") {
          postStatus(pageOrigin, false, "context-invalidated");
          return;
        }
        if (reply === "unavailable") {
          postStatus(pageOrigin, false, null);
          return;
        }
        window.postMessage({ source: SOURCE, type: "paired", connected: reply.connected === true, reason: null }, pageOrigin);
      });
      return;
    }
    if (data.type === "revoke") {
      void sendRuntime({ type: "connection-status" }).then((reply) => {
        publish(pageOrigin, reply);
      });
      return;
    }
    if (data.type === "status") {
      if (isLegacyStatusReply(data)) return;
      void sendRuntime({ type: "connection-status", language: data.language }).then((reply) => {
        publish(pageOrigin, reply);
      });
    }
  }
  function announce() {
    const origin = approvedAthenaOrigin(window.location.href);
    if (!origin) return;
    window.postMessage({ source: SOURCE, type: "bridge-ready", protocol: COMPANION_PROTOCOL_VERSION }, origin);
  }
  function installBridge() {
    const holder = globalThis;
    const existing = holder[BRIDGE_INSTALL_KEY];
    if (existing?.listener) window.removeEventListener("message", existing.listener);
    const listener = (event) => onPageMessage(event);
    holder[BRIDGE_INSTALL_KEY] = { listener };
    window.addEventListener("message", listener);
    announce();
  }
  installBridge();
})();
