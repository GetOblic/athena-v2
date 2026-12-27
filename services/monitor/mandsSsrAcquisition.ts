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
  mandsSsrAcceptedListingCanonical,
  mandsSsrCategoryConfig,
  mandsSsrListingPageNumber,
  mandsSsrListingPageUrl,
  parseMandsSsrProductPath,
  parentNumericId,
  type MandsSsrSourceConfig,
  type MandsSsrUrlClass,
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
  urlClass: MandsSsrUrlClass;
  numericParentId: string;
};

export type MandsSsrCoverageQualification = "complete" | "limited_overlap";

export type MandsSsrListingIdentity = {
  listingId: string;
  familyId: string;
  productUrl: string;
  urlClass: MandsSsrUrlClass;
  numericParentId: string;
};

export type MandsSsrPageOccupancy = {
  page: number;
  occupancy: number | null;
  hits: number;
};

export type MandsSsrListingWalkState = {
  rawListingPositions: number;
  uniqueListingIds: number;
  consistentDuplicatePositions: number;
  conflictingDuplicateIdentities: number;
  occupancyMin: number | null;
  occupancyMax: number | null;
  occupancyFinal: number | null;
  pageOccupancy: MandsSsrPageOccupancy[];
  countedPages: number[];
  terminalPage: number | null;
  traversalComplete: boolean;
  coverageQualification: MandsSsrCoverageQualification | null;
};

export type MandsSsrListingPage = {
  page: number;
  offset: number;
  hits: MandsSsrListingHit[];
  totalItems: number | null;
  completePage: boolean;
};

export type MandsSsrListingFailureDiagnostic = {
  sourceId: string;
  categoryId: string | null;
  categoryPath: string;
  expectedPage: number | null;
  stage: "listing_fetch" | "listing_parse" | "listing_identity" | "listing_resume";
  reason: string;
  httpStatus: number | null;
  decodedBytes: number | null;
  finalUrlPage: number | null;
};

