/**
 * D01 / D02 / D05 / D07 pricing intelligence.
 * Local fixtures only. Reuse does not create a new observation.
 * Missing reference price is not full-price status.
 */

import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { IntelligenceProductCard } from "../../components/monitor/IntelligenceProductCard";
import { PricingIntelligenceIndicators } from "../../components/monitor/PricingIntelligenceIndicators";
import { en } from "../../lib/tenantI18n/messages/en";
import {
  monitorCopyDe,
  monitorCopyEn,
  monitorCopyEs,
  monitorCopyFr,
  monitorCopyIt,
  monitorCopyPt,
} from "../../lib/tenantI18n/monitorCopy";
import { readResults } from "../../services/monitor/monitorCustomerApi";
import type { MonitorObservationFact } from "../../services/monitor/monitorResultPage";
import type { SharedMonitorSource } from "../../services/monitor/monitorTypes";
import { categoryKeyFromUrl, normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import {
  customerPricingIntelligenceReading,
  evaluateCustomerPricingIntelligenceBatch,
  pricingIntelligenceFamilyKey,
  weeklyPriceDiagnosticQualifies,
} from "../../services/monitor/pricingIntelligence";
import type { WeeklyCycleGroup } from "../../services/monitor/wsi/commercialProjection";
import {
  isoWeekCycleKey,
  weeklyProductFromCachedV1,
  weeklyProductFromObserved,
} from "../../services/monitor/wsi/weeklyIndicator";
import {
  ORG_A,
  ORG_B,
  USER_A,
  completedCoverage,
  createClock,
  createFoundation,
  observationDraft,
} from "./helpers";

const CUTOFF = "2026-12-21T18:00:00.000Z";
const EARLIER = "2026-12-07T08:00:00.000Z";
const PREVIOUS = "2026-12-14T08:00:00.000Z";
const CURRENT = "2026-12-21T08:00:00.000Z";
const AFTER = "2026-12-22T08:00:00.000Z";
const TOSCANE_PANTALONS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const TOSCANE_CATEGORY = categoryKeyFromUrl(TOSCANE_PANTALONS);
const FAMILY = "price-01";
const SOURCE_UUID = "55555555-5555-4555-8555-555555555555";

function fact(overrides: Partial<MonitorObservationFact> = {}): MonitorObservationFact {
  return {
    id: "obs-1",
    sourceId: "toscane",
    familyId: FAMILY,
    observedAt: CURRENT,
    reused: false,
    thresholdMatch: true,
    publicObservationId: "pub-1",
    category: "Pantalons",
    categoryIds: [TOSCANE_CATEGORY],
    priceAmount: "49.00",
    currency: "EUR",
    distinctVariationCount: 4,
    colorPatternIds: ["c1", "c2", "c3", "c4"],
    ...overrides,
  };
}

function group(overrides: Partial<WeeklyCycleGroup> = {}): WeeklyCycleGroup {
  return {
    registeredSourceId: "toscane",
    retailer: "Toscane",
    allowedCategoryKeys: [TOSCANE_CATEGORY],
    current: [],
    previous: [],
    earlier: [],
    catalogRows: new Map(),
    ...overrides,
  };
}

function observedWeekly(input: {
  acquiredAt: string;
  amount?: string | null;
  currency?: string;
  familyId?: string;
  organizationId?: string | null;
  prior?: ReturnType<typeof weeklyProductFromObserved> | null;
  span?: { minAmount: string; maxAmount: string } | null;
  coverageStatus?: "complete" | "partial";
  referenceAmount?: string | null;
  referenceMeaning?: "compare_at" | "previous_price" | "list_price" | null;
}) {
  const familyId = input.familyId ?? FAMILY;
  return weeklyProductFromObserved({
    id: `weekly-${familyId}-${input.acquiredAt}`,
    sourceId: SOURCE_UUID,
    registeredSourceId: "toscane",
    familyId,
    canonicalUrl: `https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-${familyId}-coul-1.htm`,
    cycleKey: isoWeekCycleKey(input.acquiredAt),
    acquiredAt: input.acquiredAt,
    categoryKeys: [TOSCANE_CATEGORY],
    coverageStatus: input.coverageStatus ?? "complete",
    colorIds: ["c1", "c2", "c3", "c4"],
    priceAmount: input.amount === undefined ? "49.00" : input.amount,
    currency: input.currency ?? "EUR",
    variantRows: null,
    variants: null,
    organizationId: input.organizationId ?? null,
    popularity: null,
    priceSpan: input.span ?? null,
    referenceAmount: input.referenceAmount ?? null,
    referenceMeaning: input.referenceMeaning ?? null,
    prior: input.prior ?? null,
    finalizedAt: input.acquiredAt,
    createdAt: input.acquiredAt,
  });
}

describe("Monitor-8 price diagnostic representation", () => {
  it("qualifies a current weekly single price under the M8.4C predicates", () => {
    const record = observedWeekly({ acquiredAt: CURRENT, amount: "49.00" });
    assert.deepEqual(weeklyPriceDiagnosticQualifies(record.payload.price), {
      completeSinglePrice: true,
      completeRangePrice: false,
    });
  });

  it("qualifies a current weekly range price and does not treat it as a single price", () => {
    const record = observedWeekly({
      acquiredAt: CURRENT,
      amount: null,
      span: { minAmount: "49.00", maxAmount: "59.00" },
    });
    assert.equal(record.payload.price?.amount, null);
    assert.deepEqual(weeklyPriceDiagnosticQualifies(record.payload.price), {
      completeSinglePrice: false,
      completeRangePrice: true,
    });
  });

  it("does not qualify a cached weekly reuse as an observed diagnostic row", () => {
    const record = weeklyProductFromCachedV1({
      id: "cached-1",
      sourceId: SOURCE_UUID,
      registeredSourceId: "toscane",
      familyId: FAMILY,
      canonicalUrl: `https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-${FAMILY}-coul-1.htm`,
      cycleKey: isoWeekCycleKey(CURRENT),
      observedAt: PREVIOUS,
      reusedAt: CURRENT,
      categoryKeys: [TOSCANE_CATEGORY],
      coverageStatus: "complete",
      colorIds: ["c1"],
      priceAmount: "49.00",
      currency: "EUR",
      finalizedAt: CURRENT,
      createdAt: CURRENT,
    });
    assert.equal(record.payload.price?.origin, "cached");
    assert.deepEqual(weeklyPriceDiagnosticQualifies(record.payload.price), {
      completeSinglePrice: false,
      completeRangePrice: false,
    });
  });
});

describe("D01 / D02 / D05 / D07 pricing calculation", () => {
  it("reads a retained selling price without inventing a reference price", () => {
    const reading = customerPricingIntelligenceReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      facts: [fact()],
      groups: [group({ current: [observedWeekly({ acquiredAt: CURRENT, amount: "49.00" })] })],
    });
    assert.deepEqual(reading.selling, { kind: "single", amount: "49.00", currency: "EUR" });
    assert.equal(reading.reference, null);
    assert.equal(reading.reduction, null);
    assert.equal(reading.fullPricePersistence, null);
  });

  it("keeps a confirmed range as a range", () => {
    const reading = customerPricingIntelligenceReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      facts: [fact({ priceAmount: null })],
      groups: [
        group({
          current: [observedWeekly({ acquiredAt: CURRENT, amount: null, span: { minAmount: "49.00", maxAmount: "59.00" } })],
        }),
      ],
    });
    assert.deepEqual(reading.selling, {
      kind: "range",
      minAmount: "49.00",
      maxAmount: "59.00",
      currency: "EUR",
    });
  });

  it("detects a comparable genuine reduction and ignores a reused observation", () => {
    const prior = observedWeekly({ acquiredAt: PREVIOUS, amount: "59.00" });
    const current = observedWeekly({ acquiredAt: CURRENT, amount: "49.00", prior });
    const reading = customerPricingIntelligenceReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      facts: [fact({ reused: true, priceAmount: "49.00" })],
      groups: [group({ previous: [prior], current: [current] })],
    });
    assert.equal(reading.reduction?.prior.kind, "single");
    assert.equal(reading.reduction?.current.kind, "single");
    if (reading.reduction?.prior.kind === "single" && reading.reduction.current.kind === "single") {
      assert.equal(reading.reduction.prior.amount, "59.00");
      assert.equal(reading.reduction.current.amount, "49.00");
    }
  });

  it("does not compare a range with a single price", () => {
    const prior = observedWeekly({ acquiredAt: PREVIOUS, amount: "59.00" });
    const current = observedWeekly({
      acquiredAt: CURRENT,
      amount: null,
      span: { minAmount: "39.00", maxAmount: "49.00" },
    });
    const reading = customerPricingIntelligenceReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      facts: [],
      groups: [group({ previous: [prior], current: [current] })],
    });
    assert.equal(reading.reduction, null);
  });

  it("does not treat a currency change as a comparable reduction", () => {
    const prior = observedWeekly({ acquiredAt: PREVIOUS, amount: "59.00", currency: "EUR" });
    const current = observedWeekly({ acquiredAt: CURRENT, amount: "49.00", currency: "GBP" });
    const reading = customerPricingIntelligenceReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      facts: [],
      groups: [group({ previous: [prior], current: [current] })],
    });
    assert.equal(reading.reduction, null);
  });

  it("detects restoration to a previously observed higher selling price", () => {
    const earlier = observedWeekly({ acquiredAt: EARLIER, amount: "79.00" });
    const previous = observedWeekly({ acquiredAt: PREVIOUS, amount: "59.00", prior: earlier });
    const current = observedWeekly({ acquiredAt: CURRENT, amount: "79.00", prior: previous });
    const reading = customerPricingIntelligenceReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      facts: [],
      groups: [group({ earlier: [earlier], previous: [previous], current: [current] })],
    });
    assert.equal(reading.restoration?.restored.kind, "single");
    if (reading.restoration?.restored.kind === "single" && reading.restoration.reduced.kind === "single") {
      assert.equal(reading.restoration.restored.amount, "79.00");
      assert.equal(reading.restoration.reduced.amount, "59.00");
    }
  });

  it("reads a retained previous price without treating a missing reference as full price", () => {
    const reading = customerPricingIntelligenceReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      facts: [fact({ priceAmount: "59.00" })],
      groups: [
        group({
          current: [
            observedWeekly({
              acquiredAt: CURRENT,
              amount: "59.00",
              referenceAmount: "79.00",
              referenceMeaning: "previous_price",
            }),
          ],
        }),
      ],
    });
    assert.deepEqual(reading.reference, { kind: "single", amount: "79.00", currency: "EUR" });
    assert.equal(reading.referenceMeaning, "previous_price");
    assert.equal(reading.fullPricePersistence, null);
  });

  it("does not claim full-price persistence from equality with a previous price", () => {
    const earlier = observedWeekly({
      acquiredAt: EARLIER,
      amount: "79.00",
      referenceAmount: "79.00",
      referenceMeaning: "previous_price",
    });
    const previous = observedWeekly({
      acquiredAt: PREVIOUS,
      amount: "79.00",
      referenceAmount: "79.00",
      referenceMeaning: "previous_price",
      prior: earlier,
    });
    const current = observedWeekly({
      acquiredAt: CURRENT,
      amount: "79.00",
      referenceAmount: "79.00",
      referenceMeaning: "previous_price",
      prior: previous,
    });
    const reading = customerPricingIntelligenceReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      facts: [fact({ priceAmount: "79.00" })],
      groups: [group({ earlier: [earlier], previous: [previous], current: [current] })],
    });
    assert.deepEqual(reading.reference, { kind: "single", amount: "79.00", currency: "EUR" });
    assert.equal(reading.referenceMeaning, "previous_price");
    assert.equal(reading.fullPricePersistence, null);
  });

  it("does not claim full-price persistence from equality with a compare-at or list price", () => {
    for (const meaning of ["compare_at", "list_price"] as const) {
      const previous = observedWeekly({
        acquiredAt: PREVIOUS,
        amount: "79.00",
        referenceAmount: "79.00",
        referenceMeaning: meaning,
      });
      const current = observedWeekly({
        acquiredAt: CURRENT,
        amount: "79.00",
        referenceAmount: "79.00",
        referenceMeaning: meaning,
        prior: previous,
      });
      const reading = customerPricingIntelligenceReading({
        assessmentCutoff: CUTOFF,
        organizationId: ORG_A,
        sourceId: "toscane",
        familyId: FAMILY,
        facts: [],
        groups: [group({ previous: [previous], current: [current] })],
      });
      assert.equal(reading.referenceMeaning, meaning);
      assert.equal(reading.fullPricePersistence, null);
    }
  });

  it("does not treat a missing reference price as full-price persistence", () => {
    const earlier = observedWeekly({ acquiredAt: EARLIER, amount: "79.00" });
    const previous = observedWeekly({ acquiredAt: PREVIOUS, amount: "79.00", prior: earlier });
    const current = observedWeekly({ acquiredAt: CURRENT, amount: "79.00", prior: previous });
    const reading = customerPricingIntelligenceReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      facts: [fact({ priceAmount: "79.00" })],
      groups: [group({ earlier: [earlier], previous: [previous], current: [current] })],
    });
    assert.equal(reading.fullPricePersistence, null);
    assert.equal(reading.reference, null);
  });

  it("does not use observations after the historical cutoff", () => {
    const prior = observedWeekly({ acquiredAt: PREVIOUS, amount: "59.00" });
    const current = observedWeekly({ acquiredAt: AFTER, amount: "49.00", prior });
    const reading = customerPricingIntelligenceReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      facts: [],
      groups: [group({ previous: [prior], current: [current] })],
    });
    assert.equal(reading.selling?.kind, "single");
    if (reading.selling?.kind === "single") assert.equal(reading.selling.amount, "59.00");
    assert.equal(reading.reduction, null);
  });

  it("does not let a private weekly row from another organization enter the series", () => {
    const foreign = observedWeekly({
      acquiredAt: PREVIOUS,
      amount: "59.00",
      organizationId: ORG_B,
    });
    const current = observedWeekly({ acquiredAt: CURRENT, amount: "49.00" });
    const reading = customerPricingIntelligenceReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      facts: [],
      groups: [group({ previous: [foreign], current: [current] })],
    });
    assert.equal(reading.reduction, null);
  });
});

