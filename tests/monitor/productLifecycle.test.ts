/**
 * E01 first observation and E02 observed longevity.
 * Local fixtures only. Reuse does not create a new observation.
 */

import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { IntelligenceProductCard } from "../../components/monitor/IntelligenceProductCard";
import { ProductLifecycleIndicators } from "../../components/monitor/ProductLifecycleIndicators";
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
  customerProductLifecycleReading,
  evaluateCustomerProductLifecycleBatch,
  productLifecycleFamilyKey,
} from "../../services/monitor/productLifecycle";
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

const CUTOFF = "2026-12-14T18:00:00.000Z";
const FIRST = "2026-12-01T08:00:00.000Z";
const LATEST = "2026-12-14T08:00:00.000Z";
const AFTER = "2026-12-15T08:00:00.000Z";
const TOSCANE_PANTALONS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const TOSCANE_CATEGORY = categoryKeyFromUrl(TOSCANE_PANTALONS);
const FAMILY = "life-01";
const SOURCE_UUID = "55555555-5555-4555-8555-555555555555";

function fact(overrides: Partial<MonitorObservationFact> = {}): MonitorObservationFact {
  return {
    id: "obs-1",
    sourceId: "toscane",
    familyId: FAMILY,
    observedAt: LATEST,
    reused: false,
    thresholdMatch: true,
    publicObservationId: "pub-1",
    category: "Pantalons",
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

function observedWeekly(acquiredAt: string, familyId = FAMILY, organizationId: string | null = null) {
  return weeklyProductFromObserved({
    id: `weekly-${familyId}-${acquiredAt}`,
    sourceId: SOURCE_UUID,
    registeredSourceId: "toscane",
    familyId,
    canonicalUrl: `https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-${familyId}-coul-1.htm`,
    cycleKey: isoWeekCycleKey(acquiredAt),
    acquiredAt,
    categoryKeys: [TOSCANE_CATEGORY],
    coverageStatus: "complete",
    colorIds: ["c1", "c2", "c3", "c4"],
    priceAmount: "49.00",
    currency: "EUR",
    variantRows: null,
    variants: null,
    organizationId,
    popularity: null,
    prior: null,
    finalizedAt: acquiredAt,
    createdAt: acquiredAt,
  });
}

describe("E01 / E02 lifecycle calculation", () => {
  it("uses the earliest and latest genuine observations and calendar-day span", () => {
    const reading = customerProductLifecycleReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      facts: [fact({ observedAt: LATEST })],
      groups: [
        group({
          catalogRows: new Map([
            [
              FAMILY,
              [
                {
                  familyId: FAMILY,
                  productName: "Family life-01",
                  imageUrl: null,
                  categoryName: "Pantalons",
                  observedAt: FIRST,
                  canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-life-01-coul-1.htm",
                  createdAt: FIRST,
                },
              ],
            ],
          ]),
        }),
      ],
    });
    assert.equal(reading.firstObservedAt, FIRST);
    assert.equal(reading.latestObservedAt, LATEST);
    assert.equal(reading.observedSpanDays, 13);
  });

  it("does not treat snapshot reuse as a new observation", () => {
    const reusedAt = "2026-12-14T09:00:00.000Z";
    const reading = customerProductLifecycleReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      facts: [fact({ observedAt: FIRST, reused: true })],
      groups: [
        group({
          current: [
            weeklyProductFromCachedV1({
              id: "cached-1",
              sourceId: SOURCE_UUID,
              registeredSourceId: "toscane",
              familyId: FAMILY,
              canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-life-01-coul-1.htm",
              cycleKey: isoWeekCycleKey(reusedAt),
              observedAt: FIRST,
              reusedAt,
              categoryKeys: [TOSCANE_CATEGORY],
              coverageStatus: "complete",
              colorIds: ["c1", "c2"],
              priceAmount: "49.00",
              currency: "EUR",
              createdAt: reusedAt,
              finalizedAt: reusedAt,
            }),
          ],
        }),
      ],
    });
    assert.equal(reading.firstObservedAt, FIRST);
    assert.equal(reading.latestObservedAt, FIRST);
    assert.equal(reading.observedSpanDays, null);
  });

  it("leaves longevity unknown for a single genuine observation", () => {
    const reading = customerProductLifecycleReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      facts: [fact({ observedAt: LATEST })],
      groups: [group()],
    });
    assert.equal(reading.firstObservedAt, LATEST);
    assert.equal(reading.latestObservedAt, LATEST);
    assert.equal(reading.observedSpanDays, null);
  });

  it("keeps missing history unknown", () => {
    const reading = customerProductLifecycleReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      facts: [],
      groups: [group()],
    });
    assert.deepEqual(reading, {
      firstObservedAt: null,
      latestObservedAt: null,
      observedSpanDays: null,
    });
  });

  it("respects the historical assessment cutoff", () => {
    const reading = customerProductLifecycleReading({
      assessmentCutoff: "2026-12-10T00:00:00.000Z",
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      facts: [fact({ observedAt: FIRST })],
      groups: [
        group({
          current: [observedWeekly(LATEST), observedWeekly(AFTER)],
          catalogRows: new Map([
            [
              FAMILY,
              [
                {
                  familyId: FAMILY,
                  productName: "Later",
                  imageUrl: null,
                  categoryName: "Pantalons",
                  observedAt: AFTER,
                  canonicalUrl: "https://www.toscane-boutique.fr/p",
                  createdAt: AFTER,
                },
              ],
            ],
          ]),
        }),
      ],
    });
    assert.equal(reading.firstObservedAt, FIRST);
    assert.equal(reading.latestObservedAt, FIRST);
    assert.equal(reading.observedSpanDays, null);
  });

  it("does not mix retailer or family identity", () => {
    const readings = evaluateCustomerProductLifecycleBatch({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      facts: [
        fact({ sourceId: "toscane", familyId: FAMILY, observedAt: FIRST }),
        fact({ id: "obs-2", sourceId: "pamela-scott", familyId: FAMILY, observedAt: LATEST }),
        fact({ id: "obs-3", sourceId: "toscane", familyId: "other", observedAt: LATEST }),
      ],
      groups: [
        group({ current: [observedWeekly(FIRST)] }),
        group({
          registeredSourceId: "pamela-scott",
          retailer: "Pamela Scott",
          current: [
            {
              ...observedWeekly(LATEST),
              id: "pamela-weekly",
              registeredSourceId: "pamela-scott",
              canonicalUrl: "https://www.pamelascott.com/products/life-01",
            },
          ],
        }),
      ],
      families: [
        { sourceId: "toscane", familyId: FAMILY },
        { sourceId: "pamela-scott", familyId: FAMILY },
      ],
    });
    const toscane = readings.get(productLifecycleFamilyKey("toscane", FAMILY));
    const pamela = readings.get(productLifecycleFamilyKey("pamela-scott", FAMILY));
    assert.equal(toscane?.firstObservedAt, FIRST);
    assert.equal(toscane?.latestObservedAt, FIRST);
    assert.equal(toscane?.observedSpanDays, null);
    assert.equal(pamela?.firstObservedAt, LATEST);
    assert.equal(pamela?.latestObservedAt, LATEST);
  });

  it("does not use another organization's private weekly evidence", () => {
    const reading = customerProductLifecycleReading({
      assessmentCutoff: CUTOFF,
      organizationId: ORG_A,
      sourceId: "breal",
      familyId: FAMILY,
      facts: [fact({ sourceId: "breal", observedAt: LATEST })],
      groups: [
        group({
          registeredSourceId: "breal",
          retailer: "Bréal",
          earlier: [
            {
              ...observedWeekly(FIRST, FAMILY, ORG_B),
              registeredSourceId: "breal",
            },
          ],
        }),
      ],
    });
    assert.equal(reading.firstObservedAt, LATEST);
    assert.equal(reading.latestObservedAt, LATEST);
    assert.equal(reading.observedSpanDays, null);
  });

  it("does not calculate span from the viewing date", () => {
    const reading = customerProductLifecycleReading({
      assessmentCutoff: "2026-12-28T23:00:00.000Z",
      organizationId: ORG_A,
      sourceId: "toscane",
      familyId: FAMILY,
      facts: [fact({ observedAt: FIRST }), fact({ id: "obs-2", observedAt: LATEST })],
      groups: [group()],
    });
    assert.equal(reading.observedSpanDays, 13);
    assert.notEqual(reading.observedSpanDays, 27);
  });
});

