/**
 * Batch Score V2 evaluation for the customer intelligence read path.
 * Uses already retrieved weekly groups, manifests, and observations.
 * No I/O. No per-product persistence. No global numerical ranking.
 */

import {
  SCORE_V2_CUSTOMER_READ_REVISION,
  type CustomerScoreV2Reading,
} from "@/lib/monitor/scoreV2Result";
import type {
  MonitorObservation,
  SharedPublicObservation,
  WeeklyEvidenceProvenance,
} from "@/services/monitor/monitorTypes";
import { weeklyReadOrganization } from "@/services/monitor/wsi/browserSfraCapabilities";
import type { WeeklyCycleGroup } from "@/services/monitor/wsi/commercialProjection";
import type {
  WeeklyManifestRecord,
  WeeklyProductRecord,
} from "@/services/monitor/wsi/weeklyIndicator";
import {
  SCORE_V2_ADAPTER_REVISION,
  evaluateLocalScoreV2,
} from "@/services/monitor/scoreV2/adapter";
import {
  SCORE_V2_METHODOLOGY_ID,
  SCORE_V2_METHODOLOGY_REVISION,
  SCORE_V2_METHODOLOGY_VERSION,
} from "@/services/monitor/scoreV2/types";

export type ScoreV2CustomerFamilyRef = {
  sourceId: string;
  familyId: string;
};

export type ScoreV2CustomerReadInput = {
  assessmentCutoff: string;
  evaluationTimestamp: string;
  organizationId: string;
  groups: readonly WeeklyCycleGroup[];
  manifests: readonly WeeklyManifestRecord[];
  weeklyEvidence: WeeklyEvidenceProvenance | null;
  observations: readonly MonitorObservation[];
  families: readonly ScoreV2CustomerFamilyRef[];
  unestablishedSourceIds?: readonly string[];
};

function familyKey(sourceId: string, familyId: string): string {
  return `${sourceId}\u0000${familyId}`;
}

function weeklyProductsFromGroup(group: WeeklyCycleGroup, familyId: string): WeeklyProductRecord[] {
  return [...group.earlier, ...group.previous, ...group.current].filter(
    (record): record is WeeklyProductRecord =>
      record.recordKind === "product" && record.familyId === familyId,
  );
}

function publicObservationFromJob(observation: MonitorObservation): SharedPublicObservation {
  return {
    id: observation.publicObservationId || observation.id,
    sourceId: observation.sharedSourceId,
    registeredSourceId: observation.sourceId,
    familyId: observation.familyId,
    adapterId: observation.adapterId,
    adapterVersion: observation.adapterVersion,
    schemaVersion: observation.schemaVersion,
    productName: observation.payload.productName,
    canonicalUrl: observation.productUrl,
    priceAmount: observation.payload.price.amount,
    currency: observation.payload.price.currency,
    colorPatternIds: observation.payload.colorPatternIds,
    colorPatternNames: observation.payload.colorPatternNames,
    distinctVariationCount: observation.payload.distinctVariationCount,
    sizes: observation.payload.sizes,
    lengths: observation.payload.lengths,
    imageUrl: observation.payload.imageUrl,
    categoryName: observation.payload.category,
    observedAt: observation.observedAt,
    provenance: {
      version: 1,
      adapterId: observation.adapterId,
      adapterVersion: observation.adapterVersion,
      schemaVersion: observation.schemaVersion,
      categoryIds: observation.categoryIds ?? [],
    },
    contentKey: observation.contentKey,
    createdAt: observation.createdAt,
  };
}

