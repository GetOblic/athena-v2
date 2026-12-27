/**
 * Shared Shopify collection acquisition.
 * JSON pages supply variant evidence. The product-grid section supplies best-selling order.
 * Pamela Scott is a configuration of this path, not a separate engine.
 * Pacing applies only to callers of this module.
 */

import * as cheerio from "cheerio";

import { classifyAcquisitionUrl, noteReusedAcquisitionEvidence } from "@/services/monitor/acquisitionEconomics";
import type { MonitorPageFetch } from "@/services/monitor/monitorAdapter";
import type { ShopifySourceConfig } from "@/services/monitor/shopifyConfig";
import {
  shopifyCollectionCountAuthority,
  shopifyCollectionHandle,
  shopifyConfigFor,
  shopifyConfigForDomain,
  shopifyRankingAcquisition,
} from "@/services/monitor/shopifyConfig";
import {
  parseShopifyCollectionProducts,
  type ShopifyNormalizedProduct,
} from "@/services/monitor/shopifyProduct";
import type {
  CategoryCoverageDiagnostic,
  CompletionClause,
  ListingEvidenceName,
  PopularityTerminalReason,
} from "@/lib/monitor/coverageDiagnostic";
import type { PopularityWalkCards } from "@/services/monitor/wsi/weeklyIndicator";

export const SHOPIFY_JSON_PAGE_LIMITS = [50, 25, 10] as const;
export const SHOPIFY_REQUEST_GAP_MS = 2000;
export const SHOPIFY_MAX_RETRIES = 2;
export const SHOPIFY_MAX_RETRY_AFTER_MS = 120_000;
const MAX_COLLECTION_PAGES = 160;
const BEST_SELLING = "best-selling";

type HostPace = { tail: Promise<void>; lastAt: number };

const hostPace = new Map<string, HostPace>();

type ReusableShopifyWalk = {
  identity: ShopifyCollectionIdentity;
  products: readonly ShopifyNormalizedProduct[];
  pagesRead: number;
  terminalPage: number | null;
  terminalPageSize: number | null;
  completion: ShopifyJsonCompletion;
};

const attemptedWalks = new Set<string>();
const reusableWalks = new Map<string, ReusableShopifyWalk>();
/** Test-only. Production leaves this null and uses SHOPIFY_REQUEST_GAP_MS. */
let gapOverrideMs: number | null = null;

export function setShopifyRequestGapOverrideMs(ms: number | null): void {
  gapOverrideMs = ms;
}

function walkKey(sourceId: string, handle: string): string {
  return `${sourceId}\u0000${handle}`;
}

export function resetShopifyCollectionWalks(): void {
  attemptedWalks.clear();
  reusableWalks.clear();
}

export function resetShopifyRequestPacing(): void {
  hostPace.clear();
  resetShopifyCollectionWalks();
  gapOverrideMs = null;
}

/** A walk already performed in this process. Recovery does not repeat it. */
export function shopifyCollectionWalkAttempted(sourceId: string, handle: string): boolean {
  return attemptedWalks.has(walkKey(sourceId, handle));
}

/**
 * Complete collection JSON from this execution.
 * The same handle, identity, and product count are required.
 * Popularity is not stored here and is never replaced by this record.
 */
export function reusableShopifyCollectionWalk(sourceId: string, handle: string): ReusableShopifyWalk | null {
  return reusableWalks.get(walkKey(sourceId, handle)) ?? null;
}

