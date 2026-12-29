/**
 * WSI-4A weekly indicators.
 * Focused contracts for the five readings, the 9330 conflict, and retry.
 * No network, no database, and no V1 score change.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { createMemoryMonitorStore } from "../../services/monitor/monitorMemoryStore";
import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import { categoryKeyFromUrl } from "../../services/monitor/monitorWebsiteIdentity";
import { parseSolusquareProduct } from "../../services/monitor/solusquareProduct";
import {
  readSolusquarePopularityListing,
  withSolusquareListingSort,
} from "../../services/monitor/solusquareAdapter";
import { listFashionSignalDefinitions } from "../../services/monitor/wsi";
import { resolveToscane9330Conflict } from "../../services/monitor/wsi/toscane9330Fixture";
import {
  assertWeeklyRecord,
  buildMissingProductRecord,
  buildWeeklyManifest,
  comparePopularityScopes,
  isoWeekCycleKey,
  missingFamilyIds,
  popularityFactForFamily,
  sourceEligibleForWeeklyAcquisition,
  weeklyAcquisitionScope,
  weeklyPersistencePlan,
  weeklyProductFromCachedV1,
  weeklyProductFromObserved,
  weeklyScopeFromDemandMonitors,
  type WeeklyProductRecord,
} from "../../services/monitor/wsi/weeklyIndicator";
import { ORG_A, ORG_B, USER_A, toscaneConfiguration } from "./helpers";

const SOURCE = "44444444-4444-4444-8444-444444444444";
const CREATED = "2026-12-09T06:00:00.000Z";
const CYCLE = "2026-W50";
const PANTALONS = "https://www.toscane-boutique.fr/fr/pantalons-c-6.htm";
const ROBES = "https://www.toscane-boutique.fr/fr/robes-c-4.htm";

const RETAINED = [
  "COLOR_BREADTH",
  "VARIANT_BREADTH",
  "SIZE_RANGE_EVOLUTION",
  "OBSERVED_UNAVAILABILITY",
  "POPULARITY_POSITION",
  "SELLING_PRICE",
  "PRICE_REDUCTION",
  "PRICE_INCREASE",
];

function variantRow(input: {
  optionId: string;
  ref: string;
  colorId: string;
  classAttr: string | null;
  label: string;
}): string {
  const classText = input.classAttr == null ? "" : ` class="${input.classAttr}"`;
  return `<li data-cID="${input.colorId}"${classText} data-params="{ optionID: ${input.optionId}, ref: '${input.ref}', stock: 10 }">${input.label}</li>`;
}

function productHtml(rows: string): string {
  return `<html><body><ul>${rows}</ul></body></html>`;
}

function observed(input: {
  id?: string;
  familyId?: string;
  coverageStatus?: "complete" | "partial" | "failed";
  amount?: string | number | null;
  rows?: string | null;
  categoryUrls?: string[];
  prior?: WeeklyProductRecord | null;
  popularity?: WeeklyProductRecord["payload"]["popularity"];
  acquiredAt?: string;
  cycleKey?: string;
  finalizedAt?: string | null;
}): WeeklyProductRecord {
  const parsed =
    input.rows == null
      ? null
      : parseSolusquareProduct(productHtml(input.rows), "https://www.toscane-boutique.fr/fr/p-1-coul-1.htm", CREATED);
  return weeklyProductFromObserved({
    id: input.id ?? "55555555-5555-4555-8555-555555555555",
    sourceId: SOURCE,
    registeredSourceId: "toscane",
    familyId: input.familyId ?? "9330",
    canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/tregging-uni-p-9330-coul-12.htm",
    cycleKey: input.cycleKey ?? CYCLE,
    acquiredAt: input.acquiredAt ?? "2026-12-09T06:12:04.000Z",
    categoryKeys: (input.categoryUrls ?? [PANTALONS]).map((url) => categoryKeyFromUrl(url)),
    coverageStatus: input.coverageStatus ?? "complete",
    colorIds: ["12", "2"],
    priceAmount: input.amount === undefined ? "59.95" : input.amount,
    currency: "EUR",
    variantRows: parsed ? parsed.variants : null,
    popularity: input.popularity ?? null,
    prior: input.prior ?? null,
    finalizedAt: input.finalizedAt,
    createdAt: CREATED,
  });
}

describe("weekly indicator foundation", () => {
  it("keeps thirty defined signals and lists the deferred backlog", () => {
    const definitions = listFashionSignalDefinitions();
    assert.equal(definitions.length, 30);
    assert.equal(definitions.every((definition) => definition.implementationStatus === "DEFINED"), true);
    assert.equal(definitions.every((definition) => definition.scoringEligible === false), true);
    const backlog = readFileSync("architecture/WSI_4A_DEFERRED_CAPABILITY.md", "utf8");
    const retained = new Set(RETAINED);
    const deferred = definitions.filter((definition) => !retained.has(definition.id));
    assert.equal(deferred.length, 22);
    for (const definition of deferred) {
      assert.match(backlog, new RegExp(`\`${definition.id}\``));
    }
    assert.match(backlog, /No implementation and no recurring collection/);
    const worker = readFileSync("workers/athenaMonitorWorker.ts", "utf8");
    assert.match(worker, /weeklyAcquisitionGate\(\)/);
    assert.match(worker, /weeklyAcquisitionSourceIds/);
    assert.doesNotMatch(worker, /registeredSourceId: "toscane"/);
    assert.doesNotMatch(
      worker,
      /COLOR_EXPANSION|AVAILABILITY_LOSS|NOVELTY_POSITION|COMPOSITION_EVOLUTION|DESCRIPTION_EVOLUTION/,
    );
    assert.doesNotMatch(readFileSync("services/monitor/monitorEngine.ts", "utf8"), /weeklyIndicator/);
  });

  it("prepares one service-role table and does not apply it", () => {
    const sql = readFileSync(
      "supabase/migrations/20261209170000_create_athena_monitor_weekly_indicators.sql",
      "utf8",
    );
    assert.match(sql, /Do not apply this file from application code/i);
    assert.equal((sql.match(/\bcreate table if not exists\b/gi) ?? []).length, 1);
    assert.equal((sql.match(/\bcreate unique index if not exists\b/gi) ?? []).length, 2);
    assert.match(sql, /athena_monitor_weekly_indicators_manifest_uidx/);
    assert.match(sql, /where record_kind = 'manifest'/);
    assert.match(sql, /p_payload is not null/);
    assert.match(sql, /coalesce\(/);
    assert.match(sql, /grant select, insert, update on table athena_monitor_weekly_indicators to service_role/);
    assert.doesNotMatch(sql, /grant all on table athena_monitor_weekly_indicators/i);
    assert.match(sql, /revoke all on table athena_monitor_weekly_indicators from authenticated/);
    assert.doesNotMatch(sql, /\bcreate\s+policy\b/i);
    assert.doesNotMatch(sql, /\borganization_id\s+uuid\b/i);
    assert.doesNotMatch(sql, /postgres:\/\//i);
  });

  it("uses the ISO week of the acquisition instant", () => {
    assert.equal(isoWeekCycleKey("2026-01-01T00:00:00.000Z"), "2026-W01");
    assert.equal(isoWeekCycleKey("2026-12-09T06:12:04.000Z"), "2026-W50");
  });
});

describe("Toscane variant availability", () => {
  it("preserves the 9330 conflict and does not read the stock integer", () => {
    const noir = variantRow({
      optionId: "92804",
      ref: "2000093300092",
      colorId: "12",
      classAttr: "btn btn-default hidden",
      label: "4",
    });
    const anthracite = variantRow({
      optionId: "92804",
      ref: "2000093300092",
      colorId: "12",
      classAttr: "btn btn-default  no_stock",
      label: "4",
    });
    const unknown = `<li data-cID="14" data-params="{ optionID: 92811, ref: '2000093300160', stock: 10 }">6</li>`;
    const record = observed({ rows: `${noir}${anthracite}${unknown}` });
    assert.equal(resolveToscane9330Conflict(1000).outcome, "CONFLICTING");
    assert.equal(record.observationOutcome, "conflict");
    const conflict = record.payload.variants?.find((variant) => variant.optionId === "92804");
    assert.equal(conflict?.state, "CONFLICTING");
    assert.deepEqual(conflict?.values, ["AVAILABLE", "UNAVAILABLE"]);
    assert.equal(conflict?.ref, "2000093300092");
    const unresolved = record.payload.variants?.find((variant) => variant.optionId === "92811");
    assert.equal(unresolved?.state, "UNKNOWN");
    assert.equal(JSON.stringify(record.payload).includes("stock"), false);
    assert.equal(JSON.stringify(record.payload).includes("<"), false);
    const unlabeled = parseSolusquareProduct(
      `<html><body><ul><li data-cid="12">1</li><li data-cid="12">2</li></ul></body></html>`,
      "https://www.toscane-boutique.fr/fr/pantalons/toscane/tregging-uni-p-9330-coul-12.htm",
      CREATED,
    );
    assert.deepEqual(unlabeled.variants, []);
    assert.deepEqual(unlabeled.family.sizeOptions, ["1", "2"]);
  });
});

describe("five weekly indicators", () => {
  it("compares assortment and price only when both cycles were observed and complete", () => {
    const earlier = observed({
      id: "55555555-5555-4555-8555-555555555551",
      amount: "59.95",
      acquiredAt: "2026-12-02T06:00:00.000Z",
      cycleKey: "2026-W49",
      rows: variantRow({
        optionId: "92804",
        ref: "2000093300092",
        colorId: "12",
        classAttr: "btn btn-default",
        label: "4",
      }),
    });
    const later = observed({
      amount: "49.00",
      prior: earlier,
      rows: [
        variantRow({
          optionId: "92804",
          ref: "2000093300092",
          colorId: "12",
          classAttr: "btn btn-default",
          label: "4",
        }),
        variantRow({
          optionId: "92805",
          ref: "2000093300108",
          colorId: "12",
          classAttr: "btn btn-default",
          label: "5",
        }),
      ].join(""),
    });
    assert.equal(later.payload.colors?.count, 2);
    assert.equal(later.payload.colors?.origin, "observed");
    assert.equal(later.payload.assortment.comparable, true);
    assert.deepEqual(later.payload.assortment.added, ["12:92805"]);
    assert.deepEqual(later.payload.assortment.removed, []);
    assert.equal(later.payload.assortment.unchanged, null);
    assert.equal(later.payload.price?.direction, "reduced");
    assert.equal(later.payload.price?.priorAcquiredAt, "2026-12-02T06:00:00.000Z");
    assert.equal(later.payload.variants?.every((variant) => variant.state === "AVAILABLE"), true);

    const partial = observed({
      coverageStatus: "partial",
      amount: "49.00",
      prior: earlier,
      rows: variantRow({
        optionId: "92805",
        ref: "2000093300108",
        colorId: "12",
        classAttr: "btn btn-default",
        label: "5",
      }),
    });
    assert.equal(partial.payload.assortment.comparable, false);
    assert.equal(partial.payload.assortment.removed, null);
    assert.equal(partial.payload.assortment.unchanged, null);
    assert.equal(partial.payload.price?.comparable, false);
    assert.equal(partial.payload.price?.direction, null);
    assert.equal(partial.payload.price?.priorAmount, null);
    assert.equal(missingFamilyIds({
      coverageStatus: "partial",
      priorFamilyIds: ["9330"],
      currentFamilyIds: [],
    }).length, 0);
    assert.throws(
      () =>
        buildMissingProductRecord({
          id: "55555555-5555-4555-8555-555555555552",
          sourceId: SOURCE,
          registeredSourceId: "toscane",
          familyId: "9330",
          canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/tregging-uni-p-9330-coul-12.htm",
          cycleKey: CYCLE,
          categoryKeys: [categoryKeyFromUrl(PANTALONS)],
          coverageStatus: "partial",
          createdAt: CREATED,
        }),
      /disappearance/,
    );
  });

  it("keeps a cached V1 timestamp and leaves unavailable V2 fields empty", () => {
    const cached = weeklyProductFromCachedV1({
      id: "55555555-5555-4555-8555-555555555553",
      sourceId: SOURCE,
      registeredSourceId: "toscane",
      familyId: "9330",
      canonicalUrl: "https://www.toscane-boutique.fr/fr/pantalons/toscane/tregging-uni-p-9330-coul-12.htm",
      cycleKey: CYCLE,
      observedAt: "2026-12-02T06:00:00.000Z",
      reusedAt: "2026-12-09T06:12:04.000Z",
      categoryKeys: [categoryKeyFromUrl(PANTALONS)],
      coverageStatus: "complete",
      colorIds: ["12", "2"],
      priceAmount: "59.95",
      currency: "EUR",
      popularity: [
        {
          scopeKey: categoryKeyFromUrl(PANTALONS),
          position: 1,
          denominator: 4,
          granularity: "color_card",
          sortValidated: true,
          complete: true,
          acquiredAt: "2026-12-09T06:12:04.000Z",
          representsUniqueFamilyRank: false,
          representsVerifiedSales: false,
        },
      ],
      createdAt: CREATED,
    });
    assert.equal(cached.observationOutcome, "cached");
    assert.equal(cached.acquiredAt, "2026-12-02T06:00:00.000Z");
    assert.equal(cached.payload.variants, null);
    assert.equal(cached.payload.assortment.comparable, false);
    assert.equal(cached.payload.price?.comparable, false);
    assert.equal(cached.payload.price?.direction, null);
    assert.equal(cached.payload.popularity?.[0]?.acquiredAt, "2026-12-09T06:12:04.000Z");
    const plan = weeklyPersistencePlan([cached]);
    assert.equal(plan.publicObservationInserts.length, 0);
    assert.equal(plan.weeklyRecords.length, 1);
  });

  it("compares popularity categories independently and withholds an incomplete rank", () => {
    const pantalons = categoryKeyFromUrl(PANTALONS);
    const robes = categoryKeyFromUrl(ROBES);
    const current = [
      {
        scopeKey: pantalons,
        position: 2,
        denominator: 10,
        granularity: "color_card" as const,
        sortValidated: true,
        complete: true,
        acquiredAt: CREATED,
        representsUniqueFamilyRank: false as const,
        representsVerifiedSales: false as const,
      },
      {
        scopeKey: robes,
        position: null,
        denominator: null,
        granularity: "color_card" as const,
        sortValidated: false,
        complete: false,
        acquiredAt: CREATED,
        representsUniqueFamilyRank: false as const,
        representsVerifiedSales: false as const,
      },
    ];
    const prior = [
      {
        ...current[0]!,
        position: 4,
        acquiredAt: "2026-12-02T06:00:00.000Z",
      },
      {
        ...current[1]!,
        position: 1,
        denominator: 8,
        sortValidated: true,
        complete: true,
      },
    ];
    const compared = comparePopularityScopes(prior, current);
    assert.equal(compared.find((scope) => scope.scopeKey === pantalons)?.comparable, true);
    assert.equal(compared.find((scope) => scope.scopeKey === pantalons)?.position, 2);
    assert.equal(compared.find((scope) => scope.scopeKey === robes)?.comparable, false);
    assert.equal(compared.find((scope) => scope.scopeKey === robes)?.position, null);
    const withheld = popularityFactForFamily(
      {
        scopeKey: pantalons,
        acquiredAt: CREATED,
        sortValidated: true,
        complete: false,
        denominator: null,
        pages: [{ pageNumber: 1, cardCount: 1 }],
        cards: [{ familyId: "9330", colorId: "12", pageNumber: 1, withinPagePosition: 1 }],
      },
      "9330",
    );
    assert.equal(withheld?.position, null);
    assert.equal(withheld?.denominator, null);
    assert.equal(withheld?.granularity, "color_card");
  });
});

describe("demand and popularity acquisition", () => {
  it("unions selected categories and skips inactive sources and whole-catalog scope", () => {
    const eligible = weeklyAcquisitionScope({
      registeredSourceId: "toscane",
      sourceActive: sourceEligibleForWeeklyAcquisition({
        registeredSourceId: "toscane",
        accessStatus: "feasible",
      }),
      customers: [
        {
          plan: "full",
          active: true,
          sources: [
            { sourceId: "toscane", selection: { mode: "categories", categoryUrls: [PANTALONS] } },
            { sourceId: "toscane", selection: { mode: "whole_catalog" } },
          ],
        },
        {
          plan: "free",
          active: true,
          sources: [{ sourceId: "toscane", selection: { mode: "categories", categoryUrls: [ROBES] } }],
        },
        {
          plan: "full",
          active: true,
          sources: [{ sourceId: "toscane", selection: { mode: "categories", categoryUrls: [ROBES, PANTALONS] } }],
        },
      ],
    });
    assert.deepEqual(eligible.categoryKeys, [categoryKeyFromUrl(PANTALONS), categoryKeyFromUrl(ROBES)].sort());
    assert.equal(eligible.reason, "selected_categories");
    const inactive = weeklyAcquisitionScope({
      registeredSourceId: "breal",
      sourceActive: sourceEligibleForWeeklyAcquisition({
        registeredSourceId: "breal",
        accessStatus: "feasible",
      }),
      customers: [
        {
          plan: "full",
          active: true,
          sources: [{ sourceId: "breal", selection: { mode: "categories", categoryUrls: [ROBES] } }],
        },
      ],
    });
    assert.equal(inactive.acquire, false);
    assert.equal(inactive.reason, "inactive_source");
    const cooled = weeklyScopeFromDemandMonitors({
      registeredSourceId: "toscane",
      sourceActive: sourceEligibleForWeeklyAcquisition({
        registeredSourceId: "toscane",
        accessStatus: "cooldown",
      }),
      monitors: [],
    });
    assert.equal(cooled.reason, "inactive_source");
  });

  it("keeps tri=ventes across pages and rejects a page that shows another sort", async () => {
    const requested: string[] = [];
    const page = (input: { selected: string; hidden: string; links: string[]; next: string | null }) => `
      <ul id="tri">
        <li id="t-ordre" class="${input.selected === "ordre" ? "selected " : ""}filter" data-value="ordre">Tri</li>
        <li id="t-best" class="${input.selected === "ventes" ? "selected " : ""}filter" data-value="ventes">Popularité</li>
      </ul>
      <input type="hidden" name="tri" value="${input.hidden}">
      ${input.links.map((href) => `<a href="${href}">card</a>`).join("")}
      ${input.next ? `<link rel="next" href="${input.next}">` : ""}
    `;
    const walk = await readSolusquarePopularityListing({
      categoryUrl: PANTALONS,
      scopeKey: categoryKeyFromUrl(PANTALONS),
      registrableDomain: "toscane-boutique.fr",
      timeoutMs: 1000,
      acquiredAt: "2026-12-09T06:12:04.000Z",
      fetchPage: async ({ url }) => {
        requested.push(url);
        if (requested.length === 1) {
          return {
            ok: true,
            finalUrl: url,
            status: 200,
            bodyText: page({
              selected: "ventes",
              hidden: "ventes",
              links: [
                "https://www.toscane-boutique.fr/fr/pantalons/toscane/a-p-100-coul-1.htm",
                "https://www.toscane-boutique.fr/fr/pantalons/toscane/b-p-200-coul-2.htm",
              ],
              next: "https://www.toscane-boutique.fr/fr/pantalons-c-6-page-2.htm",
            }),
          };
        }
        return {
          ok: true,
          finalUrl: url,
          status: 200,
          bodyText: page({
            selected: "ventes",
            hidden: "ventes",
            links: ["https://www.toscane-boutique.fr/fr/pantalons/toscane/c-p-300-coul-3.htm"],
            next: null,
          }),
        };
      },
    });
    assert.equal(requested.length, 2);
    assert.equal(requested.every((url) => new URL(url).searchParams.get("tri") === "ventes"), true);
    assert.equal(withSolusquareListingSort(PANTALONS, "ventes").includes("tri=ventes"), true);
    assert.equal(walk.complete, true);
    assert.equal(walk.sortValidated, true);
    assert.equal(walk.denominator, 3);
    assert.equal(walk.granularity, "color_card");
    assert.equal(walk.representsVerifiedSales, false);
    const rank = popularityFactForFamily(walk, "300");
    assert.equal(rank?.position, 3);
    assert.equal(rank?.denominator, 3);
    const mismatch = await readSolusquarePopularityListing({
      categoryUrl: PANTALONS,
      scopeKey: categoryKeyFromUrl(PANTALONS),
      registrableDomain: "toscane-boutique.fr",
      timeoutMs: 1000,
      acquiredAt: CREATED,
      fetchPage: async ({ url }) => ({
        ok: true,
        finalUrl: url,
        status: 200,
        bodyText: page({
          selected: "ordre",
          hidden: "",
          links: ["https://www.toscane-boutique.fr/fr/pantalons/toscane/a-p-100-coul-1.htm"],
          next: null,
        }),
      }),
    });
    assert.equal(mismatch.sortValidated, false);
    assert.equal(mismatch.complete, false);
    assert.equal(mismatch.denominator, null);
    assert.equal(mismatch.cards.length, 0);
  });
});

describe("weekly retry", () => {
  it("replaces an open cycle and rejects a second finalized manifest", async () => {
    const store = createMemoryMonitorStore({
      weeklyDemandPlans: { [ORG_A]: "full", [ORG_B]: "free" },
    });
    const open = buildWeeklyManifest({
      id: "66666666-6666-4666-8666-666666666666",
      sourceId: SOURCE,
      registeredSourceId: "toscane",
      cycleKey: CYCLE,
      coverageStatus: "open",
      categoryKeys: [categoryKeyFromUrl(PANTALONS)],
      acquiredAt: null,
      createdAt: CREATED,
    });
    const first = await store.saveWeeklyIndicator(open);
    assert.equal(first.created, true);
    const progressed = buildWeeklyManifest({
      ...open,
      id: "77777777-7777-4777-8777-777777777777",
      acquiredAt: "2026-12-09T06:12:04.000Z",
      createdAt: CREATED,
    });
    const second = await store.saveWeeklyIndicator(progressed);
    assert.equal(second.replaced, true);
    assert.equal(second.record.id, open.id);
    const closed = buildWeeklyManifest({
      ...open,
      coverageStatus: "partial",
      acquiredAt: "2026-12-09T06:12:04.000Z",
      finalizedAt: "2026-12-09T06:20:00.000Z",
      createdAt: CREATED,
    });
    assertWeeklyRecord(closed);
    const third = await store.saveWeeklyIndicator(closed);
    assert.equal(third.replaced, true);
    const replay = await store.saveWeeklyIndicator(third.record);
    assert.equal(replay.created, false);
    assert.equal(replay.replaced, false);
    await assert.rejects(
      () =>
        store.saveWeeklyIndicator(
          buildWeeklyManifest({
            ...open,
            coverageStatus: "complete",
            acquiredAt: "2026-12-09T06:12:04.000Z",
            finalizedAt: "2026-12-09T06:30:00.000Z",
            createdAt: CREATED,
          }),
        ),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "CONSTRAINT_VIOLATION",
    );
    assert.equal((await store.getWeeklyManifest(SOURCE, CYCLE))?.coverageStatus, "partial");
    const product = observed({ finalizedAt: "2026-12-09T06:20:00.000Z" });
    await store.saveWeeklyIndicator(product);
    await store.saveWeeklyIndicator(product);
    assert.equal((await store.listWeeklyProductIndicators(SOURCE, CYCLE)).length, 1);

    const full = toscaneConfiguration({
      selection: { mode: "categories", categoryUrls: [PANTALONS] },
    });
    const free = toscaneConfiguration({
      name: "Free colors",
      selection: { mode: "categories", categoryUrls: [ROBES] },
    });
    await store.insertMonitor({
      id: "88888888-8888-4888-8888-888888888888",
      organizationId: ORG_A,
      name: full.name,
      configurationVersion: 1,
      configuration: full,
      lastSuccessfulJobId: null,
      lastSuccessfulAt: null,
      createdBy: USER_A,
      createdAt: CREATED,
      updatedAt: CREATED,
    });
    await store.insertMonitor({
      id: "99999999-9999-4999-8999-999999999999",
      organizationId: ORG_B,
      name: free.name,
      configurationVersion: 1,
      configuration: free,
      lastSuccessfulJobId: null,
      lastSuccessfulAt: null,
      createdBy: USER_A,
      createdAt: CREATED,
      updatedAt: CREATED,
    });
    const demand = weeklyScopeFromDemandMonitors({
      registeredSourceId: "toscane",
      sourceActive: true,
      monitors: await store.listWeeklyDemandMonitors(),
    });
    assert.deepEqual(demand.categoryKeys, [categoryKeyFromUrl(PANTALONS)]);
  });
});
