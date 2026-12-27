/**
 * Retailer configuration for the Marks & Spencer same-origin SSR acquisition path.
 * Category identity is the listing path plus the confirmed SubCategory identifier.
 * This module does not fetch and does not store unresolved occupancy.
 */

export const MANDS_SSR_FAMILY_IDENTITIES = ["product_external_id"] as const;

export type MandsSsrFamilyIdentity = (typeof MANDS_SSR_FAMILY_IDENTITIES)[number];

export const MANDS_SSR_COLOURWAY_IDENTITIES = ["listing_hit_id"] as const;

export type MandsSsrColourwayIdentity = (typeof MANDS_SSR_COLOURWAY_IDENTITIES)[number];

export const MANDS_SSR_SKU_IDENTITIES = ["pdp_sku_id"] as const;

export type MandsSsrSkuIdentity = (typeof MANDS_SSR_SKU_IDENTITIES)[number];

export const MANDS_SSR_RANKING_ACQUISITIONS = ["not_provided"] as const;

export type MandsSsrRankingAcquisition = (typeof MANDS_SSR_RANKING_ACQUISITIONS)[number];

export const MANDS_SSR_RANKING_PRESENTATIONS = ["unsupported"] as const;

export type MandsSsrRankingPresentation = (typeof MANDS_SSR_RANKING_PRESENTATIONS)[number];

export const MANDS_SSR_PAGE_SIZE = 48 as const;

export const MANDS_SSR_MAX_RESPONSE_BYTES = 3_000_000 as const;

export type MandsSsrCategoryConfig = {
  categoryId: string;
  /** Storefront path, including the leading slash. */
  path: string;
  label: string;
};

export type MandsSsrSourceConfig = {
  sourceId: string;
  displayName: string;
  registrableDomain: string;
  storefrontOrigin: string;
  familyIdentity: MandsSsrFamilyIdentity;
  colourwayIdentity: MandsSsrColourwayIdentity;
  skuIdentity: MandsSsrSkuIdentity;
  categories: readonly MandsSsrCategoryConfig[];
  pageSize: typeof MANDS_SSR_PAGE_SIZE;
  rankingAcquisition: MandsSsrRankingAcquisition;
  rankingPresentation: MandsSsrRankingPresentation;
  maxResponseBytes: typeof MANDS_SSR_MAX_RESPONSE_BYTES;
  primaryMarket: "United Kingdom";
  referenceCurrency: "GBP";
};

/**
 * Fifteen listing-confirmed women's apparel categories.
 * Co-ords stays deferred: captured listing evidence is mostly DS outfit identities.
 */
export const MARKS_AND_SPENCER_CATEGORIES = [
  { categoryId: "SubCategory_429", path: "/l/women/dresses", label: "Dresses" },
  { categoryId: "SubCategory_48481331", path: "/l/women/jumpsuits", label: "Jumpsuits" },
  { categoryId: "SubCategory_26950246", path: "/l/women/tops", label: "Tops" },
  { categoryId: "SubCategory_26950251", path: "/l/women/tops/shirts-and-blouses", label: "Shirts & Blouses" },
  { categoryId: "SubCategory_26950272", path: "/l/women/tops/tshirts", label: "T-shirts" },
  { categoryId: "SubCategory_431", path: "/l/women/knitwear/jumpers", label: "Jumpers" },
  { categoryId: "SubCategory_5808159", path: "/l/women/knitwear/cardigans", label: "Cardigans" },
  { categoryId: "SubCategory_19441866", path: "/l/women/knitwear/sweatshirts", label: "Sweatshirts" },
  { categoryId: "SubCategory_26759315", path: "/l/women/jeans", label: "Jeans" },
  { categoryId: "SubCategory_26762502", path: "/l/women/trousers", label: "Trousers" },
  { categoryId: "SubCategory_32033615", path: "/l/women/trousers/joggers", label: "Joggers" },
  { categoryId: "SubCategory_434", path: "/l/women/skirts", label: "Skirts" },
  { categoryId: "SubCategory_26762043", path: "/l/women/shorts", label: "Shorts" },
  { categoryId: "SubCategory_428", path: "/l/women/coats-and-jackets", label: "Coats & Jackets" },
  { categoryId: "SubCategory_56696675", path: "/l/women/coats-and-jackets/blazers", label: "Blazers" },
] as const satisfies readonly MandsSsrCategoryConfig[];