export function noteShopifyCollectionWalk(input: {
  sourceId: string;
  handle: string;
  complete: boolean;
  identity: ShopifyCollectionIdentity | null;
  products: readonly ShopifyNormalizedProduct[];
  pagesRead: number;
  terminalPage: number | null;
  terminalPageSize: number | null;
  completion: ShopifyJsonCompletion | null;
}): void {
  const key = walkKey(input.sourceId, input.handle);
  attemptedWalks.add(key);
  const config = shopifyConfigFor(input.sourceId);
  const countAuthority = config ? shopifyCollectionCountAuthority(config) : "declared_count";
  const countMatches = input.identity != null && input.products.length === input.identity.productsCount;
  const exhaustionEstablished = input.completion === "endpoint_exhausted";
  if (
    !input.complete ||
    !input.identity ||
    !input.completion ||
    (countAuthority === "declared_count" && !countMatches) ||
    (countAuthority === "diagnostic_only" && !exhaustionEstablished)
  ) {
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

/**
 * One request at a time for a retailer host.
 * Waits about two seconds between requests, honors Retry-After, and stops after the retry budget.
 */
export function paceShopifyFetch(
  fetchPage: MonitorPageFetch,
  options?: {
    gapMs?: number;
    maxRetries?: number;
    sleep?: (ms: number) => Promise<void>;
  },
): MonitorPageFetch {
  const gapMs = options?.gapMs ?? gapOverrideMs ?? SHOPIFY_REQUEST_GAP_MS;
  const maxRetries = options?.maxRetries ?? SHOPIFY_MAX_RETRIES;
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
        await sleep(Math.min(Math.round(retryAfter * 1000), SHOPIFY_MAX_RETRY_AFTER_MS));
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

export type ShopifyCollectionIdentity = {
  id: string;
  handle: string;
  title: string | null;
  productsCount: number;
};

export type ShopifyJsonCompletion = "declared_count" | "endpoint_exhausted";

export type ShopifyJsonWalk = {
  complete: boolean;
  identity: ShopifyCollectionIdentity | null;
  products: ShopifyNormalizedProduct[];
  pageLimit: number | null;
  /** Last products.json page that contained products. */
  terminalPage: number | null;
  /** Products read on that page. */
  terminalPageSize: number | null;
  pagesRead: number;
  /** Set only when the accessible JSON universe is complete. */
  completion: ShopifyJsonCompletion | null;
  errorCode: string | null;
};

export type ShopifyStorefrontWalk = {
  complete: boolean;
  declaredCount: number | null;
  currency: string | null;
  sectionId: string | null;
  sortValidated: boolean;
  pagesRead: number;
  enumeratedCards: number;
  errorCode: string | null;
  popularity: PopularityWalkCards | null;
  /** Product ids present on the storefront and absent from the JSON universe. */
  onlyProductIds: string[];
  /** Unjoined card keys. They are counted and never given variant evidence. */
  unresolvedCardKeys: string[];
};

export type ShopifyUniverseReconciliation = {
  jsonProductCount: number;
  storefrontRankingCount: number;
  matchedProductCount: number;
  jsonOnlyCount: number;
  storefrontOnlyCount: number;
};

export type ShopifyCategoryAcquisition = {
  handle: string | null;
  json: ShopifyJsonWalk;
  storefront: ShopifyStorefrontWalk;
  reconciliation: ShopifyUniverseReconciliation;
  /** JSON products only. Currency is copied from the storefront document when that document supplied it. */
  products: ShopifyNormalizedProduct[];
};

type FetchResult = Awaited<ReturnType<MonitorPageFetch>>;

function emptyJson(errorCode: string | null = null): ShopifyJsonWalk {
  return {
    complete: false,
    identity: null,
    products: [],
    pageLimit: null,
    terminalPage: null,
    terminalPageSize: null,
    pagesRead: 0,
    completion: null,
    errorCode,
  };
}

function emptyStorefront(errorCode: string | null = null): ShopifyStorefrontWalk {
  return {
    complete: false,
    declaredCount: null,
    currency: null,
    sectionId: null,
    sortValidated: false,
    pagesRead: 0,
    enumeratedCards: 0,
    errorCode,
    popularity: null,
    onlyProductIds: [],
    unresolvedCardKeys: [],
  };
}

export function parseShopifyCollectionIdentity(body: string, expectedHandle: string): ShopifyCollectionIdentity | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const collection = (parsed as { collection?: unknown }).collection;
  if (!collection || typeof collection !== "object") return null;
  const record = collection as Record<string, unknown>;
  const handle = typeof record.handle === "string" ? record.handle.trim().toLowerCase() : "";
  if (handle !== expectedHandle) return null;
  const id =
    typeof record.id === "number" && Number.isSafeInteger(record.id) && record.id > 0
      ? String(record.id)
      : typeof record.id === "string" && /^[1-9]\d*$/.test(record.id)
        ? record.id
        : null;
  const productsCount = record.products_count;
  if (!id || typeof productsCount !== "number" || !Number.isInteger(productsCount) || productsCount < 0) return null;
  const title = typeof record.title === "string" && record.title.trim() ? record.title.trim() : null;
  return { id, handle, title, productsCount };
}

export function readShopifyCurrency(html: string): string | null {
  const objectForm = html.match(/Shopify\.currency\s*=\s*\{[\s\S]{0,500}?"active"\s*:\s*"([A-Z]{3})"/);
  if (objectForm?.[1]) return objectForm[1];
  const propertyForm = html.match(/Shopify\.currency\.active\s*=\s*["']([A-Z]{3})["']/);
  return propertyForm?.[1] ?? null;
}

export function readProductGridSectionId(html: string): string | null {
  const $ = cheerio.load(html);
  const grid = $("#product-grid").first();
  if (grid.length === 0) return null;
  const nodes = grid.add(grid.parents());
  let sectionId: string | null = null;
  nodes.each((_, element) => {
    if (sectionId) return;
    const id = $(element).attr("id") ?? "";
    if (!id.startsWith("shopify-section-")) return;
    const value = id.slice("shopify-section-".length);
    if (value.includes("product-grid")) sectionId = value;
  });
  return sectionId;
}

export function readStorefrontProductCount(html: string): number | null {
  const $ = cheerio.load(html);
  const text = $("[id^='ProductCount']").first().text().replace(/\s+/g, " ");
  const match = text.match(/(\d+)/);
  if (!match?.[1]) return null;
  const count = Number(match[1]);
  return Number.isInteger(count) && count >= 0 ? count : null;
}

export function readShopifySortSelection(html: string): { selected: string | null; supportsBestSelling: boolean } {
  const $ = cheerio.load(html);
  const select = $("select#SortBy, select[name='sort_by']").first();
  const values = select
    .find("option")
    .toArray()
    .map((element) => $(element).attr("value") ?? "");
  const selected = select.find("option[selected]").first().attr("value") ?? null;
  return { selected, supportsBestSelling: values.includes(BEST_SELLING) };
}

export type ShopifyGridCard = {
  productId: string | null;
  handle: string | null;
  ambiguous: boolean;
};

function numericProductId(value: string | undefined): string | null {
  return value && /^[1-9]\d*$/.test(value) ? value : null;
}

/**
 * A product card is a grid item. Other direct list items are theme chrome.
 * Pamela Scott does not put data-product-id on the card. The product handle is authoritative.
 * A numeric data-product attribute is accepted when the theme provides one.
 */
export function readShopifyProductCards(html: string): ShopifyGridCard[] {
  const $ = cheerio.load(html);
  const direct = $("#product-grid").first().children("li");
  const productItems = direct.filter((_, element) => $(element).hasClass("grid__item"));
  const nodes = productItems.length > 0 ? productItems : direct;
  const cards: ShopifyGridCard[] = [];
  nodes.each((_, element) => {
    const node = $(element);
    const rawId =
      node.attr("data-product-id") ??
      node.find("[data-product-id]").first().attr("data-product-id") ??
      node.attr("data-product") ??
      node.find("[data-product]").first().attr("data-product") ??
      "";
    const productId = numericProductId(rawId);
    const handles: string[] = [];
    node.find("a[href]").each((__, link) => {
      const href = $(link).attr("href") ?? "";
      const match = href.match(/\/products\/([a-z0-9]+(?:-[a-z0-9]+)*)(?:[/?#]|$)/i);
      const handle = match?.[1]?.toLowerCase() ?? null;
      if (handle && !handles.includes(handle)) handles.push(handle);
    });
    if (!productId && handles.length === 0) return;
    cards.push({
      productId,
      handle: handles.length === 1 ? handles[0] ?? null : null,
      ambiguous: handles.length > 1,
    });
  });
  return cards;
}

function collectionDocumentUrl(config: ShopifySourceConfig, handle: string): string {
  return `${config.storefrontOrigin}/collections/${handle}.json`;
}

function collectionHtmlUrl(config: ShopifySourceConfig, handle: string): string {
  return `${config.storefrontOrigin}/collections/${handle}`;
}

function productsPageUrl(config: ShopifySourceConfig, handle: string, limit: number, page: number): string {
  const url = new URL(`/collections/${handle}/products.json`, config.storefrontOrigin);
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("page", String(page));
  return url.toString();
}

function sectionPageUrl(config: ShopifySourceConfig, handle: string, sectionId: string, page: number): string {
  const url = new URL(`/collections/${handle}`, config.storefrontOrigin);
  url.searchParams.set("section_id", sectionId);
  url.searchParams.set("sort_by", BEST_SELLING);
  url.searchParams.set("page", String(page));
  return url.toString();
}

async function fetchText(input: {
  fetchPage: MonitorPageFetch;
  url: string;
  config: ShopifySourceConfig;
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

async function readIdentity(input: {
  fetchPage: MonitorPageFetch;
  config: ShopifySourceConfig;
  handle: string;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<{ identity: ShopifyCollectionIdentity | null; errorCode: string | null }> {
  const page = await fetchText({ ...input, url: collectionDocumentUrl(input.config, input.handle) });
  if (!page.ok || !page.bodyText) return { identity: null, errorCode: page.errorCode ?? "FETCH_FAILED" };
  const identity = parseShopifyCollectionIdentity(page.bodyText, input.handle);
  return { identity, errorCode: identity ? null : "COLLECTION_IDENTITY_UNCONFIRMED" };
}

function sameIdentity(
  left: ShopifyCollectionIdentity,
  right: ShopifyCollectionIdentity,
  config: ShopifySourceConfig,
): boolean {
  if (left.id !== right.id || left.handle !== right.handle) return false;
  if (shopifyCollectionCountAuthority(config) === "declared_count") {
    return left.productsCount === right.productsCount;
  }
  return true;
}

function metadataIsCeiling(config: ShopifySourceConfig): boolean {
  return shopifyCollectionCountAuthority(config) === "declared_count";
}

async function walkJsonAtLimit(input: {
  fetchPage: MonitorPageFetch;
  config: ShopifySourceConfig;
  handle: string;
  identity: ShopifyCollectionIdentity;
  limit: number;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<ShopifyJsonWalk> {
  const products: ShopifyNormalizedProduct[] = [];
  const seenIds = new Set<string>();
  const seenPages = new Set<string>();
  let pageNumber = 1;
  let pagesRead = 0;
  let fullPageNeedsEmptyCheck = false;
  let terminalPage: number | null = null;
  let terminalPageSize: number | null = null;

  const stopped = (
    errorCode: string | null,
    complete: boolean,
    identity: ShopifyCollectionIdentity,
    completion: ShopifyJsonCompletion | null,
  ): ShopifyJsonWalk => ({
    complete,
    identity,
    products,
    pageLimit: input.limit,
    terminalPage,
    terminalPageSize,
    pagesRead,
    completion,
    errorCode,
  });

  const confirmIdentity = async (
    completion: ShopifyJsonCompletion,
  ): Promise<ShopifyJsonWalk> => {
    const confirmed = await readIdentity(input);
    if (!confirmed.identity || !sameIdentity(confirmed.identity, input.identity, input.config)) {
      return stopped(confirmed.errorCode ?? "COLLECTION_IDENTITY_CHANGED", false, input.identity, null);
    }
    if (metadataIsCeiling(input.config) && seenIds.size > confirmed.identity.productsCount) {
      return stopped("UNEXPLAINED_PRODUCTS", false, input.identity, null);
    }
    const identity = metadataIsCeiling(input.config) ? confirmed.identity : input.identity;
    return stopped(null, true, identity, completion);
  };

  while (pageNumber <= MAX_COLLECTION_PAGES) {
    if (input.signal?.aborted) return stopped("ABORTED", false, input.identity, null);
    const page = await fetchText({
      ...input,
      url: productsPageUrl(input.config, input.handle, input.limit, pageNumber),
    });
    if (!page.ok || !page.bodyText) return stopped(page.errorCode ?? "FETCH_FAILED", false, input.identity, null);
    const parsed = parseShopifyCollectionProducts(page.bodyText, input.config);
    if (!parsed) return stopped("COLLECTION_PRODUCTS_UNREADABLE", false, input.identity, null);
    pagesRead += 1;
    if (parsed.repeated) return stopped("REPEATED_PAGE", false, input.identity, null);
    if (parsed.products.length > input.limit) return stopped("PAGE_LIMIT_IGNORED", false, input.identity, null);
    const fingerprint = parsed.products
      .map((product) => product.productId)
      .sort()
      .join("\u0000");
    if (parsed.products.length > 0 && seenPages.has(fingerprint)) return stopped("REPEATED_PAGE", false, input.identity, null);
    if (parsed.products.some((product) => seenIds.has(product.productId))) {
      return stopped("REPEATED_PAGE", false, input.identity, null);
    }
    if (fingerprint) seenPages.add(fingerprint);
    for (const product of parsed.products) {
      seenIds.add(product.productId);
      products.push(product);
    }
    if (parsed.products.length > 0) {
      terminalPage = pageNumber;
      terminalPageSize = parsed.products.length;
    }
    const short = parsed.products.length < input.limit;
    if (metadataIsCeiling(input.config) && seenIds.size > input.identity.productsCount) {
      return stopped("UNEXPLAINED_PRODUCTS", false, input.identity, null);
    }
    if (short) {
      if (
        metadataIsCeiling(input.config) &&
        seenIds.size === input.identity.productsCount &&
        !(fullPageNeedsEmptyCheck && parsed.products.length > 0)
      ) {
        return confirmIdentity("declared_count");
      }
      if (parsed.products.length === 0) return confirmIdentity("endpoint_exhausted");
      const successorNumber = pageNumber + 1;
      if (successorNumber > MAX_COLLECTION_PAGES) return stopped("LISTING_BOUND", false, input.identity, null);
      if (input.signal?.aborted) return stopped("ABORTED", false, input.identity, null);
      const successor = await fetchText({
        ...input,
        url: productsPageUrl(input.config, input.handle, input.limit, successorNumber),
      });
      if (!successor.ok || !successor.bodyText) return stopped(successor.errorCode ?? "FETCH_FAILED", false, input.identity, null);
      const parsedSuccessor = parseShopifyCollectionProducts(successor.bodyText, input.config);
      if (!parsedSuccessor) return stopped("COLLECTION_PRODUCTS_UNREADABLE", false, input.identity, null);
      pagesRead += 1;
      if (parsedSuccessor.repeated || parsedSuccessor.products.length > input.limit) {
        return stopped(parsedSuccessor.repeated ? "REPEATED_PAGE" : "PAGE_LIMIT_IGNORED", false, input.identity, null);
      }
      if (parsedSuccessor.products.length === 0) return confirmIdentity("endpoint_exhausted");
      if (parsedSuccessor.products.some((product) => seenIds.has(product.productId))) {
        return stopped("REPEATED_PAGE", false, input.identity, null);
      }
      for (const product of parsedSuccessor.products) {
        seenIds.add(product.productId);
        products.push(product);
      }
      terminalPage = successorNumber;
      terminalPageSize = parsedSuccessor.products.length;
      return stopped("UNEXPLAINED_GAP", false, input.identity, null);
    }
    if (metadataIsCeiling(input.config) && seenIds.size === input.identity.productsCount) {
      fullPageNeedsEmptyCheck = true;
    }
    pageNumber += 1;
  }
  return stopped("LISTING_BOUND", false, input.identity, null);
}

export async function walkShopifyCollectionJson(input: {
  fetchPage: MonitorPageFetch;
  config: ShopifySourceConfig;
  handle: string;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<ShopifyJsonWalk> {
  const opened = await readIdentity(input);
  if (!opened.identity) return emptyJson(opened.errorCode);
  let last: ShopifyJsonWalk = emptyJson("RESPONSE_TOO_LARGE");
  for (const limit of SHOPIFY_JSON_PAGE_LIMITS) {
    const walked = await walkJsonAtLimit({ ...input, identity: opened.identity, limit });
    if (walked.errorCode !== "RESPONSE_TOO_LARGE") return walked;
    last = walked;
  }
  return last;
}

function cardKey(card: ShopifyGridCard, jsonByHandle: ReadonlyMap<string, string>): { id: string | null; unresolved: string | null } {
  if (card.ambiguous) return { id: null, unresolved: "ambiguous" };
  if (card.productId) return { id: card.productId, unresolved: null };
  if (card.handle) {
    const mapped = jsonByHandle.get(card.handle) ?? null;
    if (mapped) return { id: mapped, unresolved: null };
    return { id: null, unresolved: `handle:${card.handle}` };
  }
  return { id: null, unresolved: "unidentified" };
}

function orderKey(card: ShopifyGridCard): string {
  if (card.productId) return `id:${card.productId}`;
  if (card.handle) return `handle:${card.handle}`;
  return "unknown";
}

export async function walkShopifyBestSelling(input: {
  fetchPage: MonitorPageFetch;
  config: ShopifySourceConfig;
  handle: string;
  jsonProducts: readonly ShopifyNormalizedProduct[];
  scopeKey: string;
  acquiredAt: string;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<ShopifyStorefrontWalk> {
  const jsonByHandle = new Map(input.jsonProducts.map((product) => [product.handle, product.productId]));
  const documentUrl = collectionHtmlUrl(input.config, input.handle);
  const document = await fetchText({ ...input, url: documentUrl });
  if (!document.ok || !document.bodyText) return emptyStorefront(document.errorCode ?? "FETCH_FAILED");
  const currency = readShopifyCurrency(document.bodyText);
  const sectionId = readProductGridSectionId(document.bodyText);
  const declaredCount = readStorefrontProductCount(document.bodyText);
  const canonical = shopifyCollectionHandle(document.finalUrl, input.config) ?? shopifyCollectionHandle(documentUrl, input.config);
  if (canonical !== input.handle || !sectionId || declaredCount == null) {
    return {
      ...emptyStorefront(canonical !== input.handle ? "COLLECTION_IDENTITY_UNCONFIRMED" : "SECTION_ID_UNCONFIRMED"),
      currency,
      sectionId,
      declaredCount,
    };
  }
  const defaultOrder = uniqueCardOrder(readShopifyProductCards(document.bodyText));
  const cards: Array<PopularityWalkCards["cards"][number]> = [];
  const pages: Array<PopularityWalkCards["pages"][number]> = [];
  const seenIds = new Set<string>();
  const seenUnresolved = new Set<string>();
  const onlyProductIds: string[] = [];
  const unresolvedCardKeys: string[] = [];
  const jsonIds = new Set(input.jsonProducts.map((product) => product.productId));
  let sortValidated = false;
  let pageNumber = 1;
  let pagesRead = 0;
  let fullPageSize: number | null = null;
  let needsEmptyCheck = false;
  const halt = (errorCode: string, validated = sortValidated): ShopifyStorefrontWalk => ({
    ...emptyStorefront(errorCode),
    currency,
    sectionId,
    declaredCount,
    sortValidated: validated,
    pagesRead,
    enumeratedCards: seenIds.size + seenUnresolved.size,
  });
  while (pageNumber <= MAX_COLLECTION_PAGES) {
    if (input.signal?.aborted) return halt("ABORTED");
    const requested = sectionPageUrl(input.config, input.handle, sectionId, pageNumber);
    const page = await fetchText({ ...input, url: requested });
    if (!page.ok || !page.bodyText) return halt(page.errorCode ?? "FETCH_FAILED");
    pagesRead += 1;
    let landedPage = pageNumber;
    try {
      const landed = new URL(page.finalUrl).searchParams.get("page");
      if (landed) landedPage = Number(landed);
    } catch {
      landedPage = -1;
    }
    if (landedPage !== pageNumber) return halt("PAGINATION_LOOP");
    const sort = readShopifySortSelection(page.bodyText);
    const sortHolds = sort.supportsBestSelling && sort.selected === BEST_SELLING;
    if (!sortHolds) return halt("SORT_NOT_APPLIED", false);
    const count = readStorefrontProductCount(page.bodyText);
    if (count != null && count !== declaredCount) return halt("COLLECTION_COUNT_CHANGED");
    const grid = readShopifyProductCards(page.bodyText);
    if (grid.some((card) => card.ambiguous)) return halt("AMBIGUOUS_CARD");
    if (pageNumber === 1) {
      const sortedOrder = uniqueCardOrder(grid);
      const comparable = defaultOrder.length >= 2 && sortedOrder.length >= 2;
      sortValidated = comparable ? sortedOrder.join("\u0000") !== defaultOrder.join("\u0000") : true;
      if (!sortValidated) return halt("SORT_NOT_APPLIED", false);
    }
    const pageIds = new Set<string>();
    let within = 0;
    for (const card of grid) {
      const resolved = cardKey(card, jsonByHandle);
      if (resolved.unresolved) {
        if (seenUnresolved.has(resolved.unresolved)) return halt("REPEATED_PAGE");
        seenUnresolved.add(resolved.unresolved);
        unresolvedCardKeys.push(resolved.unresolved);
        within += 1;
        continue;
      }
      const id = resolved.id;
      if (!id) continue;
      if (pageIds.has(id)) continue;
      if (seenIds.has(id)) return halt("REPEATED_PAGE");
      pageIds.add(id);
      seenIds.add(id);
      within += 1;
      if (!jsonIds.has(id)) onlyProductIds.push(id);
      cards.push({ familyId: id, colorId: id, pageNumber, withinPagePosition: within });
    }
    pages.push({ pageNumber, cardCount: within });
    const uniqueCards = seenIds.size + seenUnresolved.size;
    if (uniqueCards > declaredCount) return halt("UNEXPLAINED_PRODUCTS");
    const shortTerminal = within === 0 || (fullPageSize != null && pageNumber > 1 && within < fullPageSize);
    if (pageNumber === 1 && within > 0) fullPageSize = within;
    if (shortTerminal) {
      if (uniqueCards === declaredCount && !(needsEmptyCheck && within > 0)) {
        return finishStorefront({
          currency,
          sectionId,
          declaredCount,
          sortValidated,
          cards,
          pages,
          scopeKey: input.scopeKey,
          acquiredAt: input.acquiredAt,
          onlyProductIds,
          unresolvedCardKeys,
          pagesRead,
        });
      }
      return halt("UNEXPLAINED_GAP");
    }
    if (uniqueCards === declaredCount) needsEmptyCheck = true;
    else if (within > 0) fullPageSize = within;
    pageNumber += 1;
  }
  return halt("LISTING_BOUND");
}

function uniqueCardOrder(cards: readonly ShopifyGridCard[]): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const card of cards) {
    if (card.ambiguous) continue;
    const key = orderKey(card);
    if (key === "unknown" || seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
  }
  return keys;
}

function finishStorefront(input: {
  currency: string | null;
  sectionId: string;
  declaredCount: number;
  sortValidated: boolean;
  cards: PopularityWalkCards["cards"];
  pages: PopularityWalkCards["pages"];
  scopeKey: string;
  acquiredAt: string;
  onlyProductIds: string[];
  unresolvedCardKeys: string[];
  pagesRead: number;
}): ShopifyStorefrontWalk {
  const popularity: PopularityWalkCards = {
    scopeKey: input.scopeKey,
    acquiredAt: input.acquiredAt,
    sortValidated: input.sortValidated,
    complete: input.sortValidated,
    denominator: input.declaredCount,
    pages: input.pages,
    cards: input.cards,
  };
  return {
    complete: input.sortValidated,
    declaredCount: input.declaredCount,
    currency: input.currency,
    sectionId: input.sectionId,
    sortValidated: input.sortValidated,
    pagesRead: input.pagesRead,
    enumeratedCards: input.cards.length + input.unresolvedCardKeys.length,
    errorCode: null,
    popularity,
    onlyProductIds: input.onlyProductIds,
    unresolvedCardKeys: input.unresolvedCardKeys,
  };
}

/**
 * Collection HTML currency for sources that do not walk storefront ranking.
 * A failed or unreadable document leaves currency unknown. EUR is not assumed.
 */
export async function readShopifyCollectionCurrency(input: {
  fetchPage: MonitorPageFetch;
  config: ShopifySourceConfig;
  handle: string;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<string | null> {
  const document = await fetchText({ ...input, url: collectionHtmlUrl(input.config, input.handle) });
  if (!document.ok || !document.bodyText) return null;
  return readShopifyCurrency(document.bodyText);
}

export function attachShopifyCurrency(
  products: readonly ShopifyNormalizedProduct[],
  currency: string | null,
): ShopifyNormalizedProduct[] {
  return products.map((product) => ({ ...product, currency }));
}

export function reconcileShopifyUniverses(
  jsonProducts: readonly ShopifyNormalizedProduct[],
  storefront: ShopifyStorefrontWalk,
): ShopifyUniverseReconciliation {
  const jsonIds = new Set(jsonProducts.map((product) => product.productId));
  const rankedIds = new Set((storefront.popularity?.cards ?? []).map((card) => card.familyId));
  for (const id of storefront.onlyProductIds) rankedIds.add(id);
  let matched = 0;
  for (const id of jsonIds) if (rankedIds.has(id)) matched += 1;
  const storefrontOnly = storefront.onlyProductIds.length + storefront.unresolvedCardKeys.length;
  return {
    jsonProductCount: jsonIds.size,
    storefrontRankingCount: storefront.declaredCount ?? rankedIds.size + storefront.unresolvedCardKeys.length,
    matchedProductCount: matched,
    jsonOnlyCount: jsonIds.size - matched,
    storefrontOnlyCount: storefrontOnly,
  };
}

function popularityTerminal(storefront: ShopifyStorefrontWalk): PopularityTerminalReason {
  if (storefront.complete && storefront.sortValidated) return "declared_count";
  switch (storefront.errorCode) {
    case "SORT_NOT_APPLIED":
      return storefront.sectionId ? "sort_unconfirmed" : "sort_absent";
    case "REPEATED_PAGE":
    case "PAGINATION_LOOP":
      return "repeated_page";
    case "LISTING_BOUND":
      return "page_bound";
    case "COLLECTION_COUNT_CHANGED":
    case "UNEXPLAINED_PRODUCTS":
      return "declared_conflict";
    case "UNEXPLAINED_GAP":
      return "declared_mismatch";
    case "FETCH_FAILED":
    case "ABORTED":
    case "HTTP_429":
      return "request_failed";
    case null:
      return "not_provided";
    default:
      return "incomplete";
  }
}

/** Compact Shopify acquisition facts. No HTML and no product payloads. */
export function shopifyCoverageDiagnostic(input: {
  categoryUrl: string;
  acquisition: ShopifyCategoryAcquisition;
}): CategoryCoverageDiagnostic {
  const json = input.acquisition.json;
  const storefront = input.acquisition.storefront;
  const reconciliation = input.acquisition.reconciliation;
  const declared = json.identity?.productsCount ?? null;
  const enumerated = json.products.length;
  const rankingProvided = storefront.pagesRead > 0 || storefront.errorCode != null || storefront.sectionId != null;
  const gap = json.errorCode === "UNEXPLAINED_GAP" || json.errorCode === "UNEXPLAINED_PRODUCTS";
  const clause: CompletionClause =
    json.completion === "endpoint_exhausted"
      ? "endpoint_exhausted"
      : json.completion === "declared_count"
        ? "declared_count"
        : json.errorCode === "UNEXPLAINED_PRODUCTS"
          ? "declared_conflict"
          : "unresolved";
  const sourceConfig = (() => {
    try {
      return shopifyConfigForDomain(new URL(input.categoryUrl).hostname);
    } catch {
      return null;
    }
  })();
  const diagnosticOnlyExhaustion =
    clause === "endpoint_exhausted" &&
    sourceConfig != null &&
    shopifyCollectionCountAuthority(sourceConfig) === "diagnostic_only";
  const termination: ListingEvidenceName =
    json.errorCode === "UNEXPLAINED_PRODUCTS"
      ? "declared_conflict"
      : gap
        ? "declared_mismatch"
        : clause === "unresolved"
          ? "unresolved"
          : diagnosticOnlyExhaustion
            ? "endpoint_exhausted"
            : "declared_count";
  return {
    categoryUrl: input.categoryUrl,
    reason: json.complete ? "natural_end" : json.errorCode === "UNEXPLAINED_PRODUCTS" ? "declared_conflict" : gap ? "declared_mismatch" : "unconfirmed",
    pagesRead: Math.min(Math.max(json.pagesRead, 0), 25),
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
      renderedCount: rankingProvided ? storefront.declaredCount : null,
      renderedCountDisagrees:
        rankingProvided && declared != null && storefront.declaredCount != null && declared !== storefront.declaredCount,
      terminalPage: json.terminalPage,
      observedPageSize: json.terminalPageSize,
    },
    popularity: {
      sortDiscovered: rankingProvided && (storefront.sectionId != null || storefront.sortValidated),
      sortConfirmed: rankingProvided && storefront.sortValidated,
      attempted: rankingProvided,
      pagesRead: rankingProvided ? (storefront.pagesRead <= 25 ? storefront.pagesRead : null) : 0,
      declaredDenominator: rankingProvided ? storefront.declaredCount : null,
      enumeratedDenominator: rankingProvided ? storefront.enumeratedCards : 0,
      terminalReason: rankingProvided ? popularityTerminal(storefront) : "not_provided",
      ranking: rankingProvided && storefront.complete && storefront.sortValidated ? "accepted" : "rejected",
    },
    reconciliation: {
      matchedProductCount: reconciliation.matchedProductCount,
      jsonOnlyCount: reconciliation.jsonOnlyCount,
      storefrontOnlyCount: reconciliation.storefrontOnlyCount,
    },
  };
}

export async function acquireShopifyCategory(input: {
  config: ShopifySourceConfig;
  categoryUrl: string;
  scopeKey: string;
  acquiredAt: string;
  fetchPage: MonitorPageFetch;
  timeoutMs: number;
  signal?: AbortSignal;
  requestGapMs?: number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<ShopifyCategoryAcquisition> {
  const handle = shopifyCollectionHandle(input.categoryUrl, input.config);
  const fetchPage = paceShopifyFetch(input.fetchPage, {
    gapMs: input.requestGapMs ?? SHOPIFY_REQUEST_GAP_MS,
    sleep: input.sleep,
  });
  if (!handle) {
    return {
      handle: null,
      json: emptyJson("INVALID_COLLECTION"),
      storefront: emptyStorefront("INVALID_COLLECTION"),
      reconciliation: {
        jsonProductCount: 0,
        storefrontRankingCount: 0,
        matchedProductCount: 0,
        jsonOnlyCount: 0,
        storefrontOnlyCount: 0,
      },
      products: [],
    };
  }
  const shared = { fetchPage, config: input.config, handle, timeoutMs: input.timeoutMs, signal: input.signal };
  const remembered = reusableShopifyCollectionWalk(input.config.sourceId, handle);
  const json = remembered
    ? {
        complete: true,
        identity: remembered.identity,
        products: remembered.products.map((product) => ({ ...product })),
        pageLimit: null,
        terminalPage: remembered.terminalPage,
        terminalPageSize: remembered.terminalPageSize,
        pagesRead: remembered.pagesRead,
        completion: remembered.completion,
        errorCode: null,
      }
    : await walkShopifyCollectionJson(shared);
  if (remembered) noteReusedAcquisitionEvidence(remembered.products.length);
  else {
    noteShopifyCollectionWalk({
      sourceId: input.config.sourceId,
      handle,
      complete: json.complete,
      identity: json.identity,
      products: json.products,
      pagesRead: json.pagesRead,
      terminalPage: json.terminalPage,
      terminalPageSize: json.terminalPageSize,
      completion: json.completion,
    });
  }
  const rankingMode = shopifyRankingAcquisition(input.config);
  const storefront =
    rankingMode === "best_selling"
      ? await walkShopifyBestSelling({
          ...shared,
          jsonProducts: json.products,
          scopeKey: input.scopeKey,
          acquiredAt: input.acquiredAt,
        })
      : {
          ...emptyStorefront(),
          currency: json.identity ? await readShopifyCollectionCurrency(shared) : null,
        };
  const products = attachShopifyCurrency(json.products, storefront.currency);
  return {
    handle,
    json: { ...json, products },
    storefront,
    reconciliation: reconcileShopifyUniverses(products, storefront),
    products,
  };
}