describe("pricing intelligence customer presentation", () => {
  it("does not repeat the selling price and withholds full-price language without a reference", () => {
    const html = renderToStaticMarkup(
      createElement(PricingIntelligenceIndicators, {
        reading: {
          selling: { kind: "single", amount: "49.00", currency: "EUR" },
          sellingObservedAt: CURRENT,
          sellingOrigin: "observed",
          reference: null,
          referenceMeaning: null,
          reduction: null,
          restoration: null,
          fullPricePersistence: null,
        },
        copy: en.monitor.intelligence.pricing,
      }),
    );
    assert.equal(html, "");
  });

  it("shows restoration without duplicating a commercial reduction already on the card", () => {
    const html = renderToStaticMarkup(
      createElement(IntelligenceProductCard, {
        card: {
          observationId: "obs-1",
          sourceId: "toscane",
          retailer: "Toscane",
          productName: "Family price-01",
          category: "Pantalons",
          priceAmount: "79.00",
          currency: "EUR",
          observedAt: CURRENT,
          productUrl: "https://www.toscane-boutique.fr/p",
          imageUrl: null,
          score: {
            scoreType: "BESTSELLER_SCORE",
            methodologyVersion: 1,
            score: 5,
            maximumScore: 5,
            classificationKey: "exceptional",
            derivation: "read_time_current_methodology",
          },
          changes: [],
          pricing: {
            selling: { kind: "single", amount: "79.00", currency: "EUR" },
            sellingObservedAt: CURRENT,
            sellingOrigin: "observed",
            reference: null,
            referenceMeaning: null,
            reduction: {
              prior: { kind: "single", amount: "79.00", currency: "EUR" },
              current: { kind: "single", amount: "59.00", currency: "EUR" },
              priorObservedAt: PREVIOUS,
              currentObservedAt: CURRENT,
            },
            restoration: {
              restored: { kind: "single", amount: "79.00", currency: "EUR" },
              reduced: { kind: "single", amount: "59.00", currency: "EUR" },
              restoredObservedAt: CURRENT,
              reducedObservedAt: PREVIOUS,
              priorHigherObservedAt: EARLIER,
            },
            fullPricePersistence: null,
          },
        },
        copy: en.monitor.intelligence.resultsView,
        locale: "en",
        imageUnavailable: en.monitor.states.imageUnavailable,
        openProduct: en.monitor.results.openProduct,
        observedAt: en.monitor.results.observedAt,
        changeLabels: en.monitor.changes,
        pricingCopy: en.monitor.intelligence.pricing,
        commercial: {
          sourceId: "toscane",
          retailer: "Toscane",
          productUrl: "https://www.toscane-boutique.fr/p",
          observedAt: CURRENT,
          cycle: "compared",
          evidence: "observed",
          breadth: { state: "observed", colorCount: 4 },
          assortment: { status: "unchanged", added: 0, removed: 0 },
          availability: {
            confirmedInventory: false,
            state: "observed",
            available: 4,
            unavailable: 0,
            unknown: 0,
            conflicting: 0,
          },
          popularity: [],
          price: {
            status: "comparable",
            amount: "59.00",
            currency: "EUR",
            priorAmount: "79.00",
            direction: "reduced",
            origin: "observed",
          },
        },
        commercialCopy: en.monitor.commercial,
      }),
    );
    assert.match(html, /data-pricing-intelligence/);
    assert.match(html, /Returned to 79.00 EUR after an observed reduction/);
    assert.doesNotMatch(html, /Reduced from 79.00 EUR to 59.00 EUR/);
    assert.doesNotMatch(html, /Full price observed/);
    assert.match(html, /Missing reference price is not full price/);
  });

  it("describes a matching previous price without claiming full-price persistence", () => {
    const html = renderToStaticMarkup(
      createElement(PricingIntelligenceIndicators, {
        reading: {
          selling: { kind: "single", amount: "79.00", currency: "EUR" },
          sellingObservedAt: CURRENT,
          sellingOrigin: "observed",
          reference: { kind: "single", amount: "79.00", currency: "EUR" },
          referenceMeaning: "previous_price",
          reduction: null,
          restoration: null,
          fullPricePersistence: null,
        },
        copy: en.monitor.intelligence.pricing,
      }),
    );
    assert.match(html, /Previous price/);
    assert.match(html, /Selling price matches the retained previous price/);
    assert.doesNotMatch(html, /Full price observed/);
    assert.match(html, /A matching previous, compare-at or list price is not full-price persistence/);
  });

  it("names the pricing labels in six languages", () => {
    const copies = [monitorCopyEn, monitorCopyFr, monitorCopyEs, monitorCopyIt, monitorCopyDe, monitorCopyPt];
    for (const copy of copies) {
      assert.equal(copy.intelligence.pricing.details.trim().length > 0, true);
      assert.equal(copy.intelligence.pricing.qualification.trim().length > 20, true);
    }
    assert.equal(monitorCopyEn.intelligence.pricing.details, "Pricing history");
    assert.notEqual(monitorCopyFr.intelligence.pricing.details, monitorCopyEn.intelligence.pricing.details);
  });
});

