/**
 * Normalizes one Shopify collection product.
 * The returned variant list is the observed list. Missing combinations are not filled in.
 * Collection JSON prices are decimal currency units. The product .js cents rule is not applied.
 */

import { trustworthySizeLabel, type SolusquareVariantReading } from "@/services/monitor/solusquareProduct";
import type { ShopifySourceConfig } from "@/services/monitor/shopifyConfig";

const DECIMAL_PRICE = /^(?:0|[1-9]\d*)\.\d{2}$/;
const HANDLE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;

export type ShopifyNormalizedVariant = {
  variantId: string;
  sku: string | null;
  colorId: string | null;
  colorName: string | null;
  size: string | null;
  /** Null when the payload omits a boolean `available` value. */
  available: boolean | null;
  priceAmount: string | null;
  /** Positive compare-at only. Zero and a missing value stay null. */
  compareAtAmount: string | null;
  imageUrl: string | null;
};

export type ShopifyPriceEvidence =
  | { kind: "single"; amount: string }
  | { kind: "range"; minAmount: string; maxAmount: string }
  | { kind: "unavailable" };

export type ShopifyNormalizedProduct = {
  productId: string;
  handle: string;
  title: string;
  productUrl: string;
  imageUrl: string | null;
  /** Null when the configured color option is absent. An empty list is not invented. */
  colorIds: string[] | null;
  sizes: string[];
  variants: ShopifyNormalizedVariant[];
  variantRows: SolusquareVariantReading[];
  /** Set only when every observed variant has the same positive price. */
  sharedPriceAmount: string | null;
  /**
   * Single price, confirmed min/max, or unavailable.
   * A missing variant price, or prices with no currency at write time, stay unavailable.
   * Compare-at is not a current price.
   */
  priceEvidence: ShopifyPriceEvidence;
  observedPrices: string[];
  /** Set only when every observed variant has the same positive compare-at. Not a prior week. */
  sharedCompareAtAmount: string | null;
  currency: string | null;
};

export function shopifyDecimalPrice(value: unknown): string | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0 || Number.isInteger(value)) return null;
    const text = value.toFixed(2);
    return DECIMAL_PRICE.test(text) ? text : null;
  }
  if (typeof value !== "string") return null;
  const text = value.trim();
  return DECIMAL_PRICE.test(text) ? text : null;
}

export function shopifyPositivePrice(value: unknown): string | null {
  const text = shopifyDecimalPrice(value);
  if (!text || Number(text) <= 0) return null;
  return text;
}

function shopifyId(value: unknown): string | null {
  if (typeof value === "string" && /^[1-9]\d*$/.test(value)) return value;
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return String(value);
  return null;
}