function withheldCustomerReading(input: {
  assessmentCutoff: string;
  evaluationTimestamp: string;
  sourceId: string;
  familyId: string;
  scope: "public" | "private";
  adapterReasons?: string[];
}): CustomerScoreV2Reading {
  return {
    interpretationRevision: SCORE_V2_CUSTOMER_READ_REVISION,
    methodologyId: SCORE_V2_METHODOLOGY_ID,
    methodologyVersion: SCORE_V2_METHODOLOGY_VERSION,
    methodologyRevision: SCORE_V2_METHODOLOGY_REVISION,
    adapterRevision: SCORE_V2_ADAPTER_REVISION,
    assessmentCutoff: input.assessmentCutoff,
    evaluationTimestamp: input.evaluationTimestamp,
    familyIdentity: `${input.sourceId}:${input.familyId}`,
    scope: input.scope,
    scoreType: null,
    profileId: null,
    interpretation: "none",
    withheld: true,
    withholdingReasons: ["NO_ELIGIBLE_PROFILE"],
    adapterReasons: input.adapterReasons ?? ["WEEKLY_EVIDENCE_MISSING"],
    published: null,
    familyEligibility: {
      A01: { eligible: false, reasons: ["NO_ELIGIBLE_PROFILE"] },
      B01: { eligible: false, reasons: ["NO_ELIGIBLE_PROFILE"] },
      C08: { eligible: false, reasons: ["NO_ELIGIBLE_PROFILE"] },
      C04: { eligible: false, reasons: ["NO_ELIGIBLE_PROFILE"] },
      B02B03: { eligible: false, reasons: ["NO_ELIGIBLE_PROFILE"] },
      A02: { eligible: false, reasons: ["NO_ELIGIBLE_PROFILE"] },
      persistence: { eligible: false, reasons: ["NO_ELIGIBLE_PROFILE"] },
    },
    familyScores: { S_A: null, S_B: null, S_C: null, S_D: null },
    contributingFamilies: [],
    components: [],
    qualifiers: [],
    evidenceQuality: {
      assessmentCutoff: input.assessmentCutoff,
      assessmentTimestamp: null,
      profile: null,
      profileBand: null,
      coverage: 0,
      factors: null,
      eligibleCoverageMembers: [],
      ineligibleCoverageMembers: ["A01", "B01", "C08", "D01"],
      selectedProfileId: null,
    },
    coverage: {
      evidenceQualityCoverage: 0,
      weeklyCyclesUsed: [],
      v1Fallback: false,
      overlappingCategoryRows: 0,
      excludedAfterCutoff: 0,
    },
    historicalDepth: "none",
    currentFreshness: {
      evaluationTimestamp: input.evaluationTimestamp,
      latestAcquiredAt: null,
      ageDays: null,
      freshness: null,
    },
    fingerprint: "none",
    v1Fallback: false,
    globalNumericalRanking: null,
    qualifiedAvailabilityMovement: null,
  };
}

function availabilityMovementCounts(
  eligible: boolean,
  transitions: readonly { kind: string }[],
): CustomerScoreV2Reading["qualifiedAvailabilityMovement"] {
  if (!eligible) return null;
  return {
    lossCount: transitions.filter((item) => item.kind === "loss").length,
    recoveryCount: transitions.filter((item) => item.kind === "recovery").length,
  };
}

export function customerScoreV2Reading(input: {
  assessmentCutoff: string;
  evaluationTimestamp: string;
  organizationId: string;
  sourceId: string;
  familyId: string;
  selectedCategoryKeys: readonly string[];
  weeklyEvidence: WeeklyEvidenceProvenance | null;
  manifests: readonly WeeklyManifestRecord[];
  weeklyProducts: readonly WeeklyProductRecord[];
  observations: readonly MonitorObservation[];
}): CustomerScoreV2Reading {
  const organizationScope = weeklyReadOrganization(input.sourceId, input.organizationId);
  const scope = organizationScope ? "private" : "public";
  const familyObservations = input.observations.filter(
    (observation) =>
      observation.sourceId === input.sourceId &&
      observation.familyId === input.familyId &&
      observation.organizationId === input.organizationId,
  );
  const evaluated = evaluateLocalScoreV2({
    assessmentCutoff: input.assessmentCutoff,
    evaluationTimestamp: input.evaluationTimestamp,
    registeredSourceId: input.sourceId,
    familyId: input.familyId,
    scope,
    organizationId: scope === "private" ? input.organizationId : null,
    selectedCategoryKeys: input.selectedCategoryKeys,
    rankingCategoryKey: input.selectedCategoryKeys.length === 1 ? input.selectedCategoryKeys[0] : null,
    weeklyEvidence: input.weeklyEvidence,
    manifests: input.manifests.filter((manifest) => manifest.registeredSourceId === input.sourceId),
    weeklyProducts: input.weeklyProducts,
    v1PublicObservations:
      scope === "public" ? familyObservations.map(publicObservationFromJob) : undefined,
    v1PrivateObservations: scope === "private" ? familyObservations : undefined,
  });
  const published = evaluated.evaluation.published;
  const contributingFamilies = [
    ...new Set(evaluated.evaluation.components.map((component) => component.family)),
  ];
  return {
    interpretationRevision: SCORE_V2_CUSTOMER_READ_REVISION,
    methodologyId: SCORE_V2_METHODOLOGY_ID,
    methodologyVersion: SCORE_V2_METHODOLOGY_VERSION,
    methodologyRevision: SCORE_V2_METHODOLOGY_REVISION,
    adapterRevision: evaluated.adapter.adapterRevision,
    assessmentCutoff: input.assessmentCutoff,
    evaluationTimestamp: input.evaluationTimestamp,
    familyIdentity: evaluated.adapter.familyIdentity,
    scope,
    scoreType: published?.scoreType ?? evaluated.evaluation.fingerprint.scoreType,
    profileId: published?.profileId ?? evaluated.evaluation.selectedProfileId,
    interpretation: published?.interpretation ?? "none",
    withheld: evaluated.evaluation.withheld,
    withholdingReasons: evaluated.evaluation.withholdingReasons,
    adapterReasons: evaluated.adapter.reasons,
    published: published
      ? {
          scoreType: published.scoreType,
          profileId: published.profileId,
          interpretation: published.interpretation,
          customerLabel: published.customerLabel,
          rawScore: published.rawScore,
          displayedScore: published.displayedScore,
          scale: published.scale,
          band: published.band,
        }
      : null,
    familyEligibility: evaluated.evaluation.familyEligibility,
    familyScores: evaluated.evaluation.familyScores,
    contributingFamilies,
    components: evaluated.evaluation.components,
    qualifiers: evaluated.evaluation.qualifiers,
    evidenceQuality: evaluated.evaluation.evidenceQuality,
    coverage: {
      evidenceQualityCoverage: evaluated.evaluation.evidenceQuality.coverage,
      weeklyCyclesUsed: evaluated.adapter.weeklyCyclesUsed,
      v1Fallback: evaluated.adapter.v1Fallback,
      overlappingCategoryRows: evaluated.adapter.overlappingCategoryRows,
      excludedAfterCutoff: evaluated.adapter.excludedAfterCutoff,
    },
    historicalDepth: evaluated.evaluation.historicalDepth,
    currentFreshness: evaluated.evaluation.currentFreshness,
    fingerprint: evaluated.evaluation.fingerprint.canonical,
    v1Fallback: evaluated.adapter.v1Fallback,
    globalNumericalRanking: null,
    qualifiedAvailabilityMovement: availabilityMovementCounts(
      evaluated.evaluation.familyEligibility.B02B03.eligible,
      evaluated.evaluation.descriptiveAvailabilityTransitions,
    ),
  };
}

