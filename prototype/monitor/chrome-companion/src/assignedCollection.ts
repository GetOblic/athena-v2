/**
 * Customer-assisted multi-category collection.
 * The fixed 20-family sample stays on the diagnostic action.
 * This walk follows accessible pagination and stops on denial, cancellation, or a safety bound.
 * A missing next control is partial coverage unless pagination or the listing count verifies the end.
 */

import { MONITOR_LIMITS } from "../../limits";
import { accessBlockReason, collectCategoryGridLinks } from "./access";
import {
  classifyAssignedStop,
  COMPANION_COLLECTION_BOUNDS,
  listingContinuation,
  type AssignedStop,
} from "./collectionPlan";
import type { FamilyObservation } from "./model";

export type PageRead = { status: number; html: string; url: string };
export type ProductRead = { observation: FamilyObservation } | { error: string } | { blocked: string };

export type AssignedCollectionResult = {
  stop: AssignedStop;
  completeCategoryCoverage: boolean;
  families: FamilyObservation[];
  errors: Array<{ url: string; message: string }>;
  categories: Array<{
    categoryUrl: string;
    pagesRead: number;
    naturalEnd: boolean;
    safetyBoundHit: boolean;
    accessDenied: boolean;
  }>;
};

export async function runAssignedCollection(input: {
  categoryUrls: readonly string[];
  retailerId: string;
  fetchPage: (url: string) => Promise<PageRead>;
  readProduct: (html: string, url: string) => ProductRead;
  submitBatch: (families: readonly FamilyObservation[], categoryUrl: string) => Promise<void>;
  shouldStop: () => Promise<"continue" | "cancel">;
  now?: () => number;
  bounds?: typeof COMPANION_COLLECTION_BOUNDS;
}): Promise<AssignedCollectionResult> {
  const bounds = input.bounds ?? COMPANION_COLLECTION_BOUNDS;
  const started = (input.now ?? Date.now)();
  const categories = input.categoryUrls.slice(0, bounds.maxCategories);
  const families: FamilyObservation[] = [];
  const seenFamilies = new Set<string>();
  const errors: Array<{ url: string; message: string }> = [];
  const reports: AssignedCollectionResult["categories"] = [];
  let requests = 0;
  let safetyBoundHit = false;
  let unresolvedContinuation = false;
  let accessDenied = false;
  let cancelled = false;
  let pending: Array<{ family: FamilyObservation; categoryUrl: string }> = [];
  let pendingCategory = "";

  const flush = async () => {
    if (pending.length === 0) return;
    const batch = pending;
    pending = [];
    await input.submitBatch(
      batch.map((item) => item.family),
      batch[0]?.categoryUrl ?? pendingCategory,
    );
  };

  const bounded = () =>
    families.length >= bounds.maxFamilies ||
    requests >= bounds.maxRequests ||
    (input.now ?? Date.now)() - started >= bounds.maxDurationMs;

  for (const categoryUrl of categories) {
    if (accessDenied || cancelled || safetyBoundHit) break;
    let pageUrl: string | null = categoryUrl;
    const seenPages = new Set<string>();
    pendingCategory = categoryUrl;
    let pagesRead = 0;
    let naturalEnd = false;
    let categoryBound = false;
    let categoryDenied = false;
    while (pageUrl && !accessDenied && !cancelled && !safetyBoundHit) {
      if (seenPages.has(pageUrl) || pagesRead >= bounds.maxListingPagesPerCategory) {
        categoryBound = true;
        safetyBoundHit = true;
        unresolvedContinuation = true;
        break;
      }
      if (bounded()) {
        categoryBound = true;
        safetyBoundHit = true;
        break;
      }
      if ((await input.shouldStop()) === "cancel") {
        cancelled = true;
        break;
      }
      seenPages.add(pageUrl);
      requests += 1;
      pagesRead += 1;
      const page = await input.fetchPage(pageUrl);
      const blocked = accessBlockReason(page.status, page.html);
      if (blocked) {
        accessDenied = true;
        categoryDenied = true;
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
      if (links.length >= MONITOR_LIMITS.maxProductUrls) {
        categoryBound = true;
        safetyBoundHit = true;
        unresolvedContinuation = true;
        break;
      }
      for (const productUrl of links) {
        if (bounded()) {
          categoryBound = true;
          safetyBoundHit = true;
          break;
        }
        if ((await input.shouldStop()) === "cancel") {
          cancelled = true;
          break;
        }
        requests += 1;
        const product = await input.fetchPage(productUrl);
        const productBlock = accessBlockReason(product.status, product.html);
        if (productBlock) {
          accessDenied = true;
          categoryDenied = true;
          errors.push({ url: product.url, message: productBlock });
          break;
        }
        const read = input.readProduct(product.html, product.url);
        if ("blocked" in read) {
          accessDenied = true;
          categoryDenied = true;
          errors.push({ url: product.url, message: read.blocked });
          break;
        }
        if ("error" in read) {
          errors.push({ url: product.url, message: read.error });
          continue;
        }
        const key = read.observation.familyId ?? read.observation.canonicalProductUrl;
        if (!key || seenFamilies.has(key) || read.observation.retailer !== input.retailerId) continue;
        seenFamilies.add(key);
        families.push(read.observation);
        pending.push({ family: read.observation, categoryUrl });
        if (pending.length >= 10) await flush();
      }
      if (accessDenied || cancelled || safetyBoundHit) break;
      const continuation = listingContinuation(page.html, page.url);
      if (continuation.kind === "next") {
        pageUrl = continuation.url;
        continue;
      }
      if (continuation.kind === "unresolved") {
        unresolvedContinuation = true;
        break;
      }
      naturalEnd = true;
      pageUrl = null;
    }
    reports.push({
      categoryUrl,
      pagesRead,
      naturalEnd,
      safetyBoundHit: categoryBound,
      accessDenied: categoryDenied,
    });
    await flush();
  }

  await flush();
  const classified = classifyAssignedStop({
    categoriesRequested: categories.length,
    categoriesEnded: reports.filter((report) => report.naturalEnd && !report.safetyBoundHit && !report.accessDenied).length,
    safetyBoundHit,
    unresolvedContinuation,
    accessDenied,
    cancelled,
  });
  return {
    stop: classified.stop,
    completeCategoryCoverage: classified.completeCategoryCoverage,
    families,
    errors,
    categories: reports,
  };
}