export type MandsSsrWalkResult = {
  families: Array<{ familyId: string; productUrl: string; listingColourwayIds: string[] }>;
  listingHitIds: string[];
  done: boolean;
  resumeUrl: string | null;
  errorCode?: string;
  diagnostic?: MandsSsrListingFailureDiagnostic;
  pagesRead: number;
  listingWalk: MandsSsrListingWalkState;
  coverageQualification: MandsSsrCoverageQualification | null;
  traversalComplete: boolean;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function isDsIdentity(hit: Record<string, unknown>): boolean {
  const id = typeof hit.id === "string" ? hit.id : "";
  const external = typeof hit.productExternalId === "string" ? hit.productExternalId : "";
  const seo = typeof hit.seoPath === "string" ? hit.seoPath : "";
  return /^DS/i.test(id) || /^DS/i.test(external) || /\/p\/ds[0-9a-f]+/i.test(seo);
}

function listingFailure(
  errorCode: string,
  reason: string,
): { ok: false; errorCode: string; reason: string } {
  return { ok: false, errorCode, reason };
}

function decodedBytes(bodyText: string | null | undefined): number | null {
  if (typeof bodyText !== "string") return null;
  return Buffer.byteLength(bodyText, "utf8");
}

function listingDiagnostic(input: {
  config: MandsSsrSourceConfig;
  path: string;
  expectedPage: number | null;
  stage: MandsSsrListingFailureDiagnostic["stage"];
  reason: string;
  httpStatus?: number | null;
  bodyText?: string | null;
  finalUrl?: string | null;
}): MandsSsrListingFailureDiagnostic {
  const category = mandsSsrCategoryConfig(input.config, input.path);
  return {
    sourceId: input.config.sourceId,
    categoryId: category?.categoryId ?? null,
    categoryPath: input.path,
    expectedPage: input.expectedPage,
    stage: input.stage,
    reason: input.reason.slice(0, 64),
    httpStatus: typeof input.httpStatus === "number" && Number.isInteger(input.httpStatus) ? input.httpStatus : null,
    decodedBytes: decodedBytes(input.bodyText),
    finalUrlPage:
      input.finalUrl && input.expectedPage != null
        ? mandsSsrListingPageNumber(input.finalUrl, input.config, input.path)
        : input.finalUrl
          ? mandsSsrListingPageNumber(input.finalUrl, input.config, input.path)
          : null,
  };
}

function walkFailure(
  base: Omit<MandsSsrWalkResult, "errorCode" | "diagnostic">,
  errorCode: string,
  diagnostic: MandsSsrListingFailureDiagnostic,
): MandsSsrWalkResult {
  return {
    ...base,
    done: false,
    traversalComplete: false,
    coverageQualification: null,
    listingWalk: {
      ...base.listingWalk,
      traversalComplete: false,
      coverageQualification: null,
    },
    errorCode,
    diagnostic,
  };
}

export function parseMandsSsrListingPage(input: {
  html: string;
  requestedUrl: string;
  finalUrl: string;
  config: MandsSsrSourceConfig;
  path: string;
  expectedPage: number;
}): { ok: true; page: MandsSsrListingPage } | { ok: false; errorCode: string; reason: string } {
  const category = mandsSsrCategoryConfig(input.config, input.path);
  if (!category) return listingFailure("DISCOVERY_FAILED", "category_identity_mismatch");
  const landedPage = mandsSsrListingPageNumber(input.finalUrl, input.config, input.path);
  if (input.expectedPage > 1 && (landedPage == null || landedPage === 1)) {
    return listingFailure("PAGINATION_LOOP", "repeated_page_one_redirect");
  }
  if (landedPage !== input.expectedPage) return listingFailure("PAGINATION_LOOP", "final_url_page_mismatch");

  const nextData = parseNextData(input.html);
  const props = asRecord(asRecord(nextData?.props)?.pageProps);
  if (!props) return listingFailure("DISCOVERY_FAILED", "missing_next_data");

  const canonical = typeof props.canonicalUrl === "string" ? props.canonicalUrl : "";
  if (!mandsSsrAcceptedListingCanonical(canonical, input.config, input.path, input.expectedPage)) {
    return listingFailure("DISCOVERY_FAILED", "canonical_mismatch");
  }
  const queryVariables = asRecord(props.queryVariables);
  if (!queryVariables || queryVariables.listPageQuery !== category.categoryId) {
    return listingFailure("DISCOVERY_FAILED", "category_identity_mismatch");
  }
  if (queryVariables.rows !== input.config.pageSize) return listingFailure("DISCOVERY_FAILED", "page_size_mismatch");

  const nav = asRecord(asRecord(props.serverSideNavResponseFed)?.navigationCategoryByUrl);
  if (!nav || nav.identifier !== category.categoryId) {
    return listingFailure("DISCOVERY_FAILED", "category_identity_mismatch");
  }
  const viewType = asRecord(nav.pageDetails)?.viewType;
  if (viewType !== "MODEL") return listingFailure("DISCOVERY_FAILED", "view_type_mismatch");

  const search = asRecord(asRecord(asRecord(props.serverSideGqlResponseFed)?.productPageData)?.search);
  const results = asRecord(search?.results);
  if (!results || !Array.isArray(results.products)) return listingFailure("DISCOVERY_FAILED", "missing_listing_results");
  const pagination = asRecord(results.pagination);
  const offset = pagination?.offset;
  const limit = pagination?.limit;
  if (limit !== input.config.pageSize) return listingFailure("DISCOVERY_FAILED", "page_size_mismatch");
  if (offset !== (input.expectedPage - 1) * input.config.pageSize) {
    return listingFailure("DISCOVERY_FAILED", "pagination_offset_mismatch");
  }
  if (typeof props.initPage === "number" && props.initPage !== input.expectedPage) {
    return listingFailure("DISCOVERY_FAILED", "init_page_mismatch");
  }

  const hits: MandsSsrListingHit[] = [];
  const seen = new Set<string>();
  const parentUrls = new Map<string, string>();
  for (const raw of results.products) {
    const hit = asRecord(raw);
    if (!hit) return listingFailure("DISCOVERY_FAILED", "malformed_listing_hit");
    if (isDsIdentity(hit)) return listingFailure("UNSUPPORTED_IDENTITY", "unsupported_identity");
    const listingId = typeof hit.id === "string" ? hit.id.trim() : "";
    const familyId = typeof hit.productExternalId === "string" ? hit.productExternalId.trim() : "";
    const seoPath = typeof hit.seoPath === "string" ? hit.seoPath.trim() : "";
    const numeric = parentNumericId(familyId);
    const parsedPath = parseMandsSsrProductPath(seoPath);
    if (!parsedPath.ok) {
      return parsedPath.kind === "unsupported"
        ? listingFailure("UNSUPPORTED_IDENTITY", "unsupported_identity")
        : listingFailure("DISCOVERY_FAILED", "malformed_listing_identity");
    }
    if (!listingId || !/^[1-9]\d*$/.test(listingId) || !numeric) {
      return listingFailure("DISCOVERY_FAILED", "malformed_listing_identity");
    }
    if (parsedPath.identity.numericId !== numeric) return listingFailure("IDENTITY_CONFLICT", "parent_identity_conflict");
    const productUrl = `${input.config.storefrontOrigin}/${parsedPath.identity.slug}/p/${parsedPath.identity.urlClass}${numeric}`;
    const priorUrl = parentUrls.get(familyId);
    if (priorUrl && priorUrl !== productUrl) return listingFailure("IDENTITY_CONFLICT", "parent_identity_conflict");
    parentUrls.set(familyId, productUrl);
    if (seen.has(listingId)) return listingFailure("DISCOVERY_FAILED", "duplicate_listing_identity");
    seen.add(listingId);
    hits.push({
      listingId,
      familyId,
      slug: parsedPath.identity.slug,
      productUrl,
      urlClass: parsedPath.identity.urlClass,
      numericParentId: numeric,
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

export function emptyMandsSsrListingWalkState(): MandsSsrListingWalkState {
  return {
    rawListingPositions: 0,
    uniqueListingIds: 0,
    consistentDuplicatePositions: 0,
    conflictingDuplicateIdentities: 0,
    occupancyMin: null,
    occupancyMax: null,
    occupancyFinal: null,
    pageOccupancy: [],
    countedPages: [],
    terminalPage: null,
    traversalComplete: false,
    coverageQualification: null,
  };
}

function cloneWalkState(state: MandsSsrListingWalkState | null | undefined): MandsSsrListingWalkState {
  const source = state ?? emptyMandsSsrListingWalkState();
  return {
    ...source,
    pageOccupancy: source.pageOccupancy.map((row) => ({ ...row })),
    countedPages: [...source.countedPages],
  };
}

function identityFromHit(hit: MandsSsrListingHit): MandsSsrListingIdentity {
  return {
    listingId: hit.listingId,
    familyId: hit.familyId,
    productUrl: hit.productUrl,
    urlClass: hit.urlClass,
    numericParentId: hit.numericParentId,
  };
}

function identitiesAgree(left: MandsSsrListingIdentity, right: MandsSsrListingIdentity): boolean {
  return (
    left.listingId === right.listingId &&
    left.familyId === right.familyId &&
    left.productUrl === right.productUrl &&
    left.urlClass === right.urlClass &&
    left.numericParentId === right.numericParentId
  );
}

function identityFromPersistedUrl(familyId: string, productUrl: string): Omit<MandsSsrListingIdentity, "listingId"> | null {
  try {
    const parsed = parseMandsSsrProductPath(new URL(productUrl).pathname);
    const numeric = parentNumericId(familyId);
    if (!parsed.ok || !numeric || parsed.identity.numericId !== numeric) return null;
    return {
      familyId,
      productUrl,
      urlClass: parsed.identity.urlClass,
      numericParentId: numeric,
    };
  } catch {
    return null;
  }
}

export function mandsSsrReverseListingIdentities(input: {
  familyUrls?: Readonly<Record<string, string>> | null;
  familyColourwayIds?: Readonly<Record<string, readonly string[]>> | null;
}): Map<string, MandsSsrListingIdentity> {
  const identities = new Map<string, MandsSsrListingIdentity>();
  const familyUrls = input.familyUrls ?? {};
  for (const [familyId, listingIds] of Object.entries(input.familyColourwayIds ?? {})) {
    const productUrl = familyUrls[familyId];
    if (!productUrl) continue;
    const parent = identityFromPersistedUrl(familyId, productUrl);
    if (!parent) continue;
    for (const listingId of listingIds) {
      const prior = identities.get(listingId);
      const next = { listingId, ...parent };
      if (prior && !identitiesAgree(prior, next)) continue;
      identities.set(listingId, next);
    }
  }
  return identities;
}

function recordPageOccupancy(state: MandsSsrListingWalkState, page: number, occupancy: number | null, hits: number): void {
  if (state.countedPages.includes(page)) return;
  state.countedPages.push(page);
  state.countedPages.sort((left, right) => left - right);
  state.pageOccupancy.push({ page, occupancy, hits });
  state.pageOccupancy.sort((left, right) => left.page - right.page);
  state.rawListingPositions += hits;
  if (typeof occupancy === "number") {
    state.occupancyMin = state.occupancyMin == null ? occupancy : Math.min(state.occupancyMin, occupancy);
    state.occupancyMax = state.occupancyMax == null ? occupancy : Math.max(state.occupancyMax, occupancy);
    state.occupancyFinal = occupancy;
  }
}

export function qualifyMandsSsrCoverage(state: MandsSsrListingWalkState): MandsSsrCoverageQualification | null {
  if (!state.traversalComplete) return null;
  const occupancyDrift =
    state.occupancyMin != null && state.occupancyMax != null && state.occupancyMin !== state.occupancyMax;
  const uniqueBelowDeclared =
    (state.occupancyFinal != null && state.uniqueListingIds < state.occupancyFinal) ||
    (state.occupancyMax != null && state.uniqueListingIds < state.occupancyMax);
  const occupancyIncomplete =
    state.pageOccupancy.length === 0 ||
    state.pageOccupancy.some((row) => row.occupancy == null) ||
    state.terminalPage == null ||
    state.countedPages.length !== state.terminalPage;
  if (
    state.consistentDuplicatePositions > 0 ||
    occupancyDrift ||
    uniqueBelowDeclared ||
    occupancyIncomplete ||
    state.conflictingDuplicateIdentities > 0
  ) {
    return "limited_overlap";
  }
  return "complete";
}

function snapshotWalk(
  families: MandsSsrWalkResult["families"],
  identities: ReadonlyMap<string, MandsSsrListingIdentity>,
  state: MandsSsrListingWalkState,
  resumeUrl: string | null,
  pagesRead: number,
  done = false,
): Omit<MandsSsrWalkResult, "errorCode" | "diagnostic"> {
  const listingWalk = cloneWalkState(state);
  listingWalk.uniqueListingIds = identities.size;
  listingWalk.traversalComplete = done;
  listingWalk.coverageQualification = qualifyMandsSsrCoverage(listingWalk);
  return {
    families,
    listingHitIds: [...identities.keys()],
    done,
    resumeUrl: done ? null : resumeUrl,
    pagesRead,
    listingWalk,
    coverageQualification: listingWalk.coverageQualification,
    traversalComplete: listingWalk.traversalComplete,
  };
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
  alreadySeenFamilyUrls?: Readonly<Record<string, string>>;
  alreadySeenFamilyColourwayIds?: Readonly<Record<string, readonly string[]>>;
  persistedWalk?: MandsSsrListingWalkState | null;
}): Promise<MandsSsrWalkResult> {
  const identities = mandsSsrReverseListingIdentities({
    familyUrls: input.alreadySeenFamilyUrls,
    familyColourwayIds: input.alreadySeenFamilyColourwayIds,
  });
  const walkState = cloneWalkState(input.persistedWalk);
  walkState.uniqueListingIds = identities.size;
  const startPage = input.resumeUrl
    ? mandsSsrListingPageNumber(input.resumeUrl, input.config, input.path)
    : 1;
  if (startPage == null) {
    return walkFailure(
      snapshotWalk([], identities, walkState, input.resumeUrl, 0),
      "DISCOVERY_FAILED",
      listingDiagnostic({
        config: input.config,
        path: input.path,
        expectedPage: null,
        stage: "listing_resume",
        reason: "resume_url_mismatch",
      }),
    );
  }

  const priorFamilyUrls = input.alreadySeenFamilyUrls ?? {};
  const seenThisWalk = new Map<string, number>();
  const pageHitSets: string[][] = [];
  const returned: Array<{ familyId: string; productUrl: string; listingColourwayIds: string[] }> = [];
  const returnedIds = new Set<string>();
  let page = startPage;
  let pagesRead = 0;

  while (pagesRead < MANDS_SSR_MAX_LISTING_PAGES) {
    if (input.signal?.aborted) {
      return {
        ...snapshotWalk(returned, identities, walkState, mandsSsrListingPageUrl(input.config, input.path, page), pagesRead),
        errorCode: "ABORTED",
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
    let walkSnapshot = snapshotWalk(returned, identities, walkState, requestedUrl, pagesRead);
    if (!fetched.ok || !fetched.bodyText) {
      return walkFailure(
        walkSnapshot,
        fetched.errorCode ?? "DISCOVERY_FAILED",
        listingDiagnostic({
          config: input.config,
          path: input.path,
          expectedPage: page,
          stage: "listing_fetch",
          reason: (fetched.errorCode ?? "listing_fetch_failed").toLowerCase(),
          httpStatus: fetched.status,
          bodyText: fetched.bodyText,
          finalUrl: fetched.finalUrl,
        }),
      );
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
      return walkFailure(
        walkSnapshot,
        parsed.errorCode,
        listingDiagnostic({
          config: input.config,
          path: input.path,
          expectedPage: page,
          stage: parsed.errorCode === "IDENTITY_CONFLICT" || parsed.errorCode === "UNSUPPORTED_IDENTITY" ? "listing_identity" : "listing_parse",
          reason: parsed.reason,
          httpStatus: fetched.status,
          bodyText: fetched.bodyText,
          finalUrl: fetched.finalUrl,
        }),
      );
    }
    const hitIds = parsed.page.hits.map((hit) => hit.listingId);
    const persistedListingIds = input.alreadySeenListingIds ?? new Set<string>();
    const samePageResume = input.resumeUrl != null && page === startPage;
    const olderCursorResume =
      samePageResume &&
      walkState.countedPages.length === 0 &&
      persistedListingIds.size > 0 &&
      hitIds.filter((listingId) => persistedListingIds.has(listingId)).length > hitIds.length / 2;
    const reReadingResumePage = (samePageResume && walkState.countedPages.includes(page)) || olderCursorResume;
    if (
      !reReadingResumePage &&
      pageHitSets.some((prior) => prior.length === hitIds.length && prior.every((id, index) => id === hitIds[index]))
    ) {
      return walkFailure(
        walkSnapshot,
        "PAGINATION_LOOP",
        listingDiagnostic({
          config: input.config,
          path: input.path,
          expectedPage: page,
          stage: "listing_parse",
          reason: "repeated_listing_page",
          httpStatus: fetched.status,
          bodyText: fetched.bodyText,
          finalUrl: fetched.finalUrl,
        }),
      );
    }
    if (parsed.page.hits.length === 0) {
      return walkFailure(
        walkSnapshot,
        "DISCOVERY_FAILED",
        listingDiagnostic({
          config: input.config,
          path: input.path,
          expectedPage: page,
          stage: "listing_parse",
          reason: "empty_listing_page",
          httpStatus: fetched.status,
          bodyText: fetched.bodyText,
          finalUrl: fetched.finalUrl,
        }),
      );
    }

    const uniqueHits: MandsSsrListingHit[] = [];
    let newListingIdentities = 0;
    for (const hit of parsed.page.hits) {
      const current = identityFromHit(hit);
      const prior = identities.get(hit.listingId);
      if (prior) {
        if (!identitiesAgree(prior, current)) {
          walkState.conflictingDuplicateIdentities += 1;
          return walkFailure(
            snapshotWalk(returned, identities, walkState, requestedUrl, pagesRead),
            "IDENTITY_CONFLICT",
            listingDiagnostic({
              config: input.config,
              path: input.path,
              expectedPage: page,
              stage: "listing_identity",
              reason: "listing_identity_conflict",
              httpStatus: fetched.status,
              bodyText: fetched.bodyText,
              finalUrl: fetched.finalUrl,
            }),
          );
        }
        if (reReadingResumePage) {
          seenThisWalk.set(hit.listingId, page);
          continue;
        }
        walkState.consistentDuplicatePositions += 1;
        seenThisWalk.set(hit.listingId, page);
        continue;
      }
      if (persistedListingIds.has(hit.listingId) && !reReadingResumePage) {
        walkState.conflictingDuplicateIdentities += 1;
        return walkFailure(
          snapshotWalk(returned, identities, walkState, requestedUrl, pagesRead),
          "IDENTITY_CONFLICT",
          listingDiagnostic({
            config: input.config,
            path: input.path,
            expectedPage: page,
            stage: "listing_resume",
            reason: "listing_identity_unreconciled",
            httpStatus: fetched.status,
            bodyText: fetched.bodyText,
            finalUrl: fetched.finalUrl,
          }),
        );
      }
      identities.set(hit.listingId, current);
      uniqueHits.push(hit);
      newListingIdentities += 1;
      seenThisWalk.set(hit.listingId, page);
    }
    if (!reReadingResumePage && newListingIdentities === 0) {
      return walkFailure(
        snapshotWalk(returned, identities, walkState, requestedUrl, pagesRead),
        "PAGINATION_LOOP",
        listingDiagnostic({
          config: input.config,
          path: input.path,
          expectedPage: page,
          stage: "listing_parse",
          reason: "zero_new_listing_identities",
          httpStatus: fetched.status,
          bodyText: fetched.bodyText,
          finalUrl: fetched.finalUrl,
        }),
      );
    }
    if (!reReadingResumePage) {
      recordPageOccupancy(walkState, page, parsed.page.totalItems, parsed.page.hits.length);
    }
    pageHitSets.push(hitIds);
    walkSnapshot = snapshotWalk(returned, identities, walkState, requestedUrl, pagesRead);

    const grouped = groupParents(uniqueHits);
    if (!grouped) {
      return walkFailure(
        walkSnapshot,
        "IDENTITY_CONFLICT",
        listingDiagnostic({
          config: input.config,
          path: input.path,
          expectedPage: page,
          stage: "listing_identity",
          reason: "parent_identity_conflict",
          httpStatus: fetched.status,
          bodyText: fetched.bodyText,
          finalUrl: fetched.finalUrl,
        }),
      );
    }
    for (const family of grouped) {
      const persistedUrl = priorFamilyUrls[family.familyId];
      if (persistedUrl && persistedUrl !== family.productUrl) {
        return walkFailure(
          walkSnapshot,
          "IDENTITY_CONFLICT",
          listingDiagnostic({
            config: input.config,
            path: input.path,
            expectedPage: page,
            stage: "listing_resume",
            reason: "parent_identity_conflict",
            httpStatus: fetched.status,
            bodyText: fetched.bodyText,
            finalUrl: fetched.finalUrl,
          }),
        );
      }
      const existing = returned.find((item) => item.familyId === family.familyId);
      if (existing) {
        if (existing.productUrl !== family.productUrl) {
          return walkFailure(
            walkSnapshot,
            "IDENTITY_CONFLICT",
            listingDiagnostic({
              config: input.config,
              path: input.path,
              expectedPage: page,
              stage: "listing_identity",
              reason: "parent_identity_conflict",
              httpStatus: fetched.status,
              bodyText: fetched.bodyText,
              finalUrl: fetched.finalUrl,
            }),
          );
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
      return snapshotWalk(returned, identities, walkState, requestedUrl, pagesRead);
    }
    if (!parsed.page.completePage) {
      walkState.terminalPage = page;
      walkState.traversalComplete = true;
      return snapshotWalk(returned, identities, walkState, null, pagesRead, true);
    }
    if (newFamilies >= input.familyLimit) {
      return snapshotWalk(
        returned,
        identities,
        walkState,
        mandsSsrListingPageUrl(input.config, input.path, page + 1),
        pagesRead,
      );
    }
    page += 1;
  }

  return walkFailure(
    snapshotWalk(returned, identities, walkState, mandsSsrListingPageUrl(input.config, input.path, page), pagesRead),
    "LISTING_BOUND",
    listingDiagnostic({
      config: input.config,
      path: input.path,
      expectedPage: page,
      stage: "listing_parse",
      reason: "listing_bound",
    }),
  );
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
