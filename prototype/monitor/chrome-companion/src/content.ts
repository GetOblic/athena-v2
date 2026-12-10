import { popularityRuleForRetailerHost } from "@/services/monitor/wsi/browserSfraCapabilities";
import { parseSfraProduct, parseSfraSelectedColorVariants } from "../../adapters/sfra";
import { assignmentStorageKey, commitAssignmentProgress, type AssignmentProgress, type PriorRetailerOutcome } from "./assignmentState";
import { runAssignedCollection } from "./assignedCollection";
import { COMPANION_COLLECTION_BOUNDS, assessCategoryDiscovery } from "./collectionPlan";
import { MONITOR_LIMITS } from "../../limits";
import { canonicalPublicUrl, classifySfraEntryUrl, isHardDeniedUrl } from "../../publicPathPolicy";
import { accessBlockReason, collectCategoryGridLinks } from "./access";
import {
  addObservation,
  boundedSampleStop,
  categoryScopeId,
  emptyCollection,
  finishCollection,
  hasExtractableProduct,
  normalizeStore,
  productScopeId,
  SAMPLE_FAMILY_TARGET,
  saveCollection,
  STORAGE_KEY,
  toObservation,
  type CompanionExport,
  type CompanionRequest,
  type CompanionResult,
  type CompanionStore,
  type InspectResult,
} from "./model";
import { readSfraPatternLabels } from "./patternLabels";
import { COMPANION_VERSION } from "./commandProtocol";
import { confirmCompanionFinish } from "./finalization";
import { COMPANION_SEQUENTIAL_CONTRACT } from "./interaction";
import { detectSfraRetailer, supportedRetailerLabelList } from "./retailers";
import {
  ACQUISITION_TIMEOUTS_MS,
  AcquisitionRequestError,
  isAcquisitionRequestError,
  readRetailerDocument,
  timeoutWithinDeadline,
} from "./requestBounds";
import {
  diagnosticStorageKey,
  mergeDiagnostic,
  parseSupervision,
  SUPERVISION_STORAGE_KEY,
  TERMINAL_WATCH_KEY,
  type DiagnosticPatch,
  type SupervisionRecord,
} from "./supervision";

const MARKER = "__ATHENA_MONITOR_COMPANION__";

let activeCollection: { jobId: string; sourceId: string; generation: number } | null = null;
let sessionHalted = false;
let activePageAbort: AbortController | null = null;

function haltLocalSession(): void {
  sessionHalted = true;
  activePageAbort?.abort();
  activeCollection = null;
}

type CompanionChrome = {
  runtime: {
    onMessage: {
      addListener: (
        listener: (
          message: unknown,
          sender: unknown,
          sendResponse: (response: unknown) => void,
        ) => boolean | void,
      ) => void;
    };
  };
  storage: {
    local: {
      get: (keys: string) => Promise<Record<string, unknown>>;
      set: (items: Record<string, unknown>) => Promise<void>;
    };
  };
};

function extensionChrome(): CompanionChrome {
  return (globalThis as unknown as { chrome: CompanionChrome }).chrome;
}

const COLLECTOR_SESSION_KEY = "athenaCollectorSession";
const COLLECTOR_SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,80}$/;

