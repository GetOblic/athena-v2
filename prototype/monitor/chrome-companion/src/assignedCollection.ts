/**
 * Customer-assisted multi-category collection.
 * The fixed 20-family sample stays on the diagnostic action.
 * This walk follows accessible pagination and stops on denial, cancellation, or a safety bound.
 * A missing next control is partial coverage unless pagination or the listing count verifies the end.
 */

import {
  coverageReason,
  type CoverageReasonToken,
  type ListingCompletionDiagnostic,
  type PopularityCoverageDiagnostic,
} from "@/lib/monitor/coverageDiagnostic";
import { mergeVariantEvidence, type VariantEvidence } from "@/lib/monitor/variantEvidence";
import {
  createBrowserAcquisitionCounter,
  type BrowserAcquisitionEconomics,
  type BrowserNavigationPurpose,
} from "@/services/monitor/acquisitionEconomics";
import {
  mergeRecoveredColorVariants,
  planSfraColorRecovery,
  type SfraAdvertisedColor,
} from "@/services/monitor/sfraColorRecovery";
import { MONITOR_LIMITS } from "../../limits";
import { accessBlockReason, collectCategoryGridLinks } from "./access";
import {
  classifyAssignedStop,
  COMPANION_COLLECTION_BOUNDS,
  listingContinuation,
  type AssignedStop,
} from "./collectionPlan";
import type { FamilyObservation } from "./model";
import { registeredSfraSourceId } from "./sfraProductRead";
import { bestFamilyCardPosition, collectSfraPopularity, popularityNotProvided } from "./popularityListing";
import {
  ACQUISITION_TIMEOUTS_MS,
  isAcquisitionRequestError,
  raceTimeout,
  timeoutWithinDeadline,
} from "./requestBounds";

export type PageRead = { status: number; html: string; url: string; fetchAttempts?: number };
export type ProductRead =
  | {
      observation: FamilyObservation;
      /** Colors the retailer exposed on this page, including a null URL when none was published. */
      advertisedColors?: readonly SfraAdvertisedColor[];
      pageColorId?: string | null;
    }
  | { error: string }
  | { blocked: string };

export type AssignedCollectionResult = {
  stop: AssignedStop;
  completeCategoryCoverage: boolean;
  families: FamilyObservation[];
  errors: Array<{ url: string; message: string }>;
  /** Measured collector opens for this walk. Total network traffic is not included. */
  browserAcquisition: BrowserAcquisitionEconomics;
  categories: Array<{
    categoryUrl: string;
    categoryId: string | null;
    pagesRead: number;
    naturalEnd: boolean;
    safetyBoundHit: boolean;
    accessDenied: boolean;
    declaredListingCount: number | null;
    enumeratedProductLinks: number;
    uniqueFamilies: number;
    naturalEndEvidence: string | null;
    coverageReason: CoverageReasonToken;
    paginationSafetyBound: boolean;
    requestSafetyBound: boolean;
    paginationTermination: string | null;
    extractionFailures: number;
    requestTimeouts: number;
    collectorStopReason: string | null;
    completion: ListingCompletionDiagnostic | null;
    popularity: PopularityCoverageDiagnostic;
  }>;
};

export function companionCategoryFinish(
  report: AssignedCollectionResult["categories"][number],
): {
  categoryUrl: string;
  pagesRead: number;
  naturalEnd: boolean;
  safetyBoundHit: boolean;
  accessDenied: boolean;
  reason: CoverageReasonToken;
  declaredListingCount: number | null;
  enumeratedProductLinks: number;
  completion?: ListingCompletionDiagnostic;
  popularity?: PopularityCoverageDiagnostic;
} {
  return {
    categoryUrl: report.categoryUrl,
    pagesRead: report.pagesRead,
    naturalEnd: report.naturalEnd,
    safetyBoundHit: report.safetyBoundHit,
    accessDenied: report.accessDenied,
    reason: report.coverageReason,
    declaredListingCount: report.declaredListingCount,
    enumeratedProductLinks: report.enumeratedProductLinks,
    ...(report.completion ? { completion: report.completion } : {}),
    popularity: report.popularity,
  };
}