export const MARKS_AND_SPENCER_SSR: MandsSsrSourceConfig = {
  sourceId: "marks-and-spencer",
  displayName: "Marks & Spencer",
  registrableDomain: "marksandspencer.com",
  storefrontOrigin: "https://www.marksandspencer.com",
  familyIdentity: "product_external_id",
  colourwayIdentity: "listing_hit_id",
  skuIdentity: "pdp_sku_id",
  categories: MARKS_AND_SPENCER_CATEGORIES,
  pageSize: MANDS_SSR_PAGE_SIZE,
  rankingAcquisition: "not_provided",
  rankingPresentation: "unsupported",
  maxResponseBytes: MANDS_SSR_MAX_RESPONSE_BYTES,
  primaryMarket: "United Kingdom",
  referenceCurrency: "GBP",
};

const CONFIGS: readonly MandsSsrSourceConfig[] = [MARKS_AND_SPENCER_SSR];

export function mandsSsrConfigFor(sourceId: string): MandsSsrSourceConfig | null {
  return CONFIGS.find((config) => config.sourceId === sourceId) ?? null;
}

export function mandsSsrConfigForDomain(registrableDomain: string): MandsSsrSourceConfig | null {
  const host = registrableDomain.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  return CONFIGS.find((config) => config.registrableDomain === host) ?? null;
}

export function mandsSsrRankingAcquisition(config: MandsSsrSourceConfig): MandsSsrRankingAcquisition {
  return config.rankingAcquisition;
}

/** Customer ranking wording when acquisition is disabled. */
export function mandsSsrRankingPresentation(config: MandsSsrSourceConfig): MandsSsrRankingPresentation {
  return config.rankingPresentation;
}

export function mandsSsrCategoryDisplayName(config: MandsSsrSourceConfig, path: string): string | null {
  const normalized = normalizeCategoryPath(path);
  const match = config.categories.find((category) => normalizeCategoryPath(category.path) === normalized);
  return match?.label ?? null;
}

/** Source-configured customer label for an M&S category path, when one retailer owns that path. */
export function mandsSsrCategoryLabelForPath(path: string): string | null {
  const normalized = normalizeCategoryPath(path);
  if (!normalized) return null;
  for (const config of CONFIGS) {
    const label = mandsSsrCategoryDisplayName(config, normalized);
    if (label) return label;
  }
  return null;
}

export function normalizeCategoryPath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  let path = trimmed;
  try {
    if (/^https?:\/\//i.test(trimmed)) path = decodeURIComponent(new URL(trimmed).pathname);
  } catch {
    path = trimmed;
  }
  const collapsed = `/${path.replace(/^\/+/, "").replace(/\/+$/, "")}`.toLowerCase();
  return collapsed === "/" ? "" : collapsed;
}

export function mandsSsrCategoryPath(rawUrl: string, config: MandsSsrSourceConfig): string | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  if (host !== config.registrableDomain) return null;
  const path = normalizeCategoryPath(parsed.pathname);
  return config.categories.some((category) => normalizeCategoryPath(category.path) === path) ? path : null;
}

export function mandsSsrCategoryConfig(config: MandsSsrSourceConfig, path: string): MandsSsrCategoryConfig | null {
  const normalized = normalizeCategoryPath(path);
  return config.categories.find((category) => normalizeCategoryPath(category.path) === normalized) ?? null;
}

export function mandsSsrCategoryCanonicalUrl(config: MandsSsrSourceConfig, path: string): string {
  return `${config.storefrontOrigin}${normalizeCategoryPath(path)}`;
}

