/**
 * Listing-only popularity walk for a shared SFRA category.
 * It does not open product pages. An unconfirmed rule ends the walk immediately.
 * A rejected walk records the terminal fact and does not invent a rank.
 */

import * as cheerio from "cheerio";

import type { PopularityCoverageDiagnostic, PopularityTerminalReason } from "@/lib/monitor/coverageDiagnostic";
import { sfraGridColorCards, sfraPopularityRuleStatus } from "../../adapters/sfra";
import { listingContinuation, type ListingContinuation, type ListingContinuationContext } from "./collectionPlan";

export type PopularityListing = {
  ruleId: string;
  sortConfirmed: boolean;
  complete: boolean;
  denominator: number | null;
  enumeratedCards: number;
  /** Best absolute color-card position for each color SKU. */
  positions: ReadonlyMap<string, number>;
};

export type PopularityWalk = {
  listing: PopularityListing | null;
  diagnostic: PopularityCoverageDiagnostic;
};

function diagnostic(input: {
  sortDiscovered: boolean;
  sortConfirmed: boolean;
  pagesRead: number;
  declaredDenominator: number | null;
  enumeratedDenominator: number | null;
  terminalReason: PopularityTerminalReason;
  ranking: "accepted" | "rejected";
}): PopularityCoverageDiagnostic {
  return { attempted: true, ...input };
}

export function popularityNotProvided(): PopularityCoverageDiagnostic {
  return {
    sortDiscovered: false,
    sortConfirmed: false,
    attempted: false,
    pagesRead: 0,
    declaredDenominator: null,
    enumeratedDenominator: null,
    terminalReason: "not_provided",
    ranking: "rejected",
  };
}

export async function collectSfraPopularity(input: {
  categoryUrl: string;
  ruleId: string;
  fetchPage: (url: string) => Promise<{ status: number; html: string; url: string }>;
  blocked: (status: number, html: string) => string | null;
  maxPages: number;
}): Promise<PopularityWalk> {
  let start: URL;
  try {
    start = new URL(input.categoryUrl);
  } catch {
    return {
      listing: null,
      diagnostic: diagnostic({
        sortDiscovered: false,
        sortConfirmed: false,
        pagesRead: 0,
        declaredDenominator: null,
        enumeratedDenominator: null,
        terminalReason: "request_failed",
        ranking: "rejected",
      }),
    };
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
  let discovered = false;
  let pages = 0;
  let terminal: ListingContinuation | null = null;
  while (pageUrl && pages < input.maxPages) {
    if (seen.has(pageUrl)) {
      return {
        listing: null,
        diagnostic: diagnostic({
          sortDiscovered: discovered,
          sortConfirmed: false,
          pagesRead: pages,
          declaredDenominator: denominator,
          enumeratedDenominator: enumeratedBefore,
          terminalReason: "repeated_page",
          ranking: "rejected",
        }),
      };
    }
    seen.add(pageUrl);
    pages += 1;
    let page: { status: number; html: string; url: string };
    try {
      page = await input.fetchPage(pageUrl);
    } catch {
      return {
        listing: null,
        diagnostic: diagnostic({
          sortDiscovered: discovered,
          sortConfirmed: false,
          pagesRead: pages,
          declaredDenominator: denominator,
          enumeratedDenominator: enumeratedBefore,
          terminalReason: "request_failed",
          ranking: "rejected",
        }),
      };
    }
    if (input.blocked(page.status, page.html)) {
      return {
        listing: null,
        diagnostic: diagnostic({
          sortDiscovered: discovered,
          sortConfirmed: false,
          pagesRead: pages,
          declaredDenominator: denominator,
          enumeratedDenominator: enumeratedBefore,
          terminalReason: "access_denied",
          ranking: "rejected",
        }),
      };
    }
    const rule = sfraPopularityRuleStatus(page.html, page.url, input.ruleId);
    if (rule.exposed) discovered = true;
    if (!rule.confirmed) {
      return {
        listing: null,
        diagnostic: diagnostic({
          sortDiscovered: discovered,
          sortConfirmed: false,
          pagesRead: pages,
          declaredDenominator: denominator,
          enumeratedDenominator: enumeratedBefore,
          terminalReason: rule.exposed ? "sort_unconfirmed" : "sort_absent",
          ranking: "rejected",
        }),
      };
    }
    confirmed = true;
    const context: ListingContinuationContext = {
      knownPageSize,
      enumeratedBefore,
      priorColorIdentities: new Set(positions.keys()),
    };
    const continuation = listingContinuation(page.html, page.url, context);
    terminal = continuation;
    if (continuation.pageSize != null) knownPageSize = continuation.pageSize;
    if (denominator == null) denominator = continuation.declaredCount;
    else if (continuation.declaredCount != null && continuation.declaredCount !== denominator) {
      return {
        listing: null,
        diagnostic: diagnostic({
          sortDiscovered: discovered,
          sortConfirmed: confirmed,
          pagesRead: pages,
          declaredDenominator: denominator,
          enumeratedDenominator: enumeratedBefore,
          terminalReason: "denominator_conflict",
          ranking: "rejected",
        }),
      };
    }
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
    if (continuation.kind !== "end" || continuation.evidence !== "declared_count") {
      const reason: PopularityTerminalReason =
        continuation.evidence === "declared_mismatch"
          ? "declared_mismatch"
          : continuation.evidence === "declared_conflict"
            ? "declared_conflict"
            : "incomplete";
      return {
        listing: null,
        diagnostic: diagnostic({
          sortDiscovered: discovered,
          sortConfirmed: confirmed,
          pagesRead: pages,
          declaredDenominator: denominator,
          enumeratedDenominator: enumeratedBefore,
          terminalReason: reason,
          ranking: "rejected",
        }),
      };
    }
    const complete =
      confirmed &&
      denominator != null &&
      enumeratedBefore === denominator &&
      positions.size > 0 &&
      positions.size <= denominator;
    const listing = {
      ruleId: input.ruleId,
      sortConfirmed: true,
      complete,
      denominator,
      enumeratedCards: enumeratedBefore,
      positions,
    };
    return {
      listing: complete ? listing : null,
      diagnostic: diagnostic({
        sortDiscovered: discovered,
        sortConfirmed: true,
        pagesRead: pages,
        declaredDenominator: denominator,
        enumeratedDenominator: enumeratedBefore,
        terminalReason: complete ? "declared_count" : "incomplete",
        ranking: complete ? "accepted" : "rejected",
      }),
    };
  }
  return {
    listing: null,
    diagnostic: diagnostic({
      sortDiscovered: discovered,
      sortConfirmed: confirmed,
      pagesRead: pages,
      declaredDenominator: denominator,
      enumeratedDenominator: enumeratedBefore,
      terminalReason: terminal?.kind === "next" ? "page_bound" : "page_bound",
      ranking: "rejected",
    }),
  };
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
