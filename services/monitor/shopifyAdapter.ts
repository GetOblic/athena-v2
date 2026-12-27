/**
 * Reusable Shopify production adapter.
 * Category handles come from the source configuration.
 * Variant evidence comes from the collection payload already read during enumeration.
 */

import { presentCategoryLabel, selectableCategoryName } from "@/lib/monitor/categoryLabel";
import type {
  MonitorAdapterCategory,
  MonitorAdapterFamilyRef,
  MonitorAdapterResult,
  MonitorExtractedProduct,
  MonitorPageFetch,
  MonitorProductionAdapter,
} from "@/services/monitor/monitorAdapter";
import { MONITOR_ADAPTER_VERSION } from "@/services/monitor/monitorTypes";
import {
  acquireShopifyCategory,
  attachShopifyCurrency,
  noteShopifyCollectionWalk,
  paceShopifyFetch,
  readShopifyCollectionCurrency,
  resetShopifyCollectionWalks,
  shopifyCollectionWalkAttempted,
  walkShopifyCollectionJson,
  type ShopifyCategoryAcquisition,
} from "@/services/monitor/shopifyAcquisition";
import {
  shopifyCollectionDisplayName,
  shopifyCollectionHandle,
  shopifyConfigFor,
  shopifyConfigForDomain,
  shopifyRankingAcquisition,
  type ShopifySourceConfig,
} from "@/services/monitor/shopifyConfig";
import type { ShopifyNormalizedProduct } from "@/services/monitor/shopifyProduct";

const evidence = new Map<string, ShopifyNormalizedProduct>();
let boundExecutionId: string | null = null;

function evidenceKey(sourceId: string, productId: string): string {
  return `${sourceId}\u0000${productId}`;
}

export function rememberShopifyProducts(sourceId: string, products: readonly ShopifyNormalizedProduct[]): void {
  for (const product of products) evidence.set(evidenceKey(sourceId, product.productId), product);
}

export function clearShopifyProductEvidence(): void {
  evidence.clear();
  resetShopifyCollectionWalks();
  boundExecutionId = null;
}

/**
 * Same execution keeps listing-hydrated evidence across a normal yield.
 * A different job drops it. An unexpected process restart starts empty.
 */
export function bindShopifyEvidenceExecution(jobId: string): void {
  if (boundExecutionId === jobId) return;
  boundExecutionId = jobId;
  evidence.clear();
  resetShopifyCollectionWalks();
}

function blocked(message: string): MonitorAdapterResult<never> {
  return { ok: false, code: "fetch_failed", message };
}

function categoriesFor(config: ShopifySourceConfig): MonitorAdapterCategory[] {
  return config.collectionHandles.map((handle) => ({
    displayName: shopifyCollectionDisplayName(config, handle) ?? presentCategoryLabel(handle),
    canonicalUrl: `${config.storefrontOrigin}/collections/${handle}`,
    parentCategoryKey: null,
  }));
}

/**
 * Display name for the collections assigned to one family.
 * Uses the stored category label contract. Multiple assigned collections stay together.
 * A missing label stays null. This does not invent a retailer-specific name.
 */
export function shopifyAssignedCategoryLabel(
  categories: readonly {
    categoryKey: string;
    displayName: string;
    canonicalUrl: string;
    discoveryStatus?: string;
  }[],
  categoryKeys: readonly string[],
): string | null {
  const labels: string[] = [];
  const keys = [...new Set(categoryKeys)].sort((left, right) => left.localeCompare(right));
  for (const key of keys) {
    const category = categories.find((item) => item.categoryKey === key && item.discoveryStatus !== "removed");
    if (!category) continue;
    const label = selectableCategoryName(category.displayName, category.canonicalUrl);
    if (!label || labels.includes(label)) continue;
    labels.push(label);
  }
  return labels.length > 0 ? labels.join(" > ") : null;
}

