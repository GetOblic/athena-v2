/**
 * Category discovery and ordinary pagination for the shared SFRA companion.
 * Links stay on the open retailer. Access denial stops collection.
 * A safety bound, an enabled load-more control, or ambiguous pagination is partial coverage.
 * Missing a next link does not, by itself, mean the category was fully listed.
 */

import * as cheerio from "cheerio";

import {
  coverageReason,
  type CompletionClause,
  type CoverageReasonToken,
  type ListingCompletionDiagnostic,
  type ListingEvidenceName,
  type ListingIdentityKind,
} from "@/lib/monitor/coverageDiagnostic";
import { selectableCategoryName } from "@/lib/monitor/categoryLabel";
import { MONITOR_LIMITS } from "../../limits";
import { canonicalPublicUrl, classifySfraEntryUrl, isHardDeniedUrl, SFRA_CATEGORY_PATH } from "../../publicPathPolicy";
import {
  sfraGridColorCards,
  sfraMoreGridEvidence,
  sfraPagingDynSize,
  sfraPagingMaxSize,
} from "../../adapters/sfra";
import { accessBlockReason, collectCategoryGridLinks, isGiftCardLink } from "./access";
import { detectSfraRetailer } from "./retailers";

export { coverageReason, type CoverageReasonToken };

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
    const clone = $(element).clone();
    clone.find("script, style, noscript, svg").remove();
    const anchorText = clone.text().replace(/\s+/g, " ").trim();
    const label = selectableCategoryName(anchorText, canonical);
    if (!label || isGiftCardLink(href, label, "")) return;
    seen.add(canonical);
    found.push({ url: canonical, label });
  });
  return found;
}

function retailerCatalogRendered(html: string): boolean {
  const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/\s+/g, " ").trim();
  if (!title) return false;
  if (/just a moment|access denied|err_|this site can.?t be reached|privacy error/i.test(title)) return false;
  const hasHeader = /<header\b/i.test(html);
  const hasNav = /<nav\b|role=["']navigation["']/i.test(html);
  const hasStorefront = /<(?:footer|main)\b/i.test(html);
  return hasHeader && hasNav && hasStorefront;
}

export type CategoryDiscoveryAssessment =
  | { outcome: "categories"; categories: DiscoveredCategory[] }
  | { outcome: "confirmed_empty" }
  | { outcome: "access_denied" }
  | { outcome: "unconfirmed" };

/**
 * Zero categories are a confirmed empty catalog only when the retailer page itself rendered.
 * Access denial comes from the page evidence. A zero count is not that evidence.
 */
export function assessCategoryDiscovery(html: string, pageUrl: string): CategoryDiscoveryAssessment {
  let page: URL;
  try {
    page = new URL(pageUrl);
  } catch {
    return { outcome: "unconfirmed" };
  }
  if (page.protocol !== "https:" || !detectSfraRetailer(page.hostname)) return { outcome: "unconfirmed" };
  if (accessBlockReason(200, html)) return { outcome: "access_denied" };
  const categories = discoverSupportedCategoryLinks(html, pageUrl);
  if (categories.length > 0) return { outcome: "categories", categories };
  if (retailerCatalogRendered(html)) return { outcome: "confirmed_empty" };
  return { outcome: "unconfirmed" };
}

function integerParam(url: URL, names: readonly string[]): number | null {
  for (const name of names) {
    const value = url.searchParams.get(name);
    if (value != null && /^\d+$/.test(value)) return Number(value);
  }
  return null;
}

