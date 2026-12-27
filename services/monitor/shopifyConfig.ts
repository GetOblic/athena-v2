/**
 * Retailer configuration for the reusable Shopify acquisition path.
 * Extraction, pagination, and popularity stay in the shared adapter.
 * Collection ids are learned from collection JSON at acquisition time.
 * This module does not store unresolved ids and does not fetch.
 */

export const SHOPIFY_FAMILY_IDENTITIES = ["shopify_product_id"] as const;

export type ShopifyFamilyIdentity = (typeof SHOPIFY_FAMILY_IDENTITIES)[number];

export const SHOPIFY_COLLECTION_COUNT_AUTHORITIES = ["declared_count", "diagnostic_only"] as const;

export type ShopifyCollectionCountAuthority = (typeof SHOPIFY_COLLECTION_COUNT_AUTHORITIES)[number];

export const SHOPIFY_RANKING_ACQUISITIONS = ["best_selling", "not_provided"] as const;

export type ShopifyRankingAcquisition = (typeof SHOPIFY_RANKING_ACQUISITIONS)[number];

export const SHOPIFY_RANKING_PRESENTATIONS = ["not_provided", "unsupported"] as const;

export type ShopifyRankingPresentation = (typeof SHOPIFY_RANKING_PRESENTATIONS)[number];

export type ShopifySourceConfig = {
  sourceId: string;
  displayName: string;
  registrableDomain: string;
  /** Public storefront origin. Product and collection URLs are built from it. */
  storefrontOrigin: string;
  colorOptionName: string;
  sizeOptionName: string;
  /** One Shopify product id is one commercial family. A shared title is not a join. */
  familyIdentity: ShopifyFamilyIdentity;
  /** Canonical collection handles. Menu nesting is not a taxonomy. */
  collectionHandles: readonly string[];
  /**
   * declared_count treats collection metadata as a completion target.
   * diagnostic_only retains the metadata count and completes on endpoint exhaustion.
   * Absent means declared_count.
   */
  collectionCountAuthority?: ShopifyCollectionCountAuthority;
  /**
   * best_selling walks the storefront ranking.
   * not_provided skips ranking and does not invent positions.
   * Absent means best_selling.
   */
  rankingAcquisition?: ShopifyRankingAcquisition;
  /**
   * Customer wording when ranking is not acquired.
   * not_provided: the retailer does not provide ranking.
   * unsupported: the retailer provides ranking Athena does not yet acquire.
   * Absent means not_provided. This does not enable ranking acquisition.
   */
  rankingPresentation?: ShopifyRankingPresentation;
  /** Explicit customer labels. Absent handles keep the shared collection-label contract. */
  collectionLabels?: Readonly<Record<string, string>>;
};

export const PAMELA_SCOTT_COLLECTION_HANDLES = [
  "jackets",
  "knits-jumpers",
  "coats-outer-wear",
  "dresses",
  "bodywarmers-and-gilets",
  "hoodies-and-sweatshirts",
  "tops",
  "blouses-shirts",
  "cardigans",
  "blazers",
  "joggers",
  "trousers",
  "jeans",
  "co-ords",
  "jumpsuits",
  "leggings",
  "skirts",
  "swimwear",
  "shorts",
  "lingerie",
] as const;

export const PAMELA_SCOTT_SHOPIFY: ShopifySourceConfig = {
  sourceId: "pamela-scott",
  displayName: "Pamela Scott",
  registrableDomain: "pamelascott.com",
  storefrontOrigin: "https://www.pamelascott.com",
  colorOptionName: "Color",
  sizeOptionName: "Size",
  familyIdentity: "shopify_product_id",
  collectionHandles: PAMELA_SCOTT_COLLECTION_HANDLES,
  collectionCountAuthority: "declared_count",
  rankingAcquisition: "best_selling",
};

export const CARRAIG_DONN_COLLECTION_HANDLES = [
  "dresses-jumpsuits",
  "womens-blazers",
  "womens-coats-jackets",
  "co-ord-collection",
  "the-denim-edit",
  "womens-jeans-trousers",
  "jumpers-cardigans",
  "shirts",
  "womens-skirts-shorts",
  "womens-hoodies-sweatshirts",
  "womens-tops-blouses",
  "athleisure",
] as const;

export const CARRAIG_DONN_SHOPIFY: ShopifySourceConfig = {
  sourceId: "carraig-donn",
  displayName: "Carraig Donn",
  registrableDomain: "carraigdonn.com",
  storefrontOrigin: "https://www.carraigdonn.com",
  colorOptionName: "Colour",
  sizeOptionName: "Size",
  familyIdentity: "shopify_product_id",
  collectionHandles: CARRAIG_DONN_COLLECTION_HANDLES,
  collectionCountAuthority: "diagnostic_only",
  rankingAcquisition: "not_provided",
  collectionLabels: {
    "dresses-jumpsuits": "Dresses & Jumpsuits",
    "womens-blazers": "Blazers",
    "womens-coats-jackets": "Coats & Jackets",
    "co-ord-collection": "Co-ords",
    "the-denim-edit": "Denim",
    "womens-jeans-trousers": "Jeans & Trousers",
    "jumpers-cardigans": "Jumpers & Cardigans",
    shirts: "Shirts",
    "womens-skirts-shorts": "Skirts & Shorts",
    "womens-hoodies-sweatshirts": "Sweatshirts & Fleeces",
    "womens-tops-blouses": "Tops & Blouses",
    athleisure: "Athleisure",
  },
};

