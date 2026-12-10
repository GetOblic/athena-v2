/**
 * Solusquare production adapter.
 * Ports the accepted Toscane parser: homepage categories, listing pagination,
 * sitemap enumeration, prodID family identity, and separate size and length fields.
 * Ordinary HTTP only. No browser rendering.
 */

import * as cheerio from "cheerio";

import type {
  MonitorAdapterCategory,
  MonitorAdapterFamilyRef,
  MonitorAdapterResult,
  MonitorEnumerationValue,
  MonitorExtractedProduct,
  MonitorPageFetch,
  MonitorProductionAdapter,
} from "@/services/monitor/monitorAdapter";
import { hostMatchesRegistrableDomain, isHardDeniedMonitorUrl } from "@/services/monitor/monitorSources";
import { categoryKeyFromUrl } from "@/services/monitor/monitorWebsiteIdentity";
import { MONITOR_ADAPTER_VERSION } from "@/services/monitor/monitorTypes";
import {
  familyColorFromSolusquareProductUrl,
  parseSolusquareProduct,
  prodIdFromSolusquareUrl,
} from "@/services/monitor/solusquareProduct";

const SOLUSQUARE_CATEGORY = /-c-\d+\.htm$/i;
const SOLUSQUARE_PAGE = /-page-\d+\.htm$/i;
const LISTING_PATH = /^(.*-c-\d+)(?:-page-(\d+))?\.htm$/i;
/**
 * Hard safety backstop. Do not raise it to conceal a pagination cycle.
 * A reached bound stays incomplete and keeps a forward resume URL when one exists.
 */
const MAX_LISTING_PAGES = 500;
const MAX_SITEMAPS = 20;
/**
 * Contradictory listing pagination: a self-link, a repeated URL, a backward move,
 * or an explicit next link that is not a forward page of this category.
 * Source coverage stores the code. The jobs error_code check already accepts this
 * shape, and Monitor presentation does not translate listing diagnostics, so no
 * schema or UI change is required. done:false with this code leaves coverage
 * incomplete; partial coverage is not an open phase, so the worker does not retry.
 */
const PAGINATION_LOOP = "PAGINATION_LOOP";

const IRRELEVANT =
  /cadeau|gift|panier|compte|connexion|login|search|recherche|blog|magazine|newsletter|wishlist|favori|accueil|home/i;

function blocked(message: string): MonitorAdapterResult<never> {
  return { ok: false, code: "fetch_failed", message };
}

