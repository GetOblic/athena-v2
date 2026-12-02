import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseSfraProduct } from "../../prototype/monitor/adapters/sfra";
import { accessBlockReason, collectCategoryGridLinks } from "../../prototype/monitor/chrome-companion/src/access";
import {
  addObservation,
  boundedSampleStop,
  buildCompanionExport,
  categoryScopeId,
  clearCollection,
  dedupeObservations,
  emptyCollection,
  emptyCompanionExport,
  emptyStore,
  finishCollection,
  MIN_DISTINCT_COLOR_PATTERNS,
  normalizeStore,
  productScopeId,
  SAMPLE_FAMILY_TARGET,
  saveCollection,
  toObservation,
  type FamilyObservation,
} from "../../prototype/monitor/chrome-companion/src/model";
import { detectSfraRetailer } from "../../prototype/monitor/chrome-companion/src/retailers";
import { readSfraPatternLabels } from "../../prototype/monitor/chrome-companion/src/patternLabels";
import { classifyEntryUrl } from "../../prototype/monitor/discover";
import { canonicalPublicUrl, classifySfraEntryUrl, isHardDeniedUrl as policyDenied } from "../../prototype/monitor/publicPathPolicy";
import { isHardDeniedUrl as safetyDenied } from "../../prototype/monitor/safety";
import { MONITOR_LIMITS } from "../../prototype/monitor/limits";
import { canonicalizePageUrl } from "../../services/websiteLearning/deepScrape/urlSafety";

const OBSERVED = "2026-12-01T12:00:00.000Z";
const PAGE = "https://www.bonoboplanet.com/jeans-large-longueur-32-36125281151054301.html";

const BONOBO_HTML = `
<html><head>
<title>Jeans large</title>
<link rel="canonical" href="/jeans-large-longueur-32-36125281151054301.html" />
<meta property="og:site_name" content="Bonobo" />
<script type="application/ld+json">
{"@type":"Product","name":"Jeans large longueur 32","image":"https://www.bonoboplanet.com/jeans.jpg","offers":{"@type":"Offer","price":"49.99","priceCurrency":"EUR"}}
</script>
<script src="https://ct.captcha-delivery.com/c.js"></script>
</head><body>
<div class="product-detail" data-pid="111">
  <button class="color-attribute" title="DENIM BRUT"><span data-attr-value="4301" data-attr-display-value="DENIM BRUT" style="background-image: url(https://www.bonoboplanet.com/img/jeans-vue1-36125281151054301.jpg)"></span></button>
  <button class="color-attribute" title="NOIR"><span data-attr-value="245" data-attr-display-value="NOIR" style="background-image: url(https://www.bonoboplanet.com/img/jeans-vue1-36125281151050245.jpg)"></span></button>
  <button class="color-attribute" title="BLEU"><span data-attr-value="100" data-attr-display-value="BLEU" style="background-image: url(https://www.bonoboplanet.com/img/jeans-vue1-36125281151050100.jpg)"></span></button>
  <button class="color-attribute" title="GRIS"><span data-attr-value="200" data-attr-display-value="GRIS" style="background-image: url(https://www.bonoboplanet.com/img/jeans-vue1-36125281151050200.jpg)"></span></button>
  <button class="color-attribute" title="Longueur 34"><span data-attr-value="34" data-attr-display-value="Longueur 34"></span></button>
  <div class="attribute-container" data-attr="pattern"><button title="Rayé">Rayé</button></div>
  <div class="attribute-container" data-attr="length"><button>30</button><button>32</button></div>
  <button class="size-attribute">38</button>
  <button class="size-attribute">40</button>
</div>
</body></html>`;

const OTHER_COLOR = BONOBO_HTML.replace('data-pid="111"', 'data-pid="222"').replace(
  "/jeans-large-longueur-32-36125281151054301.html",
  "/jeans-large-noir-36125281151050245.html",
);

