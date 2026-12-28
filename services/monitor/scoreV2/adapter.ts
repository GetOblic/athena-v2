/**
 * Local Score V2 evidence adapter.
 * Maps existing weekly indicator, manifest, V1 observation, and execution-cutoff
 * contracts onto the Score V2 engine. No I/O and no persistence.
 * Customer execution uses this adapter only behind the default-off read gate.
 *
 * Evidence scope follows the stored records:
 * public weekly/V1 rows use scope "public"; private browser rows use scope "private"
 * and stay inside their original organization.
 */

import { getMonitorSource } from "@/services/monitor/monitorSources";
import type {
  MonitorObservation,
  SharedPublicObservation,
  WeeklyEvidenceProvenance,
} from "@/services/monitor/monitorTypes";
import { mandsSsrConfigFor, mandsSsrRankingAcquisition } from "@/services/monitor/mandsSsrConfig";
import { shopifyConfigFor, shopifyRankingAcquisition } from "@/services/monitor/shopifyConfig";
import { vtexConfigFor, vtexRankingAcquisition } from "@/services/monitor/vtexConfig";
import { sfraCoverageSemantics } from "@/services/monitor/sfraColorRecovery";
import { browserPopularitySupport, browserSfraCapability } from "@/services/monitor/wsi/browserSfraCapabilities";
import { weeklyCycleKeys, weeklyRecordEstablishedBy } from "@/services/monitor/wsi/commercialProjection";
import {
  assertWeeklyRecord,
  variantIdentity,
  weeklyRecordOrganization,
  type WeeklyIndicatorRecord,
  type WeeklyManifestRecord,
  type WeeklyPopularityFact,
  type WeeklyProductRecord,
  type WeeklyVariantFact,
} from "@/services/monitor/wsi/weeklyIndicator";
import { evaluateScoreV2 } from "@/services/monitor/scoreV2/evaluate";
import {
  explicitInstantKey,
  parseExplicitInstant,
  parseExplicitTimestamp,
  sameExplicitInstant,
} from "@/services/monitor/scoreV2/time";
import type {
  AvailabilityEvidence,
  ColourIdentityAuthority,
  ColourIdentityEvidence,
  CoverageStatus,
  CycleObservation,
  ObservationOrigin,
  PriceEvidence,
  RankingEvidence,
  RankingSupport,
  ScoreV2EvaluationInput,
  ScoreV2EvaluationResult,
  ScoreV2PreviousReading,
  ScoreV2Scope,
  VariantObservation,
} from "@/services/monitor/scoreV2/types";

export const SCORE_V2_ADAPTER_REVISION = "M8.4C" as const;

export const SCORE_V2_ADAPTER_REASONS = [
  "SOURCE_UNKNOWN",
  "FAMILY_IDENTITY_REQUIRED",
  "PUBLIC_PRIVATE_SCOPE_INVALID",
  "ORGANIZATION_MISMATCH",
  "MIXED_PUBLIC_PRIVATE_EVIDENCE",
  "WEEKLY_EVIDENCE_UNUSABLE",
  "MANIFEST_MISSING",
  "MANIFEST_INCOMPLETE",
  "WEEKLY_EVIDENCE_MISSING",
  "V1_FALLBACK_USED",
  "OVERLAPPING_CATEGORY_COLLAPSED",
  "OVERLAPPING_CATEGORY_INCOMPATIBLE",
  "RANKING_UNIVERSE_AMBIGUOUS",
  "CUTOFF_EXCLUDED_RECORD",
  "WHOLE_CATALOG_SCOPE_UNESTABLISHED",
] as const;

export type ScoreV2AdapterReason = (typeof SCORE_V2_ADAPTER_REASONS)[number];

export type ScoreV2AdapterInput = {
  assessmentCutoff: string;
  evaluationTimestamp: string;
  registeredSourceId: string;
  familyId: string;
  scope: ScoreV2Scope;
  organizationId: string | null;
  selectedCategoryKeys: readonly string[];
  rankingCategoryKey?: string | null;
  weeklyEvidence?: WeeklyEvidenceProvenance | null;
  manifests: readonly WeeklyManifestRecord[];
  weeklyProducts: readonly WeeklyProductRecord[];
  v1PublicObservations?: readonly SharedPublicObservation[];
  v1PrivateObservations?: readonly MonitorObservation[];
  v1Coverage?: CoverageStatus;
  previousReading?: ScoreV2PreviousReading | null;
  l03Present?: boolean;
};

