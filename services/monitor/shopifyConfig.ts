/**
 * Retailer configuration for the reusable Shopify acquisition path.
 * Extraction, pagination, and popularity stay in the shared adapter.
 * Collection ids are learned from collection JSON at acquisition time.
 * This module does not store unresolved ids and does not fetch.
 */

export const SHOPIFY_FAMILY_IDENTITIES = ["shopify_product_id"] as const;

export type ShopifyFamilyIdentity = (typeof SHOPIFY_FAMILY_IDENTITIES)[number];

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
};

const CONFIGS: readonly ShopifySourceConfig[] = [PAMELA_SCOTT_SHOPIFY];

export function shopifyConfigFor(sourceId: string): ShopifySourceConfig | null {
  return CONFIGS.find((config) => config.sourceId === sourceId) ?? null;
}

export function shopifyConfigForDomain(registrableDomain: string): ShopifySourceConfig | null {
  const host = registrableDomain.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  return CONFIGS.find((config) => config.registrableDomain === host) ?? null;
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
