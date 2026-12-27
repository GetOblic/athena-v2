/**
 * Same-origin Marks & Spencer SSR listing acquisition.
 * Unique listing-hit IDs are colourways. Parents join only on productExternalId.
 * Ranking is not acquired. Pacing applies only to callers of this module.
 *
 * Exact-multiple categories cannot complete: a successor past the last page
 * redirects to page 1. That deferred contract is M7-R25.
 */

import type { MonitorPageFetch } from "@/services/monitor/monitorAdapter";
import {
  mandsSsrCategoryCanonicalUrl,
  mandsSsrCategoryConfig,
  mandsSsrListingPageNumber,
  mandsSsrListingPageUrl,
  parentNumericId,
  type MandsSsrSourceConfig,
} from "@/services/monitor/mandsSsrConfig";
import { parseNextData } from "@/services/monitor/mandsSsrProduct";

export const MANDS_SSR_REQUEST_GAP_MS = 2000;
export const MANDS_SSR_MAX_RETRIES = 2;
export const MANDS_SSR_MAX_RETRY_AFTER_MS = 120_000;
/**
 * Adapter-local listing bound. Tops occupancy is about 80 pages.
 * This does not raise a global execution bound. A reached bound stays incomplete.
 */
export const MANDS_SSR_MAX_LISTING_PAGES = 120;

export const MANDS_SSR_EXACT_MULTIPLE_REQUIREMENT = "M7-R25" as const;

type HostPace = { tail: Promise<void>; lastAt: number };

const hostPace = new Map<string, HostPace>();
let gapOverrideMs: number | null = null;

export function setMandsSsrRequestGapOverrideMs(ms: number | null): void {
  gapOverrideMs = ms;
}

