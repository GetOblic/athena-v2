/**
 * Normalizes one VTEX Catalog Search product.
 * Family identity is productId. SKU identity is itemId.
 * Price and availability always come from the same selected commercial offer.
 * AvailableQuantity is ignored. Style code is not a family join.
 */

import type { SolusquareVariantReading } from "@/services/monitor/solusquareProduct";
import type { VtexSourceConfig } from "@/services/monitor/vtexConfig";

const PRODUCT_ID = /^[1-9]\d*$/;
const ITEM_ID = /^[1-9]\d*$/;
const CURRENCY = /^[A-Z]{3}$/;

export type VtexNormalizedSku = {
  itemId: string;
  colorNames: string[];
  sizes: string[];
  available: boolean | null;
  priceAmount: string | null;
  compareAtAmount: string | null;
  imageUrl: string | null;
  sellerId: string | null;
  /** Observed item fields that are not part of the normalized commercial contract. */
  unknownAttributes: Record<string, unknown>;
};

export type VtexNormalizedProduct = {
  productId: string;
  title: string;
  productUrl: string;
  imageUrl: string | null;
  colorIds: string[] | null;
  sizes: string[];
  skus: VtexNormalizedSku[];
  variantRows: SolusquareVariantReading[];
  /** Set only when every selected SKU offer has the same positive price. */
  sharedPriceAmount: string | null;
  observedPrices: string[];
  sharedCompareAtAmount: string | null;
  currency: string | null;
  unknownAttributes: Record<string, unknown>;
};

const MAPPED_PRODUCT_KEYS = new Set([
  "productId",
  "productName",
  "link",
  "linkText",
  "items",
]);

const MAPPED_ITEM_KEYS = new Set([
  "itemId",
  "colour",
  "Size",
  "images",
  "sellers",
]);

/**
 * Numeric VTEX prices keep observed cent precision.
 * Integers stay integers. One or two decimal places stay as observed.
 * More than two decimal places stay unknown.
 */
export function vtexNumericPrice(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  const scaled = value * 100;
  const rounded = Math.round(scaled);
  if (Math.abs(scaled - rounded) > 1e-8) return null;
  const negative = rounded < 0;
  const absolute = Math.abs(rounded);
  const whole = Math.trunc(absolute / 100);
  const cents = absolute % 100;
  const sign = negative ? "-" : "";
  if (cents === 0) return `${sign}${whole}`;
  if (cents % 10 === 0) return `${sign}${whole}.${cents / 10}`;
  return `${sign}${whole}.${String(cents).padStart(2, "0")}`;
}

export function vtexPositivePrice(value: unknown): string | null {
  const text = vtexNumericPrice(value);
  if (!text || Number(text) <= 0) return null;
  return text;
}

function vtexId(value: unknown, pattern: RegExp): string | null {
  if (typeof value === "string" && pattern.test(value.trim())) return value.trim();
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return String(value);
  return null;
}

function httpsImage(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const text = value.trim().startsWith("//") ? `https:${value.trim()}` : value.trim();
  try {
    const url = new URL(text);
    if (url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

function observedNames(value: unknown): string[] {
  if (typeof value === "string") {
    const text = value.trim();
    return text ? [text] : [];
  }
  if (!Array.isArray(value)) return [];
  const names: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    const text = entry.trim();
    if (text && !names.includes(text)) names.push(text);
  }
  return names;
}

function booleanAvailable(value: unknown): boolean | null {
  return value === true || value === false ? value : null;
}

function sellerIdOf(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isSafeInteger(value)) return String(value);
  return null;
}

function sharedAmount(values: readonly (string | null)[]): string | null {
  if (values.length === 0 || values.some((value) => value == null)) return null;
  const first = values[0];
  return values.every((value) => value === first) ? first : null;
}

function unknownRecord(record: Record<string, unknown>, mapped: ReadonlySet<string>): Record<string, unknown> {
  const unknown: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (!mapped.has(key)) unknown[key] = value;
  }
  return unknown;
}

type SellerRecord = {
  sellerId: string | null;
  sellerDefault: boolean;
  offer: Record<string, unknown> | null;
};

function readSellers(value: unknown): SellerRecord[] | null {
  if (!Array.isArray(value)) return null;
  const sellers: SellerRecord[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") return null;
    const record = entry as Record<string, unknown>;
    const offer =
      record.commertialOffer && typeof record.commertialOffer === "object" && !Array.isArray(record.commertialOffer)
        ? (record.commertialOffer as Record<string, unknown>)
        : null;
    sellers.push({
      sellerId: sellerIdOf(record.sellerId),
      sellerDefault: record.sellerDefault === true,
      offer,
    });
  }
  return sellers;
}

/**
 * Corrected seller authority.
 * An explicit expectedSellerId never falls back to another seller.
 * Price and availability always originate from the same selected offer.
 */
export function selectVtexSellerOffer(
  sellers: readonly SellerRecord[],
  expectedSellerId: string | undefined,
): { sellerId: string | null; offer: Record<string, unknown> | null } {
  if (expectedSellerId) {
    const matches = sellers.filter((seller) => seller.sellerId === expectedSellerId);
    if (matches.length !== 1) return { sellerId: null, offer: null };
    return { sellerId: matches[0]?.sellerId ?? null, offer: matches[0]?.offer ?? null };
  }
  const defaults = sellers.filter((seller) => seller.sellerDefault);
  if (defaults.length === 1) {
    return { sellerId: defaults[0]?.sellerId ?? null, offer: defaults[0]?.offer ?? null };
  }
  if (sellers.length === 1) {
    return { sellerId: sellers[0]?.sellerId ?? null, offer: sellers[0]?.offer ?? null };
  }
  return { sellerId: null, offer: null };
}

