/**
 * Normalizes one Marks & Spencer parent PDP.
 * Family identity is productExternalId. Colourway identity is variants[].id.
 * SKU identity is skus[].id. Availability stays unknown.
 */

import {
  mandsSsrTypeCodeForUrlClass,
  mandsSsrUrlClassForTypeCode,
  parseMandsSsrProductPath,
  parentNumericId,
} from "@/services/monitor/mandsSsrConfig";

const COLOURWAY_ID = /^[1-9]\d*$/;
const SKU_ID = /^[1-9]\d*$/;
const FAMILY_ID = /^P[1-9]\d*$/;
const CURRENCY = /^[A-Z]{3}$/;

export type MandsSsrNormalizedSku = {
  skuId: string;
  colourwayId: string;
  colourName: string;
  size: string | null;
  priceAmount: string | null;
  previousPriceAmount: string | null;
};

export type MandsSsrNormalizedProduct = {
  productId: string;
  title: string;
  productUrl: string;
  imageUrl: string | null;
  colorIds: string[];
  colorNames: string[];
  sizes: string[];
  skus: MandsSsrNormalizedSku[];
  sharedPriceAmount: string | null;
  currency: string | null;
};

export function mandsSsrNumericPrice(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  const scaled = value * 100;
  const rounded = Math.round(scaled);
  if (Math.abs(scaled - rounded) > 1e-8) return null;
  const whole = Math.trunc(rounded / 100);
  const cents = rounded % 100;
  if (cents === 0) return `${whole}`;
  if (cents % 10 === 0) return `${whole}.${cents / 10}`;
  return `${whole}.${String(cents).padStart(2, "0")}`;
}

function previousPrice(current: string | null, value: unknown): string | null {
  const amount = mandsSsrNumericPrice(value);
  if (!current || !amount) return null;
  if (amount === "0") return null;
  return Number(amount) > Number(current) ? amount : null;
}

function sharedAmount(values: readonly (string | null)[]): string | null {
  if (values.length === 0 || values.some((value) => value == null)) return null;
  const first = values[0];
  return values.every((value) => value === first) ? first : null;
}

function sizeLabel(size: unknown): string | null {
  if (!size || typeof size !== "object" || Array.isArray(size)) return null;
  const record = size as Record<string, unknown>;
  const primary = typeof record.primarySize === "string" ? record.primarySize.trim() : "";
  const secondary = typeof record.secondarySize === "string" ? record.secondarySize.trim() : "";
  if (!primary && !secondary) return null;
  if (primary && secondary) return `${primary} ${secondary}`;
  return primary || secondary;
}

