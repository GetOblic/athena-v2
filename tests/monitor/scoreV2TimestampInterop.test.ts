/**
 * Score V2 weekly timestamp interoperability.
 * Equivalent ISO representations of the same instant must remain usable.
 * Genuine differences, invalid timestamps, and historical cutoffs stay enforced.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  adaptScoreV2Evidence,
  evaluateLocalScoreV2,
} from "../../services/monitor/scoreV2/adapter";
import {
  parseExplicitInstant,
  sameExplicitInstant,
} from "../../services/monitor/scoreV2/time";
import {
  assertWeeklyRecord,
  type WeeklyProductRecord,
} from "../../services/monitor/wsi/weeklyIndicator";
import {
  CUTOFF,
  EVAL_NOW,
  ORG_A,
  ORG_B,
  T1,
  TOSCANE_CATEGORY,
  TOSCANE_ROBES,
  W50,
  W51,
  adapterInput,
  cachedProduct,
  colourCardRank,
  manifest,
  observedProduct,
  variants,
  weeklyEvidence,
} from "./scoreV2AdapterFixtures";

const TOSCANE_URL = "https://www.toscane-boutique.fr/fr/pantalons/toscane/tregging-uni-p-9330-coul-12.htm";
const PRODUCTION_PAYLOAD_AT = "2026-12-10T15:17:11.390Z";
const PRODUCTION_COLUMN_AT = "2026-12-10T15:17:11.39+00:00";
const PRODUCTION_CUTOFF = "2026-12-10T16:00:00.000Z";
const PRODUCTION_EVAL = "2026-12-10T18:00:00.000Z";

function toscaneProduct(acquiredAt: string, n = 1): WeeklyProductRecord {
  return observedProduct({
    n,
    registeredSourceId: "toscane",
    familyId: "9330",
    canonicalUrl: TOSCANE_URL,
    cycleKey: W51,
    acquiredAt,
    categoryKey: TOSCANE_CATEGORY,
    colorIds: ["12", "2", "8", "4"],
    variants: variants(8, 0, undefined, ["12", "2", "8", "4"]),
    popularity: [colourCardRank(TOSCANE_CATEGORY, 12, 80, acquiredAt)],
  });
}

function persistedMapping(
  record: WeeklyProductRecord,
  columnAcquiredAt: string,
  payloadAcquiredAt = record.payload.acquiredAt,
): WeeklyProductRecord {
  return {
    ...record,
    acquiredAt: columnAcquiredAt,
    createdAt: columnAcquiredAt,
    updatedAt: columnAcquiredAt,
    finalizedAt: columnAcquiredAt,
    payload: {
      ...record.payload,
      acquiredAt: payloadAcquiredAt,
      colors: record.payload.colors
        ? { ...record.payload.colors, acquiredAt: payloadAcquiredAt ?? record.payload.colors.acquiredAt }
        : record.payload.colors,
      price: record.payload.price
        ? { ...record.payload.price, acquiredAt: payloadAcquiredAt }
        : record.payload.price,
      popularity: record.payload.popularity
        ? record.payload.popularity.map((fact) => ({ ...fact, acquiredAt: payloadAcquiredAt ?? fact.acquiredAt }))
        : record.payload.popularity,
    },
  };
}

function currentManifest(acquiredAt: string, categoryKey = TOSCANE_CATEGORY, n = 2, cycleKey = W51) {
  return manifest({
    n,
    registeredSourceId: "toscane",
    cycleKey,
    categoryKey,
    acquiredAt,
  });
}

describe("Score V2 explicit timestamp interoperability", () => {
  it("treats Z and +00:00 as the same instant", () => {
    assert.equal(sameExplicitInstant("2026-12-14T08:00:00.000Z", "2026-12-14T08:00:00.000+00:00"), true);
    assert.equal(sameExplicitInstant("2026-12-10T15:17:11.390Z", "2026-12-10T15:17:11.39+00:00"), true);
  });

  it("treats equivalent offset representations of the same instant as equal", () => {
    assert.equal(sameExplicitInstant("2026-12-14T08:00:00.000Z", "2026-12-14T09:00:00.000+01:00"), true);
    assert.equal(sameExplicitInstant("2026-12-14T08:00:00.000+00:00", "2026-12-14T03:00:00.000-05:00"), true);
  });

  it("keeps genuinely different timestamps distinct, including sub-millisecond precision", () => {
    assert.equal(sameExplicitInstant("2026-12-14T08:00:00.000Z", "2026-12-14T08:00:00.001Z"), false);
    assert.equal(sameExplicitInstant("2026-12-14T08:00:00.390Z", "2026-12-14T08:00:00.3901Z"), false);
    assert.equal(sameExplicitInstant("2026-12-14T08:00:00.000Z", "2026-12-14T08:00:01.000+00:00"), false);
  });

  it("rejects invalid timestamps", () => {
    for (const value of [
      "",
      "not-a-timestamp",
      "2026-12-14T08:00:00.000",
      "2026-12-14 08:00:00Z",
      "2026-13-01T00:00:00.000Z",
      "2026-02-30T00:00:00.000Z",
      "2026-12-14T24:00:00.000Z",
    ]) {
      assert.equal(parseExplicitInstant(value), null, value);
      assert.equal(sameExplicitInstant(value, "2026-12-14T08:00:00.000Z"), false, value);
    }
  });
});

describe("Score V2 adapter weekly timestamp mapping", () => {
  it("accepts persisted Z payload timestamps against +00:00 column timestamps", () => {
    const acquired = toscaneProduct(T1);
    const mapped = persistedMapping(acquired, "2026-12-14T08:00:00.000+00:00");
    assert.throws(() => assertWeeklyRecord(mapped));
    const currentManifestRow = currentManifest(T1);
    const adapted = adaptScoreV2Evidence(
      adapterInput({
        manifests: [currentManifestRow],
        weeklyProducts: [mapped],
        weeklyEvidence: weeklyEvidence({ sealedAt: CUTOFF, manifests: [currentManifestRow] }),
      }),
    );
    assert.equal(adapted.diagnostics.reasons.includes("WEEKLY_EVIDENCE_MISSING"), false);
    assert.equal(adapted.input.cycles.length, 1);
    assert.equal(adapted.input.cycles[0]?.acquiredAt, "2026-12-14T08:00:00.000+00:00");
    const result = evaluateLocalScoreV2(
      adapterInput({
        manifests: [currentManifestRow],
        weeklyProducts: [mapped],
        weeklyEvidence: weeklyEvidence({ sealedAt: CUTOFF, manifests: [currentManifestRow] }),
      }),
    );
    assert.equal(result.evaluation.published?.profileId, "CSS-SNAP-AB-v1");
    assert.equal(result.evaluation.currentFreshness.latestAcquiredAt, "2026-12-14T08:00:00.000+00:00");
  });

  it("accepts equivalent offset representations of the same acquisition instant", () => {
    const acquired = toscaneProduct(T1);
    const mapped = persistedMapping(acquired, "2026-12-14T09:00:00.000+01:00");
    const currentManifestRow = currentManifest(T1);
    const result = evaluateLocalScoreV2(
      adapterInput({
        manifests: [currentManifestRow],
        weeklyProducts: [mapped],
      }),
    );
    assert.equal(result.adapter.reasons.includes("WEEKLY_EVIDENCE_MISSING"), false);
    assert.equal(result.evaluation.published?.profileId, "CSS-SNAP-AB-v1");
  });

  it("still rejects genuinely different column and payload timestamps", () => {
    const acquired = toscaneProduct(T1);
    const mapped = persistedMapping(acquired, "2026-12-14T08:00:00.001+00:00", T1);
    const currentManifestRow = currentManifest(T1);
    const adapted = adaptScoreV2Evidence(
      adapterInput({
        manifests: [currentManifestRow],
        weeklyProducts: [mapped],
      }),
    );
    assert.equal(adapted.input.cycles.length, 0);
    assert.equal(adapted.diagnostics.reasons.includes("WEEKLY_EVIDENCE_MISSING"), true);
  });

  it("still rejects invalid weekly timestamps", () => {
    const acquired = toscaneProduct(T1);
    const mapped = persistedMapping(acquired, "not-a-timestamp", "not-a-timestamp");
    const currentManifestRow = currentManifest(T1);
    const adapted = adaptScoreV2Evidence(
      adapterInput({
        manifests: [currentManifestRow],
        weeklyProducts: [mapped],
      }),
    );
    assert.equal(adapted.input.cycles.length, 0);
    assert.equal(adapted.diagnostics.reasons.includes("WEEKLY_EVIDENCE_MISSING"), true);
  });

  it("preserves trailing-zero fractional precision from the production Toscane mapping", () => {
    const acquired = observedProduct({
      n: 70,
      registeredSourceId: "toscane",
      familyId: "9330",
      canonicalUrl: TOSCANE_URL,
      cycleKey: W50,
      acquiredAt: PRODUCTION_PAYLOAD_AT,
      categoryKey: TOSCANE_CATEGORY,
      colorIds: ["12", "2", "8", "4"],
      variants: variants(8, 0, undefined, ["12", "2", "8", "4"]),
      popularity: [colourCardRank(TOSCANE_CATEGORY, 12, 80, PRODUCTION_PAYLOAD_AT)],
    });
    const mapped = persistedMapping(acquired, PRODUCTION_COLUMN_AT, PRODUCTION_PAYLOAD_AT);
    assert.equal(mapped.acquiredAt, PRODUCTION_COLUMN_AT);
    assert.equal(mapped.payload.acquiredAt, PRODUCTION_PAYLOAD_AT);
    assert.throws(() => assertWeeklyRecord(mapped));
    const currentManifestRow = currentManifest(PRODUCTION_PAYLOAD_AT, TOSCANE_CATEGORY, 71, W50);
    const adapted = adaptScoreV2Evidence(
      adapterInput({
        assessmentCutoff: PRODUCTION_CUTOFF,
        evaluationTimestamp: PRODUCTION_EVAL,
        manifests: [currentManifestRow],
        weeklyProducts: [mapped],
        weeklyEvidence: weeklyEvidence({ sealedAt: PRODUCTION_CUTOFF, manifests: [currentManifestRow] }),
      }),
    );
    assert.equal(adapted.diagnostics.reasons.includes("WEEKLY_EVIDENCE_MISSING"), false);
    assert.equal(adapted.input.cycles[0]?.acquiredAt, PRODUCTION_COLUMN_AT);
    const result = evaluateLocalScoreV2(
      adapterInput({
        assessmentCutoff: PRODUCTION_CUTOFF,
        evaluationTimestamp: PRODUCTION_EVAL,
        manifests: [currentManifestRow],
        weeklyProducts: [mapped],
        weeklyEvidence: weeklyEvidence({ sealedAt: PRODUCTION_CUTOFF, manifests: [currentManifestRow] }),
      }),
    );
    assert.equal(result.evaluation.published?.profileId, "CSS-SNAP-AB-v1");
    assert.equal(result.evaluation.currentFreshness.latestAcquiredAt, PRODUCTION_COLUMN_AT);
  });

  it("does not treat extra fractional digits as equivalent", () => {
    const acquired = toscaneProduct("2026-12-14T08:00:00.390Z");
    const mapped = persistedMapping(acquired, "2026-12-14T08:00:00.3901+00:00", "2026-12-14T08:00:00.390Z");
    const adapted = adaptScoreV2Evidence(
      adapterInput({
        manifests: [currentManifest(T1)],
        weeklyProducts: [mapped],
      }),
    );
    assert.equal(adapted.input.cycles.length, 0);
    assert.equal(adapted.diagnostics.reasons.includes("WEEKLY_EVIDENCE_MISSING"), true);
  });

  it("keeps historical execution cutoff exclusion for equivalent timestamp representations", () => {
    const acquired = toscaneProduct(T1);
    const mapped = persistedMapping(acquired, "2026-12-14T08:00:00.000+00:00");
    const currentManifestRow = currentManifest(T1);
    const adapted = adaptScoreV2Evidence(
      adapterInput({
        assessmentCutoff: "2026-12-14T07:59:59.999Z",
        evaluationTimestamp: EVAL_NOW,
        manifests: [currentManifestRow],
        weeklyProducts: [mapped],
      }),
    );
    assert.equal(adapted.input.cycles.length, 0);
    assert.equal(adapted.diagnostics.excludedAfterCutoff > 0, true);
    assert.equal(adapted.diagnostics.reasons.includes("CUTOFF_EXCLUDED_RECORD"), true);
  });

  it("accepts cached weekly rows whose mapped timestamps represent the same instant", () => {
    const cached = cachedProduct({
      n: 30,
      registeredSourceId: "toscane",
      familyId: "9330",
      canonicalUrl: TOSCANE_URL,
      cycleKey: W51,
      observedAt: T1,
      reusedAt: CUTOFF,
      categoryKey: TOSCANE_CATEGORY,
      colorIds: ["12", "2", "8", "4"],
    });
    const mapped = persistedMapping(cached, "2026-12-14T08:00:00.000+00:00");
    const adapted = adaptScoreV2Evidence(
      adapterInput({
        manifests: [currentManifest(T1)],
        weeklyProducts: [mapped],
      }),
    );
    assert.equal(adapted.input.cycles[0]?.origin, "cached");
    assert.equal(adapted.input.cycles[0]?.acquiredAt, "2026-12-14T08:00:00.000+00:00");
  });

  it("does not collapse overlapping category rows when acquisition instants actually differ", () => {
    const pants = persistedMapping(toscaneProduct(T1, 40), "2026-12-14T08:00:00.000+00:00");
    const robes = observedProduct({
      n: 41,
      registeredSourceId: "toscane",
      familyId: "9330",
      canonicalUrl: TOSCANE_URL,
      cycleKey: W51,
      acquiredAt: "2026-12-14T09:30:00.000Z",
      categoryKey: TOSCANE_ROBES,
      colorIds: ["12", "2", "8", "4"],
      variants: variants(8, 0, undefined, ["12", "2", "8", "4"]),
      popularity: [colourCardRank(TOSCANE_ROBES, 8, 40, "2026-12-14T09:30:00.000Z")],
    });
    const result = evaluateLocalScoreV2(
      adapterInput({
        assessmentCutoff: "2026-12-14T12:00:00.000Z",
        evaluationTimestamp: "2026-12-14T13:00:00.000Z",
        selectedCategoryKeys: [TOSCANE_CATEGORY, TOSCANE_ROBES],
        rankingCategoryKey: TOSCANE_CATEGORY,
        manifests: [
          currentManifest(T1, TOSCANE_CATEGORY, 42),
          currentManifest(T1, TOSCANE_ROBES, 43),
        ],
        weeklyProducts: [pants, robes],
      }),
    );
    assert.equal(result.adapter.reasons.includes("OVERLAPPING_CATEGORY_INCOMPATIBLE"), true);
    assert.equal(result.evaluation.published, null);
  });

  it("collapses overlapping category rows whose timestamps differ only by representation", () => {
    const pants = persistedMapping(toscaneProduct(T1, 50), "2026-12-14T08:00:00.000+00:00");
    const robes = persistedMapping(
      observedProduct({
        n: 51,
        registeredSourceId: "toscane",
        familyId: "9330",
        canonicalUrl: TOSCANE_URL,
        cycleKey: W51,
        acquiredAt: T1,
        categoryKey: TOSCANE_ROBES,
        colorIds: ["12", "2", "8", "4"],
        variants: variants(8, 0, undefined, ["12", "2", "8", "4"]),
        popularity: [colourCardRank(TOSCANE_ROBES, 8, 40, T1)],
      }),
      "2026-12-14T08:00:00.000+00:00",
    );
    const adapted = adaptScoreV2Evidence(
      adapterInput({
        selectedCategoryKeys: [TOSCANE_CATEGORY, TOSCANE_ROBES],
        rankingCategoryKey: TOSCANE_CATEGORY,
        manifests: [
          currentManifest(T1, TOSCANE_CATEGORY, 52),
          currentManifest(T1, TOSCANE_ROBES, 53),
        ],
        weeklyProducts: [pants, robes],
      }),
    );
    assert.equal(adapted.diagnostics.reasons.includes("OVERLAPPING_CATEGORY_COLLAPSED"), true);
    assert.equal(adapted.diagnostics.reasons.includes("OVERLAPPING_CATEGORY_INCOMPATIBLE"), false);
    assert.equal(adapted.input.cycles.length, 1);
  });

  it("keeps public and private weekly evidence isolated after timestamp alignment", () => {
    const privateRow = persistedMapping(
      observedProduct({
        n: 60,
        registeredSourceId: "toscane",
        familyId: "9330",
        canonicalUrl: TOSCANE_URL,
        cycleKey: W51,
        acquiredAt: T1,
        categoryKey: TOSCANE_CATEGORY,
        colorIds: ["12", "2", "8", "4"],
        variants: variants(8, 0, undefined, ["12", "2", "8", "4"]),
        popularity: [colourCardRank(TOSCANE_CATEGORY, 12, 80, T1)],
        organizationId: ORG_A,
      }),
      "2026-12-14T08:00:00.000+00:00",
    );
    const publicRead = adaptScoreV2Evidence(
      adapterInput({
        scope: "public",
        organizationId: null,
        manifests: [currentManifest(T1)],
        weeklyProducts: [privateRow],
      }),
    );
    assert.equal(publicRead.diagnostics.reasons.includes("MIXED_PUBLIC_PRIVATE_EVIDENCE"), true);
    assert.equal(publicRead.input.cycles.length, 0);

    const otherOrg = adaptScoreV2Evidence(
      adapterInput({
        scope: "private",
        organizationId: ORG_B,
        manifests: [
          manifest({
            n: 61,
            registeredSourceId: "toscane",
            cycleKey: W51,
            categoryKey: TOSCANE_CATEGORY,
            acquiredAt: T1,
            organizationId: ORG_B,
          }),
        ],
        weeklyProducts: [privateRow],
      }),
    );
    assert.equal(otherOrg.diagnostics.reasons.includes("ORGANIZATION_MISMATCH"), true);
    assert.equal(otherOrg.input.cycles.length, 0);
  });
});
