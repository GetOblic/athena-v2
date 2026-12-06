import { parseSfraProduct } from "../../adapters/sfra";
import { runAssignedCollection } from "./assignedCollection";
import { discoverSupportedCategoryLinks } from "./collectionPlan";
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
  PROGRESS_KEY,
  STORAGE_KEY,
  toObservation,
  type CompanionLiveProgress,
  type CompanionExport,
  type CompanionRequest,
  type CompanionResult,
  type CompanionStore,
  type InspectResult,
} from "./model";
import { readSfraPatternLabels } from "./patternLabels";
import { confirmCompanionFinish } from "./finalization";
import { detectSfraRetailer, supportedRetailerLabelList } from "./retailers";

const MARKER = "__ATHENA_MONITOR_COMPANION__";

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

async function writeLive(progress: CompanionLiveProgress): Promise<void> {
  await extensionChrome().storage.local.set({ [PROGRESS_KEY]: progress });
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
  return { observation: toObservation(parsed.family, readSfraPatternLabels(html)) };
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
  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      credentials: "same-origin",
      redirect: "follow",
      cache: "no-store",
    });
  } catch {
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
  const declaredLength = Number(response.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > MONITOR_LIMITS.maxHtmlBytes) {
    return { kind: "skip", message: "The product page is too large to extract." };
  }
  const html = await response.text();
  if (html.length > MONITOR_LIMITS.maxHtmlBytes) {
    return { kind: "skip", message: "The product page is too large to extract." };
  }
  const blocked = accessBlockReason(response.status, html);
  if (blocked) return { kind: "stop", message: blocked };
  if (!response.ok) {
    return { kind: "skip", message: `The product page returned HTTP ${response.status}.` };
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType && !/html|xml/i.test(contentType)) {
    return { kind: "skip", message: "The product page did not return HTML." };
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

async function extensionRequest(path: string, method: string, body?: unknown): Promise<Record<string, unknown>> {
  const chromeApi = extensionChrome() as CompanionChrome & {
    runtime: { sendMessage: (message: unknown) => Promise<unknown> };
  };
  const response = await chromeApi.runtime.sendMessage({ type: "companion-api", path, method, body });
  return response && typeof response === "object" ? (response as Record<string, unknown>) : { ok: false };
}

async function discoverCategories(): Promise<{ ok: true; categories: ReturnType<typeof discoverSupportedCategoryLinks> } | { ok: false; error: string }> {
  const page = inspectPage();
  if (!page.retailerId) return { ok: false, error: page.unavailableReason ?? "Extraction is unavailable on this page." };
  const blocked = accessBlockReason(200, renderedHtml());
  if (blocked) return { ok: false, error: blocked };
  const categories = discoverSupportedCategoryLinks(renderedHtml(), location.href);
  const websiteUrl = `${location.origin}/`;
  await extensionRequest("/api/monitor/companion/categories", "POST", {
    websiteUrl,
    categories: categories.map((category) => ({ url: category.url, label: category.label })),
  });
  return { ok: true, categories };
}

async function finishAssigned(jobId: string, outcome: string, categories: unknown): Promise<{ error: string | null; serverStatus: string | null }> {
  const confirmation = await confirmCompanionFinish({
    send: () =>
      extensionRequest("/api/monitor/companion/finish", "POST", {
        jobId,
        outcome,
        categories,
      }),
  });
  return { error: confirmation.error, serverStatus: confirmation.serverStatus };
}

async function collectAssigned(): Promise<CompanionResult> {
  const page = inspectPage();
  if (!page.retailerId) return { ok: false, error: page.unavailableReason ?? "Extraction is unavailable on this page." };
  const session = await extensionRequest("/api/monitor/companion/session", "GET");
  const assignment = session.assignment as
    | { jobId?: string; sourceId?: string; categoryUrls?: string[]; cancellationRequested?: boolean }
    | undefined;
  if (!assignment?.jobId || !assignment.sourceId || !Array.isArray(assignment.categoryUrls)) {
    return { ok: false, error: "Start an intelligence analysis in Athena, then collect from this retailer page." };
  }
  if (SOURCE_HOST[assignment.sourceId] !== page.retailerId) {
    return { ok: false, error: "Open the selected retailer category." };
  }
  let batchNumber = 0;
  let collected = 0;
  await writeLive({ phase: "collecting", collected: 0, serverStatus: null });
  let result: Awaited<ReturnType<typeof runAssignedCollection>>;
  try {
    result = await runAssignedCollection({
    categoryUrls: assignment.categoryUrls,
    retailerId: page.retailerId,
    fetchPage: async (url) => {
      const response = await fetch(url, { credentials: "include", redirect: "follow" });
      const html = await response.text();
      return { status: response.status, html: html.slice(0, MONITOR_LIMITS.maxHtmlBytes), url: response.url || url };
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
      const response = await extensionRequest("/api/monitor/companion/observations", "POST", {
        jobId: assignment.jobId,
        batchId: `b${batchNumber}-${nonce}`,
        observations: families.map((family) => ({
          sourceId: assignment.sourceId,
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
        })),
      });
      if (response.ok !== true) {
        throw new Error("Athena rejected the observation batch.");
      }
      collected += families.length;
      await writeLive({ phase: "collecting", collected, serverStatus: null });
    },
    shouldStop: async () => {
      const next = await extensionRequest("/api/monitor/companion/session", "GET");
      const current = next.assignment as { cancellationRequested?: boolean } | undefined;
      return current?.cancellationRequested ? "cancel" : "continue";
    },
  });
  } catch (error) {
    await writeLive({ phase: "finalizing", collected, serverStatus: null });
    const finished = await finishAssigned(assignment.jobId, "interrupted", []);
    await writeLive({ phase: "settled", collected, serverStatus: finished.serverStatus ?? "failed" });
    return {
      ok: false,
      error: finished.error ?? (error instanceof Error ? error.message : "Athena rejected the observation batch."),
    };
  }
  await writeLive({ phase: "finalizing", collected: result.families.length, serverStatus: null });
  const finished = await finishAssigned(assignment.jobId, result.stop, result.categories);
  if (finished.error) {
    await writeLive({ phase: "settled", collected: result.families.length, serverStatus: finished.serverStatus ?? "failed" });
    return { ok: false, error: finished.error };
  }
  const serverStatus = finished.serverStatus;
  await writeLive({
    phase: "settled",
    collected: result.families.length,
    serverStatus,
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
    const request = message as CompanionRequest;
    void (async () => {
      if (request?.type === "inspect") {
        sendResponse(inspectPage());
        return;
      }
      if (request?.type === "discover-categories") {
        sendResponse(await discoverCategories());
        return;
      }
      if (busy) {
        sendResponse({ ok: false, error: "Wait for the current extraction to finish." });
        return;
      }
      busy = true;
      try {
        if (request?.type === "extract-current") sendResponse(await extractCurrent());
        else if (request?.type === "collect-sample") sendResponse(await collectSample());
        else if (request?.type === "collect-assigned") sendResponse(await collectAssigned());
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