function shopifyFamilies(input: {
  products: readonly ShopifyNormalizedProduct[];
  categoryKey: string | null;
  alreadySeen: ReadonlySet<string>;
  complete: boolean;
}): MonitorAdapterFamilyRef[] {
  const seen = new Set<string>();
  const families: MonitorAdapterFamilyRef[] = [];
  for (const product of input.products) {
    // A finished walk is the authoritative collection. Identities carried forward
    // from a previous partial discovery stay when this walk still contains them.
    // An unfinished walk keeps the previous dedupe so the same page is not repeated.
    if (!input.complete && input.alreadySeen.has(product.productId)) continue;
    if (seen.has(product.productId)) continue;
    seen.add(product.productId);
    families.push({
      familyId: product.productId,
      productUrl: product.productUrl,
      categoryKey: input.categoryKey,
    });
  }
  return families;
}

function extractedProduct(product: ShopifyNormalizedProduct, category: string | null): MonitorExtractedProduct {
  const names = product.colorIds ?? [];
  return {
    familyId: product.productId,
    productUrl: product.productUrl,
    productName: product.title,
    category,
    priceAmount: product.sharedPriceAmount,
    currency: product.currency,
    colorPatternNames: names.length > 0 ? names : null,
    colorPatternIds: names.length > 0 ? names : null,
    distinctVariationCount: product.colorIds == null ? null : names.length,
    sizes: product.sizes.length > 0 ? product.sizes : null,
    lengths: null,
    imageUrl: product.imageUrl,
  };
}

