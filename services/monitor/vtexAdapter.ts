/**
 * Reusable VTEX production adapter.
 * Category paths come from the source configuration.
 * SKU evidence comes from the Catalog Search payload already read during enumeration.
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
  acquireVtexCategory,
  noteVtexCategoryWalk,
  paceVtexFetch,
  readVtexSegmentsCurrency,
  resetVtexCategoryWalks,
  vtexCategoryWalkAttempted,
  walkVtexCategorySearch,
  type VtexCategoryAcquisition,
} from "@/services/monitor/vtexAcquisition";
import {
  vtexCategoryCanonicalUrl,
  vtexCategoryDisplayName,
  vtexCategoryPath,
  vtexConfigFor,
  vtexConfigForDomain,
  type VtexSourceConfig,
} from "@/services/monitor/vtexConfig";
import { attachVtexCurrency, type VtexNormalizedProduct } from "@/services/monitor/vtexProduct";

const evidence = new Map<string, VtexNormalizedProduct>();
let boundExecutionId: string | null = null;

function evidenceKey(sourceId: string, productId: string): string {
  return `${sourceId}\u0000${productId}`;
}

export function rememberVtexProducts(sourceId: string, products: readonly VtexNormalizedProduct[]): void {
  for (const product of products) evidence.set(evidenceKey(sourceId, product.productId), product);
}

export function clearVtexProductEvidence(): void {
  evidence.clear();
  resetVtexCategoryWalks();
  boundExecutionId = null;
}

/**
 * Same execution keeps listing-hydrated evidence across a normal yield.
 * A different job drops it. An unexpected process restart starts empty.
 */
export function bindVtexEvidenceExecution(jobId: string): void {
  if (boundExecutionId === jobId) return;
  boundExecutionId = jobId;
  evidence.clear();
  resetVtexCategoryWalks();
}

function blocked(message: string): MonitorAdapterResult<never> {
  return { ok: false, code: "fetch_failed", message };
}

function categoriesFor(config: VtexSourceConfig): MonitorAdapterCategory[] {
  return config.categories.map((category) => ({
    displayName: vtexCategoryDisplayName(config, category.path) ?? presentCategoryLabel(category.path),
    canonicalUrl: vtexCategoryCanonicalUrl(config, category.path),
    parentCategoryKey: null,
  }));
}

/**
 * Display name for the categories assigned to one family.
 * Uses the stored category label contract. Multiple assigned categories stay together.
 * A missing label stays null. This does not invent a retailer-specific name.
 */