describe("pricing intelligence customer read path", () => {
  it("attaches retained selling-price intelligence without changing V1 selection", async () => {
    const clock = createClock("2026-12-21T12:00:00.000Z");
    const foundation = createFoundation({ clock, plans: { [ORG_A]: "full", [ORG_B]: "full" } });
    const identity = normalizeSupportedWebsite("https://www.toscane-boutique.fr/");
    const source: SharedMonitorSource = {
      id: "00000000-0000-4000-8000-0000000000aa",
      normalizedHost: identity.normalizedHost,
      canonicalUrl: identity.canonicalUrl,
      registeredSourceId: identity.registeredSourceId,
      platform: identity.platform,
      adapterId: identity.adapterId,
      adapterVersion: identity.adapterVersion,
      extractionConfig: identity.extractionConfig,
      discoveryStatus: "pending",
      lastDiscoveredAt: null,
      accessStatus: "feasible",
      retryAfter: null,
      createdAt: clock.now().toISOString(),
      updatedAt: clock.now().toISOString(),
    };
    await foundation.store.ensureSharedSource(source);
    const monitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: {
        version: 1,
        name: "Pricing",
        objective: "Find families with several distinct color patterns.",
        sources: [
          {
            sourceId: "toscane",
            websiteUrl: "https://www.toscane-boutique.fr/",
            selection: { mode: "categories", categoryUrls: [TOSCANE_PANTALONS] },
          },
        ],
        criterion: { id: "distinctColorPatternCount", operator: "gte", minimum: 3 },
      },
    });
    const queued = await foundation.service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    const claimed = await foundation.service.claimNextMonitorJob();
    await foundation.service.persistMonitorObservations({
      jobId: claimed!.job.id,
      claimToken: claimed!.job.claimToken!,
      observations: [observationDraft(FAMILY, 4, { observedAt: CURRENT, priceAmount: "49.00", currency: "EUR" })],
    });
    await foundation.service.finalizeMonitorJob({
      jobId: claimed!.job.id,
      claimToken: claimed!.job.claimToken!,
      status: "completed",
      sourceCoverage: completedCoverage(claimed!.job),
    });
    const page = await readResults(foundation.service, queued.id, new URLSearchParams({ sort: "score", level: "all" }));
    assert.equal(page.results[0]?.score.scoreType, "BESTSELLER_SCORE");
    assert.equal(page.results[0]?.priceAmount, "49.00");
    assert.equal(page.results[0]?.pricing?.selling?.kind, "single");
    if (page.results[0]?.pricing?.selling?.kind === "single") {
      assert.equal(page.results[0].pricing.selling.amount, "49.00");
    }
    assert.equal(page.results[0]?.pricing?.reference, null);
    assert.equal(page.results[0]?.pricing?.fullPricePersistence, null);
    assert.equal(JSON.stringify(page.results[0]).includes("familyId"), false);
  });

  it("does not let organization B read organization A pricing results", async () => {
    const clock = createClock("2026-12-21T12:00:00.000Z");
    const foundation = createFoundation({ clock, plans: { [ORG_A]: "full", [ORG_B]: "full" } });
    const monitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: {
        version: 1,
        name: "Pricing isolation",
        objective: "Find families with several distinct color patterns.",
        sources: [
          {
            sourceId: "toscane",
            websiteUrl: "https://www.toscane-boutique.fr/",
            selection: { mode: "categories", categoryUrls: [TOSCANE_PANTALONS] },
          },
        ],
        criterion: { id: "distinctColorPatternCount", operator: "gte", minimum: 3 },
      },
    });
    const queued = await foundation.service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    const claimed = await foundation.service.claimNextMonitorJob();
    await foundation.service.persistMonitorObservations({
      jobId: claimed!.job.id,
      claimToken: claimed!.job.claimToken!,
      observations: [observationDraft(FAMILY, 4, { observedAt: CURRENT })],
    });
    await foundation.service.finalizeMonitorJob({
      jobId: claimed!.job.id,
      claimToken: claimed!.job.claimToken!,
      status: "completed",
      sourceCoverage: completedCoverage(claimed!.job),
    });
    await assert.rejects(() =>
      readResults(
        {
          ...foundation.service,
          authorizeOperator: async () => ({ organizationId: ORG_B, userId: USER_A }),
        } as typeof foundation.service,
        queued.id,
        new URLSearchParams({ sort: "score" }),
      ),
    );
  });

  it("evaluates families in one batch from already retrieved evidence", () => {
    const readings = evaluateCustomerPricingIntelligenceBatch({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      groups: [group({ current: [observedWeekly({ acquiredAt: CURRENT })] })],
      facts: [fact()],
      families: [
        { sourceId: "toscane", familyId: FAMILY },
        { sourceId: "toscane", familyId: FAMILY },
      ],
    });
    assert.equal(readings.size, 1);
    assert.equal(readings.get(pricingIntelligenceFamilyKey("toscane", FAMILY))?.selling?.kind, "single");
  });
});
