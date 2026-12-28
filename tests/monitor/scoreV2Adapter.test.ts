/**
 * Score V2 local evidence adapter tests.
 * Fixtures follow existing weekly and V1 contracts.
 * Product-level numbers are synthetic and are not Pamela Scott production observations.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { bestsellerScoreForDistinctColorPatternCount } from "../../services/monitor/bestsellerScoreContract";
import {
  SCORE_V2_ADAPTER_REVISION,
  adaptScoreV2Evidence,
  colourIdentityAuthorityForSource,
  evaluateLocalScoreV2,
  rankingRuleForSource,
  rankingSupportForSource,
} from "../../services/monitor/scoreV2/adapter";
import { sfraCoverageSemantics } from "../../services/monitor/sfraColorRecovery";
import { weeklyAcquisitionGate } from "../../services/monitor/wsi/weeklyAcquisitionGate";
import { weeklyRecordEstablishedBy } from "../../services/monitor/wsi/commercialProjection";
import {
  BREAL_CATEGORY,
  BONOBO_CATEGORY,
  ARMAND_ROBES,
  CARRAIG_DRESSES,
  CUTOFF,
  EVAL_NOW,
  ICLOTHING_DRESSES,
  MANDS_DRESSES,
  MCELHINNEYS_DRESSES,
  ORG_A,
  ORG_B,
  SHOPIFY_DRESSES,
  T0,
  T1,
  TOSCANE_CATEGORY,
  TOSCANE_ROBES,
  VTEX_DRESSES,
  W50,
  W51,
  adapterInput,
  cachedProduct,
  colourCardRank,
  manifest,
  observedProduct,
  privateV1,
  productCardRank,
  publicV1,
  variants,
  weeklyEvidence,
} from "./scoreV2AdapterFixtures";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");

function toscaneWeek(input: {
  n: number;
  cycleKey: string;
  acquiredAt: string;
  familyId?: string;
  categoryKey?: string;
  colorIds?: string[];
  variantCount?: number;
  unavailable?: number;
  variantState?: "UNKNOWN" | "CONFLICTING";
  popularity?: ReturnType<typeof colourCardRank>[];
  coverageStatus?: "complete" | "partial" | "failed";
}) {
  const categoryKey = input.categoryKey ?? TOSCANE_CATEGORY;
  return observedProduct({
    n: input.n,
    registeredSourceId: "toscane",
    familyId: input.familyId ?? "9330",
    canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/tregging-uni-p-9330-coul-12.htm",
    cycleKey: input.cycleKey,
    acquiredAt: input.acquiredAt,
    categoryKey,
    colorIds: input.colorIds ?? ["12", "2", "8", "4"],
    variants: variants(
      input.variantCount ?? 8,
      input.unavailable ?? 0,
      input.variantState,
      input.colorIds ?? ["12", "2", "8", "4"],
    ),
    popularity: input.popularity ?? [colourCardRank(categoryKey, 12, 80, input.acquiredAt)],
    coverageStatus: input.coverageStatus,
  });
}

describe("Score V2 adapter contract mapping", () => {
  it("maps a complete current Toscane weekly observation onto snapshot offer evidence", () => {
    const product = toscaneWeek({ n: 1, cycleKey: W51, acquiredAt: T1 });
    const currentManifest = manifest({
      n: 2,
      registeredSourceId: "toscane",
      cycleKey: W51,
      categoryKey: TOSCANE_CATEGORY,
      acquiredAt: T1,
    });
    const result = evaluateLocalScoreV2(
      adapterInput({
        manifests: [currentManifest],
        weeklyProducts: [product],
        weeklyEvidence: weeklyEvidence({ sealedAt: CUTOFF, manifests: [currentManifest] }),
      }),
    );
    assert.equal(result.adapter.familyIdentity, "toscane:9330");
    assert.equal(result.adapter.colourIdentityAuthority, "source_color_or_variant_id");
    assert.equal(result.adapter.v1Fallback, false);
    assert.equal(result.evaluation.familyEligibility.A01.eligible, true);
    assert.equal(result.evaluation.familyEligibility.B01.eligible, true);
    assert.equal(result.evaluation.familyEligibility.C08.eligible, false);
    assert.equal(result.evaluation.familyEligibility.C08.reasons.includes("RANKING_COLOUR_CARD_ONLY"), true);
    assert.equal(result.evaluation.published?.profileId, "CSS-SNAP-AB-v1");
    assert.equal(result.evaluation.published?.scoreType, "OFFER_AND_PURCHASABILITY_SCORE");
    assert.equal(result.evaluation.v1ColourCount, 4);
  });

  it("maps comparable adjacent-week Shopify product-card observations onto an evolution profile", () => {
    const prior = observedProduct({
      n: 10,
      registeredSourceId: "pamela-scott",
      familyId: "1001",
      canonicalUrl: "https://www.pamelascott.com/products/synthetic-dress",
      cycleKey: W50,
      acquiredAt: T0,
      categoryKey: SHOPIFY_DRESSES,
      colorIds: ["Navy", "Black", "Ivory", "Red"],
      variants: variants(8, 0, undefined, ["Navy", "Black", "Ivory", "Red"]),
      popularity: [productCardRank(SHOPIFY_DRESSES, 10, 80, T0)],
    });
    const current = observedProduct({
      n: 11,
      registeredSourceId: "pamela-scott",
      familyId: "1001",
      canonicalUrl: "https://www.pamelascott.com/products/synthetic-dress",
      cycleKey: W51,
      acquiredAt: T1,
      categoryKey: SHOPIFY_DRESSES,
      colorIds: ["Navy", "Black", "Ivory", "Red"],
      variants: variants(8, 0, undefined, ["Navy", "Black", "Ivory", "Red"]),
      popularity: [productCardRank(SHOPIFY_DRESSES, 4, 80, T1)],
      prior,
    });
    const manifests = [
      manifest({ n: 12, registeredSourceId: "pamela-scott", cycleKey: W50, categoryKey: SHOPIFY_DRESSES, acquiredAt: T0 }),
      manifest({ n: 13, registeredSourceId: "pamela-scott", cycleKey: W51, categoryKey: SHOPIFY_DRESSES, acquiredAt: T1 }),
    ];
    const adapted = adaptScoreV2Evidence(
      adapterInput({
        registeredSourceId: "pamela-scott",
        familyId: "1001",
        selectedCategoryKeys: [SHOPIFY_DRESSES],
        manifests,
        weeklyProducts: [prior, current],
      }),
    );
    assert.equal(adapted.diagnostics.colourIdentityAuthority, "source_provided_colour_name");
    assert.equal(adapted.input.cycles.length, 2);
    assert.equal(adapted.input.cycles[1]?.ranking?.granularity, "product_card");
    assert.equal(adapted.input.cycles[1]?.ranking?.uniqueFamilyRank, true);
    const result = evaluateLocalScoreV2(
      adapterInput({
        registeredSourceId: "pamela-scott",
        familyId: "1001",
        selectedCategoryKeys: [SHOPIFY_DRESSES],
        manifests,
        weeklyProducts: [prior, current],
      }),
    );
    assert.equal(result.evaluation.published?.profileId, "CSS-EVOL-AMA-v1");
    assert.equal(result.evaluation.qualifiers.includes("NAME_BASED_COLOUR_IDENTITY"), true);
    assert.equal(result.evaluation.familyEligibility.A02.reasons.includes("COLOUR_NAME_LONGITUDINAL_EXPANSION_NOT_INFERRED"), true);
  });
});

describe("Score V2 adapter eligibility", () => {
  it("withholds incomplete and missing manifests", () => {
    const product = toscaneWeek({ n: 20, cycleKey: W51, acquiredAt: T1 });
    const incomplete = evaluateLocalScoreV2(
      adapterInput({
        manifests: [
          manifest({
            n: 21,
            registeredSourceId: "toscane",
            cycleKey: W51,
            categoryKey: TOSCANE_CATEGORY,
            acquiredAt: T1,
            coverageStatus: "partial",
          }),
        ],
        weeklyProducts: [product],
      }),
    );
    assert.equal(incomplete.adapter.reasons.includes("MANIFEST_INCOMPLETE"), true);
    assert.equal(incomplete.evaluation.published, null);
    assert.equal(incomplete.evaluation.withholdingReasons.includes("COVERAGE_INCOMPLETE"), true);

    const missing = evaluateLocalScoreV2(
      adapterInput({
        manifests: [],
        weeklyProducts: [product],
      }),
    );
    assert.equal(missing.adapter.reasons.includes("MANIFEST_MISSING"), true);
    assert.equal(missing.evaluation.published, null);
  });

  it("does not promote cached weekly reuse to freshly acquired evidence", () => {
    const cached = cachedProduct({
      n: 30,
      registeredSourceId: "toscane",
      familyId: "9330",
      canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/tregging-uni-p-9330-coul-12.htm",
      cycleKey: W51,
      observedAt: T0,
      reusedAt: T1,
      categoryKey: TOSCANE_CATEGORY,
      colorIds: ["12", "2", "8", "4"],
    });
    const result = evaluateLocalScoreV2(
      adapterInput({
        manifests: [
          manifest({ n: 31, registeredSourceId: "toscane", cycleKey: W51, categoryKey: TOSCANE_CATEGORY, acquiredAt: T1 }),
        ],
        weeklyProducts: [cached],
      }),
    );
    assert.equal(result.evaluation.published, null);
    assert.equal(result.evaluation.withholdingReasons.includes("CACHED_ORIGIN"), true);
    const adapted = adaptScoreV2Evidence(
      adapterInput({
        manifests: [
          manifest({ n: 31, registeredSourceId: "toscane", cycleKey: W51, categoryKey: TOSCANE_CATEGORY, acquiredAt: T1 }),
        ],
        weeklyProducts: [cached],
      }),
    );
    assert.equal(adapted.input.cycles[0]?.origin, "cached");
    assert.equal(adapted.input.cycles[0]?.acquiredAt, T0);
  });

  it("keeps unsupported Bonobo popularity explicit and falls back to the eligible snapshot offer profile", () => {
    assert.equal(rankingSupportForSource("bonobo"), "unsupported");
    const product = observedProduct({
      n: 40,
      registeredSourceId: "bonobo",
      familyId: "b-1",
      canonicalUrl: "https://www.bonoboplanet.com/product.html",
      cycleKey: W51,
      acquiredAt: T1,
      categoryKey: BONOBO_CATEGORY,
      colorIds: ["navy", "black", "ivory", "red"],
      variants: variants(8, 0, undefined, ["navy", "black", "ivory", "red"]),
      organizationId: ORG_A,
    });
    const result = evaluateLocalScoreV2(
      adapterInput({
        registeredSourceId: "bonobo",
        familyId: "b-1",
        scope: "private",
        organizationId: ORG_A,
        selectedCategoryKeys: [BONOBO_CATEGORY],
        manifests: [
          manifest({
            n: 41,
            registeredSourceId: "bonobo",
            cycleKey: W51,
            categoryKey: BONOBO_CATEGORY,
            acquiredAt: T1,
            organizationId: ORG_A,
          }),
        ],
        weeklyProducts: [product],
      }),
    );
    assert.equal(result.evaluation.familyEligibility.C08.reasons.includes("RANKING_UNSUPPORTED"), true);
    assert.equal(result.evaluation.published?.profileId, "CSS-SNAP-AB-v1");
  });

  it("does not convert Bréal colour-card ranking into a unique-family rank", () => {
    const product = observedProduct({
      n: 50,
      registeredSourceId: "breal",
      familyId: "br-1",
      canonicalUrl: "https://www.breal.net/product.html",
      cycleKey: W51,
      acquiredAt: T1,
      categoryKey: BREAL_CATEGORY,
      colorIds: ["c1", "c2", "c3", "c4"],
      variants: variants(8),
      popularity: [colourCardRank(BREAL_CATEGORY, 3, 40, T1)],
      organizationId: ORG_A,
    });
    const adapted = adaptScoreV2Evidence(
      adapterInput({
        registeredSourceId: "breal",
        familyId: "br-1",
        scope: "private",
        organizationId: ORG_A,
        selectedCategoryKeys: [BREAL_CATEGORY],
        manifests: [
          manifest({
            n: 51,
            registeredSourceId: "breal",
            cycleKey: W51,
            categoryKey: BREAL_CATEGORY,
            acquiredAt: T1,
            organizationId: ORG_A,
          }),
        ],
        weeklyProducts: [product],
      }),
    );
    assert.equal(adapted.input.cycles[0]?.ranking?.granularity, "color_card");
    assert.equal(adapted.input.cycles[0]?.ranking?.uniqueFamilyRank, false);
    const result = evaluateLocalScoreV2(
      adapterInput({
        registeredSourceId: "breal",
        familyId: "br-1",
        scope: "private",
        organizationId: ORG_A,
        selectedCategoryKeys: [BREAL_CATEGORY],
        manifests: [
          manifest({
            n: 51,
            registeredSourceId: "breal",
            cycleKey: W51,
            categoryKey: BREAL_CATEGORY,
            acquiredAt: T1,
            organizationId: ORG_A,
          }),
        ],
        weeklyProducts: [product],
      }),
    );
    assert.equal(result.evaluation.familyEligibility.C08.reasons.includes("RANKING_COLOUR_CARD_ONLY"), true);
    assert.equal(result.evaluation.published?.profileId, "CSS-SNAP-AB-v1");
  });

  it("keeps unknown and conflicting availability explicit", () => {
    const unknown = evaluateLocalScoreV2(
      adapterInput({
        manifests: [manifest({ n: 61, registeredSourceId: "toscane", cycleKey: W51, categoryKey: TOSCANE_CATEGORY, acquiredAt: T1 })],
        weeklyProducts: [toscaneWeek({ n: 60, cycleKey: W51, acquiredAt: T1, variantState: "UNKNOWN" })],
      }),
    );
    assert.equal(unknown.evaluation.familyEligibility.B01.reasons.includes("AVAILABILITY_UNKNOWN"), true);
    assert.equal(unknown.evaluation.published, null);

    const conflicting = evaluateLocalScoreV2(
      adapterInput({
        manifests: [manifest({ n: 63, registeredSourceId: "toscane", cycleKey: W51, categoryKey: TOSCANE_CATEGORY, acquiredAt: T1 })],
        weeklyProducts: [toscaneWeek({ n: 62, cycleKey: W51, acquiredAt: T1, variantState: "CONFLICTING" })],
      }),
    );
    assert.equal(conflicting.evaluation.familyEligibility.B01.reasons.includes("AVAILABILITY_CONFLICTING"), true);
    assert.equal(conflicting.evaluation.published, null);
  });

  it("withholds Offer and Purchasability Score when size evidence covers only one of two established colours", () => {
    const colorIds = ["12", "2"];
    const partialVariants = [
      { optionId: "36", ref: "r-36", colorId: "12", state: "AVAILABLE" as const },
      { optionId: "38", ref: "r-38", colorId: "12", state: "UNAVAILABLE" as const },
      { optionId: "40", ref: "r-40", colorId: "12", state: "AVAILABLE" as const },
    ];
    const product = observedProduct({
      n: 64,
      registeredSourceId: "toscane",
      familyId: "9330",
      canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/tregging-uni-p-9330-coul-12.htm",
      cycleKey: W51,
      acquiredAt: T1,
      categoryKey: TOSCANE_CATEGORY,
      colorIds,
      variants: partialVariants,
      popularity: [colourCardRank(TOSCANE_CATEGORY, 12, 80, T1)],
    });
    const coverage = sfraCoverageSemantics({
      listingComplete: product.coverageStatus === "complete",
      knownColorIds: product.payload.colors?.ids ?? [],
      observedColorIds: (product.payload.variants ?? []).map((variant) => variant.colorId),
    });
    const knownColors = product.payload.colors?.count ?? null;
    const observedColors = new Set((product.payload.variants ?? []).map((variant) => variant.colorId)).size;
    assert.equal(product.coverageStatus, "complete");
    assert.equal(coverage.listingCoverage, "complete");
    assert.equal(coverage.observedVariantCoverage, "partial");
    assert.equal(knownColors, 2);
    assert.equal(observedColors, 1);
    assert.equal(
      (product.payload.variants ?? []).every((variant) => variant.state === "AVAILABLE" || variant.state === "UNAVAILABLE"),
      true,
    );

    const input = adapterInput({
      manifests: [manifest({ n: 65, registeredSourceId: "toscane", cycleKey: W51, categoryKey: TOSCANE_CATEGORY, acquiredAt: T1 })],
      weeklyProducts: [product],
    });
    const adapted = adaptScoreV2Evidence(input);
    assert.equal(adapted.input.cycles[0]?.availability?.universeEstablished, false);
    const result = evaluateLocalScoreV2(input);
    assert.equal(result.evaluation.familyEligibility.A01.eligible, true);
    assert.equal(result.evaluation.familyEligibility.B01.eligible, false);
    assert.equal(result.evaluation.familyEligibility.B01.reasons.includes("AVAILABILITY_UNIVERSE_EMPTY"), true);
    assert.equal(result.evaluation.published, null);
    assert.equal(result.evaluation.withholdingReasons.includes("ASSORTMENT_ONLY_WITHHELD"), true);
  });

  it("refuses scored availability movement when the established variant universe changes", () => {
    const prior = toscaneWeek({ n: 70, cycleKey: W50, acquiredAt: T0, variantCount: 8 });
    const current = toscaneWeek({ n: 71, cycleKey: W51, acquiredAt: T1, variantCount: 6 });
    const result = evaluateLocalScoreV2(
      adapterInput({
        manifests: [
          manifest({ n: 72, registeredSourceId: "toscane", cycleKey: W50, categoryKey: TOSCANE_CATEGORY, acquiredAt: T0 }),
          manifest({ n: 73, registeredSourceId: "toscane", cycleKey: W51, categoryKey: TOSCANE_CATEGORY, acquiredAt: T1 }),
        ],
        weeklyProducts: [prior, current],
      }),
    );
    assert.equal(result.evaluation.familyEligibility.B02B03.reasons.includes("AVAILABILITY_UNIVERSE_CHANGED"), true);
    assert.equal(result.evaluation.qualifiers.includes("DESCRIPTIVE_VARIANT_UNIVERSE_CHANGE"), true);
    assert.equal(result.evaluation.published?.profileId, "CSS-SNAP-AB-v1");
  });

  it("qualifies Shopify and VTEX colour-name identity and M&S colourway identity", () => {
    assert.equal(colourIdentityAuthorityForSource("pamela-scott"), "source_provided_colour_name");
    assert.equal(colourIdentityAuthorityForSource("dunnes-stores"), "source_provided_colour_name");
    assert.equal(colourIdentityAuthorityForSource("marks-and-spencer"), "mands_colourway");
    assert.equal(colourIdentityAuthorityForSource("toscane"), "source_color_or_variant_id");

    const vtexHypothetical = evaluateLocalScoreV2(
      adapterInput({
        registeredSourceId: "dunnes-stores",
        familyId: "vtex-1",
        selectedCategoryKeys: [VTEX_DRESSES],
        manifests: [manifest({ n: 81, registeredSourceId: "dunnes-stores", cycleKey: W51, categoryKey: VTEX_DRESSES, acquiredAt: T1 })],
        weeklyProducts: [
          observedProduct({
            n: 80,
            registeredSourceId: "dunnes-stores",
            familyId: "vtex-1",
            canonicalUrl: "https://www.dunnesstores.com/product/vtex-1",
            cycleKey: W51,
            acquiredAt: T1,
            categoryKey: VTEX_DRESSES,
            colorIds: ["Navy", "Black", "Ivory"],
            variants: variants(6, 0, undefined, ["Navy", "Black", "Ivory"]),
          }),
        ],
      }),
    );
    assert.equal(vtexHypothetical.evaluation.qualifiers.includes("NAME_BASED_COLOUR_IDENTITY"), true);
    assert.equal(vtexHypothetical.evaluation.familyEligibility.C08.reasons.includes("RANKING_NOT_PROVIDED"), true);
    assert.equal(vtexHypothetical.evaluation.published?.profileId, "CSS-SNAP-AB-v1");

    const mandsHypothetical = evaluateLocalScoreV2(
      adapterInput({
        registeredSourceId: "marks-and-spencer",
        familyId: "P1001",
        selectedCategoryKeys: [MANDS_DRESSES],
        manifests: [
          manifest({ n: 83, registeredSourceId: "marks-and-spencer", cycleKey: W51, categoryKey: MANDS_DRESSES, acquiredAt: T1 }),
        ],
        weeklyProducts: [
          observedProduct({
            n: 82,
            registeredSourceId: "marks-and-spencer",
            familyId: "P1001",
            canonicalUrl: "https://www.marksandspencer.com/p/P1001",
            cycleKey: W51,
            acquiredAt: T1,
            categoryKey: MANDS_DRESSES,
            colorIds: ["2201", "2202", "2203"],
            variants: variants(6, 0, undefined, ["2201", "2202", "2203"]),
          }),
        ],
      }),
    );
    assert.equal(mandsHypothetical.adapter.colourIdentityAuthority, "mands_colourway");
    assert.equal(mandsHypothetical.evaluation.qualifiers.includes("NAME_BASED_COLOUR_IDENTITY"), false);
    assert.equal(mandsHypothetical.evaluation.published?.profileId, "CSS-SNAP-AB-v1");
  });

  it("withholds both Score V2 types when M&S availability is unknown under the current acquisition contract", () => {
    assert.equal(rankingSupportForSource("marks-and-spencer"), "not_provided");
    const missingAvailability = evaluateLocalScoreV2(
      adapterInput({
        registeredSourceId: "marks-and-spencer",
        familyId: "P1001",
        selectedCategoryKeys: [MANDS_DRESSES],
        manifests: [
          manifest({ n: 85, registeredSourceId: "marks-and-spencer", cycleKey: W51, categoryKey: MANDS_DRESSES, acquiredAt: T1 }),
        ],
        weeklyProducts: [
          observedProduct({
            n: 84,
            registeredSourceId: "marks-and-spencer",
            familyId: "P1001",
            canonicalUrl: "https://www.marksandspencer.com/p/P1001",
            cycleKey: W51,
            acquiredAt: T1,
            categoryKey: MANDS_DRESSES,
            colorIds: ["2201", "2202", "2203"],
            variants: null,
          }),
        ],
      }),
    );
    assert.equal(missingAvailability.evaluation.familyEligibility.A01.eligible, true);
    assert.equal(missingAvailability.evaluation.familyEligibility.B01.reasons.includes("AVAILABILITY_STATE_MISSING"), true);
    assert.equal(missingAvailability.evaluation.familyEligibility.C08.reasons.includes("RANKING_NOT_PROVIDED"), true);
    assert.equal(missingAvailability.evaluation.published, null);

    const unknownAvailability = evaluateLocalScoreV2(
      adapterInput({
        registeredSourceId: "marks-and-spencer",
        familyId: "P1001",
        selectedCategoryKeys: [MANDS_DRESSES],
        manifests: [
          manifest({ n: 87, registeredSourceId: "marks-and-spencer", cycleKey: W51, categoryKey: MANDS_DRESSES, acquiredAt: T1 }),
        ],
        weeklyProducts: [
          observedProduct({
            n: 86,
            registeredSourceId: "marks-and-spencer",
            familyId: "P1001",
            canonicalUrl: "https://www.marksandspencer.com/p/P1001",
            cycleKey: W51,
            acquiredAt: T1,
            categoryKey: MANDS_DRESSES,
            colorIds: ["2201", "2202", "2203"],
            variants: variants(6, 0, undefined, ["2201", "2202", "2203"]).map((variant) => ({
              ...variant,
              state: "UNKNOWN" as const,
            })),
          }),
        ],
      }),
    );
    assert.equal(unknownAvailability.evaluation.familyEligibility.B01.reasons.includes("AVAILABILITY_UNKNOWN"), true);
    assert.equal(unknownAvailability.evaluation.published, null);
  });

  it("keeps Armand Thiery colour-card ranking ineligible for ranked CSS", () => {
    assert.equal(rankingSupportForSource("armand-thiery"), "supported");
    assert.equal(rankingRuleForSource("armand-thiery"), "ventes");
    const product = observedProduct({
      n: 88,
      registeredSourceId: "armand-thiery",
      familyId: "3490",
      canonicalUrl: "https://www.armandthiery.fr/fr/robes/armand-thiery-femme/robe-courte-col-mao-p-3490-coul-14.htm",
      cycleKey: W51,
      acquiredAt: T1,
      categoryKey: ARMAND_ROBES,
      colorIds: ["14", "2", "8", "4"],
      variants: variants(8, 0, undefined, ["14", "2", "8", "4"]),
      popularity: [colourCardRank(ARMAND_ROBES, 6, 48, T1)],
    });
    const adapted = adaptScoreV2Evidence(
      adapterInput({
        registeredSourceId: "armand-thiery",
        familyId: "3490",
        selectedCategoryKeys: [ARMAND_ROBES],
        manifests: [
          manifest({ n: 89, registeredSourceId: "armand-thiery", cycleKey: W51, categoryKey: ARMAND_ROBES, acquiredAt: T1 }),
        ],
        weeklyProducts: [product],
      }),
    );
    assert.equal(adapted.input.cycles[0]?.ranking?.granularity, "color_card");
    assert.equal(adapted.input.cycles[0]?.ranking?.uniqueFamilyRank, false);
    const result = evaluateLocalScoreV2(
      adapterInput({
        registeredSourceId: "armand-thiery",
        familyId: "3490",
        selectedCategoryKeys: [ARMAND_ROBES],
        manifests: [
          manifest({ n: 89, registeredSourceId: "armand-thiery", cycleKey: W51, categoryKey: ARMAND_ROBES, acquiredAt: T1 }),
        ],
        weeklyProducts: [product],
      }),
    );
    assert.equal(result.evaluation.familyEligibility.C08.reasons.includes("RANKING_COLOUR_CARD_ONLY"), true);
    assert.equal(result.evaluation.published?.profileId, "CSS-SNAP-AB-v1");
    assert.equal(result.evaluation.published?.scoreType, "OFFER_AND_PURCHASABILITY_SCORE");
  });
});

describe("Score V2 adapter isolation, cutoff, and fallback", () => {
  it("does not invent weekly evidence for Monitor-7 retailers and uses V1 snapshot colour only", () => {
    assert.equal(
      weeklyAcquisitionGate({
        ATHENA_MONITOR_WEEKLY_ACQUISITION: "toscane,armand-thiery,pamela-scott,dunnes-stores",
      }).enabled,
      false,
    );
    assert.equal(
      weeklyAcquisitionGate({
        ATHENA_MONITOR_WEEKLY_ACQUISITION: "toscane,armand-thiery,pamela-scott,marks-and-spencer",
      }).enabled,
      false,
    );
    const monitor7 = [
      { registeredSourceId: "carraig-donn", familyId: "cd-1", categoryKey: CARRAIG_DRESSES },
      { registeredSourceId: "mcelhinneys", familyId: "mc-1", categoryKey: MCELHINNEYS_DRESSES },
      { registeredSourceId: "iclothing", familyId: "ic-1", categoryKey: ICLOTHING_DRESSES },
      { registeredSourceId: "dunnes-stores", familyId: "vtex-1", categoryKey: VTEX_DRESSES },
      { registeredSourceId: "marks-and-spencer", familyId: "P1001", categoryKey: MANDS_DRESSES },
    ] as const;
    for (const retailer of monitor7) {
      const result = evaluateLocalScoreV2(
        adapterInput({
          registeredSourceId: retailer.registeredSourceId,
          familyId: retailer.familyId,
          selectedCategoryKeys: [retailer.categoryKey],
          manifests: [],
          weeklyProducts: [],
          v1PublicObservations: [
            publicV1({
              registeredSourceId: retailer.registeredSourceId,
              familyId: retailer.familyId,
              observedAt: T1,
              colorPatternIds: ["Navy", "Black", "Ivory", "Red"],
            }),
          ],
          v1Coverage: "complete",
        }),
      );
      assert.equal(result.adapter.reasons.includes("WEEKLY_EVIDENCE_MISSING"), true, retailer.registeredSourceId);
      assert.equal(result.adapter.v1Fallback, true, retailer.registeredSourceId);
      assert.equal(result.evaluation.familyEligibility.A01.eligible, true, retailer.registeredSourceId);
      assert.equal(result.evaluation.familyEligibility.B01.eligible, false, retailer.registeredSourceId);
      assert.equal(result.evaluation.published, null, retailer.registeredSourceId);
      assert.equal(result.evaluation.withholdingReasons.includes("ASSORTMENT_ONLY_WITHHELD"), true, retailer.registeredSourceId);
    }
  });

  it("excludes weekly rows that fail the execution-time weeklyRecordEstablishedBy cutoff", () => {
    const product = toscaneWeek({ n: 90, cycleKey: W51, acquiredAt: T1 });
    const late = { ...product, createdAt: "2026-12-14T13:00:00.000Z", finalizedAt: "2026-12-14T13:00:00.000Z" };
    assert.equal(weeklyRecordEstablishedBy(late, CUTOFF), false);
    const result = evaluateLocalScoreV2(
      adapterInput({
        manifests: [manifest({ n: 91, registeredSourceId: "toscane", cycleKey: W51, categoryKey: TOSCANE_CATEGORY, acquiredAt: T1 })],
        weeklyProducts: [late],
      }),
    );
    assert.equal(result.adapter.reasons.includes("CUTOFF_EXCLUDED_RECORD"), true);
    assert.equal(result.evaluation.published, null);
  });

  it("isolates public and private organization evidence", () => {
    const privateRow = observedProduct({
      n: 100,
      registeredSourceId: "breal",
      familyId: "br-1",
      canonicalUrl: "https://www.breal.net/product.html",
      cycleKey: W51,
      acquiredAt: T1,
      categoryKey: BREAL_CATEGORY,
      colorIds: ["c1", "c2", "c3"],
      organizationId: ORG_A,
    });
    const mixed = evaluateLocalScoreV2(
      adapterInput({
        registeredSourceId: "breal",
        familyId: "br-1",
        scope: "public",
        organizationId: null,
        selectedCategoryKeys: [BREAL_CATEGORY],
        weeklyProducts: [privateRow],
        manifests: [
          manifest({
            n: 101,
            registeredSourceId: "breal",
            cycleKey: W51,
            categoryKey: BREAL_CATEGORY,
            acquiredAt: T1,
            organizationId: ORG_A,
          }),
        ],
      }),
    );
    assert.equal(mixed.adapter.reasons.includes("MIXED_PUBLIC_PRIVATE_EVIDENCE"), true);
    assert.equal(mixed.evaluation.published, null);

    const otherOrg = evaluateLocalScoreV2(
      adapterInput({
        registeredSourceId: "breal",
        familyId: "br-1",
        scope: "private",
        organizationId: ORG_B,
        selectedCategoryKeys: [BREAL_CATEGORY],
        weeklyProducts: [privateRow],
        manifests: [
          manifest({
            n: 101,
            registeredSourceId: "breal",
            cycleKey: W51,
            categoryKey: BREAL_CATEGORY,
            acquiredAt: T1,
            organizationId: ORG_A,
          }),
        ],
        v1PrivateObservations: [
          privateV1({
            organizationId: ORG_A,
            registeredSourceId: "breal",
            familyId: "br-1",
            observedAt: T1,
            colorPatternIds: ["c1", "c2"],
          }),
        ],
      }),
    );
    assert.equal(otherOrg.adapter.reasons.includes("ORGANIZATION_MISMATCH"), true);
    assert.equal(otherOrg.evaluation.published, null);
  });

  it("collapses overlapping category rows into one family evaluation", () => {
    const pants = toscaneWeek({ n: 110, cycleKey: W51, acquiredAt: T1, categoryKey: TOSCANE_CATEGORY });
    const robes = toscaneWeek({
      n: 111,
      cycleKey: W51,
      acquiredAt: T1,
      categoryKey: TOSCANE_ROBES,
      popularity: [colourCardRank(TOSCANE_ROBES, 8, 40, T1)],
    });
    const adapted = adaptScoreV2Evidence(
      adapterInput({
        selectedCategoryKeys: [TOSCANE_CATEGORY, TOSCANE_ROBES],
        rankingCategoryKey: TOSCANE_CATEGORY,
        manifests: [
          manifest({ n: 112, registeredSourceId: "toscane", cycleKey: W51, categoryKey: TOSCANE_CATEGORY, acquiredAt: T1 }),
          manifest({ n: 113, registeredSourceId: "toscane", cycleKey: W51, categoryKey: TOSCANE_ROBES, acquiredAt: T1 }),
        ],
        weeklyProducts: [pants, robes],
      }),
    );
    assert.equal(adapted.diagnostics.overlappingCategoryRows, 2);
    assert.equal(adapted.diagnostics.reasons.includes("OVERLAPPING_CATEGORY_COLLAPSED"), true);
    assert.equal(adapted.input.cycles.length, 1);
    assert.equal(adapted.input.familyIdentity, "toscane:9330");
    const result = evaluateLocalScoreV2(
      adapterInput({
        selectedCategoryKeys: [TOSCANE_CATEGORY, TOSCANE_ROBES],
        rankingCategoryKey: TOSCANE_CATEGORY,
        manifests: [
          manifest({ n: 112, registeredSourceId: "toscane", cycleKey: W51, categoryKey: TOSCANE_CATEGORY, acquiredAt: T1 }),
          manifest({ n: 113, registeredSourceId: "toscane", cycleKey: W51, categoryKey: TOSCANE_ROBES, acquiredAt: T1 }),
        ],
        weeklyProducts: [pants, robes],
      }),
    );
    assert.equal(result.evaluation.published?.profileId, "CSS-SNAP-AB-v1");
  });

  it("refuses to collapse overlapping category rows with incompatible acquisition times, availability, or ranking universes", () => {
    const pants = toscaneWeek({ n: 130, cycleKey: W51, acquiredAt: T1, categoryKey: TOSCANE_CATEGORY });
    const laterCutoff = "2026-12-14T12:00:00.000Z";
    const laterEval = "2026-12-14T13:00:00.000Z";
    const later = "2026-12-14T09:30:00.000Z";
    const robesLater = toscaneWeek({
      n: 131,
      cycleKey: W51,
      acquiredAt: later,
      categoryKey: TOSCANE_ROBES,
      popularity: [colourCardRank(TOSCANE_ROBES, 8, 40, later)],
    });
    const acquiredAtMismatch = evaluateLocalScoreV2(
      adapterInput({
        assessmentCutoff: laterCutoff,
        evaluationTimestamp: laterEval,
        selectedCategoryKeys: [TOSCANE_CATEGORY, TOSCANE_ROBES],
        rankingCategoryKey: TOSCANE_CATEGORY,
        manifests: [
          manifest({ n: 132, registeredSourceId: "toscane", cycleKey: W51, categoryKey: TOSCANE_CATEGORY, acquiredAt: T1 }),
          manifest({ n: 133, registeredSourceId: "toscane", cycleKey: W51, categoryKey: TOSCANE_ROBES, acquiredAt: later }),
        ],
        weeklyProducts: [pants, robesLater],
      }),
    );
    assert.equal(acquiredAtMismatch.adapter.reasons.includes("OVERLAPPING_CATEGORY_INCOMPATIBLE"), true);
    assert.equal(acquiredAtMismatch.evaluation.published, null);

    const robesConflict = toscaneWeek({
      n: 134,
      cycleKey: W51,
      acquiredAt: T1,
      categoryKey: TOSCANE_ROBES,
      unavailable: 3,
      popularity: [colourCardRank(TOSCANE_ROBES, 8, 40, T1)],
    });
    const availabilityMismatch = evaluateLocalScoreV2(
      adapterInput({
        selectedCategoryKeys: [TOSCANE_CATEGORY, TOSCANE_ROBES],
        rankingCategoryKey: TOSCANE_CATEGORY,
        manifests: [
          manifest({ n: 135, registeredSourceId: "toscane", cycleKey: W51, categoryKey: TOSCANE_CATEGORY, acquiredAt: T1 }),
          manifest({ n: 136, registeredSourceId: "toscane", cycleKey: W51, categoryKey: TOSCANE_ROBES, acquiredAt: T1 }),
        ],
        weeklyProducts: [pants, robesConflict],
      }),
    );
    assert.equal(availabilityMismatch.adapter.reasons.includes("OVERLAPPING_CATEGORY_INCOMPATIBLE"), true);
    assert.equal(availabilityMismatch.evaluation.familyEligibility.B01.eligible, false);
    assert.equal(availabilityMismatch.evaluation.published, null);

    const robesRanked = toscaneWeek({
      n: 137,
      cycleKey: W51,
      acquiredAt: T1,
      categoryKey: TOSCANE_ROBES,
      popularity: [colourCardRank(TOSCANE_ROBES, 8, 40, T1)],
    });
    const undeclaredUniverse = adaptScoreV2Evidence(
      adapterInput({
        selectedCategoryKeys: [TOSCANE_CATEGORY, TOSCANE_ROBES],
        manifests: [
          manifest({ n: 138, registeredSourceId: "toscane", cycleKey: W51, categoryKey: TOSCANE_CATEGORY, acquiredAt: T1 }),
          manifest({ n: 139, registeredSourceId: "toscane", cycleKey: W51, categoryKey: TOSCANE_ROBES, acquiredAt: T1 }),
        ],
        weeklyProducts: [pants, robesRanked],
      }),
    );
    assert.equal(undeclaredUniverse.diagnostics.reasons.includes("RANKING_UNIVERSE_AMBIGUOUS"), true);
    assert.equal(undeclaredUniverse.input.cycles[0]?.ranking?.support, "incomplete");
    const undeclaredEval = evaluateLocalScoreV2(
      adapterInput({
        selectedCategoryKeys: [TOSCANE_CATEGORY, TOSCANE_ROBES],
        manifests: [
          manifest({ n: 138, registeredSourceId: "toscane", cycleKey: W51, categoryKey: TOSCANE_CATEGORY, acquiredAt: T1 }),
          manifest({ n: 139, registeredSourceId: "toscane", cycleKey: W51, categoryKey: TOSCANE_ROBES, acquiredAt: T1 }),
        ],
        weeklyProducts: [pants, robesRanked],
      }),
    );
    assert.equal(undeclaredEval.evaluation.familyEligibility.C08.eligible, false);
    assert.equal(undeclaredEval.evaluation.published?.scoreType, "OFFER_AND_PURCHASABILITY_SCORE");
  });

  it("records the adapter revision used for local interpretation", () => {
    const result = evaluateLocalScoreV2(
      adapterInput({
        manifests: [manifest({ n: 140, registeredSourceId: "toscane", cycleKey: W51, categoryKey: TOSCANE_CATEGORY, acquiredAt: T1 })],
        weeklyProducts: [toscaneWeek({ n: 141, cycleKey: W51, acquiredAt: T1 })],
      }),
    );
    assert.equal(result.adapter.adapterRevision, SCORE_V2_ADAPTER_REVISION);
    assert.equal(result.adapter.colourIdentityAuthority, "source_color_or_variant_id");
    assert.equal(result.adapter.rankingSupport, "supported");
    assert.equal(result.adapter.rankingRule, "ventes");
  });

  it("falls back deterministically from incomplete longitudinal evidence to an eligible snapshot profile", () => {
    const prior = cachedProduct({
      n: 120,
      registeredSourceId: "pamela-scott",
      familyId: "1001",
      canonicalUrl: "https://www.pamelascott.com/products/synthetic-dress",
      cycleKey: W50,
      observedAt: T0,
      reusedAt: T0,
      categoryKey: SHOPIFY_DRESSES,
      colorIds: ["Navy", "Black", "Ivory", "Red"],
    });
    const current = observedProduct({
      n: 121,
      registeredSourceId: "pamela-scott",
      familyId: "1001",
      canonicalUrl: "https://www.pamelascott.com/products/synthetic-dress",
      cycleKey: W51,
      acquiredAt: T1,
      categoryKey: SHOPIFY_DRESSES,
      colorIds: ["Navy", "Black", "Ivory", "Red"],
      variants: variants(8, 0, undefined, ["Navy", "Black", "Ivory", "Red"]),
      popularity: [productCardRank(SHOPIFY_DRESSES, 4, 80, T1)],
    });
    const result = evaluateLocalScoreV2(
      adapterInput({
        registeredSourceId: "pamela-scott",
        familyId: "1001",
        selectedCategoryKeys: [SHOPIFY_DRESSES],
        manifests: [
          manifest({ n: 122, registeredSourceId: "pamela-scott", cycleKey: W50, categoryKey: SHOPIFY_DRESSES, acquiredAt: T0 }),
          manifest({ n: 123, registeredSourceId: "pamela-scott", cycleKey: W51, categoryKey: SHOPIFY_DRESSES, acquiredAt: T1 }),
        ],
        weeklyProducts: [prior, current],
      }),
    );
    assert.equal(result.evaluation.published?.profileId, "CSS-SNAP-AMA-v1");
    assert.equal(result.evaluation.historicalDepth, "snapshot");
  });

  it("keeps V1 scoring authoritative and leaves Score V2 customer reads behind the default-off gate", () => {
    assert.equal(bestsellerScoreForDistinctColorPatternCount(4)?.score, 5);
    const v1Files = [
      "services/monitor/intelligenceScore.ts",
      "services/monitor/index.ts",
      "services/monitor/monitorExecution.ts",
      "lib/monitor/athenaPicks.ts",
    ];
    for (const file of v1Files) {
      const source = readFileSync(path.join(ROOT, file), "utf8");
      assert.equal(source.includes("scoreV2"), false, file);
      assert.equal(source.includes("evaluateLocalScoreV2"), false, file);
    }
    const customerApi = readFileSync(path.join(ROOT, "services/monitor/monitorCustomerApi.ts"), "utf8");
    assert.equal(customerApi.includes("scoreV2CustomerReadEnabled"), true);
    assert.equal(customerApi.includes("evaluateCustomerScoreV2Batch"), true);
    const gate = readFileSync(path.join(ROOT, "services/monitor/scoreV2/customerReadGate.ts"), "utf8");
    assert.equal(gate.includes('=== "on"'), true);
    const adapter = readFileSync(path.join(ROOT, "services/monitor/scoreV2/adapter.ts"), "utf8");
    assert.equal(adapter.includes("Date.now"), false);
    assert.equal(adapter.includes("createClient"), false);
  });
});