const UNIDENTIFIED_HTML = `
<html><head><title>Pull</title>
<link rel="canonical" href="/pull-uni-11111111111111100.html" />
</head><body><div class="product-detail">
  <button class="color-attribute" title="NOIR"><span data-attr-value="100" data-attr-display-value="NOIR" style="background-image: url(https://www.bonoboplanet.com/img/pull-vue1-11111111111111100.jpg)"></span></button>
  <button class="color-attribute" title="BLANC"><span data-attr-value="200" data-attr-display-value="BLANC" style="background-image: url(https://www.bonoboplanet.com/img/pull-vue1-99999999999999200.jpg)"></span></button>
</div></body></html>`;

describe("chrome companion SFRA reuse", () => {
  it("keeps the parser color count and excludes size and length", () => {
    assert.equal(SAMPLE_FAMILY_TARGET, 20);
    assert.equal(MONITOR_LIMITS.maxFamilies, 20);
    assert.equal(MIN_DISTINCT_COLOR_PATTERNS, 4);
    const parsed = parseSfraProduct(BONOBO_HTML, PAGE, OBSERVED);
    const observation = toObservation(parsed.family, readSfraPatternLabels(BONOBO_HTML));
    assert.equal(observation.retailer, "bonoboplanet.com");
    assert.equal(observation.familyId, "3612528115105");
    assert.equal(observation.productName, "Jeans large longueur 32");
    assert.equal(observation.canonicalProductUrl, "https://www.bonoboplanet.com/jeans-large-longueur-32-36125281151054301.html");
    assert.equal(observation.price, 49.99);
    assert.equal(observation.currency, "EUR");
    assert.deepEqual(observation.colorNames, ["DENIM BRUT", "NOIR", "BLEU", "GRIS"]);
    assert.equal(observation.distinctColorOrPatternCount, 4);
    assert.equal(observation.thresholdMatch, true);
    assert.equal(observation.colorNames.some((name) => /longueur|38|40/i.test(name)), false);
    assert.deepEqual(observation.patternLabels, ["Rayé"]);
    assert.deepEqual(observation.sizeOptions, ["38", "40"]);
    assert.ok(observation.lengthOptions?.includes("30"));
    assert.ok(observation.lengthOptions?.includes("32"));
    assert.equal(observation.distinctColorOrPatternCount, observation.colorNames.length);
  });

  it("dedupes verified family ids and does not invent one", () => {
    const first = toObservation(parseSfraProduct(BONOBO_HTML, PAGE, OBSERVED).family, ["Rayé"]);
    const second = toObservation(
      parseSfraProduct(OTHER_COLOR, "https://www.bonoboplanet.com/jeans-large-noir-36125281151050245.html", OBSERVED).family,
      ["Rayé"],
    );
    const unknown = toObservation(
      parseSfraProduct(UNIDENTIFIED_HTML, "https://www.bonoboplanet.com/pull-uni-11111111111111100.html", OBSERVED).family,
      [],
    );
    assert.equal(first.familyId, second.familyId);
    assert.equal(unknown.familyId, null);
    const deduped = dedupeObservations([first, second, unknown, unknown]);
    assert.equal(deduped.families.length, 1);
    assert.equal(deduped.unidentified.length, 1);
    assert.equal(deduped.unidentified[0]?.familyId, null);
    assert.equal(deduped.duplicatesRemoved, 2);
    const exported = buildCompanionExport({
      families: deduped.families,
      unidentified: deduped.unidentified,
      duplicatesRemoved: deduped.duplicatesRemoved,
      errors: [],
      stoppedReason: null,
      exportedAt: OBSERVED,
    });
    assert.equal(exported.matchingFamilies.length, 1);
    assert.equal(exported.withoutFamilyIdentity.length, 1);
    const again = addObservation(emptyCompanionExport(OBSERVED), unknown, OBSERVED);
    assert.equal(again.families.length, 0);
    assert.equal(again.withoutFamilyIdentity[0]?.familyId, null);
  });
});

