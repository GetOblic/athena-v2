/**
 * Category discovery and ordinary pagination for the shared SFRA companion.
 * Links stay on the open retailer. Access denial stops collection.
 * A safety bound, an enabled load-more control, or ambiguous pagination is partial coverage.
 * Missing a next link does not, by itself, mean the category was fully listed.
 */

import * as cheerio from "cheerio";

import { MONITOR_LIMITS } from "../../limits";
import { canonicalPublicUrl, classifySfraEntryUrl, isHardDeniedUrl, SFRA_CATEGORY_PATH } from "../../publicPathPolicy";
import { collectCategoryGridLinks, isGiftCardLink } from "./access";
import { detectSfraRetailer } from "./retailers";

export const COMPANION_COLLECTION_BOUNDS = {
  maxFamilies: 1500,
  maxListingPagesPerCategory: 25,
  maxRequests: 2000,
  maxCategories: 8,
  maxDurationMs: 20 * 60 * 1000,
} as const;

export type DiscoveredCategory = {
  url: string;
  label: string;
};

export type ListingContinuation =
  | { kind: "next"; url: string }
  | { kind: "end" }
  | { kind: "unresolved" };

const LOAD_MORE = /load more|show more|voir plus|afficher plus|mehr anzeigen|carica altri|ver más|ver mais|page-next|pagination-next/i;

function sameCategory(left: string, right: string): boolean {
  try {
    const a = new URL(left);
    const b = new URL(right);
    return a.origin === b.origin && decodeURIComponent(a.pathname) === decodeURIComponent(b.pathname);
  } catch {
    return false;
  }
}

function acceptableListingUrl(rawUrl: string, categoryUrl: string): string | null {
  const canonical = canonicalPublicUrl(rawUrl);
  if (!canonical || isHardDeniedUrl(canonical)) return null;
  if (!sameCategory(canonical, categoryUrl)) return null;
  try {
    if (classifySfraEntryUrl(canonical) === "product") return null;
  } catch {
    return null;
  }
  if (canonical === canonicalPublicUrl(categoryUrl)) return null;
  return canonical;
}

export function discoverSupportedCategoryLinks(html: string, pageUrl: string): DiscoveredCategory[] {
  let page: URL;
  try {
    page = new URL(pageUrl);
  } catch {
    return [];
  }
  const retailer = detectSfraRetailer(page.hostname);
  if (page.protocol !== "https:" || !retailer) return [];
  const $ = cheerio.load(html);
  const seen = new Set<string>();
  const found: DiscoveredCategory[] = [];
  $("a[href]").each((_, element) => {
    if (found.length >= 80) return;
    const href = $(element).attr("href") ?? "";
    if (!href || href.startsWith("#") || /^(javascript|mailto|tel):/i.test(href)) return;
    let absolute: URL;
    try {
      absolute = new URL(href, pageUrl);
    } catch {
      return;
    }
    if (absolute.protocol !== "https:" || detectSfraRetailer(absolute.hostname)?.id !== retailer.id) return;
    const pagination = [...absolute.searchParams.keys()].some((key) =>
      ["start", "page", "pagenumber", "sz"].includes(key.toLowerCase()),
    );
    if (pagination) return;
    const raw = absolute.toString();
    if (isHardDeniedUrl(raw)) return;
    let kind: ReturnType<typeof classifySfraEntryUrl>;
    try {
      kind = classifySfraEntryUrl(raw);
    } catch {
      return;
    }
    if (kind !== "category" || !SFRA_CATEGORY_PATH.test(decodeURIComponent(absolute.pathname))) return;
    const canonical = canonicalPublicUrl(raw);
    if (!canonical || seen.has(canonical)) return;
    const label = $(element).text().replace(/\s+/g, " ").trim().slice(0, 200);
    if (!label || isGiftCardLink(href, label, "")) return;
    seen.add(canonical);
    found.push({ url: canonical, label });
  });
  return found;
}

function integerParam(url: URL, names: readonly string[]): number | null {
  for (const name of names) {
    const value = url.searchParams.get(name);
    if (value != null && /^\d+$/.test(value)) return Number(value);
  }
  return null;
}

function listingOffset(pageUrl: string): number | null {
  try {
    const current = new URL(pageUrl);
    const start = integerParam(current, ["start"]);
    if (start != null) return start;
    const page = integerParam(current, ["page", "pageNumber"]);
    if (page == null || page <= 1) return 0;
    const size = integerParam(current, ["sz", "pageSize", "size"]);
    if (size != null && size > 0) return (page - 1) * size;
    return null;
  } catch {
    return null;
  }
}

function parseListingCount(raw: string): number | null {
  const digits = raw.replace(/[^\d]/g, "");
  if (!digits || digits.length > 6) return null;
  const value = Number(digits);
  return Number.isSafeInteger(value) ? value : null;
}

/**
 * Retailer listing totals are product-link counts, not unique product-family counts.
 * Disagreeing totals are ignored so a family-sized number cannot close the category.
 */
