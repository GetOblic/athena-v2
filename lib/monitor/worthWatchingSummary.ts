/**
 * Worth Watching summary for the execution already on screen.
 * Selection of candidates stays in alsoWorthWatching. This only labels the count.
 */

import { mandsSsrConfigFor, mandsSsrRankingAcquisition, mandsSsrRankingPresentation } from "@/services/monitor/mandsSsrConfig";
import { shopifyConfigFor, shopifyRankingAcquisition, shopifyRankingPresentation } from "@/services/monitor/shopifyConfig";
import { vtexConfigFor, vtexRankingAcquisition, vtexRankingPresentation } from "@/services/monitor/vtexConfig";
import { browserPopularitySupport } from "@/services/monitor/wsi/browserSfraCapabilities";

function popularitySupportKind(sourceId: string): ReturnType<typeof browserPopularitySupport> {
  const browser = browserPopularitySupport(sourceId);
  if (browser !== "server") return browser;
  const shopify = shopifyConfigFor(sourceId);
  if (shopify && shopifyRankingAcquisition(shopify) === "not_provided") return "unsupported";
  const vtex = vtexConfigFor(sourceId);
  if (vtex && vtexRankingAcquisition(vtex) === "not_provided") return "unsupported";
  const mands = mandsSsrConfigFor(sourceId);
  if (mands && mandsSsrRankingAcquisition(mands) === "not_provided") return "unsupported";
  return browser;
}

export type WorthWatchingSummary =
  | { state: "loading" }
  | { state: "unsupported" }
  | { state: "unknown" }
  | { state: "incomplete" }
  | { state: "evaluated"; candidates: number };

export function summarizeWorthWatching(input: {
  loading: boolean;
  sourceIds: readonly string[];
  candidates: number;
  observedStates?: readonly string[];
}): WorthWatchingSummary {
  const kinds = input.sourceIds.map((sourceId) => popularitySupportKind(sourceId));
  const allUnsupported = kinds.length > 0 && kinds.every((kind) => kind === "unsupported");
  const canEvaluate = kinds.some((kind) => kind === "supported" || kind === "server");
  const unknownOnly = kinds.length > 0 && kinds.every((kind) => kind === "unverified");
  if (input.candidates > 0) return { state: "evaluated", candidates: input.candidates };
  if (allUnsupported) return { state: "unsupported" };
  if (input.loading && (canEvaluate || kinds.length === 0)) return { state: "loading" };
  if (unknownOnly || (!canEvaluate && kinds.length > 0)) return { state: "unknown" };
  if (input.loading) return { state: "loading" };
  const states = new Set(input.observedStates ?? []);
  const reported = states.has("reported");
  const browserSupported = kinds.some((kind) => kind === "supported");
  const evidenceMissing = states.has("incomplete") || states.has("missing") || (browserSupported && !reported);
  if (evidenceMissing && !reported) return { state: "incomplete" };
  if (!canEvaluate && states.size === 0) return { state: "unknown" };
  return { state: "evaluated", candidates: 0 };
}

/** Customer wording for an unsupported ranking summary. Existing retailers keep the retailer-absence sentence. */
export function popularityUnsupportedCopy(
  sourceIds: readonly string[],
  copy: { popularityNotProvided: string; popularityUnsupported: string },
): string {
  if (
    sourceIds.length > 0 &&
    sourceIds.every((sourceId) => {
      const shopify = shopifyConfigFor(sourceId);
      if (shopify != null && shopifyRankingPresentation(shopify) === "unsupported") return true;
      const vtex = vtexConfigFor(sourceId);
      if (vtex != null && vtexRankingPresentation(vtex) === "unsupported") return true;
      const mands = mandsSsrConfigFor(sourceId);
      return mands != null && mandsSsrRankingPresentation(mands) === "unsupported";
    })
  ) {
    return copy.popularityUnsupported;
  }
  return copy.popularityNotProvided;
}

export function popularityUnsupportedCopyForReading(
  reading: {
    sourceId: string;
    popularity: readonly { rankingPresentation?: "not_provided" | "unsupported" }[];
  },
  copy: { popularityNotProvided: string; popularityUnsupported: string },
): string {
  if (reading.popularity.some((item) => item.rankingPresentation === "unsupported")) {
    return copy.popularityUnsupported;
  }
  return popularityUnsupportedCopy([reading.sourceId], copy);
}
