/**
 * Weak Signal Intelligence V2 foundation.
 * Contracts, fixtures, and pure helpers. No network and no scoring change.
 */

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  BESTSELLER_SCORE_CONTRACT,
  bestsellerScoreForDistinctColorPatternCount,
} from "../../services/monitor/bestsellerScoreContract";
import { BESTSELLER_METHODOLOGY_VERSION, BESTSELLER_SCORE_TYPE } from "../../services/monitor/intelligenceCapabilities";
import { MONITOR_SOURCES } from "../../services/monitor/monitorSources";
import {
  absoluteCardPosition,
  bestFamilyCardPosition,
  confirmedAvailabilityTransition,
  corroborationForObservations,
  createEvidenceObservation,
  exampleEstablishedUnavailability,
  familyRepresentationInTopN,
  interpretVariantAvailability,
  listFashionSignalDefinitions,
  listSourceCapabilityDeclarations,
  medianFamilyCardPosition,
  observationIdentityKey,
  projectAvailability,
  resolveObservations,
  reuseEvidence,
  sizeEntity,
  sourceCapability,
  summarizeEstablishedAvailability,
  uniqueFamilyFirstOccurrence,
  variantEntity,
  variantUniverseFromSource,
  excludeVariantStockInteger,
  experimentalSheetStock,
  FASHION_SIGNAL_FAMILIES,
  FASHION_SIGNAL_REGISTRY_VERSION,
  V1_ASSORTMENT_SCORE_REFERENCE,
  WSI_OBSERVATION_SCHEMA_VERSION,
  maturityAssignment,
  type EvidenceObservation,
} from "../../services/monitor/wsi";
import {
  TOSCANE_9330_SUBJECT,
  resolveToscane9330Conflict,
  toscane9330AvailabilityEvidence,
  toscane9330ExperimentalStock,
  toscane9330ListingCount,
  toscane9330VariantStateWithListingCount,
} from "../../services/monitor/wsi/toscane9330Fixture";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const WSI_DIR = path.join(ROOT, "services/monitor/wsi");

function wsiSource(): string {
  return readdirSync(WSI_DIR)
    .filter((name) => name.endsWith(".ts"))
    .map((name) => readFileSync(path.join(WSI_DIR, name), "utf8"))
    .join("\n");
}

function observation(overrides: Partial<EvidenceObservation> = {}): EvidenceObservation {
  const base: EvidenceObservation = {
    observationId: "obs-1",
    schemaVersion: WSI_OBSERVATION_SCHEMA_VERSION,
    registeredSourceId: "toscane",
    entity: variantEntity({
      registeredSourceId: "toscane",
      familyId: "1000",
      colorId: "1",
      sourceVariantId: "500",
    }),
    fact: { factType: "variant_availability" },
    value: { valueType: "category", category: "AVAILABLE" },
    timestamps: {
      acquiredAt: "2026-12-01T00:00:00.000Z",
      firstObservedAt: "2026-12-01T00:00:00.000Z",
      reusedAt: null,
      executionAt: null,
    },
    locator: { kind: "source_record", value: "fixture-record" },
    acquisition: {
      contextId: "page-a",
      compatibilityGroup: "variant_matrix",
      selectedFacet: { facetType: "color", facetId: "1" },
    },
    coverage: {
      coverageId: "coverage-a",
      completeness: "partial",
      scopeKey: "family-1000",
    },
    provenance: {
      schemaVersion: WSI_OBSERVATION_SCHEMA_VERSION,
      extractionMethodologyVersion: "wsi-fixture-1",
      registeredSourceId: "toscane",
      channel: "recorded_fixture",
    },
    corroboration: "uncorroborated",
  };
  return createEvidenceObservation({ ...base, ...overrides });
}

