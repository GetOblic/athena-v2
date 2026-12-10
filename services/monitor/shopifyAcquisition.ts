/**
 * Shared Shopify collection acquisition.
 * JSON pages supply variant evidence. The product-grid section supplies best-selling order.
 * Pamela Scott is a configuration of this path, not a separate engine.
 * Pacing applies only to callers of this module.
 */

import * as cheerio from "cheerio";

import type { MonitorPageFetch } from "@/services/monitor/monitorAdapter";
import type { ShopifySourceConfig } from "@/services/monitor/shopifyConfig";
import { shopifyCollectionHandle } from "@/services/monitor/shopifyConfig";
import {
  parseShopifyCollectionProducts,
  type ShopifyNormalizedProduct,
} from "@/services/monitor/shopifyProduct";
import type { PopularityWalkCards } from "@/services/monitor/wsi/weeklyIndicator";

export const SHOPIFY_JSON_PAGE_LIMITS = [50, 25, 10] as const;
export const SHOPIFY_REQUEST_GAP_MS = 2000;
export const SHOPIFY_MAX_RETRIES = 2;
export const SHOPIFY_MAX_RETRY_AFTER_MS = 120_000;
const MAX_COLLECTION_PAGES = 160;
const BEST_SELLING = "best-selling";

type HostPace = { tail: Promise<void>; lastAt: number };

const hostPace = new Map<string, HostPace>();