export function mandsSsrListingPageUrl(config: MandsSsrSourceConfig, path: string, page: number): string {
  const canonical = mandsSsrCategoryCanonicalUrl(config, path);
  return page <= 1 ? canonical : `${canonical}?page=${page}`;
}

export function mandsSsrListingPageNumber(rawUrl: string, config: MandsSsrSourceConfig, path: string): number | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.hash) return null;
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  if (host !== config.registrableDomain) return null;
  if (normalizeCategoryPath(parsed.pathname) !== normalizeCategoryPath(path)) return null;
  const keys = [...parsed.searchParams.keys()];
  if (keys.length === 0) return 1;
  if (keys.length !== 1 || keys[0] !== "page") return null;
  const page = parsed.searchParams.get("page") ?? "";
  if (!/^[1-9]\d*$/.test(page)) return null;
  return Number(page);
}

export function parentNumericId(productExternalId: string): string | null {
  const match = productExternalId.trim().match(/^P([1-9]\d*)$/);
  return match?.[1] ?? null;
}

export const MANDS_SSR_URL_CLASSES = ["clp", "hbp"] as const;

export type MandsSsrUrlClass = (typeof MANDS_SSR_URL_CLASSES)[number];

export function mandsSsrTypeCodeForUrlClass(urlClass: MandsSsrUrlClass): "cl" | "hb" {
  return urlClass === "hbp" ? "hb" : "cl";
}

export function mandsSsrUrlClassForTypeCode(typeCode: string): MandsSsrUrlClass | null {
  const normalized = typeCode.trim().toLowerCase();
  if (normalized === "cl") return "clp";
  if (normalized === "hb") return "hbp";
  return null;
}

export type MandsSsrProductPathIdentity = {
  slug: string;
  numericId: string;
  urlClass: MandsSsrUrlClass;
};

/**
 * Class-preserving parent identity from a storefront product path.
 * Numeric similarity alone is not identity: CLP and HBP stay distinct classes.
 */
export function parseMandsSsrProductPath(seoPath: string):
  | { ok: true; identity: MandsSsrProductPathIdentity }
  | { ok: false; kind: "unsupported" | "malformed" } {
  const path = (seoPath.split("?")[0] ?? "").trim();
  if (!path) return { ok: false, kind: "malformed" };
  const supported = path.match(/^\/([^/]+)\/p\/(clp|hbp)([1-9]\d*)$/i);
  if (supported?.[1] && supported[2] && supported[3]) {
    return {
      ok: true,
      identity: {
        slug: supported[1],
        numericId: supported[3],
        urlClass: supported[2].toLowerCase() as MandsSsrUrlClass,
      },
    };
  }
  if (/\/p\/ds[0-9a-f]+$/i.test(path) || /\/p\/[a-z]+[0-9a-z]+$/i.test(path)) {
    return { ok: false, kind: "unsupported" };
  }
  return { ok: false, kind: "malformed" };
}

export function mandsSsrParentCanonicalUrl(
  origin: string,
  slug: string,
  parentId: string,
  urlClass: MandsSsrUrlClass = "clp",
): string | null {
  const numeric = parentNumericId(parentId) ?? (/^[1-9]\d*$/.test(parentId) ? parentId : null);
  const cleanSlug = slug.replace(/^\/+|\/+$/g, "");
  if (!numeric || !cleanSlug || /[/?#]/.test(cleanSlug)) return null;
  if (urlClass !== "clp" && urlClass !== "hbp") return null;
  return `${origin}/${cleanSlug}/p/${urlClass}${numeric}`;
}

/** Unpaged category canonical, or that canonical plus the exact expected page query. */
export function mandsSsrAcceptedListingCanonical(
  canonical: string,
  config: MandsSsrSourceConfig,
  path: string,
  expectedPage: number,
): boolean {
  const base = mandsSsrCategoryCanonicalUrl(config, path);
  if (canonical === base) return true;
  return Number.isInteger(expectedPage) && expectedPage >= 1 && canonical === `${base}?page=${expectedPage}`;
}