describe("fashion signal registry", () => {
  it("defines exactly thirty signals across six families", () => {
    const definitions = listFashionSignalDefinitions();
    assert.equal(FASHION_SIGNAL_REGISTRY_VERSION, 1);
    assert.equal(definitions.length, 30);
    assert.equal(new Set(definitions.map((definition) => definition.id)).size, 30);
    assert.deepEqual(FASHION_SIGNAL_FAMILIES, [
      "ASSORTMENT",
      "AVAILABILITY",
      "MERCHANDISING",
      "PRICING",
      "LIFECYCLE",
      "PRODUCT",
    ]);
    const counts = Object.fromEntries(FASHION_SIGNAL_FAMILIES.map((family) => [family, 0]));
    for (const definition of definitions) counts[definition.family] += 1;
    assert.deepEqual(counts, {
      ASSORTMENT: 5,
      AVAILABILITY: 6,
      MERCHANDISING: 7,
      PRICING: 6,
      LIFECYCLE: 4,
      PRODUCT: 2,
    });
  });

  it("keeps every definition at hypothesis maturity and out of scoring", () => {
    for (const definition of listFashionSignalDefinitions()) {
      assert.equal(definition.implementationStatus, "DEFINED");
      assert.equal(definition.scoringEligible, false);
      assert.equal(definition.methodologyVersion, 1);
      assert.equal(definition.validation.linearSummary, null);
      for (const dimension of [
        definition.validation.technical,
        definition.validation.commercial,
        definition.validation.predictive,
      ]) {
        assert.equal(dimension.level, "S0");
        assert.deepEqual(dimension.evidenceIds, []);
      }
    }
    assert.equal(V1_ASSORTMENT_SCORE_REFERENCE.scoreType, BESTSELLER_SCORE_TYPE);
    assert.equal(V1_ASSORTMENT_SCORE_REFERENCE.methodologyVersion, BESTSELLER_METHODOLOGY_VERSION);
    assert.equal(V1_ASSORTMENT_SCORE_REFERENCE.promotedToPredictiveValidation, false);
    assert.throws(() => maturityAssignment({ dimension: "predictive", level: "S3" }));
    assert.throws(() => maturityAssignment({ dimension: "predictive", level: "S4" }));
    assert.doesNotMatch(wsiSource(), /\bweights?\b|predictiveWeight|compositeScore/i);
  });
});

describe("observation contract", () => {
  it("uses schema version 1 and provenance without a raw payload", () => {
    const created = observation();
    assert.equal(created.schemaVersion, 1);
    assert.equal(created.provenance.schemaVersion, 1);
    assert.equal(created.provenance.registeredSourceId, created.registeredSourceId);
    assert.throws(() =>
      observation({
        locator: { kind: "source_record", value: "<div>hidden</div>" },
      }),
    );
    assert.throws(() =>
      createEvidenceObservation({
        ...observation(),
        html: "<html></html>",
      } as EvidenceObservation),
    );
  });

  it("keeps variant identity on the source variant id", () => {
    const anthracite = variantEntity({
      registeredSourceId: "toscane",
      familyId: TOSCANE_9330_SUBJECT.familyId,
      colorId: TOSCANE_9330_SUBJECT.colorId,
      sourceVariantId: TOSCANE_9330_SUBJECT.optionId,
    });
    const relabeled = variantEntity({
      registeredSourceId: "toscane",
      familyId: TOSCANE_9330_SUBJECT.familyId,
      colorId: TOSCANE_9330_SUBJECT.colorId,
      sourceVariantId: TOSCANE_9330_SUBJECT.optionId,
    });
    const otherOption = variantEntity({
      registeredSourceId: "toscane",
      familyId: TOSCANE_9330_SUBJECT.familyId,
      colorId: TOSCANE_9330_SUBJECT.colorId,
      sourceVariantId: "1",
    });
    const size = sizeEntity({
      registeredSourceId: "toscane",
      familyId: TOSCANE_9330_SUBJECT.familyId,
      colorId: TOSCANE_9330_SUBJECT.colorId,
      sizeLabel: TOSCANE_9330_SUBJECT.sizeLabel,
    });
    assert.equal(anthracite.entityType, "variant");
    assert.equal(anthracite.entityKey, relabeled.entityKey);
    assert.notEqual(anthracite.entityKey, otherOption.entityKey);
    assert.equal(anthracite.entityKey.includes(TOSCANE_9330_SUBJECT.optionId), true);
    assert.equal(anthracite.entityKey.includes(TOSCANE_9330_SUBJECT.reference), false);
    assert.equal(anthracite.entityKey.includes("ANTHRACITE"), false);
    assert.equal(anthracite.entityKey.includes("label:"), false);
    assert.notEqual(anthracite.entityKey, size.entityKey);
    assert.equal(size.entityKey.includes("label:4"), true);
  });

  it("preserves the acquisition timestamp when evidence is reused", () => {
    const original = observation();
    const reused = reuseEvidence(original, "2026-12-09T18:00:00.000Z", "2026-12-09T18:05:00.000Z");
    assert.equal(reused.timestamps.acquiredAt, original.timestamps.acquiredAt);
    assert.equal(reused.timestamps.firstObservedAt, original.timestamps.firstObservedAt);
    assert.equal(reused.timestamps.reusedAt, "2026-12-09T18:00:00.000Z");
    assert.equal(reused.timestamps.executionAt, "2026-12-09T18:05:00.000Z");
    assert.equal(observationIdentityKey(reused), observationIdentityKey(original));
    assert.notEqual(reused.timestamps.reusedAt, reused.timestamps.acquiredAt);
  });
});

