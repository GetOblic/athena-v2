"use strict";
(() => {
  // lib/monitor/companionLogout.ts
  function credentialOverwritePlan(input) {
    if (input.activeCollection && !(input.stored && input.sameToken)) return "refuse";
    if (!input.stored) return "store";
    if (input.sameToken) return "keep";
    if (!input.explicitReplace) return "refuse";
    return "replace";
  }
  function releaseLocalDisposition(input) {
    if (!input.credentialPresent || input.ownershipRejected) return "retain";
    if (input.serverRevoked || input.alreadyRevoked) return "remove";
    return "quarantine";
  }
  var CONNECTION_QUARANTINE_STORAGE_KEY = "athenaCompanionConnectionQuarantine";
  var QUARANTINE_KEYS = /* @__PURE__ */ new Set(["version", "reason", "athenaOrigin", "credentialId", "quarantinedAt"]);
  var CREDENTIAL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  function plainText(value, max) {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > max || trimmed.includes("amc_")) return null;
    return trimmed;
  }
  function athenaOrigin(value) {
    try {
      const url = new URL(value);
      if (url.username !== "" || url.password !== "") return null;
      if (url.protocol !== "https:" && url.protocol !== "http:") return null;
      if (url.origin.includes("amc_")) return null;
      return url.origin;
    } catch {
      return null;
    }
  }
  function connectionQuarantineRecord(input) {
    const origin = athenaOrigin(input.athenaOrigin);
    const quarantinedAt = plainText(input.quarantinedAt, 40);
    if (!origin || !quarantinedAt || Number.isNaN(Date.parse(quarantinedAt))) return null;
    const credentialId = input.credentialId == null ? null : CREDENTIAL_ID.test(input.credentialId) ? input.credentialId : null;
    return {
      version: 1,
      reason: "revocation_unconfirmed",
      athenaOrigin: origin,
      credentialId,
      quarantinedAt
    };
  }
  function parseConnectionQuarantine(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const record = value;
    if (Object.keys(record).some((key) => !QUARANTINE_KEYS.has(key))) return null;
    if (record.version !== 1 || record.reason !== "revocation_unconfirmed") return null;
    const origin = typeof record.athenaOrigin === "string" ? athenaOrigin(record.athenaOrigin) : null;
    const quarantinedAt = plainText(record.quarantinedAt, 40);
    if (!origin || !quarantinedAt || Number.isNaN(Date.parse(quarantinedAt))) return null;
    if (record.athenaOrigin !== origin) return null;
    if (record.credentialId != null && (typeof record.credentialId !== "string" || !CREDENTIAL_ID.test(record.credentialId))) return null;
    return {
      version: 1,
      reason: "revocation_unconfirmed",
      athenaOrigin: origin,
      credentialId: record.credentialId == null ? null : record.credentialId,
      quarantinedAt
    };
  }
  function operationBlockedByQuarantine(quarantine) {
    return quarantine != null;
  }
  function quarantinedCredentialRecovery(input) {
    if (!input.quarantined) return "open";
    if (input.explicitReplace) return "recover";
    return "blocked";
  }
  var CANCELLATION = /* @__PURE__ */ new Set(["none", "requested", "terminal", "unconfirmed"]);
  function readReleaseCancellation(value) {
    return typeof value === "string" && CANCELLATION.has(value) ? value : "unavailable";
  }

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
    return developmentOrigin(url);
  }
  function acceptCompanionPairing(input) {
    if (typeof input.token !== "string" || !input.token.startsWith("amc_")) return null;
    if (typeof input.athenaOrigin !== "string") return null;
    const sender = approvedAthenaOrigin(input.senderUrl);
    const claimed = approvedAthenaOrigin(input.athenaOrigin);
    if (!sender || !claimed || sender !== claimed) return null;
    return { token: input.token, athenaOrigin: claimed };
  }
  function companionApiDestination(athenaOrigin2, path) {
    const origin = approvedAthenaOrigin(athenaOrigin2);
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

  // lib/monitor/companionCommandProtocol.ts
  var COMPANION_VERSION = "0.4.2";
  var COMPANION_PROTOCOL_VERSION = 1;

  // prototype/monitor/chrome-companion/src/interaction.ts
  var COMPANION_ACQUISITION_CONTRACT = "m36";
  var COMPANION_SEQUENTIAL_CONTRACT = "m38j";

  // prototype/monitor/chrome-companion/src/supervision.ts
  var SUPERVISION_STORAGE_KEY = "athenaCompanionSupervision";
  var SUPERVISION_ALARM = "athena-companion-supervision";
  var DIAGNOSTIC_TEXT = 300;
  var CATEGORY_EVIDENCE_LIMIT = 8;
  function diagnosticStorageKey(jobId, sourceId) {
    return `athenaCompanionDiagnostic:${jobId}:${sourceId}`;
  }
  function text(value) {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    return trimmed.slice(0, DIAGNOSTIC_TEXT);
  }
  function count(value) {
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
  }
  function emptyDiagnostic(jobId, sourceId, generation = 0) {
    return {
      jobId,
      sourceId,
      generation,
      startedAt: null,
      categoryUrl: null,
      listingPage: 0,
      lastProductUrl: null,
      lastAcceptedBatchId: null,
      requestTimeout: null,
      extractionFailure: null,
      contextLost: false,
      stopReason: null,
      finalizationAttempted: false,
      finalizationStatus: null,
      retailerTransition: null,
      categories: []
    };
  }
  function evidenceToken(value) {
    if (typeof value !== "string") return null;
    const trimmed = value.trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
    if (!trimmed) return null;
    return trimmed.slice(0, 80);
  }
  function nullableCount(value) {
    if (value == null) return null;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
    return Math.floor(value);
  }
  function emptyCategoryEvidence(categoryUrl) {
    return {
      categoryUrl,
      categoryId: null,
      pagesRead: 0,
      declaredListingCount: null,
      enumeratedProductLinks: 0,
      uniqueFamilies: 0,
      naturalEnd: false,
      naturalEndEvidence: null,
      paginationTermination: null,
      safetyBound: false,
      accessDenied: false,
      extractionFailures: 0,
      requestTimeouts: 0,
      collectorStopReason: null,
      submittedFinishOutcome: null,
      serverConfirmedOutcome: null
    };
  }
  function categoryEvidence(value) {
    if (!value || typeof value !== "object") return null;
    const record = value;
    const categoryUrl = text(record.categoryUrl);
    if (!categoryUrl) return null;
    return {
      categoryUrl,
      categoryId: text(record.categoryId),
      pagesRead: count(record.pagesRead),
      declaredListingCount: nullableCount(record.declaredListingCount),
      enumeratedProductLinks: count(record.enumeratedProductLinks),
      uniqueFamilies: count(record.uniqueFamilies),
      naturalEnd: record.naturalEnd === true,
      naturalEndEvidence: evidenceToken(record.naturalEndEvidence),
      paginationTermination: evidenceToken(record.paginationTermination),
      safetyBound: record.safetyBound === true,
      accessDenied: record.accessDenied === true,
      extractionFailures: count(record.extractionFailures),
      requestTimeouts: count(record.requestTimeouts),
      collectorStopReason: evidenceToken(record.collectorStopReason),
      submittedFinishOutcome: evidenceToken(record.submittedFinishOutcome),
      serverConfirmedOutcome: text(record.serverConfirmedOutcome)
    };
  }
  function categoryEvidenceList(value) {
    if (!Array.isArray(value)) return [];
    const seen = /* @__PURE__ */ new Set();
    const evidence = [];
    for (const item of value) {
      const parsed = categoryEvidence(item);
      if (!parsed || seen.has(parsed.categoryUrl)) continue;
      seen.add(parsed.categoryUrl);
      evidence.push(parsed);
      if (evidence.length >= CATEGORY_EVIDENCE_LIMIT) break;
    }
    return evidence;
  }
  function mergeCategoryEvidence(existing, incoming) {
    if (!Array.isArray(incoming)) return categoryEvidenceList(existing);
    const byUrl = new Map(categoryEvidenceList(existing).map((item) => [item.categoryUrl, item]));
    const order = [...byUrl.keys()];
    for (const item of incoming) {
      if (!item || typeof item !== "object") continue;
      const record = item;
      const categoryUrl = text(record.categoryUrl);
      if (!categoryUrl) continue;
      const current = byUrl.get(categoryUrl) ?? emptyCategoryEvidence(categoryUrl);
      const next = { ...current, categoryUrl };
      for (const [key, value] of Object.entries(record)) {
        if (key === "categoryUrl" || value === void 0) continue;
        next[key] = value;
      }
      const parsed = categoryEvidence(next);
      if (!parsed) continue;
      if (!byUrl.has(categoryUrl)) order.push(categoryUrl);
      byUrl.set(categoryUrl, parsed);
    }
    return order.flatMap((url) => {
      const item = byUrl.get(url);
      return item ? [item] : [];
    }).slice(0, CATEGORY_EVIDENCE_LIMIT);
  }
  function parseDiagnostic(value) {
    if (!value || typeof value !== "object") return null;
    const record = value;
    if (typeof record.jobId !== "string" || !record.jobId) return null;
    if (typeof record.sourceId !== "string" || !record.sourceId) return null;
    return {
      ...emptyDiagnostic(record.jobId, record.sourceId, count(record.generation)),
      startedAt: text(record.startedAt),
      categoryUrl: text(record.categoryUrl),
      listingPage: count(record.listingPage),
      lastProductUrl: text(record.lastProductUrl),
      lastAcceptedBatchId: text(record.lastAcceptedBatchId),
      requestTimeout: text(record.requestTimeout),
      extractionFailure: text(record.extractionFailure),
      contextLost: record.contextLost === true,
      stopReason: text(record.stopReason),
      finalizationAttempted: record.finalizationAttempted === true,
      finalizationStatus: text(record.finalizationStatus),
      retailerTransition: text(record.retailerTransition),
      categories: categoryEvidenceList(record.categories)
    };
  }
  function mergeDiagnostic(existing, patch) {
    const current = parseDiagnostic(existing) ?? emptyDiagnostic(patch.jobId, patch.sourceId);
    if (current.jobId !== patch.jobId || current.sourceId !== patch.sourceId) {
      return mergeDiagnostic(null, patch);
    }
    const next = { ...current };
    const generationChanged = typeof patch.generation === "number" && patch.generation !== current.generation;
    for (const [key, value] of Object.entries(patch)) {
      if (value === void 0 || key === "categories") continue;
      next[key] = value;
    }
    if (patch.categories !== void 0) {
      next.categories = mergeCategoryEvidence(generationChanged ? [] : current.categories, patch.categories);
    } else if (generationChanged) {
      next.categories = [];
    }
    next.jobId = patch.jobId;
    next.sourceId = patch.sourceId;
    return parseDiagnostic(next) ?? current;
  }
  function parseSupervision(value) {
    if (!value || typeof value !== "object") return null;
    const record = value;
    if (typeof record.jobId !== "string" || !record.jobId) return null;
    if (typeof record.sourceId !== "string" || !record.sourceId) return null;
    if (typeof record.tabId !== "number" || !Number.isInteger(record.tabId)) return null;
    const phase = record.phase === "collecting" || record.phase === "finalizing" || record.phase === "settled" || record.phase === "interrupted" ? record.phase : null;
    if (!phase) return null;
    return {
      jobId: record.jobId,
      sourceId: record.sourceId,
      monitorId: text(record.monitorId),
      monitorName: text(record.monitorName),
      tabId: record.tabId,
      generation: count(record.generation),
      contract: text(record.contract),
      startedAt: text(record.startedAt) ?? (/* @__PURE__ */ new Date(0)).toISOString(),
      absoluteCapAt: text(record.absoluteCapAt),
      lastProgressAt: text(record.lastProgressAt) ?? text(record.startedAt) ?? (/* @__PURE__ */ new Date(0)).toISOString(),
      phase,
      finishAttempts: count(record.finishAttempts)
    };
  }
  function planCollectionSupervision(input) {
    const record = input.record;
    if (!record) return { action: "ignore" };
    if (record.phase === "settled" || record.phase === "interrupted") return { action: "ignore" };
    if (input.event === "popup-closed" || input.event === "progress") return { action: "ignore" };
    const tabEvent = input.event === "tab-removed" || input.event === "document-changed";
    const sameTab = tabEvent && input.tabId === record.tabId;
    const confirmedTerminal = input.session === "none";
    const wakeLost = input.event === "wake" && (input.pingAlive === false || confirmedTerminal);
    if (!sameTab && !wakeLost) return { action: "ignore" };
    if (input.session === "none") {
      return {
        action: "settle-terminal",
        jobId: record.jobId,
        sourceId: record.sourceId,
        generation: record.generation
      };
    }
    if (input.pingAlive === true) return { action: "ignore" };
    if (input.session === "unavailable") return { action: "retain", reason: "athena-unavailable" };
    if (record.phase === "finalizing") return { action: "retain", reason: "finish-in-flight" };
    if (record.finishAttempts >= (input.maxFinishAttempts ?? 3)) return { action: "retain", reason: "attempt-limit" };
    if (input.session.jobId !== record.jobId || input.session.sourceId !== record.sourceId) return { action: "ignore" };
    return { action: "finalize", jobId: record.jobId, sourceId: record.sourceId, outcome: "interrupted" };
  }
  function commitTerminalSettlement(input) {
    const latest = input.latest;
    if (input.collectorAlive || !latest) return null;
    if (latest.jobId !== input.expectedJobId || latest.sourceId !== input.expectedSourceId) return null;
    if (latest.generation !== input.expectedGeneration) return null;
    if (latest.phase !== "collecting" && latest.phase !== "finalizing") return null;
    return { ...latest, phase: "settled" };
  }
  function sessionFromResponse(response) {
    if (!response || typeof response !== "object") return "unavailable";
    const record = response;
    const assignment = record.assignment;
    if (assignment && typeof assignment.jobId === "string" && typeof assignment.sourceId === "string") {
      return { jobId: assignment.jobId, sourceId: assignment.sourceId };
    }
    const code = record.error && typeof record.error.code === "string" ? record.error.code : "";
    if (record.ok === false && code === "NOT_FOUND") return "none";
    if (record.ok === true && !assignment) return "none";
    return "unavailable";
  }

  // prototype/monitor/chrome-companion/src/commandProtocol.ts
  var ATHENA_BRIDGE_MATCH_PATTERNS = [
    ...DEVELOPMENT_ATHENA_MATCHES,
    `${PRODUCTION_ATHENA_ORIGIN}/*`
  ];
  var COMPANION_COLLECTION_CONTRACTS = [COMPANION_ACQUISITION_CONTRACT, COMPANION_SEQUENTIAL_CONTRACT];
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
  var SERVER_ONLY_SOURCES = /* @__PURE__ */ new Set(["toscane"]);
  var HOST_TO_SOURCE = new Map(
    REGISTERED_RETAILERS.flatMap((retailer) => retailer.hosts.map((host) => [host, retailer.sourceId]))
  );
  var RETAILER_HOST_PERMISSIONS = REGISTERED_RETAILERS.flatMap(
    (retailer) => retailer.hosts.map((host) => `https://${host}/*`)
  );
  var ENVELOPE_KEYS = /* @__PURE__ */ new Set(["type", "protocol", "requestId", "command", "payload"]);
  var REQUEST_ID = /^[A-Za-z0-9_-]{1,64}$/;
  function selectBridgeInjectionTabs(tabs) {
    const targets = [];
    let rejected = 0;
    const seen = /* @__PURE__ */ new Set();
    for (const tab of tabs) {
      const origin = typeof tab.url === "string" ? approvedAthenaOrigin(tab.url) : null;
      const tabId = tab.id;
      if (!origin || typeof tabId !== "number" || !Number.isInteger(tabId) || tabId < 0 || seen.has(tabId)) {
        rejected += 1;
        continue;
      }
      seen.add(tabId);
      targets.push({ tabId, origin });
    }
    return { targets, rejected };
  }
  function safeRequestId(value) {
    if (typeof value !== "string" || !REQUEST_ID.test(value)) return null;
    if (value.startsWith("amc_")) return null;
    return value;
  }
  function recognizedCommand(value) {
    return typeof value === "string" && BRIDGE_COMMANDS.some((command) => command === value) ? value : null;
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
  function legacyConnectionStatus(input) {
    const stored = input.credentialPresent && input.athenaOrigin ? approvedAthenaOrigin(input.athenaOrigin) : null;
    const sender = input.senderOrigin ? approvedAthenaOrigin(input.senderOrigin) : null;
    const foreign = stored != null && sender != null && stored !== sender;
    return {
      ok: true,
      connected: input.credentialPresent && !foreign,
      athenaOrigin: foreign ? null : input.athenaOrigin,
      language: input.language
    };
  }
  function resolveLegacyPairing(input) {
    if (input.quarantined || !input.incoming) {
      return { action: "refuse", response: { ok: false, connected: false } };
    }
    const storedOrigin = input.stored ? approvedAthenaOrigin(input.stored.athenaOrigin) : null;
    const incomingOrigin = approvedAthenaOrigin(input.incoming.athenaOrigin);
    const sameCredential = input.stored != null && storedOrigin != null && incomingOrigin != null && storedOrigin === incomingOrigin && input.stored.token === input.incoming.token;
    const plan = credentialOverwritePlan({
      stored: input.stored != null,
      sameToken: sameCredential,
      explicitReplace: false,
      activeCollection: input.activeCollection
    });
    if (plan === "store") return { action: "store", response: { ok: true, connected: true } };
    if (plan === "keep") return { action: "keep", response: { ok: true, connected: true } };
    return { action: "refuse", response: { ok: false, connected: false } };
  }
  function retailerPermissionPatterns(sourceId) {
    const retailer = REGISTERED_RETAILERS.find((item) => item.sourceId === sourceId);
    if (!retailer) return null;
    return retailer.hosts.map((host) => `https://${host}/*`);
  }
  function registeredRetailerEntryUrl(sourceId) {
    const retailer = REGISTERED_RETAILERS.find((item) => item.sourceId === sourceId);
    const host = retailer?.hosts.find((item) => !item.startsWith("www."));
    return host ? `https://${host}/` : null;
  }
  function isCredentialId(value) {
    return typeof value === "string" && CREDENTIAL_ID2.test(value);
  }
  function isPairingGeneration(value) {
    return typeof value === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(value) && !value.startsWith("amc_");
  }
  function exactRetailerPage(value) {
    let url;
    try {
      url = new URL(value);
    } catch {
      return null;
    }
    if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.port !== "") return null;
    const sourceId = HOST_TO_SOURCE.get(url.hostname);
    if (!sourceId) return null;
    return { sourceId, origin: url.origin };
  }
  function retailerInjectionTarget(tabUrl, sourceId) {
    const page = exactRetailerPage(tabUrl);
    if (!page || page.sourceId !== sourceId) return null;
    return page.origin;
  }
  function authorizedAssignmentEntry(sourceId, categoryUrls) {
    const value = categoryUrls[0];
    if (typeof value !== "string" || !value.trim()) return { ok: false };
    const page = exactRetailerPage(value);
    if (!page || page.sourceId !== sourceId) return { ok: false };
    return { ok: true, url: value };
  }
  function classifyRetailerSource(sourceId) {
    if (typeof sourceId !== "string" || sourceId.length === 0 || sourceId.length > 64 || sourceId !== sourceId.trim()) return "rejected";
    if (SERVER_ONLY_SOURCES.has(sourceId)) return "server-only";
    if (REGISTERED_RETAILERS.some((retailer) => retailer.sourceId === sourceId)) return "registered";
    return "rejected";
  }
  function activeCollectionFromSupervision(value) {
    const record = parseSupervision(value);
    if (!record || record.phase !== "collecting" && record.phase !== "finalizing") return { known: false };
    return { known: true, phase: record.phase, jobId: record.jobId, sourceId: record.sourceId };
  }
  function classifyCredentialProbe(response) {
    if (!response || typeof response !== "object") return { state: "unavailable", credentialAccepted: false };
    const record = response;
    const code = record.error && typeof record.error === "object" && typeof record.error.code === "string" ? record.error.code : "";
    if (code === "CREDENTIAL_EXPIRED") return { state: "expired", credentialAccepted: false };
    if (code === "CREDENTIAL_REVOKED") return { state: "revoked", credentialAccepted: false };
    if (code === "CREDENTIAL_REQUIRED") return { state: "rejected", credentialAccepted: false };
    if (code === "NOT_FOUND" || record.ok === true) return { state: "accepted", credentialAccepted: true };
    return { state: "unavailable", credentialAccepted: false };
  }
  function uncheckedConnection() {
    return { checked: false, state: "not_checked", credentialAccepted: false, workspaceBinding: "unverified" };
  }
  var CREDENTIAL_ID2 = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  function interpretBindingResponse(response) {
    const unavailable = { workspaceBinding: "unavailable", credentialId: null, connectionState: null };
    if (!response || typeof response !== "object" || Array.isArray(response)) return unavailable;
    const record = response;
    const error = record.error;
    const code = error && typeof error === "object" && typeof error.code === "string" ? error.code : "";
    if (code === "CREDENTIAL_EXPIRED") return { workspaceBinding: "unverified", credentialId: null, connectionState: "expired" };
    if (code === "CREDENTIAL_REVOKED") return { workspaceBinding: "unverified", credentialId: null, connectionState: "revoked" };
    if (code === "ACCOUNT_MISMATCH" || code === "CROSS_ORGANIZATION") {
      return { workspaceBinding: "mismatch", credentialId: null, connectionState: null };
    }
    if (code === "ENTITLEMENT_REQUIRED") return { workspaceBinding: "unentitled", credentialId: null, connectionState: null };
    if (record.ok === true && record.bound === true && typeof record.credentialId === "string" && CREDENTIAL_ID2.test(record.credentialId)) {
      return { workspaceBinding: "bound", credentialId: record.credentialId, connectionState: null };
    }
    return unavailable;
  }
  function envelopeIssues(message) {
    if (!message || typeof message !== "object" || Array.isArray(message)) {
      return { requestId: null, command: null, code: "INVALID_REQUEST" };
    }
    const record = message;
    const requestId = safeRequestId(record.requestId);
    const command = recognizedCommand(record.command);
    if (Object.keys(record).some((key) => !ENVELOPE_KEYS.has(key) || key === "__proto__" || key === "constructor" || key === "prototype")) {
      return { requestId, command: null, code: "UNEXPECTED_FIELD" };
    }
    if (record.type != null && record.type !== "companion-command") {
      return { requestId, command: null, code: "INVALID_REQUEST" };
    }
    if (record.protocol !== COMPANION_PROTOCOL_VERSION) {
      return { requestId, command, code: "PROTOCOL_UNSUPPORTED" };
    }
    if (!requestId) return { requestId: null, command, code: "INVALID_REQUEST" };
    if (!command) return { requestId, command: null, code: "UNKNOWN_COMMAND" };
    return null;
  }
  function plainPayload(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return null;
    const record = value;
    if (Object.keys(record).some((key) => key === "__proto__" || key === "constructor" || key === "prototype")) return null;
    return record;
  }
  function unexpectedPayloadKey(payload, allowed) {
    const allow = new Set(allowed);
    return Object.keys(payload).find((key) => !allow.has(key)) ?? null;
  }
  function emptyStatusPermissions() {
    return { bonobo: "unknown", breal: "unknown", "cache-cache": "unknown" };
  }
  function statusReport(input) {
    return {
      companion: {
        responding: true,
        version: COMPANION_VERSION,
        protocolVersion: COMPANION_PROTOCOL_VERSION,
        contracts: [...COMPANION_COLLECTION_CONTRACTS]
      },
      credentialPresent: input.credentialPresent,
      connection: { ...input.connection },
      retailerPermissions: input.retailerPermissions,
      activeCollection: input.activeCollection,
      activeDiscovery: input.activeDiscovery === true,
      bindingCredentialId: input.connection.workspaceBinding === "bound" ? input.bindingCredentialId ?? null : null,
      ...input.connectionRecovery === "renew" ? { connectionRecovery: "renew" } : {}
    };
  }

  // prototype/monitor/chrome-companion/src/bridgeInjection.ts
  var BRIDGE_FILE = "bridge.js";
  var PRESENCE_FILE = "presence.js";
  async function injectApprovedAthenaBridges(chrome) {
    const tabs = await chrome.tabs.query({ url: [...ATHENA_BRIDGE_MATCH_PATTERNS] });
    const plan = selectBridgeInjectionTabs(tabs);
    const injected = [];
    let failed = 0;
    if (!chrome.scripting) return { injected, rejected: plan.rejected, failed: plan.targets.length };
    for (const target of plan.targets) {
      try {
        await chrome.scripting.executeScript({ target: { tabId: target.tabId }, files: [BRIDGE_FILE] });
        injected.push(target.tabId);
      } catch {
        failed += 1;
        continue;
      }
      try {
        await chrome.scripting.executeScript({
          target: { tabId: target.tabId },
          files: [PRESENCE_FILE],
          world: "MAIN"
        });
      } catch {
        failed += 1;
      }
    }
    return { injected, rejected: plan.rejected, failed };
  }

  // prototype/monitor/chrome-companion/src/copy.ts
  var COMPANION_LANGUAGES = ["en", "fr", "es", "it", "de", "pt"];
  var LANGUAGE_SET = new Set(COMPANION_LANGUAGES);
  function acceptedCompanionLanguage(value) {
    if (typeof value !== "string") return null;
    const code = value.trim().toLowerCase().split("-")[0] ?? "";
    return LANGUAGE_SET.has(code) ? code : null;
  }

  // prototype/monitor/chrome-companion/src/discoveryControl.ts
  var DISCOVERY_FRESH_MS = 6e4;
  var DISCOVERY_READY_MS = 2e4;
  var DISCOVERY_RESPONSE_MS = 4e4;
  var OWNED_TAB_KEY = "athenaCompanionOwnedTab";
  var RECORD_KEYS = /* @__PURE__ */ new Set(["version", "requestId", "sourceId", "owner", "startedAt", "tabId"]);
  var SOURCES = /* @__PURE__ */ new Set(["bonobo", "breal", "cache-cache"]);
  function parseDiscoveryRun(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const record = value;
    if (Object.keys(record).some((key) => !RECORD_KEYS.has(key))) return null;
    if (record.version !== 1) return null;
    if (typeof record.requestId !== "string" || record.requestId.length === 0 || record.requestId.length > 64) return null;
    if (typeof record.sourceId !== "string" || !SOURCES.has(record.sourceId)) return null;
    if (record.owner !== "athena" && record.owner !== "popup") return null;
    if (typeof record.startedAt !== "number" || !Number.isFinite(record.startedAt)) return null;
    if (record.tabId != null && (typeof record.tabId !== "number" || !Number.isInteger(record.tabId) || record.tabId < 0)) return null;
    return {
      version: 1,
      requestId: record.requestId,
      sourceId: record.sourceId,
      owner: record.owner,
      startedAt: record.startedAt,
      tabId: record.tabId == null ? null : record.tabId
    };
  }
  function planDurableDiscovery(input) {
    const freshMs = input.freshMs ?? DISCOVERY_FRESH_MS;
    const existing = parseDiscoveryRun(input.existing);
    const next = {
      version: 1,
      requestId: input.requestId,
      sourceId: input.sourceId,
      owner: input.owner,
      startedAt: input.nowMs,
      tabId: null
    };
    if (!existing) return { action: "start", record: next, interruptedPrevious: false };
    const age = input.nowMs - existing.startedAt;
    if (age >= 0 && age < freshMs) return { action: "reject", code: "DISCOVERY_ACTIVE" };
    return { action: "start", record: next, interruptedPrevious: true };
  }
  var discoveryHeld = false;
  function claimDiscoveryTurn() {
    if (discoveryHeld) return false;
    discoveryHeld = true;
    return true;
  }
  function releaseDiscoveryTurn() {
    discoveryHeld = false;
  }
  function discoveryTurnHeld() {
    return discoveryHeld;
  }
  var sessionReleaseEpoch = 0;
  function beginSessionRelease() {
    sessionReleaseEpoch += 1;
    return sessionReleaseEpoch;
  }
  function currentSessionRelease() {
    return sessionReleaseEpoch;
  }
  function authorizeRegisteredDiscovery(input) {
    if (input.activeCollection) return { ok: false, code: "COLLECTION_ACTIVE" };
    if (!input.credentialPresent) return { ok: false, code: "CREDENTIAL_REQUIRED" };
    const credential = classifyCredentialProbe(input.probe);
    const expiredOrRevoked = credentialFailure(credential.state);
    if (expiredOrRevoked) return { ok: false, code: expiredOrRevoked };
    if (!credential.credentialAccepted) return { ok: false, code: "UNAVAILABLE" };
    const binding = interpretBindingResponse(input.binding);
    if (binding.connectionState === "expired") return { ok: false, code: "CREDENTIAL_EXPIRED" };
    if (binding.connectionState === "revoked") return { ok: false, code: "CREDENTIAL_REVOKED" };
    if (binding.workspaceBinding === "mismatch") return { ok: false, code: "ACCOUNT_MISMATCH" };
    if (binding.workspaceBinding === "unentitled") return { ok: false, code: "ENTITLEMENT_REQUIRED" };
    if (binding.workspaceBinding !== "bound" || !binding.credentialId) return { ok: false, code: "UNAVAILABLE" };
    if (input.permission === "unknown") return { ok: false, code: "HOST_PERMISSION_UNKNOWN" };
    if (input.permission !== "granted") return { ok: false, code: "HOST_PERMISSION_REQUIRED" };
    return { ok: true, credentialId: binding.credentialId };
  }
  function credentialFailure(state) {
    if (state === "expired") return "CREDENTIAL_EXPIRED";
    if (state === "revoked" || state === "rejected") return "CREDENTIAL_REVOKED";
    if (state === "absent") return "CREDENTIAL_REQUIRED";
    return null;
  }
  function acceptRetailerNavigation(finalUrl, sourceId) {
    const origin = retailerInjectionTarget(finalUrl, sourceId);
    if (!origin) return { ok: false };
    const entry = registeredRetailerEntryUrl(sourceId);
    if (!entry) return { ok: false };
    return { ok: true, origin };
  }
  function ownedToken(value) {
    return typeof value === "string" && /^[a-f0-9]{32}$/.test(value);
  }
  function planOwnedTab(input) {
    if (input.ownedTabId == null || input.liveTabId == null || input.liveTabId !== input.ownedTabId) return { action: "create" };
    if (!input.liveUrl || !exactRetailerPage(input.liveUrl)) return { action: "create" };
    if (!ownedToken(input.storedToken) || input.pageToken !== input.storedToken) return { action: "create" };
    return { action: "reuse", tabId: input.ownedTabId };
  }
  function confirmSynchronizedDiscovery(response, requestId) {
    if (!response || typeof response !== "object") return { ok: false, code: "SYNC_UNCONFIRMED" };
    const record = response;
    if (record.requestId !== requestId) return { ok: false, code: "STALE_RESPONSE" };
    const error = typeof record.error === "string" ? record.error : "";
    if (error === "NONE_FOUND") return { ok: true, synchronized: false, categoryCount: 0 };
    if (error === "ACCESS_DENIED" || /challenge|denying access|HTTP \d+/i.test(error)) return { ok: false, code: "ACCESS_DENIED" };
    if (error === "COLLECTION_ACTIVE") return { ok: false, code: "COLLECTION_ACTIVE" };
    if (record.ok !== true || record.synchronized !== true) return { ok: false, code: "SYNC_UNCONFIRMED" };
    const categoryCount = record.categoryCount;
    if (typeof categoryCount !== "number" || !Number.isInteger(categoryCount) || categoryCount < 1) {
      return { ok: false, code: "SYNC_UNCONFIRMED" };
    }
    return { ok: true, synchronized: true, categoryCount };
  }
  function localCredentialRemoval(input) {
    if (!input.serverConfirmed && !input.requestedGeneration) return { action: "keep" };
    if (input.requestedGeneration) {
      if (!input.storedGeneration || input.storedGeneration !== input.requestedGeneration) return { action: "mismatch" };
      return { action: "remove" };
    }
    if (!input.requestedId || !input.storedId || input.storedId !== input.requestedId) return { action: "mismatch" };
    return { action: "remove" };
  }

  // prototype/monitor/chrome-companion/src/collectionAdmission.ts
  var COLLECTION_OWNERSHIP_KEY = "athenaCompanionCollectionOwnership";
  var OWNERSHIP_KEYS = /* @__PURE__ */ new Set([
    "version",
    "requestId",
    "jobId",
    "sourceId",
    "generation",
    "owner",
    "phase",
    "tabId",
    "admittedAt",
    "continuationAllowed"
  ]);
  var turnHeld = false;
  var admissionEpoch = 0;
  function claimCollectionTurn() {
    if (turnHeld) return false;
    turnHeld = true;
    return true;
  }
  function releaseCollectionTurn() {
    turnHeld = false;
  }
  function obsoleteCollectionRelease(input) {
    if (input.collectorAlive) return "keep";
    const ownership = input.ownership;
    if (!ownership) return "release";
    if (ownership.jobId !== input.jobId || ownership.sourceId !== input.sourceId) return "keep";
    if (ownership.generation != null && ownership.generation !== input.generation) return "keep";
    return "release";
  }
  function bumpCollectionEpoch() {
    admissionEpoch += 1;
    return admissionEpoch;
  }
  function collectionEpoch() {
    return admissionEpoch;
  }
  function text2(value, max) {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > max || trimmed.startsWith("amc_")) return null;
    return trimmed;
  }
  function parseCollectionOwnership(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const record = value;
    if (Object.keys(record).some((key) => !OWNERSHIP_KEYS.has(key))) return null;
    if (record.version !== 1) return null;
    const requestId = text2(record.requestId, 64);
    const jobId = text2(record.jobId, 80);
    const sourceId = text2(record.sourceId, 64);
    const owner = record.owner === "athena" || record.owner === "popup" || record.owner === "continuation" ? record.owner : null;
    const phase = record.phase === "admitted" || record.phase === "running" ? record.phase : null;
    const admittedAt = text2(record.admittedAt, 40);
    if (!requestId || !jobId || !sourceId || !owner || !phase || !admittedAt) return null;
    if (Number.isNaN(Date.parse(admittedAt))) return null;
    if (record.tabId != null && (typeof record.tabId !== "number" || !Number.isInteger(record.tabId) || record.tabId < 0)) return null;
    const generation = record.generation == null ? null : typeof record.generation === "number" && Number.isInteger(record.generation) && record.generation >= 0 ? record.generation : Number.NaN;
    if (Number.isNaN(generation)) return null;
    if (typeof record.continuationAllowed !== "boolean") return null;
    return {
      version: 1,
      requestId,
      jobId,
      sourceId,
      generation,
      owner,
      phase,
      tabId: record.tabId == null ? null : record.tabId,
      admittedAt,
      continuationAllowed: record.continuationAllowed
    };
  }
  function authorizeCollection(input) {
    if (!input.credentialPresent) return { ok: false, code: "CREDENTIAL_REQUIRED" };
    const credential = classifyCredentialProbe(input.probe);
    if (credential.state === "expired") return { ok: false, code: "CREDENTIAL_EXPIRED" };
    if (credential.state === "revoked" || credential.state === "rejected") return { ok: false, code: "CREDENTIAL_REVOKED" };
    if (!credential.credentialAccepted) return { ok: false, code: "UNAVAILABLE" };
    const binding = interpretBindingResponse(input.binding);
    if (binding.connectionState === "expired") return { ok: false, code: "CREDENTIAL_EXPIRED" };
    if (binding.connectionState === "revoked") return { ok: false, code: "CREDENTIAL_REVOKED" };
    if (binding.workspaceBinding === "mismatch") return { ok: false, code: "ACCOUNT_MISMATCH" };
    if (binding.workspaceBinding === "unentitled") return { ok: false, code: "ENTITLEMENT_REQUIRED" };
    if (binding.workspaceBinding !== "bound" || !binding.credentialId) return { ok: false, code: "UNAVAILABLE" };
    if (input.permission === "unknown") return { ok: false, code: "HOST_PERMISSION_UNKNOWN" };
    if (input.permission !== "granted") return { ok: false, code: "HOST_PERMISSION_REQUIRED" };
    return { ok: true, credentialId: binding.credentialId };
  }
  function readServerAssignment(response) {
    if (!response || typeof response !== "object") return { ok: false, code: "UNAVAILABLE" };
    const record = response;
    const errorCode = record.error && typeof record.error === "object" && typeof record.error.code === "string" ? record.error.code : "";
    if (errorCode === "CREDENTIAL_EXPIRED") return { ok: false, code: "CREDENTIAL_EXPIRED" };
    if (errorCode === "CREDENTIAL_REVOKED" || errorCode === "CREDENTIAL_REQUIRED") return { ok: false, code: "CREDENTIAL_REVOKED" };
    if (errorCode === "ACCOUNT_MISMATCH" || errorCode === "CROSS_ORGANIZATION") return { ok: false, code: "ACCOUNT_MISMATCH" };
    if (errorCode === "ENTITLEMENT_REQUIRED") return { ok: false, code: "ENTITLEMENT_REQUIRED" };
    if (errorCode === "NOT_FOUND" || record.assignment == null) return { ok: false, code: "EXECUTION_STOPPED" };
    if (!record.assignment || typeof record.assignment !== "object") return { ok: false, code: "UNAVAILABLE" };
    const assignment = record.assignment;
    const jobId = text2(assignment.jobId, 80);
    const sourceId = text2(assignment.sourceId, 64);
    const categoryUrls = Array.isArray(assignment.categoryUrls) ? assignment.categoryUrls.filter((item) => typeof item === "string") : [];
    if (!jobId || !sourceId) return { ok: false, code: "EXECUTION_STOPPED" };
    const entry = authorizedAssignmentEntry(sourceId, categoryUrls);
    if (!entry.ok) return { ok: false, code: "ASSIGNMENT_REJECTED" };
    return {
      ok: true,
      assignment: {
        jobId,
        sourceId,
        categoryUrls,
        entryUrl: entry.url,
        cancellationRequested: assignment.cancellationRequested === true
      }
    };
  }
  function nextOwnership(input) {
    return {
      version: 1,
      requestId: input.requestId,
      jobId: input.jobId,
      sourceId: input.sourceId,
      generation: null,
      owner: input.owner,
      phase: "admitted",
      tabId: null,
      admittedAt: input.nowIso,
      continuationAllowed: input.continuationAllowed
    };
  }
  function liveCollector(input) {
    if (!input.supervision) return false;
    if (input.supervision.phase !== "collecting" && input.supervision.phase !== "finalizing") return false;
    return input.collectorAlive !== false;
  }
  function planCollectionAdmission(input) {
    if (input.discoveryActive) return { action: "reject", code: "DISCOVERY_ACTIVE" };
    if (!input.server || input.server.cancelled) return { action: "reject", code: "EXECUTION_STOPPED" };
    const existing = parseCollectionOwnership(input.existing);
    const server = input.server;
    const continuationAllowed = input.owner === "athena" || input.owner === "continuation" || existing?.continuationAllowed === true;
    const ownership = nextOwnership({
      requestId: input.requestId,
      jobId: server.jobId,
      sourceId: server.sourceId,
      owner: input.owner === "continuation" ? "continuation" : input.owner,
      nowIso: input.nowIso,
      continuationAllowed
    });
    if (existing && existing.requestId === input.requestId && existing.jobId === server.jobId) {
      return { action: "join", ownership: existing };
    }
    if (liveCollector(input)) return { action: "reject", code: "COLLECTION_ACTIVE" };
    if (input.collectorAlive === "unknown" && input.supervision && (input.supervision.phase === "collecting" || input.supervision.phase === "finalizing")) {
      return { action: "reject", code: "COLLECTION_ACTIVE" };
    }
    if (existing && existing.jobId === server.jobId && existing.sourceId === server.sourceId && existing.requestId !== input.requestId) {
      const recoverable = input.collectorAlive === false && (input.supervision == null || input.supervision.sourceId === server.sourceId);
      if (!recoverable) return { action: "reject", code: "COLLECTION_ACTIVE" };
    }
    if (input.command === "continue-assigned" && input.owner === "continuation") {
      if (!existing?.continuationAllowed) return { action: "reject", code: "EXECUTION_STOPPED" };
      if (!input.supervision || input.supervision.phase !== "settled") return { action: "reject", code: "EXECUTION_STOPPED" };
      if (input.supervision.jobId !== server.jobId || input.supervision.sourceId === server.sourceId) {
        return { action: "reject", code: "EXECUTION_STOPPED" };
      }
    }
    return { action: "admit", ownership };
  }
  function planServerContinuation(input) {
    if (!input.continuationAllowed || !input.bindingOk) return "stop";
    if (!input.server || input.server.cancelled) return "stop";
    if (input.collectorAlive !== false) return "stop";
    if (!input.supervision || input.supervision.phase !== "settled") return "stop";
    if (input.supervision.jobId !== input.server.jobId) return "stop";
    if (input.supervision.sourceId === input.server.sourceId) return "stop";
    return "continue";
  }
  function planNavigationAbort(input) {
    return input.currentEpoch !== input.startedEpoch || input.serverCancelled;
  }
  function ownedToken2(value) {
    return typeof value === "string" && /^[a-f0-9]{32}$/.test(value);
  }
  function sameEntry(liveUrl, assignedUrl, sourceId) {
    const live = exactRetailerPage(liveUrl);
    const assigned = exactRetailerPage(assignedUrl);
    if (!live || !assigned || live.sourceId !== sourceId || assigned.sourceId !== sourceId) return false;
    try {
      const left = new URL(liveUrl);
      const right = new URL(assignedUrl);
      return left.origin === right.origin && left.pathname === right.pathname;
    } catch {
      return false;
    }
  }
  function planCollectionTab(input) {
    if (input.manualTabId != null && input.manualUrl && sameEntry(input.manualUrl, input.assignedUrl, input.assignedSourceId)) {
      return { action: "use", tabId: input.manualTabId };
    }
    if (input.ownedTabId == null || input.liveTabId == null || input.liveTabId !== input.ownedTabId || !input.liveUrl) {
      return { action: "create" };
    }
    const page = exactRetailerPage(input.liveUrl);
    if (!page) return { action: "create" };
    const tokenMatches = ownedToken2(input.storedToken) && input.pageToken === input.storedToken;
    const knownRetailer = page.sourceId === input.ownedSourceId || page.sourceId === input.assignedSourceId;
    if (!tokenMatches && !knownRetailer) return { action: "create" };
    if (sameEntry(input.liveUrl, input.assignedUrl, input.assignedSourceId)) return { action: "use", tabId: input.ownedTabId };
    return { action: "navigate", tabId: input.ownedTabId };
  }

  // prototype/monitor/chrome-companion/src/commandDispatch.ts
  var ASSIGNED_COMMANDS = /* @__PURE__ */ new Set(["collect-assigned", "continue-assigned", "cancel-assigned"]);
  var RETAILER_COMMANDS = /* @__PURE__ */ new Set(["open-registered-retailer", "discover-registered-retailer"]);
  async function quarantineActive(deps) {
    if (!deps.readQuarantine) return false;
    return operationBlockedByQuarantine(await deps.readQuarantine());
  }
  function storedOriginMismatch(senderOrigin, credential) {
    if (!credential) return false;
    const stored = approvedAthenaOrigin(credential.athenaOrigin);
    const sender = approvedAthenaOrigin(senderOrigin);
    return stored == null || sender == null || stored !== sender;
  }
  async function replacementBindingConfirmed(deps) {
    try {
      const probe = await deps.probeCredential();
      if (!classifyCredentialProbe(probe).credentialAccepted) return false;
      if (!deps.probeWorkspaceBinding) return false;
      const binding = interpretBindingResponse(await deps.probeWorkspaceBinding());
      if (binding.workspaceBinding !== "bound" || !binding.credentialId) return false;
      await deps.rememberBoundCredential?.(binding.credentialId);
      return true;
    } catch {
      return false;
    }
  }
  function fail(requestId, command, code) {
    return commandFailure(requestId, command, code);
  }
  function payloadOf(message) {
    if (!message || typeof message !== "object") return { code: "INVALID_PAYLOAD" };
    const payload = plainPayload(message.payload);
    if (!payload) return { code: "INVALID_PAYLOAD" };
    return { payload };
  }
  function retailerSource(payload) {
    if (unexpectedPayloadKey(payload, ["sourceId"])) return { code: "UNEXPECTED_FIELD" };
    const sourceClass = classifyRetailerSource(payload.sourceId);
    if (sourceClass === "server-only") return { code: "UNSUPPORTED_RETAILER" };
    if (sourceClass !== "registered" || typeof payload.sourceId !== "string") return { code: "INVALID_PAYLOAD" };
    const entry = registeredRetailerEntryUrl(payload.sourceId);
    if (!entry) return { code: "UNSUPPORTED_RETAILER" };
    return { sourceId: payload.sourceId };
  }
  async function retailerCommand(command, requestId, payload, deps, owner, senderOrigin) {
    const source = retailerSource(payload);
    if ("code" in source) return fail(requestId, command, source.code);
    if (!claimDiscoveryTurn()) return fail(requestId, command, "DISCOVERY_ACTIVE");
    let wrote = false;
    try {
      if (storedOriginMismatch(senderOrigin, await deps.readCredential())) return fail(requestId, command, "ACCOUNT_MISMATCH");
      if (await quarantineActive(deps)) return fail(requestId, command, "CREDENTIAL_QUARANTINED");
      const credential = await deps.readCredential();
      const probe = credential ? await deps.probeCredential() : { ok: false, error: { code: "CREDENTIAL_REQUIRED" } };
      let binding = { ok: false, error: { code: "UNAVAILABLE" } };
      if (credential && deps.probeWorkspaceBinding && classifyCredentialProbe(probe).credentialAccepted) {
        try {
          binding = await deps.probeWorkspaceBinding();
        } catch {
          binding = { ok: false, error: { code: "REQUEST_NETWORK" } };
        }
      }
      const permission = await deps.retailerPermission(source.sourceId);
      const authorized = authorizeRegisteredDiscovery({
        credentialPresent: credential != null,
        probe,
        binding,
        permission,
        activeCollection: (await activeCollection(deps)).known
      });
      if (!authorized.ok) return fail(requestId, command, authorized.code);
      if (interpretBindingResponse(binding).workspaceBinding === "bound" && interpretBindingResponse(binding).credentialId) {
        await deps.rememberBoundCredential?.(interpretBindingResponse(binding).credentialId);
      }
      const plan = planDurableDiscovery({
        existing: deps.readDiscovery ? await deps.readDiscovery() : null,
        requestId,
        sourceId: source.sourceId,
        owner,
        nowMs: deps.now?.() ?? Date.now()
      });
      if (plan.action === "reject") return fail(requestId, command, plan.code);
      if (deps.writeDiscovery) {
        await deps.writeDiscovery(plan.record);
        wrote = true;
      }
      if (!deps.runDiscovery) return fail(requestId, command, "UNAVAILABLE");
      const outcome = await deps.runDiscovery({ command, requestId, sourceId: source.sourceId });
      if (!outcome.ok) return fail(requestId, command, outcome.code);
      return {
        protocol: COMPANION_PROTOCOL_VERSION,
        requestId,
        command,
        ok: true,
        opened: true,
        synchronized: outcome.synchronized,
        categoryCount: outcome.categoryCount
      };
    } finally {
      if (wrote && deps.writeDiscovery) await deps.writeDiscovery(null).catch(() => void 0);
      releaseDiscoveryTurn();
    }
  }
  async function dispatchCompanionCommand(input) {
    const requestId = input.message && typeof input.message === "object" ? safeRequestId(input.message.requestId) : null;
    const sender = typeof input.senderOrigin === "string" ? approvedAthenaOrigin(input.senderOrigin) : null;
    if (!sender) return fail(requestId, null, "FOREIGN_ORIGIN");
    const envelope = envelopeIssues(input.message);
    if (envelope) return fail(envelope.requestId, envelope.command, envelope.code);
    const command = recognizedCommand(input.message.command);
    if (!command || !requestId) return fail(requestId, command, "INVALID_REQUEST");
    const parsed = payloadOf(input.message);
    if ("code" in parsed) return fail(requestId, command, parsed.code);
    if (command === "status") return statusCommand(requestId, parsed.payload, sender, input.deps);
    if (command === "pair") return pairCommand(requestId, parsed.payload, sender, input.deps);
    if (command === "revoke") return revokeCommand(requestId, parsed.payload, sender, input.deps);
    if (command === "release-connection") return releaseCommand(requestId, parsed.payload, sender, input.deps);
    if (RETAILER_COMMANDS.has(command) && (command === "open-registered-retailer" || command === "discover-registered-retailer")) {
      return retailerCommand(command, requestId, parsed.payload, input.deps, "athena", sender);
    }
    if (command === "focus-owned-retailer") {
      if (unexpectedPayloadKey(parsed.payload, [])) return fail(requestId, command, "UNEXPECTED_FIELD");
      if (storedOriginMismatch(sender, await input.deps.readCredential())) return fail(requestId, command, "ACCOUNT_MISMATCH");
      if (!input.deps.focusOwnedRetailer) return fail(requestId, command, "UNAVAILABLE");
      return input.deps.focusOwnedRetailer(requestId);
    }
    if (ASSIGNED_COMMANDS.has(command)) {
      return assignedCommand(command, requestId, parsed.payload, input.deps, "athena", null, sender);
    }
    return fail(requestId, null, "UNKNOWN_COMMAND");
  }
  async function assignedCommand(command, requestId, payload, deps, owner, manualTabId, senderOrigin) {
    if (unexpectedPayloadKey(payload, [])) return fail(requestId, command, "UNEXPECTED_FIELD");
    if (storedOriginMismatch(senderOrigin, await deps.readCredential())) return fail(requestId, command, "ACCOUNT_MISMATCH");
    if (command === "cancel-assigned") {
      bumpCollectionEpoch();
      if (!deps.cancelCollection) return fail(requestId, command, "UNAVAILABLE");
      return deps.cancelCollection(requestId);
    }
    if (command !== "collect-assigned" && command !== "continue-assigned") return fail(requestId, command, "UNKNOWN_COMMAND");
    if (!claimCollectionTurn()) return fail(requestId, command, "COLLECTION_ACTIVE");
    try {
      if (await quarantineActive(deps)) return fail(requestId, command, "CREDENTIAL_QUARANTINED");
      if (!deps.runCollection) return fail(requestId, command, "UNAVAILABLE");
      return await deps.runCollection({ command, requestId, owner, epoch: collectionEpoch(), manualTabId });
    } finally {
      releaseCollectionTurn();
    }
  }
  async function dispatchPopupCollection(input) {
    const requestId = safeRequestId(input.requestId);
    const command = recognizedCommand(input.command);
    if (!requestId || command !== "collect-assigned" && command !== "continue-assigned" && command !== "cancel-assigned") {
      return fail(requestId, command, "INVALID_REQUEST");
    }
    const manualTabId = typeof input.tabId === "number" && Number.isInteger(input.tabId) && input.tabId >= 0 ? input.tabId : null;
    const credential = await input.deps.readCredential();
    return assignedCommand(command, requestId, {}, input.deps, "popup", manualTabId, credential?.athenaOrigin ?? PRODUCTION_ATHENA_ORIGIN);
  }
  async function statusCommand(requestId, payload, senderOrigin, deps) {
    if (unexpectedPayloadKey(payload, ["checkConnection"])) return fail(requestId, "status", "UNEXPECTED_FIELD");
    if ("checkConnection" in payload && typeof payload.checkConnection !== "boolean") return fail(requestId, "status", "INVALID_PAYLOAD");
    const checkConnection = payload.checkConnection === true;
    const credential = await deps.readCredential();
    const credentialPresent = credential != null;
    const mismatch = storedOriginMismatch(senderOrigin, credential);
    const quarantined2 = mismatch ? false : await quarantineActive(deps);
    let connection = uncheckedConnection();
    let sessionResponse = null;
    let connectionRecovery = null;
    if (mismatch) {
      connection = { checked: true, state: "unavailable", credentialAccepted: false, workspaceBinding: "mismatch" };
    } else if (quarantined2 && credentialPresent) {
      connection = { checked: true, state: "unavailable", credentialAccepted: false, workspaceBinding: "unverified" };
      connectionRecovery = "renew";
    } else if (checkConnection && !credentialPresent) {
      connection = { checked: false, state: "absent", credentialAccepted: false, workspaceBinding: "unverified" };
    } else if (checkConnection) {
      sessionResponse = await deps.probeCredential();
      const classified = classifyCredentialProbe(sessionResponse);
      connection = { checked: true, ...classified, workspaceBinding: "unverified" };
    }
    if (sessionResponse && deps.reconcileTerminalSession) {
      await deps.reconcileTerminalSession(sessionResponse);
    }
    let bindingCredentialId = null;
    if (!mismatch && !quarantined2 && checkConnection && connection.state === "accepted" && deps.probeWorkspaceBinding) {
      try {
        const interpreted = interpretBindingResponse(await deps.probeWorkspaceBinding());
        if (interpreted.connectionState) {
          connection = {
            checked: true,
            state: interpreted.connectionState,
            credentialAccepted: false,
            workspaceBinding: "unverified"
          };
        } else {
          connection = { ...connection, workspaceBinding: interpreted.workspaceBinding };
          bindingCredentialId = interpreted.credentialId;
          if (interpreted.credentialId) await deps.rememberBoundCredential?.(interpreted.credentialId);
        }
      } catch {
        connection = { ...connection, workspaceBinding: "unavailable" };
      }
    }
    const permissions = emptyStatusPermissions();
    for (const sourceId of Object.keys(permissions)) {
      permissions[sourceId] = await deps.retailerPermission(sourceId);
    }
    const discovery = deps.readDiscovery ? parseDiscoveryRun(await deps.readDiscovery()) : null;
    const report = statusReport({
      credentialPresent,
      connection,
      retailerPermissions: permissions,
      activeCollection: activeCollectionFromSupervision(await deps.readSupervision()),
      activeDiscovery: discoveryTurnHeld() || discovery != null,
      bindingCredentialId,
      connectionRecovery
    });
    return {
      protocol: COMPANION_PROTOCOL_VERSION,
      requestId,
      command: "status",
      ok: true,
      status: report
    };
  }
  async function pairCommand(requestId, payload, senderOrigin, deps) {
    if (unexpectedPayloadKey(payload, ["token", "language", "replace"])) return fail(requestId, "pair", "UNEXPECTED_FIELD");
    if ("language" in payload && acceptedCompanionLanguage(payload.language) == null) return fail(requestId, "pair", "INVALID_PAYLOAD");
    if ("replace" in payload && payload.replace !== true) return fail(requestId, "pair", "INVALID_PAYLOAD");
    if ((await activeCollection(deps)).known) return fail(requestId, "pair", "COLLECTION_ACTIVE");
    const paired = acceptCompanionPairing({ senderUrl: senderOrigin, token: payload.token, athenaOrigin: senderOrigin });
    if (!paired || !/^amc_[A-Za-z0-9_-]{40,80}$/.test(paired.token)) return fail(requestId, "pair", "INVALID_PAYLOAD");
    const stored = await deps.readCredential();
    const explicitReplace = payload.replace === true;
    const replacement = credentialOverwritePlan({
      stored: stored != null,
      sameToken: stored?.token === paired.token,
      explicitReplace,
      activeCollection: false
    });
    const recovery = quarantinedCredentialRecovery({
      quarantined: await quarantineActive(deps),
      explicitReplace
    });
    if (recovery === "blocked") return fail(requestId, "pair", "CREDENTIAL_QUARANTINED");
    if (replacement === "refuse") return fail(requestId, "pair", "CREDENTIAL_MISMATCH");
    if (recovery === "recover" && stored?.token === paired.token) return fail(requestId, "pair", "CREDENTIAL_QUARANTINED");
    const language = "language" in payload ? acceptedCompanionLanguage(payload.language) : null;
    if (replacement === "keep" && recovery !== "recover") {
      return {
        protocol: COMPANION_PROTOCOL_VERSION,
        requestId,
        command: "pair",
        ok: true,
        credentialPresent: true,
        connection: uncheckedConnection()
      };
    }
    await deps.rememberPairing(paired, language);
    if (recovery === "recover") {
      const confirmed = await replacementBindingConfirmed(deps);
      if (!confirmed) {
        if (stored) await deps.rememberPairing(stored, language).catch(() => void 0);
        else await deps.forgetPairing().catch(() => void 0);
        return fail(requestId, "pair", "UNAVAILABLE");
      }
      await deps.writeQuarantine?.(null);
    }
    const pairingGeneration = deps.rotatePairingGeneration ? await deps.rotatePairingGeneration() : null;
    return {
      protocol: COMPANION_PROTOCOL_VERSION,
      requestId,
      command: "pair",
      ok: true,
      credentialPresent: true,
      connection: uncheckedConnection(),
      ...pairingGeneration ? { pairingGeneration } : {}
    };
  }
  async function activeCollection(deps) {
    return activeCollectionFromSupervision(await deps.readSupervision());
  }
  function releaseErrorCode(value) {
    if (!value || typeof value !== "object") return null;
    const error = value.error;
    return typeof error?.code === "string" ? error.code : null;
  }
  async function releaseCommand(requestId, payload, senderOrigin, deps) {
    if (unexpectedPayloadKey(payload, [])) return fail(requestId, "release-connection", "UNEXPECTED_FIELD");
    if (storedOriginMismatch(senderOrigin, await deps.readCredential())) {
      return {
        protocol: COMPANION_PROTOCOL_VERSION,
        requestId,
        command: "release-connection",
        ok: false,
        revoked: false,
        localRemoved: false,
        stopped: false,
        quarantined: false,
        cancellation: "none",
        error: { code: "ACCOUNT_MISMATCH" }
      };
    }
    beginSessionRelease();
    bumpCollectionEpoch();
    if (deps.cancelCollection) await deps.cancelCollection(requestId);
    if (deps.writeDiscovery) await deps.writeDiscovery(null);
    deps.haltCollector?.();
    const credential = await deps.readCredential();
    if (!credential) {
      return {
        protocol: COMPANION_PROTOCOL_VERSION,
        requestId,
        command: "release-connection",
        ok: true,
        revoked: false,
        localRemoved: false,
        stopped: true,
        quarantined: false,
        cancellation: "none"
      };
    }
    let response;
    if (!deps.releaseOnServer) {
      response = { ok: false, error: { code: "UNAVAILABLE" } };
    } else {
      try {
        response = await deps.releaseOnServer();
      } catch {
        response = { ok: false, error: { code: "REQUEST_NETWORK" } };
      }
    }
    const record = response && typeof response === "object" ? response : {};
    const code = releaseErrorCode(record);
    const serverRevoked = record.revoked === true && record.ok !== false;
    const alreadyRevoked = record.alreadyRevoked === true || code === "CREDENTIAL_REVOKED";
    const ownershipRejected = code === "ACCOUNT_MISMATCH";
    const disposition = releaseLocalDisposition({
      credentialPresent: true,
      serverRevoked,
      alreadyRevoked,
      ownershipRejected
    });
    let localRemoved = false;
    let quarantined2 = false;
    if (disposition === "remove") {
      try {
        await deps.forgetPairing();
        await deps.rememberBoundCredential?.(null);
        await deps.writeQuarantine?.(null);
        localRemoved = true;
      } catch {
        localRemoved = false;
      }
    } else if (disposition === "quarantine") {
      const recordToStore = connectionQuarantineRecord({
        athenaOrigin: credential.athenaOrigin,
        credentialId: await deps.readBoundCredential?.() ?? null,
        quarantinedAt: new Date(deps.now?.() ?? Date.now()).toISOString()
      });
      if (recordToStore && deps.writeQuarantine) {
        try {
          await deps.writeQuarantine(recordToStore);
          quarantined2 = true;
        } catch {
          quarantined2 = false;
        }
      }
    }
    const revoked = serverRevoked || alreadyRevoked;
    const confirmed = revoked && localRemoved;
    const errorCode = confirmed ? null : code === "CREDENTIAL_REVOKED" || !code ? "UNAVAILABLE" : code;
    return {
      protocol: COMPANION_PROTOCOL_VERSION,
      requestId,
      command: "release-connection",
      ok: confirmed,
      revoked,
      localRemoved,
      stopped: true,
      quarantined: quarantined2,
      cancellation: readReleaseCancellation(record.cancellation),
      ...errorCode ? { error: { code: errorCode } } : {}
    };
  }
  async function revokeCommand(requestId, payload, senderOrigin, deps) {
    if (unexpectedPayloadKey(payload, ["credentialId", "pairingGeneration"])) return fail(requestId, "revoke", "UNEXPECTED_FIELD");
    if ("credentialId" in payload && !isCredentialId(payload.credentialId)) return fail(requestId, "revoke", "INVALID_PAYLOAD");
    if ("pairingGeneration" in payload && !isPairingGeneration(payload.pairingGeneration)) return fail(requestId, "revoke", "INVALID_PAYLOAD");
    if (storedOriginMismatch(senderOrigin, await deps.readCredential())) return fail(requestId, "revoke", "ACCOUNT_MISMATCH");
    if ((await activeCollection(deps)).known) return fail(requestId, "revoke", "COLLECTION_ACTIVE");
    const requestedId = isCredentialId(payload.credentialId) ? payload.credentialId : null;
    const requestedGeneration = isPairingGeneration(payload.pairingGeneration) ? payload.pairingGeneration : null;
    if (!requestedId && !requestedGeneration) return fail(requestId, "revoke", "INVALID_PAYLOAD");
    const removal = localCredentialRemoval({
      serverConfirmed: requestedGeneration == null,
      requestedId,
      storedId: await deps.readBoundCredential?.() ?? null,
      requestedGeneration,
      storedGeneration: await deps.readPairingGeneration?.() ?? null
    });
    if (removal.action !== "remove") return fail(requestId, "revoke", "CREDENTIAL_MISMATCH");
    await deps.forgetPairing();
    await deps.rememberBoundCredential?.(null);
    return {
      protocol: COMPANION_PROTOCOL_VERSION,
      requestId,
      command: "revoke",
      ok: true,
      credentialPresent: false
    };
  }
  async function dispatchExtensionDiscovery(input) {
    const requestId = safeRequestId(input.requestId);
    if (!requestId) return fail(null, "discover-registered-retailer", "INVALID_REQUEST");
    const credential = await input.deps.readCredential();
    return retailerCommand(
      "discover-registered-retailer",
      requestId,
      { sourceId: input.sourceId },
      input.deps,
      "popup",
      credential?.athenaOrigin ?? PRODUCTION_ATHENA_ORIGIN
    );
  }

  // prototype/monitor/chrome-companion/src/collectionRuntime.ts
  async function quarantined(deps) {
    if (!deps.readQuarantine) return false;
    return operationBlockedByQuarantine(parseConnectionQuarantine(await deps.readQuarantine()));
  }
  function fail2(requestId, command, code) {
    return commandFailure(requestId, command, code);
  }
  function success(requestId, command, assignment, joined) {
    return {
      protocol: COMPANION_PROTOCOL_VERSION,
      requestId,
      command,
      ok: true,
      started: !joined,
      joined,
      jobId: assignment.jobId,
      sourceId: assignment.sourceId
    };
  }
  function stopped(requestId, command) {
    return fail2(requestId, command, "EXECUTION_STOPPED");
  }
  async function collectorLiveness(deps, supervision) {
    if (!supervision || supervision.phase !== "collecting" && supervision.phase !== "finalizing") return false;
    try {
      return await deps.ping(supervision);
    } catch {
      return "unknown";
    }
  }
  function discoveryActive(value, nowMs) {
    if (discoveryTurnHeld()) return true;
    const record = parseDiscoveryRun(value);
    if (!record) return false;
    const age = nowMs - record.startedAt;
    return age >= 0 && age < DISCOVERY_FRESH_MS;
  }
  async function waitForAssignedPage(deps, tabId, sourceId, epoch) {
    const delay2 = deps.delay ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    const limit = Math.max(1, Math.ceil((deps.readyMs ?? DISCOVERY_READY_MS) / 20));
    for (let attempt = 0; attempt < limit; attempt += 1) {
      if (planNavigationAbort({ startedEpoch: epoch, currentEpoch: deps.epoch(), serverCancelled: false })) {
        return { ok: false, code: "EXECUTION_STOPPED" };
      }
      const tab = await deps.readTab(tabId);
      if (!tab || tab.id !== tabId) return { ok: false, code: "TAB_CLOSED" };
      const url = typeof tab.url === "string" ? tab.url : "";
      if (tab.status === "complete" && url && !url.startsWith("about:")) {
        const assignment = readServerAssignment({
          ok: true,
          assignment: { jobId: "pending", sourceId, categoryUrls: [url], cancellationRequested: false }
        });
        if (!assignment.ok) return { ok: false, code: "NAVIGATION_REJECTED" };
        return { ok: true, url };
      }
      await delay2(20);
    }
    return { ok: false, code: "DISCOVERY_TIMEOUT" };
  }
  async function executeAssignedCollection(input) {
    const command = input.command;
    const requestId = input.requestId;
    if (await quarantined(input.deps)) return fail2(requestId, command, "CREDENTIAL_QUARANTINED");
    if (planNavigationAbort({ startedEpoch: input.epoch, currentEpoch: input.deps.epoch(), serverCancelled: false })) {
      return stopped(requestId, command);
    }
    const credential = await input.deps.readCredential();
    const session = await input.deps.readSession();
    const parsed = readServerAssignment(session);
    if (!parsed.ok) return fail2(requestId, command, parsed.code);
    const assignment = parsed.assignment;
    if (assignment.cancellationRequested) return stopped(requestId, command);
    const binding = await input.deps.readBinding();
    const permission = await input.deps.permission(assignment.sourceId);
    const authority = authorizeCollection({
      credentialPresent: credential != null,
      probe: session,
      binding,
      permission
    });
    if (!authority.ok) return fail2(requestId, command, authority.code);
    if (discoveryActive(await input.deps.readDiscovery(), input.deps.now())) return fail2(requestId, command, "DISCOVERY_ACTIVE");
    const supervision = parseSupervision(await input.deps.readSupervision());
    const alive = await collectorLiveness(input.deps, supervision);
    const decision = planCollectionAdmission({
      existing: await input.deps.readOwnership(),
      supervision: supervision ? { phase: supervision.phase, jobId: supervision.jobId, sourceId: supervision.sourceId, generation: supervision.generation } : null,
      collectorAlive: alive,
      requestId,
      owner: input.owner,
      command,
      server: { jobId: assignment.jobId, sourceId: assignment.sourceId, cancelled: assignment.cancellationRequested },
      discoveryActive: false,
      nowIso: new Date(input.deps.now()).toISOString()
    });
    if (decision.action === "reject") return fail2(requestId, command, decision.code);
    if (decision.action === "join") return success(requestId, command, assignment, true);
    if (planNavigationAbort({ startedEpoch: input.epoch, currentEpoch: input.deps.epoch(), serverCancelled: false })) {
      return stopped(requestId, command);
    }
    let wrote = false;
    let started = false;
    try {
      await input.deps.writeOwnership(decision.ownership);
      wrote = true;
      if (input.deps.epoch() !== input.epoch) return stopped(requestId, command);
      const owned = await input.deps.readOwnedTab();
      const live = owned ? await input.deps.readTab(owned.tabId) : null;
      const liveUrl = typeof live?.url === "string" ? live.url : null;
      const pageToken = owned && live?.id === owned.tabId && liveUrl ? await input.deps.readPageToken(owned.tabId) : null;
      const manual = input.manualTabId == null ? null : await input.deps.readTab(input.manualTabId);
      const tabPlan = planCollectionTab({
        ownedTabId: owned?.tabId ?? null,
        ownedSourceId: owned?.sourceId ?? null,
        liveTabId: live?.id ?? null,
        liveUrl,
        storedToken: owned?.ownerToken ?? null,
        pageToken,
        assignedSourceId: assignment.sourceId,
        assignedUrl: assignment.entryUrl,
        manualTabId: manual?.id ?? null,
        manualUrl: typeof manual?.url === "string" ? manual.url : null
      });
      const token = tabPlan.action === "create" ? input.deps.newToken?.() ?? newOwnerToken() : owned?.ownerToken ?? newOwnerToken();
      let tabId;
      if (tabPlan.action === "create") {
        const created = await input.deps.openTab(assignment.entryUrl);
        if (created == null) return fail2(requestId, command, "UNAVAILABLE");
        tabId = created;
      } else if (tabPlan.action === "navigate") {
        const moved = await input.deps.navigateTab(tabPlan.tabId, assignment.entryUrl);
        if (!moved) return fail2(requestId, command, "UNAVAILABLE");
        tabId = tabPlan.tabId;
      } else {
        tabId = tabPlan.tabId;
      }
      await input.deps.writeOwnedTab(tabId, assignment.sourceId, token);
      const ready = await waitForAssignedPage(input.deps, tabId, assignment.sourceId, input.epoch);
      if (!ready.ok) return fail2(requestId, command, ready.code);
      const again = await input.deps.readSession();
      const confirmed = readServerAssignment(again);
      if (!confirmed.ok) return fail2(requestId, command, confirmed.code);
      if (confirmed.assignment.cancellationRequested || confirmed.assignment.jobId !== assignment.jobId || confirmed.assignment.sourceId !== assignment.sourceId) {
        return stopped(requestId, command);
      }
      const rebound = authorizeCollection({
        credentialPresent: credential != null,
        probe: again,
        binding: await input.deps.readBinding(),
        permission: await input.deps.permission(assignment.sourceId)
      });
      if (!rebound.ok) return fail2(requestId, command, rebound.code);
      if (planNavigationAbort({ startedEpoch: input.epoch, currentEpoch: input.deps.epoch(), serverCancelled: false })) {
        return stopped(requestId, command);
      }
      await input.deps.stampToken(tabId, token);
      const current = await input.deps.readTab(tabId);
      const currentUrl = typeof current?.url === "string" ? current.url : "";
      if (!current || current.id !== tabId) return fail2(requestId, command, "TAB_CLOSED");
      if (!readServerAssignment({ ok: true, assignment: { jobId: assignment.jobId, sourceId: assignment.sourceId, categoryUrls: [currentUrl], cancellationRequested: false } }).ok) {
        return fail2(requestId, command, "NAVIGATION_REJECTED");
      }
      const injected = await input.deps.inject(tabId);
      if (!injected) return fail2(requestId, command, "CONTEXT_INVALIDATED");
      const after = await input.deps.readTab(tabId);
      const afterUrl = typeof after?.url === "string" ? after.url : "";
      if (!after || after.id !== tabId) return fail2(requestId, command, "TAB_CLOSED");
      if (!readServerAssignment({ ok: true, assignment: { jobId: assignment.jobId, sourceId: assignment.sourceId, categoryUrls: [afterUrl], cancellationRequested: false } }).ok) {
        return fail2(requestId, command, "NAVIGATION_REJECTED");
      }
      await input.deps.writeOwnership({ ...decision.ownership, phase: "running", tabId });
      input.deps.startCollector(tabId);
      started = true;
      return success(requestId, command, assignment, false);
    } finally {
      if (wrote && !started) {
        const current = parseCollectionOwnership(await input.deps.readOwnership());
        if (current?.requestId === requestId) await input.deps.writeOwnership(null);
      }
    }
  }
  async function noteAssignedCancellation(input) {
    const existing = parseCollectionOwnership(await input.readOwnership());
    if (existing) await input.writeOwnership({ ...existing, continuationAllowed: false });
    return {
      protocol: COMPANION_PROTOCOL_VERSION,
      requestId: input.requestId,
      command: "cancel-assigned",
      ok: true,
      continuation: false
    };
  }
  async function focusOwnedRetailer(input) {
    const owned = await input.readOwnedTab();
    if (!owned) return fail2(input.requestId, "focus-owned-retailer", "UNAVAILABLE");
    const tab = await input.readTab(owned.tabId);
    const url = typeof tab?.url === "string" ? tab.url : "";
    if (!tab || tab.id !== owned.tabId || !url) return fail2(input.requestId, "focus-owned-retailer", "TAB_CLOSED");
    const page = readServerAssignment({
      ok: true,
      assignment: { jobId: "owned", sourceId: owned.sourceId, categoryUrls: [url], cancellationRequested: false }
    });
    if (!page.ok) return fail2(input.requestId, "focus-owned-retailer", "NAVIGATION_REJECTED");
    const focused = await input.focusTab(owned.tabId);
    if (!focused) return fail2(input.requestId, "focus-owned-retailer", "UNAVAILABLE");
    return { protocol: COMPANION_PROTOCOL_VERSION, requestId: input.requestId, command: "focus-owned-retailer", ok: true, focused: true };
  }
  async function continueSettledCollection(input) {
    if (await quarantined(input.deps)) return fail2(input.requestId, "continue-assigned", "CREDENTIAL_QUARANTINED");
    if (!claimCollectionTurn()) return fail2(input.requestId, "continue-assigned", "COLLECTION_ACTIVE");
    try {
      const supervision = parseSupervision(await input.deps.readSupervision());
      if (!supervision || supervision.phase !== "settled") return stopped(input.requestId, "continue-assigned");
      if (supervision.jobId !== input.jobId || supervision.sourceId !== input.sourceId) return stopped(input.requestId, "continue-assigned");
      if (typeof input.generation === "number" && supervision.generation !== input.generation) return stopped(input.requestId, "continue-assigned");
      const ownership = parseCollectionOwnership(await input.deps.readOwnership());
      const alive = await collectorLiveness(input.deps, supervision);
      const session = await input.deps.readSession();
      const parsed = readServerAssignment(session);
      const binding = await input.deps.readBinding();
      const authority = authorizeCollection({
        credentialPresent: await input.deps.readCredential() != null,
        probe: session,
        binding,
        permission: parsed.ok ? await input.deps.permission(parsed.assignment.sourceId) : "granted"
      });
      const plan = planServerContinuation({
        continuationAllowed: ownership?.continuationAllowed === true,
        supervision: { phase: supervision.phase, jobId: supervision.jobId, sourceId: supervision.sourceId, generation: supervision.generation },
        collectorAlive: alive,
        server: parsed.ok ? { jobId: parsed.assignment.jobId, sourceId: parsed.assignment.sourceId, cancelled: parsed.assignment.cancellationRequested } : null,
        bindingOk: authority.ok
      });
      if (plan !== "continue" || !parsed.ok) return stopped(input.requestId, "continue-assigned");
      return await executeAssignedCollection({
        command: "continue-assigned",
        requestId: input.requestId,
        owner: "continuation",
        epoch: input.deps.epoch(),
        deps: input.deps
      });
    } finally {
      releaseCollectionTurn();
    }
  }
  function newOwnerToken() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  function createBrowserCollectionController(host) {
    function chromeApi3() {
      return host.chrome();
    }
    async function readOwnedTab2() {
      const stored = await chromeApi3().storage.local.get(OWNED_TAB_KEY);
      const value = stored[OWNED_TAB_KEY];
      if (!value || typeof value !== "object") return null;
      const tabId = value.tabId;
      const sourceId = value.sourceId;
      const ownerToken = value.ownerToken;
      if (typeof tabId !== "number" || !Number.isInteger(tabId) || tabId < 0) return null;
      if (typeof sourceId !== "string" || typeof ownerToken !== "string") return null;
      return { tabId, sourceId, ownerToken };
    }
    function deps() {
      return {
        readSession: host.session,
        readBinding: host.binding,
        readCredential: host.credential,
        readQuarantine: host.quarantine,
        permission: host.permission,
        readSupervision: host.supervision,
        ping: host.ping,
        readOwnership: async () => (await chromeApi3().storage.local.get(COLLECTION_OWNERSHIP_KEY))[COLLECTION_OWNERSHIP_KEY] ?? null,
        writeOwnership: async (record) => {
          await chromeApi3().storage.local.set({ [COLLECTION_OWNERSHIP_KEY]: record });
        },
        readDiscovery: host.discovery,
        readOwnedTab: readOwnedTab2,
        writeOwnedTab: async (tabId, sourceId, ownerToken) => {
          await chromeApi3().storage.local.set({ [OWNED_TAB_KEY]: { version: 1, tabId, sourceId, ownerToken } });
        },
        readTab: async (tabId) => {
          try {
            return await chromeApi3().tabs.get(tabId) ?? null;
          } catch {
            return null;
          }
        },
        openTab: async (url) => {
          try {
            const created = await chromeApi3().tabs.create({ url, active: false });
            return typeof created?.id === "number" ? created.id : null;
          } catch {
            return null;
          }
        },
        navigateTab: async (tabId, url) => {
          try {
            await chromeApi3().tabs.update(tabId, { url, active: false });
            return true;
          } catch {
            return false;
          }
        },
        focusTab: async (tabId) => {
          try {
            await chromeApi3().tabs.update(tabId, { active: true });
            return true;
          } catch {
            return false;
          }
        },
        readPageToken: async (tabId) => {
          try {
            const [injected] = await chromeApi3().scripting.executeScript({
              target: { tabId },
              func: () => sessionStorage.getItem("athenaCompanionOwner")
            });
            return typeof injected?.result === "string" ? injected.result : null;
          } catch {
            return null;
          }
        },
        stampToken: async (tabId, token) => {
          try {
            await chromeApi3().scripting.executeScript({
              target: { tabId },
              func: (value) => {
                sessionStorage.setItem("athenaCompanionOwner", value);
              },
              args: [token]
            });
          } catch {
          }
        },
        inject: async (tabId) => {
          try {
            await chromeApi3().scripting.executeScript({ target: { tabId }, files: ["content.js"] });
            return true;
          } catch {
            return false;
          }
        },
        startCollector: (tabId) => {
          void chromeApi3().tabs.sendMessage(tabId, { type: "collect-assigned" }).then(
            async () => {
              const record = parseSupervision(await host.supervision());
              if (!record || record.phase !== "settled") return;
              await continueSettledCollection({
                requestId: `c${Date.now().toString(36)}`,
                jobId: record.jobId,
                sourceId: record.sourceId,
                generation: record.generation,
                deps: deps()
              });
            },
            () => void 0
          );
        },
        epoch: collectionEpoch,
        now: () => Date.now()
      };
    }
    return {
      deps,
      run: (command) => executeAssignedCollection({ ...command, deps: deps() }),
      cancel: (requestId) => noteAssignedCancellation({ requestId, readOwnership: deps().readOwnership, writeOwnership: deps().writeOwnership }),
      focus: (requestId) => focusOwnedRetailer({ requestId, readOwnedTab: readOwnedTab2, readTab: deps().readTab, focusTab: deps().focusTab }),
      settle: (settled) => {
        const runtime = deps();
        return continueSettledCollection({
          requestId: `c${Date.now().toString(36)}`,
          jobId: settled.jobId,
          sourceId: settled.sourceId,
          generation: settled.generation,
          deps: runtime
        });
      }
    };
  }

  // prototype/monitor/chrome-companion/src/discoveryRuntime.ts
  function chromeApi() {
    return globalThis.chrome;
  }
  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  async function readOwnedTab() {
    const stored = await chromeApi().storage.local.get(OWNED_TAB_KEY);
    const value = stored[OWNED_TAB_KEY];
    if (!value || typeof value !== "object") return null;
    const tabId = value.tabId;
    const ownerToken = value.ownerToken;
    if (typeof tabId !== "number" || !Number.isInteger(tabId) || tabId < 0) return null;
    if (typeof ownerToken !== "string" || !/^[a-f0-9]{32}$/.test(ownerToken)) return null;
    return { tabId, ownerToken };
  }
  async function writeOwnedTab(tabId, sourceId, ownerToken) {
    await chromeApi().storage.local.set({ [OWNED_TAB_KEY]: { version: 1, tabId, sourceId, ownerToken } });
  }
  function newOwnerToken2() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  async function readPageOwnerToken(tabId) {
    try {
      const [injected] = await chromeApi().scripting.executeScript({
        target: { tabId },
        func: () => sessionStorage.getItem("athenaCompanionOwner")
      });
      return typeof injected?.result === "string" ? injected.result : null;
    } catch {
      return null;
    }
  }
  async function stampPageOwner(tabId, ownerToken) {
    try {
      await chromeApi().scripting.executeScript({
        target: { tabId },
        func: (token) => {
          sessionStorage.setItem("athenaCompanionOwner", token);
        },
        args: [ownerToken]
      });
    } catch {
    }
  }
  async function readTab(tabId) {
    try {
      const tab = await chromeApi().tabs.get(tabId);
      return tab ?? null;
    } catch {
      return null;
    }
  }
  async function waitForRetailer(tabId, sourceId, released) {
    const deadline = Date.now() + DISCOVERY_READY_MS;
    while (Date.now() < deadline) {
      if (released()) return { ok: false, code: "EXECUTION_STOPPED" };
      const tab = await readTab(tabId);
      if (!tab || tab.id !== tabId) return { ok: false, code: "TAB_CLOSED" };
      const url = typeof tab.url === "string" ? tab.url : "";
      if (tab.status === "complete" && url && !url.startsWith("about:")) {
        if (!acceptRetailerNavigation(url, sourceId).ok) return { ok: false, code: "NAVIGATION_REJECTED" };
        return { ok: true, url };
      }
      await delay(250);
    }
    return { ok: false, code: "DISCOVERY_TIMEOUT" };
  }
  async function runRegisteredRetailerOperation(input) {
    const startedEpoch = currentSessionRelease();
    const released = () => currentSessionRelease() !== startedEpoch;
    const entryUrl = registeredRetailerEntryUrl(input.sourceId);
    if (!entryUrl) return { ok: false, code: "UNSUPPORTED_RETAILER" };
    const owned = await readOwnedTab();
    const live = owned == null ? null : await readTab(owned.tabId);
    const liveUrl = typeof live?.url === "string" ? live.url : null;
    const pageToken = owned && live?.id === owned.tabId && liveUrl && exactRetailerPage(liveUrl) ? await readPageOwnerToken(owned.tabId) : null;
    const plan = planOwnedTab({
      ownedTabId: owned?.tabId ?? null,
      liveTabId: live?.id ?? null,
      liveUrl,
      storedToken: owned?.ownerToken ?? null,
      pageToken
    });
    const ownerToken = plan.action === "reuse" && owned ? owned.ownerToken : newOwnerToken2();
    if (released()) return { ok: false, code: "EXECUTION_STOPPED" };
    let tabId;
    try {
      if (plan.action === "reuse") {
        const updated = await chromeApi().tabs.update(plan.tabId, { url: entryUrl, active: false });
        tabId = typeof updated?.id === "number" ? updated.id : plan.tabId;
      } else {
        const created = await chromeApi().tabs.create({ url: entryUrl, active: false });
        if (typeof created?.id !== "number") return { ok: false, code: "UNAVAILABLE" };
        tabId = created.id;
      }
    } catch {
      return { ok: false, code: "UNAVAILABLE" };
    }
    await writeOwnedTab(tabId, input.sourceId, ownerToken);
    const ready = await waitForRetailer(tabId, input.sourceId, released);
    if (!ready.ok) return ready;
    if (released()) return { ok: false, code: "EXECUTION_STOPPED" };
    await stampPageOwner(tabId, ownerToken);
    if (input.command === "open-registered-retailer") return { ok: true, opened: true, synchronized: false, categoryCount: 0 };
    const permission = await input.permission();
    if (permission === "unknown") return { ok: false, code: "HOST_PERMISSION_UNKNOWN" };
    if (permission !== "granted") return { ok: false, code: "HOST_PERMISSION_REQUIRED" };
    const binding = await input.revalidate();
    if (!binding.ok) return binding;
    const current = await readTab(tabId);
    const currentUrl = typeof current?.url === "string" ? current.url : "";
    if (!current || current.id !== tabId) return { ok: false, code: "TAB_CLOSED" };
    if (!acceptRetailerNavigation(currentUrl, input.sourceId).ok) return { ok: false, code: "NAVIGATION_REJECTED" };
    try {
      await chromeApi().scripting.executeScript({ target: { tabId }, files: ["content.js"] });
    } catch {
      return { ok: false, code: "CONTEXT_INVALIDATED" };
    }
    const afterInject = await readTab(tabId);
    const injectedUrl = typeof afterInject?.url === "string" ? afterInject.url : "";
    if (!afterInject || afterInject.id !== tabId) return { ok: false, code: "TAB_CLOSED" };
    if (!acceptRetailerNavigation(injectedUrl, input.sourceId).ok) return { ok: false, code: "NAVIGATION_REJECTED" };
    if (released()) return { ok: false, code: "EXECUTION_STOPPED" };
    let response;
    try {
      response = await Promise.race([
        chromeApi().tabs.sendMessage(tabId, { type: "discover-categories", requestId: input.requestId }),
        delay(DISCOVERY_RESPONSE_MS).then(() => null)
      ]);
    } catch {
      return { ok: false, code: "CONTEXT_INVALIDATED" };
    }
    if (!response) return { ok: false, code: "DISCOVERY_TIMEOUT" };
    const confirmed = confirmSynchronizedDiscovery(response, input.requestId);
    if (!confirmed.ok) return confirmed;
    const settled = await readTab(tabId);
    const settledUrl = typeof settled?.url === "string" ? settled.url : "";
    if (!settled || settled.id !== tabId) return { ok: false, code: "TAB_CLOSED" };
    if (!acceptRetailerNavigation(settledUrl, input.sourceId).ok) return { ok: false, code: "NAVIGATION_REJECTED" };
    if (released()) return { ok: false, code: "EXECUTION_STOPPED" };
    if (!confirmed.synchronized) return { ok: true, opened: true, synchronized: false, categoryCount: 0 };
    return { ok: true, opened: true, synchronized: true, categoryCount: confirmed.categoryCount };
  }

  // prototype/monitor/chrome-companion/src/finalization.ts
  var COMPANION_FINISH_ATTEMPTS = 3;
  var PERMANENT_FINISH_CODES = /* @__PURE__ */ new Set([
    "CREDENTIAL_REQUIRED",
    "CREDENTIAL_EXPIRED",
    "CREDENTIAL_REVOKED",
    "UNAUTHORIZED",
    "INVALID_REQUEST",
    "STALE_CLAIM",
    "CROSS_ORGANIZATION",
    "NOT_FOUND",
    "ENTITLEMENT_REQUIRED",
    "NOT_CANCELLABLE",
    "INVALID_OBSERVATION",
    "UNSUPPORTED_SOURCE",
    "INCOMPLETE_COVERAGE",
    "SERVER_ACQUISITION_REQUIRED",
    "INVALID_CONFIGURATION",
    "COMPANION_UPDATE_REQUIRED",
    "WRONG_RETAILER",
    "STALE_ASSIGNMENT"
  ]);
  function companionFinishDisposition(response) {
    if (!response || typeof response !== "object") return "retry";
    const record = response;
    if (record.ok === true && record.job && typeof record.job === "object") return "confirmed";
    const code = record.error && typeof record.error === "object" && typeof record.error.code === "string" ? record.error.code : "";
    if (PERMANENT_FINISH_CODES.has(code)) return "rejected";
    return "retry";
  }
  function companionContinuationDetails(response) {
    if (!response || typeof response !== "object") return { kind: null, nextUrl: null, nextRetailer: null, priorOutcome: null };
    const continuation = response.continuation;
    const kind = continuation && typeof continuation.kind === "string" ? continuation.kind : null;
    const urls = continuation && Array.isArray(continuation.categoryUrls) ? continuation.categoryUrls : [];
    const nextUrl = typeof urls[0] === "string" ? urls[0] : null;
    const nextRetailer = continuation && typeof continuation.retailer === "string" ? continuation.retailer : null;
    const prior = continuation?.priorOutcome;
    const priorOutcome = prior === "complete" || prior === "limited" || prior === "failed" ? prior : null;
    return { kind, nextUrl, nextRetailer, priorOutcome };
  }
  function companionServerStatus(response) {
    if (!response || typeof response !== "object") return null;
    const details = companionContinuationDetails(response);
    const job = response.job;
    const status = job && typeof job.status === "string" ? job.status : null;
    if (details.kind === "next_retailer") return "next_retailer";
    if (details.kind === "execution_complete") return "completed";
    if (details.kind === "execution_limited") return "partial";
    if (details.kind === "execution_stopped") {
      if (status === "blocked" || status === "cancelled" || status === "failed" || status === "partial") return status;
      return "failed";
    }
    return status;
  }
  function companionFinishError(response) {
    const record = response && typeof response === "object" ? response : null;
    const code = record?.error && typeof record.error.code === "string" ? record.error.code : "";
    if (code === "STALE_CLAIM") {
      return "Athena could not confirm the end of this collection because the execution claim was missing or expired. Open Athena and check this analysis before collecting again.";
    }
    const message = record?.error && typeof record.error.message === "string" ? record.error.message.trim() : "";
    if (message) {
      return `${message} Open Athena and check this analysis before collecting again.`;
    }
    return "Athena could not confirm the end of this collection. Collected products remain in Athena. Open Athena and check this analysis before collecting again.";
  }
  async function confirmCompanionFinish(input) {
    const attempts = input.attempts ?? COMPANION_FINISH_ATTEMPTS;
    const sleep = input.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    let last = null;
    let used = 0;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      used = attempt;
      try {
        last = await input.send();
      } catch {
        last = null;
        if (attempt < attempts) await sleep(200 * attempt);
        continue;
      }
      const disposition = companionFinishDisposition(last);
      if (disposition === "confirmed") {
        const details = companionContinuationDetails(last);
        return {
          confirmed: true,
          attempts: used,
          error: null,
          serverStatus: companionServerStatus(last),
          nextUrl: details.nextUrl,
          nextRetailer: details.nextRetailer,
          priorOutcome: details.priorOutcome
        };
      }
      if (disposition === "rejected") {
        return {
          confirmed: false,
          attempts: used,
          error: companionFinishError(last),
          serverStatus: companionServerStatus(last),
          nextUrl: null,
          nextRetailer: null,
          priorOutcome: null
        };
      }
      if (attempt < attempts) await sleep(200 * attempt);
    }
    return {
      confirmed: false,
      attempts: used,
      error: companionFinishError(last),
      serverStatus: companionServerStatus(last),
      nextUrl: null,
      nextRetailer: null,
      priorOutcome: null
    };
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

  // prototype/monitor/chrome-companion/src/requestBounds.ts
  var ACQUISITION_TIMEOUTS_MS = {
    listing: 25e3,
    pagination: 25e3,
    product: 2e4,
    /** Variant fields are read from the product document. This bound is the separate-request ceiling. */
    variant: 15e3,
    session: 12e3,
    batch: 2e4,
    finish: 2e4,
    categories: 15e3
  };
  var AcquisitionRequestError = class extends Error {
    constructor(kind, fetchAttempts) {
      super(kind === "timeout" ? "REQUEST_TIMEOUT" : "REQUEST_NETWORK");
      this.name = "AcquisitionRequestError";
      this.kind = kind;
      if (typeof fetchAttempts === "number") this.fetchAttempts = fetchAttempts;
    }
  };
  function isAcquisitionRequestError(error) {
    return error instanceof AcquisitionRequestError;
  }
  async function fetchWithTimeout(url, init, timeoutMs, fetchImpl = fetch) {
    if (timeoutMs <= 0) throw new AcquisitionRequestError("timeout");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const parent = init.signal;
    const onParent = () => controller.abort();
    parent?.addEventListener("abort", onParent);
    try {
      return await fetchImpl(url, { ...init, signal: controller.signal });
    } catch (error) {
      if (parent?.aborted) throw error;
      if (controller.signal.aborted) throw new AcquisitionRequestError("timeout");
      throw new AcquisitionRequestError("network");
    } finally {
      clearTimeout(timer);
      parent?.removeEventListener("abort", onParent);
    }
  }

  // prototype/monitor/chrome-companion/src/background.ts
  var STORAGE_KEY = "athenaCompanionCredential";
  var BOUND_ID_KEY = "athenaCompanionBoundCredentialId";
  var PAIRING_GENERATION_KEY = "athenaCompanionPairingGeneration";
  var DISCOVERY_KEY = "athenaCompanionDiscoveryRun";
  function chromeApi2() {
    return globalThis.chrome;
  }
  function senderUrl(sender) {
    return sender.tab?.url ?? sender.url ?? "";
  }
  function timeoutFor(path, requested) {
    if (typeof requested === "number" && Number.isFinite(requested) && requested > 0) return requested;
    if (path.includes("/observations")) return ACQUISITION_TIMEOUTS_MS.batch;
    if (path.includes("/finish")) return ACQUISITION_TIMEOUTS_MS.finish;
    if (path.includes("/categories")) return ACQUISITION_TIMEOUTS_MS.categories;
    return ACQUISITION_TIMEOUTS_MS.session;
  }
  async function readLanguage() {
    const stored = await chromeApi2().storage.local.get(LANGUAGE_KEY);
    return acceptedCompanionLanguage(stored[LANGUAGE_KEY]);
  }
  async function rememberLanguage(value) {
    const language = acceptedCompanionLanguage(value);
    if (!language) return;
    await chromeApi2().storage.local.set({ [LANGUAGE_KEY]: language });
  }
  async function readQuarantine() {
    const stored = await chromeApi2().storage.local.get(CONNECTION_QUARANTINE_STORAGE_KEY);
    return parseConnectionQuarantine(stored[CONNECTION_QUARANTINE_STORAGE_KEY]);
  }
  async function writeQuarantine(record) {
    if (!record) {
      await chromeApi2().storage.local.remove(CONNECTION_QUARANTINE_STORAGE_KEY);
      return;
    }
    await chromeApi2().storage.local.set({ [CONNECTION_QUARANTINE_STORAGE_KEY]: record });
  }
  async function readCredential() {
    const stored = await chromeApi2().storage.local.get(STORAGE_KEY);
    const value = stored[STORAGE_KEY];
    if (!value || typeof value !== "object") return null;
    const record = value;
    if (typeof record.token !== "string" || typeof record.athenaOrigin !== "string") return null;
    const origin = approvedAthenaOrigin(record.athenaOrigin);
    if (!origin) return null;
    return { token: record.token, athenaOrigin: origin };
  }
  async function callBinding() {
    if (operationBlockedByQuarantine(await readQuarantine())) {
      return { ok: false, error: { code: "CREDENTIAL_QUARANTINED" } };
    }
    const credential = await readCredential();
    if (!credential) return { ok: false, error: { code: "CREDENTIAL_REQUIRED" } };
    const destination = companionApiDestination(credential.athenaOrigin, "/api/monitor/companion/binding");
    if (!destination) return { ok: false, error: { code: "INVALID_REQUEST" } };
    try {
      const response = await fetchWithTimeout(
        destination,
        {
          method: "GET",
          credentials: "include",
          cache: "no-store",
          headers: { Authorization: `Bearer ${credential.token}` }
        },
        ACQUISITION_TIMEOUTS_MS.session
      );
      return response.json();
    } catch (error) {
      const code = isAcquisitionRequestError(error) ? error.message : "REQUEST_NETWORK";
      return { ok: false, error: { code } };
    }
  }
  async function callRelease() {
    const credential = await readCredential();
    if (!credential) return { ok: false, error: { code: "CREDENTIAL_REQUIRED" } };
    const destination = companionApiDestination(credential.athenaOrigin, "/api/monitor/companion/connection/release");
    if (!destination) return { ok: false, error: { code: "INVALID_REQUEST" } };
    try {
      const response = await fetchWithTimeout(
        destination,
        {
          method: "POST",
          credentials: "include",
          cache: "no-store",
          headers: {
            Authorization: `Bearer ${credential.token}`,
            "Content-Type": "application/json"
          },
          body: "{}"
        },
        6e3
      );
      return response.json();
    } catch (error) {
      const code = isAcquisitionRequestError(error) ? error.message : "REQUEST_NETWORK";
      return { ok: false, error: { code } };
    }
  }
  function haltCollector() {
    void (async () => {
      const [stored, supervision] = await Promise.all([chromeApi2().storage.local.get(OWNED_TAB_KEY), readSupervision()]);
      const ids = /* @__PURE__ */ new Set();
      const owned = stored[OWNED_TAB_KEY];
      if (owned && typeof owned === "object") {
        const tabId = owned.tabId;
        if (typeof tabId === "number" && Number.isInteger(tabId) && tabId >= 0) ids.add(tabId);
      }
      if (supervision && (supervision.phase === "collecting" || supervision.phase === "finalizing") && supervision.tabId >= 0) {
        ids.add(supervision.tabId);
      }
      await Promise.all(
        [...ids].map((tabId) => chromeApi2().tabs.sendMessage(tabId, { type: "halt-collection" }).catch(() => void 0))
      );
    })();
  }
  async function callAthena(message) {
    if (operationBlockedByQuarantine(await readQuarantine())) {
      return { ok: false, error: { code: "CREDENTIAL_QUARANTINED" } };
    }
    const credential = await readCredential();
    if (!credential) return { ok: false, error: { code: "CREDENTIAL_REQUIRED" } };
    const path = typeof message.path === "string" ? message.path : "";
    const destination = companionApiDestination(credential.athenaOrigin, path);
    if (!destination) return { ok: false, error: { code: "INVALID_REQUEST" } };
    const method = message.method === "POST" ? "POST" : "GET";
    try {
      const response = await fetchWithTimeout(
        destination,
        {
          method,
          headers: {
            Authorization: `Bearer ${credential.token}`,
            ...method === "POST" ? { "Content-Type": "application/json" } : {}
          },
          body: method === "POST" ? JSON.stringify(message.body ?? {}) : void 0
        },
        timeoutFor(path, message.timeoutMs)
      );
      return response.json();
    } catch (error) {
      const code = isAcquisitionRequestError(error) ? error.message : "REQUEST_NETWORK";
      return { ok: false, error: { code } };
    }
  }
  async function readSupervision() {
    const stored = await chromeApi2().storage.local.get(SUPERVISION_STORAGE_KEY);
    return parseSupervision(stored[SUPERVISION_STORAGE_KEY]);
  }
  async function writeSupervision(record) {
    await chromeApi2().storage.local.set({ [SUPERVISION_STORAGE_KEY]: record });
  }
  function rememberAlarm() {
    chromeApi2().alarms.create(SUPERVISION_ALARM, { periodInMinutes: 1 });
  }
  async function noteDiagnostic(record, patch) {
    const key = diagnosticStorageKey(record.jobId, record.sourceId);
    const stored = await chromeApi2().storage.local.get(key);
    await chromeApi2().storage.local.set({ [key]: mergeDiagnostic(stored[key], patch) });
  }
  async function pingCollection(record) {
    try {
      const response = await chromeApi2().tabs.sendMessage(record.tabId, {
        type: "collection-ping",
        jobId: record.jobId,
        sourceId: record.sourceId,
        generation: record.generation
      });
      const alive = response && typeof response === "object" ? response : null;
      return alive?.alive === true && alive.generation === record.generation;
    } catch {
      return false;
    }
  }
  var reconciling = false;
  async function applyTerminalSettlement(expected) {
    const latest = await readSupervision();
    const settled = commitTerminalSettlement({
      latest,
      expectedJobId: expected.jobId,
      expectedSourceId: expected.sourceId,
      expectedGeneration: expected.generation,
      collectorAlive: false
    });
    if (!settled) return;
    const stored = await chromeApi2().storage.local.get(COLLECTION_OWNERSHIP_KEY);
    const ownership = parseCollectionOwnership(stored[COLLECTION_OWNERSHIP_KEY]);
    const requestId = ownership?.requestId ?? null;
    const release = obsoleteCollectionRelease({
      ownership,
      jobId: expected.jobId,
      sourceId: expected.sourceId,
      generation: expected.generation,
      collectorAlive: false
    });
    const again = await readSupervision();
    if (!commitTerminalSettlement({
      latest: again,
      expectedJobId: expected.jobId,
      expectedSourceId: expected.sourceId,
      expectedGeneration: expected.generation,
      collectorAlive: false
    })) {
      return;
    }
    await writeSupervision(settled);
    if (release !== "release") return;
    const freshStored = await chromeApi2().storage.local.get(COLLECTION_OWNERSHIP_KEY);
    const fresh = parseCollectionOwnership(freshStored[COLLECTION_OWNERSHIP_KEY]);
    if ((fresh?.requestId ?? null) !== requestId) return;
    if (obsoleteCollectionRelease({
      ownership: fresh,
      jobId: expected.jobId,
      sourceId: expected.sourceId,
      generation: expected.generation,
      collectorAlive: false
    }) !== "release") {
      return;
    }
    await chromeApi2().storage.local.remove(COLLECTION_OWNERSHIP_KEY);
  }
  async function reconcileConfirmedSession(sessionResponse) {
    const record = await readSupervision();
    if (!record || record.phase !== "collecting" && record.phase !== "finalizing") return;
    const plan = planCollectionSupervision({
      record,
      event: "wake",
      pingAlive: await pingCollection(record),
      session: sessionFromResponse(sessionResponse)
    });
    if (plan.action !== "settle-terminal") return;
    await applyTerminalSettlement(record);
  }
  async function reconcile(event, tabId) {
    if (reconciling) return;
    if (operationBlockedByQuarantine(await readQuarantine())) return;
    reconciling = true;
    try {
      const record = await readSupervision();
      if (!record || record.phase === "settled" || record.phase === "interrupted") return;
      if ((event === "tab-removed" || event === "document-changed") && tabId !== record.tabId) return;
      const pingAlive = await pingCollection(record);
      const sessionResponse = await callAthena({ type: "companion-api", path: "/api/monitor/companion/session", method: "GET" });
      const plan = planCollectionSupervision({
        record,
        event,
        tabId,
        pingAlive,
        session: sessionFromResponse(sessionResponse)
      });
      if (plan.action === "retain") {
        await noteDiagnostic(record, {
          jobId: record.jobId,
          sourceId: record.sourceId,
          generation: record.generation,
          contextLost: pingAlive === false,
          stopReason: plan.reason
        });
        return;
      }
      if (plan.action === "settle-terminal") {
        await applyTerminalSettlement(record);
        return;
      }
      if (plan.action !== "finalize") return;
      const claimed = { ...record, phase: "finalizing", finishAttempts: record.finishAttempts + 1 };
      await writeSupervision(claimed);
      const confirmation = await confirmCompanionFinish({
        send: () => callAthena({
          type: "companion-api",
          path: "/api/monitor/companion/finish",
          method: "POST",
          timeoutMs: ACQUISITION_TIMEOUTS_MS.finish,
          body: {
            jobId: plan.jobId,
            sourceId: plan.sourceId,
            outcome: plan.outcome,
            categories: [],
            contract: record.contract
          }
        })
      });
      const latest = await readSupervision();
      if (!latest || latest.generation !== record.generation || latest.jobId !== record.jobId || latest.sourceId !== record.sourceId) {
        return;
      }
      const exhausted = claimed.finishAttempts >= 3 || confirmation.confirmed || confirmation.error != null;
      await writeSupervision({
        ...latest,
        finishAttempts: claimed.finishAttempts,
        phase: confirmation.confirmed || exhausted ? "interrupted" : "collecting"
      });
      await noteDiagnostic(record, {
        jobId: record.jobId,
        sourceId: record.sourceId,
        generation: record.generation,
        contextLost: true,
        stopReason: "context-lost",
        finalizationAttempted: true,
        finalizationStatus: confirmation.serverStatus,
        retailerTransition: confirmation.nextRetailer
      });
    } finally {
      reconciling = false;
    }
  }
  async function retailerPermission(sourceId) {
    const patterns = retailerPermissionPatterns(sourceId);
    if (!patterns) return "missing";
    try {
      const permissions = chromeApi2().permissions;
      if (!permissions || typeof permissions.contains !== "function") return "unknown";
      const granted = await permissions.contains({ origins: [...patterns] });
      return granted ? "granted" : "missing";
    } catch {
      return "unknown";
    }
  }
  async function rememberBoundCredential(id) {
    if (!id || !isCredentialId(id)) {
      await chromeApi2().storage.local.remove(BOUND_ID_KEY);
      return;
    }
    await chromeApi2().storage.local.set({ [BOUND_ID_KEY]: id });
  }
  async function readBoundCredential() {
    const stored = await chromeApi2().storage.local.get(BOUND_ID_KEY);
    return isCredentialId(stored[BOUND_ID_KEY]) ? stored[BOUND_ID_KEY] : null;
  }
  async function readPairingGeneration() {
    const stored = await chromeApi2().storage.local.get(PAIRING_GENERATION_KEY);
    const value = stored[PAIRING_GENERATION_KEY];
    return typeof value === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(value) ? value : null;
  }
  async function rotatePairingGeneration() {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    const generation = `g${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
    await chromeApi2().storage.local.set({ [PAIRING_GENERATION_KEY]: generation });
    await chromeApi2().storage.local.remove(BOUND_ID_KEY);
    return generation;
  }
  async function readDiscovery() {
    const stored = await chromeApi2().storage.local.get(DISCOVERY_KEY);
    return stored[DISCOVERY_KEY] ?? null;
  }
  async function writeDiscovery(record) {
    if (!record) {
      await chromeApi2().storage.local.remove(DISCOVERY_KEY);
      return;
    }
    await chromeApi2().storage.local.set({ [DISCOVERY_KEY]: record });
  }
  async function revalidateDiscovery(sourceId) {
    const credential = await readCredential();
    const probe = credential ? await callAthena({ type: "companion-api", path: "/api/monitor/companion/session", method: "GET" }) : null;
    let binding = { ok: false, error: { code: "UNAVAILABLE" } };
    if (credential) {
      try {
        binding = await callBinding();
      } catch {
        binding = { ok: false, error: { code: "REQUEST_NETWORK" } };
      }
    }
    const authorized = authorizeRegisteredDiscovery({
      credentialPresent: credential != null,
      probe,
      binding,
      permission: await retailerPermission(sourceId),
      activeCollection: activeCollectionFromSupervision(await readSupervision()).known
    });
    return authorized.ok ? { ok: true } : authorized;
  }
  function collectionController() {
    return createBrowserCollectionController({
      chrome: chromeApi2,
      session: () => callAthena({ type: "companion-api", path: "/api/monitor/companion/session", method: "GET" }),
      binding: () => callBinding(),
      credential: readCredential,
      quarantine: readQuarantine,
      permission: retailerPermission,
      supervision: readSupervision,
      ping: pingCollection,
      discovery: readDiscovery
    });
  }
  function commandDeps() {
    return {
      readCredential,
      rememberPairing: async (paired, language) => {
        await Promise.all([chromeApi2().storage.local.set({ [STORAGE_KEY]: paired }), rememberLanguage(language)]);
      },
      forgetPairing: async () => {
        await Promise.all([
          chromeApi2().storage.local.remove(STORAGE_KEY),
          chromeApi2().storage.local.remove(BOUND_ID_KEY),
          chromeApi2().storage.local.remove(PAIRING_GENERATION_KEY),
          chromeApi2().storage.local.remove(CONNECTION_QUARANTINE_STORAGE_KEY)
        ]);
      },
      readSupervision,
      reconcileTerminalSession: reconcileConfirmedSession,
      probeCredential: () => callAthena({ type: "companion-api", path: "/api/monitor/companion/session", method: "GET" }),
      probeWorkspaceBinding: () => callBinding(),
      retailerPermission,
      rememberBoundCredential,
      readBoundCredential,
      readPairingGeneration,
      rotatePairingGeneration,
      readDiscovery,
      writeDiscovery,
      releaseOnServer: callRelease,
      haltCollector,
      readQuarantine,
      writeQuarantine,
      runDiscovery: (input) => runRegisteredRetailerOperation({
        ...input,
        revalidate: () => revalidateDiscovery(input.sourceId),
        permission: () => retailerPermission(input.sourceId)
      }),
      runCollection: (input) => collectionController().run(input),
      cancelCollection: (requestId) => collectionController().cancel(requestId),
      focusOwnedRetailer: (requestId) => collectionController().focus(requestId)
    };
  }
  chromeApi2().runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === "popup-collection") {
      if (sender.tab?.id != null) {
        sendResponse(commandFailure(safeRequestId(message.requestId), null, "FOREIGN_ORIGIN"));
        return true;
      }
      void dispatchPopupCollection({
        requestId: typeof message.requestId === "string" ? message.requestId : "",
        command: message.command,
        tabId: message.tabId,
        deps: commandDeps()
      }).then(sendResponse, () => {
        sendResponse(commandFailure(safeRequestId(message.requestId), null, "UNAVAILABLE"));
      });
      return true;
    }
    if (message?.type === "collection-settled") {
      if (typeof sender.tab?.id !== "number") {
        sendResponse({ ok: false });
        return false;
      }
      void collectionController().settle({ jobId: message.jobId, sourceId: message.sourceId, generation: message.generation }).then(sendResponse, () => sendResponse({ ok: false }));
      return true;
    }
    if (message?.type === "popup-discover") {
      if (sender.tab?.id != null) {
        sendResponse(commandFailure(safeRequestId(message.requestId), "discover-registered-retailer", "FOREIGN_ORIGIN"));
        return true;
      }
      void dispatchExtensionDiscovery({
        requestId: typeof message.requestId === "string" ? message.requestId : "",
        sourceId: message.sourceId,
        deps: commandDeps()
      }).then(sendResponse, () => {
        sendResponse(commandFailure(safeRequestId(message.requestId), "discover-registered-retailer", "UNAVAILABLE"));
      });
      return true;
    }
    if (message?.type === "companion-command") {
      void dispatchCompanionCommand({
        message,
        senderOrigin: senderUrl(sender),
        deps: commandDeps()
      }).then(sendResponse, () => {
        sendResponse(commandFailure(safeRequestId(message.requestId), null, "UNAVAILABLE"));
      });
      return true;
    }
    if (message?.type === "pair") {
      void (async () => {
        const paired = acceptCompanionPairing({
          senderUrl: senderUrl(sender),
          token: message.token,
          athenaOrigin: message.athenaOrigin
        });
        const [stored, quarantine, supervision] = await Promise.all([readCredential(), readQuarantine(), readSupervision()]);
        const decision = resolveLegacyPairing({
          quarantined: operationBlockedByQuarantine(quarantine),
          stored,
          incoming: paired,
          activeCollection: activeCollectionFromSupervision(supervision).known
        });
        if (decision.action === "store" && paired) {
          await Promise.all([
            chromeApi2().storage.local.set({ [STORAGE_KEY]: paired }),
            rememberLanguage(message.language)
          ]);
        } else if (decision.action === "keep") {
          await rememberLanguage(message.language);
        }
        sendResponse(decision.response);
      })().catch(() => {
        sendResponse({ ok: false, connected: false });
      });
      return true;
    }
    if (message?.type === "revoke-local") {
      sendResponse({ ok: false, secure: false });
      return true;
    }
    if (message?.type === "connection-status") {
      void rememberLanguage(message.language).then(() => Promise.all([readCredential(), readLanguage(), readQuarantine()])).then(([credential, language, quarantine]) => {
        const blocked = operationBlockedByQuarantine(quarantine);
        sendResponse(
          legacyConnectionStatus({
            credentialPresent: credential != null && !blocked,
            athenaOrigin: blocked ? null : credential?.athenaOrigin ?? null,
            language,
            senderOrigin: senderUrl(sender)
          })
        );
      });
      return true;
    }
    if (message?.type === "companion-api") {
      void callAthena(message).then(sendResponse);
      return true;
    }
    if (message?.type === "supervise-start") {
      const tabId = sender.tab?.id;
      const record = parseSupervision({ ...message.record, tabId: tabId ?? 0 });
      if (!record || tabId == null) {
        sendResponse({ ok: false });
        return false;
      }
      void writeSupervision({ ...record, tabId, phase: "collecting" }).then(() => {
        rememberAlarm();
        sendResponse({ ok: true });
      });
      return true;
    }
    if (message?.type === "supervise-progress" || message?.type === "supervise-phase") {
      void readSupervision().then(async (current) => {
        const generation = typeof message.generation === "number" ? message.generation : null;
        const incoming = message.record ? parseSupervision(message.record) : null;
        const jobId = typeof message.jobId === "string" ? message.jobId : incoming?.jobId;
        const sourceId = typeof message.sourceId === "string" ? message.sourceId : incoming?.sourceId;
        const same = current && current.jobId === jobId && current.sourceId === sourceId && (generation == null || current.generation === generation) && (incoming == null || current.generation === incoming.generation);
        if (same && current) {
          const phase = incoming?.phase ?? current.phase;
          await writeSupervision({
            ...current,
            phase,
            lastProgressAt: typeof message.at === "string" ? message.at : (/* @__PURE__ */ new Date()).toISOString()
          });
        }
        sendResponse({ ok: true });
      });
      return true;
    }
    return false;
  });
  chromeApi2().tabs.onRemoved.addListener((tabId) => {
    void reconcile("tab-removed", tabId);
  });
  chromeApi2().tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.status !== "loading") return;
    void reconcile("document-changed", tabId);
  });
  chromeApi2().alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== SUPERVISION_ALARM) return;
    void reconcile("wake");
  });
  chromeApi2().runtime.onInstalled.addListener((details) => {
    rememberAlarm();
    void reconcile("wake");
    const reason = details?.reason;
    if (reason == null || reason === "install" || reason === "update" || reason === "chrome_update") {
      void injectApprovedAthenaBridges(chromeApi2());
    }
  });
  chromeApi2().runtime.onStartup.addListener(() => {
    rememberAlarm();
    void reconcile("wake");
  });
  async function recoverInterruptedDiscovery() {
    const existing = parseDiscoveryRun(await readDiscovery());
    if (!existing) return;
    if (Date.now() - existing.startedAt >= DISCOVERY_FRESH_MS) await writeDiscovery(null);
  }
  rememberAlarm();
  void recoverInterruptedDiscovery();
  void injectApprovedAthenaBridges(chromeApi2());
})();
