/**
 * Reusable Shopify production adapter.
 * Category handles come from the source configuration.
 * Variant evidence comes from the collection payload already read during enumeration.
 */

import type {
  MonitorAdapterCategory,
  MonitorAdapterResult,
  MonitorExtractedProduct,
  MonitorPageFetch,
  MonitorProductionAdapter,
} from "@/services/monitor/monitorAdapter";
import { MONITOR_ADAPTER_VERSION } from "@/services/monitor/monitorTypes";
import {
  acquireShopifyCategory,
  paceShopifyFetch,
  walkShopifyCollectionJson,
  type ShopifyCategoryAcquisition,
} from "@/services/monitor/shopifyAcquisition";
import {
  shopifyCollectionHandle,
  shopifyConfigFor,
  shopifyConfigForDomain,
  type ShopifySourceConfig,
} from "@/services/monitor/shopifyConfig";
import type { ShopifyNormalizedProduct } from "@/services/monitor/shopifyProduct";

const evidence = new Map<string, ShopifyNormalizedProduct>();

function evidenceKey(sourceId: string, productId: string): string {
  return `${sourceId}\u0000${productId}`;
}

export function rememberShopifyProducts(sourceId: string, products: readonly ShopifyNormalizedProduct[]): void {
  for (const product of products) evidence.set(evidenceKey(sourceId, product.productId), product);
}

export function clearShopifyProductEvidence(): void {
  evidence.clear();
}

function blocked(message: string): MonitorAdapterResult<never> {
  return { ok: false, code: "fetch_failed", message };
}

function categoriesFor(config: ShopifySourceConfig): MonitorAdapterCategory[] {
  return config.collectionHandles.map((handle) => ({
    displayName: handle,
    canonicalUrl: `${config.storefrontOrigin}/collections/${handle}`,
    parentCategoryKey: null,
  }));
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
    const walked = await walkShopifyCollectionJson({
      fetchPage: paceShopifyFetch(input.fetchPage),
      config,
      handle,
      timeoutMs: input.timeoutMs,
      signal: input.signal,
    });
    rememberShopifyProducts(config.sourceId, walked.products);
    // The collection walk already finished. The worker batch limits extraction, not this universe.
    const families = walked.products
      .filter((product) => !input.alreadySeen.has(product.productId))
      .map((product) => ({
        familyId: product.productId,
        productUrl: product.productUrl,
        categoryKey: input.scope.kind === "category" ? input.scope.categoryKey : null,
      }));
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
    const product = evidence.get(evidenceKey(config.sourceId, input.familyId)) ?? null;
    if (!product || product.productUrl !== input.productUrl) {
      return blocked("Shopify variant evidence is taken from the collection payload.");
    }
    return { ok: true, value: extractedProduct(product, null) };
  },
};
