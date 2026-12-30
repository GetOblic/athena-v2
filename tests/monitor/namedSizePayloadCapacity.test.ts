/**
 * M11.3 / M11.3A weekly payload capacity for optional size and colour labels.
 * Application JSON bytes use Buffer.byteLength(JSON.stringify(payload)).
 * PostgreSQL remains independently bounded by octet_length(payload::text).
 * Those two serializations are not assumed identical.
 * Synthetic fixtures only. Not genuine production validation.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import { createMemoryMonitorStore } from "../../services/monitor/monitorMemoryStore";
import { categoryKeyFromUrl } from "../../services/monitor/monitorWebsiteIdentity";
import {
  WEEKLY_PAYLOAD_MAX_BYTES,
  assertWeeklyRecord,
  buildMissingProductRecord,
  qualifyWeeklyRecordForPersistence,
  weeklyPayloadByteMeasurements,
  weeklyPayloadCapacityQualification,
  weeklyPayloadNumericSerializationQualified,
  weeklyProductFromObserved,
  weeklyRefusalLogFields,
  withoutOptionalDescriptiveEnrichment,
  type WeeklyColourLabelMap,
  type WeeklyProductRecord,
  type WeeklyVariantFact,
} from "../../services/monitor/wsi/weeklyIndicator";
import { ORG_A, ORG_B } from "./helpers";

const SOURCE = "44444444-4444-4444-8444-444444444444";
const CYCLE_AT = "2026-12-15T08:00:00.000Z";
const PANTALONS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";

type Fixture = {
  name: string;
  colors: number;
  variants: number;
  size: string | null;
  colour: string | null;
};

type EnrichmentMode = "plain" | "size" | "colour" | "both";

function colourId(index: number): string {
  return `c${index + 1}`;
}

function colourLabel(index: number, fixture: Fixture): string {
  return fixture.colour ?? `COLOR-${index + 1}`;
}

function build(input: Fixture, mode: EnrichmentMode): WeeklyProductRecord {
  const colorIds = Array.from({ length: input.colors }, (_, index) => colourId(index));
  const variants: WeeklyVariantFact[] = Array.from({ length: input.variants }, (_, index) => {
    const color = colorIds[index % input.colors]!;
    const optionId = `s${Math.floor(index / input.colors) + 1}`;
    return {
      optionId,
      ref: null,
      colorId: color,
      state: index % 3 === 0 ? "UNAVAILABLE" : "AVAILABLE",
      ...((mode === "size" || mode === "both") && input.size ? { size: input.size } : {}),
    };
  });
  const colorLabels: WeeklyColourLabelMap | undefined =
    mode === "colour" || mode === "both"
      ? Object.fromEntries(colorIds.map((id, index) => [id, colourLabel(index, input)]))
      : undefined;
  return weeklyProductFromObserved({
    id: `cap-${input.name}-${mode}`,
    sourceId: SOURCE,
    registeredSourceId: "toscane",
    familyId: input.name,
    canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-cap-coul-1.htm",
    cycleKey: "2026-W51",
    acquiredAt: CYCLE_AT,
    categoryKeys: [categoryKeyFromUrl(PANTALONS)],
    coverageStatus: "complete",
    colorIds,
    colorLabels,
    priceAmount: "69.00",
    currency: "EUR",
    variantRows: null,
    variants,
    popularity: null,
    prior: null,
    finalizedAt: CYCLE_AT,
    createdAt: CYCLE_AT,
  });
}

function bytes(record: WeeklyProductRecord): number {
  return weeklyPayloadByteMeasurements(record.payload).applicationBytes;
}

function sqlBound(record: WeeklyProductRecord): number {
  return weeklyPayloadByteMeasurements(record.payload).sqlCompatibleUpperBound;
}

function padTo(record: WeeklyProductRecord, target: number): WeeklyProductRecord {
  const current = bytes(record);
  assert.ok(current <= target, `${record.familyId} is already ${current} bytes`);
  const colors = record.payload.colors ?? {
    ids: [],
    count: 0,
    acquiredAt: CYCLE_AT,
    origin: "observed" as const,
  };
  record.payload.colors = {
    ...colors,
    ids: [...colors.ids, "x"],
    count: colors.ids.length + 1,
  };
  const ids = record.payload.colors.ids;
  const gap = target - bytes(record);
  if (gap > 0) ids[ids.length - 1] = `${ids[ids.length - 1]}${"x".repeat(gap)}`;
  while (bytes(record) > target && ids[ids.length - 1]!.length > 1) {
    ids[ids.length - 1] = ids[ids.length - 1]!.slice(0, -1);
  }
  while (bytes(record) < target) {
    ids[ids.length - 1] = `${ids[ids.length - 1]}x`;
  }
  assert.equal(bytes(record), target, `${record.familyId} padded to ${bytes(record)} rather than ${target}`);
  return record;
}

function repeatedPerVariantBytes(record: WeeklyProductRecord): number {
  const labels = record.payload.colorLabels ?? {};
  const repeated = {
    ...record.payload,
    variants: (record.payload.variants ?? []).map((variant) => ({
      ...variant,
      colorLabel: labels[variant.colorId] ?? null,
    })),
  };
  delete (repeated as { colorLabels?: unknown }).colorLabels;
  return Buffer.byteLength(JSON.stringify(repeated));
}

function validatorOutcome(record: WeeklyProductRecord): string {
  try {
    assertWeeklyRecord(record);
    return "accepted";
  } catch {
    return "rejected";
  }
}

const FIXTURES: Fixture[] = [
  { name: "small", colors: 1, variants: 4, size: "M", colour: "NOIR" },
  { name: "typical", colors: 4, variants: 24, size: "38", colour: "ANTHRACITE" },
  { name: "large", colors: 8, variants: 64, size: "40", colour: "MARINE" },
  { name: "high-colour", colors: 16, variants: 48, size: "M", colour: "ANTHRACITE" },
  { name: "high-variant", colors: 6, variants: 80, size: "42", colour: "NOIR" },
  { name: "long-label", colors: 4, variants: 24, size: "Longue-étiquette-de-taille-source", colour: "Longue-étiquette-de-couleur-source" },
  { name: "unicode", colors: 4, variants: 24, size: "Μέγεθος-大", colour: "Ανθρακί-藍" },
  { name: "escaped", colors: 2, variants: 8, size: 'M"32', colour: 'NOIR "SPECIAL"' },
];

describe("M11.3 named size payload capacity", () => {
  it("measures representative payloads against the 32768-byte bound", () => {
    const rows: Array<Record<string, string | number>> = [];
    for (const fixture of FIXTURES) {
      const original = build(fixture, "plain");
      const updated = build(fixture, "size");
      const originalBytes = bytes(original);
      const updatedBytes = bytes(updated);
      let validator = "accepted";
      try {
        assertWeeklyRecord(original);
        assertWeeklyRecord(updated);
      } catch {
        validator = "rejected";
      }
      rows.push({
        fixture: fixture.name,
        variants: fixture.variants,
        original: originalBytes,
        updated: updatedBytes,
        incremental: updatedBytes - originalBytes,
        remaining: WEEKLY_PAYLOAD_MAX_BYTES - updatedBytes,
        validator,
      });
      assert.equal(updatedBytes <= WEEKLY_PAYLOAD_MAX_BYTES, true);
      assert.equal(validator, "accepted");
    }

    const near = padTo(build({ name: "near", colors: 4, variants: 24, size: "38", colour: "ANTHRACITE" }, "plain"), WEEKLY_PAYLOAD_MAX_BYTES - 16);
    const nearUpdated = padTo(build({ name: "near", colors: 4, variants: 24, size: "38", colour: "ANTHRACITE" }, "size"), WEEKLY_PAYLOAD_MAX_BYTES);
    rows.push({
      fixture: "near-boundary",
      variants: 24,
      original: bytes(near),
      updated: bytes(nearUpdated),
      incremental: bytes(nearUpdated) - bytes(near),
      remaining: WEEKLY_PAYLOAD_MAX_BYTES - bytes(nearUpdated),
      validator: "accepted",
    });
    assertWeeklyRecord(near);
    assertWeeklyRecord(nearUpdated);

    const atLimit = padTo(build({ name: "exact", colors: 2, variants: 8, size: "M", colour: "NOIR" }, "size"), WEEKLY_PAYLOAD_MAX_BYTES);
    assert.equal(bytes(atLimit), WEEKLY_PAYLOAD_MAX_BYTES);
    assertWeeklyRecord(atLimit);
    rows.push({
      fixture: "exact-boundary",
      variants: 8,
      original: WEEKLY_PAYLOAD_MAX_BYTES,
      updated: WEEKLY_PAYLOAD_MAX_BYTES,
      incremental: 0,
      remaining: 0,
      validator: "accepted",
    });

    const over = padTo(build({ name: "over", colors: 2, variants: 8, size: "M", colour: "NOIR" }, "size"), WEEKLY_PAYLOAD_MAX_BYTES);
    over.payload.colors!.ids = [
      ...over.payload.colors!.ids.slice(0, -1),
      `${over.payload.colors!.ids.at(-1)}x`,
    ];
    assert.equal(bytes(over), WEEKLY_PAYLOAD_MAX_BYTES + 1);
    assert.throws(() => assertWeeklyRecord(over));
    rows.push({
      fixture: "over-boundary",
      variants: 8,
      original: WEEKLY_PAYLOAD_MAX_BYTES + 1,
      updated: WEEKLY_PAYLOAD_MAX_BYTES + 1,
      incremental: 0,
      remaining: -1,
      validator: "rejected",
    });

    const closePlain = padTo(build({ name: "close-plain", colors: 4, variants: 24, size: "38", colour: "ANTHRACITE" }, "plain"), WEEKLY_PAYLOAD_MAX_BYTES);
    const closeSized = build({ name: "close-plain", colors: 4, variants: 24, size: "38", colour: "ANTHRACITE" }, "size");
    closeSized.payload.colors = closePlain.payload.colors;
    const closeSizedBytes = bytes(closeSized);
    rows.push({
      fixture: "close-plain-plus-size",
      variants: 24,
      original: bytes(closePlain),
      updated: closeSizedBytes,
      incremental: closeSizedBytes - bytes(closePlain),
      remaining: WEEKLY_PAYLOAD_MAX_BYTES - closeSizedBytes,
      validator: closeSizedBytes <= WEEKLY_PAYLOAD_MAX_BYTES ? "accepted" : "rejected",
    });
    if (closeSizedBytes > WEEKLY_PAYLOAD_MAX_BYTES) {
      assert.throws(() => assertWeeklyRecord(closeSized));
    }

    console.log(JSON.stringify(rows, null, 2));
  });
});

describe("M11.3A optional colour and size payload capacity", () => {
  it("measures compact colour labels, combined enrichment, and capacity fallback", () => {
    const rows: Array<Record<string, string | number>> = [];
    for (const fixture of FIXTURES) {
      const mandatory = build(fixture, "plain");
      const sizeOnly = build(fixture, "size");
      const colourOnly = build(fixture, "colour");
      const combined = build(fixture, "both");
      const qualified = qualifyWeeklyRecordForPersistence(combined);
      const retained = qualified.record as WeeklyProductRecord;
      const sqlStatus =
        sqlBound(combined) <= WEEKLY_PAYLOAD_MAX_BYTES ? "qualified" : "sql_upper_bound_exceeded";
      rows.push({
        fixture: fixture.name,
        variants: fixture.variants,
        colours: fixture.colors,
        mandatory: bytes(mandatory),
        sizeOnly: bytes(sizeOnly),
        colourOnly: bytes(colourOnly),
        combined: bytes(combined),
        sqlCompatibleUpperBound: sqlBound(combined),
        sqlQualification: sqlStatus,
        retained: bytes(retained),
        enrichment: qualified.enrichment,
        validator: validatorOutcome(retained),
        compactColour: bytes(colourOnly),
        repeatedPerVariant: repeatedPerVariantBytes(colourOnly),
      });
      assert.equal(bytes(mandatory) <= WEEKLY_PAYLOAD_MAX_BYTES, true);
      assert.equal(qualified.enrichment, "retained");
      assert.equal(validatorOutcome(retained), "accepted");
      assert.equal(bytes(colourOnly) < repeatedPerVariantBytes(colourOnly) || fixture.colors === fixture.variants, true);
      assert.doesNotThrow(() => assertWeeklyRecord(mandatory));
    }

    const typical = FIXTURES.find((fixture) => fixture.name === "typical")!;
    const highColour = FIXTURES.find((fixture) => fixture.name === "high-colour")!;
    const highVariant = FIXTURES.find((fixture) => fixture.name === "high-variant")!;
    assert.equal(bytes(build(highColour, "colour")) < repeatedPerVariantBytes(build(highColour, "colour")), true);
    assert.equal(bytes(build(highVariant, "colour")) < repeatedPerVariantBytes(build(highVariant, "colour")), true);
    assert.equal(bytes(build(typical, "colour")) < repeatedPerVariantBytes(build(typical, "colour")), true);

    const closeMandatory = padTo(
      build({ name: "close-mandatory", colors: 4, variants: 24, size: "38", colour: "ANTHRACITE" }, "plain"),
      WEEKLY_PAYLOAD_MAX_BYTES,
    );
    const closeEnriched = build({ name: "close-mandatory", colors: 4, variants: 24, size: "38", colour: "ANTHRACITE" }, "both");
    closeEnriched.payload.colors = closeMandatory.payload.colors;
    rows.push({
      fixture: "mandatory-close-to-boundary",
      variants: 24,
      colours: 1,
      mandatory: bytes(closeMandatory),
      sizeOnly: bytes(closeEnriched),
      colourOnly: bytes(closeEnriched),
      combined: bytes(closeEnriched),
      sqlCompatibleUpperBound: sqlBound(closeEnriched),
      sqlQualification: sqlBound(closeEnriched) <= WEEKLY_PAYLOAD_MAX_BYTES ? "qualified" : "sql_upper_bound_exceeded",
      retained: bytes(closeMandatory),
      enrichment: "rejected",
      validator: validatorOutcome(closeMandatory),
      compactColour: 0,
      repeatedPerVariant: 0,
    });
    // A 32768-byte mandatory application payload is not a database-qualified fallback.
    assert.equal(bytes(closeMandatory), WEEKLY_PAYLOAD_MAX_BYTES);
    assert.equal(sqlBound(closeMandatory) > WEEKLY_PAYLOAD_MAX_BYTES, true);
    assert.doesNotThrow(() => assertWeeklyRecord(closeMandatory));
    assert.throws(() => qualifyWeeklyRecordForPersistence(closeEnriched));
    assert.throws(() => qualifyWeeklyRecordForPersistence(closeMandatory));

    const exact = padTo(
      build({ name: "exact-enriched", colors: 2, variants: 8, size: "M", colour: "NOIR" }, "both"),
      WEEKLY_PAYLOAD_MAX_BYTES,
    );
    const exactMandatory = withoutOptionalDescriptiveEnrichment(exact);
    rows.push({
      fixture: "enriched-exact-application-boundary",
      variants: 8,
      colours: 1,
      mandatory: bytes(exactMandatory),
      sizeOnly: bytes(exact),
      colourOnly: bytes(exact),
      combined: bytes(exact),
      sqlCompatibleUpperBound: sqlBound(exact),
      sqlQualification: sqlBound(exact) <= WEEKLY_PAYLOAD_MAX_BYTES ? "qualified" : "sql_upper_bound_exceeded",
      retained: bytes(exactMandatory),
      enrichment: sqlBound(exactMandatory) <= WEEKLY_PAYLOAD_MAX_BYTES ? "withheld" : "rejected",
      validator: validatorOutcome(exactMandatory),
      compactColour: 0,
      repeatedPerVariant: 0,
    });
    assert.equal(bytes(exact), WEEKLY_PAYLOAD_MAX_BYTES);
    if (sqlBound(exactMandatory) <= WEEKLY_PAYLOAD_MAX_BYTES) {
      const exactQualified = qualifyWeeklyRecordForPersistence(exact);
      assert.equal(exactQualified.enrichment, "withheld");
      assert.doesNotThrow(() => assertWeeklyRecord(exactQualified.record));
    } else {
      assert.throws(() => qualifyWeeklyRecordForPersistence(exact));
    }

    const over = padTo(
      build({ name: "over-enriched", colors: 2, variants: 8, size: "M", colour: "NOIR" }, "both"),
      WEEKLY_PAYLOAD_MAX_BYTES,
    );
    over.payload.colors!.ids = [...over.payload.colors!.ids.slice(0, -1), `${over.payload.colors!.ids.at(-1)}x`];
    const overMandatory = withoutOptionalDescriptiveEnrichment(over);
    rows.push({
      fixture: "enriched-exceeds-boundary",
      variants: 8,
      colours: 1,
      mandatory: bytes(overMandatory),
      sizeOnly: bytes(over),
      colourOnly: bytes(over),
      combined: bytes(over),
      sqlCompatibleUpperBound: sqlBound(over),
      sqlQualification: "sql_upper_bound_exceeded",
      retained: bytes(overMandatory),
      enrichment: sqlBound(overMandatory) <= WEEKLY_PAYLOAD_MAX_BYTES ? "withheld" : "rejected",
      validator: validatorOutcome(overMandatory),
      compactColour: 0,
      repeatedPerVariant: 0,
    });
    assert.equal(bytes(over) > WEEKLY_PAYLOAD_MAX_BYTES, true);
    if (sqlBound(overMandatory) <= WEEKLY_PAYLOAD_MAX_BYTES && bytes(overMandatory) <= WEEKLY_PAYLOAD_MAX_BYTES) {
      const overQualified = qualifyWeeklyRecordForPersistence(over);
      assert.equal(overQualified.enrichment, "withheld");
      assert.doesNotThrow(() => assertWeeklyRecord(overQualified.record));
    } else {
      assert.throws(() => qualifyWeeklyRecordForPersistence(over));
    }

    const mandatoryOver = padTo(
      build({ name: "mandatory-over", colors: 2, variants: 8, size: "M", colour: "NOIR" }, "plain"),
      WEEKLY_PAYLOAD_MAX_BYTES,
    );
    mandatoryOver.payload.colors!.ids = [
      ...mandatoryOver.payload.colors!.ids.slice(0, -1),
      `${mandatoryOver.payload.colors!.ids.at(-1)}x`,
    ];
    const mandatoryOverEnriched = build({ name: "mandatory-over", colors: 2, variants: 8, size: "M", colour: "NOIR" }, "both");
    mandatoryOverEnriched.payload.colors = mandatoryOver.payload.colors;
    rows.push({
      fixture: "mandatory-exceeds-boundary",
      variants: 8,
      colours: 1,
      mandatory: bytes(mandatoryOver),
      sizeOnly: bytes(mandatoryOverEnriched),
      colourOnly: bytes(mandatoryOverEnriched),
      combined: bytes(mandatoryOverEnriched),
      sqlCompatibleUpperBound: sqlBound(mandatoryOverEnriched),
      sqlQualification: "sql_upper_bound_exceeded",
      retained: bytes(mandatoryOverEnriched),
      enrichment: "rejected",
      validator: "rejected",
      compactColour: 0,
      repeatedPerVariant: 0,
    });
    assert.throws(() => qualifyWeeklyRecordForPersistence(mandatoryOverEnriched));
    assert.throws(() => assertWeeklyRecord(mandatoryOver));

    console.log(JSON.stringify(rows, null, 2));
  });
});

const POSTGRESQL_REFERENCE_MEASUREMENTS = {
  typicalMandatory: 2633,
  typicalEnriched: 3066,
  boundaryMandatory: 33043,
  boundaryEnriched: 33476,
  unicodeEnriched: 3482,
  escapedEnriched: 1520,
} as const;

function refusal(run: () => void): MonitorOperationError {
  try {
    run();
  } catch (error) {
    assert.equal(error instanceof MonitorOperationError, true);
    return error as MonitorOperationError;
  }
  throw new Error("expected a weekly refusal");
}

function padToSqlCompatible(record: WeeklyProductRecord, target: number): WeeklyProductRecord {
  const colors = record.payload.colors ?? {
    ids: [],
    count: 0,
    acquiredAt: CYCLE_AT,
    origin: "observed" as const,
  };
  record.payload.colors = {
    ...colors,
    ids: colors.ids.length > 0 ? [...colors.ids] : ["x"],
    count: colors.ids.length > 0 ? colors.ids.length : 1,
  };
  const ids = record.payload.colors.ids;
  const gap = target - sqlBound(record);
  if (gap > 0) ids[ids.length - 1] = `${ids[ids.length - 1]}${"x".repeat(gap)}`;
  while (sqlBound(record) > target && ids[ids.length - 1]!.length > 1) {
    ids[ids.length - 1] = ids[ids.length - 1]!.slice(0, -1);
  }
  while (sqlBound(record) < target && bytes(record) < WEEKLY_PAYLOAD_MAX_BYTES) {
    ids[ids.length - 1] = `${ids[ids.length - 1]}x`;
  }
  assert.equal(sqlBound(record) <= target, true);
  return record;
}

describe("M11.4C final persistence capacity alignment", () => {
  it("matches the CTO PostgreSQL reference measurements for the six comparable fixtures", () => {
    const typical = FIXTURES.find((fixture) => fixture.name === "typical")!;
    const unicode = FIXTURES.find((fixture) => fixture.name === "unicode")!;
    const escaped = FIXTURES.find((fixture) => fixture.name === "escaped")!;
    const typicalMandatory = build(typical, "plain");
    const typicalEnriched = build(typical, "both");
    const unicodeEnriched = build(unicode, "both");
    const escapedEnriched = build(escaped, "both");
    const closeMandatory = padTo(
      build({ name: "close-mandatory", colors: 4, variants: 24, size: "38", colour: "ANTHRACITE" }, "plain"),
      WEEKLY_PAYLOAD_MAX_BYTES,
    );
    const closeEnriched = build({ name: "close-mandatory", colors: 4, variants: 24, size: "38", colour: "ANTHRACITE" }, "both");
    closeEnriched.payload.colors = closeMandatory.payload.colors;

    assert.equal(sqlBound(typicalMandatory), POSTGRESQL_REFERENCE_MEASUREMENTS.typicalMandatory);
    assert.equal(sqlBound(typicalEnriched), POSTGRESQL_REFERENCE_MEASUREMENTS.typicalEnriched);
    assert.equal(sqlBound(closeMandatory), POSTGRESQL_REFERENCE_MEASUREMENTS.boundaryMandatory);
    assert.equal(sqlBound(closeEnriched), POSTGRESQL_REFERENCE_MEASUREMENTS.boundaryEnriched);
    assert.equal(sqlBound(unicodeEnriched), POSTGRESQL_REFERENCE_MEASUREMENTS.unicodeEnriched);
    assert.equal(sqlBound(escapedEnriched), POSTGRESQL_REFERENCE_MEASUREMENTS.escapedEnriched);
    assert.equal(weeklyPayloadCapacityQualification(typicalMandatory.payload).qualification, "qualified");
    assert.equal(weeklyPayloadCapacityQualification(typicalEnriched.payload).qualification, "qualified");
  });

  it("retains qualified enrichment and falls back only when mandatory database capacity qualifies", () => {
    const typical = build(FIXTURES.find((fixture) => fixture.name === "typical")!, "both");
    const retained = qualifyWeeklyRecordForPersistence(typical);
    assert.equal(retained.enrichment, "retained");
    assert.equal((retained.record as WeeklyProductRecord).payload.colorLabels?.c1, "ANTHRACITE");
    assert.equal((retained.record as WeeklyProductRecord).payload.variants?.[0]?.size, "38");
    assert.equal(retained.capacityDiagnostic, null);

    const mandatory = padToSqlCompatible(
      build({ name: "fallback-mandatory", colors: 4, variants: 24, size: "38", colour: "ANTHRACITE" }, "plain"),
      WEEKLY_PAYLOAD_MAX_BYTES,
    );
    const enriched = build({ name: "fallback-mandatory", colors: 4, variants: 24, size: "38", colour: "ANTHRACITE" }, "both");
    enriched.payload.colors = {
      ...mandatory.payload.colors!,
      ids: [...mandatory.payload.colors!.ids],
    };
    assert.equal(sqlBound(mandatory) <= WEEKLY_PAYLOAD_MAX_BYTES, true);
    assert.equal(sqlBound(enriched) > WEEKLY_PAYLOAD_MAX_BYTES, true);
    const fallback = qualifyWeeklyRecordForPersistence(enriched);
    assert.equal(fallback.enrichment, "withheld");
    assert.equal(fallback.diagnostic?.outcome, "mandatory_candidate_selected");
    assert.equal(fallback.diagnostic?.reason, "optional_enrichment_capacity");
    assert.equal((fallback.record as WeeklyProductRecord).payload.colorLabels, undefined);
    assert.equal((fallback.record as WeeklyProductRecord).payload.variants?.[0]?.size, undefined);
    assert.equal((fallback.record as WeeklyProductRecord).payload.price?.amount, "69.00");
    assert.equal((fallback.record as WeeklyProductRecord).payload.colors?.ids.join(""), mandatory.payload.colors?.ids.join(""));
    assert.equal(fallback.record.coverageStatus, "complete");
    assert.equal(sqlBound(fallback.record as WeeklyProductRecord) <= WEEKLY_PAYLOAD_MAX_BYTES, true);
  });

  it("refuses a mandatory candidate whose application size qualifies but database-compatible size does not", () => {
    const mandatory = padTo(
      build({ name: "mandatory-application-boundary", colors: 4, variants: 24, size: "38", colour: "ANTHRACITE" }, "plain"),
      WEEKLY_PAYLOAD_MAX_BYTES,
    );
    assert.equal(bytes(mandatory), WEEKLY_PAYLOAD_MAX_BYTES);
    assert.doesNotThrow(() => assertWeeklyRecord(mandatory));
    assert.equal(sqlBound(mandatory), POSTGRESQL_REFERENCE_MEASUREMENTS.boundaryMandatory);
    const error = refusal(() => qualifyWeeklyRecordForPersistence(mandatory));
    assert.equal(error.metadata?.reason, "payload_database_capacity");
    assert.equal(error.metadata?.payloadBytes, WEEKLY_PAYLOAD_MAX_BYTES);
    assert.equal(error.metadata?.sqlCompatibleBytes, POSTGRESQL_REFERENCE_MEASUREMENTS.boundaryMandatory);
    assert.equal(error.metadata?.payloadLimit, WEEKLY_PAYLOAD_MAX_BYTES);
    assert.equal(error.metadata?.persistenceAttempted, false);
    assert.equal(error.metadata?.capacityQualification, "qualified");
    const log = weeklyRefusalLogFields(error);
    assert.equal(log.persistenceAttempted, false);
    assert.equal(log.sqlCompatibleBytes, POSTGRESQL_REFERENCE_MEASUREMENTS.boundaryMandatory);
    assert.equal(JSON.stringify(log).includes("ANTHRACITE"), false);
  });

  it("keeps structural invalidity distinct from capacity refusal", () => {
    const invalid = build({ name: "structural", colors: 2, variants: 8, size: "M", colour: "NOIR" }, "plain");
    invalid.cycleKey = "2026-13";
    const error = refusal(() => qualifyWeeklyRecordForPersistence(invalid));
    assert.equal(error.metadata?.reason, "cycle_key");
    assert.notEqual(error.metadata?.reason, "payload_database_capacity");
    assert.notEqual(error.metadata?.reason, "payload_too_large");
  });

  it("does not treat unqualified numeric measurements as database-compatible refusals", () => {
    const record = build({ name: "numeric", colors: 2, variants: 8, size: "M", colour: "NOIR" }, "plain");
    record.payload.colors = {
      ids: ["c1", "c2"],
      count: 1.5,
      acquiredAt: CYCLE_AT,
      origin: "observed",
    };
    assert.equal(weeklyPayloadNumericSerializationQualified(record.payload), false);
    const qualification = weeklyPayloadCapacityQualification(record.payload);
    assert.equal(qualification.qualification, "unqualified");
    assert.equal(qualification.databaseCompatibleBytes, null);
    const exponent = { n: 1e21 };
    assert.equal(weeklyPayloadNumericSerializationQualified(exponent), false);
    assert.equal(weeklyPayloadNumericSerializationQualified({ v: 1, count: 4, position: 3, denominator: 20 }), true);
    assert.equal(weeklyPayloadNumericSerializationQualified({ amount: "69.00" }), true);

    const qualified = qualifyWeeklyRecordForPersistence(record);
    assert.equal(qualified.enrichment, "absent");
    assert.equal(qualified.capacityDiagnostic?.reason, "capacity_qualification_unresolved");
    assert.equal(qualified.capacityDiagnostic?.capacityQualification, "unqualified");
    assert.equal(qualified.capacityDiagnostic?.databaseCompatibleBytes, null);
    assert.equal(qualified.capacityDiagnostic?.persistenceAttempted, false);
    assert.equal(qualified.record, record);
  });

  it("does not persist twice, truncate mandatory evidence, or drop historical and missing-product compatibility", async () => {
    const store = createMemoryMonitorStore();
    const typical = build(FIXTURES.find((fixture) => fixture.name === "typical")!, "both");
    typical.organizationId = ORG_A;
    let saves = 0;
    const save = store.saveWeeklyIndicator.bind(store);
    store.saveWeeklyIndicator = async (record) => {
      saves += 1;
      return save(record);
    };
    const qualified = qualifyWeeklyRecordForPersistence(typical);
    assert.equal(saves, 0);
    await store.saveWeeklyIndicator(qualified.record);
    assert.equal(saves, 1);
    const stored = await store.listWeeklyProductIndicators(SOURCE, typical.cycleKey, ORG_A);
    assert.equal(stored.length, 1);
    assert.equal(stored[0]?.recordKind === "product" ? stored[0].payload.price?.amount : null, "69.00");
    assert.equal((await store.listWeeklyProductIndicators(SOURCE, typical.cycleKey, ORG_B)).length, 0);

    const historical = build({ name: "historical", colors: 2, variants: 4, size: null, colour: null }, "plain");
    assert.equal(historical.payload.colorLabels, undefined);
    assert.equal(historical.payload.variants?.[0]?.size, undefined);
    const historicalQualified = qualifyWeeklyRecordForPersistence(historical);
    assert.equal(historicalQualified.enrichment, "absent");
    assert.doesNotThrow(() => assertWeeklyRecord(historicalQualified.record));

    const missing = buildMissingProductRecord({
      id: "missing-1",
      sourceId: SOURCE,
      registeredSourceId: "toscane",
      familyId: "missing-family",
      canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-missing-coul-1.htm",
      cycleKey: "2026-W51",
      categoryKeys: [categoryKeyFromUrl(PANTALONS)],
      coverageStatus: "complete",
      createdAt: CYCLE_AT,
      finalizedAt: CYCLE_AT,
    });
    const missingQualified = qualifyWeeklyRecordForPersistence(missing);
    assert.equal(missingQualified.enrichment, "absent");
    assert.equal(missingQualified.record.observationOutcome, "missing");
    assert.doesNotThrow(() => assertWeeklyRecord(missingQualified.record));
  });
});