function productUrlFrom(product: Record<string, unknown>, config: VtexSourceConfig): string | null {
  const rawLink = typeof product.link === "string" ? product.link.trim() : "";
  if (rawLink) {
    try {
      const parsed = new URL(rawLink);
      const host = parsed.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
      if (parsed.protocol === "https:" && host === config.registrableDomain && /\/p$/i.test(parsed.pathname)) {
        parsed.hash = "";
        parsed.search = "";
        return parsed.toString().replace(/\/$/, "");
      }
    } catch {
      // Fall through to linkText.
    }
  }
  const slug = typeof product.linkText === "string" ? product.linkText.trim().toLowerCase() : "";
  if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;
  return `${config.storefrontOrigin}/${slug}/p`;
}

function firstHttpsImage(images: unknown): string | null {
  if (!Array.isArray(images)) return null;
  for (const image of images) {
    if (!image || typeof image !== "object") continue;
    const url = httpsImage((image as { imageUrl?: unknown }).imageUrl);
    if (url) return url;
  }
  return null;
}

function compareAtAmount(price: string | null, listPrice: unknown): string | null {
  const comparison = vtexPositivePrice(listPrice);
  if (!price || !comparison) return null;
  return Number(comparison) > Number(price) ? comparison : null;
}

export function normalizeVtexProduct(value: unknown, config: VtexSourceConfig): VtexNormalizedProduct | null {
  if (!value || typeof value !== "object" || config.familyIdentity !== "vtex_product_id") return null;
  const product = value as Record<string, unknown>;
  const productId = vtexId(product.productId, PRODUCT_ID);
  const title = typeof product.productName === "string" ? product.productName.trim() : "";
  const productUrl = productUrlFrom(product, config);
  if (!productId || !title || !productUrl) return null;
  if (!Array.isArray(product.items) || product.items.length === 0) return null;

  const skus: VtexNormalizedSku[] = [];
  const seenItems = new Set<string>();
  for (const entry of product.items) {
    if (!entry || typeof entry !== "object") return null;
    const item = entry as Record<string, unknown>;
    const itemId = vtexId(item.itemId, ITEM_ID);
    if (!itemId || seenItems.has(itemId)) return null;
    seenItems.add(itemId);
    const sellers = readSellers(item.sellers);
    if (!sellers) return null;
    const selected = selectVtexSellerOffer(sellers, config.expectedSellerId);
    const offer = selected.offer;
    const priceAmount = offer ? vtexPositivePrice(offer.Price) : null;
    const available = offer ? booleanAvailable(offer.IsAvailable) : null;
    skus.push({
      itemId,
      colorNames: observedNames(item.colour),
      sizes: observedNames(item.Size),
      available,
      priceAmount,
      compareAtAmount: offer ? compareAtAmount(priceAmount, offer.ListPrice) : null,
      imageUrl: firstHttpsImage(item.images),
      sellerId: selected.sellerId,
      unknownAttributes: unknownRecord(item, MAPPED_ITEM_KEYS),
    });
  }

  const colorIds = [...new Set(skus.flatMap((sku) => sku.colorNames))];
  const sizes = [...new Set(skus.flatMap((sku) => sku.sizes))];
  const variantRows: SolusquareVariantReading[] = skus.map((sku) => ({
    optionId: sku.itemId,
    ref: sku.itemId,
    colorId: sku.colorNames[0] ?? "",
    explicitUnavailable: sku.available === true ? false : sku.available === false ? true : null,
    hidden: false,
  }));
  return {
    productId,
    title,
    productUrl,
    imageUrl: skus.map((sku) => sku.imageUrl).find((url): url is string => Boolean(url)) ?? null,
    colorIds: colorIds.length > 0 ? colorIds : null,
    sizes,
    skus,
    variantRows,
    sharedPriceAmount: sharedAmount(skus.map((sku) => sku.priceAmount)),
    observedPrices: skus.map((sku) => sku.priceAmount).filter((price): price is string => price != null),
    sharedCompareAtAmount: sharedAmount(skus.map((sku) => sku.compareAtAmount)),
    currency: null,
    unknownAttributes: unknownRecord(product, MAPPED_PRODUCT_KEYS),
  };
}

export function parseVtexSearchProducts(
  body: string,
  config: VtexSourceConfig,
): { products: VtexNormalizedProduct[]; repeated: boolean } | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const products: VtexNormalizedProduct[] = [];
  const seen = new Set<string>();
  let repeated = false;
  for (const entry of parsed) {
    const product = normalizeVtexProduct(entry, config);
    if (!product) return null;
    if (seen.has(product.productId)) {
      repeated = true;
      continue;
    }
    seen.add(product.productId);
    products.push(product);
  }
  return { products, repeated };
}

export function attachVtexCurrency(
  products: readonly VtexNormalizedProduct[],
  currency: string | null,
): VtexNormalizedProduct[] {
  const code = currency && CURRENCY.test(currency) ? currency : null;
  return products.map((product) => ({ ...product, currency: code }));
}

export function parseVtexSegmentsCurrency(body: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const code = (parsed as { currencyCode?: unknown }).currencyCode;
  return typeof code === "string" && CURRENCY.test(code) ? code : null;
}