export function evaluateCustomerScoreV2Batch(
  input: ScoreV2CustomerReadInput,
): Map<string, CustomerScoreV2Reading> {
  const readings = new Map<string, CustomerScoreV2Reading>();
  const groupsBySource = new Map(input.groups.map((group) => [group.registeredSourceId, group]));
  const unestablished = new Set(input.unestablishedSourceIds ?? []);
  const seen = new Set<string>();
  for (const family of input.families) {
    const key = familyKey(family.sourceId, family.familyId);
    if (seen.has(key)) continue;
    seen.add(key);
    const group = groupsBySource.get(family.sourceId);
    const organizationScope = weeklyReadOrganization(family.sourceId, input.organizationId);
    const scope = organizationScope ? "private" : "public";
    if (unestablished.has(family.sourceId)) {
      readings.set(
        key,
        withheldCustomerReading({
          assessmentCutoff: input.assessmentCutoff,
          evaluationTimestamp: input.evaluationTimestamp,
          sourceId: family.sourceId,
          familyId: family.familyId,
          scope,
          adapterReasons: ["WHOLE_CATALOG_SCOPE_UNESTABLISHED"],
        }),
      );
      continue;
    }
    if (!family.familyId.trim()) {
      readings.set(
        key,
        withheldCustomerReading({
          assessmentCutoff: input.assessmentCutoff,
          evaluationTimestamp: input.evaluationTimestamp,
          sourceId: family.sourceId,
          familyId: family.familyId,
          scope,
        }),
      );
      continue;
    }
    readings.set(
      key,
      customerScoreV2Reading({
        assessmentCutoff: input.assessmentCutoff,
        evaluationTimestamp: input.evaluationTimestamp,
        organizationId: input.organizationId,
        sourceId: family.sourceId,
        familyId: family.familyId,
        selectedCategoryKeys: group?.allowedCategoryKeys ?? [],
        weeklyEvidence:
          input.weeklyEvidence &&
          input.weeklyEvidence.refs.some((ref) => ref.registeredSourceId === family.sourceId)
            ? input.weeklyEvidence
            : null,
        manifests: input.manifests,
        weeklyProducts: group ? weeklyProductsFromGroup(group, family.familyId) : [],
        observations: input.observations,
      }),
    );
  }
  return readings;
}

export function customerScoreV2FamilyKey(sourceId: string, familyId: string): string {
  return familyKey(sourceId, familyId);
}