export type ScoreV2AdapterDiagnostics = {
  adapterRevision: typeof SCORE_V2_ADAPTER_REVISION;
  familyIdentity: string;
  registeredSourceId: string;
  adapter: string | null;
  colourIdentityAuthority: ColourIdentityAuthority;
  rankingSupport: RankingSupport;
  rankingRule: string | null;
  weeklyCyclesUsed: string[];
  v1Fallback: boolean;
  overlappingCategoryRows: number;
  excludedAfterCutoff: number;
  reasons: ScoreV2AdapterReason[];
};

export type ScoreV2AdapterResult = {
  input: ScoreV2EvaluationInput;
  diagnostics: ScoreV2AdapterDiagnostics;
};

export type ScoreV2LocalEvaluation = {
  adapter: ScoreV2AdapterDiagnostics;
  evaluation: ScoreV2EvaluationResult;
};

function uniqueReasons(reasons: ScoreV2AdapterReason[]): ScoreV2AdapterReason[] {
  return [...new Set(reasons)];
}

export function scoreV2FamilyIdentity(registeredSourceId: string, familyId: string): string {
  return `${registeredSourceId}:${familyId}`;
}

export function colourIdentityAuthorityForSource(registeredSourceId: string): ColourIdentityAuthority {
  const source = getMonitorSource(registeredSourceId);
  if (!source) return "unknown";
  if (source.adapter === "mands-ssr") return "mands_colourway";
  if (source.adapter === "shopify" || source.adapter === "vtex") return "source_provided_colour_name";
  if (source.adapter === "solusquare" || source.adapter === "sfra") return "source_color_or_variant_id";
  return "unknown";
}

export function rankingRuleForSource(registeredSourceId: string): string | null {
  const browser = browserSfraCapability(registeredSourceId);
  if (browser) return browser.popularityRuleId;
  if (registeredSourceId === "toscane" || registeredSourceId === "armand-thiery") return "ventes";
  const shopify = shopifyConfigFor(registeredSourceId);
  if (shopify && shopifyRankingAcquisition(shopify) === "best_selling") return "best-selling";
  return null;
}

export function rankingSupportForSource(registeredSourceId: string): RankingSupport {
  const browser = browserPopularitySupport(registeredSourceId);
  if (browser === "unsupported") return "unsupported";
  if (browser === "unverified") return "unverified";
  const shopify = shopifyConfigFor(registeredSourceId);
  if (shopify && shopifyRankingAcquisition(shopify) === "not_provided") return "not_provided";
  const vtex = vtexConfigFor(registeredSourceId);
  if (vtex && vtexRankingAcquisition(vtex) === "not_provided") return "not_provided";
  const mands = mandsSsrConfigFor(registeredSourceId);
  if (mands && mandsSsrRankingAcquisition(mands) === "not_provided") return "not_provided";
  if (browser === "supported" || browser === "server") return "supported";
  return "unverified";
}

function alignedAcquisitionTimestamp(column: string | null, payload: string | null): string | null {
  if (column === payload) return payload;
  if (column != null && payload != null && sameExplicitInstant(column, payload)) return column;
  return payload;
}

/**
 * Score V2 reads persisted weekly rows after timestamptz mapping.
 * Equivalent ISO representations of the same instant are aligned on a
 * validation copy so assertWeeklyRecord can keep its remaining checks.
 * The original record, including acquisition time, is left unchanged.
 */
function recordForWeeklyValidation(record: WeeklyIndicatorRecord): WeeklyIndicatorRecord {
  if (record.recordKind !== "product") return record;
  const acquiredAt = alignedAcquisitionTimestamp(record.acquiredAt, record.payload.acquiredAt);
  const colors = record.payload.colors
    ? {
        ...record.payload.colors,
        acquiredAt: alignedAcquisitionTimestamp(record.acquiredAt, record.payload.colors.acquiredAt) ?? record.payload.colors.acquiredAt,
      }
    : record.payload.colors;
  if (acquiredAt === record.payload.acquiredAt && colors === record.payload.colors) return record;
  return {
    ...record,
    payload: {
      ...record.payload,
      acquiredAt,
      colors,
    },
  };
}

function weeklyProductTimestampsAcceptable(record: WeeklyProductRecord): boolean {
  const column = record.acquiredAt;
  const payload = record.payload.acquiredAt;
  if (column == null && payload == null) return true;
  if (column == null || payload == null) return false;
  if (parseExplicitInstant(column) == null || parseExplicitInstant(payload) == null) return false;
  if (!sameExplicitInstant(column, payload)) return false;
  const colors = record.payload.colors;
  if (record.observationOutcome === "cached" && colors) {
    if (parseExplicitInstant(colors.acquiredAt) == null) return false;
    if (!sameExplicitInstant(colors.acquiredAt, column)) return false;
  }
  return true;
}

