/**
 * Static product-link check for a registered retailer.
 * It accepts only an absolute https URL already in hand.
 * It does not invent a path, and it does not open the URL.
 */

import { getMonitorSource, hostMatchesRegistrableDomain, isHardDeniedMonitorUrl } from "@/services/monitor/monitorSources";

export const CANONICAL_PRODUCT_LINK_CHECK = "static" as const;

const SFRA_PRODUCT = /-\d{12,}\.html$/i;
const SFRA_CATEGORY = /-(?:sc|c|tp)_[0-9a-z]+$/i;
const SOLUSQUARE_PRODUCT = /-p-(\d+)-coul-(\d+)\.htm$/i;
const SOLUSQUARE_LISTING = /-(?:c-\d+|cl-\d+|page-\d+|tp-\d+|s-\d+)\.htm$/i;
const SHOPIFY_PRODUCT = /^\/products\/[a-z0-9]+(?:-[a-z0-9]+)*$/i;
const VTEX_PRODUCT = /^\/[a-z0-9]+(?:-[a-z0-9]+)*\/p$/i;
const MANDS_PRODUCT = /^\/[^/]+\/p\/(?:clp|hbp)[1-9]\d*$/i;
const MANDS_CATEGORY = /^\/l\//i;
const TRACKING_KEY = /^(?:utm_|fbclid$|gclid$|mc_|session$|sid$|ref$)/i;

export type CanonicalProductLink =
  | {
      state: "product";
      url: string;
      check: typeof CANONICAL_PRODUCT_LINK_CHECK;
    }
  | {
      state: "rejected";
      reason: "invalid" | "wrong_origin" | "category_page" | "hard_denied" | "malformed_query" | "identity_mismatch";
      check: typeof CANONICAL_PRODUCT_LINK_CHECK;
    }
  | {
      state: "unrecognized";
      check: typeof CANONICAL_PRODUCT_LINK_CHECK;
    };

function malformedQuery(rawUrl: string): boolean {
  const queryStart = rawUrl.indexOf("?");
  if (queryStart < 0) return false;
  const hashStart = rawUrl.indexOf("#", queryStart);
  const search = rawUrl.slice(queryStart + 1, hashStart < 0 ? undefined : hashStart);
  if (search.includes("?")) return true;
  if (!search) return false;
  if (search.startsWith("&") || search.endsWith("&") || search.includes("&&")) return true;
  for (const part of search.split("&")) {
    if (!part) return true;
    const eq = part.indexOf("=");
    const key = eq < 0 ? part : part.slice(0, eq);
    const value = eq < 0 ? null : part.slice(eq + 1);
    if (!key || value === "") return true;
  }
  return false;
}

function withoutTracking(parsed: URL): string {
  const drop: string[] = [];
  parsed.searchParams.forEach((_value, key) => {
    if (TRACKING_KEY.test(key)) drop.push(key);
  });
  for (const key of drop) parsed.searchParams.delete(key);
  parsed.hash = "";
  parsed.username = "";
  parsed.password = "";
  parsed.hostname = parsed.hostname.toLowerCase();
  let href = parsed.toString();
  if (parsed.pathname !== "/" && href.endsWith("/")) href = href.slice(0, -1);
  return href;
}

function product(url: string): CanonicalProductLink {
  return { state: "product", url, check: CANONICAL_PRODUCT_LINK_CHECK };
}

function rejected(reason: Extract<CanonicalProductLink, { state: "rejected" }>["reason"]): CanonicalProductLink {
  return { state: "rejected", reason, check: CANONICAL_PRODUCT_LINK_CHECK };
}

/**
 * Classifies one stored URL for one registered source.
 * A recognized product keeps query parameters that are not tracking parameters.
 * An unrecognized shape is left for the existing reader. A category, a foreign host,
 * a hard-denied URL, or a malformed query is rejected.
 */
export function canonicalProductLink(
  sourceId: string,
  rawUrl: string,
  familyId?: string | null,
): CanonicalProductLink {
  const source = getMonitorSource(sourceId);
  if (!source || typeof rawUrl !== "string" || !rawUrl.trim()) {
    return { state: "unrecognized", check: CANONICAL_PRODUCT_LINK_CHECK };
  }
  if (malformedQuery(rawUrl.trim())) return rejected("malformed_query");
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return rejected("invalid");
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return rejected("invalid");
  if (!hostMatchesRegistrableDomain(parsed.hostname, source.registrableDomain)) return rejected("wrong_origin");
  if (isHardDeniedMonitorUrl(parsed.toString())) return rejected("hard_denied");
  const path = decodeURIComponent(parsed.pathname);
  const url = withoutTracking(parsed);
  if (source.adapter === "shopify") {
    if (/^\/collections(?:\/|$)/i.test(path)) return rejected("category_page");
    if (!SHOPIFY_PRODUCT.test(path)) return { state: "unrecognized", check: CANONICAL_PRODUCT_LINK_CHECK };
    return product(url);
  }
  if (source.adapter === "vtex") {
    if (VTEX_PRODUCT.test(path.replace(/\/+$/, ""))) return product(url);
    if (/^\/(?:women|men|kids|home)(?:\/|$)/i.test(path)) return rejected("category_page");
    return { state: "unrecognized", check: CANONICAL_PRODUCT_LINK_CHECK };
  }
  if (source.adapter === "mands-ssr") {
    if (MANDS_CATEGORY.test(path)) return rejected("category_page");
    if (!MANDS_PRODUCT.test(path.replace(/\/+$/, ""))) {
      return { state: "unrecognized", check: CANONICAL_PRODUCT_LINK_CHECK };
    }
    const parentNumeric = path.match(/\/p\/(?:clp|hbp)([1-9]\d*)$/i)?.[1] ?? "";
    if (familyId && familyId !== `P${parentNumeric}` && familyId !== parentNumeric) return rejected("identity_mismatch");
    parsed.searchParams.delete("color");
    parsed.searchParams.delete("image");
    return product(withoutTracking(parsed));
  }
  if (source.adapter === "sfra") {
    if (SFRA_PRODUCT.test(path)) {
      const sku = path.match(/-(\d{12,})\.html$/i)?.[1] ?? "";
      if (familyId && !sku.startsWith(familyId)) return rejected("identity_mismatch");
      return product(url);
    }
    if (SFRA_CATEGORY.test(path)) return rejected("category_page");
    return { state: "unrecognized", check: CANONICAL_PRODUCT_LINK_CHECK };
  }
  const solusquare = path.match(SOLUSQUARE_PRODUCT);
  if (solusquare) {
    if (familyId && solusquare[1] !== familyId) return rejected("identity_mismatch");
    return product(url);
  }
  if (SOLUSQUARE_LISTING.test(path)) return rejected("category_page");
  return { state: "unrecognized", check: CANONICAL_PRODUCT_LINK_CHECK };
}