describe("evidence resolution", () => {
  it("treats one-second contradictory availability as a conflict and keeps both references", () => {
    const evidence = toscane9330AvailabilityEvidence();
    const resolution = resolveToscane9330Conflict(1000);
    assert.equal(evidence[0]?.hidden, true);
    assert.equal(evidence[0]?.explicitUnavailable, false);
    assert.deepEqual(evidence[0]?.observation.value, { valueType: "category", category: "AVAILABLE" });
    assert.equal(evidence[0]?.selectedColorLabel, "NOIR");
    assert.equal(evidence[1]?.hidden, false);
    assert.equal(evidence[1]?.explicitUnavailable, true);
    assert.deepEqual(evidence[1]?.observation.value, { valueType: "category", category: "UNAVAILABLE" });
    assert.equal(evidence[1]?.selectedColorLabel, "ANTHRACITE");
    assert.equal(evidence[0]?.optionId, "92804");
    assert.equal(evidence[1]?.reference, "2000093300092");
    assert.equal(resolution.outcome, "CONFLICTING");
    assert.equal(resolution.value, null);
    assert.deepEqual(
      [...resolution.observationIds].sort(),
      ["toscane-9330-92804-anthracite-page", "toscane-9330-92804-noir-page"],
    );
    assert.equal(resolution.conflictingValues.length, 2);
    assert.equal(resolution.corroboration, "uncorroborated");
    const projected = projectAvailability(resolution);
    assert.deepEqual(projected, {
      status: "availability",
      value: "CONFLICTING",
      observationIds: resolution.observationIds,
    });
    assert.equal(
      confirmedAvailabilityTransition({
        earlier: projected.status === "availability" ? projected.value : "INCOMPARABLE",
        later: "UNAVAILABLE",
        comparable: true,
      }),
      null,
    );
  });

  it("does not read hidden as unavailable or an absent row as an unavailable row", () => {
    assert.equal(
      interpretVariantAvailability({ rowPresent: true, explicitUnavailable: false, hidden: true }),
      "AVAILABLE",
    );
    assert.equal(
      interpretVariantAvailability({ rowPresent: true, explicitUnavailable: null, hidden: true }),
      "UNKNOWN",
    );
    assert.equal(
      interpretVariantAvailability({ rowPresent: false, explicitUnavailable: null, hidden: true }),
      "NOT_OBSERVED",
    );
    assert.equal(
      interpretVariantAvailability({ rowPresent: true, explicitUnavailable: true, hidden: false }),
      "UNAVAILABLE",
    );
  });

  it("does not let an aggregate listing count replace the variant conflict", () => {
    const listing = toscane9330ListingCount();
    const retained = toscane9330VariantStateWithListingCount(1000);
    assert.equal(listing.entity.entityType, "color_or_pattern");
    assert.deepEqual(listing.value, { valueType: "number", number: 4, unit: "available_sizes" });
    assert.equal(retained.outcome, "CONFLICTING");
    assert.equal(retained.observationIds.includes("toscane-9330-anthracite-listing-count"), false);
    const mixed = resolveObservations(
      [...toscane9330AvailabilityEvidence().map((item) => item.observation), listing],
      { maximumSeparationMs: 5_000 },
    );
    assert.equal(mixed.outcome, "UNRESOLVED");
    assert.equal(mixed.reason, "different_entity");
  });

  it("keeps same-source agreement uncorroborated and refuses an unbounded comparison", () => {
    const later = observation({
      observationId: "obs-2",
      timestamps: {
        acquiredAt: "2026-12-01T00:00:01.000Z",
        firstObservedAt: "2026-12-01T00:00:01.000Z",
        reusedAt: null,
        executionAt: null,
      },
    });
    const agreed = resolveObservations([observation(), later], { maximumSeparationMs: 1000 });
    assert.equal(agreed.outcome, "OBSERVED");
    assert.equal(agreed.corroboration, "uncorroborated");
    assert.equal(corroborationForObservations([observation(), later]), "uncorroborated");
    assert.equal(resolveObservations([observation(), later], null).outcome, "UNRESOLVED");
    assert.equal(resolveObservations([observation(), later], null).reason, "comparison_window_required");
  });

  it("does not call a later period a simultaneous conflict", () => {
    const later = observation({
      observationId: "obs-next-day",
      value: { valueType: "category", category: "UNAVAILABLE" },
      timestamps: {
        acquiredAt: "2026-12-02T00:00:00.000Z",
        firstObservedAt: "2026-12-02T00:00:00.000Z",
        reusedAt: null,
        executionAt: null,
      },
    });
    const sequential = resolveObservations([observation(), later], { maximumSeparationMs: 1000 });
    assert.equal(sequential.outcome, "SEQUENTIAL");
    assert.equal(sequential.conflictingValues.length, 0);
    assert.equal(sequential.value, null);
    assert.equal(sequential.periods.length, 2);
    const narrowed = resolveToscane9330Conflict(999);
    assert.equal(narrowed.outcome, "SEQUENTIAL");
    assert.notEqual(narrowed.outcome, "CONFLICTING");
  });

  it("returns unresolved when source, entity, fact, or context cannot be compared", () => {
    const base = observation();
    const otherSource = observation({
      observationId: "obs-other-source",
      registeredSourceId: "bonobo",
      provenance: { ...base.provenance, registeredSourceId: "bonobo" },
    });
    assert.equal(resolveObservations([base, otherSource], { maximumSeparationMs: 1000 }).reason, "different_registered_source");
    assert.equal(
      corroborationForObservations([base, otherSource]),
      "corroborated",
    );
    const otherEntity = observation({
      observationId: "obs-other-entity",
      entity: variantEntity({
        registeredSourceId: "toscane",
        familyId: "1000",
        colorId: "1",
        sourceVariantId: "501",
      }),
    });
    assert.equal(resolveObservations([base, otherEntity], { maximumSeparationMs: 1000 }).reason, "different_entity");
    const otherFact = observation({
      observationId: "obs-other-fact",
      fact: { factType: "selling_price" },
      value: { valueType: "number", number: 59.95, unit: "EUR" },
    });
    assert.equal(resolveObservations([base, otherFact], { maximumSeparationMs: 1000 }).reason, "different_fact_semantics");
    const missingContext = observation({
      observationId: "obs-no-context",
      acquisition: { contextId: "page-b", compatibilityGroup: null, selectedFacet: null },
    });
    assert.equal(
      resolveObservations([missingContext], { maximumSeparationMs: 1000 }).outcome,
      "OBSERVED",
    );
    const second = observation({
      observationId: "obs-also-missing",
      acquisition: { contextId: "page-c", compatibilityGroup: null, selectedFacet: null },
    });
    assert.equal(
      resolveObservations([missingContext, second], { maximumSeparationMs: 1000 }).reason,
      "uncertain_acquisition_context",
    );
  });

  it("suppresses transitions whose endpoints are conflicting, unknown, or incomparable", () => {
    assert.equal(
      confirmedAvailabilityTransition({ earlier: "CONFLICTING", later: "UNAVAILABLE", comparable: true }),
      null,
    );
    assert.equal(
      confirmedAvailabilityTransition({ earlier: "AVAILABLE", later: "UNKNOWN", comparable: true }),
      null,
    );
    assert.equal(
      confirmedAvailabilityTransition({ earlier: "AVAILABLE", later: "NOT_OBSERVED", comparable: true }),
      null,
    );
    assert.equal(
      confirmedAvailabilityTransition({ earlier: "AVAILABLE", later: "UNAVAILABLE", comparable: false }),
      null,
    );
    assert.deepEqual(
      confirmedAvailabilityTransition({ earlier: "AVAILABLE", later: "UNAVAILABLE", comparable: true }),
      { kind: "AVAILABILITY_LOSS", confirmed: true },
    );
    assert.deepEqual(
      confirmedAvailabilityTransition({ earlier: "UNAVAILABLE", later: "AVAILABLE", comparable: true }),
      { kind: "AVAILABILITY_RECOVERY", confirmed: true },
    );
  });
});