describe("E01 / E02 customer presentation", () => {
  it("shows first observed, latest observed and observed span in expanded details", () => {
    const html = renderToStaticMarkup(
      createElement(ProductLifecycleIndicators, {
        reading: { firstObservedAt: FIRST, latestObservedAt: LATEST, observedSpanDays: 13 },
        copy: en.monitor.intelligence.lifecycle,
        locale: "en",
      }),
    );
    assert.match(html, /data-product-lifecycle/);
    assert.match(html, /First observed/);
    assert.match(html, /Latest observed/);
    assert.match(html, /Observed span/);
    assert.match(html, /13 days/);
    assert.match(html, /not a launch date/);
    assert.match(html, /not continuous availability/);
    assert.match(html, /Based on available retained history/);
  });

  it("keeps unknown evidence unknown", () => {
    const html = renderToStaticMarkup(
      createElement(IntelligenceProductCard, {
        card: {
          observationId: "obs-1",
          sourceId: "toscane",
          retailer: "Toscane",
          productName: "Family life-01",
          category: "Pantalons",
          priceAmount: "49.00",
          currency: "EUR",
          observedAt: LATEST,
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
          lifecycle: { firstObservedAt: LATEST, latestObservedAt: LATEST, observedSpanDays: null },
        },
        copy: en.monitor.intelligence.resultsView,
        locale: "en",
        imageUnavailable: en.monitor.states.imageUnavailable,
        openProduct: en.monitor.results.openProduct,
        observedAt: en.monitor.results.observedAt,
        changeLabels: en.monitor.changes,
        lifecycleCopy: en.monitor.intelligence.lifecycle,
      }),
    );
    assert.match(html, /Observed span/);
    assert.match(html, /Unknown/);
    assert.doesNotMatch(html, /13 days/);
  });

  it("names the lifecycle labels in six languages", () => {
    const copies = [monitorCopyEn, monitorCopyFr, monitorCopyEs, monitorCopyIt, monitorCopyDe, monitorCopyPt];
    for (const copy of copies) {
      assert.equal(copy.intelligence.lifecycle.firstObserved.trim().length > 0, true);
      assert.equal(copy.intelligence.lifecycle.latestObserved.trim().length > 0, true);
      assert.equal(copy.intelligence.lifecycle.observedSpan.trim().length > 0, true);
      assert.equal(copy.intelligence.lifecycle.unknown.trim().length > 0, true);
      assert.equal(copy.intelligence.lifecycle.qualification.trim().length > 0, true);
    }
    assert.equal(monitorCopyEn.intelligence.lifecycle.firstObserved, "First observed");
    assert.equal(
      monitorCopyEn.intelligence.lifecycle.qualification.includes("Based on available retained history."),
      true,
    );
    assert.notEqual(monitorCopyFr.intelligence.lifecycle.firstObserved, monitorCopyEn.intelligence.lifecycle.firstObserved);
  });
});

