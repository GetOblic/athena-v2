/**
 * M10.2B weekly persistence refusal diagnostics.
 * Internal reasons become distinguishable. Public messages, codes, and write decisions stay unchanged.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createMemoryMonitorStore } from "../../services/monitor/monitorMemoryStore";
import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import { categoryKeyFromUrl } from "../../services/monitor/monitorWebsiteIdentity";
import {
  WEEKLY_PAYLOAD_MAX_BYTES,
  assertWeeklyRecord,
  decideWeeklyWrite,
  rejectWeeklyWrite,
  weeklyProductFromObserved,
  weeklyRefusalLogFields,
  weeklyWriteRejectReason,
  type WeeklyProductRecord,
} from "../../services/monitor/wsi/weeklyIndicator";
import { ORG_A, ORG_B } from "./helpers";

const SOURCE = "44444444-4444-4444-8444-444444444444";
const CYCLE = "2026-W51";
const PANTALONS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const ROBES = "https://www.toscane-boutique.fr/fr/robes-c-4.htm";
const CREATED = "2026-12-14T13:40:00.000Z";
const ACQUIRED = "2026-12-14T13:43:07.243Z";
const SECRET_DESCRIPTION = "SECRET_PRODUCT_DESCRIPTION_XYZ";
const SECRET_PRICE = "59.95";

function product(input?: {
  cycleKey?: string;
  categoryUrl?: string;
  organizationId?: string | null;
  amount?: string;
  acquiredAt?: string;
}): WeeklyProductRecord {
  const acquiredAt = input?.acquiredAt ?? ACQUIRED;
  return weeklyProductFromObserved({
    id: "55555555-5555-4555-8555-555555555555",
    sourceId: SOURCE,
    registeredSourceId: "toscane",
    familyId: "9330",
    canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/tregging-uni-p-9330-coul-12.htm",
    cycleKey: input?.cycleKey ?? CYCLE,
    acquiredAt,
    categoryKeys: [categoryKeyFromUrl(input?.categoryUrl ?? PANTALONS)],
    coverageStatus: "complete",
    colorIds: ["12", "2"],
    priceAmount: input?.amount ?? SECRET_PRICE,
    currency: "EUR",
    variantRows: null,
    popularity: null,
    prior: null,
    organizationId: input?.organizationId,
    finalizedAt: acquiredAt,
    createdAt: CREATED,
  });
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

function diagnosticText(error: MonitorOperationError): string {
  return JSON.stringify({
    message: error.message,
    code: error.code,
    metadata: error.metadata,
    log: weeklyRefusalLogFields(error),
  });
}

describe("weekly persistence refusal diagnostics", () => {
  it("exposes distinguishable internal reasons for representative validation failures", () => {
    const cycle = refusal(() => assertWeeklyRecord(product({ cycleKey: "2026-13" })));
    const acquiredAt = product();
    acquiredAt.payload.acquiredAt = "2026-12-14T13:43:07.244Z";
    const timestamp = refusal(() => assertWeeklyRecord(acquiredAt));
    const markup = product();
    markup.payload.colors = {
      ids: ["<script>"],
      count: 1,
      acquiredAt: ACQUIRED,
      origin: "observed",
    };

    assert.equal(cycle.code, "CONSTRAINT_VIOLATION");
    assert.equal(cycle.message, "Weekly payload is not accepted.");
    assert.equal(cycle.metadata?.reason, "cycle_key");
    assert.equal(timestamp.message, "Weekly payload is not accepted.");
    assert.equal(timestamp.metadata?.reason, "product_acquired_at");
    assert.notEqual(cycle.metadata?.reason, timestamp.metadata?.reason);
    assert.equal(cycle.metadata?.registeredSourceId, "toscane");
    assert.equal(cycle.metadata?.cycleKey, "2026-13");
    assert.equal(cycle.metadata?.recordKind, "product");
    assert.equal(typeof cycle.metadata?.category, "string");

    const marked = refusal(() => assertWeeklyRecord(markup));
    assert.equal(marked.message, "Weekly payload is not accepted.");
    assert.equal(marked.metadata?.reason, "payload_markup");
  });

  it("includes measured compact JSON bytes and the applicable limit on payload-size rejection", () => {
    const oversized = product();
    oversized.payload.colors = {
      ids: ["x".repeat(WEEKLY_PAYLOAD_MAX_BYTES)],
      count: 1,
      acquiredAt: ACQUIRED,
      origin: "observed",
    };
    const encoded = JSON.stringify(oversized.payload);
    const payloadBytes = Buffer.byteLength(encoded);
    assert.equal(payloadBytes > WEEKLY_PAYLOAD_MAX_BYTES, true);

    const error = refusal(() => assertWeeklyRecord(oversized));
    assert.equal(error.code, "CONSTRAINT_VIOLATION");
    assert.equal(error.message, "Weekly payload is not accepted.");
    assert.equal(error.metadata?.reason, "payload_too_large");
    assert.equal(error.metadata?.payloadBytes, payloadBytes);
    assert.equal(error.metadata?.payloadLimit, WEEKLY_PAYLOAD_MAX_BYTES);
    assert.equal(error.metadata?.payloadLimit, 32768);
  });

  it("classifies finalized-record identity mismatch separately from content conflict", async () => {
    const existing = product({ organizationId: ORG_A });
    const identityMismatch = product({ organizationId: ORG_B });
    const contentConflict = product({ organizationId: ORG_A, amount: "49.95" });

    assert.deepEqual(decideWeeklyWrite(existing, identityMismatch), { action: "reject" });
    assert.deepEqual(decideWeeklyWrite(existing, contentConflict), { action: "reject" });
    assert.equal(weeklyWriteRejectReason(existing, identityMismatch), "finalized_identity_mismatch");
    assert.equal(weeklyWriteRejectReason(existing, contentConflict), "finalized_content_conflict");

    const identityError = refusal(() => rejectWeeklyWrite(existing, identityMismatch));
    const contentError = refusal(() => rejectWeeklyWrite(existing, contentConflict));
    assert.equal(identityError.message, "A finalized weekly record already exists.");
    assert.equal(contentError.message, "A finalized weekly record already exists.");
    assert.equal(identityError.code, "CONSTRAINT_VIOLATION");
    assert.equal(contentError.code, "CONSTRAINT_VIOLATION");
    assert.equal(identityError.metadata?.reason, "finalized_identity_mismatch");
    assert.equal(contentError.metadata?.reason, "finalized_content_conflict");

    const store = createMemoryMonitorStore();
    await store.saveWeeklyIndicator(product());
    await assert.rejects(
      () => store.saveWeeklyIndicator(product({ amount: "49.95" })),
      (error: unknown) =>
        error instanceof MonitorOperationError &&
        error.code === "CONSTRAINT_VIOLATION" &&
        error.message === "A finalized weekly record already exists." &&
        error.metadata?.reason === "finalized_content_conflict",
    );
    const kept = await store.saveWeeklyIndicator(product());
    assert.equal(kept.created, false);
    assert.equal(kept.replaced, false);
  });

  it("keeps public-facing messages unchanged and omits sensitive payload content from diagnostics", () => {
    const tainted = product();
    (tainted.payload as WeeklyProductRecord["payload"] & { description?: string }).description = SECRET_DESCRIPTION;
    const error = refusal(() => assertWeeklyRecord(tainted));
    const text = diagnosticText(error);

    assert.equal(error.message, "Weekly payload is not accepted.");
    assert.equal(error.code, "CONSTRAINT_VIOLATION");
    assert.equal(error.metadata?.reason, "payload_forbidden_key");
    assert.equal(error.metadata?.payloadKey, "description");
    assert.equal(text.includes(SECRET_DESCRIPTION), false);
    assert.equal(text.includes(SECRET_PRICE), false);
    assert.equal(text.includes("tregging-uni"), false);
    assert.equal(JSON.stringify(weeklyRefusalLogFields(error)).includes(SECRET_DESCRIPTION), false);

    const categoryMismatch = product({ categoryUrl: ROBES });
    assert.equal(decideWeeklyWrite(product(), categoryMismatch).action, "reject");
  });
});
