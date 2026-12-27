/**
 * Retailer configuration for the reusable VTEX acquisition path.
 * Extraction, pagination, and ranking presentation stay in the shared adapter.
 * Category identity is confirmed from facets at acquisition time.
 * This module does not store unresolved occupancy and does not fetch.
 */

export const VTEX_FAMILY_IDENTITIES = ["vtex_product_id"] as const;

export type VtexFamilyIdentity = (typeof VTEX_FAMILY_IDENTITIES)[number];

export const VTEX_SKU_IDENTITIES = ["vtex_item_id"] as const;

export type VtexSkuIdentity = (typeof VTEX_SKU_IDENTITIES)[number];

export const VTEX_RANKING_ACQUISITIONS = ["not_provided"] as const;

export type VtexRankingAcquisition = (typeof VTEX_RANKING_ACQUISITIONS)[number];

export const VTEX_RANKING_PRESENTATIONS = ["unsupported"] as const;

export type VtexRankingPresentation = (typeof VTEX_RANKING_PRESENTATIONS)[number];

export const VTEX_CURRENCY_AUTHORITIES = ["segments"] as const;

export type VtexCurrencyAuthority = (typeof VTEX_CURRENCY_AUTHORITIES)[number];

export type VtexCategoryConfig = {
  categoryId: string;
  /** Storefront path, including the leading slash. */
  path: string;
  label: string;
};

export type VtexSourceConfig = {
  sourceId: string;
  displayName: string;
  registrableDomain: string;
  /** Public storefront origin. Product and category URLs are built from it. */
  storefrontOrigin: string;
  vtexAccount: string;
  /** One VTEX product id is one commercial family. A shared Style code is not a join. */
  familyIdentity: VtexFamilyIdentity;
  skuIdentity: VtexSkuIdentity;
  categories: readonly VtexCategoryConfig[];
  pageSize: 10;
  rankingAcquisition: VtexRankingAcquisition;
  rankingPresentation: VtexRankingPresentation;
  currencyAuthority: VtexCurrencyAuthority;
  /**
   * When set, price and availability come only from that seller.
   * A missing or duplicated match stays unknown. There is no fallback seller.
   */
  expectedSellerId?: string;
};

export const DUNNES_STORES_CATEGORIES = [
  { categoryId: "84", path: "/women/clothing/dresses", label: "Dresses" },
  { categoryId: "36", path: "/women/clothing/tops-t-shirts-and-vests/tops", label: "Tops" },
  { categoryId: "135", path: "/women/clothing/blouses-and-shirts", label: "Blouses & Shirts" },
  { categoryId: "137", path: "/women/clothing/jumpers-and-cardigans", label: "Jumpers & Cardigans" },
  { categoryId: "132", path: "/women/clothing/jeans", label: "Jeans" },
  { categoryId: "37", path: "/women/clothing/trousers", label: "Trousers" },
  { categoryId: "131", path: "/women/clothing/skirts", label: "Skirts" },
  { categoryId: "64", path: "/women/clothing/crop-trousers-and-shorts/shorts", label: "Shorts" },
  { categoryId: "38", path: "/women/clothing/coats-and-jackets", label: "Coats & Jackets" },
  { categoryId: "129", path: "/women/clothing/blazers", label: "Blazers" },
  { categoryId: "66", path: "/women/clothing/fleece-hoodies-and-sweatshirts", label: "Fleece, Hoodies & Sweatshirts" },
  { categoryId: "61", path: "/women/clothing/joggers-and-leggings", label: "Joggers & Leggings" },
] as const satisfies readonly VtexCategoryConfig[];

export const DUNNES_STORES_VTEX: VtexSourceConfig = {
  sourceId: "dunnes-stores",
  displayName: "Dunnes Stores",
  registrableDomain: "dunnesstores.com",
  storefrontOrigin: "https://www.dunnesstores.com",
  vtexAccount: "dunnesstores",
  familyIdentity: "vtex_product_id",
  skuIdentity: "vtex_item_id",
  categories: DUNNES_STORES_CATEGORIES,
  pageSize: 10,
  rankingAcquisition: "not_provided",
  rankingPresentation: "unsupported",
  currencyAuthority: "segments",
  expectedSellerId: "1",
};

const CONFIGS: readonly VtexSourceConfig[] = [DUNNES_STORES_VTEX];

export function vtexConfigFor(sourceId: string): VtexSourceConfig | null {
  return CONFIGS.find((config) => config.sourceId === sourceId) ?? null;
}

export function vtexConfigForDomain(registrableDomain: string): VtexSourceConfig | null {
  const host = registrableDomain.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  return CONFIGS.find((config) => config.registrableDomain === host) ?? null;
}

export function vtexRankingAcquisition(config: VtexSourceConfig): VtexRankingAcquisition {
  return config.rankingAcquisition;
}

/** Customer ranking wording when acquisition is disabled. */
export function vtexRankingPresentation(config: VtexSourceConfig): VtexRankingPresentation {
  return config.rankingPresentation;
}

export function vtexCategoryDisplayName(config: VtexSourceConfig, path: string): string | null {
  const normalized = normalizeCategoryPath(path);
  const match = config.categories.find((category) => normalizeCategoryPath(category.path) === normalized);
  return match?.label ?? null;
}

/** Source-configured customer label for a VTEX category path, when one retailer owns that path. */
export function vtexCategoryLabelForPath(path: string): string | null {
  const normalized = normalizeCategoryPath(path);
  if (!normalized) return null;
  for (const config of CONFIGS) {
    const label = vtexCategoryDisplayName(config, normalized);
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

export function vtexCategoryPath(rawUrl: string, config: VtexSourceConfig): string | null {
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

export function vtexCategoryConfig(config: VtexSourceConfig, path: string): VtexCategoryConfig | null {
  const normalized = normalizeCategoryPath(path);
  return config.categories.find((category) => normalizeCategoryPath(category.path) === normalized) ?? null;
}

export function vtexCategoryCanonicalUrl(config: VtexSourceConfig, path: string): string {
  return `${config.storefrontOrigin}${normalizeCategoryPath(path)}`;
}

export function vtexFacetsMap(path: string): string {
  const segments = normalizeCategoryPath(path).split("/").filter(Boolean);
  return segments.map(() => "c").join(",");
}