function httpsImage(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/** JSON-LD image[0], then og:image. The URL is stored. It is not fetched. */
export function mandsSsrImageFromHtml(html: string): string | null {
  const scripts = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const match of scripts) {
    try {
      const parsed = JSON.parse(match[1] ?? "") as unknown;
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of items) {
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const image = (item as { image?: unknown }).image;
        const first = Array.isArray(image) ? image[0] : image;
        const url = httpsImage(first);
        if (url) return url;
      }
    } catch {
      continue;
    }
  }
  const og =
    html.match(/<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i) ??
    html.match(/<meta[^>]*content=["']([^"']+)["'][^>]*property=["']og:image["']/i);
  return httpsImage(og?.[1] ?? null);
}

export function parseNextData(html: string): Record<string, unknown> | null {
  const match = html.match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!match?.[1]) return null;
  try {
    const parsed = JSON.parse(match[1]) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function pageProps(nextData: Record<string, unknown>): Record<string, unknown> | null {
  const props = nextData.props;
  if (!props || typeof props !== "object" || Array.isArray(props)) return null;
  const page = (props as Record<string, unknown>).pageProps;
  return page && typeof page === "object" && !Array.isArray(page) ? (page as Record<string, unknown>) : null;
}

export type MandsSsrPdpParse =
  | { ok: true; product: MandsSsrNormalizedProduct }
  | { ok: false; reason: "malformed" | "identity_conflict" | "missing_colourway" | "unsupported_identity" };

export function parseMandsSsrProductDetails(input: {
  html: string;
  productUrl: string;
  expectedFamilyId: string;
  discoveredColourwayIds: readonly string[];
}): MandsSsrPdpParse {
  const nextData = parseNextData(input.html);
  const props = nextData ? pageProps(nextData) : null;
  const details = props?.productDetails;
  if (!details || typeof details !== "object" || Array.isArray(details)) return { ok: false, reason: "malformed" };
  const record = details as Record<string, unknown>;
  const familyId = typeof record.productExternalId === "string" ? record.productExternalId.trim() : "";
  if (!FAMILY_ID.test(familyId)) return { ok: false, reason: "malformed" };
  if (familyId !== input.expectedFamilyId) return { ok: false, reason: "identity_conflict" };
  const numeric = parentNumericId(familyId);
  if (!numeric) return { ok: false, reason: "malformed" };

  let canonicalPath = "";
  try {
    canonicalPath = decodeURIComponent(new URL(input.productUrl).pathname);
  } catch {
    return { ok: false, reason: "malformed" };
  }
  const urlIdentity = parseMandsSsrProductPath(canonicalPath);
  if (!urlIdentity.ok) {
    return { ok: false, reason: urlIdentity.kind === "unsupported" ? "unsupported_identity" : "identity_conflict" };
  }
  if (urlIdentity.identity.numericId !== numeric) return { ok: false, reason: "identity_conflict" };

  const pdpUrl = props?.pdpUrl;
  if (pdpUrl && typeof pdpUrl === "object" && !Array.isArray(pdpUrl)) {
    const productId = (pdpUrl as Record<string, unknown>).productId;
    if (typeof productId === "string" && productId.trim() && productId.trim() !== numeric) {
      return { ok: false, reason: "identity_conflict" };
    }
    const typeCode = (pdpUrl as Record<string, unknown>).productTypeCode;
    if (typeof typeCode === "string" && typeCode.trim()) {
      const typeClass = mandsSsrUrlClassForTypeCode(typeCode);
      if (!typeClass) return { ok: false, reason: "unsupported_identity" };
      if (typeClass !== urlIdentity.identity.urlClass) return { ok: false, reason: "identity_conflict" };
      if (typeCode.trim().toLowerCase() !== mandsSsrTypeCodeForUrlClass(urlIdentity.identity.urlClass)) {
        return { ok: false, reason: "identity_conflict" };
      }
    }
  }

  const navigation = record.navigation;
  if (navigation && typeof navigation === "object" && !Array.isArray(navigation)) {
    const seoUrl = (navigation as Record<string, unknown>).seoUrl;
    if (typeof seoUrl === "string" && seoUrl.trim()) {
      const seoPath = `/${seoUrl.replace(/^\/+/, "").split("?")[0]}`;
      const seoIdentity = parseMandsSsrProductPath(seoPath);
      if (!seoIdentity.ok) {
        return { ok: false, reason: seoIdentity.kind === "unsupported" ? "unsupported_identity" : "identity_conflict" };
      }
      if (
        seoIdentity.identity.numericId !== numeric ||
        seoIdentity.identity.urlClass !== urlIdentity.identity.urlClass
      ) {
        return { ok: false, reason: "identity_conflict" };
      }
    }
  }

  const attributes = record.attributes;
  const title =
    attributes && typeof attributes === "object" && !Array.isArray(attributes)
      ? (attributes as Record<string, unknown>).masterProductDescription
      : null;
  if (typeof title !== "string" || !title.trim()) return { ok: false, reason: "malformed" };

  const price = record.price;
  const currencyRaw =
    price && typeof price === "object" && !Array.isArray(price)
      ? (price as Record<string, unknown>).currencyCode
      : null;
  const currency = typeof currencyRaw === "string" && CURRENCY.test(currencyRaw) ? currencyRaw : null;
  if (currency !== "GBP") return { ok: false, reason: "malformed" };

  if (!Array.isArray(record.variants) || record.variants.length === 0) return { ok: false, reason: "malformed" };
  const colorIds: string[] = [];
  const colorNames: string[] = [];
  const skus: MandsSsrNormalizedSku[] = [];
  const seenColourways = new Set<string>();
  const seenSkus = new Set<string>();
  for (const variant of record.variants) {
    if (!variant || typeof variant !== "object" || Array.isArray(variant)) return { ok: false, reason: "malformed" };
    const row = variant as Record<string, unknown>;
    const colourwayId = typeof row.id === "string" ? row.id.trim() : "";
    const colourName = typeof row.colour === "string" ? row.colour.trim() : "";
    if (!COLOURWAY_ID.test(colourwayId) || !colourName) return { ok: false, reason: "malformed" };
    if (seenColourways.has(colourwayId)) return { ok: false, reason: "malformed" };
    seenColourways.add(colourwayId);
    colorIds.push(colourwayId);
    colorNames.push(colourName);
    if (!Array.isArray(row.skus) || row.skus.length === 0) return { ok: false, reason: "malformed" };
    for (const sku of row.skus) {
      if (!sku || typeof sku !== "object" || Array.isArray(sku)) return { ok: false, reason: "malformed" };
      const skuRow = sku as Record<string, unknown>;
      const skuId = typeof skuRow.id === "string" ? skuRow.id.trim() : "";
      if (!SKU_ID.test(skuId) || seenSkus.has(skuId)) return { ok: false, reason: "malformed" };
      seenSkus.add(skuId);
      const skuPrice = skuRow.price && typeof skuRow.price === "object" && !Array.isArray(skuRow.price)
        ? (skuRow.price as Record<string, unknown>)
        : null;
      const priceAmount = skuPrice ? mandsSsrNumericPrice(skuPrice.currentPrice) : null;
      skus.push({
        skuId,
        colourwayId,
        colourName,
        size: sizeLabel(skuRow.size),
        priceAmount,
        previousPriceAmount: previousPrice(priceAmount, skuPrice?.previousPrice),
      });
    }
  }

  const discovered = [...new Set(input.discoveredColourwayIds.map((id) => id.trim()).filter(Boolean))];
  if (discovered.length === 0) return { ok: false, reason: "missing_colourway" };
  for (const colourwayId of discovered) {
    if (!seenColourways.has(colourwayId)) return { ok: false, reason: "missing_colourway" };
  }

  const sizes = [...new Set(skus.map((sku) => sku.size).filter((size): size is string => Boolean(size)))];
  return {
    ok: true,
    product: {
      productId: familyId,
      title: title.trim(),
      productUrl: `${new URL(input.productUrl).origin}${canonicalPath}`,
      imageUrl: mandsSsrImageFromHtml(input.html),
      colorIds,
      colorNames,
      sizes,
      skus,
      sharedPriceAmount: sharedAmount(skus.map((sku) => sku.priceAmount)),
      currency,
    },
  };
}
