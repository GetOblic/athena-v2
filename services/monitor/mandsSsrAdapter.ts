/**
 * Marks & Spencer SSR production adapter.
 * Listing enumeration discovers parents. extractFamily hydrates one parent PDP.
 * This adapter is not listing-hydrated.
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
  paceMandsSsrFetch,
  rebuildMandsSsrListingEvidence,
  walkMandsSsrCategory,
} from "@/services/monitor/mandsSsrAcquisition";
import {
  mandsSsrCategoryCanonicalUrl,
  mandsSsrCategoryDisplayName,
  mandsSsrCategoryPath,
  mandsSsrConfigFor,
  mandsSsrConfigForDomain,
  mandsSsrListingPageNumber,
  parseMandsSsrProductPath,
  type MandsSsrSourceConfig,
} from "@/services/monitor/mandsSsrConfig";
import { parseMandsSsrProductDetails, type MandsSsrNormalizedProduct } from "@/services/monitor/mandsSsrProduct";

function blocked(message: string): MonitorAdapterResult<never> {
  return { ok: false, code: "fetch_failed", message };
}

function categoriesFor(config: MandsSsrSourceConfig): MonitorAdapterCategory[] {
  return config.categories.map((category) => ({
    displayName: mandsSsrCategoryDisplayName(config, category.path) ?? presentCategoryLabel(category.path),
    canonicalUrl: mandsSsrCategoryCanonicalUrl(config, category.path),
    parentCategoryKey: null,
  }));
}

export function mandsSsrAssignedCategoryLabel(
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

function extractedProduct(product: MandsSsrNormalizedProduct, category: string | null): MonitorExtractedProduct {
  return {
    familyId: product.productId,
    productUrl: product.productUrl,
    productName: product.title,
    category,
    priceAmount: product.sharedPriceAmount,
    currency: product.currency,
    colorPatternNames: product.colorNames.length > 0 ? product.colorNames : null,
    colorPatternIds: product.colorIds.length > 0 ? product.colorIds : null,
    distinctVariationCount: product.colorIds.length,
    sizes: product.sizes.length > 0 ? product.sizes : null,
    lengths: null,
    imageUrl: product.imageUrl,
  };
}

function canonicalParentUrl(rawUrl: string, config: MandsSsrSourceConfig, familyId: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  if (host !== config.registrableDomain) return null;
  const numeric = familyId.startsWith("P") ? familyId.slice(1) : "";
  const path = decodeURIComponent(parsed.pathname);
  const identity = parseMandsSsrProductPath(path);
  if (!numeric || !identity.ok || identity.identity.numericId !== numeric) return null;
  return `${config.storefrontOrigin}${path}`;
}

async function hydrateParent(input: {
  config: MandsSsrSourceConfig;
  familyId: string;
  productUrl: string;
  listingColourwayIds: readonly string[];
  fetchPage: MonitorPageFetch;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<MonitorAdapterResult<MonitorExtractedProduct>> {
  if (input.signal?.aborted) return blocked("Product extraction was aborted.");
  const fetched = await input.fetchPage({
    url: input.productUrl,
    registrableDomain: input.config.registrableDomain,
    timeoutMs: input.timeoutMs,
    signal: input.signal,
    purpose: "product_detail",
  });
  if (!fetched.ok || !fetched.bodyText) {
    return blocked(fetched.errorCode === "ABORTED" ? "Product extraction was aborted." : "Parent PDP hydration failed.");
  }
  const parsed = parseMandsSsrProductDetails({
    html: fetched.bodyText,
    productUrl: input.productUrl,
    expectedFamilyId: input.familyId,
    discoveredColourwayIds: input.listingColourwayIds,
  });
  if (!parsed.ok) {
    return blocked(
      parsed.reason === "missing_colourway"
        ? "A discovered listing colourway is missing from the hydrated parent."
        : "Parent PDP evidence is incomplete or conflicting.",
    );
  }
  return { ok: true, value: extractedProduct(parsed.product, null) };
}

export const mandsSsrProductionAdapter: MonitorProductionAdapter = {
  id: "mands-ssr",
  version: MONITOR_ADAPTER_VERSION,
  recognizes(sourceId: string): boolean {
    return mandsSsrConfigFor(sourceId) != null;
  },
  async discoverCategories(input) {
    const config = mandsSsrConfigForDomain(input.registrableDomain);
    if (!config) return { ok: false, code: "unsupported", message: "This website has no Marks & Spencer SSR configuration." };
    if (input.signal?.aborted) return blocked("Category discovery was aborted.");
    const categories = categoriesFor(config);
    return { ok: true, value: { categories, complete: categories.length > 0 } };
  },
  async enumerateScope(input) {
    const config = mandsSsrConfigForDomain(input.registrableDomain);
    if (!config) return { ok: false, code: "unsupported", message: "This website has no Marks & Spencer SSR configuration." };
    if (input.scope.kind !== "category") {
      return {
        ok: false,
        code: "unsupported",
        message: "Marks & Spencer acquisition walks a configured category, not an unbounded catalog.",
      };
    }
    const path = mandsSsrCategoryPath(input.scope.canonicalUrl, config);
    if (!path) return blocked("The category is outside the configured Marks & Spencer taxonomy.");
    if (input.resumeUrl) {
      const resumePage = mandsSsrListingPageNumber(input.resumeUrl, config, path);
      if (resumePage == null) return blocked("The listing resume URL is outside the configured category.");
    }
    const fetchPage = paceMandsSsrFetch(input.fetchPage);
    const walked = await walkMandsSsrCategory({
      fetchPage,
      config,
      path,
      timeoutMs: input.timeoutMs,
      signal: input.signal,
      resumeUrl: input.resumeUrl,
      familyLimit: input.familyLimit,
      alreadySeen: input.alreadySeen,
      alreadySeenListingIds: input.alreadySeenListingIds,
      alreadySeenFamilyUrls: input.alreadySeenFamilyUrls,
      alreadySeenFamilyColourwayIds: input.alreadySeenFamilyColourwayIds,
      persistedWalk: input.persistedListingWalk,
    });
    const families: MonitorAdapterFamilyRef[] = walked.families.map((family) => ({
      familyId: family.familyId,
      productUrl: family.productUrl,
      categoryKey: input.scope.kind === "category" ? input.scope.categoryKey : null,
      listingColourwayIds: family.listingColourwayIds,
    }));
    return {
      ok: true,
      value: {
        families,
        done: walked.done,
        resumeUrl: walked.done ? null : walked.resumeUrl,
        traversalComplete: walked.traversalComplete,
        coverageQualification: walked.coverageQualification,
        listingWalk: walked.listingWalk,
        ...(walked.errorCode ? { errorCode: walked.errorCode } : {}),
        ...(walked.diagnostic ? { failureDiagnostic: walked.diagnostic } : {}),
      },
    };
  },
  async extractFamily(input) {
    const config = mandsSsrConfigForDomain(input.registrableDomain);
    if (!config) return { ok: false, code: "unsupported", message: "This website has no Marks & Spencer SSR configuration." };
    if (input.signal?.aborted) return blocked("Product extraction was aborted.");
    const productUrl = canonicalParentUrl(input.productUrl, config, input.familyId);
    if (!productUrl) return blocked("The parent product URL is not a canonical CLP or HBP identity.");
    let listingColourwayIds = [...(input.listingColourwayIds ?? [])].filter((id) => id.trim().length > 0);
    if (listingColourwayIds.length === 0) {
      const rebuilt = await recoverListingEvidence({
        config,
        familyId: input.familyId,
        fetchPage: paceMandsSsrFetch(input.fetchPage),
        timeoutMs: input.timeoutMs,
        signal: input.signal,
        categoryUrls: input.categoryUrls ?? [],
      });
      if (rebuilt === "aborted") return blocked("Product extraction was aborted.");
      if (!rebuilt) return blocked("Discovered listing colourway evidence is missing.");
      if (rebuilt.productUrl !== productUrl) return blocked("Rebuilt parent identity does not match the discovered parent URL.");
      listingColourwayIds = rebuilt.listingColourwayIds;
    }
    return hydrateParent({
      config,
      familyId: input.familyId,
      productUrl,
      listingColourwayIds,
      fetchPage: paceMandsSsrFetch(input.fetchPage),
      timeoutMs: input.timeoutMs,
      signal: input.signal,
    });
  },
};

async function recoverListingEvidence(input: {
  config: MandsSsrSourceConfig;
  familyId: string;
  fetchPage: MonitorPageFetch;
  timeoutMs: number;
  signal?: AbortSignal;
  categoryUrls: readonly string[];
}): Promise<{ productUrl: string; listingColourwayIds: string[] } | "aborted" | null> {
  const paths = [
    ...new Set(
      input.categoryUrls
        .map((url) => mandsSsrCategoryPath(url, input.config))
        .filter((path): path is string => typeof path === "string" && path.length > 0),
    ),
  ];
  if (paths.length === 0) return null;
  for (const path of paths) {
    if (input.signal?.aborted) return "aborted";
    const recovered = await rebuildMandsSsrListingEvidence({
      fetchPage: input.fetchPage,
      config: input.config,
      path,
      timeoutMs: input.timeoutMs,
      signal: input.signal,
      familyId: input.familyId,
    });
    if (input.signal?.aborted) return "aborted";
    if (recovered) return recovered;
  }
  return null;
}