export async function readShopifyCategory(input: {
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
  const acquired = await acquireShopifyCategory(input);
  rememberShopifyProducts(input.config.sourceId, acquired.products);
  return acquired;
}

export const shopifyProductionAdapter: MonitorProductionAdapter = {
  id: "shopify",
  version: MONITOR_ADAPTER_VERSION,
  recognizes(sourceId: string): boolean {
    return shopifyConfigFor(sourceId) != null;
  },
  async discoverCategories(input) {
    const config = shopifyConfigForDomain(input.registrableDomain);
    if (!config) return { ok: false, code: "unsupported", message: "This website has no Shopify source configuration." };
    if (input.signal?.aborted) return blocked("Category discovery was aborted.");
    const categories = categoriesFor(config);
    return { ok: true, value: { categories, complete: categories.length > 0 } };
  },
  async enumerateScope(input) {
    const config = shopifyConfigForDomain(input.registrableDomain);
    if (!config) return { ok: false, code: "unsupported", message: "This website has no Shopify source configuration." };
    if (input.scope.kind !== "category") {
      return {
        ok: false,
        code: "unsupported",
        message: "Shopify acquisition walks a configured collection, not an unbounded catalog.",
      };
    }
    const handle = shopifyCollectionHandle(input.scope.canonicalUrl, config);
    if (!handle) return blocked("The collection is outside the configured Shopify taxonomy.");
    const fetchPage = paceShopifyFetch(input.fetchPage);
    const walked = await walkShopifyCollectionJson({
      fetchPage,
      config,
      handle,
      timeoutMs: input.timeoutMs,
      signal: input.signal,
    });
    const products = await hydrateShopifyWalkCurrency({
      config,
      handle,
      products: walked.products,
      fetchPage,
      timeoutMs: input.timeoutMs,
      signal: input.signal,
    });
    rememberShopifyProducts(config.sourceId, products);
    noteShopifyCollectionWalk({
      sourceId: config.sourceId,
      handle,
      complete: walked.complete,
      identity: walked.identity,
      products,
      pagesRead: walked.pagesRead,
      terminalPage: walked.terminalPage,
      terminalPageSize: walked.terminalPageSize,
      completion: walked.completion,
    });
    // The collection walk already finished. The worker batch limits extraction, not this universe.
    // Identities absent from this walk are not added here.
    const families = shopifyFamilies({
      products,
      categoryKey: input.scope.kind === "category" ? input.scope.categoryKey : null,
      alreadySeen: input.alreadySeen,
      complete: walked.complete,
    });
    return {
      ok: true,
      value: {
        families,
        done: walked.complete,
        resumeUrl: walked.complete ? null : input.scope.canonicalUrl,
        ...(walked.errorCode ? { errorCode: walked.errorCode } : {}),
      },
    };
  },
  async extractFamily(input) {
    const config = shopifyConfigForDomain(input.registrableDomain);
    if (!config) return { ok: false, code: "unsupported", message: "This website has no Shopify source configuration." };
    if (input.signal?.aborted) return blocked("Product extraction was aborted.");
    const cached = evidence.get(evidenceKey(config.sourceId, input.familyId)) ?? null;
    if (cached && cached.productUrl === input.productUrl) {
      return { ok: true, value: extractedProduct(cached, null) };
    }
    const recovered = await recoverShopifyFamilyEvidence({
      config,
      familyId: input.familyId,
      productUrl: input.productUrl,
      fetchPage: input.fetchPage,
      timeoutMs: input.timeoutMs,
      signal: input.signal,
      categoryUrls: input.categoryUrls ?? [],
    });
    if (recovered === "aborted") return blocked("Product extraction was aborted.");
    if (!recovered) {
      return blocked("Shopify variant evidence is taken from the collection payload.");
    }
    return { ok: true, value: extractedProduct(recovered, null) };
  },
};

/**
 * V1 enumeration hydrates currency only when ranking is not provided.
 * Pamela Scott keeps its existing JSON-only enumeration and ranking-walk currency.
 */
async function hydrateShopifyWalkCurrency(input: {
  config: ShopifySourceConfig;
  handle: string;
  products: readonly ShopifyNormalizedProduct[];
  fetchPage: MonitorPageFetch;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<ShopifyNormalizedProduct[]> {
  if (shopifyRankingAcquisition(input.config) !== "not_provided") {
    return input.products.map((product) => ({ ...product }));
  }
  const currency = await readShopifyCollectionCurrency({
    fetchPage: input.fetchPage,
    config: input.config,
    handle: input.handle,
    timeoutMs: input.timeoutMs,
    signal: input.signal,
  });
  return attachShopifyCurrency(input.products, currency);
}

/**
 * One bounded collection-JSON walk after the in-process map was lost.
 * A walk already attempted in this process is not repeated.
 * A product whose URL does not match the cursor is not used.
 */
async function recoverShopifyFamilyEvidence(input: {
  config: ShopifySourceConfig;
  familyId: string;
  productUrl: string;
  fetchPage: MonitorPageFetch;
  timeoutMs: number;
  signal?: AbortSignal;
  categoryUrls: readonly string[];
}): Promise<ShopifyNormalizedProduct | "aborted" | null> {
  const handles = [
    ...new Set(
      input.categoryUrls
        .map((url) => shopifyCollectionHandle(url, input.config))
        .filter((handle): handle is string => typeof handle === "string" && handle.length > 0),
    ),
  ];
  if (handles.length === 0) return null;
  const fetchPage = paceShopifyFetch(input.fetchPage);
  for (const handle of handles) {
    const cached = evidence.get(evidenceKey(input.config.sourceId, input.familyId)) ?? null;
    if (cached && cached.productUrl === input.productUrl) return cached;
    if (shopifyCollectionWalkAttempted(input.config.sourceId, handle)) continue;
    if (input.signal?.aborted) return "aborted";
    const walked = await walkShopifyCollectionJson({
      fetchPage,
      config: input.config,
      handle,
      timeoutMs: input.timeoutMs,
      signal: input.signal,
    });
    const products = await hydrateShopifyWalkCurrency({
      config: input.config,
      handle,
      products: walked.products,
      fetchPage,
      timeoutMs: input.timeoutMs,
      signal: input.signal,
    });
    rememberShopifyProducts(input.config.sourceId, products);
    noteShopifyCollectionWalk({
      sourceId: input.config.sourceId,
      handle,
      complete: walked.complete,
      identity: walked.identity,
      products,
      pagesRead: walked.pagesRead,
      terminalPage: walked.terminalPage,
      terminalPageSize: walked.terminalPageSize,
      completion: walked.completion,
    });
    if (walked.errorCode === "ABORTED" || input.signal?.aborted) return "aborted";
    const recovered = evidence.get(evidenceKey(input.config.sourceId, input.familyId)) ?? null;
    if (recovered && recovered.productUrl === input.productUrl) return recovered;
  }
  return null;
}