function declaredListingCount($: cheerio.CheerioAPI): number | null {
  const nodes = $(".result-count, .search-result-count, .product-count, [data-product-count], [data-result-count]");
  const totals: number[] = [];
  nodes.each((_, element) => {
    const node = $(element);
    const data = node.attr("data-product-count") ?? node.attr("data-result-count") ?? node.attr("data-count");
    const text = node.text().replace(/\s+/g, " ").trim();
    const source = data ?? text;
    if (!source) return;
    const ofTotal = source.match(/(?:\bof\b|\bsur\b)\s+(\d[\d\s.]*)/i);
    const labeled = source.match(/(\d[\d\s.]*)\s*(?:produits?|products?|articles?|r[ée]sultats?|results?)\b/i);
    const chosen = data != null ? parseListingCount(data) : parseListingCount((ofTotal?.[1] ?? labeled?.[1] ?? ""));
    if (chosen != null) totals.push(chosen);
  });
  if (totals.length === 0) return null;
  const first = totals[0];
  return totals.every((value) => value === first) ? first : null;
}

function controlIsDisabled(node: { attr: (name: string) => string | undefined }): boolean {
  const className = node.attr("class") ?? "";
  return (
    node.attr("disabled") != null ||
    (node.attr("aria-disabled") ?? "").toLowerCase() === "true" ||
    /(^|\s)(disabled|is-disabled)(\s|$)/i.test(className)
  );
}

function enumerationMatchesListing(html: string, pageUrl: string, declared: number): boolean {
  const offset = listingOffset(pageUrl);
  if (offset == null) return false;
  const links = collectCategoryGridLinks(html, pageUrl);
  if (links.length >= MONITOR_LIMITS.maxProductUrls) return false;
  return offset + links.length === declared;
}

export function listingContinuation(html: string, pageUrl: string): ListingContinuation {
  const $ = cheerio.load(html);
  const nextHref = $("a[rel='next']").attr("href") ?? $("link[rel='next']").attr("href") ?? null;
  if (nextHref) {
    try {
      const next = acceptableListingUrl(new URL(nextHref, pageUrl).toString(), pageUrl);
      if (next) return { kind: "next", url: next };
      return { kind: "unresolved" };
    } catch {
      return { kind: "unresolved" };
    }
  }

  let currentStart = 0;
  let currentPage = 1;
  try {
    const current = new URL(pageUrl);
    currentStart = Number(current.searchParams.get("start") ?? "0");
    currentPage = Number(current.searchParams.get("page") ?? current.searchParams.get("pageNumber") ?? "1");
  } catch {
    return { kind: "unresolved" };
  }

  const best: { url: string; rank: number; found: boolean } = { url: "", rank: -1, found: false };
  let enabledLoadMore = false;
  let disabledTerminator = false;
  let disabledForward = false;
  let sawEarlierPage = false;
  let sawCurrentPage = false;
  $("a[href], button").each((_, element) => {
    const node = $(element);
    const text = `${node.text()} ${node.attr("class") ?? ""} ${node.attr("aria-label") ?? ""} ${node.attr("rel") ?? ""}`;
    const href = node.attr("href");
    const disabled = controlIsDisabled(node);
    if (!href) {
      if (LOAD_MORE.test(text)) {
        if (disabled) disabledTerminator = true;
        else enabledLoadMore = true;
      }
      return;
    }
    let absolute: string;
    try {
      absolute = new URL(href, pageUrl).toString();
    } catch {
      return;
    }
    const accepted = acceptableListingUrl(absolute, pageUrl);
    if (!accepted) return;
    const parsed = new URL(accepted);
    const start = Number(parsed.searchParams.get("start") ?? "0");
    const pageNumber = Number(parsed.searchParams.get("page") ?? parsed.searchParams.get("pageNumber") ?? "0");
    const forward = start > currentStart || pageNumber > currentPage;
    if (forward) {
      if (disabled) {
        disabledForward = true;
        return;
      }
      const rank = start > currentStart ? start : pageNumber;
      if (!best.found || rank > best.rank) {
        best.url = accepted;
        best.rank = rank;
        best.found = true;
      }
      return;
    }
    if (start < currentStart || (pageNumber > 0 && pageNumber < currentPage)) sawEarlierPage = true;
  });
  $("[aria-current='page']").each((_, element) => {
    if (/^\d+$/.test($(element).text().replace(/\s+/g, ""))) sawCurrentPage = true;
  });
  if (best.found) return { kind: "next", url: best.url };
  if (enabledLoadMore) return { kind: "unresolved" };

  const declared = declaredListingCount($);
  if (declared != null) {
    return enumerationMatchesListing(html, pageUrl, declared) ? { kind: "end" } : { kind: "unresolved" };
  }
  if (disabledForward) return { kind: "unresolved" };
  if (sawEarlierPage) return { kind: "end" };
  if (disabledTerminator && sawCurrentPage) return { kind: "end" };
  return { kind: "unresolved" };
}

export type AssignedStop = "completed_category" | "partial_sample" | "interrupted" | "access_denied" | "cancelled";

export function classifyAssignedStop(input: {
  categoriesRequested: number;
  categoriesEnded: number;
  safetyBoundHit: boolean;
  unresolvedContinuation: boolean;
  accessDenied: boolean;
  cancelled: boolean;
}): { stop: AssignedStop; completeCategoryCoverage: boolean } {
  if (input.cancelled) return { stop: "cancelled", completeCategoryCoverage: false };
  if (input.accessDenied) return { stop: "access_denied", completeCategoryCoverage: false };
  if (input.safetyBoundHit || input.unresolvedContinuation) {
    return { stop: "partial_sample", completeCategoryCoverage: false };
  }
  if (input.categoriesRequested > 0 && input.categoriesEnded === input.categoriesRequested) {
    return { stop: "completed_category", completeCategoryCoverage: true };
  }
  return { stop: "interrupted", completeCategoryCoverage: false };
}
