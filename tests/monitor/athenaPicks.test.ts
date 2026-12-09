/**
 * Athena Picks ranking. Uses loaded V1 scores and V2 readings only.
 */

import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { IntelligenceResults } from "../../components/monitor/IntelligenceResults";
import {
  ATHENA_PICKS_SHORTLIST,
  WATCHING_PER_CATEGORY,
  alsoWorthWatching,
  athenaPicksShortlist,
  commercialExplanation,
  rankQualifyingOpportunities,
  validatedPopularity,
  type PickEntry,
} from "../../lib/monitor/athenaPicks";
import { commercialJoinKey, type CommercialReading } from "../../lib/monitor/commercialIntelligence";
import type { CustomerIntelligenceResult } from "../../lib/monitor/intelligenceResult";
import { readResults } from "../../services/monitor/monitorCustomerApi";
import { ORG_A, USER_A, completedCoverage, createFoundation, observationDraft, toscaneConfiguration } from "./helpers";
import { de } from "../../lib/tenantI18n/messages/de";
import { en } from "../../lib/tenantI18n/messages/en";
import { es } from "../../lib/tenantI18n/messages/es";
import { fr } from "../../lib/tenantI18n/messages/fr";
import { it as itMessages } from "../../lib/tenantI18n/messages/it";
import { pt } from "../../lib/tenantI18n/messages/pt";

const LANGUAGES = [en, fr, es, itMessages, de, pt];

function result(
  id: string,
  score: 3 | 4 | 5,
  category = "Pantalons",
  sourceId = "toscane",
): CustomerIntelligenceResult {
  return {
    observationId: id,
    sourceId,
    retailer: "Toscane",
    productName: id,
    category,
    priceAmount: "80.00",
    currency: "EUR",
    observedAt: "2026-12-09T06:00:00.000Z",
    productUrl: `https://www.toscane-boutique.fr/fr/pantalons/${id}`,
    imageUrl: null,
    score: {
      scoreType: "BESTSELLER_SCORE",
      methodologyVersion: 1,
      score,
      maximumScore: 5,
      classificationKey: score === 5 ? "exceptional" : score === 4 ? "strong" : "emerging",
      derivation: "read_time_current_methodology",
    },
    changes: [],
  };
}

function reading(
  id: string,
  patch: Partial<CommercialReading> = {},
  sourceId = "toscane",
): CommercialReading {
  return {
    sourceId,
    retailer: "Toscane",
    productUrl: `https://www.toscane-boutique.fr/fr/pantalons/${id}`,
    observedAt: "2026-12-09T06:00:00.000Z",
    cycle: "initial",
    evidence: "observed",
    breadth: { state: "observed", colorCount: 4 },
    assortment: { status: "initial", added: null, removed: null },
    availability: {
      confirmedInventory: false,
      state: "observed",
      available: 2,
      unavailable: 1,
      unknown: 0,
      conflicting: 0,
    },
    popularity: [
      {
        category: "Pantalons",
        position: 4,
        denominator: 20,
        priorPosition: null,
        comparable: false,
        verifiedSales: false,
        uniqueFamilyRank: false,
        granularity: "color_card",
        state: "reported",
      },
    ],
    price: {
      status: "initial",
      amount: "80.00",
      currency: "EUR",
      priorAmount: null,
      direction: null,
      origin: "observed",
    },
    ...patch,
  };
}

function entry(id: string, score: 3 | 4 | 5, commercial: CommercialReading | null, category?: string): PickEntry {
  return { result: result(id, score, category), reading: commercial };
}