describe("descriptive availability", () => {
  it("reports a 30 to 35 percent observed range for the established example", () => {
    const summary = exampleEstablishedUnavailability();
    assert.equal(summary.totalKnownVariantSlots, 20);
    assert.equal(summary.observedAvailableCount, 13);
    assert.equal(summary.observedUnavailableCount, 6);
    assert.equal(summary.conflictingCount, 1);
    assert.equal(summary.unknownCount, 0);
    assert.equal(summary.notObservedCount, 0);
    assert.equal(summary.evidenceCoverage.complete, true);
    assert.equal(summary.observedUnavailabilityRange?.label, "observed_unavailability_range");
    assert.equal(summary.observedUnavailabilityRange?.minimum.percent, 30);
    assert.equal(summary.observedUnavailabilityRange?.maximum.percent, 35);
    assert.deepEqual(summary.observedUnavailabilityRange?.excludedMeanings, [
      "sell_through",
      "sales_rate",
      "statistical_confidence_interval",
      "inventory_depletion_percentage",
    ]);
  });

  it("does not invent a percentage when the variant universe is unknown", () => {
    const summary = summarizeEstablishedAvailability({
      universe: variantUniverseFromSource({ sourceEstablishedVariantKeys: null }),
      assessments: [
        { variantKey: "known-row", state: "UNAVAILABLE" },
        { variantKey: "other-row", state: "AVAILABLE" },
      ],
    });
    assert.equal(summary.totalKnownVariantSlots, null);
    assert.equal(summary.observedUnavailabilityRange, null);
    assert.equal(summary.evidenceCoverage.universeEstablished, false);
    assert.equal(summary.evidenceCoverage.complete, false);
    assert.equal(summary.observedUnavailableCount, 1);
    const source = readFileSync(path.join(WSI_DIR, "fashionEvidence.ts"), "utf8");
    assert.equal(source.includes("flatMap"), false);
    assert.equal(source.toLowerCase().includes("cartesian"), false);
  });

  it("withholds the range when an established slot was not observed", () => {
    const universe = variantUniverseFromSource({
      sourceEstablishedVariantKeys: ["a", "b"],
    });
    const summary = summarizeEstablishedAvailability({
      universe,
      assessments: [{ variantKey: "a", state: "UNAVAILABLE" }],
    });
    assert.equal(summary.totalKnownVariantSlots, 2);
    assert.equal(summary.notObservedCount, 1);
    assert.equal(summary.observedUnavailabilityRange, null);
    assert.equal(summary.evidenceCoverage.complete, false);
  });
});