async function collectorSessionId(): Promise<string> {
  const chrome = extensionChrome();
  const stored = await chrome.storage.local.get(COLLECTOR_SESSION_KEY);
  const current = stored[COLLECTOR_SESSION_KEY];
  if (typeof current === "string" && COLLECTOR_SESSION_ID.test(current)) return current;
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const session = `c${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
  await chrome.storage.local.set({ [COLLECTOR_SESSION_KEY]: session });
  return session;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function loadStore(): Promise<CompanionStore> {
  const stored = await extensionChrome().storage.local.get(STORAGE_KEY);
  return normalizeStore(stored[STORAGE_KEY], new Date().toISOString());
}

async function saveStore(store: CompanionStore): Promise<void> {
  await extensionChrome().storage.local.set({ [STORAGE_KEY]: store });
}

async function writeLive(progress: AssignmentProgress): Promise<void> {
  const key = assignmentStorageKey(progress.jobId, progress.sourceId);
  const stored = await extensionChrome().storage.local.get(key);
  const next = commitAssignmentProgress(stored[key], progress);
  if (!next) return;
  await extensionChrome().storage.local.set({ [key]: next });
}

let diagnosticChain: Promise<void> = Promise.resolve();

async function writeDiagnostic(patch: DiagnosticPatch): Promise<void> {
  const run = diagnosticChain.then(async () => {
    const key = diagnosticStorageKey(patch.jobId, patch.sourceId);
    const stored = await extensionChrome().storage.local.get(key);
    await extensionChrome().storage.local.set({ [key]: mergeDiagnostic(stored[key], patch) });
  });
  diagnosticChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function supervise(message: Record<string, unknown>): Promise<void> {
  const chromeApi = extensionChrome() as CompanionChrome & {
    runtime: { sendMessage: (message: unknown) => Promise<unknown> };
  };
  try {
    await chromeApi.runtime.sendMessage(message);
  } catch {
    // The document can disappear before the service worker answers. Storage already holds the record.
  }
}

function renderedHtml(): string {
  return document.documentElement?.outerHTML ?? "";
}

function inspectPage(): InspectResult {
  const url = location.href;
  let pageKind: InspectResult["pageKind"] = "home";
  try {
    pageKind = classifySfraEntryUrl(url);
  } catch {
    pageKind = "home";
  }
  const retailer = location.protocol === "https:" ? detectSfraRetailer(location.hostname) : null;
  const canonical = canonicalPublicUrl(url) ?? url;
  const sourceCategoryUrl = retailer && pageKind === "category" ? canonical : null;
  const scopeId = !retailer
    ? null
    : pageKind === "category"
      ? categoryScopeId(retailer.id, canonical)
      : pageKind === "product"
        ? productScopeId(retailer.id, canonical)
        : null;
  const blocked = accessBlockReason(200, renderedHtml());
  let unavailableReason: string | null = null;
  if (!retailer) {
    unavailableReason = `This companion only reads ${supportedRetailerLabelList()} pages you have open. Extraction is unavailable here.`;
  } else if (blocked) {
    unavailableReason = blocked;
  } else if (pageKind === "home") {
    unavailableReason = "Extraction is unavailable on this page. Open a product or category page.";
  }
  return {
    ok: true,
    retailer: retailer?.label ?? "No retailer",
    retailerId: retailer?.id ?? "",
    exportFilename: retailer?.exportFilename ?? "",
    scopeId,
    sourceCategoryUrl,
    pageKind,
    url,
    unavailableReason,
  };
}

function sameRetailerOrigin(finalUrl: string, pageUrl: string): boolean {
  let final: URL;
  let page: URL;
  try {
    final = new URL(finalUrl);
    page = new URL(pageUrl);
  } catch {
    return false;
  }
  const finalRetailer = detectSfraRetailer(final.hostname);
  const pageRetailer = detectSfraRetailer(page.hostname);
  return Boolean(
    finalRetailer &&
      pageRetailer &&
      finalRetailer.id === pageRetailer.id &&
      final.protocol === "https:" &&
      final.origin === page.origin,
  );
}

function readFamily(
  html: string,
  pageUrl: string,
): { ok: false; error: string } | { observation: ReturnType<typeof toObservation> } {
  if (html.length > MONITOR_LIMITS.maxHtmlBytes) {
    return { ok: false, error: "This page is too large to extract." };
  }
  const blocked = accessBlockReason(200, html);
  if (blocked) return { ok: false, error: blocked };
  let parsed: ReturnType<typeof parseSfraProduct>;
  try {
    parsed = parseSfraProduct(html, pageUrl, new Date().toISOString());
  } catch {
    return { ok: false, error: "Extraction is unavailable on this page." };
  }
  if (!hasExtractableProduct(parsed.family)) {
    return { ok: false, error: "Extraction is unavailable on this page." };
  }
  const observation = toObservation(parsed.family, readSfraPatternLabels(html));
  const variants = parseSfraSelectedColorVariants(html);
  if (variants.length > 0) observation.variants = variants;
  return { observation };
}

async function extractCurrent(): Promise<CompanionResult> {
  const page = inspectPage();
  if (page.unavailableReason && page.pageKind !== "product") {
    return { ok: false, error: page.unavailableReason };
  }
  if (page.pageKind !== "product" || !page.scopeId || !page.retailerId) {
    return { ok: false, error: "Open a product page. Extraction is unavailable on this page." };
  }
  if (page.unavailableReason) return { ok: false, error: page.unavailableReason };
  const read = readFamily(renderedHtml(), location.href);
  if ("ok" in read) return read;
  if (read.observation.retailer !== page.retailerId) {
    return { ok: false, error: "Extraction is unavailable on this page." };
  }
  const now = new Date().toISOString();
  let store = await loadStore();
  const current =
    store.collections[page.scopeId] ??
    emptyCollection(
      {
        retailer: page.retailerId,
        scopeId: page.scopeId,
        scopeKind: "product",
        sourceCategoryUrl: null,
        collectedAt: now,
        coverage: "single-product",
      },
      now,
    );
  const saved = finishCollection(addObservation(current, read.observation, now), {
    stoppedReason: null,
    collectedAt: now,
    exportedAt: now,
  });
  store = saveCollection(store, saved);
  await saveStore(store);
  const name = read.observation.productName ?? "This product";
  if (!read.observation.familyId) {
    return {
      ok: true,
      export: saved,
      message: `${name} was read. No reliable family identifier was found, so none was created.`,
    };
  }
  return {
    ok: true,
    export: saved,
    message: `Saved ${name}. ${read.observation.distinctColorOrPatternCount} colors or patterns.`,
  };
}

type ReadOutcome =
  | { kind: "stop"; message: string }
  | { kind: "skip"; message: string }
  | { kind: "observation"; observation: ReturnType<typeof toObservation> };

async function readProductPage(url: string, pageUrl: string): Promise<ReadOutcome> {
  if (isHardDeniedUrl(url) || !sameRetailerOrigin(url, pageUrl)) {
    return { kind: "stop", message: "A product link points at a disallowed address. Collection stopped." };
  }
  let response: { status: number; html: string; url: string };
  try {
    response = await readRetailerDocument({
      url,
      timeoutMs: ACQUISITION_TIMEOUTS_MS.product,
      init: { credentials: "same-origin" },
    });
  } catch (error) {
    if (isAcquisitionRequestError(error) && error.kind === "timeout") {
      return { kind: "skip", message: "The product page did not respond in time." };
    }
    return { kind: "stop", message: "The product page could not be read. Collection stopped." };
  }
  const finalUrl = response.url || url;
  if (isHardDeniedUrl(finalUrl) || !sameRetailerOrigin(finalUrl, pageUrl)) {
    return {
      kind: "stop",
      message: "The page redirected away from a normal product page on this retailer. Collection stopped.",
    };
  }
  const statusBlocked = accessBlockReason(response.status, "");
  if (statusBlocked) return { kind: "stop", message: statusBlocked };
  const html = response.html;
  if (html.length > MONITOR_LIMITS.maxHtmlBytes) {
    return { kind: "skip", message: "The product page is too large to extract." };
  }
  const blocked = accessBlockReason(response.status, html);
  if (blocked) return { kind: "stop", message: blocked };
  if (response.status < 200 || response.status >= 300) {
    return { kind: "skip", message: `The product page returned HTTP ${response.status}.` };
  }
  const read = readFamily(html, finalUrl);
  if ("ok" in read) return { kind: "skip", message: read.error };
  return { kind: "observation", observation: read.observation };
}

async function collectSample(): Promise<CompanionResult> {
  const page = inspectPage();
  if (page.unavailableReason) return { ok: false, error: page.unavailableReason };
  if (page.pageKind !== "category" || !page.scopeId || !page.retailerId || !page.sourceCategoryUrl) {
    return { ok: false, error: "Open a category page to collect a sample." };
  }
  const links = collectCategoryGridLinks(renderedHtml(), location.href);
  if (!links.length) {
    return { ok: false, error: "No product links were found in this category grid." };
  }
  const now = new Date().toISOString();
  let store = await loadStore();
  let current =
    store.collections[page.scopeId] ??
    emptyCollection(
      {
        retailer: page.retailerId,
        scopeId: page.scopeId,
        scopeKind: "category",
        sourceCategoryUrl: page.sourceCategoryUrl,
        collectedAt: now,
        coverage: "partial-sample",
      },
      now,
    );
  current = {
    ...current,
    retailer: page.retailerId,
    sourceCategoryUrl: page.sourceCategoryUrl,
    coverage: "partial-sample",
    completeCategoryCoverage: false,
    errors: [],
    stoppedReason: "Reading category products…",
  };
  const known = new Set(
    [...current.families, ...current.withoutFamilyIdentity].map((item) => item.canonicalProductUrl),
  );
  const pending = links.filter((url) => !known.has(url));
  const persist = async (next: CompanionExport) => {
    current = next;
    store = saveCollection(store, current);
    await saveStore(store);
  };
  await persist(current);
  let reads = 0;
  let stoppedReason: string | null = null;
  const initial = boundedSampleStop({
    distinctFamilies: current.families.length,
    reads: 0,
    pendingRemaining: pending.length > 0,
    blockedMessage: null,
  });
  if (current.families.length >= SAMPLE_FAMILY_TARGET || pending.length === 0) {
    stoppedReason = initial.reason;
  }
  for (const url of pending) {
    if (stoppedReason) break;
    const decision = boundedSampleStop({
      distinctFamilies: current.families.length,
      reads,
      pendingRemaining: true,
      blockedMessage: null,
    });
    if (decision.stopped) {
      stoppedReason = decision.reason;
      break;
    }
    if (reads > 0) await delay(MONITOR_LIMITS.delayMs);
    reads += 1;
    await persist({
      ...current,
      stoppedReason: `Reading product ${reads} of ${Math.min(pending.length, MONITOR_LIMITS.maxRequests)}…`,
    });
    const outcome = await readProductPage(url, location.href);
    if (outcome.kind === "stop") {
      stoppedReason = outcome.message;
      await persist({
        ...current,
        errors: [...current.errors, { url, message: outcome.message }].slice(-50),
      });
      break;
    }
    if (outcome.kind === "skip") {
      await persist({
        ...current,
        errors: [...current.errors, { url, message: outcome.message }].slice(-50),
      });
      continue;
    }
    await persist(addObservation(current, outcome.observation, new Date().toISOString()));
  }
  if (!stoppedReason) {
    stoppedReason = boundedSampleStop({
      distinctFamilies: current.families.length,
      reads,
      pendingRemaining: false,
      blockedMessage: null,
    }).reason;
  }
  const finishedAt = new Date().toISOString();
  await persist(
    finishCollection(current, {
      stoppedReason,
      collectedAt: finishedAt,
      exportedAt: finishedAt,
    }),
  );
  return {
    ok: true,
    export: current,
    message: stoppedReason ?? "Collection stopped.",
  };
}

const SOURCE_HOST: Record<string, string> = {
  bonobo: "bonoboplanet.com",
  breal: "breal.net",
  "cache-cache": "cache-cache.fr",
};

async function extensionRequest(
  path: string,
  method: string,
  body?: unknown,
  timeoutMs: number = ACQUISITION_TIMEOUTS_MS.session,
): Promise<Record<string, unknown>> {
  const chromeApi = extensionChrome() as CompanionChrome & {
    runtime: { sendMessage: (message: unknown) => Promise<unknown> };
  };
  const attempts = method === "GET" ? 3 : 1;
  let last: Record<string, unknown> = { ok: false };
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await chromeApi.runtime.sendMessage({ type: "companion-api", path, method, body, timeoutMs });
      last = response && typeof response === "object" ? (response as Record<string, unknown>) : { ok: false };
    } catch (error) {
      last = { ok: false, error: { code: isAcquisitionRequestError(error) ? error.message : "REQUEST_NETWORK" } };
    }
    if (last.ok === true || method !== "GET" || attempt === attempts) return last;
    const code =
      last.error && typeof last.error === "object" && typeof (last.error as { code?: unknown }).code === "string"
        ? (last.error as { code: string }).code
        : "";
    if (code && code !== "REQUEST_FAILED" && code !== "REQUEST_TIMEOUT" && code !== "REQUEST_NETWORK") return last;
    await delay(150 * attempt);
  }
  return last;
}

async function discoverCategories(requestId = ""): Promise<Record<string, unknown>> {
  if (sessionHalted) return { ok: false, error: "EXECUTION_STOPPED", requestId, synchronized: false };
  if (activeCollection) return { ok: false, error: "COLLECTION_ACTIVE", requestId, synchronized: false };
  const page = inspectPage();
  if (!page.retailerId) return { ok: false, error: "NAVIGATION_REJECTED", requestId, synchronized: false };
  const assessment = assessCategoryDiscovery(renderedHtml(), location.href);
  if (assessment.outcome === "access_denied") {
    return { ok: false, error: "ACCESS_DENIED", requestId, synchronized: false, categoryCount: 0 };
  }
  if (assessment.outcome === "unconfirmed") {
    return { ok: false, error: "SYNC_UNCONFIRMED", requestId, synchronized: false, categoryCount: 0 };
  }
  if (assessment.outcome === "confirmed_empty") {
    return { ok: false, error: "NONE_FOUND", requestId, synchronized: false, categoryCount: 0, emptyConfirmed: true };
  }
  const categories = assessment.categories;
  const saved = await extensionRequest("/api/monitor/companion/categories", "POST", {
    websiteUrl: `${location.origin}/`,
    categories: categories.map((category) => ({ url: category.url, label: category.label })),
  });
  if (saved.ok !== true) return { ok: false, error: "SYNC_UNCONFIRMED", requestId, synchronized: false };
  return { ok: true, requestId, synchronized: true, categoryCount: categories.length };
}

async function finishAssigned(
  jobId: string,
  sourceId: string,
  outcome: string,
  categories: unknown,
): Promise<{
  error: string | null;
  serverStatus: string | null;
  nextUrl: string | null;
  nextRetailer: string | null;
  priorOutcome: PriorRetailerOutcome;
}> {
  const collectorSession = await collectorSessionId();
  const confirmation = await confirmCompanionFinish({
    send: () =>
      extensionRequest("/api/monitor/companion/finish", "POST", {
        jobId,
        sourceId,
        outcome,
        categories,
        contract: COMPANION_SEQUENTIAL_CONTRACT,
        collectorSession,
        extensionVersion: COMPANION_VERSION,
      }),
  });
  return {
    error: confirmation.error,
    serverStatus: confirmation.serverStatus,
    nextUrl: confirmation.nextUrl,
    nextRetailer: confirmation.nextRetailer,
    priorOutcome: confirmation.priorOutcome,
  };
}

async function markSupervisionPhase(
  jobId: string,
  sourceId: string,
  generation: number,
  phase: SupervisionRecord["phase"],
): Promise<void> {
  const stored = await extensionChrome().storage.local.get(SUPERVISION_STORAGE_KEY);
  const current = parseSupervision(stored[SUPERVISION_STORAGE_KEY]);
  if (!current || current.jobId !== jobId || current.sourceId !== sourceId || current.generation !== generation) return;
  const next = { ...current, phase, lastProgressAt: new Date().toISOString() };
  await extensionChrome().storage.local.set({ [SUPERVISION_STORAGE_KEY]: next });
  await supervise({ type: "supervise-phase", record: next });
}

async function collectAssigned(): Promise<CompanionResult> {
  const page = inspectPage();
  if (!page.retailerId) return { ok: false, error: page.unavailableReason ?? "Extraction is unavailable on this page." };
  const session = await extensionRequest("/api/monitor/companion/session", "GET");
  const assignment = session.assignment as
    | {
        jobId?: string;
        sourceId?: string;
        monitorId?: string;
        categoryUrls?: string[];
        cancellationRequested?: boolean;
        monitorName?: string;
        acceptedTotal?: number;
        retailerAccepted?: number;
        absoluteCapAt?: string;
        contract?: string;
      }
    | undefined;
  if (!assignment?.jobId || !assignment.sourceId || !Array.isArray(assignment.categoryUrls)) {
    return { ok: false, error: "Start an intelligence analysis in Athena, then collect from this retailer page." };
  }
  const jobId = assignment.jobId;
  const sourceId = assignment.sourceId;
  const absoluteCapAt = typeof assignment.absoluteCapAt === "string" ? assignment.absoluteCapAt : null;
  const monitorId = typeof assignment.monitorId === "string" ? assignment.monitorId : null;
  const serverTotal = typeof assignment.acceptedTotal === "number" ? assignment.acceptedTotal : 0;
  const serverRetailer = typeof assignment.retailerAccepted === "number" ? assignment.retailerAccepted : 0;
  const priorAccepted = Math.max(0, serverTotal - serverRetailer);
  const generation = Date.now();
  const monitorName = typeof assignment.monitorName === "string" ? assignment.monitorName : null;
  const publish = (input: {
    phase: AssignmentProgress["phase"];
    collected: number;
    serverStatus: string | null;
    nextUrl?: string | null;
    nextRetailer?: string | null;
    priorOutcome?: PriorRetailerOutcome;
  }) =>
    writeLive({
      jobId,
      sourceId,
      generation,
      phase: input.phase,
      collected: input.collected,
      executionCollected: priorAccepted + input.collected,
      serverStatus: input.serverStatus,
      nextUrl: input.nextUrl ?? null,
      nextRetailer: input.nextRetailer ?? null,
      priorOutcome: input.priorOutcome ?? null,
      monitorName,
    });
  if (assignment.cancellationRequested) {
    const finished = await finishAssigned(jobId, sourceId, "cancelled", []);
    await publish({
      phase: "settled",
      collected: serverRetailer,
      serverStatus: finished.serverStatus ?? "cancelled",
      priorOutcome: finished.priorOutcome,
    });
    return { ok: false, error: finished.error ?? "This analysis was cancelled." };
  }
  if (SOURCE_HOST[sourceId] !== page.retailerId) {
    return { ok: false, error: "Open the selected retailer category." };
  }
  const capMs = absoluteCapAt ? Date.parse(absoluteCapAt) : Number.POSITIVE_INFINITY;
  const deadlineAt = Math.min(Date.now() + COMPANION_COLLECTION_BOUNDS.maxDurationMs, Number.isFinite(capMs) ? capMs : Date.now() + COMPANION_COLLECTION_BOUNDS.maxDurationMs);
  const startedAt = new Date().toISOString();
  activeCollection = { jobId, sourceId, generation };
  const supervision: SupervisionRecord = {
    jobId,
    sourceId,
    monitorId,
    monitorName,
    tabId: 0,
    generation,
    contract: typeof assignment.contract === "string" ? assignment.contract : COMPANION_SEQUENTIAL_CONTRACT,
    startedAt,
    absoluteCapAt,
    lastProgressAt: startedAt,
    phase: "collecting",
    finishAttempts: 0,
  };
  await extensionChrome().storage.local.set({
    [SUPERVISION_STORAGE_KEY]: supervision,
    [TERMINAL_WATCH_KEY]: { jobId, monitorId, sourceId },
  });
  await writeDiagnostic({ jobId, sourceId, generation, startedAt, contextLost: false });
  await supervise({ type: "supervise-start", record: supervision });
  let batchNumber = 0;
  let listingPage = 0;
  let collected = serverRetailer;
  await publish({ phase: "collecting", collected, serverStatus: null });
  let result: Awaited<ReturnType<typeof runAssignedCollection>>;
  try {
    result = await runAssignedCollection({
    categoryUrls: assignment.categoryUrls,
    retailerId: page.retailerId,
    deadlineAt,
    popularityRule: popularityRuleForRetailerHost(page.retailerId),
    onDiagnostic: (event) => {
      if (event.kind === "listing") listingPage += 1;
      const patch: Parameters<typeof writeDiagnostic>[0] = { jobId, sourceId, generation, listingPage };
      if (event.kind === "listing" && event.url) patch.categoryUrl = event.url;
      if (event.kind === "product" && event.url) patch.lastProductUrl = event.url;
      if (event.kind === "request-timeout") patch.requestTimeout = event.url ?? event.message ?? "timeout";
      if (event.kind === "extraction-failure") patch.extractionFailure = event.message ?? null;
      void writeDiagnostic(patch);
      void supervise({
        type: "supervise-progress",
        jobId,
        sourceId,
        generation,
        at: new Date().toISOString(),
      });
    },
    fetchPage: async (url, control) => {
      if (sessionHalted) throw new AcquisitionRequestError("timeout");
      const timeoutMs = control?.timeoutMs && control.timeoutMs > 0
        ? control.timeoutMs
        : timeoutWithinDeadline(ACQUISITION_TIMEOUTS_MS.product, deadlineAt, Date.now());
      const linked = new AbortController();
      activePageAbort = linked;
      const onParent = () => linked.abort();
      control?.signal?.addEventListener("abort", onParent);
      try {
        const document = await readRetailerDocument({
          url,
          timeoutMs,
          init: { credentials: "include", redirect: "follow", signal: linked.signal },
        });
        return { status: document.status, html: document.html.slice(0, MONITOR_LIMITS.maxHtmlBytes), url: document.url };
      } finally {
        control?.signal?.removeEventListener("abort", onParent);
        if (activePageAbort === linked) activePageAbort = null;
      }
    },
    readProduct: (html, url) => {
      const read = readFamily(html, url);
      if ("ok" in read) {
        if (/denying access|challenge|HTTP /.test(read.error)) return { blocked: read.error };
        return { error: read.error };
      }
      if (read.observation.retailer !== page.retailerId) return { error: "Retailer isolation stopped this product." };
      return { observation: read.observation };
    },
    submitBatch: async (families, categoryUrl) => {
      batchNumber += 1;
      const nonce = Math.random().toString(36).slice(2, 10);
      const batchId = `b${batchNumber}-${nonce}`;
      const collectorSession = await collectorSessionId();
      const payload = {
        jobId,
        batchId,
        collectorSession,
        extensionVersion: COMPANION_VERSION,
        contract: supervision.contract ?? COMPANION_SEQUENTIAL_CONTRACT,
        observations: families.map((family) => ({
          sourceId,
          familyId: family.familyId,
          productUrl: family.canonicalProductUrl,
          categoryUrl,
          productName: family.productName,
          category: family.category,
          priceAmount: family.price == null ? null : family.price.toFixed(2),
          currency: family.currency,
          colorPatternIds: family.colorIdentifiers.filter((id): id is string => typeof id === "string" && id.length > 0),
          colorPatternNames: family.colorNames,
          sizes: family.sizeOptions,
          lengths: family.lengthOptions,
          imageUrl: family.imageUrl,
          observedAt: family.observedAt,
          ...(family.variants && family.variants.length > 0 ? { variants: family.variants } : {}),
          ...(family.popularity ? { popularity: family.popularity } : {}),
        })),
      };
      let response: Record<string, unknown> = { ok: false };
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        const timeoutMs = timeoutWithinDeadline(ACQUISITION_TIMEOUTS_MS.batch, deadlineAt, Date.now());
        response = await extensionRequest("/api/monitor/companion/observations", "POST", payload, timeoutMs);
        if (response.ok === true) break;
        const code =
          response.error && typeof response.error === "object" && typeof (response.error as { code?: unknown }).code === "string"
            ? (response.error as { code: string }).code
            : "";
        const retryable = !code || code === "REQUEST_FAILED" || code === "REQUEST_TIMEOUT" || code === "REQUEST_NETWORK";
        if (!retryable || attempt === 3) break;
        await delay(200 * attempt);
      }
      if (response.ok !== true) {
        throw new Error("Athena rejected the observation batch.");
      }
      const ingestion = response.ingestion;
      const duplicate = Boolean(ingestion && typeof ingestion === "object" && (ingestion as { duplicate?: unknown }).duplicate === true);
      const inserted =
        ingestion && typeof ingestion === "object" && typeof (ingestion as { inserted?: unknown }).inserted === "number"
          ? (ingestion as { inserted: number }).inserted
          : families.length;
      if (!duplicate) collected += inserted;
      await writeDiagnostic({ jobId, sourceId, generation, lastAcceptedBatchId: batchId });
      await publish({ phase: "collecting", collected, serverStatus: null });
    },
    shouldStop: async () => {
      if (sessionHalted) return "cancel";
      const next = await extensionRequest("/api/monitor/companion/session", "GET");
      const current = next.assignment as { cancellationRequested?: boolean } | undefined;
      return current?.cancellationRequested ? "cancel" : "continue";
    },
  });
  } catch (error) {
    await markSupervisionPhase(jobId, sourceId, generation, "finalizing");
    await publish({ phase: "finalizing", collected, serverStatus: null });
    const finished = await finishAssigned(jobId, sourceId, "interrupted", []);
    await writeDiagnostic({
      jobId,
      sourceId,
      generation,
      stopReason: "interrupted",
      finalizationAttempted: true,
      finalizationStatus: finished.serverStatus,
      retailerTransition: finished.nextRetailer,
    });
    await markSupervisionPhase(jobId, sourceId, generation, "settled");
    await supervise({ type: "collection-settled", jobId, sourceId, generation });
    await publish({
      phase: "settled",
      collected,
      serverStatus: finished.serverStatus ?? "failed",
      nextUrl: finished.nextUrl,
      nextRetailer: finished.nextRetailer,
      priorOutcome: finished.priorOutcome,
    });
    if (activeCollection?.generation === generation) activeCollection = null;
    return {
      ok: false,
      error: finished.error ?? (error instanceof Error ? error.message : "Athena rejected the observation batch."),
    };
  }
  const accepted = Math.max(collected, serverRetailer + result.families.length);
  const categoryEvidence = result.categories.map((report) => ({
    categoryUrl: report.categoryUrl,
    categoryId: report.categoryId,
    pagesRead: report.pagesRead,
    declaredListingCount: report.declaredListingCount,
    enumeratedProductLinks: report.enumeratedProductLinks,
    uniqueFamilies: report.uniqueFamilies,
    naturalEnd: report.naturalEnd,
    naturalEndEvidence: report.naturalEndEvidence,
    paginationTermination: report.paginationTermination,
    safetyBound: report.safetyBoundHit,
    accessDenied: report.accessDenied,
    extractionFailures: report.extractionFailures,
    requestTimeouts: report.requestTimeouts,
    collectorStopReason: report.collectorStopReason,
    submittedFinishOutcome: result.stop,
    serverConfirmedOutcome: null,
  }));
  await writeDiagnostic({
    jobId,
    sourceId,
    generation,
    categoryUrl: result.categories.at(-1)?.categoryUrl,
    categories: categoryEvidence,
  });
  await markSupervisionPhase(jobId, sourceId, generation, "finalizing");
  await publish({ phase: "finalizing", collected: accepted, serverStatus: null });
  const finished = await finishAssigned(
    jobId,
    sourceId,
    result.stop,
    result.categories.map((report) => ({
      categoryUrl: report.categoryUrl,
      pagesRead: report.pagesRead,
      naturalEnd: report.naturalEnd,
      safetyBoundHit: report.safetyBoundHit,
      accessDenied: report.accessDenied,
      reason: report.coverageReason,
      declaredListingCount: report.declaredListingCount,
      enumeratedProductLinks: report.enumeratedProductLinks,
    })),
  );
  await writeDiagnostic({
    jobId,
    sourceId,
    generation,
    stopReason: result.stop,
    finalizationAttempted: true,
    finalizationStatus: finished.serverStatus,
    retailerTransition: finished.nextRetailer,
    categories: categoryEvidence.map((report) => ({
      categoryUrl: report.categoryUrl,
      serverConfirmedOutcome: finished.serverStatus,
    })),
  });
  await markSupervisionPhase(jobId, sourceId, generation, "settled");
  await supervise({ type: "collection-settled", jobId, sourceId, generation });
  if (finished.error) {
    if (activeCollection?.generation === generation) activeCollection = null;
    await publish({
      phase: "settled",
      collected: accepted,
      serverStatus: finished.serverStatus ?? "failed",
      nextUrl: null,
      nextRetailer: null,
      priorOutcome: finished.priorOutcome,
    });
    return { ok: false, error: finished.error };
  }
  const serverStatus = finished.serverStatus;
  if (activeCollection?.generation === generation) activeCollection = null;
  await publish({
    phase: "settled",
    collected: accepted,
    serverStatus,
    nextUrl: finished.nextUrl,
    nextRetailer: finished.nextRetailer,
    priorOutcome: finished.priorOutcome,
  });
  const now = new Date().toISOString();
  return {
    ok: true,
    export: {
      prototype: "athena-monitor-chrome-companion",
      retailer: page.retailerId,
      scopeId: page.scopeId ?? `category:${page.retailerId}:assigned`,
      scopeKind: "category",
      sourceCategoryUrl: assignment.categoryUrls[0] ?? null,
      collectedAt: now,
      coverage: result.completeCategoryCoverage ? "completed-category" : result.stop === "cancelled" || result.stop === "interrupted" ? "interrupted" : "partial-sample",
      completeCategoryCoverage: result.completeCategoryCoverage,
      sampleFamilyTarget: result.families.length,
      counters: {
        distinctFamilies: result.families.length,
        unidentified: 0,
        errors: result.errors.length,
        sampleFamilyTarget: result.families.length,
      },
      exportedAt: now,
      stoppedReason: result.stop,
      errors: result.errors,
      families: result.families,
      withoutFamilyIdentity: [],
      duplicatesRemoved: 0,
    },
    message: serverStatus === "completed" ? "completed" : serverStatus === "partial" ? "partial" : "settled",
    serverStatus,
    collected: result.families.length,
  };
}

function install(): void {
  const root = globalThis as typeof globalThis & { [MARKER]?: boolean };
  if (root[MARKER]) return;
  root[MARKER] = true;
  let busy = false;
  extensionChrome().runtime.onMessage.addListener((message, _sender, sendResponse) => {
    const request = message as CompanionRequest | { type?: string; jobId?: string; sourceId?: string; generation?: number };
    if (request?.type === "halt-collection") {
      haltLocalSession();
      sendResponse({ ok: true, halted: true });
      return false;
    }
    if (request?.type === "collection-ping") {
      const alive = Boolean(
        activeCollection &&
          activeCollection.jobId === request.jobId &&
          activeCollection.sourceId === request.sourceId &&
          activeCollection.generation === request.generation,
      );
      sendResponse({
        alive,
        jobId: activeCollection?.jobId ?? null,
        sourceId: activeCollection?.sourceId ?? null,
        generation: activeCollection?.generation ?? null,
      });
      return false;
    }
    void (async () => {
      if (request?.type === "inspect") {
        sendResponse(inspectPage());
        return;
      }
      if (request?.type === "discover-categories") {
        const requestId = "requestId" in request && typeof request.requestId === "string" ? request.requestId : "";
        sendResponse(await discoverCategories(requestId));
        return;
      }
      if (busy) {
        sendResponse({ ok: false, error: "Wait for the current extraction to finish." });
        return;
      }
      busy = true;
      try {
        if (process.env.COMPANION_DISTRIBUTION !== "commercial" && request?.type === "extract-current") {
          sendResponse(await extractCurrent());
        } else if (process.env.COMPANION_DISTRIBUTION !== "commercial" && request?.type === "collect-sample") {
          sendResponse(await collectSample());
        } else if (request?.type === "collect-assigned") sendResponse(await collectAssigned());
        else sendResponse({ ok: false, error: "Extraction is unavailable on this page." });
      } catch {
        sendResponse({ ok: false, error: "Extraction is unavailable on this page." });
      } finally {
        busy = false;
      }
    })();
    return true;
  });
}

install();