describe("Athena Picks ranking", () => {
  it("ranks by V1 score, then popularity only inside one comparable category", () => {
    const ranked = rankQualifyingOpportunities([
      entry("low-score", 4, reading("low-score", { popularity: [position("Pantalons", 1, 20)] })),
      entry("later", 5, reading("later", { popularity: [position("Pantalons", 8, 20)] })),
      entry("earlier", 5, reading("earlier", { popularity: [position("Pantalons", 2, 20)] })),
      entry("other-category", 5, reading("other-category", { popularity: [position("Robes", 1, 20)] }), "Robes"),
      entry("other-denominator", 5, reading("other-denominator", { popularity: [position("Pantalons", 1, 100)] })),
      entry("missing", 5, reading("missing", { popularity: [] })),
    ]);
    assert.deepEqual(
      ranked.map((item) => item.result.observationId),
      ["earlier", "later", "other-category", "other-denominator", "missing", "low-score"],
    );
    const blocked = rankQualifyingOpportunities([
      entry("wide", 5, reading("wide", { popularity: [position("Pantalons", 8, 20)] })),
      entry("anchor", 5, null),
      entry("tight", 5, reading("tight", { popularity: [position("Pantalons", 2, 20)] })),
    ]);
    assert.deepEqual(
      blocked.map((item) => item.result.observationId),
      ["wide", "anchor", "tight"],
    );
    const priced = rankQualifyingOpportunities([
      entry("reduced", 5, reading("reduced", { popularity: [], price: price("reduced", "70.00", "90.00"), availability: counts(0, 9) })),
      entry("increased", 5, reading("increased", { popularity: [], price: price("increased", "90.00", "70.00"), availability: counts(9, 0) })),
    ]);
    assert.deepEqual(
      priced.map((item) => item.result.observationId),
      ["reduced", "increased"],
    );
    const picks = athenaPicksShortlist([
      entry("p4", 5, reading("p4", { popularity: [position("Pantalons", 4, 20)] })),
      entry("p1", 5, reading("p1", { popularity: [position("Pantalons", 1, 20)] })),
      entry("p3", 5, reading("p3", { popularity: [position("Pantalons", 3, 20)] })),
      entry("p2", 5, reading("p2", { popularity: [position("Pantalons", 2, 20)] })),
      entry("emerging", 3, reading("emerging", { popularity: [position("Pantalons", 1, 20)] })),
    ]);
    assert.equal(ATHENA_PICKS_SHORTLIST, 3);
    assert.deepEqual(
      picks.map((item) => item.result.observationId),
      ["p1", "p2", "p3"],
    );
    assert.equal(picks.every((item) => item.result.score.score === 5), true);
  });

  it("keeps three leading non-V1 products in each comparable category", () => {
    const far = reading("far", { popularity: [position("Pantalons", 20, 20)] });
    const near = reading("near", { popularity: [position("Pantalons", 2, 20)] });
    const third = reading("third", { popularity: [position("Pantalons", 3, 20)] });
    const fourth = reading("fourth", { popularity: [position("Pantalons", 4, 20)] });
    const dress = reading("dress", { popularity: [position("Robes", 1, 12)] });
    const otherScale = reading("other-scale", { popularity: [position("Pantalons", 1, 100)] });
    const scored = reading("scored", { popularity: [position("Pantalons", 1, 20)] });
    const incomplete = reading("incomplete", {
      popularity: [position("Jupes", null, null, "incomplete")],
    });
    const missing = reading("missing", { popularity: [], evidence: "missing" });
    const qualified = commercialJoinKey(scored.sourceId, scored.productUrl);
    assert.ok(qualified);
    const watched = alsoWorthWatching([far, near, fourth, third, dress, otherScale, scored, incomplete, missing], new Set([qualified]));
    assert.equal(WATCHING_PER_CATEGORY, 3);
    assert.deepEqual(
      watched.map((item) => item.productUrl.split("/").at(-1)),
      ["near", "third", "fourth", "dress", "other-scale"],
    );
    assert.equal(validatedPopularity(incomplete).length, 0);
    assert.equal(validatedPopularity(far)[0]?.position, 20);
  });

  it("explains with observed indicators and does not treat price or unavailability as a sales signal", () => {
    const compared = reading("compared", {
      cycle: "compared",
      assortment: { status: "changed", added: 1, removed: 0 },
      popularity: [position("Pantalons", 3, 20, "reported", 5)],
      availability: {
        confirmedInventory: false,
        state: "observed",
        available: 2,
        unavailable: 1,
        unknown: 1,
        conflicting: 1,
      },
      price: price("reduced", "79.00", "89.00"),
    });
    const text = commercialExplanation(compared, en.monitor.commercial);
    assert.match(text, /Moved from 5th to 3rd in retailer popularity ranking \(20 color-specific listings\)\./);
    assert.match(text, /Offered in 4 colors or patterns\./);
    assert.match(text, /1 added, 0 removed/);
    assert.match(text, /2 of 5 observed variants available\./);
    assert.match(text, /1 observed variant has an unknown state\./);
    assert.match(text, /1 observed variant has conflicting availability\./);
    assert.doesNotMatch(text, /0 unavailable|0 unknown|0 conflicting|Color-card/);
    assert.match(text, /Reduced from 89\.00 EUR/);
    assert.doesNotMatch(text, /\b(sold|sales|favorable|positive|negative|forecast)\b/i);
    assert.match(commercialExplanation(compared, fr.monitor.commercial, "fr"), /5e à 3e/);
    assert.match(commercialExplanation(compared, de.monitor.commercial, "de"), /5\. auf 3\./);
    assert.equal(commercialExplanation(reading("none", { popularity: [], breadth: { state: "missing", colorCount: null }, availability: { confirmedInventory: false, state: "missing", available: null, unavailable: null, unknown: null, conflicting: null }, price: { status: "missing", amount: null, currency: null, priorAmount: null, direction: null, origin: null } }), en.monitor.commercial), "");
    const keys = ["picksTitle", "picksSupport", "picksDetail", "watchingTitle", "watchingSupport"] as const;
    for (const messages of LANGUAGES) {
      for (const key of keys) {
        assert.equal(messages.monitor.commercial[key].trim().length > 0, true, key);
      }
    }
    assert.notEqual(fr.monitor.commercial.picksTitle, en.monitor.commercial.picksTitle);
    assert.notEqual(de.monitor.commercial.watchingTitle, en.monitor.commercial.watchingTitle);
    assert.match(en.monitor.commercial.picksSupport, /this analysis/);
    assert.doesNotMatch(en.monitor.commercial.picksSupport, /this page/);
    assert.match(en.monitor.commercial.watchingSupport, /three/);
  });

  it("places Athena Picks above the preserved filters and keeps the original list order", () => {
    const cards = [
      result("wide", 5),
      result("tight", 5),
      result("strong", 4),
    ];
    const readings = [
      reading("wide", { popularity: [position("Pantalons", 8, 20)] }),
      reading("tight", { popularity: [position("Pantalons", 2, 20)] }),
      reading("watch", { popularity: [position("Robes", 15, 40)] }),
    ];
    const html = renderToStaticMarkup(
      createElement(IntelligenceResults, {
        ...viewProps("latest"),
        results: cards,
        commercialReadings: readings,
        analysisPicks: [
          entry("leader", 5, reading("leader", { popularity: [position("Pantalons", 1, 20)] })),
          entry("tight", 5, reading("tight", { popularity: [position("Pantalons", 2, 20)] })),
          entry("wide", 5, reading("wide", { popularity: [position("Pantalons", 8, 20)] })),
        ],
        analysisWatching: [readings[2]!],
      }),
    );
    assert.ok(html.indexOf("data-athena-picks") < html.indexOf("data-score-tier"));
    assert.match(html, /Athena Picks/);
    assert.match(html, /Also Worth Watching/);
    assert.match(html, /data-score="5"/);
    assert.match(html, /data-score="4"/);
    assert.match(html, /Reset filters/);
    assert.match(html, /Not verified sales/);
    const picks = html.slice(html.indexOf("data-athena-picks"), html.indexOf("data-score-distribution"));
    assert.match(picks, /data-athena-pick="leader" data-pick-order="1"/);
    assert.ok(picks.indexOf('data-athena-pick="leader"') < picks.indexOf('data-athena-pick="tight"'));
    assert.ok(picks.indexOf('data-athena-pick="tight"') < picks.indexOf('data-athena-pick="wide"'));
    assert.match(picks, /data-pick-score="5"/);
    assert.match(picks, /data-pick-name/);
    assert.match(picks, /data-pick-price/);
    assert.match(picks, /data-pick-thumb/);
    assert.match(picks, /href="#intelligence-tight"/);
    assert.match(picks, /href="https:\/\/www\.toscane-boutique\.fr\/fr\/pantalons\/leader"/);
    assert.match(picks, /View intelligence/);
    assert.doesNotMatch(picks, /data-intelligence-card|data-athena-pick="strong"/);
    const list = html.slice(html.indexOf("data-intelligence-list"), html.indexOf("data-results-pagination"));
    assert.ok(list.indexOf('data-intelligence-card="wide"') < list.indexOf('data-intelligence-card="tight"'));
    assert.ok(list.indexOf('data-intelligence-card="tight"') < list.indexOf('data-intelligence-card="strong"'));
    assert.doesNotMatch(list, /qa-fixture|watch/);
    assert.ok(html.indexOf("data-intelligence-list") < html.indexOf("data-results-pagination"));
    assert.ok(html.indexOf("data-results-pagination") < html.indexOf("data-also-worth-watching"));
    const watching = html.slice(html.indexOf("data-also-worth-watching"));
    assert.match(watching, /data-v1-score="absent"/);
    assert.match(watching, /15th in retailer popularity ranking \(40 color-specific listings\)/);
    assert.doesNotMatch(watching, /Color-card|0 unknown|0 conflicting/);
    assert.doesNotMatch(watching, /data-score="5"/);
    const historical = renderToStaticMarkup(
      createElement(IntelligenceResults, { ...viewProps("historical"), results: cards, commercialReadings: readings }),
    );
    assert.doesNotMatch(historical, /data-athena-picks|data-also-worth-watching/);
  });

  it("selects the highest V1 score across the analysis, including another page and another sort", async () => {
    const { service } = createFoundation({ plans: { [ORG_A]: "full" } });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration(),
    });
    const queued = await service.enqueueMonitorJob({
      organizationId: ORG_A,
      monitorId: monitor.id,
      forceFresh: true,
    });
    const claimed = await service.claimNextMonitorJob();
    assert.ok(claimed);
    const drafts = [
      observationDraft("leader", 4, { priceAmount: "200.00", productName: "Leader" }),
      ...Array.from({ length: 26 }, (_, index) =>
        observationDraft(`m${index}`, 2, { priceAmount: "10.00", productName: `Model ${index}` }),
      ),
    ];
    await service.persistMonitorObservations({
      jobId: claimed.job.id,
      claimToken: claimed.job.claimToken!,
      observations: drafts.slice(0, 20),
    });
    await service.persistMonitorObservations({
      jobId: claimed.job.id,
      claimToken: claimed.job.claimToken!,
      observations: drafts.slice(20),
    });
    await service.finalizeMonitorJob({
      jobId: claimed.job.id,
      claimToken: claimed.job.claimToken!,
      status: "partial",
      sourceCoverage: completedCoverage(claimed.job),
    });
    const first = await readResults(service, queued.id, new URLSearchParams({ sort: "price_asc", page: "1" }));
    const second = await readResults(service, queued.id, new URLSearchParams({ sort: "price_asc", page: "2" }));
    assert.equal(first.results.length <= 24, true);
    assert.equal(first.results.some((card) => card.productName === "Leader"), false);
    assert.deepEqual(
      first.picks.map((item) => item.result.productName),
      ["Leader"],
    );
    assert.equal(first.picks[0]?.result.score.score, 5);
    assert.equal(first.picks[0]?.result.imageUrl?.startsWith("https://"), true);
    assert.deepEqual(
      second.picks.map((item) => item.result.observationId),
      first.picks.map((item) => item.result.observationId),
    );
    assert.equal(second.watching.length, 0);
  });
});

