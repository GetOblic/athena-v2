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
    constructor(kind) {
      super(kind === "timeout" ? "REQUEST_TIMEOUT" : "REQUEST_NETWORK");
      this.name = "AcquisitionRequestError";
      this.kind = kind;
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
    const wakeLost = input.event === "wake" && input.pingAlive === false;
    if (!sameTab && !wakeLost) return { action: "ignore" };
    if (input.pingAlive === true) return { action: "ignore" };
    if (record.phase === "finalizing") return { action: "retain", reason: "finish-in-flight" };
    if (record.finishAttempts >= (input.maxFinishAttempts ?? 3)) return { action: "retain", reason: "attempt-limit" };
    if (input.session === "unavailable") return { action: "retain", reason: "athena-unavailable" };
    if (input.session === "none") return { action: "retain", reason: "assignment-ended" };
    if (input.session.jobId !== record.jobId || input.session.sourceId !== record.sourceId) return { action: "ignore" };
    return { action: "finalize", jobId: record.jobId, sourceId: record.sourceId, outcome: "interrupted" };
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

  // prototype/monitor/chrome-companion/src/background.ts
  var STORAGE_KEY = "athenaCompanionCredential";
  function chromeApi() {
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
    const stored = await chromeApi().storage.local.get(SUPERVISION_STORAGE_KEY);
    return parseSupervision(stored[SUPERVISION_STORAGE_KEY]);
  }
  async function writeSupervision(record) {
    await chromeApi().storage.local.set({ [SUPERVISION_STORAGE_KEY]: record });
  }
  function rememberAlarm() {
    chromeApi().alarms.create(SUPERVISION_ALARM, { periodInMinutes: 1 });
  }
  async function noteDiagnostic(record, patch) {
    const key = diagnosticStorageKey(record.jobId, record.sourceId);
    const stored = await chromeApi().storage.local.get(key);
    await chromeApi().storage.local.set({ [key]: mergeDiagnostic(stored[key], patch) });
  }
  async function pingCollection(record) {
    try {
      const response = await chromeApi().tabs.sendMessage(record.tabId, {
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
  async function reconcile(event, tabId) {
    if (reconciling) return;
    reconciling = true;
    try {
      const record = await readSupervision();
      if (!record || record.phase === "settled" || record.phase === "interrupted") return;
      if ((event === "tab-removed" || event === "document-changed") && tabId !== record.tabId) return;
      const pingAlive = await pingCollection(record);
      if (pingAlive) return;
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
  chromeApi().tabs.onRemoved.addListener((tabId) => {
    void reconcile("tab-removed", tabId);
  });
  chromeApi().tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.status !== "loading") return;
    void reconcile("document-changed", tabId);
  });
  chromeApi().alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== SUPERVISION_ALARM) return;
    void reconcile("wake");
  });
  chromeApi().runtime.onInstalled.addListener(() => {
    rememberAlarm();
    void reconcile("wake");
  });
  chromeApi().runtime.onStartup.addListener(() => {
    rememberAlarm();
    void reconcile("wake");
  });
  rememberAlarm();
})();
