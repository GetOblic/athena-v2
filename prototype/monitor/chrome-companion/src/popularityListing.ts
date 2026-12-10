/**
 * Listing-only popularity walk for a shared SFRA category.
 * It does not open product pages. An unconfirmed rule ends the walk immediately.
 */

import * as cheerio from "cheerio";

import { sfraGridColorCards, sfraPopularityRuleConfirmed } from "../../adapters/sfra";
import { listingContinuation, type ListingContinuationContext } from "./collectionPlan";

export type PopularityListing = {
  ruleId: string;
  sortConfirmed: boolean;
  complete: boolean;
  denominator: number | null;
  enumeratedCards: number;
  /** Best absolute color-card position for each color SKU. */
  positions: ReadonlyMap<string, number>;
};

export async function collectSfraPopularity(input: {
  categoryUrl: string;
  ruleId: string;
  fetchPage: (url: string) => Promise<{ status: number; html: string; url: string }>;
  blocked: (status: number, html: string) => string | null;
  maxPages: number;
}): Promise<PopularityListing | null> {
  let start: URL;
  try {
    start = new URL(input.categoryUrl);
  } catch {
    return null;
  }
  start.searchParams.set("srule", input.ruleId);
  start.searchParams.delete("page");
  start.searchParams.delete("start");
  start.searchParams.delete("sz");
  let pageUrl: string | null = start.toString();
  const seen = new Set<string>();
  const positions = new Map<string, number>();
  let knownPageSize: number | null = null;
  let enumeratedBefore = 0;
  let denominator: number | null = null;
  let confirmed = false;
  let pages = 0;
  while (pageUrl && pages < input.maxPages) {
    if (seen.has(pageUrl)) return null;
    seen.add(pageUrl);
    pages += 1;
    let page: { status: number; html: string; url: string };
    try {
      page = await input.fetchPage(pageUrl);
    } catch {
      return null;
    }
    if (input.blocked(page.status, page.html)) return null;
    if (!sfraPopularityRuleConfirmed(page.html, page.url, input.ruleId)) return null;
    confirmed = true;
    const context: ListingContinuationContext = { knownPageSize, enumeratedBefore };
    const continuation = listingContinuation(page.html, page.url, context);
    if (continuation.pageSize != null) knownPageSize = continuation.pageSize;
    if (denominator == null) denominator = continuation.declaredCount;
    else if (continuation.declaredCount != null && continuation.declaredCount !== denominator) return null;
    const cards = sfraGridColorCards(cheerio.load(page.html));
    cards.identities.forEach((pid, index) => {
      const position = enumeratedBefore + index + 1;
      if (!positions.has(pid)) positions.set(pid, position);
    });
    enumeratedBefore += continuation.pageUnits;
    if (continuation.kind === "next" && continuation.url) {
      pageUrl = continuation.url;
      continue;
    }
    if (continuation.kind !== "end" || continuation.evidence !== "declared_count") return null;
    const complete =
      confirmed &&
      denominator != null &&
      enumeratedBefore === denominator &&
      positions.size > 0 &&
      positions.size <= denominator;
    return {
      ruleId: input.ruleId,
      sortConfirmed: true,
      complete,
      denominator,
      enumeratedCards: enumeratedBefore,
      positions,
    };
  }
  return null;
}

export function bestFamilyCardPosition(positions: ReadonlyMap<string, number>, familyId: string | null): number | null {
  if (!familyId) return null;
  let best: number | null = null;
  for (const [pid, position] of positions) {
    if (!pid.startsWith(familyId)) continue;
    const rest = pid.slice(familyId.length);
    if (!/^\d{3,5}$/.test(rest)) continue;
    if (best == null || position < best) best = position;
  }
  return best;
}