describe("source capabilities and experimental stock", () => {
  it("classifies Toscane from the reconnaissance and leaves other retailers untested", () => {
    assert.equal(sourceCapability({ registeredSourceId: "toscane", capabilityId: "family_identity" })?.availability, "CONFIRMED");
    assert.equal(sourceCapability({ registeredSourceId: "toscane", capabilityId: "variant_matrix_consistency" })?.availability, "AMBIGUOUS");
    assert.equal(sourceCapability({ registeredSourceId: "toscane", capabilityId: "reference_price_field" })?.availability, "PARTIALLY_AVAILABLE");
    assert.equal(sourceCapability({ registeredSourceId: "toscane", capabilityId: "variant_specific_price_field" })?.availability, "PARTIALLY_AVAILABLE");
    assert.equal(sourceCapability({ registeredSourceId: "toscane", capabilityId: "promotional_type_field" })?.availability, "PARTIALLY_AVAILABLE");
    assert.equal(sourceCapability({ registeredSourceId: "toscane", capabilityId: "sheet_level_stock_integer" })?.availability, "AMBIGUOUS");
    assert.equal(sourceCapability({ registeredSourceId: "toscane", capabilityId: "launch_date" })?.availability, "NOT_FOUND");
    assert.equal(sourceCapability({ registeredSourceId: "toscane", capabilityId: "verified_sales_ranking" })?.availability, "NOT_FOUND");
    const popularity = sourceCapability({
      registeredSourceId: "toscane",
      capabilityId: "popularity_listing_order",
    });
    assert.equal(popularity?.availability, "CONFIRMED");
    assert.equal(popularity?.claims.verifiedSales, false);
    assert.equal(popularity?.implementationStatus, "not_implemented");
    assert.equal(popularity?.predictiveValidity, "not_claimed");
    for (const source of MONITOR_SOURCES) {
      if (source.id === "toscane") continue;
      const declarations = listSourceCapabilityDeclarations().filter(
        (item) => item.registeredSourceId === source.id,
      );
      assert.equal(declarations.length > 0, true);
      assert.equal(declarations.every((item) => item.availability === "NOT_TESTED"), true);
    }
  });

  it("isolates experimental sheet stock and the constant variant integer", () => {
    const sheets = toscane9330ExperimentalStock();
    assert.deepEqual(
      sheets.map((sheet) => sheet.rawInteger),
      [146, 144],
    );
    for (const sheet of sheets) {
      assert.equal(sheet.semanticStatus, "unresolved");
      assert.equal(sheet.scoringEligible, false);
      assert.equal(sheet.customerFacing, false);
      assert.equal(sheet.salesObservation, false);
      assert.equal(sheet.verifiedInventoryQuantity, false);
      assert.equal(sheet.sourceContext.sheetOptionId, "0");
    }
    const resolution = JSON.stringify(resolveToscane9330Conflict(1000));
    assert.equal(resolution.includes("146"), false);
    assert.equal(resolution.includes("144"), false);
    assert.equal(resolution.includes("stock"), false);
    assert.deepEqual(excludeVariantStockInteger(10), {
      commercialInterpretation: "excluded",
      reason: "constant_or_uninterpreted_variant_integer",
      rawInteger: 10,
    });
    const isolated = experimentalSheetStock({
      rawInteger: 146,
      selectedColorId: "2",
      acquiredAt: "2026-12-09T14:01:05.000Z",
      contextId: "color-page-2",
    });
    assert.equal(isolated.recordType, "experimental_sheet_stock");
    assert.equal(JSON.stringify(isolated).includes("customerFacing\":false"), true);
  });
});