function validRecord(record: WeeklyIndicatorRecord): boolean {
  try {
    if (record.recordKind === "product" && !weeklyProductTimestampsAcceptable(record)) return false;
    assertWeeklyRecord(recordForWeeklyValidation(record));
    return true;
  } catch {
    return false;
  }
}

function originFromOutcome(outcome: WeeklyProductRecord["observationOutcome"]): ObservationOrigin {
  if (outcome === "observed" || outcome === "conflict") return "observed";
  if (outcome === "cached") return "cached";
  return "absent";
}

function coverageFromStatus(status: string): CoverageStatus {
  if (status === "complete" || status === "partial" || status === "failed" || status === "missed" || status === "open") {
    return status;
  }
  return "failed";
}

function established(record: WeeklyIndicatorRecord, cutoff: string, sealedAt: string | null): boolean {
  if (!weeklyRecordEstablishedBy(record, cutoff)) return false;
  if (sealedAt && !weeklyRecordEstablishedBy(record, sealedAt)) return false;
  return true;
}

function expectedOrganization(scope: ScoreV2Scope, organizationId: string | null): string | null {
  return scope === "private" ? organizationId : null;
}

function selectedSet(keys: readonly string[]): Set<string> {
  return new Set(keys.map((key) => key.trim()).filter((key) => key.length > 0));
}

function mergeOrigin(origins: readonly ObservationOrigin[]): ObservationOrigin {
  const present = origins.filter((origin) => origin !== "absent");
  if (present.length === 0) return "absent";
  if (present.every((origin) => origin === "observed")) return "observed";
  if (present.every((origin) => origin === "cached")) return "cached";
  return "mixed";
}

function sameIdentities(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  const a = [...left].sort();
  const b = [...right].sort();
  return a.every((value, index) => value === b[index]);
}

function availabilitySignature(evidence: AvailabilityEvidence): string {
  return evidence.variants
    .map((variant) => `${variant.variantId}\u0001${variant.state}`)
    .sort()
    .join("\u0000");
}