export const MCELHINNEYS_COLLECTION_HANDLES = [
  "womens-dresses",
  "womens-jumpsuits",
  "womens-tops",
  "womens-knitwear",
  "womens-jeans",
  "womens-trousers",
  "womens-skirts",
  "womens-shorts",
  "womens-coats-jackets",
  "womens-blazers",
  "womens-hoodies-sweaters",
  "womens-suits",
] as const;

export const MCELHINNEYS_SHOPIFY: ShopifySourceConfig = {
  sourceId: "mcelhinneys",
  displayName: "McElhinneys",
  registrableDomain: "mcelhinneys.com",
  storefrontOrigin: "https://www.mcelhinneys.com",
  colorOptionName: "Colour",
  sizeOptionName: "Size",
  familyIdentity: "shopify_product_id",
  collectionHandles: MCELHINNEYS_COLLECTION_HANDLES,
  collectionCountAuthority: "diagnostic_only",
  rankingAcquisition: "not_provided",
  collectionLabels: {
    "womens-dresses": "Dresses",
    "womens-jumpsuits": "Jumpsuits",
    "womens-tops": "Tops",
    "womens-knitwear": "Knitwear",
    "womens-jeans": "Jeans",
    "womens-trousers": "Trousers",
    "womens-skirts": "Skirts",
    "womens-shorts": "Shorts",
    "womens-coats-jackets": "Coats & Jackets",
    "womens-blazers": "Blazers",
    "womens-hoodies-sweaters": "Hoodies & Sweatshirts",
    "womens-suits": "Skirt & Trouser Suits",
  },
};

export const ICLOTHING_COLLECTION_HANDLES = [
  "dresses",
  "jumpsuits",
  "tops",
  "jumpers-cardigans",
  "jeans",
  "trousers",
  "skirts",
  "shorts",
  "coats-jackets",
  "co-ords",
] as const;

export const ICLOTHING_SHOPIFY: ShopifySourceConfig = {
  sourceId: "iclothing",
  displayName: "iClothing",
  registrableDomain: "iclothing.com",
  storefrontOrigin: "https://www.iclothing.com",
  colorOptionName: "Color",
  sizeOptionName: "Size",
  familyIdentity: "shopify_product_id",
  collectionHandles: ICLOTHING_COLLECTION_HANDLES,
  collectionCountAuthority: "diagnostic_only",
  rankingAcquisition: "not_provided",
  rankingPresentation: "unsupported",
  collectionLabels: {
    dresses: "Dresses",
    jumpsuits: "Jumpsuits",
    tops: "Tops",
    "jumpers-cardigans": "Jumpers & Cardigans",
    jeans: "Jeans",
    trousers: "Trousers",
    skirts: "Skirts",
    shorts: "Shorts",
    "coats-jackets": "Coats & Jackets",
    "co-ords": "Co-ords",
  },
};

const CONFIGS: readonly ShopifySourceConfig[] = [
  PAMELA_SCOTT_SHOPIFY,
  CARRAIG_DONN_SHOPIFY,
  MCELHINNEYS_SHOPIFY,
  ICLOTHING_SHOPIFY,
];

export function shopifyConfigFor(sourceId: string): ShopifySourceConfig | null {
  return CONFIGS.find((config) => config.sourceId === sourceId) ?? null;
}

export function shopifyConfigForDomain(registrableDomain: string): ShopifySourceConfig | null {
  const host = registrableDomain.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  return CONFIGS.find((config) => config.registrableDomain === host) ?? null;
}

export function shopifyCollectionCountAuthority(config: ShopifySourceConfig): ShopifyCollectionCountAuthority {
  return config.collectionCountAuthority ?? "declared_count";
}

export function shopifyRankingAcquisition(config: ShopifySourceConfig): ShopifyRankingAcquisition {
  return config.rankingAcquisition ?? "best_selling";
}

/** Customer ranking wording when acquisition is disabled. Null when ranking is acquired. */
export function shopifyRankingPresentation(config: ShopifySourceConfig): ShopifyRankingPresentation | null {
  if (shopifyRankingAcquisition(config) !== "not_provided") return null;
  return config.rankingPresentation ?? "not_provided";
}

export function shopifyCollectionDisplayName(config: ShopifySourceConfig, handle: string): string | null {
  const label = config.collectionLabels?.[handle];
  return typeof label === "string" && label.trim() ? label.trim() : null;
}

/** Source-configured customer label for a collection handle, when one retailer owns that handle. */
export function shopifyCollectionLabelForHandle(handle: string): string | null {
  const normalized = handle.trim().toLowerCase();
  if (!normalized) return null;
  for (const config of CONFIGS) {
    const label = shopifyCollectionDisplayName(config, normalized);
    if (label) return label;
  }
  return null;
}

const COLLECTION_HANDLE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function shopifyCollectionHandle(rawUrl: string, config: ShopifySourceConfig): string | null {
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
  const path = decodeURIComponent(parsed.pathname).replace(/\/+$/, "");
  const match = path.match(/^\/collections\/([a-z0-9]+(?:-[a-z0-9]+)*)$/);
  const handle = match?.[1] ?? null;
  if (!handle || !COLLECTION_HANDLE.test(handle) || !config.collectionHandles.includes(handle)) return null;
  return handle;
}
