/**
 * Server-side bounds for optional companion 0.4.1 evidence.
 * A 0.4.0 observation omits these fields and stays on the V1 payload.
 * Organization identity is never accepted from the client.
 */

import { MonitorOperationError } from "@/services/monitor/monitorErrors";
import { browserSfraCapability } from "@/services/monitor/wsi/browserSfraCapabilities";
import {
  POPULARITY_GRANULARITY,
  WEEKLY_VARIANT_STATES,
  type WeeklyPopularityFact,
  type WeeklyVariantFact,
  type WeeklyVariantState,
} from "@/services/monitor/wsi/weeklyIndicator";

const ID = /^[A-Za-z0-9_-]{1,40}$/;
const RULE = /^[A-Za-z0-9_]{1,64}$/;
const MAX_VARIANTS = 40;

export type BrowserPopularityEvidence = {
  ruleId: string;
  sortConfirmed: boolean;
  denominator: number | null;
  enumeratedCards: number;
  position: number | null;
  complete: boolean;
};

export type BrowserFamilyEvidence = {
  v: 1;
  variants: WeeklyVariantFact[];
  popularity: BrowserPopularityEvidence | null;
};

function invalid(message: string): never {
  throw new MonitorOperationError("INVALID_OBSERVATION", message);
}

function boundedCount(value: unknown, label: string): number | null {
  if (value == null) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 100000) {
    invalid(`${label} is invalid.`);
  }
  return value;
}

function variantState(value: unknown): WeeklyVariantState {
  if (typeof value !== "string" || !(WEEKLY_VARIANT_STATES as readonly string[]).includes(value)) {
    invalid("Variant state is invalid.");
  }
  return value as WeeklyVariantState;
}

function readVariants(value: unknown): WeeklyVariantFact[] {
  if (!Array.isArray(value)) invalid("Variants are invalid.");
  if (value.length > MAX_VARIANTS) invalid("Variants exceed the bound.");
  const facts: WeeklyVariantFact[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) invalid("Variant is invalid.");
    const record = item as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      if (!["colorId", "optionId", "lengthId", "state", "observedAt"].includes(key)) invalid("Variant evidence is not accepted.");
    }
    if (typeof record.optionId !== "string" || !ID.test(record.optionId)) invalid("Variant identity is invalid.");
    if (typeof record.colorId !== "string" || !ID.test(record.colorId)) invalid("Variant color is invalid.");
    const lengthId = record.lengthId == null ? null : record.lengthId;
    if (lengthId != null && (typeof lengthId !== "string" || !ID.test(lengthId))) invalid("Variant length is invalid.");
    const state = variantState(record.state);
    const observedAt =
      typeof record.observedAt === "string" && Number.isFinite(Date.parse(record.observedAt)) ? record.observedAt : undefined;
    const fact: WeeklyVariantFact & { observedAt?: string } = {
      optionId: record.optionId,
      ref: null,
      colorId: record.colorId,
      state,
      ...(lengthId ? { lengthId } : {}),
      ...(state === "CONFLICTING" ? { values: ["AVAILABLE", "UNAVAILABLE"] as WeeklyVariantState[] } : {}),
      ...(observedAt ? { observedAt } : {}),
    };
    facts.push(fact);
  }
  return facts;
}

function readPopularity(value: unknown): BrowserPopularityEvidence | null {
  if (value == null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("Popularity evidence is invalid.");
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!["ruleId", "sortConfirmed", "denominator", "enumeratedCards", "position", "complete"].includes(key)) {
      invalid("Popularity evidence is not accepted.");
    }
  }
  if (typeof record.ruleId !== "string" || !RULE.test(record.ruleId)) invalid("Popularity rule is invalid.");
  if (typeof record.sortConfirmed !== "boolean" || typeof record.complete !== "boolean") {
    invalid("Popularity evidence is invalid.");
  }
  const denominator = boundedCount(record.denominator, "Popularity denominator");
  const enumeratedCards = boundedCount(record.enumeratedCards, "Popularity enumeration");
  const position = boundedCount(record.position, "Popularity position");
  if (enumeratedCards == null) invalid("Popularity enumeration is invalid.");
  if (position != null && position < 1) invalid("Popularity position is invalid.");
  return {
    ruleId: record.ruleId,
    sortConfirmed: record.sortConfirmed,
    denominator,
    enumeratedCards,
    position,
    complete: record.complete,
  };
}

/**
 * Absent fields are the 0.4.0 observation.
 * Cache Cache evidence is dropped after validation so unverified V2 is not stored.
 * Bonobo popularity is dropped. Bréal popularity is kept only for its own rule.
 */
export function readBrowserFamilyEvidence(
  raw: object,
  registeredSourceId: string,
): BrowserFamilyEvidence | null {
  if (!("variants" in raw) && !("popularity" in raw)) return null;
  const record = raw as { variants?: unknown; popularity?: unknown };
  const variants = record.variants == null ? [] : readVariants(record.variants);
  const popularity = readPopularity(record.popularity ?? null);
  const capability = browserSfraCapability(registeredSourceId);
  if (!capability?.v2Enabled) return null;
  const keptPopularity =
    capability.popularity === "supported" &&
    popularity &&
    capability.popularityRuleId != null &&
    popularity.ruleId === capability.popularityRuleId
      ? popularity
      : null;
  if (variants.length === 0 && keptPopularity == null) return null;
  const evidence: BrowserFamilyEvidence = { v: 1, variants, popularity: keptPopularity };
  if (JSON.stringify(evidence).includes("<")) invalid("Observation evidence is not accepted.");
  return evidence;
}

export function popularityFactFromEvidence(input: {
  evidence: BrowserPopularityEvidence | null;
  scopeKey: string;
  acquiredAt: string;
  categoryComplete: boolean;
}): WeeklyPopularityFact | null {
  const evidence = input.evidence;
  if (!evidence) return null;
  const enumeratedAgrees = evidence.denominator != null && evidence.enumeratedCards === evidence.denominator;
  const usable =
    input.categoryComplete &&
    evidence.sortConfirmed &&
    evidence.complete &&
    enumeratedAgrees &&
    evidence.position != null &&
    evidence.denominator != null;
  return {
    scopeKey: input.scopeKey,
    position: usable ? evidence.position : null,
    denominator: usable ? evidence.denominator : null,
    granularity: POPULARITY_GRANULARITY,
    sortValidated: evidence.sortConfirmed,
    complete: usable,
    acquiredAt: input.acquiredAt,
    representsUniqueFamilyRank: false,
    representsVerifiedSales: false,
  };
}