export function resetShopifyRequestPacing(): void {
  hostPace.clear();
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
  const gapMs = options?.gapMs ?? SHOPIFY_REQUEST_GAP_MS;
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
        const result = await fetchPage(input);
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

export type ShopifyJsonWalk = {
  complete: boolean;
  identity: ShopifyCollectionIdentity | null;
  products: ShopifyNormalizedProduct[];
  pageLimit: number | null;
  errorCode: string | null;
};

export type ShopifyStorefrontWalk = {
  complete: boolean;
  declaredCount: number | null;
  currency: string | null;
  sectionId: string | null;
  sortValidated: boolean;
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
  return { complete: false, identity: null, products: [], pageLimit: null, errorCode };
}

function emptyStorefront(errorCode: string | null = null): ShopifyStorefrontWalk {
  return {
    complete: false,
    declaredCount: null,
    currency: null,
    sectionId: null,
    sortValidated: false,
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

export function readShopifyProductCards(html: string): ShopifyGridCard[] {
  const $ = cheerio.load(html);
  const cards: ShopifyGridCard[] = [];
  $("#product-grid > li").each((_, element) => {
    const node = $(element);
    const rawId = node.attr("data-product-id") ?? node.find("[data-product-id]").first().attr("data-product-id") ?? "";
    const productId = /^[1-9]\d*$/.test(rawId) ? rawId : null;
    const handles: string[] = [];
    node.find("a[href]").each((__, link) => {
      const href = $(link).attr("href") ?? "";
      const match = href.match(/\/products\/([a-z0-9]+(?:-[a-z0-9]+)*)(?:[/?#]|$)/i);
      const handle = match?.[1]?.toLowerCase() ?? null;
      if (handle && !handles.includes(handle)) handles.push(handle);
    });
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

function sameIdentity(left: ShopifyCollectionIdentity, right: ShopifyCollectionIdentity): boolean {
  return left.id === right.id && left.handle === right.handle && left.productsCount === right.productsCount;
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
  let fullPageNeedsEmptyCheck = false;
  while (pageNumber <= MAX_COLLECTION_PAGES) {
    if (input.signal?.aborted) return { ...emptyJson("ABORTED"), identity: input.identity, products, pageLimit: input.limit };
    const page = await fetchText({
      ...input,
      url: productsPageUrl(input.config, input.handle, input.limit, pageNumber),
    });
    if (!page.ok || !page.bodyText) {
      return {
        ...emptyJson(page.errorCode ?? "FETCH_FAILED"),
        identity: input.identity,
        products,
        pageLimit: input.limit,
      };
    }
    const parsed = parseShopifyCollectionProducts(page.bodyText, input.config);
    if (!parsed) {
      return { ...emptyJson("COLLECTION_PRODUCTS_UNREADABLE"), identity: input.identity, products, pageLimit: input.limit };
    }
    if (parsed.repeated) {
      return { ...emptyJson("REPEATED_PAGE"), identity: input.identity, products, pageLimit: input.limit };
    }
    if (parsed.products.length > input.limit) {
      return { ...emptyJson("PAGE_LIMIT_IGNORED"), identity: input.identity, products, pageLimit: input.limit };
    }
    const fingerprint = parsed.products
      .map((product) => product.productId)
      .sort()
      .join("\u0000");
    if (parsed.products.length > 0 && seenPages.has(fingerprint)) {
      return { ...emptyJson("REPEATED_PAGE"), identity: input.identity, products, pageLimit: input.limit };
    }
    if (parsed.products.some((product) => seenIds.has(product.productId))) {
      return { ...emptyJson("REPEATED_PAGE"), identity: input.identity, products, pageLimit: input.limit };
    }
    if (fingerprint) seenPages.add(fingerprint);
    for (const product of parsed.products) {
      seenIds.add(product.productId);
      products.push(product);
    }
    const short = parsed.products.length < input.limit;
    if (seenIds.size > input.identity.productsCount) {
      return { ...emptyJson("UNEXPLAINED_PRODUCTS"), identity: input.identity, products, pageLimit: input.limit };
    }
    if (short) {
      if (seenIds.size === input.identity.productsCount && !fullPageNeedsEmptyCheck) {
        const confirmed = await readIdentity(input);
        if (!confirmed.identity || !sameIdentity(confirmed.identity, input.identity)) {
          return {
            ...emptyJson(confirmed.errorCode ?? "COLLECTION_IDENTITY_CHANGED"),
            identity: input.identity,
            products,
            pageLimit: input.limit,
          };
        }
        return { complete: true, identity: confirmed.identity, products, pageLimit: input.limit, errorCode: null };
      }
      if (seenIds.size === input.identity.productsCount && fullPageNeedsEmptyCheck && parsed.products.length === 0) {
        const confirmed = await readIdentity(input);
        if (!confirmed.identity || !sameIdentity(confirmed.identity, input.identity)) {
          return {
            ...emptyJson(confirmed.errorCode ?? "COLLECTION_IDENTITY_CHANGED"),
            identity: input.identity,
            products,
            pageLimit: input.limit,
          };
        }
        return { complete: true, identity: confirmed.identity, products, pageLimit: input.limit, errorCode: null };
      }
      return { ...emptyJson("UNEXPLAINED_GAP"), identity: input.identity, products, pageLimit: input.limit };
    }
    if (seenIds.size === input.identity.productsCount) fullPageNeedsEmptyCheck = true;
    pageNumber += 1;
  }
  return { ...emptyJson("LISTING_BOUND"), identity: input.identity, products, pageLimit: input.limit };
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
  const documentUrl = `${input.config.storefrontOrigin}/collections/${input.handle}`;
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
  const defaultOrder = readShopifyProductCards(document.bodyText).map(orderKey);
  const cards: Array<PopularityWalkCards["cards"][number]> = [];
  const pages: Array<PopularityWalkCards["pages"][number]> = [];
  const seenIds = new Set<string>();
  const seenUnresolved = new Set<string>();
  const onlyProductIds: string[] = [];
  const unresolvedCardKeys: string[] = [];
  const jsonIds = new Set(input.jsonProducts.map((product) => product.productId));
  let sortValidated = false;
  let pageNumber = 1;
  let fullPageSize: number | null = null;
  let needsEmptyCheck = false;
  while (pageNumber <= MAX_COLLECTION_PAGES) {
    if (input.signal?.aborted) return { ...emptyStorefront("ABORTED"), currency, sectionId, declaredCount };
    const requested = sectionPageUrl(input.config, input.handle, sectionId, pageNumber);
    const page = await fetchText({ ...input, url: requested });
    if (!page.ok || !page.bodyText) {
      return { ...emptyStorefront(page.errorCode ?? "FETCH_FAILED"), currency, sectionId, declaredCount };
    }
    let landedPage = pageNumber;
    try {
      const landed = new URL(page.finalUrl).searchParams.get("page");
      if (landed) landedPage = Number(landed);
    } catch {
      landedPage = -1;
    }
    if (landedPage !== pageNumber) {
      return { ...emptyStorefront("PAGINATION_LOOP"), currency, sectionId, declaredCount };
    }
    const sort = readShopifySortSelection(page.bodyText);
    const sortHolds = sort.supportsBestSelling && sort.selected === BEST_SELLING;
    if (!sortHolds) return { ...emptyStorefront("SORT_NOT_APPLIED"), currency, sectionId, declaredCount, sortValidated: false };
    const count = readStorefrontProductCount(page.bodyText);
    if (count != null && count !== declaredCount) {
      return { ...emptyStorefront("COLLECTION_COUNT_CHANGED"), currency, sectionId, declaredCount };
    }
    const grid = readShopifyProductCards(page.bodyText);
    if (grid.some((card) => card.ambiguous)) {
      return { ...emptyStorefront("AMBIGUOUS_CARD"), currency, sectionId, declaredCount };
    }
    if (pageNumber === 1) {
      const sortedOrder = grid.map(orderKey);
      const comparable = defaultOrder.length >= 2 && sortedOrder.length >= 2;
      sortValidated = comparable ? sortedOrder.join("\u0000") !== defaultOrder.join("\u0000") : true;
      if (!sortValidated) return { ...emptyStorefront("SORT_NOT_APPLIED"), currency, sectionId, declaredCount };
    }
    const pageKeys: string[] = [];
    let within = 0;
    for (const card of grid) {
      const resolved = cardKey(card, jsonByHandle);
      within += 1;
      if (resolved.unresolved) {
        if (seenUnresolved.has(resolved.unresolved)) {
          return { ...emptyStorefront("REPEATED_PAGE"), currency, sectionId, declaredCount, sortValidated };
        }
        seenUnresolved.add(resolved.unresolved);
        unresolvedCardKeys.push(resolved.unresolved);
        pageKeys.push(resolved.unresolved);
        continue;
      }
      const id = resolved.id;
      if (!id) continue;
      if (seenIds.has(id)) return { ...emptyStorefront("REPEATED_PAGE"), currency, sectionId, declaredCount, sortValidated };
      seenIds.add(id);
      pageKeys.push(id);
      if (!jsonIds.has(id)) onlyProductIds.push(id);
      cards.push({ familyId: id, colorId: id, pageNumber, withinPagePosition: within });
    }
    pages.push({ pageNumber, cardCount: within });
    const uniqueCards = seenIds.size + seenUnresolved.size;
    if (uniqueCards > declaredCount) {
      return { ...emptyStorefront("UNEXPLAINED_PRODUCTS"), currency, sectionId, declaredCount, sortValidated };
    }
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
        });
      }
      return { ...emptyStorefront("UNEXPLAINED_GAP"), currency, sectionId, declaredCount, sortValidated };
    }
    if (uniqueCards === declaredCount) needsEmptyCheck = true;
    else if (within > 0) fullPageSize = within;
    pageNumber += 1;
  }
  return { ...emptyStorefront("LISTING_BOUND"), currency, sectionId, declaredCount, sortValidated };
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
    errorCode: null,
    popularity,
    onlyProductIds: input.onlyProductIds,
    unresolvedCardKeys: input.unresolvedCardKeys,
  };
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
  const json = await walkShopifyCollectionJson(shared);
  const storefront = await walkShopifyBestSelling({
    ...shared,
    jsonProducts: json.products,
    scopeKey: input.scopeKey,
    acquiredAt: input.acquiredAt,
  });
  const products = json.products.map((product) => ({ ...product, currency: storefront.currency }));
  return {
    handle,
    json: { ...json, products },
    storefront,
    reconciliation: reconcileShopifyUniverses(products, storefront),
    products,
  };
}
