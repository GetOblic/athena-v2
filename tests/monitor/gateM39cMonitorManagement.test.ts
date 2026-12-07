/**
 * Executive Overview monitor discovery.
 * The fixture is in memory. It does not create monitors or run an acquisition.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { createElement, useState, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { MonitorDashboard, type MonitorCardView } from "../../components/monitor/MonitorDashboard";
import {
  arrangeMonitors,
  DEFAULT_MONITOR_COLLECTION,
  monitorCollectionIsDefault,
  monitorCollectionIsFiltering,
  monitorMatchesQuery,
  monitorMethodChoices,
  monitorPresentationStatus,
  monitorSearchCorpus,
  monitorSourceChoices,
  monitorStatusChoices,
  normalizeMonitorSearch,
  type MonitorCollectionControls,
} from "../../lib/monitor/monitorCollection";
import { getTenantMessages } from "../../lib/tenantI18n/getTenantMessages";
import type { TenantMessages } from "../../lib/tenantI18n/types";
import { ORGANIZATION_LANGUAGES } from "../../services/organizationLanguage";
import { de } from "../../lib/tenantI18n/messages/de";
import { en } from "../../lib/tenantI18n/messages/en";
import { es } from "../../lib/tenantI18n/messages/es";
import { fr } from "../../lib/tenantI18n/messages/fr";
import { it as itMessages } from "../../lib/tenantI18n/messages/it";
import { pt } from "../../lib/tenantI18n/messages/pt";

const ROOT = "/Users/laurentcohen/Athena/athena-v3-monitor-3";
const FASHION = ["Fashion & Apparel"];

function monitor(
  patch: Partial<MonitorCardView> & { id: string; name: string; sources: NonNullable<MonitorCardView["sources"]> },
): MonitorCardView {
  return {
    capability: "Bestseller Intelligence",
    industries: FASHION,
    coverageLimited: false,
    detectedOpportunities: 1,
    modelsAnalyzed: 1,
    acquisition: "companion",
    lastAnalysis: null,
    status: null,
    ...patch,
    retailers: patch.retailers ?? patch.sources.map((source) => source.label).join(", "),
    scope: patch.scope ?? (patch.categories ?? []).join(", "),
  };
}

function collectionFixture(): MonitorCardView[] {
  const rows: MonitorCardView[] = [
    monitor({
      id: "running-new",
      name: "Running combined",
      sources: [
        { id: "bonobo", label: "Bonobo" },
        { id: "breal", label: "Bréal" },
      ],
      categories: ["Robes"],
      status: "Running",
      statusCode: "processing",
      analyzedAt: "2026-12-07T12:00:00.000Z",
      createdAt: "2026-11-01T00:00:00.000Z",
      modelsAnalyzed: 100,
      detectedOpportunities: 8,
    }),
    monitor({
      id: "bonobo-done",
      name: "Bonobo dresses",
      sources: [{ id: "bonobo", label: "Bonobo" }],
      categories: ["Robes Femme"],
      status: "Completed",
      statusCode: "completed",
      analyzedAt: "2026-12-06T00:00:00.000Z",
      createdAt: "2026-10-01T00:00:00.000Z",
      modelsAnalyzed: 40,
      detectedOpportunities: 10,
    }),
    monitor({
      id: "breal-denim",
      name: "Bréal denim",
      sources: [{ id: "breal", label: "Bréal" }],
      categories: ["Jeans Femme"],
      status: "Completed",
      statusCode: "completed",
      analyzedAt: "2026-12-05T00:00:00.000Z",
      createdAt: "2026-12-02T00:00:00.000Z",
      modelsAnalyzed: 80,
      detectedOpportunities: 5,
    }),
    monitor({
      id: "toscane-auto",
      name: "Toscane catalog",
      sources: [{ id: "toscane", label: "Toscane" }],
      categories: ["Entire catalog"],
      status: "Completed",
      statusCode: "completed",
      analyzedAt: "2026-12-04T00:00:00.000Z",
      createdAt: "2026-09-01T00:00:00.000Z",
      modelsAnalyzed: 20,
      detectedOpportunities: 3,
      acquisition: "automatic",
    }),
    monitor({
      id: "partial-combo",
      name: "Limited jewels",
      sources: [
        { id: "bonobo", label: "Bonobo" },
        { id: "breal", label: "Bréal" },
      ],
      categories: ["Bijoux"],
      status: "Partial",
      statusCode: "partial",
      coverageLimited: true,
      analyzedAt: "2026-12-03T00:00:00.000Z",
      createdAt: "2026-08-01T00:00:00.000Z",
      modelsAnalyzed: 12,
      detectedOpportunities: 0,
    }),
    monitor({
      id: "queued-toscane",
      name: "Queued shirts",
      sources: [{ id: "toscane", label: "Toscane" }],
      categories: ["Chemises"],
      status: "Queued",
      statusCode: "queued",
      analyzedAt: "2026-12-02T00:00:00.000Z",
      createdAt: "2026-12-06T00:00:00.000Z",
      modelsAnalyzed: 15,
      detectedOpportunities: 2,
      acquisition: "automatic",
    }),
    monitor({
      id: "never",
      name: "Cache Cache coats",
      sources: [{ id: "cache-cache", label: "Cache Cache" }],
      categories: ["Manteaux"],
      status: null,
      statusCode: null,
      analyzedAt: null,
      createdAt: "2026-12-07T00:00:00.000Z",
      modelsAnalyzed: null,
      detectedOpportunities: null,
    }),
    monitor({
      id: "failed-one",
      name: "Failed bonobo",
      sources: [{ id: "bonobo", label: "Bonobo" }],
      categories: ["Pantalons"],
      status: "Failed",
      statusCode: "failed",
      analyzedAt: "2026-11-20T00:00:00.000Z",
      createdAt: "2026-07-01T00:00:00.000Z",
      modelsAnalyzed: null,
      detectedOpportunities: null,
    }),
    monitor({
      id: "cancelled-one",
      name: "Cancelled breal",
      sources: [{ id: "breal", label: "Bréal" }],
      categories: ["Jupes"],
      status: "Cancelled",
      statusCode: "cancelled",
      industries: [],
      analyzedAt: "2026-11-15T00:00:00.000Z",
      createdAt: "2026-06-01T00:00:00.000Z",
      modelsAnalyzed: 4,
      detectedOpportunities: 1,
    }),
    monitor({
      id: "blocked-one",
      name: "Blocked cache",
      sources: [{ id: "cache-cache", label: "Cache Cache" }],
      categories: ["Sacs"],
      capability: "Existing configuration",
      status: "Blocked",
      statusCode: "blocked",
      analyzedAt: "2026-11-10T00:00:00.000Z",
      createdAt: "2026-05-01T00:00:00.000Z",
      modelsAnalyzed: 1,
      detectedOpportunities: 0,
    }),
    monitor({
      id: "tie-aaron",
      name: "Aaron",
      sources: [{ id: "toscane", label: "Toscane" }],
      categories: ["Vestes"],
      status: "Completed",
      statusCode: "completed",
      analyzedAt: "2026-12-01T00:00:00.000Z",
      createdAt: "2026-04-02T00:00:00.000Z",
      modelsAnalyzed: 0,
      detectedOpportunities: 0,
      acquisition: "automatic",
    }),
    monitor({
      id: "tie-zeta",
      name: "Zeta",
      sources: [{ id: "toscane", label: "Toscane" }],
      categories: ["Vestes"],
      status: "Completed",
      statusCode: "completed",
      analyzedAt: "2026-12-01T00:00:00.000Z",
      createdAt: "2026-04-01T00:00:00.000Z",
      modelsAnalyzed: 0,
      detectedOpportunities: 0,
      acquisition: "automatic",
    }),
    monitor({
      id: "unavailable",
      name: "Middle gap",
      sources: [{ id: "breal", label: "Bréal" }],
      categories: ["Bébé"],
      status: "Completed",
      statusCode: "completed",
      analyzedAt: "2026-11-01T00:00:00.000Z",
      createdAt: "2026-03-01T00:00:00.000Z",
      modelsAnalyzed: 5,
      detectedOpportunities: null,
    }),
    monitor({
      id: "etoile",
      name: "Étoile",
      sources: [{ id: "breal", label: "Bréal" }],
      categories: ["Bébé"],
      status: "Completed",
      statusCode: "completed",
      analyzedAt: "2026-10-01T00:00:00.000Z",
      createdAt: "2026-02-01T00:00:00.000Z",
      modelsAnalyzed: 7,
      detectedOpportunities: 4,
    }),
  ];
  return rows.map((card) => ({
    ...card,
    sources: card.sources?.map((source) => ({ ...source })),
    categories: card.categories ? [...card.categories] : undefined,
    industries: card.industries ? [...card.industries] : undefined,
  }));
}

function ids(cards: readonly { id: string }[]): string[] {
  return cards.map((card) => card.id);
}

function controls(patch: Partial<MonitorCollectionControls> = {}): MonitorCollectionControls {
  return { ...DEFAULT_MONITOR_COLLECTION, ...patch };
}

function cardOrder(html: string): string[] {
  return [...html.matchAll(/data-monitor-card="([^"]+)"/g)].map((match) => match[1] ?? "");
}

function renderOverview(
  cards: MonitorCardView[],
  patch: {
    copy?: TenantMessages["monitor"];
    collection?: MonitorCollectionControls;
    metrics?: { configuredMonitors: number; modelsAnalyzed: number; distinctSources: number } | null;
    detectedOpportunities?: number | null;
    distribution?: { exceptional: number; strong: number; emerging: number } | null;
    loaded?: boolean;
  } = {},
): string {
  return renderToStaticMarkup(
    createElement(MonitorDashboard, {
      copy: patch.copy ?? en.monitor,
      loaded: patch.loaded ?? true,
      locale: "en",
      metrics: patch.metrics === undefined ? { configuredMonitors: 14, modelsAnalyzed: 468, distinctSources: 4 } : patch.metrics,
      detectedOpportunities: patch.detectedOpportunities === undefined ? 120 : patch.detectedOpportunities,
      distribution: patch.distribution === undefined ? { exceptional: 20, strong: 40, emerging: 60 } : patch.distribution,
      overlappingFamilies: 3,
      cards,
      collection: patch.collection,
      onCreate: () => undefined,
      onOpenNetwork: () => undefined,
      onRequestSource: () => undefined,
      onView: () => undefined,
      onRun: () => undefined,
      onEdit: () => undefined,
    }),
  );
}

describe("gate M3.9C monitor management", () => {
  it("orders monitors by the latest analysis and keeps never-analyzed monitors last", () => {
    const cards = collectionFixture();
    const ordered = arrangeMonitors(cards, DEFAULT_MONITOR_COLLECTION);
    assert.deepEqual(ids(ordered), [
      "running-new",
      "bonobo-done",
      "breal-denim",
      "toscane-auto",
      "partial-combo",
      "queued-toscane",
      "tie-aaron",
      "tie-zeta",
      "failed-one",
      "cancelled-one",
      "blocked-one",
      "unavailable",
      "etoile",
      "never",
    ]);
    assert.equal(ordered.at(-1)?.id, "never");
    assert.deepEqual(cardOrder(renderOverview(cards)), ids(ordered));
  });

  it("searches monitor names, retailers, categories and capabilities without technical identifiers", () => {
    const cards = collectionFixture();
    assert.deepEqual(ids(arrangeMonitors(cards, controls({ query: "étoile" }))), ["etoile"]);
    assert.deepEqual(ids(arrangeMonitors(cards, controls({ query: "Bonobo" }))).sort(), ["bonobo-done", "failed-one", "partial-combo", "running-new"]);
    assert.deepEqual(ids(arrangeMonitors(cards, controls({ query: "Bijoux" }))), ["partial-combo"]);
    assert.deepEqual(ids(arrangeMonitors(cards, controls({ query: "Existing configuration" }))), ["blocked-one"]);
    assert.ok(ids(arrangeMonitors(cards, controls({ query: "Bestseller" }))).includes("bonobo-done"));
    assert.equal(ids(arrangeMonitors(cards, controls({ query: "Bestseller" }))).includes("blocked-one"), false);
    const coats = cards.find((card) => card.id === "never");
    assert.ok(coats);
    assert.equal(monitorSearchCorpus(coats).includes("cache-cache"), false);
    assert.equal(monitorMatchesQuery(coats, "cache-cache"), false);
    assert.equal(monitorMatchesQuery(coats, "Cache Cache"), true);
    assert.equal(monitorSearchCorpus(coats).includes("BESTSELLER_SCORE"), false);
    assert.equal(monitorSearchCorpus(coats).includes(coats.id), false);
    const fashion = ids(arrangeMonitors(cards, controls({ query: "Apparel" })));
    assert.ok(fashion.includes("bonobo-done"));
    assert.equal(fashion.includes("cancelled-one"), false);
    assert.deepEqual(ids(arrangeMonitors([{ ...cards[0]!, industries: ["Mode et habillement"] }], controls({ query: "habillement" }))), ["running-new"]);
  });

  it("matches retailers inside multi-retailer monitors and keeps never-analyzed monitors discoverable", () => {
    const cards = collectionFixture();
    const bonobo = ids(arrangeMonitors(cards, controls({ sourceId: "bonobo" })));
    assert.ok(bonobo.includes("bonobo-done"));
    assert.ok(bonobo.includes("running-new"));
    assert.ok(bonobo.includes("partial-combo"));
    assert.equal(bonobo.includes("breal-denim"), false);
    const breal = arrangeMonitors(cards, controls({ query: "Breal" }));
    assert.ok(breal.some((card) => card.id === "breal-denim"));
    assert.ok(breal.some((card) => card.sources?.some((source) => source.id === "bonobo")));
    const undiscovered = arrangeMonitors(cards, controls({ sourceId: "cache-cache", status: "not_analyzed" }));
    assert.deepEqual(ids(undiscovered), ["never"]);
    assert.equal(undiscovered[0]?.modelsAnalyzed, null);
  });

  it("folds case, accents and whitespace", () => {
    const cards = collectionFixture();
    assert.equal(normalizeMonitorSearch("  Bréal \n "), "breal");
    assert.deepEqual(ids(arrangeMonitors(cards, controls({ query: "  BREAL  " }))).includes("breal-denim"), true);
    assert.deepEqual(
      ids(arrangeMonitors(cards, controls({ query: "bebe" }))).sort(),
      ["etoile", "unavailable"],
    );
    assert.deepEqual(ids(arrangeMonitors(cards, controls({ query: "robes    femme" }))), ["bonobo-done"]);
  });

  it("filters by the status shown on the card, including a newer run over a completed baseline", () => {
    const cards = collectionFixture();
    assert.equal(monitorPresentationStatus({ statusCode: "processing", coverageLimited: false }), "in_progress");
    assert.equal(monitorPresentationStatus({ statusCode: "queued" }), "in_progress");
    assert.equal(monitorPresentationStatus({ statusCode: "partial", coverageLimited: true }), "partial");
    assert.equal(monitorPresentationStatus({ statusCode: null, coverageLimited: true }), "partial");
    assert.equal(monitorPresentationStatus({ statusCode: "completed", coverageLimited: true }), "completed");
    assert.equal(monitorPresentationStatus({ statusCode: "failed", coverageLimited: true }), "failed");
    assert.deepEqual(ids(arrangeMonitors(cards, controls({ status: "in_progress" }))).sort(), ["queued-toscane", "running-new"]);
    assert.equal(ids(arrangeMonitors(cards, controls({ status: "completed" }))).includes("running-new"), false);
    assert.deepEqual(ids(arrangeMonitors(cards, controls({ status: "partial" }))), ["partial-combo"]);
    assert.deepEqual(ids(arrangeMonitors(cards, controls({ status: "not_analyzed" }))), ["never"]);
    assert.deepEqual(ids(arrangeMonitors(cards, controls({ status: "failed" }))), ["failed-one"]);
    assert.deepEqual(ids(arrangeMonitors(cards, controls({ status: "cancelled" }))), ["cancelled-one"]);
    assert.deepEqual(ids(arrangeMonitors(cards, controls({ status: "blocked" }))), ["blocked-one"]);
    const html = renderOverview(cards, { collection: controls({ status: "in_progress" }) });
    assert.match(html, /data-presentation-status="in_progress"/);
    assert.match(html, /Running/);
    assert.match(html, /Queued/);
    assert.doesNotMatch(html, /data-monitor-card="bonobo-done"/);
  });

  it("filters by the configured analysis method and hides internal acquisition names", () => {
    const cards = collectionFixture();
    assert.deepEqual(monitorMethodChoices(cards, ""), ["automatic", "companion"]);
    assert.deepEqual(ids(arrangeMonitors(cards, controls({ method: "automatic" }))).sort(), ["queued-toscane", "tie-aaron", "tie-zeta", "toscane-auto"]);
    assert.equal(ids(arrangeMonitors(cards, controls({ method: "companion" }))).includes("toscane-auto"), false);
    const html = renderOverview(cards);
    assert.match(html, /Automatic intelligence/);
    assert.match(html, /Browser-assisted intelligence/);
    assert.doesNotMatch(html, /BROWSER_COMPANION|SERVER/);
  });

  it("applies search, source, status and method together, then sorts the result", () => {
    const cards = collectionFixture();
    const matched = arrangeMonitors(cards, controls({ query: "bonobo", sourceId: "bonobo", status: "completed", method: "companion" }));
    assert.deepEqual(ids(matched), ["bonobo-done"]);
    const recentFirst = arrangeMonitors(cards, controls({ sourceId: "breal", sort: "recent" }));
    assert.equal(recentFirst[0]?.id, "running-new");
    assert.ok(recentFirst.some((card) => card.id === "breal-denim"));
  });

  it("sorts by creation, name, opportunities and analyzed models", () => {
    const cards = collectionFixture();
    assert.equal(arrangeMonitors(cards, controls({ sort: "created" }))[0]?.id, "never");
    assert.equal(arrangeMonitors(cards, controls({ sort: "created" })).at(-1)?.id, "etoile");
    assert.deepEqual(ids(arrangeMonitors(cards, controls({ sort: "name_asc" }))).slice(0, 4), ["tie-aaron", "blocked-one", "bonobo-done", "breal-denim"]);
    assert.equal(arrangeMonitors(cards, controls({ sort: "name_desc" }))[0]?.id, "tie-zeta");
    assert.equal(arrangeMonitors(cards, controls({ sort: "name_desc" }))[1]?.id, "toscane-auto");
    assert.deepEqual(ids(arrangeMonitors(cards, controls({ sort: "opportunities" }))).slice(0, 3), ["bonobo-done", "running-new", "breal-denim"]);
    assert.deepEqual(ids(arrangeMonitors(cards, controls({ sort: "models" }))).slice(0, 3), ["running-new", "breal-denim", "bonobo-done"]);
  });

  it("places unavailable intelligence after a measured zero and breaks ties by name then id", () => {
    const cards = collectionFixture();
    const byOpportunities = ids(arrangeMonitors(cards, controls({ sort: "opportunities" })));
    const aaron = byOpportunities.indexOf("tie-aaron");
    const limited = byOpportunities.indexOf("partial-combo");
    const missing = byOpportunities.indexOf("unavailable");
    assert.ok(aaron < limited);
    assert.ok(limited < missing);
    assert.ok(byOpportunities.indexOf("tie-zeta") < missing);
    const byModels = ids(arrangeMonitors(cards, controls({ sort: "models" })));
    assert.ok(byModels.indexOf("tie-aaron") < byModels.indexOf("never"));
    assert.ok(byModels.indexOf("tie-zeta") < byModels.indexOf("failed-one"));
    assert.equal(cards.find((card) => card.id === "tie-aaron")?.detectedOpportunities, 0);
    assert.equal(cards.find((card) => card.id === "unavailable")?.detectedOpportunities, null);
    assert.deepEqual(ids(arrangeMonitors(cards, controls({ sort: "recent" }))).slice(6, 8), ["tie-aaron", "tie-zeta"]);
  });

  it("keeps the original collection, retailer order and filter choices stable", () => {
    const cards = collectionFixture();
    const before = ids(cards);
    const retailerOrder = cards.find((card) => card.id === "running-new")?.sources?.map((source) => source.id);
    arrangeMonitors(cards, controls({ sort: "name_desc", query: "breal" }));
    assert.deepEqual(ids(cards), before);
    assert.deepEqual(cards.find((card) => card.id === "running-new")?.sources?.map((source) => source.id), retailerOrder);
    const sources = monitorSourceChoices(cards, "cache-cache", "en").map((source) => source.id);
    assert.deepEqual(sources, ["bonobo", "breal", "cache-cache", "toscane"]);
    const completedOnly = cards.filter((card) => card.statusCode === "completed");
    const retained = monitorStatusChoices(completedOnly, "not_analyzed");
    assert.ok(retained.includes("completed"));
    assert.ok(retained.includes("not_analyzed"));
    const methods = monitorMethodChoices(completedOnly, "companion");
    assert.deepEqual(methods, ["automatic", "companion"]);
    const html = renderOverview(cards, { collection: controls({ status: "completed" }) });
    assert.match(html, /value="cache-cache"/);
    assert.match(html, /Not analyzed yet/);
    assert.match(html, /Browser-assisted intelligence/);
    assert.match(html, />Selected</);
  });

  it("resets search, filters and sorting together", () => {
    const active = controls({ query: "Bonobo", sourceId: "bonobo", status: "completed", method: "companion", sort: "name_asc" });
    assert.equal(monitorCollectionIsDefault(active), false);
    assert.equal(monitorCollectionIsFiltering(active), true);
    assert.equal(monitorCollectionIsDefault(DEFAULT_MONITOR_COLLECTION), true);
    assert.equal(monitorCollectionIsFiltering(DEFAULT_MONITOR_COLLECTION), false);
    const html = renderOverview(collectionFixture(), { collection: active });
    assert.match(html, /value="Bonobo"/);
    assert.doesNotMatch(html, /data-monitor-reset="true" disabled=""/);
    const idle = renderOverview(collectionFixture());
    assert.match(idle, /data-monitor-reset="true" disabled=""/);
  });

  it("counts singular and plural results from the loaded collection", () => {
    const cards = collectionFixture();
    const all = renderOverview(cards);
    assert.match(all, />14 Monitors</);
    assert.doesNotMatch(all, /data-monitor-results/);
    const one = renderOverview(cards, { collection: controls({ query: "Étoile" }) });
    assert.match(one, /Showing 1 of 14 Monitors/);
    assert.match(one, />14 Monitors</);
    const single = renderOverview([cards[0]!]);
    assert.match(single, />1 Monitor</);
    assert.doesNotMatch(single, /1 Monitors/);
    const noneOfOne = renderOverview([cards[0]!], { collection: controls({ query: "missing-monitor" }) });
    assert.match(noneOfOne, /Showing 0 of 1 Monitor/);
  });

  it("shows a filtered empty state without replacing the first-monitor experience", () => {
    const filtered = renderOverview(collectionFixture(), { collection: controls({ query: "zzzz-no-such-monitor" }) });
    assert.match(filtered, /data-monitor-empty-results/);
    assert.match(filtered, /No matching Monitors\./);
    assert.match(filtered, /Try another search or reset your filters\./);
    assert.equal(filtered.includes('data-monitor-empty="true"'), false);
    assert.doesNotMatch(filtered, /Create your first intelligence monitor/);
    const empty = renderOverview([], {
      metrics: { configuredMonitors: 0, modelsAnalyzed: 0, distinctSources: 0 },
      detectedOpportunities: null,
      distribution: null,
    });
    assert.match(empty, /data-monitor-empty="true"/);
    assert.match(empty, /Create your first intelligence monitor/);
    assert.match(empty, /New Monitor/);
    assert.doesNotMatch(empty, /data-monitor-toolbar/);
    assert.doesNotMatch(empty, /No matching Monitors/);
  });

  it("leaves global KPIs and the consolidated distribution unchanged while the card list is filtered", () => {
    const filtered = renderOverview(collectionFixture(), { collection: controls({ status: "not_analyzed" }) });
    assert.equal(metricText(filtered, "monitors"), "14");
    assert.equal(metricText(filtered, "models"), "468");
    assert.equal(metricText(filtered, "opportunities"), "120");
    assert.equal(metricText(filtered, "sources"), "4");
    assert.match(filtered, /data-overview-total="120"/);
    assert.match(filtered, /data-score-distribution/);
    assert.match(filtered, /data-overlapping-families="3"/);
    assert.match(filtered, /Showing 1 of 14 Monitors/);
    assert.doesNotMatch(filtered, /data-monitor-card="bonobo-done"/);
    const cleared = renderOverview(collectionFixture(), { collection: controls({ query: "zzzz-no-such-monitor" }) });
    assert.match(cleared, /data-overview-total="120"/);
    assert.equal(metricText(cleared, "models"), "468");
  });

  it("keeps view and run actions on the cards that remain visible", () => {
    const ready = renderOverview(collectionFixture(), { collection: controls({ query: "Bonobo dresses" }) });
    assert.match(ready, /data-primary-action="view"/);
    assert.match(ready, /Run intelligence analysis/);
    assert.match(ready, /Edit configuration/);
    const fresh = collectionFixture().find((card) => card.id === "never");
    assert.ok(fresh);
    const unanalyzed = renderOverview([fresh]);
    assert.match(unanalyzed, /data-primary-action="run"/);
    assert.match(unanalyzed, /Manteaux/);
    assert.match(unanalyzed, /Not analyzed yet/);
  });

  it("keeps collection controls in the workspace for the visit and out of browser storage", () => {
    const workspace = readFileSync(`${ROOT}/components/monitor/MonitorWorkspace.tsx`, "utf8");
    const history = readFileSync(`${ROOT}/components/monitor/HistoryAnalysisCard.tsx`, "utf8");
    assert.match(workspace, /useState\(DEFAULT_MONITOR_COLLECTION\)/);
    assert.match(workspace, /onCollectionChange=\{setCollection\}/);
    assert.equal(workspace.includes("setCollection("), false);
    assert.equal(workspace.includes("localStorage"), false);
    assert.equal(workspace.includes("sessionStorage"), false);
    assert.equal(history.includes("monitorCollection"), false);
    assert.equal(history.includes("arrangeMonitors"), false);
  });

  it("updates membership when a monitor status changes and does not clear the controls", () => {
    const cards = collectionFixture();
    const active = controls({ query: "Running combined", status: "in_progress" });
    assert.deepEqual(ids(arrangeMonitors(cards, active)), ["running-new"]);
    const refreshed = cards.map((card) =>
      card.id === "running-new" ? { ...card, status: "Completed", statusCode: "completed" as const } : card,
    );
    assert.deepEqual(ids(arrangeMonitors(refreshed, active)), []);
    assert.equal(active.query, "Running combined");
    assert.equal(active.status, "in_progress");
    assert.deepEqual(ids(arrangeMonitors(refreshed, { ...active, status: "completed" })), ["running-new"]);
  });

  it("renders the management copy in all six languages", () => {
    const headings = new Set<string>();
    const card = collectionFixture()[0]!;
    for (const language of ORGANIZATION_LANGUAGES) {
      const copy = getTenantMessages(language).monitor;
      headings.add(copy.intelligence.collection.heading);
      const html = renderOverview([card], {
        copy,
        collection: controls({ query: "missing-monitor" }),
      });
      assert.match(html, new RegExp(copy.intelligence.collection.heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
      assert.match(html, new RegExp(copy.intelligence.collection.searchPlaceholder.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
      assert.match(html, new RegExp(copy.intelligence.collection.allSources.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
      assert.match(html, new RegExp(copy.intelligence.collection.sortRecent.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
      assert.match(html, new RegExp(copy.intelligence.collection.emptyTitle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
      assert.match(html, new RegExp(copy.intelligence.collection.reset.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
      assert.match(html, /data-monitor-search/);
      assert.match(html, /data-monitor-clear-search/);
      assert.match(html, /for="monitor-search"/);
      assert.match(html, /focus-visible:outline/);
      assert.match(html, /motion-reduce:transition-none/);
      assert.match(html, /min-h-11/);
      assert.match(html, /flex-wrap/);
      assert.doesNotMatch(html, /overflow-x-auto/);
      assert.equal(html.includes("{count}"), false);
      assert.equal(html.includes("{shown}"), false);
      assert.equal(html.includes("{total}"), false);
      assert.match(html, /Showing|Affichage|Mostrando|Visualizzazione|angezeigt|mostrar/i);
    }
    assert.equal(headings.size, 6);
    assert.notEqual(fr.monitor.intelligence.collection.heading, en.monitor.intelligence.collection.heading);
    assert.notEqual(es.monitor.intelligence.collection.searchPlaceholder, en.monitor.intelligence.collection.searchPlaceholder);
    assert.notEqual(itMessages.monitor.intelligence.collection.reset, en.monitor.intelligence.collection.reset);
    assert.notEqual(de.monitor.intelligence.collection.emptyTitle, en.monitor.intelligence.collection.emptyTitle);
    assert.notEqual(pt.monitor.intelligence.collection.sortNameAsc, en.monitor.intelligence.collection.sortNameAsc);
  });

  it("uses the shared interaction language and keeps search visually ahead of the orange primary", () => {
    const html = renderOverview(collectionFixture().slice(0, 1));
    assert.match(html, /data-monitor-search="[^"]*" class="[^"]*border-white\/55/);
    assert.match(html, /data-monitor-source="true"/);
    assert.doesNotMatch(html, /data-monitor-search="[^"]*" class="[^"]*bg-\[#ff6600\]/);
    assert.doesNotMatch(html, /data-monitor-sort="true" class="[^"]*bg-\[#ff6600\]/);
    assert.match(html, /aria-label="Sort by"/);
  });
});

function metricText(html: string, metric: string): string {
  const match = html.match(new RegExp(`data-metric="${metric}"[\\s\\S]*?<p class="text-4xl[^"]*">([^<]*)</p>`));
  return match?.[1] ?? "";
}

function ensureDom(): HTMLElement {
  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", {
    url: "http://localhost/monitor",
    pretendToBeVisual: true,
  });
  const { window } = dom;
  Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: window });
  Object.defineProperty(globalThis, "document", { configurable: true, writable: true, value: window.document });
  Object.defineProperty(globalThis, "navigator", { configurable: true, writable: true, value: window.navigator });
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.HTMLInputElement = window.HTMLInputElement;
  globalThis.HTMLSelectElement = window.HTMLSelectElement;
  globalThis.Node = window.Node;
  globalThis.Event = window.Event;
  globalThis.MouseEvent = window.MouseEvent;
  globalThis.KeyboardEvent = window.KeyboardEvent;
  globalThis.MutationObserver = window.MutationObserver;
  globalThis.getComputedStyle = window.getComputedStyle.bind(window);
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return window.document.getElementById("root")!;
}

function setControlValue(element: HTMLInputElement | HTMLSelectElement, value: string) {
  const prototype = element instanceof window.HTMLSelectElement ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  assert.ok(setter);
  const previous = element.value;
  setter.call(element, value);
  const tracker = (element as HTMLInputElement & { _valueTracker?: { setValue: (next: string) => void } })._valueTracker;
  tracker?.setValue(previous);
  element.dispatchEvent(new window.Event(element instanceof window.HTMLSelectElement ? "change" : "input", { bubbles: true }));
}

function VisitHarness({ cards }: { cards: MonitorCardView[] }): ReactNode {
  const [surface, setSurface] = useState<"overview" | "monitor">("overview");
  const [collection, setCollection] = useState(DEFAULT_MONITOR_COLLECTION);
  const [items, setItems] = useState(cards);
  return createElement(
    "div",
    null,
    createElement("button", { type: "button", "data-open-monitor": "true", onClick: () => setSurface("monitor") }, "Open"),
    createElement("button", { type: "button", "data-back-overview": "true", onClick: () => setSurface("overview") }, "Back"),
    createElement(
      "button",
      {
        type: "button",
        "data-refresh-status": "true",
        onClick: () =>
          setItems((current) =>
            current.map((card) => (card.id === "running-new" ? { ...card, status: "Completed", statusCode: "completed" } : card)),
          ),
      },
      "Refresh",
    ),
    surface === "overview"
      ? createElement(MonitorDashboard, {
          copy: en.monitor,
          loaded: true,
          locale: "en",
          metrics: { configuredMonitors: 14, modelsAnalyzed: 468, distinctSources: 4 },
          detectedOpportunities: 120,
          distribution: { exceptional: 20, strong: 40, emerging: 60 },
          cards: items,
          collection,
          onCollectionChange: setCollection,
          onCreate: () => undefined,
          onOpenNetwork: () => undefined,
          onRequestSource: () => undefined,
          onView: () => undefined,
          onRun: () => undefined,
          onEdit: () => undefined,
        })
      : createElement("p", { "data-monitor-detail": "true" }, "Monitor detail"),
  );
}

describe("gate M3.9C collection continuity", () => {
  it("keeps search, filters and sorting across monitor navigation and a background status change", async () => {
    const container = ensureDom();
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const root = createRoot(container);
    await act(async () => {
      root.render(createElement(VisitHarness, { cards: collectionFixture() }));
    });
    const search = container.querySelector<HTMLInputElement>("[data-monitor-search]");
    const status = container.querySelector<HTMLSelectElement>("[data-monitor-status]");
    assert.ok(search);
    assert.ok(status);
    await act(async () => {
      setControlValue(search, "Running combined");
      setControlValue(status, "in_progress");
    });
    assert.equal(container.querySelector<HTMLInputElement>("[data-monitor-search]")?.value, "Running combined");
    assert.match(container.innerHTML, /data-monitor-card="running-new"/);
    assert.doesNotMatch(container.innerHTML, /data-monitor-card="bonobo-done"/);
    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-open-monitor]")?.click();
    });
    assert.match(container.innerHTML, /data-monitor-detail/);
    assert.equal(container.querySelector("[data-monitor-search]"), null);
    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-back-overview]")?.click();
    });
    assert.equal(container.querySelector<HTMLInputElement>("[data-monitor-search]")?.value, "Running combined");
    assert.equal(container.querySelector<HTMLSelectElement>("[data-monitor-status]")?.value, "in_progress");
    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-refresh-status]")?.click();
    });
    assert.equal(container.querySelector<HTMLInputElement>("[data-monitor-search]")?.value, "Running combined");
    assert.equal(container.querySelector<HTMLSelectElement>("[data-monitor-status]")?.value, "in_progress");
    assert.match(container.innerHTML, /No matching Monitors/);
    assert.match(container.innerHTML, /data-metric="models"/);
    assert.match(container.innerHTML, />468</);
    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-monitor-reset]")?.click();
    });
    assert.equal(container.querySelector<HTMLInputElement>("[data-monitor-search]")?.value, "");
    assert.equal(container.querySelector<HTMLSelectElement>("[data-monitor-status]")?.value, "");
    assert.equal(container.querySelector<HTMLSelectElement>("[data-monitor-sort]")?.value, "recent");
    assert.match(container.innerHTML, /data-monitor-card="running-new"/);
    assert.match(container.innerHTML, /data-monitor-card="never"/);
    await act(async () => {
      root.unmount();
    });
  });
});
