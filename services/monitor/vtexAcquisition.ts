/**
 * Shared VTEX Catalog Search acquisition.
 * Listing JSON supplies family and SKU evidence. Facets confirm category identity.
 * Ranking is not acquired. Pacing applies only to callers of this module.
 *
 * Diagnostic pagesRead is capped at 25 for coverage-schema compatibility.
 * That cap never controls pagination, completeness, or execution economics.
 * Actual listing request counts stay on the walk and on the economics ledger.
 */

import { classifyAcquisitionUrl, noteReusedAcquisitionEvidence } from "@/services/monitor/acquisitionEconomics";
import type { MonitorPageFetch } from "@/services/monitor/monitorAdapter";
import type {
  CategoryCoverageDiagnostic,
  CompletionClause,
  ListingEvidenceName,
} from "@/lib/monitor/coverageDiagnostic";
import {
  normalizeCategoryPath,
  vtexCategoryConfig,
  vtexCategoryPath,
  vtexFacetsMap,
  type VtexSourceConfig,
} from "@/services/monitor/vtexConfig";
import {
  attachVtexCurrency,
  parseVtexSearchProducts,
  parseVtexSegmentsCurrency,
  type VtexNormalizedProduct,
} from "@/services/monitor/vtexProduct";

export const VTEX_REQUEST_GAP_MS = 2000;
export const VTEX_MAX_RETRIES = 2;
export const VTEX_MAX_RETRY_AFTER_MS = 120_000;
export const VTEX_MAX_LISTING_PAGES = 40;
export const VTEX_SEARCH_INDEX_CEILING = 2500;
export const VTEX_DIAGNOSTIC_PAGES_READ_CAP = 25;

type HostPace = { tail: Promise<void>; lastAt: number };

const hostPace = new Map<string, HostPace>();

type ReusableVtexWalk = {
  identity: VtexCategoryIdentity;
  products: readonly VtexNormalizedProduct[];
  pagesRead: number;
  terminalPage: number | null;
  terminalPageSize: number | null;
  completion: VtexJsonCompletion;
};

const attemptedWalks = new Set<string>();
const reusableWalks = new Map<string, ReusableVtexWalk>();
let gapOverrideMs: number | null = null;
let segmentsCurrency: { executionBound: boolean; currency: string | null } | null = null;

export function setVtexRequestGapOverrideMs(ms: number | null): void {
  gapOverrideMs = ms;
}

function walkKey(sourceId: string, path: string): string {
  return `${sourceId}\u0000${path}`;
}

export function resetVtexCategoryWalks(): void {
  attemptedWalks.clear();
  reusableWalks.clear();
  segmentsCurrency = null;
}

export function resetVtexRequestPacing(): void {
  hostPace.clear();
  resetVtexCategoryWalks();
  gapOverrideMs = null;
}

export function vtexCategoryWalkAttempted(sourceId: string, path: string): boolean {
  return attemptedWalks.has(walkKey(sourceId, path));
}

export function reusableVtexCategoryWalk(sourceId: string, path: string): ReusableVtexWalk | null {
  return reusableWalks.get(walkKey(sourceId, path)) ?? null;
}

