/**
 * Reusable SFRA color recovery.
 * The commercial extension 0.4.1 opens listing color cards and stores swatch
 * identities, but it does not send swatch URLs and it does not open them.
 * This planner does not fetch. A future companion can execute `attempts`.
 * A missing public URL is not replaced with a guessed path.
 */

import { mergeVariantEvidence, type VariantEvidence } from "@/lib/monitor/variantEvidence";
import { canonicalProductLink } from "@/services/monitor/canonicalProductUrl";

/** Additional color pages planned for one family. Already opened colors are not included. */
export const SFRA_COLOR_RECOVERY_ATTEMPT_LIMIT = 4;

export type SfraAdvertisedColor = {
  id: string;
  name: string;
  /** Absolute product URL taken from the swatch. Null when the page did not provide one. */
  publicUrl: string | null;
};

export type SfraRecoveryCode =
  | "scheduled"
  | "recovered"
  | "already_observed"
  | "no_public_url"
  | "duplicate_identity"
  | "attempt_limit"
  | "inaccessible"
  | "identity_mismatch";

export type SfraRecoveryOutcome = {
  colorId: string;
  code: SfraRecoveryCode;
  url?: string;
};

export type SfraColorRecoveryPlan = {
  attempts: Array<{ colorId: string; name: string; url: string }>;
  outcomes: SfraRecoveryOutcome[];
  requestCount: number;
};

export type SfraCoverageSemantics = {
  listingCoverage: "complete" | "incomplete" | "not_assessed";
  colorIdentityCoverage: "complete" | "absent";
  observedVariantCoverage: "complete" | "partial" | "absent";
};

function unique(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const id = value.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

function acceptableProductUrl(sourceId: string, rawUrl: string | null, familyId: string | null): string | null {
  if (!rawUrl) return null;
  const link = canonicalProductLink(sourceId, rawUrl, familyId);
  return link.state === "product" ? link.url : null;
}

/**
 * Plans fetches for advertised colors that are not already observed.
 * Duplicate ids collapse to one identity. URLs already marked blocked are not retried.
 * The attempt limit counts only new page opens.
 */
export function planSfraColorRecovery(input: {
  sourceId: string;
  familyId?: string | null;
  knownColors: readonly SfraAdvertisedColor[];
  observedColorIds: readonly string[];
  blockedUrls?: readonly string[];
  priorAttempts?: number;
  attemptLimit?: number;
}): SfraColorRecoveryPlan {
  const observed = new Set(unique(input.observedColorIds));
  const blocked = new Set((input.blockedUrls ?? []).map((url) => acceptableProductUrl(input.sourceId, url, input.familyId ?? null) ?? url));
  const limit = input.attemptLimit ?? SFRA_COLOR_RECOVERY_ATTEMPT_LIMIT;
  const remaining = Math.max(0, limit - Math.max(0, input.priorAttempts ?? 0));
  const outcomes: SfraRecoveryOutcome[] = [];
  const attempts: SfraColorRecoveryPlan["attempts"] = [];
  const seen = new Set<string>();
  for (const color of input.knownColors) {
    const id = color.id.trim();
    if (!id) continue;
    if (seen.has(id)) {
      outcomes.push({ colorId: id, code: "duplicate_identity" });
      continue;
    }
    seen.add(id);
    if (observed.has(id)) {
      outcomes.push({ colorId: id, code: "already_observed" });
      continue;
    }
    const url = acceptableProductUrl(input.sourceId, color.publicUrl, input.familyId ?? null);
    if (!url) {
      outcomes.push({ colorId: id, code: "no_public_url" });
      continue;
    }
    if (blocked.has(url)) {
      outcomes.push({ colorId: id, code: "inaccessible", url });
      continue;
    }
    if (attempts.length >= remaining) {
      outcomes.push({ colorId: id, code: "attempt_limit", url });
      continue;
    }
    attempts.push({ colorId: id, name: color.name, url });
    outcomes.push({ colorId: id, code: "scheduled", url });
  }
  return { attempts, outcomes, requestCount: attempts.length };
}

/**
 * Merges one recovered color page into the family.
 * A page that does not resolve to the requested color id is not applied.
 * An unreachable page leaves the stored variants unchanged.
 */
export function mergeRecoveredColorVariants(input: {
  existing: readonly VariantEvidence[];
  colorId: string;
  reachable: boolean;
  pageColorId: string | null;
  pageVariants: readonly VariantEvidence[];
}): { variants: VariantEvidence[]; code: "recovered" | "inaccessible" | "identity_mismatch" } {
  if (!input.reachable) return { variants: [...input.existing], code: "inaccessible" };
  if (input.pageColorId !== input.colorId) return { variants: [...input.existing], code: "identity_mismatch" };
  const incoming = input.pageVariants.filter((variant) => variant.colorId === input.colorId);
  return {
    variants: mergeVariantEvidence(input.existing, incoming),
    code: "recovered",
  };
}

/**
 * Listing completion, swatch identity, and opened color pages are separate.
 * A complete listing does not make unopened colors observed.
 */
export function sfraCoverageSemantics(input: {
  listingComplete: boolean | null;
  knownColorIds: readonly string[];
  observedColorIds: readonly string[];
}): SfraCoverageSemantics {
  const known = unique(input.knownColorIds);
  const observed = unique(input.observedColorIds);
  const knownSet = new Set(known);
  const observedKnown = observed.filter((id) => knownSet.has(id));
  let observedVariantCoverage: SfraCoverageSemantics["observedVariantCoverage"] = "absent";
  if (known.length > 0 && observedKnown.length === known.length && observed.length === known.length) {
    observedVariantCoverage = "complete";
  } else if (observed.length > 0) {
    observedVariantCoverage = "partial";
  }
  return {
    listingCoverage: input.listingComplete == null ? "not_assessed" : input.listingComplete ? "complete" : "incomplete",
    colorIdentityCoverage: known.length > 0 ? "complete" : "absent",
    observedVariantCoverage,
  };
}