describe("chrome companion page access", () => {
  it("uses the existing SFRA classifiers and refuses disallowed links", () => {
    const urls = [
      "https://www.bonoboplanet.com/",
      "https://www.bonoboplanet.com/jeans-femme-sc_010300",
      "https://www.bonoboplanet.com/jeans-large-longueur-32-36125281151054301.html",
    ];
    for (const url of urls) assert.equal(classifyEntryUrl(url, "sfra"), classifySfraEntryUrl(url));
    assert.equal(safetyDenied, policyDenied);
    const category = "https://www.bonoboplanet.com/jeans-femme-sc_010300";
    const hrefs = [
      "/jeans-large-longueur-32-36125281151054301.html?utm_source=mail",
      "/jeans-large-longueur-32-36125281151054301.html",
      "/jeans-femme-sc_010300",
      "https://example.com/pull-36125281151054301.html",
      "/on/demandware.store/Sites-BONOBO/Product-Variation?dwvar_1_color=100",
      "javascript:void(0)",
    ];
    const links = collectCategoryGridLinks(
      `<div class="search-results"><div class="product-grid">${hrefs
        .map((href) => `<div class="product-tile"><a href="${href}">Item</a></div>`)
        .join("")}</div></div>`,
      category,
    );
    assert.deepEqual(links, ["https://www.bonoboplanet.com/jeans-large-longueur-32-36125281151054301.html"]);
    assert.equal(
      canonicalPublicUrl("https://www.bonoboplanet.com/jeans-femme-sc_010300?utm_source=mail"),
      canonicalizePageUrl("https://www.bonoboplanet.com/jeans-femme-sc_010300?utm_source=mail"),
    );
  });

  it("stops on a challenge and still reads a normal product page", () => {
    assert.match(accessBlockReason(403, "<html></html>") ?? "", /HTTP 403/);
    assert.match(accessBlockReason(200, "<html><title>Just a moment...</title><body></body></html>") ?? "", /challenge/);
    assert.equal(accessBlockReason(200, BONOBO_HTML), null);
    assert.equal(
      accessBlockReason(
        200,
        `<html><title>Jeans</title><body><a href="/jean-36125281151054301.html">Jean</a><script src="https://js.datadome.co/tags.js"></script></body></html>`,
      ),
      null,
    );
    assert.match(accessBlockReason(200, "<html><title>Check</title><div class=\"g-recaptcha\"></div></html>") ?? "", /challenge/);
  });
});

const ROBES = "https://www.bonoboplanet.com/robes-femme-sc_010800";
const JEANS = "https://www.bonoboplanet.com/jeans-homme-sc_020300";

const GRID_HTML = `
<main>
  <header class="header">
    <nav class="main-menu">
      <div class="product-grid">
        <div class="product-tile"><a href="/jean-homme-36125281151054301.html">Jean homme</a></div>
      </div>
    </nav>
  </header>
  <div class="promo-banner">
    <div class="product-tile"><a href="/manteau-36125284444004444.html">Manteau promo</a></div>
  </div>
  <section class="recommendations">
    <h2>Vous aimerez aussi</h2>
    <div class="product-grid">
      <div class="product-tile"><a href="/sac-36125280000000001.html">Sac</a></div>
    </div>
  </section>
  <section>
    <h2>Vous aimerez aussi</h2>
    <div class="product-grid">
      <div class="product-tile"><a href="/ceinture-36125280000000002.html">Ceinture</a></div>
    </div>
  </section>
  <h2>Carte cadeau</h2>
  <div class="search-results">
    <div class="product-grid">
      <div class="product-tile"><a href="/robe-longue-36125282222001111.html?utm_source=mail">Robe longue</a></div>
      <div class="product-tile"><a href="/robe-courte-36125282222002222.html">Robe courte</a></div>
      <div class="product-tile"><a href="/e-carte-cadeau-36125109990590200.html">Offrir</a></div>
      <div class="product-tile"><a href="/bon-achat-36125109990590300.html">Carte cadeau</a></div>
      <div class="product-tile"><a href="/offre-36125109990590400.html"><img alt="E-carte cadeau" /></a></div>
      <div class="product-tile"><a href="/jeans-femme-sc_010300">Pantalons</a></div>
    </div>
  </div>
  <footer>
    <div class="product-tile"><a href="/pull-36125283333003333.html">Pull</a></div>
  </footer>
</main>`;