function absorbColorPage(target: FamilyObservation, next: FamilyObservation): void {
  const incoming = (next.variants ?? []).map((variant) => ({
    ...variant,
    observedAt: variant.observedAt ?? next.observedAt,
  }));
  const current = (target.variants ?? []).map((variant) => ({
    ...variant,
    observedAt: variant.observedAt ?? target.observedAt,
  }));
  const merged = mergeVariantEvidence(current, incoming);
  if (merged.length > 0) {
    target.variants = merged.map((variant) => ({
      colorId: variant.colorId,
      optionId: variant.optionId,
      lengthId: variant.lengthId ?? null,
      state: variant.state,
      ...(variant.observedAt ? { observedAt: variant.observedAt } : {}),
    }));
  }
  if (!target.popularity && next.popularity) target.popularity = next.popularity;
  const targetMs = Date.parse(target.observedAt);
  const nextMs = Date.parse(next.observedAt);
  if (Number.isFinite(nextMs) && (!Number.isFinite(targetMs) || nextMs < targetMs)) {
    target.observedAt = next.observedAt;
  }
}

function rememberAdvertisedColors(stored: SfraAdvertisedColor[], incoming: readonly SfraAdvertisedColor[]): void {
  const byId = new Map(stored.map((color) => [color.id, color]));
  for (const color of incoming) {
    const id = color.id.trim();
    if (!id) continue;
    const current = byId.get(id);
    if (!current) {
      const next = { id, name: color.name, publicUrl: color.publicUrl };
      stored.push(next);
      byId.set(id, next);
      continue;
    }
    if (!current.publicUrl && color.publicUrl) current.publicUrl = color.publicUrl;
  }
}

function observationVariants(family: FamilyObservation): VariantEvidence[] {
  return (family.variants ?? []).flatMap((variant) => {
    if (!variant.colorId) return [];
    return [
      {
        colorId: variant.colorId,
        optionId: variant.optionId,
        lengthId: variant.lengthId,
        state: variant.state,
        ...(variant.observedAt ? { observedAt: variant.observedAt } : {}),
      },
    ];
  });
}

function applyRecoveredVariants(family: FamilyObservation, variants: readonly VariantEvidence[]): void {
  if (variants.length === 0) return;
  family.variants = variants.map((variant) => ({
    colorId: variant.colorId,
    optionId: variant.optionId,
    lengthId: variant.lengthId ?? null,
    state: variant.state,
    ...(variant.observedAt ? { observedAt: variant.observedAt } : {}),
  }));
}

function openedColorId(read: Extract<ProductRead, { observation: FamilyObservation }>): string | null {
  if (typeof read.pageColorId === "string" && read.pageColorId.trim()) return read.pageColorId.trim();
  const ids = new Set(observationVariants(read.observation).map((variant) => variant.colorId));
  if (ids.size === 1) return [...ids][0] ?? null;
  return null;
}