function httpsImage(value: unknown): string | null {
  const raw =
    typeof value === "string"
      ? value
      : value && typeof value === "object" && "src" in value && typeof value.src === "string"
        ? value.src
        : null;
  if (!raw || !raw.trim()) return null;
  const text = raw.trim().startsWith("//") ? `https:${raw.trim()}` : raw.trim();
  try {
    const url = new URL(text);
    if (url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

function optionIndex(options: unknown, name: string): number {
  if (!Array.isArray(options)) return -1;
  return options.findIndex(
    (option) =>
      option &&
      typeof option === "object" &&
      "name" in option &&
      typeof option.name === "string" &&
      option.name === name,
  );
}

function optionAt(variant: Record<string, unknown>, index: number): string | null {
  if (index < 0 || index > 2) return null;
  const value = variant[`option${index + 1}`];
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length > 0 ? text : null;
}

function booleanAvailable(value: unknown): boolean | null {
  return value === true || value === false ? value : null;
}

function sharedAmount(values: readonly (string | null)[]): string | null {
  if (values.length === 0 || values.some((value) => value == null)) return null;
  const first = values[0];
  return values.every((value) => value === first) ? first : null;
}

/** Identical positive prices collapse. Differing positive prices become a min/max. Any gap stays unavailable. */
export function shopifyPriceEvidence(amounts: readonly (string | null)[]): ShopifyPriceEvidence {
  if (amounts.length === 0 || amounts.some((amount) => amount == null)) return { kind: "unavailable" };
  const unique = [...new Set(amounts)].sort((left, right) => Number(left) - Number(right));
  const minimum = unique[0];
  const maximum = unique[unique.length - 1];
  if (!minimum || !maximum) return { kind: "unavailable" };
  if (unique.length === 1) return { kind: "single", amount: minimum };
  return { kind: "range", minAmount: minimum, maxAmount: maximum };
}

export function normalizeShopifyProduct(
  value: unknown,
  config: ShopifySourceConfig,
): ShopifyNormalizedProduct | null {
  if (!value || typeof value !== "object" || config.familyIdentity !== "shopify_product_id") return null;
  const product = value as Record<string, unknown>;
  const productId = shopifyId(product.id);
  const handle = typeof product.handle === "string" ? product.handle.trim().toLowerCase() : "";
  const title = typeof product.title === "string" ? product.title.trim() : "";
  if (!productId || !HANDLE.test(handle) || !title) return null;
  const colorIndex = optionIndex(product.options, config.colorOptionName);
  const sizeIndex = optionIndex(product.options, config.sizeOptionName);
  const rawVariants = Array.isArray(product.variants) ? product.variants : [];
  const variants: ShopifyNormalizedVariant[] = [];
  for (const entry of rawVariants) {
    if (!entry || typeof entry !== "object") continue;
    const variant = entry as Record<string, unknown>;
    const variantId = shopifyId(variant.id);
    if (!variantId) continue;
    const colorName = optionAt(variant, colorIndex);
    const size = optionAt(variant, sizeIndex);
    const sku = typeof variant.sku === "string" && variant.sku.trim() ? variant.sku.trim().slice(0, 80) : null;
    variants.push({
      variantId,
      sku,
      colorId: colorName,
      colorName,
      size,
      available: booleanAvailable(variant.available),
      priceAmount: shopifyPositivePrice(variant.price),
      compareAtAmount: shopifyPositivePrice(variant.compare_at_price),
      imageUrl: httpsImage(variant.featured_image) ?? httpsImage(variant.image),
    });
  }
  const colorIds =
    colorIndex >= 0
      ? [...new Set(variants.map((variant) => variant.colorId).filter((color): color is string => Boolean(color)))].sort()
      : null;
  const sizes = [...new Set(variants.map((variant) => variant.size).filter((size): size is string => Boolean(size)))].sort();
  const variantRows: SolusquareVariantReading[] = variants.map((variant) => {
    const size = trustworthySizeLabel(variant.size);
    return {
      optionId: variant.variantId,
      ref: variant.sku,
      colorId: variant.colorId ?? "",
      explicitUnavailable: variant.available === true ? false : variant.available === false ? true : null,
      hidden: false,
      ...(size ? { size } : {}),
    };
  });
  const productUrl = `${config.storefrontOrigin}/products/${handle}`;
  return {
    productId,
    handle,
    title,
    productUrl,
    imageUrl: httpsImage(product.image) ?? httpsImage(Array.isArray(product.images) ? product.images[0] : null),
    colorIds,
    sizes,
    variants,
    variantRows,
    sharedPriceAmount: sharedAmount(variants.map((variant) => variant.priceAmount)),
    priceEvidence: shopifyPriceEvidence(variants.map((variant) => variant.priceAmount)),
    observedPrices: variants.map((variant) => variant.priceAmount).filter((price): price is string => price != null),
    sharedCompareAtAmount: sharedAmount(variants.map((variant) => variant.compareAtAmount)),
    currency: null,
  };
}

export function parseShopifyCollectionProducts(
  body: string,
  config: ShopifySourceConfig,
): { products: ShopifyNormalizedProduct[]; repeated: boolean } | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as { products?: unknown }).products)) return null;
  const products: ShopifyNormalizedProduct[] = [];
  const seen = new Set<string>();
  let repeated = false;
  for (const entry of (parsed as { products: unknown[] }).products) {
    const product = normalizeShopifyProduct(entry, config);
    if (!product) continue;
    if (seen.has(product.productId)) {
      repeated = true;
      continue;
    }
    seen.add(product.productId);
    products.push(product);
  }
  return { products, repeated };
}