function dressLinks(host: string): string[] {
  return [
    `https://www.${host}/robe-longue-36125282222001111.html`,
    `https://www.${host}/robe-courte-36125282222002222.html`,
  ];
}

function family(id: string, retailer = "bonoboplanet.com", match = false): FamilyObservation {
  return {
    retailer,
    familyId: id,
    productName: id,
    canonicalProductUrl: `https://www.${retailer}/${id}.html`,
    category: "Robes",
    price: 49.99,
    currency: "EUR",
    imageUrl: null,
    colorIdentifiers: [],
    colorNames: match ? ["A", "B", "C", "D"] : ["A"],
    patternLabels: [],
    distinctColorOrPatternCount: match ? 4 : 1,
    sizeOptions: ["38"],
    lengthOptions: ["32"],
    observedAt: OBSERVED,
    thresholdMatch: match,
    brand: null,
  };
}

describe("category grid isolation", () => {
  it("keeps product-grid tiles and drops navigation, banners, and other hosts", () => {
    for (const host of ["bonoboplanet.com", "breal.net", "cache-cache.fr"]) {
      const links = collectCategoryGridLinks(GRID_HTML, `https://www.${host}/robes-femme-sc_010800`);
      assert.deepEqual(links, dressLinks(host));
    }
    assert.deepEqual(collectCategoryGridLinks(GRID_HTML, "https://example.com/robes-femme-sc_010800"), []);
    const bonobo = collectCategoryGridLinks(GRID_HTML, ROBES);
    assert.equal(bonobo.some((url) => /jean-homme|manteau|pull/.test(url)), false);
  });

  it("excludes gift-card links inside the product grid", () => {
    const links = collectCategoryGridLinks(GRID_HTML, ROBES);
    assert.equal(links.some((url) => /cadeau|bon-achat|offre-36125109990590400/.test(url)), false);
    assert.equal(links.includes("https://www.bonoboplanet.com/robe-longue-36125282222001111.html"), true);
  });

  it("excludes recommendation tiles even when they use the product grid classes", () => {
    const links = collectCategoryGridLinks(GRID_HTML, ROBES);
    assert.equal(links.some((url) => /sac-36125280000000001|ceinture-36125280000000002/.test(url)), false);
  });
});