export function vtexAssignedCategoryLabel(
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

function vtexFamilies(input: {
  products: readonly VtexNormalizedProduct[];
  categoryKey: string | null;
  alreadySeen: ReadonlySet<string>;
  complete: boolean;
}): MonitorAdapterFamilyRef[] {
  const seen = new Set<string>();
  const families: MonitorAdapterFamilyRef[] = [];
  for (const product of input.products) {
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

function extractedProduct(product: VtexNormalizedProduct, category: string | null): MonitorExtractedProduct {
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

export async function readVtexCategory(input: {
  config: VtexSourceConfig;
  categoryUrl: string;
  fetchPage: MonitorPageFetch;
  timeoutMs: number;
  signal?: AbortSignal;
  requestGapMs?: number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<VtexCategoryAcquisition> {
  const acquired = await acquireVtexCategory(input);
  rememberVtexProducts(input.config.sourceId, acquired.products);
  return acquired;
}

async function hydrateWalkCurrency(input: {
  config: VtexSourceConfig;
  products: readonly VtexNormalizedProduct[];
  fetchPage: MonitorPageFetch;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<VtexNormalizedProduct[]> {
  const currency = await readVtexSegmentsCurrency({
    fetchPage: input.fetchPage,
    config: input.config,
    timeoutMs: input.timeoutMs,
    signal: input.signal,
  });
  return attachVtexCurrency(input.products, currency);
}

export const vtexProductionAdapter: MonitorProductionAdapter = {
  id: "vtex",
  version: MONITOR_ADAPTER_VERSION,
  recognizes(sourceId: string): boolean {
    return vtexConfigFor(sourceId) != null;
  },
  async discoverCategories(input) {
    const config = vtexConfigForDomain(input.registrableDomain);
    if (!config) return { ok: false, code: "unsupported", message: "This website has no VTEX source configuration." };
    if (input.signal?.aborted) return blocked("Category discovery was aborted.");
    const categories = categoriesFor(config);
    return { ok: true, value: { categories, complete: categories.length > 0 } };
  },
  async enumerateScope(input) {
    const config = vtexConfigForDomain(input.registrableDomain);
    if (!config) return { ok: false, code: "unsupported", message: "This website has no VTEX source configuration." };
    if (input.scope.kind !== "category") {
      return {
        ok: false,
        code: "unsupported",
        message: "VTEX acquisition walks a configured category, not an unbounded catalog.",
      };
    }
    const path = vtexCategoryPath(input.scope.canonicalUrl, config);
    if (!path) return blocked("The category is outside the configured VTEX taxonomy.");
    const fetchPage = paceVtexFetch(input.fetchPage);
    const walked = await walkVtexCategorySearch({
      fetchPage,
      config,
      path,
      timeoutMs: input.timeoutMs,
      signal: input.signal,
    });
    const products = await hydrateWalkCurrency({
      config,
      products: walked.products,
      fetchPage,
      timeoutMs: input.timeoutMs,
      signal: input.signal,
    });
    rememberVtexProducts(config.sourceId, products);
    noteVtexCategoryWalk({
      sourceId: config.sourceId,
      path,
      complete: walked.complete,
      identity: walked.identity,
      products,
      pagesRead: walked.pagesRead,
      terminalPage: walked.terminalPage,
      terminalPageSize: walked.terminalPageSize,
      completion: walked.completion,
    });
    const families = vtexFamilies({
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
    const config = vtexConfigForDomain(input.registrableDomain);
    if (!config) return { ok: false, code: "unsupported", message: "This website has no VTEX source configuration." };
    if (input.signal?.aborted) return blocked("Product extraction was aborted.");
    const cached = evidence.get(evidenceKey(config.sourceId, input.familyId)) ?? null;
    if (cached && cached.productUrl === input.productUrl) {
      return { ok: true, value: extractedProduct(cached, null) };
    }
    const recovered = await recoverVtexFamilyEvidence({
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
      return blocked("VTEX SKU evidence is taken from the Catalog Search payload.");
    }
    return { ok: true, value: extractedProduct(recovered, null) };
  },
};

async function recoverVtexFamilyEvidence(input: {
  config: VtexSourceConfig;
  familyId: string;
  productUrl: string;
  fetchPage: MonitorPageFetch;
  timeoutMs: number;
  signal?: AbortSignal;
  categoryUrls: readonly string[];
}): Promise<VtexNormalizedProduct | "aborted" | null> {
  const paths = [
    ...new Set(
      input.categoryUrls
        .map((url) => vtexCategoryPath(url, input.config))
        .filter((path): path is string => typeof path === "string" && path.length > 0),
    ),
  ];
  if (paths.length === 0) return null;
  const fetchPage = paceVtexFetch(input.fetchPage);
  for (const path of paths) {
    const cached = evidence.get(evidenceKey(input.config.sourceId, input.familyId)) ?? null;
    if (cached && cached.productUrl === input.productUrl) return cached;
    if (vtexCategoryWalkAttempted(input.config.sourceId, path)) continue;
    if (input.signal?.aborted) return "aborted";
    const walked = await walkVtexCategorySearch({
      fetchPage,
      config: input.config,
      path,
      timeoutMs: input.timeoutMs,
      signal: input.signal,
    });
    const products = await hydrateWalkCurrency({
      config: input.config,
      products: walked.products,
      fetchPage,
      timeoutMs: input.timeoutMs,
      signal: input.signal,
    });
    rememberVtexProducts(input.config.sourceId, products);
    noteVtexCategoryWalk({
      sourceId: input.config.sourceId,
      path,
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