function listingOffset(pageUrl: string, knownPageSize: number | null = null): number | null {
  try {
    const current = new URL(pageUrl);
    const start = integerParam(current, ["start"]);
    if (start != null) return start;
    const page = integerParam(current, ["page", "pageNumber"]);
    if (page == null || page <= 1) return 0;
    const size = integerParam(current, ["sz", "pageSize", "size"]) ?? (knownPageSize != null && knownPageSize > 0 ? knownPageSize : null);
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

const LISTING_TOTAL_LABEL = /(?:produits?|products?|articles?|r[ée]sultats?|results?)\b/i;

export type DeclaredListingCount = { count: number | null; conflict: boolean };

/**
 * Retailer listing totals are product-link counts, not unique product-family counts.
 * Disagreeing totals are ignored so a family-sized number cannot close the category.
 * `.product-search-count` counts only inside `.product-search-results` with a results label.
 */
export function declaredListingCount($: cheerio.CheerioAPI): DeclaredListingCount {
  const totals: number[] = [];
  const nodes = $(".result-count, .search-result-count, .product-count, [data-product-count], [data-result-count]");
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
  $(".product-search-results").each((_, element) => {
    const root = $(element);
    const countNode = root.find(".product-search-count").first();
    if (!countNode.length) return;
    const compact = countNode.text().replace(/\s+/g, "");
    if (!/^\d{1,6}$/.test(compact)) return;
    if (!LISTING_TOTAL_LABEL.test(root.text().replace(/\s+/g, " "))) return;
    const chosen = Number(compact);
    if (Number.isSafeInteger(chosen)) totals.push(chosen);
  });
  const maxSize = sfraPagingMaxSize($);
  if (maxSize != null) totals.push(maxSize);
  if (totals.length === 0) return { count: null, conflict: false };
  const first = totals[0]!;
  if (!totals.every((value) => value === first)) return { count: null, conflict: true };
  return { count: first, conflict: false };
}

function controlIsDisabled(node: { attr: (name: string) => string | undefined }): boolean {
  const className = node.attr("class") ?? "";
  return (
    node.attr("disabled") != null ||
    (node.attr("aria-disabled") ?? "").toLowerCase() === "true" ||
    /(^|\s)(disabled|is-disabled)(\s|$)/i.test(className)
  );
}

export type ListingContinuationContext = {
  /** Page size learned from an earlier a.more data-url. Not a navigation target. */
  knownPageSize?: number | null;
  /** Units already enumerated on earlier pages of this category. Omitted by legacy callers. */
  enumeratedBefore?: number;
  /**
   * Color-card identities from earlier pages.
   * Used only to decide whether a secondary rendered-count disagreement can be waived.
   * Omitted by legacy callers, which cannot prove the global total on a later page.
   */
  priorColorIdentities?: ReadonlySet<string>;
};

/**
 * The secondary `.paging-product-dyn-size` counter may disagree with unique color cards.
 * That disagreement stays diagnostic when pagination and the unique identities already
 * prove the declared total. It still blocks every other terminal page.
 */
function renderedDisagreementWaived(
  declared: number,
  offset: number,
  cards: number,
  identities: readonly string[],
  context: ListingContinuationContext,
): boolean {
  if (context.enumeratedBefore == null || context.enumeratedBefore !== offset) return false;
  if (cards >= MONITOR_LIMITS.maxProductUrls) return false;
  if (declared < offset || cards !== declared - offset || offset + cards !== declared) return false;
  const prior = context.priorColorIdentities;
  if (prior == null) {
    if (offset !== 0) return false;
    return new Set(identities).size === declared;
  }
  const global = new Set(prior);
  for (const id of identities) global.add(id);
  return global.size === declared;
}

/**
 * Color-card offset is the completion quantity when SFRA paging is present.
 * A matching unique product-link count is a different quantity and does not close the category.
 */
function enumerationClause(
  pageUrl: string,
  declared: number,
  enumeratedLinks: number,
  context: ListingContinuationContext,
  sfra: { cards: number | null; dynSize: number | null; missingIdentity: number; identities: readonly string[] },
): CompletionClause {
  const offset = listingOffset(pageUrl, context.knownPageSize ?? null);
  if (offset == null) return "offset_unknown";
  if (context.enumeratedBefore != null && context.enumeratedBefore !== offset) return "offset_gap";
  if (sfra.cards != null) {
    if (sfra.missingIdentity > 0) return "missing_card_identity";
    const renderedDisagrees = sfra.dynSize != null && sfra.dynSize !== sfra.cards;
    if (
      renderedDisagrees &&
      !renderedDisagreementWaived(declared, offset, sfra.cards, sfra.identities, context)
    ) {
      return "rendered_count_disagrees";
    }
    if (sfra.cards >= MONITOR_LIMITS.maxProductUrls) return "page_bound";
    return offset + sfra.cards === declared ? "declared_count" : "card_total_disagrees";
  }
  if (enumeratedLinks >= MONITOR_LIMITS.maxProductUrls) return "page_bound";
  return offset + enumeratedLinks === declared ? "declared_count" : "link_total_disagrees";
}

/** Product-image carousels are not category pagination or load-more controls. */
function isProductImageCarouselControl(node: { attr: (name: string) => string | undefined }): boolean {
  const className = node.attr("class") ?? "";
  const href = node.attr("href") ?? "";
  const slide = (node.attr("data-slide") ?? "").toLowerCase();
  if (/(^|\s)carousel-control(\s|$)/i.test(className)) return true;
  if (slide === "next" || slide === "prev" || slide === "previous") return true;
  if (/^#carousel-/i.test(href)) return true;
  return false;
}

export type ListingEvidence = ListingEvidenceName;

export type ListingContinuation = {
  kind: "next" | "end" | "unresolved";
  url?: string;
  declaredCount: number | null;
  enumeratedLinks: number;
  evidence: ListingEvidence;
  /** sz from the decoded more-link. Absent when the page does not expose one. */
  pageSize: number | null;
  /** Color cards when SFRA paging is present, otherwise the product links on this page. */
  pageUnits: number;
  /** Color-card ids on this response. They are not persisted. */
  colorIds: readonly string[];
  completion: Omit<ListingCompletionDiagnostic, "uniqueIdentities"> & { uniqueIdentities: null };
};

function continuation(
  kind: ListingContinuation["kind"],
  evidence: ListingEvidence,
  declaredCount: number | null,
  enumeratedLinks: number,
  pageSize: number | null,
  pageUnits: number,
  clause: CompletionClause,
  identity: ListingIdentityKind,
  offset: number | null,
  colorIds: readonly string[],
  rendered: { count: number | null; disagrees: boolean },
  url?: string,
): ListingContinuation {
  const expectedFinalCount =
    declaredCount != null && offset != null && declaredCount >= offset ? declaredCount - offset : null;
  const base = {
    kind,
    declaredCount,
    enumeratedLinks,
    evidence,
    pageSize,
    pageUnits,
    colorIds,
    completion: {
      clause,
      expectedFinalCount,
      actualFinalCount: pageUnits,
      declaredTotal: declaredCount,
      uniqueIdentities: null,
      identity,
      termination: evidence,
      renderedCount: rendered.count,
      renderedCountDisagrees: rendered.disagrees,
    },
  };
  return url ? { ...base, url } : base;
}

export function listingContinuation(
  html: string,
  pageUrl: string,
  context: ListingContinuationContext = {},
): ListingContinuation {
  const $ = cheerio.load(html);
  const enumeratedLinks = collectCategoryGridLinks(html, pageUrl).length;
  const declared = declaredListingCount($);
  const declaredCount = declared.count;
  const grid = sfraMoreGridEvidence($, pageUrl);
  const pageSize = grid.size;
  const maxSize = sfraPagingMaxSize($);
  const cards = maxSize == null ? null : sfraGridColorCards($);
  const sfra = {
    cards: cards ? cards.identities.length : null,
    dynSize: sfraPagingDynSize($),
    missingIdentity: cards?.missingIdentity ?? 0,
    identities: cards?.identities ?? [],
  };
  const pageUnits = sfra.cards ?? enumeratedLinks;
  const identity: ListingIdentityKind = sfra.cards != null ? "color_card" : "product_link";
  const colorIds = cards?.identities ?? [];
  const rendered = {
    count: identity === "color_card" ? sfra.dynSize : null,
    disagrees: identity === "color_card" && sfra.dynSize != null && sfra.dynSize !== sfra.cards,
  };
  const offset = listingOffset(pageUrl, context.knownPageSize ?? null);
  const finish = (
    kind: ListingContinuation["kind"],
    evidence: ListingEvidence,
    clause: CompletionClause,
    url?: string,
  ) =>
    continuation(
      kind,
      evidence,
      declaredCount,
      enumeratedLinks,
      pageSize,
      pageUnits,
      clause,
      identity,
      offset,
      colorIds,
      rendered,
      url,
    );
  const nextHref = $("a[rel='next']").attr("href") ?? $("link[rel='next']").attr("href") ?? null;
  if (nextHref && !/Search-UpdateGrid/i.test(nextHref)) {
    try {
      const next = acceptableListingUrl(new URL(nextHref, pageUrl).toString(), pageUrl);
      if (next && !/Search-UpdateGrid/i.test(next)) return finish("next", "next_page", "next_page", next);
      return finish("unresolved", "unresolved", "unresolved");
    } catch {
      return finish("unresolved", "unresolved", "unresolved");
    }
  }

  let currentStart = 0;
  let currentPage = 1;
  try {
    const current = new URL(pageUrl);
    currentStart = Number(current.searchParams.get("start") ?? "0");
    currentPage = Number(current.searchParams.get("page") ?? current.searchParams.get("pageNumber") ?? "1");
  } catch {
    return finish("unresolved", "unresolved", "unresolved");
  }

  const best: { url: string; rank: number; found: boolean } = { url: "", rank: -1, found: false };
  let enabledLoadMore = false;
  let disabledTerminator = false;
  let disabledForward = false;
  let sawEarlierPage = false;
  let sawCurrentPage = false;
  $("a[href], button").each((_, element) => {
    const node = $(element);
    if (isProductImageCarouselControl(node)) return;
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
    if (/Search-UpdateGrid/i.test(absolute) || /Search-UpdateGrid/i.test(href)) return;
    const accepted = acceptableListingUrl(absolute, pageUrl);
    if (!accepted || /Search-UpdateGrid/i.test(accepted)) return;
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
  if (best.found) return finish("next", "next_page", "next_page", best.url);
  if (enabledLoadMore) return finish("unresolved", "load_more", "load_more");
  if (declaredCount != null) {
    const clause = enumerationClause(pageUrl, declaredCount, enumeratedLinks, context, sfra);
    return clause === "declared_count"
      ? finish("end", "declared_count", clause)
      : finish("unresolved", declared.conflict ? "declared_conflict" : "declared_mismatch", declared.conflict ? "declared_conflict" : clause);
  }
  if (disabledForward) return finish("unresolved", declared.conflict ? "declared_conflict" : "unresolved", declared.conflict ? "declared_conflict" : "unresolved");
  if (sawEarlierPage) return finish("end", "earlier_page", "earlier_page");
  if (disabledTerminator && sawCurrentPage) return finish("end", "disabled_pager", "disabled_pager");
  return finish("unresolved", declared.conflict ? "declared_conflict" : "unresolved", declared.conflict ? "declared_conflict" : "unresolved");
}

export type AssignedStop = "completed_category" | "partial_sample" | "interrupted" | "access_denied" | "cancelled";

export function classifyAssignedStop(input: {
  categoriesRequested: number;
  categoriesEnded: number;
  safetyBoundHit: boolean;
  unresolvedContinuation: boolean;
  accessDenied: boolean;
  cancelled: boolean;
  /** A required page timed out or could not be read. That is not complete coverage. */
  unreliableRead?: boolean;
  /** A product page that could not be extracted is not complete coverage. */
  extractionFailed?: boolean;
  /** Athena rejected a batch. Accepted pages stay in the finish report. */
  batchRejected?: boolean;
}): { stop: AssignedStop; completeCategoryCoverage: boolean } {
  if (input.cancelled) return { stop: "cancelled", completeCategoryCoverage: false };
  if (input.accessDenied) return { stop: "access_denied", completeCategoryCoverage: false };
  if (input.batchRejected) return { stop: "interrupted", completeCategoryCoverage: false };
  if (input.safetyBoundHit || input.unresolvedContinuation || input.unreliableRead || input.extractionFailed) {
    return { stop: "partial_sample", completeCategoryCoverage: false };
  }
  if (input.categoriesRequested > 0 && input.categoriesEnded === input.categoriesRequested) {
    return { stop: "completed_category", completeCategoryCoverage: true };
  }
  return { stop: "interrupted", completeCategoryCoverage: false };
}