function position(
  category: string,
  positionValue: number | null,
  denominator: number | null,
  state: "reported" | "incomplete" = "reported",
  prior: number | null = null,
): CommercialReading["popularity"][number] {
  return {
    category,
    position: positionValue,
    denominator,
    priorPosition: prior,
    comparable: prior != null,
    verifiedSales: false,
    uniqueFamilyRank: false,
    granularity: "color_card",
    state,
  };
}

function price(direction: "reduced" | "increased", amount: string, priorAmount: string): CommercialReading["price"] {
  return {
    status: "comparable",
    amount,
    currency: "EUR",
    priorAmount,
    direction,
    origin: "observed",
  };
}

function counts(available: number, unavailable: number): CommercialReading["availability"] {
  return {
    confirmedInventory: false,
    state: "observed",
    available,
    unavailable,
    unknown: 0,
    conflicting: 0,
  };
}

function viewProps(execution: "latest" | "historical") {
  return {
    copy: en.monitor,
    locale: "en",
    loading: false,
    results: [] as CustomerIntelligenceResult[],
    total: 3,
    page: 1,
    pageCount: 1,
    level: "all" as const,
    sort: "score" as const,
    website: "",
    category: "",
    maxPrice: "",
    change: "",
    exactScore: null,
    distribution: { exceptional: 2, strong: 1, emerging: 0 },
    filterSources: [],
    filterCategories: [],
    scope: {
      monitorName: "Pants",
      execution,
      retailers: ["Toscane"],
      categories: ["Pantalons"],
      wholeCatalog: false,
      executedAt: "2026-12-09T06:00:00.000Z",
    },
    onLevel: () => undefined,
    onSort: () => undefined,
    onWebsite: () => undefined,
    onCategory: () => undefined,
    onMaxPrice: () => undefined,
    onChange: () => undefined,
    onExactScore: () => undefined,
    onApply: () => undefined,
    onReset: () => undefined,
    onPage: () => undefined,
    selection: "ready" as const,
  };
}