function distinctValues(values: readonly (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  const distinct: string[] = [];
  for (const value of values) {
    if (typeof value !== "string" || value.length === 0) continue;
    const key = explicitInstantKey(value) ?? `raw:${value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    distinct.push(value);
  }
  return distinct;
}

function rankingFromFact(
  fact: WeeklyPopularityFact | null,
  support: RankingSupport,
  rankingRule: string | null,
  origin: ObservationOrigin,
): RankingEvidence {
  if (support === "unsupported" || support === "not_provided" || support === "unverified") {
    return {
      support,
      position: null,
      denominator: null,
      uniqueFamilyRank: false,
      granularity: fact?.granularity ?? null,
      rankingRule,
      categoryIdentity: fact?.scopeKey ?? null,
      pagesComplete: false,
      origin,
      acquiredAt: fact?.acquiredAt ?? null,
    };
  }
  if (!fact) {
    return {
      support: support === "supported" ? "not_provided" : support,
      position: null,
      denominator: null,
      uniqueFamilyRank: false,
      granularity: null,
      rankingRule,
      categoryIdentity: null,
      pagesComplete: false,
      origin,
      acquiredAt: null,
    };
  }
  const factSupport: RankingSupport = !fact.sortValidated ? "unverified" : fact.complete ? "supported" : "incomplete";
  return {
    support: factSupport,
    position: fact.position,
    denominator: fact.denominator,
    uniqueFamilyRank: fact.representsUniqueFamilyRank,
    granularity: fact.granularity,
    rankingRule,
    categoryIdentity: fact.scopeKey,
    pagesComplete: fact.complete && fact.sortValidated,
    origin,
    acquiredAt: fact.acquiredAt,
  };
}

function colourFromWeekly(record: WeeklyProductRecord, authority: ColourIdentityAuthority): ColourIdentityEvidence | null {
  const colors = record.payload.colors;
  if (!colors) return null;
  return {
    authority,
    identities: colors.ids,
    complete: record.coverageStatus === "complete" && colors.ids.length > 0 && colors.count === colors.ids.length,
    conflict: false,
    origin: colors.origin === "cached" || record.observationOutcome === "cached" ? "cached" : "observed",
    acquiredAt: colors.acquiredAt,
  };
}

function familyVariantUniverseEstablished(record: WeeklyProductRecord, mappedCount: number): boolean {
  if (mappedCount === 0 || record.coverageStatus !== "complete") return false;
  const knownColorIds = record.payload.colors?.ids ?? [];
  const observedColorIds = (record.payload.variants ?? []).map((variant) => variant.colorId);
  const knownColors = record.payload.colors?.count ?? knownColorIds.length;
  const observedColors = new Set(observedColorIds.filter((colorId) => colorId.trim().length > 0)).size;
  if (knownColors < 1 || observedColors !== knownColors) return false;
  return (
    sfraCoverageSemantics({
      listingComplete: true,
      knownColorIds,
      observedColorIds,
    }).observedVariantCoverage === "complete"
  );
}

function availabilityFromWeekly(record: WeeklyProductRecord): AvailabilityEvidence | null {
  const variants = record.payload.variants;
  if (!variants) return null;
  const mapped: VariantObservation[] = variants.map((variant: WeeklyVariantFact) => ({
    variantId: variantIdentity(variant),
    state: variant.state,
  }));
  return {
    variants: mapped,
    universeEstablished: familyVariantUniverseEstablished(record, mapped.length),
    origin: originFromOutcome(record.observationOutcome),
    acquiredAt: record.acquiredAt,
  };
}

function priceFromWeekly(record: WeeklyProductRecord): PriceEvidence | null {
  const price = record.payload.price;
  if (!price) return null;
  const observedAmount = price.amount != null || (price.minAmount != null && price.maxAmount != null);
  return {
    sellingPriceObserved: observedAmount && price.origin === "observed",
    origin: price.origin === "cached" ? "cached" : price.origin === "observed" ? "observed" : "absent",
    acquiredAt: price.acquiredAt,
  };
}

function manifestsForCycle(input: {
  manifests: readonly WeeklyManifestRecord[];
  registeredSourceId: string;
  cycleKey: string;
  allowed: ReadonlySet<string>;
  expectedOrg: string | null;
  cutoff: string;
  sealedAt: string | null;
  weeklyEvidence: WeeklyEvidenceProvenance | null;
}): { missing: boolean; incomplete: boolean; excluded: number } {
  let excluded = 0;
  const refs = input.weeklyEvidence?.refs ?? null;
  for (const categoryKey of input.allowed) {
    const candidates = input.manifests.filter((manifest) => {
      if (!validRecord(manifest)) return false;
      if (manifest.registeredSourceId !== input.registeredSourceId) return false;
      if (manifest.cycleKey !== input.cycleKey) return false;
      if (manifest.categoryKeys[0] !== categoryKey) return false;
      if (weeklyRecordOrganization(manifest) !== input.expectedOrg) return false;
      if (refs) {
        return refs.some(
          (ref) =>
            ref.manifestId === manifest.id &&
            ref.registeredSourceId === manifest.registeredSourceId &&
            ref.cycleKey === manifest.cycleKey &&
            ref.categoryKey === categoryKey &&
            (ref.organizationId ?? null) === input.expectedOrg,
        );
      }
      return true;
    });
    const establishedRows = candidates.filter((manifest) => established(manifest, input.cutoff, input.sealedAt));
    excluded += candidates.length - establishedRows.length;
    const complete = establishedRows.find(
      (manifest) =>
        manifest.coverageStatus === "complete" && manifest.finalizedAt != null && manifest.payload.scopeComplete,
    );
    if (complete) continue;
    if (candidates.length === 0) return { missing: true, incomplete: false, excluded };
    return { missing: establishedRows.length === 0, incomplete: true, excluded };
  }
  return { missing: false, incomplete: false, excluded };
}

function collapseFamilyRows(input: {
  rows: readonly WeeklyProductRecord[];
  authority: ColourIdentityAuthority;
  rankingSupport: RankingSupport;
  rankingRule: string | null;
  rankingCategoryKey: string | null;
  allowed: ReadonlySet<string>;
}): {
  origin: ObservationOrigin;
  colour: ColourIdentityEvidence | null;
  availability: AvailabilityEvidence | null;
  ranking: RankingEvidence;
  price: PriceEvidence | null;
  acquiredAt: string | null;
  lifecycleAbsence: boolean;
  ambiguousRanking: boolean;
  incompatibleOverlap: boolean;
  coverage: CoverageStatus;
} {
  const rows = input.rows;
  const observed = rows.filter((row) => row.observationOutcome === "observed" || row.observationOutcome === "conflict");
  const cached = rows.filter((row) => row.observationOutcome === "cached");
  const missing = rows.filter((row) => row.observationOutcome === "missing");
  const primary = observed[0] ?? cached[0] ?? missing[0] ?? rows[0]!;
  const overlapRows = observed.length > 0 ? observed : cached.length > 0 ? cached : rows;
  const overlappingScopes = new Set(overlapRows.flatMap((row) => row.categoryKeys)).size > 1 || overlapRows.length > 1;
  const acquiredTimes = distinctValues(overlapRows.map((row) => row.acquiredAt));
  const colourTimes = distinctValues(overlapRows.map((row) => row.payload.colors?.acquiredAt ?? row.acquiredAt));
  const incompatibleAcquiredAt = overlappingScopes && (acquiredTimes.length > 1 || colourTimes.length > 1);
  const incompatibleCoverage = overlappingScopes && new Set(overlapRows.map((row) => row.coverageStatus)).size > 1;
  const colourRows = (observed.length > 0 ? observed : cached)
    .map((row) => colourFromWeekly(row, input.authority))
    .filter((row): row is ColourIdentityEvidence => row != null);
  let colour = colourRows[0] ?? null;
  if (colourRows.length > 1) {
    const conflict = colourRows.some(
      (row) => !sameIdentities(row.identities, colourRows[0]!.identities) || row.authority !== colourRows[0]!.authority,
    );
    colour = {
      ...colourRows[0]!,
      conflict,
      complete: !conflict && colourRows.every((row) => row.complete),
      origin: mergeOrigin(colourRows.map((row) => row.origin)),
    };
  }
  const availabilityRows = observed
    .map(availabilityFromWeekly)
    .filter((row): row is AvailabilityEvidence => row != null);
  let availability = availabilityRows[0] ?? null;
  let incompatibleAvailability = false;
  if (availabilityRows.length > 1) {
    const conflict = availabilityRows.some(
      (row) => availabilitySignature(row) !== availabilitySignature(availabilityRows[0]!),
    );
    incompatibleAvailability = conflict;
    availability = {
      variants: conflict
        ? availabilityRows[0]!.variants.map((variant) => ({ ...variant, state: "CONFLICTING" as const }))
        : availabilityRows[0]!.variants,
      universeEstablished: !conflict && availabilityRows.every((row) => row.universeEstablished),
      origin: mergeOrigin(availabilityRows.map((row) => row.origin)),
      acquiredAt: incompatibleAcquiredAt ? null : availabilityRows[0]!.acquiredAt,
    };
  }
  const facts: WeeklyPopularityFact[] = [];
  const seen = new Set<string>();
  for (const row of observed.length > 0 ? observed : cached) {
    for (const fact of row.payload.popularity ?? []) {
      if (!input.allowed.has(fact.scopeKey) || seen.has(fact.scopeKey)) continue;
      seen.add(fact.scopeKey);
      facts.push(fact);
    }
  }
  const rankingTimes = distinctValues(facts.map((fact) => fact.acquiredAt));
  const incompatibleRankingTime = overlappingScopes && rankingTimes.length > 1;
  let chosen: WeeklyPopularityFact | null = null;
  let ambiguousRanking = false;
  if (overlappingScopes && facts.length > 0 && !input.rankingCategoryKey) {
    ambiguousRanking = true;
  } else if (input.rankingCategoryKey) {
    chosen = facts.find((fact) => fact.scopeKey === input.rankingCategoryKey) ?? null;
  } else if (facts.length === 1) {
    chosen = facts[0]!;
  } else if (facts.length > 1) {
    ambiguousRanking = true;
  }
  const incompatibleOverlap =
    incompatibleAcquiredAt || incompatibleCoverage || incompatibleAvailability || incompatibleRankingTime || Boolean(colour?.conflict);
  if (incompatibleOverlap) {
    if (colour) {
      colour = { ...colour, conflict: true, complete: false };
    }
    if (availability) {
      availability = {
        ...availability,
        variants: availability.variants.map((variant) => ({ ...variant, state: "CONFLICTING" as const })),
        universeEstablished: false,
        acquiredAt: incompatibleAcquiredAt ? null : availability.acquiredAt,
      };
    }
    chosen = null;
    ambiguousRanking = ambiguousRanking || facts.length > 0;
  }
  const origin = mergeOrigin(rows.map((row) => originFromOutcome(row.observationOutcome)));
  const rankingSupport = ambiguousRanking || incompatibleOverlap ? "incomplete" : input.rankingSupport;
  const coverage = incompatibleOverlap
    ? "failed"
    : rows.every((row) => row.coverageStatus === "complete")
      ? "complete"
      : coverageFromStatus(rows.find((row) => row.coverageStatus !== "complete")?.coverageStatus ?? rows[0]!.coverageStatus);
  return {
    origin,
    colour,
    availability: cached.length > 0 && observed.length === 0 ? null : availability,
    ranking: rankingFromFact(
      ambiguousRanking || incompatibleOverlap ? null : chosen,
      rankingSupport,
      input.rankingRule,
      origin === "absent" ? "absent" : origin,
    ),
    price: priceFromWeekly(primary),
    acquiredAt: incompatibleAcquiredAt ? (acquiredTimes[0] ?? primary.acquiredAt) : primary.acquiredAt,
    lifecycleAbsence: missing.length > 0 && observed.length === 0 && cached.length === 0,
    ambiguousRanking,
    incompatibleOverlap,
    coverage,
  };
}

function v1Cycle(input: {
  id: string;
  observedAt: string;
  reused: boolean;
  colorPatternIds: readonly string[] | null;
  distinctVariationCount: number | null;
  priceAmount: string | null;
  authority: ColourIdentityAuthority;
  coverage: CoverageStatus;
  rankingSupport: RankingSupport;
  rankingRule: string | null;
}): CycleObservation {
  const identities = input.colorPatternIds?.filter((id) => id.trim().length > 0) ?? [];
  const origin: ObservationOrigin = input.reused ? "cached" : "observed";
  return {
    cycleId: `v1:${input.id}`,
    acquiredAt: input.observedAt,
    coverage: input.coverage,
    origin,
    colour:
      identities.length > 0 || input.distinctVariationCount != null
        ? {
            authority: identities.length > 0 ? input.authority : "unknown",
            identities,
            complete:
              input.coverage === "complete" &&
              identities.length > 0 &&
              (input.distinctVariationCount == null || input.distinctVariationCount === identities.length),
            conflict: false,
            origin,
            acquiredAt: input.observedAt,
          }
        : null,
    availability: null,
    ranking: rankingFromFact(null, input.rankingSupport, input.rankingRule, origin),
    price: {
      sellingPriceObserved: input.priceAmount != null && !input.reused,
      origin: input.reused ? "cached" : input.priceAmount != null ? "observed" : "absent",
      acquiredAt: input.observedAt,
    },
  };
}

function withheldInput(input: ScoreV2AdapterInput, familyIdentity: string, mixScope: boolean): ScoreV2EvaluationInput {
  return {
    assessmentCutoff: input.assessmentCutoff,
    evaluationTimestamp: input.evaluationTimestamp,
    scope: mixScope ? "public" : input.scope,
    organizationId: mixScope ? (input.organizationId ?? "mixed-scope") : input.organizationId,
    familyIdentity,
    lifecycleAbsence: false,
    cycles: [],
    previousReading: input.previousReading ?? null,
    l03Present: input.l03Present,
  };
}

export function adaptScoreV2Evidence(input: ScoreV2AdapterInput): ScoreV2AdapterResult {
  const reasons: ScoreV2AdapterReason[] = [];
  const source = getMonitorSource(input.registeredSourceId);
  const familyIdentity = scoreV2FamilyIdentity(input.registeredSourceId, input.familyId.trim());
  const authority = colourIdentityAuthorityForSource(input.registeredSourceId);
  const rankingSupport = rankingSupportForSource(input.registeredSourceId);
  const rankingRule = rankingRuleForSource(input.registeredSourceId);
  const expectedOrg = expectedOrganization(input.scope, input.organizationId);

  if (!source) reasons.push("SOURCE_UNKNOWN");
  if (!input.familyId.trim()) reasons.push("FAMILY_IDENTITY_REQUIRED");
  if (input.scope === "public" && input.organizationId) reasons.push("PUBLIC_PRIVATE_SCOPE_INVALID");
  if (input.scope === "private" && !input.organizationId) reasons.push("PUBLIC_PRIVATE_SCOPE_INVALID");

  const publicV1 = input.v1PublicObservations ?? [];
  const privateV1 = input.v1PrivateObservations ?? [];
  if (publicV1.length > 0 && privateV1.length > 0) reasons.push("MIXED_PUBLIC_PRIVATE_EVIDENCE");
  if (input.scope === "public" && privateV1.length > 0) reasons.push("MIXED_PUBLIC_PRIVATE_EVIDENCE");
  if (input.scope === "private" && publicV1.length > 0) reasons.push("MIXED_PUBLIC_PRIVATE_EVIDENCE");

  const weeklyOrgs = new Set(
    [...input.weeklyProducts, ...input.manifests].map((record) => weeklyRecordOrganization(record)),
  );
  if (weeklyOrgs.has(null) && [...weeklyOrgs].some((value) => value != null)) {
    reasons.push("MIXED_PUBLIC_PRIVATE_EVIDENCE");
  }
  if (input.scope === "public" && [...weeklyOrgs].some((value) => value != null)) {
    reasons.push("MIXED_PUBLIC_PRIVATE_EVIDENCE");
  }
  if (input.scope === "private" && [...weeklyOrgs].some((value) => value != null && value !== input.organizationId)) {
    reasons.push("ORGANIZATION_MISMATCH");
  }

  const cutoffMs = parseExplicitTimestamp(input.assessmentCutoff);
  const sealedAt = input.weeklyEvidence?.sealedAt ?? null;
  if (input.weeklyEvidence && (input.weeklyEvidence.version !== 1 || parseExplicitTimestamp(sealedAt) == null)) {
    reasons.push("WEEKLY_EVIDENCE_UNUSABLE");
  }
  if (sealedAt && cutoffMs != null) {
    const sealedMs = parseExplicitTimestamp(sealedAt);
    if (sealedMs != null && sealedMs > cutoffMs) reasons.push("CUTOFF_EXCLUDED_RECORD");
  }

  const allowed = selectedSet(input.selectedCategoryKeys);
  let excludedAfterCutoff = 0;
  const scopedProducts = input.weeklyProducts.filter((record) => {
    if (record.recordKind !== "product" || !validRecord(record)) return false;
    if (record.registeredSourceId !== input.registeredSourceId) return false;
    if (record.familyId !== input.familyId) return false;
    if (weeklyRecordOrganization(record) !== expectedOrg) return false;
    if (!record.categoryKeys.some((key) => allowed.has(key))) return false;
    if (!established(record, input.assessmentCutoff, sealedAt)) {
      excludedAfterCutoff += 1;
      reasons.push("CUTOFF_EXCLUDED_RECORD");
      return false;
    }
    if (record.acquiredAt) {
      const acquiredMs = parseExplicitTimestamp(record.acquiredAt);
      if (acquiredMs != null && cutoffMs != null && acquiredMs > cutoffMs) {
        excludedAfterCutoff += 1;
        reasons.push("CUTOFF_EXCLUDED_RECORD");
        return false;
      }
    }
    if (input.weeklyEvidence) {
      const named = input.weeklyEvidence.refs.some(
        (ref) =>
          ref.registeredSourceId === record.registeredSourceId &&
          ref.cycleKey === record.cycleKey &&
          record.categoryKeys.includes(ref.categoryKey) &&
          (ref.organizationId ?? null) === expectedOrg,
      );
      if (!named) return false;
    }
    return true;
  });

  const blocked =
    reasons.includes("SOURCE_UNKNOWN") ||
    reasons.includes("FAMILY_IDENTITY_REQUIRED") ||
    reasons.includes("PUBLIC_PRIVATE_SCOPE_INVALID") ||
    reasons.includes("MIXED_PUBLIC_PRIVATE_EVIDENCE") ||
    reasons.includes("ORGANIZATION_MISMATCH") ||
    reasons.includes("WEEKLY_EVIDENCE_UNUSABLE");

  const cycles: CycleObservation[] = [];
  const weeklyCyclesUsed: string[] = [];
  let overlappingCategoryRows = 0;
  let lifecycleAbsence = false;

  if (!blocked && scopedProducts.length > 0 && allowed.size > 0 && cutoffMs != null) {
    const keys = weeklyCycleKeys(input.assessmentCutoff);
    for (const cycleKey of [keys.earlier, keys.previous, keys.current]) {
      const rows = scopedProducts.filter((record) => record.cycleKey === cycleKey);
      if (rows.length === 0) continue;
      overlappingCategoryRows = Math.max(overlappingCategoryRows, rows.length);
      if (rows.length > 1) reasons.push("OVERLAPPING_CATEGORY_COLLAPSED");
      const manifestState = manifestsForCycle({
        manifests: input.manifests,
        registeredSourceId: input.registeredSourceId,
        cycleKey,
        allowed,
        expectedOrg,
        cutoff: input.assessmentCutoff,
        sealedAt,
        weeklyEvidence: input.weeklyEvidence ?? null,
      });
      excludedAfterCutoff += manifestState.excluded;
      if (manifestState.missing) reasons.push("MANIFEST_MISSING");
      if (manifestState.incomplete) reasons.push("MANIFEST_INCOMPLETE");
      const collapsed = collapseFamilyRows({
        rows,
        authority,
        rankingSupport,
        rankingRule,
        rankingCategoryKey: input.rankingCategoryKey ?? null,
        allowed,
      });
      if (collapsed.ambiguousRanking) reasons.push("RANKING_UNIVERSE_AMBIGUOUS");
      if (collapsed.incompatibleOverlap) reasons.push("OVERLAPPING_CATEGORY_INCOMPATIBLE");
      if (collapsed.lifecycleAbsence) lifecycleAbsence = true;
      if (!collapsed.acquiredAt) continue;
      weeklyCyclesUsed.push(cycleKey);
      cycles.push({
        cycleId: cycleKey,
        acquiredAt: collapsed.acquiredAt,
        coverage: manifestState.missing ? "missed" : manifestState.incomplete ? "partial" : collapsed.coverage,
        origin: collapsed.origin,
        colour: collapsed.colour,
        availability: collapsed.availability,
        ranking: collapsed.ranking,
        price: collapsed.price,
      });
    }
  }

  let v1Fallback = false;
  if (!blocked && cycles.length === 0) {
    reasons.push("WEEKLY_EVIDENCE_MISSING");
    const coverage = input.v1Coverage ?? "partial";
    if (input.scope === "public") {
      const match = publicV1.find((row) => {
        if (row.registeredSourceId !== input.registeredSourceId || row.familyId !== input.familyId) return false;
        const observedMs = parseExplicitTimestamp(row.observedAt);
        const createdMs = parseExplicitTimestamp(row.createdAt);
        return observedMs != null && createdMs != null && cutoffMs != null && observedMs <= cutoffMs && createdMs <= cutoffMs;
      });
      if (match) {
        v1Fallback = true;
        reasons.push("V1_FALLBACK_USED");
        cycles.push(
          v1Cycle({
            id: match.id,
            observedAt: match.observedAt,
            reused: false,
            colorPatternIds: match.colorPatternIds,
            distinctVariationCount: match.distinctVariationCount,
            priceAmount: match.priceAmount,
            authority,
            coverage,
            rankingSupport,
            rankingRule,
          }),
        );
      }
    } else {
      const match = privateV1.find((row) => {
        if (row.organizationId !== input.organizationId) return false;
        if (row.sourceId !== input.registeredSourceId || row.familyId !== input.familyId) return false;
        const observedMs = parseExplicitTimestamp(row.observedAt);
        const createdMs = parseExplicitTimestamp(row.createdAt);
        return observedMs != null && createdMs != null && cutoffMs != null && observedMs <= cutoffMs && createdMs <= cutoffMs;
      });
      if (match) {
        v1Fallback = true;
        reasons.push("V1_FALLBACK_USED");
        cycles.push(
          v1Cycle({
            id: match.id,
            observedAt: match.observedAt,
            reused: match.reused,
            colorPatternIds: match.payload.colorPatternIds,
            distinctVariationCount: match.payload.distinctVariationCount,
            priceAmount: match.payload.price.amount,
            authority,
            coverage,
            rankingSupport,
            rankingRule,
          }),
        );
      } else if (privateV1.some((row) => row.familyId === input.familyId && row.organizationId !== input.organizationId)) {
        reasons.push("ORGANIZATION_MISMATCH");
      }
    }
  }

  const mixScope =
    reasons.includes("PUBLIC_PRIVATE_SCOPE_INVALID") || reasons.includes("MIXED_PUBLIC_PRIVATE_EVIDENCE");
  const evaluationInput = blocked || reasons.includes("ORGANIZATION_MISMATCH")
    ? withheldInput(input, familyIdentity, mixScope || reasons.includes("ORGANIZATION_MISMATCH"))
    : {
        assessmentCutoff: input.assessmentCutoff,
        evaluationTimestamp: input.evaluationTimestamp,
        scope: input.scope,
        organizationId: input.organizationId,
        familyIdentity,
        lifecycleAbsence,
        cycles,
        previousReading: input.previousReading ?? null,
        l03Present: input.l03Present,
      };

  return {
    input: evaluationInput,
    diagnostics: {
      adapterRevision: SCORE_V2_ADAPTER_REVISION,
      familyIdentity,
      registeredSourceId: input.registeredSourceId,
      adapter: source?.adapter ?? null,
      colourIdentityAuthority: authority,
      rankingSupport,
      rankingRule,
      weeklyCyclesUsed,
      v1Fallback,
      overlappingCategoryRows,
      excludedAfterCutoff,
      reasons: uniqueReasons(reasons),
    },
  };
}

export function evaluateLocalScoreV2(input: ScoreV2AdapterInput): ScoreV2LocalEvaluation {
  const adapted = adaptScoreV2Evidence(input);
  return {
    adapter: adapted.diagnostics,
    evaluation: evaluateScoreV2(adapted.input),
  };
}