describe("collection scope and sample coverage", () => {
  it("keeps a previous collection out of the current category sample", () => {
    const legacy = {
      prototype: "athena-monitor-chrome-companion" as const,
      retailer: "bonoboplanet.com",
      families: [family("accessory")],
      matchingFamilies: [],
      withoutFamilyIdentity: [],
      duplicatesRemoved: 0,
      errors: [],
      stoppedReason: null,
      exportedAt: OBSERVED,
      minDistinctColorPatterns: 4,
      sampleFamilyTarget: 20,
    };
    const migrated = normalizeStore(legacy, OBSERVED);
    const robesId = categoryScopeId("bonoboplanet.com", ROBES);
    assert.equal(migrated.collections[robesId], undefined);
    const previous = Object.values(migrated.collections)[0];
    assert.equal(previous?.families[0]?.familyId, "accessory");
    const robes = emptyCollection(
      {
        retailer: "bonoboplanet.com",
        scopeId: robesId,
        scopeKind: "category",
        sourceCategoryUrl: ROBES,
        collectedAt: null,
        coverage: "partial-sample",
      },
      OBSERVED,
    );
    const stored = saveCollection(migrated, addObservation(robes, family("robe-1"), OBSERVED));
    assert.equal(stored.collections[robesId]?.families.length, 1);
    assert.equal(stored.collections[robesId]?.families[0]?.familyId, "robe-1");
    assert.equal(stored.collections[previous?.scopeId ?? ""]?.families[0]?.familyId, "accessory");
    assert.equal(stored.collections[robesId]?.sourceCategoryUrl, ROBES);
  });

  it("isolates observations by retailer", () => {
    const bonoboId = categoryScopeId("bonoboplanet.com", ROBES);
    const brealId = categoryScopeId("breal.net", "https://www.breal.net/robes-femme-sc_010800");
    const bonobo = emptyCollection(
      {
        retailer: "bonoboplanet.com",
        scopeId: bonoboId,
        scopeKind: "category",
        sourceCategoryUrl: ROBES,
        collectedAt: OBSERVED,
        coverage: "partial-sample",
      },
      OBSERVED,
    );
    const breal = emptyCollection(
      {
        retailer: "breal.net",
        scopeId: brealId,
        scopeKind: "category",
        sourceCategoryUrl: "https://www.breal.net/robes-femme-sc_010800",
        collectedAt: OBSERVED,
        coverage: "partial-sample",
      },
      OBSERVED,
    );
    const store = saveCollection(
      saveCollection(emptyStore(), addObservation(bonobo, family("bonobo-robe"), OBSERVED)),
      addObservation(breal, family("breal-robe", "breal.net"), OBSERVED),
    );
    assert.deepEqual(
      store.collections[bonoboId]?.families.map((item) => item.retailer),
      ["bonoboplanet.com"],
    );
    assert.deepEqual(
      store.collections[brealId]?.families.map((item) => item.retailer),
      ["breal.net"],
    );
    const unchanged = addObservation(store.collections[brealId] ?? breal, family("bonobo-extra"), OBSERVED);
    assert.equal(unchanged.families.length, 1);
    assert.equal(unchanged.families[0]?.familyId, "breal-robe");
    const cleared = clearCollection(store, bonoboId);
    assert.equal(cleared.collections[bonoboId], undefined);
    assert.equal(cleared.collections[brealId]?.families.length, 1);
  });

  it("counts only the current collection toward the sample target", () => {
    const jeansId = categoryScopeId("bonoboplanet.com", JEANS);
    const robesId = categoryScopeId("bonoboplanet.com", ROBES);
    const previous = buildCompanionExport({
      families: Array.from({ length: 20 }, (_, index) => family(`jeans-${index}`, "bonoboplanet.com", true)),
      unidentified: [],
      duplicatesRemoved: 0,
      errors: [],
      stoppedReason: null,
      exportedAt: OBSERVED,
      retailer: "bonoboplanet.com",
      scopeId: jeansId,
      sourceCategoryUrl: JEANS,
      collectedAt: OBSERVED,
    });
    const current = emptyCollection(
      {
        retailer: "bonoboplanet.com",
        scopeId: robesId,
        scopeKind: "category",
        sourceCategoryUrl: ROBES,
        collectedAt: null,
        coverage: "partial-sample",
      },
      OBSERVED,
    );
    assert.equal(previous.counters.distinctFamilies, 20);
    assert.equal(previous.counters.matchingMinimum, 20);
    assert.equal(current.counters.distinctFamilies, 0);
    assert.equal(
      boundedSampleStop({
        distinctFamilies: current.counters.distinctFamilies,
        reads: 0,
        pendingRemaining: true,
        blockedMessage: null,
      }).stopped,
      false,
    );
    const next = addObservation(current, family("robe-match", "bonoboplanet.com", true), OBSERVED);
    const store = saveCollection(saveCollection(emptyStore(), previous), next);
    assert.equal(store.collections[robesId]?.counters.distinctFamilies, 1);
    assert.equal(store.collections[robesId]?.counters.matchingMinimum, 1);
    assert.equal(store.collections[jeansId]?.counters.distinctFamilies, 20);
    assert.equal(store.collections[robesId]?.counters.distinctFamilies, store.collections[robesId]?.families.length);
  });

  it("classifies a bounded sample as partial coverage", () => {
    const scopeId = categoryScopeId("bonoboplanet.com", ROBES);
    const current = buildCompanionExport({
      families: Array.from({ length: 20 }, (_, index) => family(`robe-${index}`)),
      unidentified: [family("gift-unidentified")].map((item) => ({ ...item, familyId: null })),
      duplicatesRemoved: 0,
      errors: [],
      stoppedReason: null,
      exportedAt: OBSERVED,
      retailer: "bonoboplanet.com",
      scopeId,
      sourceCategoryUrl: ROBES,
      collectedAt: null,
      coverage: "partial-sample",
    });
    const decision = boundedSampleStop({
      distinctFamilies: current.counters.distinctFamilies,
      reads: 20,
      pendingRemaining: true,
      blockedMessage: null,
    });
    const finished = finishCollection(current, {
      stoppedReason: decision.reason,
      collectedAt: OBSERVED,
      exportedAt: OBSERVED,
    });
    assert.equal(decision.stopped, true);
    assert.match(finished.stoppedReason ?? "", /Coverage is partial/);
    assert.equal(finished.completeCategoryCoverage, false);
    assert.equal(finished.coverage, "partial-sample");
    assert.equal(finished.sourceCategoryUrl, ROBES);
    assert.equal(finished.collectedAt, OBSERVED);
    assert.equal(finished.counters.distinctFamilies, 20);
    assert.equal(finished.counters.sampleFamilyTarget, 20);
    const exhausted = boundedSampleStop({
      distinctFamilies: 2,
      reads: 2,
      pendingRemaining: false,
      blockedMessage: null,
    });
    assert.match(exhausted.reason ?? "", /Coverage is partial/);
    const blocked = accessBlockReason(403, "<html></html>");
    const challenge = boundedSampleStop({
      distinctFamilies: 1,
      reads: 1,
      pendingRemaining: true,
      blockedMessage: blocked,
    });
    assert.equal(challenge.reason, blocked);
    assert.match(challenge.reason ?? "", /HTTP 403/);
  });
});