export function resetMandsSsrRequestPacing(): void {
  hostPace.clear();
  gapOverrideMs = null;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hostOf(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function paceMandsSsrFetch(
  fetchPage: MonitorPageFetch,
  options?: {
    gapMs?: number;
    maxRetries?: number;
    sleep?: (ms: number) => Promise<void>;
  },
): MonitorPageFetch {
  const gapMs = options?.gapMs ?? gapOverrideMs ?? MANDS_SSR_REQUEST_GAP_MS;
  const maxRetries = options?.maxRetries ?? MANDS_SSR_MAX_RETRIES;
  const sleep = options?.sleep ?? delay;
  return async (input) => {
    const host = hostOf(input.url);
    if (!host) return fetchPage(input);
    const state = hostPace.get(host) ?? { tail: Promise.resolve(), lastAt: 0 };
    const run = state.tail.then(async () => {
      let attempt = 0;
      while (true) {
        if (attempt === 0 && state.lastAt > 0 && gapMs > 0) {
          const wait = gapMs - (Date.now() - state.lastAt);
          if (wait > 0) await sleep(wait);
        }
        const result = await fetchPage({ ...input, retry: attempt > 0 ? true : undefined });
        state.lastAt = Date.now();
        const limited = !result.ok && (result.status === 429 || result.errorCode === "HTTP_429");
        if (!limited || attempt >= maxRetries) return result;
        const retryAfter = result.retryAfterSeconds;
        if (typeof retryAfter !== "number" || !Number.isFinite(retryAfter) || retryAfter < 0) return result;
        attempt += 1;
        await sleep(Math.min(Math.round(retryAfter * 1000), MANDS_SSR_MAX_RETRY_AFTER_MS));
      }
    });
    state.tail = run.then(
      () => undefined,
      () => undefined,
    );
    hostPace.set(host, state);
    return run;
  };
}

export type MandsSsrListingHit = {
  listingId: string;
  familyId: string;
  productUrl: string;
  slug: string;
};

export type MandsSsrListingPage = {
  page: number;
  offset: number;
  hits: MandsSsrListingHit[];
  totalItems: number | null;
  completePage: boolean;
};

export type MandsSsrWalkResult = {
  families: Array<{ familyId: string; productUrl: string; listingColourwayIds: string[] }>;
  listingHitIds: string[];
  done: boolean;
  resumeUrl: string | null;
  errorCode?: string;
  pagesRead: number;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function clpFromSeoPath(seoPath: string): { slug: string; numericId: string } | null {
  const path = seoPath.split("?")[0] ?? "";
  const match = path.match(/^\/([^/]+)\/p\/clp([1-9]\d*)$/i);
  if (!match?.[1] || !match[2]) return null;
  return { slug: match[1], numericId: match[2] };
}

function isDsIdentity(hit: Record<string, unknown>): boolean {
  const id = typeof hit.id === "string" ? hit.id : "";
  const external = typeof hit.productExternalId === "string" ? hit.productExternalId : "";
  const seo = typeof hit.seoPath === "string" ? hit.seoPath : "";
  return /^DS/i.test(id) || /^DS/i.test(external) || /\/p\/ds[0-9a-f]+/i.test(seo);
}

export function parseMandsSsrListingPage(input: {
  html: string;
  requestedUrl: string;
  finalUrl: string;
  config: MandsSsrSourceConfig;
  path: string;
  expectedPage: number;
}): { ok: true; page: MandsSsrListingPage } | { ok: false; errorCode: string } {
  const category = mandsSsrCategoryConfig(input.config, input.path);
  if (!category) return { ok: false, errorCode: "DISCOVERY_FAILED" };
  const landedPage = mandsSsrListingPageNumber(input.finalUrl, input.config, input.path);
  if (input.expectedPage > 1 && (landedPage == null || landedPage === 1)) {
    return { ok: false, errorCode: "PAGINATION_LOOP" };
  }
  if (landedPage !== input.expectedPage) return { ok: false, errorCode: "PAGINATION_LOOP" };

  const nextData = parseNextData(input.html);
  const props = asRecord(asRecord(nextData?.props)?.pageProps);
  if (!props) return { ok: false, errorCode: "DISCOVERY_FAILED" };

  const canonical = typeof props.canonicalUrl === "string" ? props.canonicalUrl : "";
  if (canonical !== mandsSsrCategoryCanonicalUrl(input.config, input.path)) {
    return { ok: false, errorCode: "DISCOVERY_FAILED" };
  }
  const queryVariables = asRecord(props.queryVariables);
  if (!queryVariables || queryVariables.listPageQuery !== category.categoryId) {
    return { ok: false, errorCode: "DISCOVERY_FAILED" };
  }
  if (queryVariables.rows !== input.config.pageSize) return { ok: false, errorCode: "DISCOVERY_FAILED" };

  const nav = asRecord(asRecord(props.serverSideNavResponseFed)?.navigationCategoryByUrl);
  if (!nav || nav.identifier !== category.categoryId) return { ok: false, errorCode: "DISCOVERY_FAILED" };
  const viewType = asRecord(nav.pageDetails)?.viewType;
  if (viewType !== "MODEL") return { ok: false, errorCode: "DISCOVERY_FAILED" };

  const search = asRecord(asRecord(asRecord(props.serverSideGqlResponseFed)?.productPageData)?.search);
  const results = asRecord(search?.results);
  if (!results || !Array.isArray(results.products)) return { ok: false, errorCode: "DISCOVERY_FAILED" };
  const pagination = asRecord(results.pagination);
  const offset = pagination?.offset;
  const limit = pagination?.limit;
  if (limit !== input.config.pageSize) return { ok: false, errorCode: "DISCOVERY_FAILED" };
  if (offset !== (input.expectedPage - 1) * input.config.pageSize) return { ok: false, errorCode: "DISCOVERY_FAILED" };
  if (typeof props.initPage === "number" && props.initPage !== input.expectedPage) {
    return { ok: false, errorCode: "DISCOVERY_FAILED" };
  }

  const hits: MandsSsrListingHit[] = [];
  const seen = new Set<string>();
  for (const raw of results.products) {
    const hit = asRecord(raw);
    if (!hit) return { ok: false, errorCode: "DISCOVERY_FAILED" };
    if (isDsIdentity(hit)) return { ok: false, errorCode: "UNSUPPORTED_IDENTITY" };
    const listingId = typeof hit.id === "string" ? hit.id.trim() : "";
    const familyId = typeof hit.productExternalId === "string" ? hit.productExternalId.trim() : "";
    const seoPath = typeof hit.seoPath === "string" ? hit.seoPath.trim() : "";
    const numeric = parentNumericId(familyId);
    const clp = clpFromSeoPath(seoPath);
    if (!listingId || !/^[1-9]\d*$/.test(listingId) || !numeric || !clp) {
      return { ok: false, errorCode: "DISCOVERY_FAILED" };
    }
    if (clp.numericId !== numeric) return { ok: false, errorCode: "IDENTITY_CONFLICT" };
    if (seen.has(listingId)) return { ok: false, errorCode: "DISCOVERY_FAILED" };
    seen.add(listingId);
    hits.push({
      listingId,
      familyId,
      slug: clp.slug,
      productUrl: `${input.config.storefrontOrigin}/${clp.slug}/p/clp${numeric}`,
    });
  }

  const totalItems = typeof results.totalItems === "number" && Number.isInteger(results.totalItems) ? results.totalItems : null;
  return {
    ok: true,
    page: {
      page: input.expectedPage,
      offset: offset as number,
      hits,
      totalItems,
      completePage: hits.length === input.config.pageSize,
    },
  };
}

function groupParents(
  hits: readonly MandsSsrListingHit[],
): Array<{ familyId: string; productUrl: string; listingColourwayIds: string[] }> | null {
  const order: string[] = [];
  const grouped = new Map<string, { familyId: string; productUrl: string; listingColourwayIds: string[] }>();
  for (const hit of hits) {
    const existing = grouped.get(hit.familyId);
    if (!existing) {
      grouped.set(hit.familyId, {
        familyId: hit.familyId,
        productUrl: hit.productUrl,
        listingColourwayIds: [hit.listingId],
      });
      order.push(hit.familyId);
      continue;
    }
    if (existing.productUrl !== hit.productUrl) return null;
    if (!existing.listingColourwayIds.includes(hit.listingId)) existing.listingColourwayIds.push(hit.listingId);
  }
  return order.map((familyId) => grouped.get(familyId)!);
}

export async function walkMandsSsrCategory(input: {
  fetchPage: MonitorPageFetch;
  config: MandsSsrSourceConfig;
  path: string;
  timeoutMs: number;
  signal?: AbortSignal;
  resumeUrl: string | null;
  familyLimit: number;
  alreadySeen: ReadonlySet<string>;
  alreadySeenListingIds?: ReadonlySet<string>;
}): Promise<MandsSsrWalkResult> {
  const startPage = input.resumeUrl
    ? mandsSsrListingPageNumber(input.resumeUrl, input.config, input.path)
    : 1;
  if (startPage == null) {
    return { families: [], listingHitIds: [], done: false, resumeUrl: input.resumeUrl, errorCode: "DISCOVERY_FAILED", pagesRead: 0 };
  }

  const priorListingIds = new Set(input.alreadySeenListingIds ?? []);
  const seenThisWalk = new Map<string, number>();
  const pageHitSets: string[][] = [];
  const returned: Array<{ familyId: string; productUrl: string; listingColourwayIds: string[] }> = [];
  const returnedIds = new Set<string>();
  let page = startPage;
  let pagesRead = 0;

  while (pagesRead < MANDS_SSR_MAX_LISTING_PAGES) {
    if (input.signal?.aborted) {
      return {
        families: returned,
        listingHitIds: [...seenThisWalk.keys(), ...priorListingIds],
        done: false,
        resumeUrl: mandsSsrListingPageUrl(input.config, input.path, page),
        errorCode: "ABORTED",
        pagesRead,
      };
    }
    const requestedUrl = mandsSsrListingPageUrl(input.config, input.path, page);
    const fetched = await input.fetchPage({
      url: requestedUrl,
      registrableDomain: input.config.registrableDomain,
      timeoutMs: input.timeoutMs,
      signal: input.signal,
      purpose: "listing",
    });
    pagesRead += 1;
    if (!fetched.ok || !fetched.bodyText) {
      return {
        families: returned,
        listingHitIds: [...seenThisWalk.keys(), ...priorListingIds],
        done: false,
        resumeUrl: requestedUrl,
        errorCode: fetched.errorCode ?? "DISCOVERY_FAILED",
        pagesRead,
      };
    }
    const parsed = parseMandsSsrListingPage({
      html: fetched.bodyText,
      requestedUrl,
      finalUrl: fetched.finalUrl,
      config: input.config,
      path: input.path,
      expectedPage: page,
    });
    if (!parsed.ok) {
      return {
        families: returned,
        listingHitIds: [...seenThisWalk.keys(), ...priorListingIds],
        done: false,
        resumeUrl: requestedUrl,
        errorCode: parsed.errorCode,
        pagesRead,
      };
    }
    const hitIds = parsed.page.hits.map((hit) => hit.listingId);
    if (pageHitSets.some((prior) => prior.length === hitIds.length && prior.every((id, index) => id === hitIds[index]))) {
      return {
        families: returned,
        listingHitIds: [...seenThisWalk.keys(), ...priorListingIds],
        done: false,
        resumeUrl: requestedUrl,
        errorCode: "PAGINATION_LOOP",
        pagesRead,
      };
    }
    const reReadingResumePage = input.resumeUrl != null && page === startPage;
    for (const hit of parsed.page.hits) {
      const priorPage = seenThisWalk.get(hit.listingId);
      if (priorPage != null && priorPage !== page) {
        return {
          families: returned,
          listingHitIds: [...seenThisWalk.keys(), ...priorListingIds],
          done: false,
          resumeUrl: requestedUrl,
          errorCode: "PAGINATION_LOOP",
          pagesRead,
        };
      }
      if (priorListingIds.has(hit.listingId) && !(reReadingResumePage && input.alreadySeen.has(hit.familyId))) {
        return {
          families: returned,
          listingHitIds: [...seenThisWalk.keys(), ...priorListingIds],
          done: false,
          resumeUrl: requestedUrl,
          errorCode: "PAGINATION_LOOP",
          pagesRead,
        };
      }
      seenThisWalk.set(hit.listingId, page);
    }
    pageHitSets.push(hitIds);

    if (parsed.page.hits.length === 0) {
      return {
        families: returned,
        listingHitIds: [...seenThisWalk.keys(), ...priorListingIds],
        done: false,
        resumeUrl: requestedUrl,
        errorCode: "DISCOVERY_FAILED",
        pagesRead,
      };
    }

    const grouped = groupParents(parsed.page.hits);
    if (!grouped) {
      return {
        families: returned,
        listingHitIds: [...seenThisWalk.keys(), ...priorListingIds],
        done: false,
        resumeUrl: requestedUrl,
        errorCode: "IDENTITY_CONFLICT",
        pagesRead,
      };
    }
    for (const family of grouped) {
      const existing = returned.find((item) => item.familyId === family.familyId);
      if (existing) {
        if (existing.productUrl !== family.productUrl) {
          return {
            families: returned,
            listingHitIds: [...seenThisWalk.keys(), ...priorListingIds],
            done: false,
            resumeUrl: requestedUrl,
            errorCode: "IDENTITY_CONFLICT",
            pagesRead,
          };
        }
        for (const colourwayId of family.listingColourwayIds) {
          if (!existing.listingColourwayIds.includes(colourwayId)) {
            existing.listingColourwayIds.push(colourwayId);
          }
        }
        continue;
      }
      if (!input.alreadySeen.has(family.familyId) || returnedIds.has(family.familyId)) continue;
      returned.push(family);
      returnedIds.add(family.familyId);
    }
    const fresh = grouped.filter(
      (family) => !input.alreadySeen.has(family.familyId) && !returnedIds.has(family.familyId),
    );
    let newFamilies = 0;
    for (const family of fresh) {
      if (newFamilies >= input.familyLimit) break;
      returned.push(family);
      returnedIds.add(family.familyId);
      newFamilies += 1;
    }
    const remainingOnPage = grouped.some(
      (family) => !input.alreadySeen.has(family.familyId) && !returnedIds.has(family.familyId),
    );
    if (remainingOnPage) {
      return {
        families: returned,
        listingHitIds: [...seenThisWalk.keys(), ...priorListingIds],
        done: false,
        resumeUrl: requestedUrl,
        pagesRead,
      };
    }
    if (!parsed.page.completePage) {
      return {
        families: returned,
        listingHitIds: [...seenThisWalk.keys(), ...priorListingIds],
        done: true,
        resumeUrl: null,
        pagesRead,
      };
    }
    if (newFamilies >= input.familyLimit) {
      return {
        families: returned,
        listingHitIds: [...seenThisWalk.keys(), ...priorListingIds],
        done: false,
        resumeUrl: mandsSsrListingPageUrl(input.config, input.path, page + 1),
        pagesRead,
      };
    }
    page += 1;
  }

  return {
    families: returned,
    listingHitIds: [...seenThisWalk.keys(), ...priorListingIds],
    done: false,
    resumeUrl: mandsSsrListingPageUrl(input.config, input.path, page),
    errorCode: "LISTING_BOUND",
    pagesRead,
  };
}

export async function rebuildMandsSsrListingEvidence(input: {
  fetchPage: MonitorPageFetch;
  config: MandsSsrSourceConfig;
  path: string;
  timeoutMs: number;
  signal?: AbortSignal;
  familyId: string;
}): Promise<{ productUrl: string; listingColourwayIds: string[] } | null> {
  const walked = await walkMandsSsrCategory({
    fetchPage: input.fetchPage,
    config: input.config,
    path: input.path,
    timeoutMs: input.timeoutMs,
    signal: input.signal,
    resumeUrl: null,
    familyLimit: Number.MAX_SAFE_INTEGER,
    alreadySeen: new Set(),
  });
  if (!walked.done) return null;
  return walked.families.find((family) => family.familyId === input.familyId) ?? null;
}