describe("E01 / E02 customer read path", () => {
  it("reads retained family history without changing V1 selection", async () => {
    const clock = createClock("2026-12-14T12:00:00.000Z");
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
    const shared = await foundation.store.ensureSharedSource(source);
    const monitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: {
        version: 1,
        name: "Lifecycle",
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
      observations: [observationDraft(FAMILY, 4, { observedAt: LATEST })],
    });
    await foundation.store.savePublicObservation({
      id: "00000000-0000-4000-8000-0000000000b1",
      sourceId: shared.id,
      registeredSourceId: "toscane",
      familyId: FAMILY,
      adapterId: identity.adapterId,
      adapterVersion: identity.adapterVersion,
      schemaVersion: 1,
      productName: "Family life-01",
      canonicalUrl: `https://www.toscane-boutique.fr/fr/pantalons/toscane/modele-p-${FAMILY}-coul-1.htm`,
      priceAmount: "49.00",
      currency: "EUR",
      colorPatternIds: ["c1", "c2", "c3", "c4"],
      colorPatternNames: ["Color 1", "Color 2", "Color 3", "Color 4"],
      distinctVariationCount: 4,
      sizes: ["1", "2"],
      lengths: null,
      imageUrl: "https://cdn.toscane-boutique.fr/products_images/front.jpg",
      categoryName: "Pantalons",
      observedAt: FIRST,
      provenance: {
        version: 1,
        adapterId: identity.adapterId,
        adapterVersion: identity.adapterVersion,
        schemaVersion: 1,
        categoryIds: [],
      },
      contentKey: "lifecycle-first",
      createdAt: FIRST,
    });
    await foundation.service.finalizeMonitorJob({
      jobId: claimed!.job.id,
      claimToken: claimed!.job.claimToken!,
      status: "completed",
      sourceCoverage: completedCoverage(claimed!.job),
    });
    const page = await readResults(foundation.service, queued.id, new URLSearchParams({ sort: "score", level: "all" }));
    assert.equal(page.results[0]?.score.scoreType, "BESTSELLER_SCORE");
    assert.equal(page.results[0]?.lifecycle?.firstObservedAt, FIRST);
    assert.equal(page.results[0]?.lifecycle?.latestObservedAt, LATEST);
    assert.equal(page.results[0]?.lifecycle?.observedSpanDays, 13);
    assert.equal(JSON.stringify(page.results[0]).includes("familyId"), false);
  });

  it("does not let organization B read organization A lifecycle results", async () => {
    const clock = createClock("2026-12-14T12:00:00.000Z");
    const foundation = createFoundation({ clock, plans: { [ORG_A]: "full", [ORG_B]: "full" } });
    const monitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: {
        version: 1,
        name: "Lifecycle isolation",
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
      observations: [observationDraft(FAMILY, 4, { observedAt: LATEST })],
    });
    await foundation.service.finalizeMonitorJob({
      jobId: claimed!.job.id,
      claimToken: claimed!.job.claimToken!,
      status: "completed",
      sourceCoverage: completedCoverage(claimed!.job),
    });
    await assert.rejects(
      () =>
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
});