describe("shared SFRA retailer support", () => {
  it("detects Bonobo, Bréal, and Cache Cache from the hostname", () => {
    assert.equal(detectSfraRetailer("www.bonoboplanet.com")?.id, "bonoboplanet.com");
    assert.equal(detectSfraRetailer("WWW.BREAL.NET")?.label, "Bréal");
    assert.equal(detectSfraRetailer("cache-cache.fr")?.exportFilename, "cache-cache-product-families.json");
    assert.equal(detectSfraRetailer("www.breal.net")?.exportFilename, "breal-product-families.json");
    assert.equal(detectSfraRetailer("bonoboplanet.com")?.exportFilename, "bonobo-product-families.json");
    assert.equal(detectSfraRetailer("example.com"), null);
    assert.equal(detectSfraRetailer("toscane-boutique.fr"), null);
    assert.equal(productScopeId("cache-cache.fr", "https://www.cache-cache.fr/robe.html").startsWith("product:cache-cache.fr:"), true);
  });

  it("reuses one SFRA parser for family identity, colors, and size exclusion", () => {
    for (const host of ["bonoboplanet.com", "breal.net", "cache-cache.fr"] as const) {
      const page = `https://www.${host}/jeans-large-longueur-32-36125281151054301.html`;
      const parsed = parseSfraProduct(BONOBO_HTML, page, OBSERVED);
      const observation = toObservation(parsed.family, readSfraPatternLabels(BONOBO_HTML));
      assert.equal(observation.retailer, host);
      assert.equal(observation.familyId, "3612528115105");
      assert.equal(observation.distinctColorOrPatternCount, 4);
      assert.equal(observation.thresholdMatch, true);
      assert.equal(observation.colorNames.some((name) => /longueur|38|40/i.test(name)), false);
      assert.deepEqual(observation.sizeOptions, ["38", "40"]);
      assert.ok(observation.lengthOptions?.includes("30"));
      assert.ok(observation.lengthOptions?.includes("32"));
      assert.equal(observation.canonicalProductUrl, page);
    }
  });
});