describe("merchandising positions", () => {
  it("derives card positions without treating a color card as a family rank or as sales", () => {
    assert.deepEqual(absoluteCardPosition({ pageNumber: 1, withinPagePosition: 4, priorPageCardCounts: null }), {
      kind: "absolute_card_position",
      position: 4,
    });
    assert.deepEqual(
      absoluteCardPosition({ pageNumber: 2, withinPagePosition: 3, priorPageCardCounts: [48] }),
      { kind: "absolute_card_position", position: 51 },
    );
    assert.deepEqual(
      absoluteCardPosition({ pageNumber: 2, withinPagePosition: 3, priorPageCardCounts: null }),
      { kind: "withheld", reason: "incomplete_coverage" },
    );
    const cards = [
      { familyId: "9330", colorId: "2", absolutePosition: 5 },
      { familyId: "9330", colorId: "12", absolutePosition: 20 },
      { familyId: "100", colorId: "1", absolutePosition: 6 },
    ];
    assert.equal(bestFamilyCardPosition(cards, "9330"), 5);
    assert.equal(medianFamilyCardPosition(cards, "9330"), 12.5);
    assert.deepEqual(uniqueFamilyFirstOccurrence(cards), [
      { familyId: "9330", absolutePosition: 5, derived: true },
      { familyId: "100", absolutePosition: 6, derived: true },
    ]);
    assert.equal(uniqueFamilyFirstOccurrence(cards)[0]?.absolutePosition, 5);
    assert.notEqual(cards.length, uniqueFamilyFirstOccurrence(cards).length);
    assert.equal(familyRepresentationInTopN({ cards, topN: 10, coverageComplete: false }).kind, "withheld");
  });
});

describe("existing bestseller score", () => {
  it("preserves methodology version 1", () => {
    assert.equal(BESTSELLER_SCORE_CONTRACT.methodologyVersion, 1);
    assert.equal(BESTSELLER_SCORE_CONTRACT.compositeScore, false);
    assert.equal(BESTSELLER_SCORE_CONTRACT.input, "distinct_color_or_pattern_count");
    assert.equal(BESTSELLER_SCORE_CONTRACT.sizesIncluded, false);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(4)?.score, 5);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(3)?.score, 4);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(2)?.score, 3);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(1), null);
    assert.equal(bestsellerScoreForDistinctColorPatternCount(0), null);
  });
});