export function noteVtexCategoryWalk(input: {
  sourceId: string;
  path: string;
  complete: boolean;
  identity: VtexCategoryIdentity | null;
  products: readonly VtexNormalizedProduct[];
  pagesRead: number;
  terminalPage: number | null;
  terminalPageSize: number | null;
  completion: VtexJsonCompletion | null;
}): void {
  const key = walkKey(input.sourceId, input.path);
  attemptedWalks.add(key);
  if (!input.complete || !input.identity || input.completion !== "endpoint_exhausted") {
    reusableWalks.delete(key);
    return;
  }
  reusableWalks.set(key, {
    identity: input.identity,
    products: input.products,
    pagesRead: input.pagesRead,
    terminalPage: input.terminalPage,
    terminalPageSize: input.terminalPageSize,
    completion: input.completion,
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function hostOf(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function paceVtexFetch(
  fetchPage: MonitorPageFetch,
  options?: {
    gapMs?: number;
    maxRetries?: number;
    sleep?: (ms: number) => Promise<void>;
  },
): MonitorPageFetch {
  const gapMs = options?.gapMs ?? gapOverrideMs ?? VTEX_REQUEST_GAP_MS;
  const maxRetries = options?.maxRetries ?? VTEX_MAX_RETRIES;
  const sleep = options?.sleep ?? delay;
  return async (input) => {
    const host = hostOf(input.url);
    if (!host) return fetchPage(input);
    const state = hostPace.get(host) ?? { tail: Promise.resolve(), lastAt: 0 };
    const run = state.tail.then(async () => {
      let attempt = 0;
      while (true) {
        if (attempt === 0 && state.lastAt > 0 && gapMs > 0) {
          const wait = gapMs - (Date.now() - state.lastAt);
          if (wait > 0) await sleep(wait);
        }
        const result = await fetchPage({ ...input, retry: attempt > 0 ? true : undefined });
        state.lastAt = Date.now();
        const limited = !result.ok && (result.status === 429 || result.errorCode === "HTTP_429");
        if (!limited || attempt >= maxRetries) return result;
        const retryAfter = result.retryAfterSeconds;
        if (typeof retryAfter !== "number" || !Number.isFinite(retryAfter) || retryAfter < 0) return result;
        attempt += 1;
        await sleep(Math.min(Math.round(retryAfter * 1000), VTEX_MAX_RETRY_AFTER_MS));
      }
    });
    state.tail = run.then(
      () => undefined,
      () => undefined,
    );
    hostPace.set(host, state);
    return run;
  };
}

export type VtexCategoryIdentity = {
  categoryId: string;
  path: string;
  quantity: number | null;
};

export type VtexJsonCompletion = "endpoint_exhausted";

export type VtexJsonWalk = {
  complete: boolean;
  identity: VtexCategoryIdentity | null;
  products: VtexNormalizedProduct[];
  terminalPage: number | null;
  terminalPageSize: number | null;
  /** Actual listing pages read, including the empty successor. Not capped. */
  pagesRead: number;
  completion: VtexJsonCompletion | null;
  errorCode: string | null;
};

export type VtexCategoryAcquisition = {
  path: string | null;
  json: VtexJsonWalk;
  products: VtexNormalizedProduct[];
  currency: string | null;
};

type FetchResult = Awaited<ReturnType<MonitorPageFetch>>;

function emptyWalk(errorCode: string | null = null): VtexJsonWalk {
  return {
    complete: false,
    identity: null,
    products: [],
    terminalPage: null,
    terminalPageSize: null,
    pagesRead: 0,
    completion: null,
    errorCode,
  };
}

function successfulCatalogRead(result: FetchResult): boolean {
  return result.ok && (result.status === 200 || result.status === 206) && result.bodyText != null;
}

function listingUrl(config: VtexSourceConfig, path: string, from: number, to: number): string {
  const url = new URL(`/api/catalog_system/pub/products/search${path}`, config.storefrontOrigin);
  url.searchParams.set("_from", String(from));
  url.searchParams.set("_to", String(to));
  return url.toString();
}

function facetsUrl(config: VtexSourceConfig, path: string): string {
  const url = new URL(`/api/catalog_system/pub/facets/search${path}`, config.storefrontOrigin);
  url.searchParams.set("map", vtexFacetsMap(path));
  return url.toString();
}

function segmentsUrl(config: VtexSourceConfig): string {
  return `${config.storefrontOrigin}/api/segments`;
}

async function fetchText(input: {
  fetchPage: MonitorPageFetch;
  url: string;
  config: VtexSourceConfig;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<FetchResult> {
  return input.fetchPage({
    url: input.url,
    registrableDomain: input.config.registrableDomain,
    timeoutMs: input.timeoutMs,
    signal: input.signal,
    purpose: classifyAcquisitionUrl(input.url),
  });
}

type FacetNode = {
  Id?: unknown;
  Quantity?: unknown;
  Children?: unknown;
  Link?: unknown;
  LinkEncoded?: unknown;
};

function facetId(value: unknown): string | null {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return String(value);
  if (typeof value === "string" && /^[1-9]\d*$/.test(value.trim())) return value.trim();
  return null;
}

function facetQuantity(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

function facetLinkPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  let pathname = trimmed;
  try {
    if (/^https?:\/\//i.test(trimmed)) pathname = new URL(trimmed).pathname;
    else pathname = trimmed.split("#")[0]?.split("?")[0] ?? "";
  } catch {
    return null;
  }
  const normalized = normalizeCategoryPath(pathname);
  return normalized || null;
}

/** Node path from Link. Conflicting Link and LinkEncoded evidence is rejected. */
function facetNodePath(node: FacetNode): string | null {
  const link = facetLinkPath(node.Link);
  const encoded = facetLinkPath(node.LinkEncoded);
  if (link && encoded && link !== encoded) return null;
  return link ?? encoded;
}

function collectFacetNodes(nodes: unknown, collected: FacetNode[]): void {
  if (!Array.isArray(nodes)) return;
  for (const node of nodes) {
    if (!node || typeof node !== "object") continue;
    const record = node as FacetNode;
    collected.push(record);
    collectFacetNodes(record.Children, collected);
  }
}

export function parseVtexCategoryIdentity(
  body: string,
  expectedCategoryId: string,
  path: string,
): VtexCategoryIdentity | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const expectedPath = normalizeCategoryPath(path);
  if (!expectedPath || facetId(expectedCategoryId) !== expectedCategoryId) return null;
  const nodes: FacetNode[] = [];
  collectFacetNodes((parsed as { CategoriesTrees?: unknown }).CategoriesTrees, nodes);
  const idMatches = nodes.filter((node) => facetId(node.Id) === expectedCategoryId);
  const pathMatches = nodes.filter((node) => facetNodePath(node) === expectedPath);
  if (idMatches.length !== 1 || pathMatches.length !== 1) return null;
  const match = idMatches[0]!;
  if (match !== pathMatches[0]) return null;
  if (facetNodePath(match) !== expectedPath) return null;
  return {
    categoryId: expectedCategoryId,
    path,
    quantity: facetQuantity(match.Quantity),
  };
}

async function readIdentity(input: {
  fetchPage: MonitorPageFetch;
  config: VtexSourceConfig;
  path: string;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<{ identity: VtexCategoryIdentity | null; errorCode: string | null }> {
  const category = vtexCategoryConfig(input.config, input.path);
  if (!category) return { identity: null, errorCode: "INVALID_CATEGORY" };
  if (input.signal?.aborted) return { identity: null, errorCode: "ABORTED" };
  const page = await fetchText({ ...input, url: facetsUrl(input.config, input.path) });
  if (page.errorCode === "RESPONSE_TOO_LARGE") return { identity: null, errorCode: "RESPONSE_TOO_LARGE" };
  if (page.errorCode === "ABORTED" || input.signal?.aborted) return { identity: null, errorCode: "ABORTED" };
  if (!successfulCatalogRead(page) || !page.bodyText) {
    return { identity: null, errorCode: page.errorCode ?? "FETCH_FAILED" };
  }
  const identity = parseVtexCategoryIdentity(page.bodyText, category.categoryId, input.path);
  return identity ? { identity, errorCode: null } : { identity: null, errorCode: "CATEGORY_IDENTITY_UNCONFIRMED" };
}

export async function readVtexSegmentsCurrency(input: {
  fetchPage: MonitorPageFetch;
  config: VtexSourceConfig;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<string | null> {
  if (segmentsCurrency?.executionBound) return segmentsCurrency.currency;
  if (input.signal?.aborted) return null;
  const page = await fetchText({ ...input, url: segmentsUrl(input.config) });
  const currency = successfulCatalogRead(page) && page.bodyText ? parseVtexSegmentsCurrency(page.bodyText) : null;
  segmentsCurrency = { executionBound: true, currency };
  return currency;
}

function pageWindow(pageIndex: number, pageSize: number): { from: number; to: number } | null {
  const from = pageIndex * pageSize;
  const to = from + pageSize - 1;
  if (from > VTEX_SEARCH_INDEX_CEILING || to > VTEX_SEARCH_INDEX_CEILING) return null;
  return { from, to };
}

export async function walkVtexCategorySearch(input: {
  fetchPage: MonitorPageFetch;
  config: VtexSourceConfig;
  path: string;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<VtexJsonWalk> {
  const opened = await readIdentity(input);
  if (!opened.identity) return emptyWalk(opened.errorCode);

  const products: VtexNormalizedProduct[] = [];
  const seenIds = new Set<string>();
  const seenPages = new Set<string>();
  let pagesRead = 0;
  let terminalPage: number | null = null;
  let terminalPageSize: number | null = null;
  let previousShort = false;
  let pageIndex = 0;

  const stopped = (
    errorCode: string | null,
    complete: boolean,
    completion: VtexJsonCompletion | null,
  ): VtexJsonWalk => ({
    complete,
    identity: opened.identity,
    products,
    terminalPage,
    terminalPageSize,
    pagesRead,
    completion,
    errorCode,
  });

  const readListing = async (): Promise<
    | { ok: true; products: VtexNormalizedProduct[]; repeated: boolean }
    | { ok: false; errorCode: string }
  > => {
    if (input.signal?.aborted) return { ok: false, errorCode: "ABORTED" };
    const window = pageWindow(pageIndex, input.config.pageSize);
    if (!window) return { ok: false, errorCode: "LISTING_BOUND" };
    const page = await fetchText({
      ...input,
      url: listingUrl(input.config, input.path, window.from, window.to),
    });
    if (page.errorCode === "RESPONSE_TOO_LARGE") return { ok: false, errorCode: "RESPONSE_TOO_LARGE" };
    if (page.errorCode === "ABORTED" || input.signal?.aborted) return { ok: false, errorCode: "ABORTED" };
    if (!successfulCatalogRead(page) || page.bodyText == null) {
      return { ok: false, errorCode: page.errorCode ?? "FETCH_FAILED" };
    }
    const parsed = parseVtexSearchProducts(page.bodyText, input.config);
    if (!parsed) return { ok: false, errorCode: "LISTING_UNREADABLE" };
    pagesRead += 1;
    return { ok: true, products: parsed.products, repeated: parsed.repeated };
  };

  // Forty listing pages plus one explicit empty successor. The VTEX 2500 ceiling is not completion.
  const maxReads = VTEX_MAX_LISTING_PAGES + 1;
  while (pagesRead < maxReads) {
    const listing = await readListing();
    if (!listing.ok) return stopped(listing.errorCode, false, null);
    if (listing.repeated) return stopped("REPEATED_PAGE", false, null);
    if (listing.products.length > input.config.pageSize) return stopped("PAGE_LIMIT_IGNORED", false, null);

    const fingerprint = listing.products
      .map((product) => product.productId)
      .sort()
      .join("\u0000");
    if (listing.products.length > 0 && seenPages.has(fingerprint)) return stopped("REPEATED_PAGE", false, null);
    if (listing.products.some((product) => seenIds.has(product.productId))) {
      return stopped("REPEATED_PAGE", false, null);
    }

    if (previousShort) {
      if (listing.products.length === 0) {
        if (products.length === 0 && opened.identity.quantity != null && opened.identity.quantity > 0) {
          return stopped("METADATA_DISCREPANCY", false, null);
        }
        return stopped(null, true, "endpoint_exhausted");
      }
      return stopped("UNEXPLAINED_GAP", false, null);
    }

    if (listing.products.length === 0) {
      if (products.length === 0 && opened.identity.quantity != null && opened.identity.quantity > 0) {
        return stopped("METADATA_DISCREPANCY", false, null);
      }
      if (products.length === 0) {
        previousShort = true;
        pageIndex += 1;
        continue;
      }
      return stopped(null, true, "endpoint_exhausted");
    }

    if (fingerprint) seenPages.add(fingerprint);
    for (const product of listing.products) {
      seenIds.add(product.productId);
      products.push(product);
    }
    terminalPage = pageIndex + 1;
    terminalPageSize = listing.products.length;
    previousShort = listing.products.length < input.config.pageSize;
    pageIndex += 1;
  }
  return stopped("LISTING_BOUND", false, null);
}

function popularityRejected(): CategoryCoverageDiagnostic["popularity"] {
  return {
    sortDiscovered: false,
    sortConfirmed: false,
    attempted: false,
    pagesRead: 0,
    declaredDenominator: null,
    enumeratedDenominator: 0,
    terminalReason: "not_provided",
    ranking: "rejected",
  };
}

/**
 * Compact VTEX acquisition facts. No HTML and no product payloads.
 * pagesRead is truncated at 25 for diagnostic compatibility only.
 */
export function vtexCoverageDiagnostic(input: {
  categoryUrl: string;
  acquisition: VtexCategoryAcquisition;
}): CategoryCoverageDiagnostic {
  const json = input.acquisition.json;
  const declared = json.identity?.quantity ?? null;
  const enumerated = json.products.length;
  const exhausted = json.complete && json.completion === "endpoint_exhausted";
  const clause: CompletionClause = exhausted ? "endpoint_exhausted" : "unresolved";
  const termination: ListingEvidenceName = exhausted ? "endpoint_exhausted" : "unresolved";
  const actualPagesRead = Math.max(json.pagesRead, 0);
  return {
    categoryUrl: input.categoryUrl,
    reason: exhausted ? "natural_end" : "unconfirmed",
    pagesRead: Math.min(actualPagesRead, VTEX_DIAGNOSTIC_PAGES_READ_CAP),
    declaredListingCount: declared,
    enumeratedProductLinks: enumerated,
    completion: {
      clause,
      expectedFinalCount: null,
      actualFinalCount: json.terminalPageSize,
      declaredTotal: declared,
      uniqueIdentities: enumerated,
      identity: "product_link",
      termination,
      terminalPage: json.terminalPage,
      observedPageSize: json.terminalPageSize,
    },
    popularity: popularityRejected(),
    reconciliation: {
      matchedProductCount: enumerated,
      jsonOnlyCount: 0,
      storefrontOnlyCount: 0,
    },
  };
}

export async function acquireVtexCategory(input: {
  config: VtexSourceConfig;
  categoryUrl: string;
  fetchPage: MonitorPageFetch;
  timeoutMs: number;
  signal?: AbortSignal;
  requestGapMs?: number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<VtexCategoryAcquisition> {
  const path = vtexCategoryPath(input.categoryUrl, input.config);
  const fetchPage = paceVtexFetch(input.fetchPage, {
    gapMs: input.requestGapMs ?? VTEX_REQUEST_GAP_MS,
    sleep: input.sleep,
  });
  if (!path) {
    return { path: null, json: emptyWalk("INVALID_CATEGORY"), products: [], currency: null };
  }
  const remembered = reusableVtexCategoryWalk(input.config.sourceId, path);
  const json = remembered
    ? {
        complete: true,
        identity: remembered.identity,
        products: remembered.products.map((product) => ({ ...product })),
        terminalPage: remembered.terminalPage,
        terminalPageSize: remembered.terminalPageSize,
        pagesRead: remembered.pagesRead,
        completion: remembered.completion,
        errorCode: null,
      }
    : await walkVtexCategorySearch({
        fetchPage,
        config: input.config,
        path,
        timeoutMs: input.timeoutMs,
        signal: input.signal,
      });
  if (remembered) noteReusedAcquisitionEvidence(remembered.products.length);
  else {
    noteVtexCategoryWalk({
      sourceId: input.config.sourceId,
      path,
      complete: json.complete,
      identity: json.identity,
      products: json.products,
      pagesRead: json.pagesRead,
      terminalPage: json.terminalPage,
      terminalPageSize: json.terminalPageSize,
      completion: json.completion,
    });
  }
  const currency = json.identity
    ? await readVtexSegmentsCurrency({
        fetchPage,
        config: input.config,
        timeoutMs: input.timeoutMs,
        signal: input.signal,
      })
    : null;
  const products = attachVtexCurrency(json.products, currency);
  return {
    path,
    json: { ...json, products },
    products,
    currency,
  };
}