function absoluteUrl(href: string, baseUrl: string): string | null {
  try {
    const url = new URL(href, baseUrl);
    url.hash = "";
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (isHardDeniedMonitorUrl(url.toString())) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function isSolusquareCategoryPath(pathname: string): boolean {
  return (
    SOLUSQUARE_CATEGORY.test(pathname) &&
    !/-cl-\d+\.htm$/i.test(pathname) &&
    !SOLUSQUARE_PAGE.test(pathname) &&
    !/-p-\d+-coul-\d+\.htm$/i.test(pathname)
  );
}

export function discoverSolusquareCategories(html: string, pageUrl: string): MonitorAdapterCategory[] {
  const $ = cheerio.load(html);
  const found: MonitorAdapterCategory[] = [];
  const seen = new Set<string>();
  $("a[href]").each((_, element) => {
    const href = $(element).attr("href");
    if (!href) return;
    const canonicalUrl = absoluteUrl(href, pageUrl);
    if (!canonicalUrl) return;
    let pathname = "";
    try {
      pathname = decodeURIComponent(new URL(canonicalUrl).pathname);
    } catch {
      return;
    }
    if (!isSolusquareCategoryPath(pathname)) return;
    const displayName = $(element).text().replace(/\s+/g, " ").trim().slice(0, 200);
    if (!displayName || IRRELEVANT.test(displayName) || IRRELEVANT.test(pathname)) return;
    let categoryKey = "";
    try {
      categoryKey = categoryKeyFromUrl(canonicalUrl);
    } catch {
      return;
    }
    if (seen.has(categoryKey)) return;
    let parentCategoryKey: string | null = null;
    $(element)
      .parents("li")
      .each((__, parent) => {
        if (parentCategoryKey) return;
        const parentHref = $(parent).children("a[href]").first().attr("href");
        if (!parentHref) return;
        const parentUrl = absoluteUrl(parentHref, pageUrl);
        if (!parentUrl || parentUrl === canonicalUrl) return;
        try {
          const parentPath = decodeURIComponent(new URL(parentUrl).pathname);
          if (!isSolusquareCategoryPath(parentPath)) return;
          parentCategoryKey = categoryKeyFromUrl(parentUrl);
        } catch {
          parentCategoryKey = null;
        }
      });
    seen.add(categoryKey);
    found.push({ displayName, canonicalUrl, parentCategoryKey });
  });
  const keys = new Set(found.map((category) => categoryKeyFromUrl(category.canonicalUrl)));
  return found.map((category) => ({
    ...category,
    parentCategoryKey:
      category.parentCategoryKey && keys.has(category.parentCategoryKey) && category.parentCategoryKey !== categoryKeyFromUrl(category.canonicalUrl)
        ? category.parentCategoryKey
        : null,
  }));
}

function productLinks(html: string, pageUrl: string): string[] {
  const $ = cheerio.load(html);
  const links: string[] = [];
  const seen = new Set<string>();
  $("a[href]").each((_, element) => {
    const href = $(element).attr("href");
    if (!href) return;
    const absolute = absoluteUrl(href, pageUrl);
    if (!absolute) return;
    if (!prodIdFromSolusquareUrl(absolute)) return;
    if (seen.has(absolute)) return;
    seen.add(absolute);
    links.push(absolute);
  });
  return links;
}

type ListingLocation = {
  href: string;
  key: string;
  host: string;
  stem: string;
  page: number;
};

type ListingStep =
  | { kind: "forward"; url: string; key: string; page: number }
  | { kind: "complete" }
  | { kind: "anomaly" };

function listingLocation(raw: string, baseUrl: string, registrableDomain: string): ListingLocation | null {
  const absolute = absoluteUrl(raw, baseUrl);
  if (!absolute) return null;
  let url: URL;
  try {
    url = new URL(absolute);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!hostMatchesRegistrableDomain(host, registrableDomain)) return null;
  let pathname = "";
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  const match = pathname.match(LISTING_PATH);
  const stem = match?.[1]?.toLowerCase();
  if (!stem || /-cl-\d+\.htm$/i.test(pathname)) return null;
  let page = 1;
  if (match?.[2]) {
    if (!/^[1-9]\d*$/.test(match[2])) return null;
    page = Number(match[2]);
    if (!Number.isSafeInteger(page) || page < 1) return null;
  }
  return { href: absolute, key: `${host}|${stem}|${page}`, host, stem, page };
}

function listingCategoryId(stem: string): string | null {
  return stem.match(/-c-(\d+)$/i)?.[1] ?? null;
}

function sameListing(candidate: ListingLocation, origin: ListingLocation): boolean {
  const categoryId = listingCategoryId(origin.stem);
  return candidate.host === origin.host && categoryId != null && listingCategoryId(candidate.stem) === categoryId;
}

/**
 * The next page is the lowest numbered listing page strictly after the current one.
 * An explicit rel=next link is accepted only when it passes that forward check.
 * A closer numbered page wins over an explicit link that would skip it.
 * Previous-page links alone are a legitimate final page.
 * An explicit next link that is not forward, with no forward candidate, is an anomaly.
 */
function decideNextListing(
  html: string,
  pageUrl: string,
  registrableDomain: string,
  origin: ListingLocation,
): ListingStep {
  const current = listingLocation(pageUrl, pageUrl, registrableDomain);
  if (!current || !sameListing(current, origin)) return { kind: "anomaly" };
  const $ = cheerio.load(html);
  const selected: { page: ListingLocation | null } = { page: null };
  let explicitInvalid = false;
  const consider = (candidate: ListingLocation | null): boolean => {
    if (!candidate || !sameListing(candidate, origin) || candidate.page <= current.page) return false;
    if (!selected.page || candidate.page < selected.page.page) selected.page = candidate;
    return true;
  };
  const collectExplicit = (selector: string) => {
    $(selector).each((_, element) => {
      const rel = ($(element).attr("rel") ?? "").toLowerCase().split(/\s+/);
      if (!rel.includes("next")) return;
      const href = ($(element).attr("href") ?? "").trim();
      if (!consider(href ? listingLocation(href, pageUrl, registrableDomain) : null)) {
        explicitInvalid = true;
      }
    });
  };
  collectExplicit("a[rel]");
  collectExplicit("link[rel]");
  $("a[href]").each((_, element) => {
    const href = $(element).attr("href");
    if (!href || !/-page-\d+\.htm/i.test(href)) return;
    consider(listingLocation(href, pageUrl, registrableDomain));
  });
  const chosen = selected.page;
  if (chosen) return { kind: "forward", url: chosen.href, key: chosen.key, page: chosen.page };
  if (explicitInvalid) return { kind: "anomaly" };
  return { kind: "complete" };
}

function paginationLoop(families: MonitorAdapterFamilyRef[]): MonitorAdapterResult<MonitorEnumerationValue> {
  return {
    ok: true,
    value: { families, done: false, resumeUrl: null, errorCode: PAGINATION_LOOP },
  };
}

function familiesFromUrls(
  urls: readonly string[],
  categoryKey: string | null,
  alreadySeen: ReadonlySet<string>,
  familyLimit: number,
): { families: MonitorAdapterFamilyRef[]; limited: boolean } {
  const families: MonitorAdapterFamilyRef[] = [];
  const seen = new Set(alreadySeen);
  let limited = false;
  for (const productUrl of urls) {
    const familyId = prodIdFromSolusquareUrl(productUrl);
    if (!familyId || seen.has(familyId)) continue;
    if (families.length >= familyLimit) {
      limited = true;
      break;
    }
    seen.add(familyId);
    families.push({ familyId, productUrl, categoryKey });
  }
  return { families, limited };
}

async function readListing(input: {
  startUrl: string;
  categoryKey: string | null;
  registrableDomain: string;
  fetchPage: MonitorPageFetch;
  timeoutMs: number;
  signal?: AbortSignal;
  resumeUrl: string | null;
  familyLimit: number;
  alreadySeen: ReadonlySet<string>;
}): Promise<MonitorAdapterResult<MonitorEnumerationValue>> {
  if (isArmandThiery(input.registrableDomain)) {
    const walked = await readArmandThieryListing({
      ...input,
      acquiredAt: new Date().toISOString(),
    });
    return {
      ok: true,
      value: {
        families: walked.families,
        done: walked.done,
        resumeUrl: walked.resumeUrl,
        ...(walked.errorCode ? { errorCode: walked.errorCode } : {}),
      },
    };
  }
  const families: MonitorAdapterFamilyRef[] = [];
  const seen = new Set(input.alreadySeen);
  const origin = listingLocation(input.startUrl, input.startUrl, input.registrableDomain);
  if (!origin) return paginationLoop(families);
  let url = input.resumeUrl ?? input.startUrl;
  const visited = new Set<string>();
  let pages = 0;
  while (url && families.length < input.familyLimit && pages < MAX_LISTING_PAGES) {
    if (input.signal?.aborted) return blocked("The listing request was aborted.");
    const requested = listingLocation(url, origin.href, input.registrableDomain);
    if (!requested || !sameListing(requested, origin) || visited.has(requested.key)) {
      return paginationLoop(families);
    }
    visited.add(requested.key);
    const page = await input.fetchPage({
      url: requested.href,
      registrableDomain: input.registrableDomain,
      timeoutMs: input.timeoutMs,
      signal: input.signal,
    });
    if (!page.ok || !page.bodyText) {
      return {
        ok: true,
        value: {
          families,
          done: false,
          resumeUrl: requested.href,
          errorCode: page.errorCode ?? "FETCH_FAILED",
        },
      };
    }
    const landed = listingLocation(page.finalUrl, page.finalUrl, input.registrableDomain);
    if (
      !landed ||
      !sameListing(landed, origin) ||
      landed.page < requested.page ||
      (landed.key !== requested.key && visited.has(landed.key))
    ) {
      return paginationLoop(families);
    }
    if (landed.key !== requested.key) visited.add(landed.key);
    const links = productLinks(page.bodyText, landed.href);
    const batch = familiesFromUrls(links, input.categoryKey, seen, input.familyLimit - families.length);
    for (const family of batch.families) {
      seen.add(family.familyId);
      families.push(family);
    }
    const decision = decideNextListing(page.bodyText, landed.href, input.registrableDomain, origin);
    const forward =
      decision.kind === "forward" && decision.page > landed.page && !visited.has(decision.key)
        ? decision
        : null;
    const moreOnPage = links.some((link) => {
      const familyId = prodIdFromSolusquareUrl(link);
      return familyId != null && !seen.has(familyId);
    });
    if (families.length >= input.familyLimit) {
      if (moreOnPage) {
        return { ok: true, value: { families, done: false, resumeUrl: landed.href } };
      }
      if (forward) {
        return { ok: true, value: { families, done: false, resumeUrl: forward.url } };
      }
      if (decision.kind === "complete") {
        return { ok: true, value: { families, done: true, resumeUrl: null } };
      }
      return paginationLoop(families);
    }
    if (decision.kind === "complete") {
      return { ok: true, value: { families, done: true, resumeUrl: null } };
    }
    if (!forward) return paginationLoop(families);
    url = forward.url;
    pages += 1;
  }
  if (pages >= MAX_LISTING_PAGES && url) {
    return {
      ok: true,
      value: { families, done: false, resumeUrl: url, errorCode: "LISTING_BOUND" },
    };
  }
  return { ok: true, value: { families, done: true, resumeUrl: null } };
}

function sitemapLocs(xml: string): string[] {
  const locs: string[] = [];
  const pattern = /<loc>\s*([^<\s]+)\s*<\/loc>/gi;
  let match = pattern.exec(xml);
  while (match) {
    if (match[1]) locs.push(match[1].trim());
    match = pattern.exec(xml);
  }
  return locs;
}

async function readSitemapProducts(input: {
  origin: string;
  registrableDomain: string;
  fetchPage: MonitorPageFetch;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<string[] | null> {
  const root = await input.fetchPage({
    url: `${input.origin}/sitemap.xml`,
    registrableDomain: input.registrableDomain,
    timeoutMs: input.timeoutMs,
    acceptXml: true,
    signal: input.signal,
  });
  if (!root.ok || !root.bodyText) return null;
  const locs = sitemapLocs(root.bodyText);
  const products: string[] = [];
  const nested = locs.filter((loc) => /sitemap/i.test(loc) && !prodIdFromSolusquareUrl(loc)).slice(0, MAX_SITEMAPS);
  const pages = locs.some((loc) => prodIdFromSolusquareUrl(loc)) ? [root.bodyText] : [];
  for (const loc of nested) {
    if (input.signal?.aborted) break;
    const child = await input.fetchPage({
      url: loc,
      registrableDomain: input.registrableDomain,
      timeoutMs: input.timeoutMs,
      acceptXml: true,
      signal: input.signal,
    });
    if (child.ok && child.bodyText) pages.push(child.bodyText);
  }
  if (pages.length === 0 && locs.length > 0 && nested.length === 0) return null;
  for (const page of pages.length > 0 ? pages : [root.bodyText]) {
    for (const loc of sitemapLocs(page)) {
      if (prodIdFromSolusquareUrl(loc)) products.push(loc);
    }
  }
  return products.length > 0 ? products : null;
}

function formatPrice(value: number | null): string | null {
  if (value == null || !Number.isFinite(value) || value < 0) return null;
  return (Math.round(value * 100) / 100).toFixed(2);
}

function httpsImage(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || isHardDeniedMonitorUrl(url.toString())) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function splitSizeAndLength(labels: readonly string[]): { sizes: string[] | null; lengths: string[] | null } {
  const sizes: string[] = [];
  const lengths: string[] = [];
  for (const label of labels) {
    if (/longueur|length/i.test(label)) lengths.push(label);
    else sizes.push(label);
  }
  return {
    sizes: sizes.length > 0 ? sizes : null,
    lengths: lengths.length > 0 ? lengths : null,
  };
}

export const SOLUSQUARE_POPULARITY_SORT = "ventes" as const;

export type SolusquareSortSelection = {
  selectedValue: string | null;
  hiddenValue: string | null;
};

export type SolusquarePopularityCard = {
  familyId: string;
  colorId: string;
  pageNumber: number;
  withinPagePosition: number;
};

export type SolusquarePopularityPage = {
  pageNumber: number;
  cardCount: number;
};

/**
 * Popularity listing for one selected category.
 * Rank is a color-card position in the merchant sequence.
 * It is not a unique-family rank and it is not a sales count.
 */
export type SolusquarePopularityWalk = {
  requestedSort: typeof SOLUSQUARE_POPULARITY_SORT;
  scopeKey: string;
  acquiredAt: string;
  sortValidated: boolean;
  complete: boolean;
  pages: SolusquarePopularityPage[];
  cards: SolusquarePopularityCard[];
  denominator: number | null;
  granularity: "color_card";
  representsUniqueFamilyRank: false;
  representsVerifiedSales: false;
  errorCode: string | null;
};

export function withSolusquareListingSort(rawUrl: string, sortId: typeof SOLUSQUARE_POPULARITY_SORT): string {
  const url = new URL(rawUrl);
  url.hash = "";
  url.searchParams.set("tri", sortId);
  return url.toString();
}

export function readSolusquareSortSelection(html: string): SolusquareSortSelection {
  const $ = cheerio.load(html);
  const selected = $("#tri li.selected").first().attr("data-value") ?? "";
  const hidden = $("input[name='tri']").first().attr("value") ?? "";
  return {
    selectedValue: selected.trim() || null,
    hiddenValue: hidden.trim() || null,
  };
}

export function popularitySortHolds(finalUrl: string, selection: SolusquareSortSelection): boolean {
  if (selection.selectedValue && selection.selectedValue !== SOLUSQUARE_POPULARITY_SORT) return false;
  if (selection.hiddenValue && selection.hiddenValue !== SOLUSQUARE_POPULARITY_SORT) return false;
  if (
    selection.selectedValue === SOLUSQUARE_POPULARITY_SORT ||
    selection.hiddenValue === SOLUSQUARE_POPULARITY_SORT
  ) {
    return true;
  }
  try {
    return new URL(finalUrl).searchParams.get("tri") === SOLUSQUARE_POPULARITY_SORT;
  } catch {
    return false;
  }
}

export async function readSolusquarePopularityListing(input: {
  categoryUrl: string;
  scopeKey: string;
  registrableDomain: string;
  fetchPage: MonitorPageFetch;
  timeoutMs: number;
  signal?: AbortSignal;
  acquiredAt: string;
}): Promise<SolusquarePopularityWalk> {
  const base = (): SolusquarePopularityWalk => ({
    requestedSort: SOLUSQUARE_POPULARITY_SORT,
    scopeKey: input.scopeKey,
    acquiredAt: input.acquiredAt,
    sortValidated: false,
    complete: false,
    pages: [],
    cards: [],
    denominator: null,
    granularity: "color_card",
    representsUniqueFamilyRank: false,
    representsVerifiedSales: false,
    errorCode: null,
  });
  const start = withSolusquareListingSort(input.categoryUrl, SOLUSQUARE_POPULARITY_SORT);
  const origin = listingLocation(start, start, input.registrableDomain);
  if (!origin) return { ...base(), errorCode: "INVALID_LISTING" };
  let url: string | null = start;
  const visited = new Set<string>();
  const cards: SolusquarePopularityCard[] = [];
  const pages: SolusquarePopularityPage[] = [];
  const seenCards = new Set<string>();
  let loops = 0;
  while (url && loops < MAX_LISTING_PAGES) {
    if (input.signal?.aborted) return { ...base(), pages, cards, errorCode: "ABORTED" };
    const requested = listingLocation(url, origin.href, input.registrableDomain);
    if (!requested || !sameListing(requested, origin) || visited.has(requested.key)) {
      return { ...base(), pages, cards, errorCode: PAGINATION_LOOP };
    }
    visited.add(requested.key);
    const page = await input.fetchPage({
      url: requested.href,
      registrableDomain: input.registrableDomain,
      timeoutMs: input.timeoutMs,
      signal: input.signal,
    });
    if (!page.ok || !page.bodyText) {
      return {
        ...base(),
        pages,
        cards,
        sortValidated: pages.length > 0,
        errorCode: page.errorCode ?? "FETCH_FAILED",
      };
    }
    const landed = listingLocation(page.finalUrl, page.finalUrl, input.registrableDomain);
    if (!landed || !sameListing(landed, origin) || landed.page < requested.page) {
      return { ...base(), pages, cards, errorCode: PAGINATION_LOOP };
    }
    if (!popularitySortHolds(page.finalUrl, readSolusquareSortSelection(page.bodyText))) {
      return { ...base(), pages, errorCode: "SORT_NOT_PRESERVED" };
    }
    let within = 0;
    for (const link of productLinks(page.bodyText, landed.href)) {
      const identity = familyColorFromSolusquareProductUrl(link);
      if (!identity) continue;
      const key = `${identity.familyId}:${identity.colorId}`;
      if (seenCards.has(key)) continue;
      seenCards.add(key);
      within += 1;
      cards.push({
        familyId: identity.familyId,
        colorId: identity.colorId,
        pageNumber: landed.page,
        withinPagePosition: within,
      });
    }
    pages.push({ pageNumber: landed.page, cardCount: within });
    const decision = decideNextListing(page.bodyText, landed.href, input.registrableDomain, origin);
    if (decision.kind === "complete") {
      return {
        ...base(),
        sortValidated: true,
        complete: true,
        pages,
        cards,
        denominator: cards.length,
        errorCode: null,
      };
    }
    if (decision.kind !== "forward" || decision.page <= landed.page || visited.has(decision.key)) {
      return { ...base(), pages, cards, sortValidated: true, errorCode: PAGINATION_LOOP };
    }
    url = withSolusquareListingSort(decision.url, SOLUSQUARE_POPULARITY_SORT);
    loops += 1;
  }
  return { ...base(), pages, cards, sortValidated: true, errorCode: "LISTING_BOUND" };
}

const ARMAND_THIERY_DOMAIN = "armandthiery.fr";
const ARMAND_WOMENS_CATEGORY_IDS = new Set(["23", "24", "22", "19", "18", "25", "26", "21", "20", "27"]);
const LISTING_INCOMPLETE = "LISTING_INCOMPLETE";

function isArmandThiery(registrableDomain: string): boolean {
  return registrableDomain.toLowerCase().replace(/\.$/, "") === ARMAND_THIERY_DOMAIN;
}

function listingParam(params: string, key: string): string | null {
  const match = params.match(new RegExp(`(?:^|[^A-Za-z0-9_])${key}\\s*:\\s*(?:'([^']*)'|(\\d+))`, "i"));
  return match?.[1] ?? match?.[2] ?? null;
}

function sameIdSet(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  const seen = new Set(left);
  if (seen.size !== right.length) return false;
  return right.every((id) => seen.has(id));
}

/**
 * Color-card order is the `li.prod` sequence.
 * Sibling swatch anchors inside a card are not additional positions.
 */
export function solusquareColorCards(html: string, pageUrl: string): Array<{
  familyId: string;
  colorId: string;
  productUrl: string;
}> {
  const $ = cheerio.load(html);
  const cards: Array<{ familyId: string; colorId: string; productUrl: string }> = [];
  $("li.prod").each((_, element) => {
    const node = $(element);
    const params = node.attr("data-params") ?? "";
    const familyId = listingParam(params, "prodid");
    const colorId = listingParam(params, "colorid");
    if (!familyId || !colorId) return;
    let productUrl: string | null = null;
    node.find("a[href]").each((__, anchor) => {
      if (productUrl) return;
      const href = $(anchor).attr("href");
      if (!href) return;
      const absolute = absoluteUrl(href, pageUrl);
      if (!absolute) return;
      const identity = familyColorFromSolusquareProductUrl(absolute);
      if (!identity || identity.familyId !== familyId || identity.colorId !== colorId) return;
      productUrl = absolute;
    });
    if (!productUrl) return;
    cards.push({ familyId, colorId, productUrl });
  });
  return cards;
}

export function solusquareCurrentListFamilies(html: string): string[] | null {
  const $ = cheerio.load(html);
  const value = $("input#currentList").attr("value");
  if (value == null) return null;
  const ids: string[] = [];
  for (const part of value.split(",")) {
    const match = part.trim().match(/-p-(\d+)$/i);
    if (match?.[1]) ids.push(match[1]);
  }
  return ids;
}

function armandWomensCategory(category: MonitorAdapterCategory): boolean {
  let pathname = "";
  try {
    pathname = decodeURIComponent(new URL(category.canonicalUrl).pathname);
  } catch {
    return false;
  }
  if (/-s-\d+/i.test(pathname) || /-tp-\d+/i.test(pathname)) return false;
  const categoryId = pathname.match(/-c-(\d+)\.htm$/i)?.[1];
  return categoryId != null && ARMAND_WOMENS_CATEGORY_IDS.has(categoryId);
}

export type ArmandThieryListing = {
  families: MonitorAdapterFamilyRef[];
  done: boolean;
  resumeUrl: string | null;
  errorCode?: string;
  popularity: SolusquarePopularityWalk | null;
  /** Unique color cards seen on this walk. Not a family count. */
  colorCardCount: number;
};

/**
 * One tri=ventes walk for Armand Thiery discovery and, when the sort holds, popularity.
 * A page that does not confirm ventes still contributes families and contributes no ranks.
 * Completion requires the natural end, forward page continuity, and the currentList family set.
 */
export async function readArmandThieryListing(input: {
  startUrl: string;
  categoryKey: string | null;
  registrableDomain: string;
  fetchPage: MonitorPageFetch;
  timeoutMs: number;
  signal?: AbortSignal;
  resumeUrl: string | null;
  familyLimit: number;
  alreadySeen: ReadonlySet<string>;
  acquiredAt: string;
}): Promise<ArmandThieryListing> {
  const unfinished = (
    families: MonitorAdapterFamilyRef[],
    resumeUrl: string | null,
    errorCode: string | undefined,
    colorCardCount: number,
  ): ArmandThieryListing => ({
    families,
    done: false,
    resumeUrl,
    ...(errorCode ? { errorCode } : {}),
    popularity: null,
    colorCardCount,
  });
  const families: MonitorAdapterFamilyRef[] = [];
  const seenFamilies = new Set(input.alreadySeen);
  const start = withSolusquareListingSort(input.startUrl, SOLUSQUARE_POPULARITY_SORT);
  const origin = listingLocation(start, start, input.registrableDomain);
  if (!origin) return unfinished(families, null, PAGINATION_LOOP, 0);
  let url: string | null = input.resumeUrl
    ? withSolusquareListingSort(input.resumeUrl, SOLUSQUARE_POPULARITY_SORT)
    : start;
  const visited = new Set<string>();
  const seenCards = new Set<string>();
  const cardFamilies = new Set<string>();
  const popularityCards: SolusquarePopularityCard[] = [];
  const popularityPages: SolusquarePopularityPage[] = [];
  let sortOk = true;
  let listIds: string[] | null = null;
  let listBroken = false;
  let pages = 0;

  const finish = (colorCardCount: number): ArmandThieryListing => {
    const expected = listIds ?? [];
    const observed = new Set(cardFamilies);
    for (const id of input.alreadySeen) {
      if (expected.includes(id)) observed.add(id);
    }
    const extra = [...cardFamilies].some((id) => !expected.includes(id));
    const missing = expected.some((id) => !observed.has(id));
    const consistent = !listBroken && listIds != null && listIds.length > 0 && !extra && !missing && sameIdSet(listIds, [...new Set(listIds)]);
    if (!consistent) return unfinished(families, null, LISTING_INCOMPLETE, colorCardCount);
    const popularity: SolusquarePopularityWalk | null =
      sortOk && input.resumeUrl == null
        ? {
            requestedSort: SOLUSQUARE_POPULARITY_SORT,
            scopeKey: input.categoryKey ?? "",
            acquiredAt: input.acquiredAt,
            sortValidated: true,
            complete: true,
            pages: popularityPages,
            cards: popularityCards,
            denominator: popularityCards.length,
            granularity: "color_card",
            representsUniqueFamilyRank: false,
            representsVerifiedSales: false,
            errorCode: null,
          }
        : null;
    return { families, done: true, resumeUrl: null, popularity, colorCardCount };
  };

  while (url && families.length < input.familyLimit && pages < MAX_LISTING_PAGES) {
    if (input.signal?.aborted) return unfinished(families, url, "ABORTED", seenCards.size);
    const requested = listingLocation(url, origin.href, input.registrableDomain);
    if (!requested || !sameListing(requested, origin) || visited.has(requested.key)) {
      return unfinished(families, null, PAGINATION_LOOP, seenCards.size);
    }
    visited.add(requested.key);
    const page = await input.fetchPage({
      url: requested.href,
      registrableDomain: input.registrableDomain,
      timeoutMs: input.timeoutMs,
      signal: input.signal,
    });
    if (!page.ok || !page.bodyText) {
      return unfinished(families, requested.href, page.errorCode ?? "FETCH_FAILED", seenCards.size);
    }
    const landed = listingLocation(page.finalUrl, page.finalUrl, input.registrableDomain);
    if (!landed || !sameListing(landed, origin) || landed.page !== requested.page) {
      return unfinished(families, null, PAGINATION_LOOP, seenCards.size);
    }
    if (!popularitySortHolds(page.finalUrl, readSolusquareSortSelection(page.bodyText))) {
      sortOk = false;
      popularityCards.length = 0;
      popularityPages.length = 0;
    }
    const listed = solusquareCurrentListFamilies(page.bodyText);
    if (!listed || listed.length === 0) listBroken = true;
    else if (!listIds) listIds = listed;
    else if (!sameIdSet(listIds, listed)) listBroken = true;

    const pageCards = solusquareColorCards(page.bodyText, landed.href);
    let within = 0;
    let stopped = false;
    for (const card of pageCards) {
      const key = `${card.familyId}:${card.colorId}`;
      if (seenCards.has(key)) continue;
      if (!seenFamilies.has(card.familyId) && families.length >= input.familyLimit) {
        stopped = true;
        break;
      }
      seenCards.add(key);
      cardFamilies.add(card.familyId);
      within += 1;
      if (sortOk) {
        popularityCards.push({
          familyId: card.familyId,
          colorId: card.colorId,
          pageNumber: landed.page,
          withinPagePosition: within,
        });
      }
      if (!seenFamilies.has(card.familyId)) {
        seenFamilies.add(card.familyId);
        families.push({ familyId: card.familyId, productUrl: card.productUrl, categoryKey: input.categoryKey });
      }
    }
    if (sortOk) popularityPages.push({ pageNumber: landed.page, cardCount: within });
    const decision = decideNextListing(page.bodyText, landed.href, input.registrableDomain, origin);
    const forward =
      decision.kind === "forward" && decision.page === landed.page + 1 && !visited.has(decision.key)
        ? decision
        : null;
    const resumeHere = withSolusquareListingSort(landed.href, SOLUSQUARE_POPULARITY_SORT);
    const resumeNext = forward ? withSolusquareListingSort(forward.url, SOLUSQUARE_POPULARITY_SORT) : null;
    if (families.length >= input.familyLimit) {
      if (stopped) return unfinished(families, resumeHere, undefined, seenCards.size);
      if (resumeNext) return unfinished(families, resumeNext, undefined, seenCards.size);
      if (decision.kind === "complete") return finish(seenCards.size);
      return unfinished(families, null, PAGINATION_LOOP, seenCards.size);
    }
    if (decision.kind === "complete") return finish(seenCards.size);
    if (!forward) return unfinished(families, null, PAGINATION_LOOP, seenCards.size);
    url = resumeNext;
    pages += 1;
  }
  if (pages >= MAX_LISTING_PAGES && url) {
    return unfinished(families, url, "LISTING_BOUND", seenCards.size);
  }
  return finish(seenCards.size);
}

export const solusquareProductionAdapter: MonitorProductionAdapter = {
  id: "solusquare",
  version: MONITOR_ADAPTER_VERSION,
  recognizes(sourceId: string): boolean {
    return sourceId === "toscane" || sourceId === "armand-thiery";
  },
  async discoverCategories(input) {
    if (input.signal?.aborted) return blocked("Category discovery was aborted.");
    const page = await input.fetchPage({
      url: input.canonicalUrl,
      registrableDomain: input.registrableDomain,
      timeoutMs: input.timeoutMs,
      signal: input.signal,
    });
    if (!page.ok || !page.bodyText) {
      return blocked(page.errorCode ?? "Category discovery failed.");
    }
    let categories = discoverSolusquareCategories(page.bodyText, page.finalUrl);
    if (isArmandThiery(input.registrableDomain)) {
      const permanent = categories.filter(armandWomensCategory);
      const keys = new Set(permanent.map((category) => categoryKeyFromUrl(category.canonicalUrl)));
      categories = permanent.map((category) => ({
        ...category,
        parentCategoryKey:
          category.parentCategoryKey && keys.has(category.parentCategoryKey) ? category.parentCategoryKey : null,
      }));
    }
    return { ok: true, value: { categories, complete: categories.length > 0 } };
  },
  async enumerateScope(input) {
    if (input.familyLimit <= 0) {
      return { ok: true, value: { families: [], done: false, resumeUrl: input.resumeUrl } };
    }
    if (input.scope.kind === "category") {
      return readListing({
        startUrl: input.scope.canonicalUrl,
        categoryKey: input.scope.categoryKey,
        registrableDomain: input.registrableDomain,
        fetchPage: input.fetchPage,
        timeoutMs: input.timeoutMs,
        signal: input.signal,
        resumeUrl: input.resumeUrl,
        familyLimit: input.familyLimit,
        alreadySeen: input.alreadySeen,
      });
    }
    const origin = new URL(input.scope.canonicalUrl).origin;
    const resumeIsListing = input.resumeUrl != null && !/sitemap/i.test(input.resumeUrl);
    if (!isArmandThiery(input.registrableDomain) && !resumeIsListing) {
      const products = await readSitemapProducts({
        origin,
        registrableDomain: input.registrableDomain,
        fetchPage: input.fetchPage,
        timeoutMs: input.timeoutMs,
        signal: input.signal,
      });
      if (products) {
        const batch = familiesFromUrls(products, null, input.alreadySeen, input.familyLimit);
        const seenAfter = new Set(input.alreadySeen);
        for (const family of batch.families) seenAfter.add(family.familyId);
        const remaining = products.some((url) => {
          const familyId = prodIdFromSolusquareUrl(url);
          return familyId != null && !seenAfter.has(familyId);
        });
        return {
          ok: true,
          value: {
            families: batch.families,
            done: !remaining,
            resumeUrl: remaining ? `${origin}/sitemap.xml` : null,
          },
        };
      }
    }
    if (input.scope.categoryUrls.length === 0) {
      return {
        ok: true,
        value: { families: [], done: false, resumeUrl: null, errorCode: "SITEMAP_UNAVAILABLE" },
      };
    }
    const families: MonitorAdapterFamilyRef[] = [];
    const seen = new Set(input.alreadySeen);
    let start = 0;
    if (input.resumeUrl) {
      const resumePath = new URL(input.resumeUrl).pathname;
      const index = input.scope.categoryUrls.findIndex((url) => {
        try {
          return new URL(url).pathname === resumePath || input.resumeUrl?.startsWith(url);
        } catch {
          return false;
        }
      });
      if (index >= 0) start = index;
    }
    for (let index = start; index < input.scope.categoryUrls.length; index += 1) {
      const categoryUrl = input.scope.categoryUrls[index] ?? "";
      let categoryKey: string | null = null;
      try {
        categoryKey = categoryKeyFromUrl(categoryUrl);
      } catch {
        categoryKey = null;
      }
      const listed = await readListing({
        startUrl: categoryUrl,
        categoryKey,
        registrableDomain: input.registrableDomain,
        fetchPage: input.fetchPage,
        timeoutMs: input.timeoutMs,
        signal: input.signal,
        resumeUrl: index === start ? input.resumeUrl : null,
        familyLimit: input.familyLimit - families.length,
        alreadySeen: seen,
      });
      if (!listed.ok) return listed;
      for (const family of listed.value.families) {
        seen.add(family.familyId);
        families.push(family);
      }
      if (!listed.value.done) {
        return {
          ok: true,
          value: {
            families,
            done: false,
            resumeUrl: listed.value.resumeUrl,
            errorCode: listed.value.errorCode,
          },
        };
      }
      if (families.length >= input.familyLimit) {
        const next = input.scope.categoryUrls[index + 1] ?? null;
        return { ok: true, value: { families, done: next == null, resumeUrl: next } };
      }
    }
    return { ok: true, value: { families, done: true, resumeUrl: null } };
  },
  async extractFamily(input) {
    if (input.signal?.aborted) return blocked("Product extraction was aborted.");
    const page = await input.fetchPage({
      url: input.productUrl,
      registrableDomain: input.registrableDomain,
      timeoutMs: input.timeoutMs,
      signal: input.signal,
    });
    if (!page.ok || !page.bodyText) {
      return blocked(page.errorCode ?? "Product extraction failed.");
    }
    const parsed = parseSolusquareProduct(page.bodyText, page.finalUrl, input.observedAt);
    const familyId = parsed.htmlProdId ?? parsed.urlProdId;
    if (!familyId || familyId !== input.familyId) {
      return blocked("The product page did not confirm the enumerated family identity.");
    }
    const names = parsed.family.colorPatternNames.filter((name) => name.trim().length > 0);
    const ids = parsed.family.colorPatternIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0);
    const axes = splitSizeAndLength(parsed.family.sizeOptions);
    const currency = parsed.family.currency ? parsed.family.currency.trim().toUpperCase() : null;
    const product: MonitorExtractedProduct = {
      familyId,
      productUrl: parsed.family.productUrl,
      productName: parsed.family.productName,
      category: parsed.family.category,
      priceAmount: formatPrice(parsed.family.price),
      currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : null,
      colorPatternNames: names.length > 0 ? names : null,
      colorPatternIds: ids.length === names.length && ids.length > 0 ? ids : null,
      distinctVariationCount: names.length,
      sizes: axes.sizes,
      lengths: axes.lengths,
      imageUrl: httpsImage(parsed.family.imageUrl),
    };
    return { ok: true, value: product };
  },
};
