/**
 * M10.10A weekly payload capacity.
 * Application JSON bytes use Buffer.byteLength(JSON.stringify(payload)).
 * PostgreSQL remains independently bounded by octet_length(payload::text).
 * Those two serializations are not assumed identical.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import { categoryKeyFromUrl } from "../../services/monitor/monitorWebsiteIdentity";
import {
  WEEKLY_PAYLOAD_MAX_BYTES,
  assertWeeklyRecord,
  rejectOversizedWeeklyPayload,
  weeklyProductFromObserved,
  type WeeklyProductRecord,
} from "../../services/monitor/wsi/weeklyIndicator";

const SOURCE = "44444444-4444-4444-8444-444444444444";
const CYCLE = "2026-W53";
const PANTALONS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const CREATED = "2026-12-29T13:40:00.000Z";
const ACQUIRED = "2026-12-29T13:43:07.243Z";
const PREVIOUS_LIMIT = 12288;
const OBSERVED_REFUSAL_BYTES = 14667;

function product(): WeeklyProductRecord {
  return weeklyProductFromObserved({
    id: "55555555-5555-4555-8555-555555555555",
    sourceId: SOURCE,
    registeredSourceId: "pamela-scott",
    familyId: "joggers-1",
    canonicalUrl: "https://www.pamelascott.com/products/joggers-1",
    cycleKey: CYCLE,
    acquiredAt: ACQUIRED,
    categoryKeys: [categoryKeyFromUrl(PANTALONS)],
    coverageStatus: "complete",
    colorIds: ["12"],
    priceAmount: "59.95",
    currency: "EUR",
    variantRows: null,
    popularity: null,
    prior: null,
    finalizedAt: ACQUIRED,
    createdAt: CREATED,
  });
}

function sizedProduct(targetBytes: number): WeeklyProductRecord {
  const record = product();
  record.payload.colors = {
    ids: [""],
    count: 1,
    acquiredAt: ACQUIRED,
    origin: "observed",
  };
  const emptyPadBytes = Buffer.byteLength(JSON.stringify(record.payload));
  const padLength = targetBytes - emptyPadBytes;
  assert.ok(padLength >= 0, `fixture is already ${emptyPadBytes} bytes`);
  record.payload.colors.ids = ["x".repeat(padLength)];
  assert.equal(Buffer.byteLength(JSON.stringify(record.payload)), targetBytes);
  return record;
}

function refusal(run: () => void): MonitorOperationError {
  try {
    run();
  } catch (error) {
    assert.equal(error instanceof MonitorOperationError, true);
    return error as MonitorOperationError;
  }
  throw new Error("expected a weekly refusal");
}

describe("weekly payload capacity", () => {
  it("raises the application weekly payload limit to 32768 bytes", () => {
    assert.equal(WEEKLY_PAYLOAD_MAX_BYTES, 32768);
    assert.equal(PREVIOUS_LIMIT, 12288);
  });

  it("accepts the previously refused 14667-byte application payload", () => {
    const record = sizedProduct(OBSERVED_REFUSAL_BYTES);
    assert.equal(OBSERVED_REFUSAL_BYTES > PREVIOUS_LIMIT, true);
    assert.equal(OBSERVED_REFUSAL_BYTES <= WEEKLY_PAYLOAD_MAX_BYTES, true);
    rejectOversizedWeeklyPayload(record);
    assertWeeklyRecord(record);
  });

  it("accepts the revised application boundary and rejects one byte above it", () => {
    const atLimit = sizedProduct(WEEKLY_PAYLOAD_MAX_BYTES);
    rejectOversizedWeeklyPayload(atLimit);
    assertWeeklyRecord(atLimit);

    const overLimit = sizedProduct(WEEKLY_PAYLOAD_MAX_BYTES + 1);
    const oversized = refusal(() => rejectOversizedWeeklyPayload(overLimit));
    const asserted = refusal(() => assertWeeklyRecord(overLimit));
    assert.equal(oversized.metadata?.reason, "payload_too_large");
    assert.equal(asserted.metadata?.reason, "payload_too_large");
    assert.equal(oversized.metadata?.payloadBytes, WEEKLY_PAYLOAD_MAX_BYTES + 1);
    assert.equal(asserted.metadata?.payloadBytes, WEEKLY_PAYLOAD_MAX_BYTES + 1);
    assert.equal(oversized.metadata?.payloadLimit, 32768);
    assert.equal(asserted.metadata?.payloadLimit, 32768);
  });

  it("keeps forbidden-field restrictions in force under the revised limit", () => {
    const tainted = sizedProduct(OBSERVED_REFUSAL_BYTES);
    (tainted.payload as WeeklyProductRecord["payload"] & { description?: string }).description = "expanded prose";
    const error = refusal(() => assertWeeklyRecord(tainted));
    assert.equal(error.metadata?.reason, "payload_forbidden_key");
    assert.equal(error.metadata?.payloadKey, "description");
  });

  it("keeps PostgreSQL JSONB size independently bounded by the revised function", () => {
    const original = readFileSync(
      "supabase/migrations/20261209170000_create_athena_monitor_weekly_indicators.sql",
      "utf8",
    );
    const revised = readFileSync(
      "supabase/migrations/20261230143000_increase_weekly_payload_limit.sql",
      "utf8",
    );
    assert.match(original, /octet_length\(p_payload::text\) <= 12288/);
    assert.match(revised, /octet_length\(p_payload::text\) <= 32768/);
    assert.doesNotMatch(revised, /octet_length\(p_payload::text\) <= 12288/);
    assert.match(revised, /p_payload::text !~ '</);
    assert.match(revised, /p_payload \?\| array\[/);
    assert.match(revised, /'description'/);
    assert.match(revised, /'html'/);
    assert.match(revised, /'stock'/);
    assert.match(revised, /grant execute on function public\.athena_monitor_weekly_payload_ok/);
    assert.doesNotMatch(revised, /\bcreate table\b/i);
    assert.doesNotMatch(revised, /\bcreate unique index\b/i);
    assert.doesNotMatch(revised, /\balter table\b/i);
    assert.match(revised, /Do not apply this file from application code/);
  });
});