export async function runAssignedCollection(input: {
  categoryUrls: readonly string[];
  retailerId: string;
  fetchPage: (url: string, control?: { timeoutMs: number; signal: AbortSignal }) => Promise<PageRead>;
  readProduct: (html: string, url: string) => ProductRead;
  submitBatch: (families: readonly FamilyObservation[], categoryUrl: string) => Promise<void>;
  shouldStop: () => Promise<"continue" | "cancel">;
  now?: () => number;
  bounds?: typeof COMPANION_COLLECTION_BOUNDS;
  /** Absolute collection end. Request timeouts cannot extend it. */
  deadlineAt?: number;
  /** Validated retailer rule. Absent for Bonobo and Cache Cache, so those walks make no extra requests. */
  popularityRule?: string | null;
  timeouts?: { listingMs: number; productMs: number; sessionMs: number; batchMs: number };
  onDiagnostic?: (event: { kind: string; url?: string; message?: string }) => void;
}): Promise<AssignedCollectionResult> {
  const bounds = input.bounds ?? COMPANION_COLLECTION_BOUNDS;
  const now = input.now ?? Date.now;
  const started = now();
  const deadlineAt = input.deadlineAt ?? started + bounds.maxDurationMs;
  const timeouts = input.timeouts ?? {
    listingMs: ACQUISITION_TIMEOUTS_MS.listing,
    productMs: ACQUISITION_TIMEOUTS_MS.product,
    sessionMs: ACQUISITION_TIMEOUTS_MS.session,
    batchMs: ACQUISITION_TIMEOUTS_MS.batch,
  };
  const categories = input.categoryUrls.slice(0, bounds.maxCategories);
  const families: FamilyObservation[] = [];
  const held = new Map<string, { family: FamilyObservation; categoryUrl: string }>();
  const errors: Array<{ url: string; message: string }> = [];
  const reports: AssignedCollectionResult["categories"] = [];
  let requests = 0;
  const economics = createBrowserAcquisitionCounter();
  const knownColors = new Map<string, SfraAdvertisedColor[]>();
  const colorAttempts = new Map<string, number>();
  const blockedColorUrls = new Map<string, string[]>();
  let safetyBoundHit = false;
  let unresolvedContinuation = false;
  let accessDenied = false;
  let cancelled = false;
  let unreliableRead = false;
  let extractionFailed = false;
  let batchRejected = false;
  let pending: Array<{ family: FamilyObservation; categoryUrl: string }> = [];
  const pendingKeys = new Set<string>();
  let pendingCategory = "";

  const note = (kind: string, url?: string, message?: string) => {
    input.onDiagnostic?.({ kind, url, message });
  };

  const flush = async () => {
    if (pending.length === 0 || batchRejected) return;
    const batch = pending;
    pending = [];
    pendingKeys.clear();
    const timeoutMs = timeoutWithinDeadline(timeouts.batchMs, deadlineAt, now());
    try {
      await raceTimeout(
        input.submitBatch(
          batch.map((item) => item.family),
          batch[0]?.categoryUrl ?? pendingCategory,
        ),
        timeoutMs,
      );
    } catch (error) {
      batchRejected = true;
      const message = error instanceof Error ? error.message : "batch rejected";
      errors.push({ url: batch[0]?.categoryUrl ?? pendingCategory, message });
      note("batch-rejected", batch[0]?.categoryUrl ?? pendingCategory, message);
    }
  };

  const bounded = () =>
    families.length >= bounds.maxFamilies ||
    requests >= bounds.maxRequests ||
    now() >= deadlineAt ||
    now() - started >= bounds.maxDurationMs;

  const readPage = async (url: string, kind: "listing" | "product") => {
    const requested = kind === "product" ? timeouts.productMs : timeouts.listingMs;
    const timeoutMs = timeoutWithinDeadline(requested, deadlineAt, now());
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await raceTimeout(input.fetchPage(url, { timeoutMs, signal: controller.signal }), timeoutMs);
    } finally {
      clearTimeout(timer);
    }
  };

  const openPage = async (url: string, purpose: BrowserNavigationPurpose) => {
    const started = now();
    const kind = purpose === "listing" || purpose === "popularity" ? "listing" : "product";
    try {
      const page = await readPage(url, kind);
      const attempts = typeof page.fetchAttempts === "number" ? page.fetchAttempts : null;
      economics.recordNavigation(purpose, Math.max(0, now() - started), attempts);
      return page;
    } catch (error) {
      const attempts = isAcquisitionRequestError(error) ? (error.fetchAttempts ?? null) : null;
      economics.recordNavigation(purpose, Math.max(0, now() - started), attempts);
      throw error;
    }
  };

  const recoverMissingColors = async (family: FamilyObservation, read: Extract<ProductRead, { observation: FamilyObservation }>) => {
    const sourceId = registeredSfraSourceId(input.retailerId);
    const advertised = read.advertisedColors;
    if (!sourceId || !family.familyId || !advertised || advertised.length === 0) return;
    const key = family.familyId;
    const known = knownColors.get(key) ?? [];
    rememberAdvertisedColors(known, advertised);
    knownColors.set(key, known);
    const observed = observationVariants(family).map((variant) => variant.colorId);
    const selected = openedColorId(read);
    if (selected) observed.push(selected);
    const blocked = blockedColorUrls.get(key) ?? [];
    const plan = planSfraColorRecovery({
      sourceId,
      familyId: family.familyId,
      knownColors: known,
      observedColorIds: observed,
      blockedUrls: blocked,
      priorAttempts: colorAttempts.get(key) ?? 0,
    });
    economics.recordConfirmedReuse(plan.outcomes.filter((outcome) => outcome.code === "already_observed").length);
    for (const attempt of plan.attempts) {
      if (now() >= deadlineAt) break;
      let page: PageRead;
      try {
        page = await openPage(attempt.url, "additional_color");
      } catch (error) {
        if (!isAcquisitionRequestError(error)) throw error;
        blocked.push(attempt.url);
        colorAttempts.set(key, (colorAttempts.get(key) ?? 0) + 1);
        continue;
      }
      colorAttempts.set(key, (colorAttempts.get(key) ?? 0) + 1);
      const denied = accessBlockReason(page.status, page.html);
      if (denied || page.status < 200 || page.status >= 300) {
        blocked.push(attempt.url);
        continue;
      }
      const recovered = input.readProduct(page.html, page.url);
      if ("blocked" in recovered || "error" in recovered || recovered.observation.retailer !== input.retailerId) {
        blocked.push(attempt.url);
        continue;
      }
      if (recovered.advertisedColors) rememberAdvertisedColors(known, recovered.advertisedColors);
      const merged = mergeRecoveredColorVariants({
        existing: observationVariants(family),
        colorId: attempt.colorId,
        reachable: true,
        pageColorId: openedColorId(recovered),
        pageVariants: observationVariants(recovered.observation),
      });
      if (merged.code !== "recovered") {
        blocked.push(attempt.url);
        continue;
      }
      applyRecoveredVariants(family, merged.variants);
    }
    blockedColorUrls.set(key, blocked);
  };

  const stopRequested = async () => {
    const timeoutMs = timeoutWithinDeadline(timeouts.sessionMs, deadlineAt, now());
    try {
      return await raceTimeout(input.shouldStop(), timeoutMs);
    } catch (error) {
      if (isAcquisitionRequestError(error)) {
        note("session-timeout");
        return "continue" as const;
      }
      throw error;
    }
  };

  for (const categoryUrl of categories) {
    if (accessDenied || cancelled || safetyBoundHit || batchRejected) break;
    let pageUrl: string | null = categoryUrl;
    const seenPages = new Set<string>();
    pendingCategory = categoryUrl;
    let pagesRead = 0;
    let naturalEnd = false;
    let categoryBound = false;
    let categoryDenied = false;
    let declaredListingCount: number | null = null;
    let enumeratedProductLinks = 0;
    const enumeratedSeen = new Set<string>();
    let knownPageSize: number | null = null;
    let enumeratedBefore = 0;
    let paginationSafetyBound = false;
    let requestSafetyBound = false;
    let popularity: Awaited<ReturnType<typeof collectSfraPopularity>>["listing"] = null;
    let popularityDiagnostic = popularityNotProvided();
    if (input.popularityRule && !accessDenied && !cancelled && !safetyBoundHit) {
      let popularityRequests = 0;
      const walk = await collectSfraPopularity({
        categoryUrl,
        ruleId: input.popularityRule,
        maxPages: bounds.maxListingPagesPerCategory,
        blocked: accessBlockReason,
        fetchPage: async (url) => {
          popularityRequests += 1;
          requests += 1;
          if (requests >= bounds.maxRequests) throw new Error("request bound");
          return openPage(url, "popularity");
        },
      }).catch(() => null);
      popularity = walk?.listing ?? null;
      popularityDiagnostic = walk?.diagnostic ?? {
        ...popularityNotProvided(),
        attempted: true,
        terminalReason: "request_failed",
      };
      if (popularityRequests > 0 && requests >= bounds.maxRequests) {
        requestSafetyBound = true;
        categoryBound = true;
        safetyBoundHit = true;
      }
    }
    let naturalEndEvidence: string | null = null;
    let paginationTermination: string | null = null;
    let terminalCompletion: ListingCompletionDiagnostic | null = null;
    const colorIdentities = new Set<string>();
    let sawColorCards = false;
    let extractionFailures = 0;
    let requestTimeouts = 0;
    let collectorStopReason: string | null = null;
    let categoryFamilies = 0;
    while (pageUrl && !accessDenied && !cancelled && !safetyBoundHit && !batchRejected) {
      if (seenPages.has(pageUrl) || pagesRead >= bounds.maxListingPagesPerCategory) {
        categoryBound = true;
        paginationSafetyBound = true;
        safetyBoundHit = true;
        unresolvedContinuation = true;
        collectorStopReason = "pagination_safety_bound";
        break;
      }
      if (bounded()) {
        categoryBound = true;
        requestSafetyBound = true;
        safetyBoundHit = true;
        collectorStopReason = "request_safety_bound";
        break;
      }
      if ((await stopRequested()) === "cancel") {
        cancelled = true;
        collectorStopReason = "cancelled";
        break;
      }
      seenPages.add(pageUrl);
      requests += 1;
      pagesRead += 1;
      note("listing", pageUrl);
      let page: PageRead;
      try {
        page = await openPage(pageUrl, "listing");
      } catch (error) {
        if (!isAcquisitionRequestError(error)) throw error;
        unreliableRead = true;
        unresolvedContinuation = true;
        requestTimeouts += 1;
        collectorStopReason = error.kind === "timeout" ? "request_timeout" : "request_network";
        errors.push({ url: pageUrl, message: error.message });
        note(error.kind === "timeout" ? "request-timeout" : "request-network", pageUrl, error.message);
        break;
      }
      const blocked = accessBlockReason(page.status, page.html);
      if (blocked) {
        accessDenied = true;
        categoryDenied = true;
        collectorStopReason = "access_denied";
        errors.push({ url: page.url, message: blocked });
        break;
      }
      const links = collectCategoryGridLinks(page.html, page.url).filter((url) => {
        try {
          return new URL(url).hostname.replace(/^www\./, "") === input.retailerId;
        } catch {
          return false;
        }
      });
      for (const link of links) enumeratedSeen.add(link);
      enumeratedProductLinks = enumeratedSeen.size;
      if (links.length >= MONITOR_LIMITS.maxProductUrls) {
        categoryBound = true;
        requestSafetyBound = true;
        safetyBoundHit = true;
        unresolvedContinuation = true;
        collectorStopReason = "request_safety_bound";
        break;
      }
      for (const productUrl of links) {
        if (bounded()) {
          categoryBound = true;
          requestSafetyBound = true;
          safetyBoundHit = true;
          collectorStopReason = "request_safety_bound";
          break;
        }
        if ((await stopRequested()) === "cancel") {
          cancelled = true;
          collectorStopReason = "cancelled";
          break;
        }
        requests += 1;
        let product: PageRead;
        try {
          product = await openPage(productUrl, "product_page");
        } catch (error) {
          if (!isAcquisitionRequestError(error)) throw error;
          unreliableRead = true;
          requestTimeouts += 1;
          collectorStopReason ??= error.kind === "timeout" ? "request_timeout" : "request_network";
          errors.push({ url: productUrl, message: error.message });
          note(error.kind === "timeout" ? "request-timeout" : "request-network", productUrl, error.message);
          continue;
        }
        const productBlock = accessBlockReason(product.status, product.html);
        if (productBlock) {
          accessDenied = true;
          categoryDenied = true;
          collectorStopReason = "access_denied";
          errors.push({ url: product.url, message: productBlock });
          break;
        }
        const read = input.readProduct(product.html, product.url);
        if ("blocked" in read) {
          accessDenied = true;
          categoryDenied = true;
          collectorStopReason = "access_denied";
          errors.push({ url: product.url, message: read.blocked });
          break;
        }
        if ("error" in read) {
          extractionFailed = true;
          extractionFailures += 1;
          collectorStopReason = "extraction_failure";
          errors.push({ url: product.url, message: read.error });
          note("extraction-failure", product.url, read.error);
          continue;
        }
        note("product", product.url);
        const position =
          popularity?.complete === true
            ? bestFamilyCardPosition(popularity.positions, read.observation.familyId)
            : null;
        if (popularity?.complete && popularity.denominator != null && position != null) {
          read.observation.popularity = {
            ruleId: popularity.ruleId,
            sortConfirmed: true,
            denominator: popularity.denominator,
            enumeratedCards: popularity.enumeratedCards,
            position,
            complete: true,
          };
        }
        const key = read.observation.familyId ?? read.observation.canonicalProductUrl;
        if (!key || read.observation.retailer !== input.retailerId) continue;
        const slot = held.get(key);
        if (!slot) {
          held.set(key, { family: read.observation, categoryUrl });
          families.push(read.observation);
          categoryFamilies += 1;
          pending.push({ family: read.observation, categoryUrl });
          pendingKeys.add(key);
        } else {
          absorbColorPage(slot.family, read.observation);
          if (!pendingKeys.has(key)) {
            pending.push({ family: slot.family, categoryUrl: slot.categoryUrl });
            pendingKeys.add(key);
          }
        }
        const heldFamily = held.get(key);
        if (heldFamily) await recoverMissingColors(heldFamily.family, read);
        if (pending.length >= 10) await flush();
        if (batchRejected) break;
      }
      if (batchRejected || accessDenied || cancelled || safetyBoundHit) break;
      const continuation = listingContinuation(page.html, page.url, {
        knownPageSize,
        enumeratedBefore,
        priorColorIdentities: colorIdentities,
      });
      if (continuation.pageSize != null) knownPageSize = continuation.pageSize;
      enumeratedBefore += continuation.pageUnits;
      if (continuation.completion.identity === "color_card") {
        sawColorCards = true;
        for (const pid of continuation.colorIds) colorIdentities.add(pid);
      }
      declaredListingCount = continuation.declaredCount;
      naturalEndEvidence = continuation.evidence;
      paginationTermination = continuation.evidence;
      terminalCompletion = {
        ...continuation.completion,
        uniqueIdentities: sawColorCards ? colorIdentities.size : enumeratedProductLinks,
      };
      if (continuation.kind === "next" && continuation.url) {
        pageUrl = continuation.url;
        continue;
      }
      if (continuation.kind === "unresolved") {
        unresolvedContinuation = true;
        collectorStopReason ??= continuation.evidence === "declared_mismatch" || continuation.evidence === "declared_conflict"
          ? continuation.evidence
          : "unresolved";
        break;
      }
      naturalEnd = true;
      collectorStopReason ??= "natural_end";
      pageUrl = null;
    }
    await flush();
    if (batchRejected) collectorStopReason = "batch_rejected";
    let categoryId: string | null = null;
    try {
      categoryId = decodeURIComponent(new URL(categoryUrl).pathname).replace(/^\/+/, "").toLowerCase().slice(0, 200);
    } catch {
      categoryId = null;
    }
    reports.push({
      categoryUrl,
      categoryId,
      pagesRead,
      naturalEnd,
      safetyBoundHit: categoryBound,
      accessDenied: categoryDenied,
      declaredListingCount,
      enumeratedProductLinks,
      uniqueFamilies: categoryFamilies,
      naturalEndEvidence,
      coverageReason: batchRejected
        ? "unconfirmed"
        : coverageReason({
            accessDenied: categoryDenied,
            requestTimeouts,
            extractionFailures,
            paginationSafetyBound,
            requestSafetyBound,
            evidence: naturalEndEvidence,
            naturalEnd,
          }),
      paginationSafetyBound,
      requestSafetyBound,
      paginationTermination,
      extractionFailures,
      requestTimeouts,
      collectorStopReason,
      completion: terminalCompletion,
      popularity: popularityDiagnostic,
    });
  }

  await flush();
  const classified = classifyAssignedStop({
    categoriesRequested: categories.length,
    categoriesEnded: reports.filter((report) => report.naturalEnd && !report.safetyBoundHit && !report.accessDenied).length,
    safetyBoundHit,
    unresolvedContinuation,
    accessDenied,
    cancelled,
    unreliableRead,
    extractionFailed,
    batchRejected,
  });
  return {
    stop: classified.stop,
    completeCategoryCoverage: classified.completeCategoryCoverage,
    families,
    errors,
    browserAcquisition: economics.snapshot(),
    categories: reports,
  };
}
