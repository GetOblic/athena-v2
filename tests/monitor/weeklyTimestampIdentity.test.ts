/**
 * M10.2A weekly finalized-record timestamp identity.
 * Equivalent ISO representations of the same instant must not create a false conflict.
 * Genuine timestamp differences, payload changes, and identity protections stay enforced.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { categoryKeyFromUrl } from "../../services/monitor/monitorWebsiteIdentity";
import {
  decideWeeklyWrite,
  weeklyProductFromObserved,
  type WeeklyProductRecord,
} from "../../services/monitor/wsi/weeklyIndicator";
import { ORG_A, ORG_B } from "./helpers";

const SOURCE = "44444444-4444-4444-8444-444444444444";
const CYCLE = "2026-W51";
const PANTALONS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const ROBES = "https://www.toscane-boutique.fr/fr/robes-c-4.htm";
const PRODUCTION_PAYLOAD_AT = "2026-12-14T13:43:07.243Z";
const PRODUCTION_COLUMN_AT = "2026-12-14T13:43:07.243+00:00";
const CREATED = "2026-12-14T13:40:00.000Z";

function finalizedProduct(input?: {
  acquiredAt?: string;
  categoryUrl?: string;
  organizationId?: string | null;
  amount?: string;
  finalizedAt?: string;
}): WeeklyProductRecord {
  const acquiredAt = input?.acquiredAt ?? PRODUCTION_PAYLOAD_AT;
  return weeklyProductFromObserved({
    id: "55555555-5555-4555-8555-555555555555",
    sourceId: SOURCE,
    registeredSourceId: "toscane",
    familyId: "9330",
    canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/tregging-uni-p-9330-coul-12.htm",
    cycleKey: CYCLE,
    acquiredAt,
    categoryKeys: [categoryKeyFromUrl(input?.categoryUrl ?? PANTALONS)],
    coverageStatus: "complete",
    colorIds: ["12", "2"],
    priceAmount: input?.amount ?? "59.95",
    currency: "EUR",
    variantRows: null,
    popularity: null,
    prior: null,
    organizationId: input?.organizationId,
    finalizedAt: input?.finalizedAt ?? acquiredAt,
    createdAt: CREATED,
  });
}

function postgrestColumn(value: string | null): string | null {
  if (value == null) return null;
  return value.endsWith("Z") ? `${value.slice(0, -1)}+00:00` : value;
}

/** Simulate mapWeeklyIndicator: timestamptz columns use +00:00, JSON payload keeps Z. */
function persistedMapping(record: WeeklyProductRecord): WeeklyProductRecord {
  return {
    ...record,
    scheduledWindowStart: postgrestColumn(record.scheduledWindowStart),
    scheduledWindowEnd: postgrestColumn(record.scheduledWindowEnd),
    acquiredAt: postgrestColumn(record.acquiredAt),
    reusedAt: postgrestColumn(record.reusedAt),
    finalizedAt: postgrestColumn(record.finalizedAt),
    createdAt: postgrestColumn(record.createdAt) ?? record.createdAt,
    updatedAt: postgrestColumn(record.updatedAt) ?? record.updatedAt,
  };
}

describe("weekly finalized timestamp identity", () => {
  it("reproduces the false finalized-record conflict for equivalent Z and +00:00 timestamps", () => {
    const incoming = finalizedProduct();
    const existing = persistedMapping(incoming);
    assert.equal(existing.acquiredAt, PRODUCTION_COLUMN_AT);
    assert.equal(existing.payload.acquiredAt, PRODUCTION_PAYLOAD_AT);
    assert.equal(incoming.acquiredAt, PRODUCTION_PAYLOAD_AT);
    assert.deepEqual(decideWeeklyWrite(existing, incoming), { action: "keep", id: existing.id });
  });

  it("keeps genuinely different timestamps distinct", () => {
    const existing = persistedMapping(finalizedProduct());
    const incoming = finalizedProduct({ acquiredAt: "2026-12-14T13:43:07.244Z" });
    assert.deepEqual(decideWeeklyWrite(existing, incoming), { action: "reject" });
  });

  it("rejects a genuine payload change on a finalized record", () => {
    const existing = persistedMapping(finalizedProduct());
    const incoming = finalizedProduct({ amount: "49.95" });
    assert.deepEqual(decideWeeklyWrite(existing, incoming), { action: "reject" });
  });

  it("does not treat invalid timestamps as equivalent", () => {
    const incoming = finalizedProduct();
    const existing = {
      ...persistedMapping(incoming),
      acquiredAt: "not-a-timestamp",
    };
    assert.deepEqual(decideWeeklyWrite(existing, incoming), { action: "reject" });
  });

  it("preserves supported sub-millisecond precision", () => {
    const existing = persistedMapping(finalizedProduct({ acquiredAt: "2026-12-14T13:43:07.243Z" }));
    const incoming = finalizedProduct({ acquiredAt: "2026-12-14T13:43:07.2431Z" });
    assert.deepEqual(decideWeeklyWrite(existing, incoming), { action: "reject" });
  });

  it("keeps organization and category identity protections unchanged", () => {
    const incoming = finalizedProduct({ organizationId: ORG_A });
    const existing = persistedMapping(incoming);
    assert.deepEqual(decideWeeklyWrite(existing, finalizedProduct({ organizationId: ORG_B })), { action: "reject" });
    assert.deepEqual(decideWeeklyWrite(existing, finalizedProduct({ organizationId: ORG_A, categoryUrl: ROBES })), {
      action: "reject",
    });
    assert.deepEqual(decideWeeklyWrite(existing, incoming), { action: "keep", id: existing.id });
  });
});
