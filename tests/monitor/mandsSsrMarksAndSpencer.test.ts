/**
 * M7.5C Marks & Spencer SSR source configuration.
 * Deterministic fixtures derived from accepted M7.5A / M7.5B / M7.5B.1 evidence.
 * Live reconnaissance counts are not constants.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { presentCategoryLabel } from "../../lib/monitor/categoryLabel";
import { popularityUnsupportedCopy, summarizeWorthWatching } from "../../lib/monitor/worthWatchingSummary";
import { getTenantMessages } from "../../lib/tenantI18n/getTenantMessages";
import { canonicalProductLink } from "../../services/monitor/canonicalProductUrl";
import type { MonitorPageFetch } from "../../services/monitor/monitorAdapter";
import { executeMonitorJob } from "../../services/monitor/monitorEngine";
import { assertMonitorCursor } from "../../services/monitor/monitorExecution";
import {
  MONITOR_GLOBAL_MAX_RESPONSE_BYTES,
  createMonitorPageFetch,
  createMonitorResources,
  monitorMaxResponseBytesForDomain,
} from "../../services/monitor/monitorHttp";
import { productionAdapterFor } from "../../services/monitor/monitorRegistry";
import { getMonitorSource, isMonitorCategoryUrl } from "../../services/monitor/monitorSources";
import { parseMonitorConfiguration } from "../../services/monitor/monitorConfig";
import { normalizeSupportedWebsite } from "../../services/monitor/monitorWebsiteIdentity";
import { categoryKeyFromUrl } from "../../services/monitor/monitorWebsiteIdentity";
import {
  mandsSsrProductionAdapter,
} from "../../services/monitor/mandsSsrAdapter";
import {
  parseMandsSsrListingPage,
  resetMandsSsrRequestPacing,
  setMandsSsrRequestGapOverrideMs,
  walkMandsSsrCategory,
} from "../../services/monitor/mandsSsrAcquisition";
import {
  MARKS_AND_SPENCER_CATEGORIES,
  MARKS_AND_SPENCER_SSR,
  mandsSsrConfigFor,
  mandsSsrConfigForDomain,
  mandsSsrRankingAcquisition,
  mandsSsrRankingPresentation,
} from "../../services/monitor/mandsSsrConfig";
import { parseMandsSsrProductDetails } from "../../services/monitor/mandsSsrProduct";
import { sfraProductionAdapter } from "../../services/monitor/sfraAdapter";
import { shopifyProductionAdapter } from "../../services/monitor/shopifyAdapter";
import { solusquareProductionAdapter } from "../../services/monitor/solusquareAdapter";
import { vtexProductionAdapter } from "../../services/monitor/vtexAdapter";
import { getIntelligenceSource } from "../../services/monitor/intelligenceNetwork";
import { readingsFromWeeklyCycles } from "../../services/monitor/wsi/commercialProjection";
import {
  WEEKLY_ACQUISITION_SERVER_SOURCES,
  weeklyAcquisitionGate,
} from "../../services/monitor/wsi/weeklyAcquisitionGate";
import { weeklyProductFromObserved, type WeeklyProductRecord } from "../../services/monitor/wsi/weeklyIndicator";
import { createClock, createFoundation, ORG_A } from "./helpers";

const NOW = "2026-12-27T12:00:00.000Z";
const ORIGIN = "https://www.marksandspencer.com";
const JUMPSUITS = `${ORIGIN}/l/women/jumpsuits`;
const ROOT = process.cwd();

type HitInput = {
  listingId: string;
  familyId: string;
  slug?: string;
  seoPath?: string;
};

function listingHtml(input: {
  path: string;
  categoryId: string;
  page?: number;
  hits: HitInput[];
  totalItems?: number;
  viewType?: string;
  listPageQuery?: string;
  identifier?: string;
  offset?: number;
  limit?: number;
  canonicalUrl?: string;
}): string {
  const page = input.page ?? 1;
  const path = input.path;
  const products = input.hits.map((hit) => ({
    id: hit.listingId,
    productExternalId: hit.familyId,
    seoPath:
      hit.seoPath ??
      `/${hit.slug ?? `style-${hit.familyId.slice(1)}`}/p/clp${hit.familyId.slice(1)}?color=NAVY&image=SD_1`,
    title: `Style ${hit.familyId}`,
  }));
  const nextData = {
    props: {
      pageProps: {
        queryVariables: {
          rows: 48,
          url: `${ORIGIN}/`,
          listPageQuery: input.listPageQuery ?? input.categoryId,
          segment: null,
        },
        canonicalUrl: input.canonicalUrl ?? `${ORIGIN}${path}`,
        initPage: page,
        serverSideGqlResponseFed: {
          productPageData: {
            search: {
              results: {
                products,
                pagination: {
                  limit: input.limit ?? 48,
                  offset: input.offset ?? (page - 1) * 48,
                },
                totalItems: input.totalItems ?? products.length,
              },
            },
          },
        },
        serverSideNavResponseFed: {
          navigationCategoryByUrl: {
            identifier: input.identifier ?? input.categoryId,
            pageDetails: { viewType: input.viewType ?? "MODEL" },
          },
        },
      },
    },
  };
  return `<!DOCTYPE html><html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(nextData)}</script></body></html>`;
}

function pdpHtml(input: {
  familyId: string;
  slug: string;
  name?: string;
  variants: Array<{
    id: string;
    colour: string;
    skus: Array<{ id: string; size: string; secondary?: string; current: number; previous?: number }>;
  }>;
  currency?: string;
  image?: string;
}): string {
  const numeric = input.familyId.slice(1);
  const nextData = {
    props: {
      pageProps: {
        pdpUrl: { tag: input.slug, productTypeCode: "cl", productId: numeric, colour: input.variants[0]?.colour },
        productDetails: {
          id: "",
          name: "",
          productExternalId: input.familyId,
          attributes: { masterProductDescription: input.name ?? `Product ${input.familyId}`, brand: "M&S" },
          price: { currencyCode: input.currency ?? "GBP" },
          navigation: { seoUrl: `${input.slug}/p/clp${numeric}` },
          variants: input.variants.map((variant) => ({
            id: variant.id,
            colour: variant.colour,
            skus: variant.skus.map((sku) => ({
              id: sku.id,
              size: { primarySize: sku.size, secondarySize: sku.secondary ?? "" },
              inventory: { quantity: 4, quantityOnHand: 4, quantityAdvised: 0 },
              price: { currentPrice: sku.current, previousPrice: sku.previous ?? 0 },
            })),
          })),
        },
      },
    },
  };
  const image = input.image ?? "https://assets.digitalcontent.marksandspencer.app/images/q_auto,f_auto/SD_1/Style";
  return `<!DOCTYPE html><html><head>
    <meta property="og:image" content="${image}"/>
    <script type="application/ld+json">${JSON.stringify({ "@type": "Product", image: [image] })}</script>
    <script id="__NEXT_DATA__" type="application/json">${JSON.stringify(nextData)}</script>
  </head><body></body></html>`;
}

function hits(count: number, start = 1, familyFor?: (index: number) => string): HitInput[] {
  return Array.from({ length: count }, (_, index) => {
    const n = start + index;
    const listingId = String(10000000 + n);
    return {
      listingId,
      familyId: familyFor ? familyFor(n) : `P${listingId}`,
      slug: `style-${listingId}`,
    };
  });
}

function resetMands() {
  resetMandsSsrRequestPacing();
  setMandsSsrRequestGapOverrideMs(0);
}

function catalogFetch(pages: Record<string, { status?: number; body?: string; errorCode?: string; finalUrl?: string }>): MonitorPageFetch {
  return async ({ url }) => {
    const page = pages[url];
    if (!page) return { ok: false, finalUrl: url, status: 404, bodyText: null, errorCode: "HTTP_404" };
    if (page.errorCode) {
      return { ok: false, finalUrl: page.finalUrl ?? url, status: page.status ?? 200, bodyText: null, errorCode: page.errorCode };
    }
    return {
      ok: true,
      finalUrl: page.finalUrl ?? url,
      status: page.status ?? 200,
      bodyText: page.body ?? "",
    };
  };
}

describe("Marks & Spencer SSR source", () => {
  it("registers the SSR source, fifteen categories, and unsupported ranking presentation", async () => {
    resetMands();
    const source = getMonitorSource("marks-and-spencer");
    assert.equal(source?.displayName, "Marks & Spencer");
    assert.equal(source?.adapter, "mands-ssr");
    assert.equal(source?.acquisitionMode, "SERVER");
    assert.equal(source?.registrableDomain, "marksandspencer.com");
    assert.equal(source?.maxResponseBytes, 3_000_000);
    assert.equal(productionAdapterFor("marks-and-spencer")?.id, "mands-ssr");
    assert.equal(mandsSsrProductionAdapter.recognizes("marks-and-spencer"), true);
    assert.equal(shopifyProductionAdapter.recognizes("marks-and-spencer"), false);
    assert.equal(vtexProductionAdapter.recognizes("marks-and-spencer"), false);
    assert.equal(solusquareProductionAdapter.recognizes("marks-and-spencer"), false);
    assert.equal(sfraProductionAdapter.recognizes("marks-and-spencer"), false);
    const identity = normalizeSupportedWebsite(`${ORIGIN}/`);
    assert.equal(identity.registeredSourceId, "marks-and-spencer");
    assert.equal(identity.platform, "mands-ssr");
    assert.equal(identity.adapterId, "mands-ssr");
    assert.equal(getIntelligenceSource("marks-and-spencer")?.displayName, "Marks & Spencer");
    assert.equal(mandsSsrConfigFor("marks-and-spencer")?.pageSize, 48);
    assert.equal(mandsSsrConfigForDomain("marksandspencer.com")?.sourceId, "marks-and-spencer");
    assert.equal(mandsSsrRankingAcquisition(MARKS_AND_SPENCER_SSR), "not_provided");
    assert.equal(mandsSsrRankingPresentation(MARKS_AND_SPENCER_SSR), "unsupported");
    assert.equal(MARKS_AND_SPENCER_CATEGORIES.length, 15);
    assert.deepEqual(
      MARKS_AND_SPENCER_CATEGORIES.map((category) => [category.categoryId, category.path, category.label]),
      [
        ["SubCategory_429", "/l/women/dresses", "Dresses"],
        ["SubCategory_48481331", "/l/women/jumpsuits", "Jumpsuits"],
        ["SubCategory_26950246", "/l/women/tops", "Tops"],
        ["SubCategory_26950251", "/l/women/tops/shirts-and-blouses", "Shirts & Blouses"],
        ["SubCategory_26950272", "/l/women/tops/tshirts", "T-shirts"],
        ["SubCategory_431", "/l/women/knitwear/jumpers", "Jumpers"],
        ["SubCategory_5808159", "/l/women/knitwear/cardigans", "Cardigans"],
        ["SubCategory_19441866", "/l/women/knitwear/sweatshirts", "Sweatshirts"],
        ["SubCategory_26759315", "/l/women/jeans", "Jeans"],
        ["SubCategory_26762502", "/l/women/trousers", "Trousers"],
        ["SubCategory_32033615", "/l/women/trousers/joggers", "Joggers"],
        ["SubCategory_434", "/l/women/skirts", "Skirts"],
        ["SubCategory_26762043", "/l/women/shorts", "Shorts"],
        ["SubCategory_428", "/l/women/coats-and-jackets", "Coats & Jackets"],
        ["SubCategory_56696675", "/l/women/coats-and-jackets/blazers", "Blazers"],
      ],
    );
    for (const category of MARKS_AND_SPENCER_CATEGORIES) {
      assert.equal(isMonitorCategoryUrl("marks-and-spencer", `${ORIGIN}${category.path}`), true);
    }
    assert.equal(isMonitorCategoryUrl("marks-and-spencer", `${ORIGIN}/l/women/coords`), false);
    assert.equal(isMonitorCategoryUrl("marks-and-spencer", `${ORIGIN}/l/women/jumpsuits?page=2`), false);
    assert.equal(isMonitorCategoryUrl("marks-and-spencer", `${ORIGIN}/l/women`), false);
    const discovered = await mandsSsrProductionAdapter.discoverCategories({
      canonicalUrl: `${ORIGIN}/`,
      registrableDomain: "marksandspencer.com",
      fetchPage: async () => {
        throw new Error("discovery must not fetch");
      },
      timeoutMs: 1000,
    });
    assert.equal(discovered.ok, true);
    if (discovered.ok) {
      assert.equal(discovered.value.complete, true);
      assert.equal(discovered.value.categories.length, 15);
      assert.equal(discovered.value.categories[1]?.canonicalUrl, JUMPSUITS);
      assert.equal(discovered.value.categories[1]?.displayName, "Jumpsuits");
    }
    assert.equal(presentCategoryLabel(JUMPSUITS), "Jumpsuits");
    assert.equal(
      canonicalProductLink(
        "marks-and-spencer",
        `${ORIGIN}/navy-jumpsuit/p/clp23116389?color=NAVY&image=SD_1`,
        "P23116389",
      ).state,
      "product",
    );
    const canonical = canonicalProductLink(
      "marks-and-spencer",
      `${ORIGIN}/navy-jumpsuit/p/clp23116389?color=NAVY&image=SD_1`,
      "P23116389",
    );
    if (canonical.state === "product") {
      assert.equal(canonical.url, `${ORIGIN}/navy-jumpsuit/p/clp23116389`);
    }
    assert.equal(canonicalProductLink("marks-and-spencer", JUMPSUITS).state, "rejected");
  });

  it("applies the trusted 3 MB allowance and keeps the global 1.5 MB limit", async () => {
    assert.equal(MONITOR_GLOBAL_MAX_RESPONSE_BYTES, 1_500_000);
    assert.equal(monitorMaxResponseBytesForDomain("marksandspencer.com"), 3_000_000);
    assert.equal(monitorMaxResponseBytesForDomain("toscane-boutique.fr"), 1_500_000);
    assert.equal(monitorMaxResponseBytesForDomain("dunnesstores.com"), 1_500_000);
    assert.equal(monitorMaxResponseBytesForDomain("pamelascott.com"), 1_500_000);
    assert.throws(() =>
      parseMonitorConfiguration({
        version: 1,
        name: "M&S",
        objective: "Find families with several distinct color patterns.",
        sources: [
          {
            sourceId: "marks-and-spencer",
            websiteUrl: `${ORIGIN}/`,
            selection: { mode: "categories", categoryUrls: [JUMPSUITS] },
            maxResponseBytes: 9_000_000,
          },
        ],
        criterion: { id: "distinctColorPatternCount", operator: "gte", minimum: 1 },
      }),
    );

    const originalFetch = globalThis.fetch;
    const resources = createMonitorResources();
    const transport = createMonitorPageFetch(resources);
    try {
      globalThis.fetch = (async (url: RequestInfo | URL) => {
        const href = String(url);
        if (href.includes("marksandspencer.com")) {
          return new Response("x".repeat(2_300_000), { status: 200, headers: { "content-type": "text/html" } });
        }
        return new Response("x".repeat(1_600_000), { status: 200, headers: { "content-type": "text/html" } });
      }) as typeof fetch;
      const allowed = await transport({
        url: JUMPSUITS,
        registrableDomain: "marksandspencer.com",
        timeoutMs: 5000,
      });
      assert.equal(allowed.ok, true);
      assert.equal(allowed.bodyText?.length, 2_300_000);

      globalThis.fetch = (async () =>
        new Response("x".repeat(3_000_001), { status: 200, headers: { "content-type": "text/html" } })) as typeof fetch;
      const tooLarge = await transport({
        url: JUMPSUITS,
        registrableDomain: "marksandspencer.com",
        timeoutMs: 5000,
      });
      assert.equal(tooLarge.ok, false);
      assert.equal(tooLarge.errorCode, "RESPONSE_TOO_LARGE");

      globalThis.fetch = (async () =>
        new Response("x".repeat(1_600_000), { status: 200, headers: { "content-type": "text/html" } })) as typeof fetch;
      const globalLimit = await transport({
        url: "https://www.toscane-boutique.fr/fr/pantalons-c-12.htm",
        registrableDomain: "toscane-boutique.fr",
        timeoutMs: 5000,
      });
      assert.equal(globalLimit.ok, false);
      assert.equal(globalLimit.errorCode, "RESPONSE_TOO_LARGE");

      const cross = await transport({
        url: "https://example.com/l/women/jumpsuits",
        registrableDomain: "marksandspencer.com",
        timeoutMs: 5000,
      });
      assert.equal(cross.ok, false);
      assert.equal(cross.errorCode, "CROSS_DOMAIN_REJECTED");

      globalThis.fetch = (async (url: RequestInfo | URL) => {
        const href = String(url);
        if (href === JUMPSUITS) {
          return new Response(null, { status: 307, headers: { location: `${JUMPSUITS}?page=2` } });
        }
        return new Response("same-origin listing", { status: 200, headers: { "content-type": "text/html" } });
      }) as typeof fetch;
      const sameOriginRedirect = await transport({
        url: JUMPSUITS,
        registrableDomain: "marksandspencer.com",
        timeoutMs: 5000,
      });
      assert.equal(sameOriginRedirect.ok, true);
      assert.equal(sameOriginRedirect.finalUrl, `${JUMPSUITS}?page=2`);
      assert.equal(sameOriginRedirect.bodyText, "same-origin listing");

      globalThis.fetch = (async () =>
        new Response(null, { status: 307, headers: { location: "https://example.com/l/women/jumpsuits" } })) as typeof fetch;
      const crossRedirect = await transport({
        url: JUMPSUITS,
        registrableDomain: "marksandspencer.com",
        timeoutMs: 5000,
      });
      assert.equal(crossRedirect.ok, false);
      assert.equal(crossRedirect.errorCode, "CROSS_DOMAIN_REJECTED");
    } finally {
      globalThis.fetch = originalFetch;
      resources.close();
    }
  });

  it("parses listing identity, short terminal pages, and fails closed on redirect loops", async () => {
    resetMands();
    const page1 = listingHtml({
      path: "/l/women/jumpsuits",
      categoryId: "SubCategory_48481331",
      hits: hits(48),
      totalItems: 110,
    });
    const parsed = parseMandsSsrListingPage({
      html: page1,
      requestedUrl: JUMPSUITS,
      finalUrl: JUMPSUITS,
      config: MARKS_AND_SPENCER_SSR,
      path: "/l/women/jumpsuits",
      expectedPage: 1,
    });
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.page.hits.length, 48);
      assert.equal(parsed.page.offset, 0);
    }

    const short = listingHtml({
      path: "/l/women/jumpsuits",
      categoryId: "SubCategory_48481331",
      page: 3,
      hits: hits(14, 97),
      totalItems: 110,
    });
    const walked = await walkMandsSsrCategory({
      fetchPage: catalogFetch({
        [JUMPSUITS]: { body: page1 },
        [`${JUMPSUITS}?page=2`]: {
          body: listingHtml({
            path: "/l/women/jumpsuits",
            categoryId: "SubCategory_48481331",
            page: 2,
            hits: hits(48, 49),
            totalItems: 110,
          }),
        },
        [`${JUMPSUITS}?page=3`]: { body: short },
      }),
      config: MARKS_AND_SPENCER_SSR,
      path: "/l/women/jumpsuits",
      timeoutMs: 1000,
      resumeUrl: null,
      familyLimit: 200,
      alreadySeen: new Set(),
    });
    assert.equal(walked.done, true);
    assert.equal(walked.listingHitIds.length, 110);
    assert.equal(walked.errorCode, undefined);

    const redirected = await walkMandsSsrCategory({
      fetchPage: catalogFetch({
        [JUMPSUITS]: {
          body: listingHtml({
            path: "/l/women/jumpsuits",
            categoryId: "SubCategory_48481331",
            hits: hits(48),
            totalItems: 96,
          }),
        },
        [`${JUMPSUITS}?page=2`]: {
          body: listingHtml({
            path: "/l/women/jumpsuits",
            categoryId: "SubCategory_48481331",
            hits: hits(48),
            totalItems: 96,
          }),
          finalUrl: JUMPSUITS,
        },
      }),
      config: MARKS_AND_SPENCER_SSR,
      path: "/l/women/jumpsuits",
      timeoutMs: 1000,
      resumeUrl: null,
      familyLimit: 200,
      alreadySeen: new Set(),
    });
    assert.equal(redirected.done, false);
    assert.equal(redirected.errorCode, "PAGINATION_LOOP");

    const repeated = await walkMandsSsrCategory({
      fetchPage: catalogFetch({
        [JUMPSUITS]: { body: page1 },
        [`${JUMPSUITS}?page=2`]: { body: page1, finalUrl: `${JUMPSUITS}?page=2` },
      }),
      config: MARKS_AND_SPENCER_SSR,
      path: "/l/women/jumpsuits",
      timeoutMs: 1000,
      resumeUrl: null,
      familyLimit: 200,
      alreadySeen: new Set(),
    });
    assert.equal(repeated.done, false);
    assert.ok(repeated.errorCode === "PAGINATION_LOOP" || repeated.errorCode === "DISCOVERY_FAILED");
  });

  it("keeps legitimate repeated parents and rejects DS identities and CLP conflicts", async () => {
    resetMands();
    const repeatedParent = listingHtml({
      path: "/l/women/jumpsuits",
      categoryId: "SubCategory_48481331",
      hits: [
        { listingId: "23116389", familyId: "P23116389", slug: "lace-dress" },
        { listingId: "23116390", familyId: "P23116389", slug: "lace-dress" },
        { listingId: "23116391", familyId: "P23116391", slug: "other-dress" },
      ],
    });
    const walked = await walkMandsSsrCategory({
      fetchPage: catalogFetch({ [JUMPSUITS]: { body: repeatedParent } }),
      config: MARKS_AND_SPENCER_SSR,
      path: "/l/women/jumpsuits",
      timeoutMs: 1000,
      resumeUrl: null,
      familyLimit: 20,
      alreadySeen: new Set(),
    });
    assert.equal(walked.done, true);
    assert.equal(walked.families.length, 2);
    assert.deepEqual(walked.families[0]?.listingColourwayIds, ["23116389", "23116390"]);

    const page1Hits = [
      { listingId: "23111710", familyId: "P23111710", slug: "sequin-cowl-neck-maxi-wide-leg-jumpsuit" },
      ...Array.from({ length: 47 }, (_, index) => ({
        listingId: String(23120000 + index),
        familyId: `P${23120000 + index}`,
        slug: `style-${23120000 + index}`,
      })),
    ];
    const spanned = await walkMandsSsrCategory({
      fetchPage: catalogFetch({
        [JUMPSUITS]: {
          body: listingHtml({
            path: "/l/women/jumpsuits",
            categoryId: "SubCategory_48481331",
            hits: page1Hits,
            totalItems: 49,
          }),
        },
        [`${JUMPSUITS}?page=2`]: {
          body: listingHtml({
            path: "/l/women/jumpsuits",
            categoryId: "SubCategory_48481331",
            page: 2,
            hits: [{ listingId: "23111716", familyId: "P23111710", slug: "sequin-cowl-neck-maxi-wide-leg-jumpsuit" }],
            totalItems: 49,
          }),
        },
      }),
      config: MARKS_AND_SPENCER_SSR,
      path: "/l/women/jumpsuits",
      timeoutMs: 1000,
      resumeUrl: null,
      familyLimit: 200,
      alreadySeen: new Set(),
    });
    assert.equal(spanned.done, true);
    assert.deepEqual(
      spanned.families.find((family) => family.familyId === "P23111710")?.listingColourwayIds,
      ["23111710", "23111716"],
    );

    const ds = listingHtml({
      path: "/l/women/jumpsuits",
      categoryId: "SubCategory_48481331",
      hits: [
        {
          listingId: "DS08ad07793f9875c8f3d116daf34c0245",
          familyId: "DS08ad07793f9875c8f3d116daf34c0245",
          seoPath: "/pinstripe-shirt-and-trouser-set/p/ds08ad07793f9875c8f3d116daf34c0245?color=Grey",
        },
      ],
    });
    const dsWalk = await walkMandsSsrCategory({
      fetchPage: catalogFetch({ [JUMPSUITS]: { body: ds } }),
      config: MARKS_AND_SPENCER_SSR,
      path: "/l/women/jumpsuits",
      timeoutMs: 1000,
      resumeUrl: null,
      familyLimit: 20,
      alreadySeen: new Set(),
    });
    assert.equal(dsWalk.done, false);
    assert.equal(dsWalk.errorCode, "UNSUPPORTED_IDENTITY");

    const conflict = parseMandsSsrListingPage({
      html: listingHtml({
        path: "/l/women/jumpsuits",
        categoryId: "SubCategory_48481331",
        hits: [{ listingId: "23116389", familyId: "P23116389", seoPath: "/lace-dress/p/clp99999999?color=NAVY" }],
      }),
      requestedUrl: JUMPSUITS,
      finalUrl: JUMPSUITS,
      config: MARKS_AND_SPENCER_SSR,
      path: "/l/women/jumpsuits",
      expectedPage: 1,
    });
    assert.equal(conflict.ok, false);
    if (!conflict.ok) assert.equal(conflict.errorCode, "IDENTITY_CONFLICT");
  });

  it("hydrates native colourways, GBP prices, and unknown availability", async () => {
    const html = pdpHtml({
      familyId: "P23116389",
      slug: "lace-v-neck-midi-shirt-dress",
      name: "Lace V Neck Midi Shirt Dress",
      variants: [
        {
          id: "23116389",
          colour: "NAVY",
          skus: [
            { id: "23116389003", size: "8", current: 160 },
            { id: "23116389007", size: "10", current: 160 },
          ],
        },
        {
          id: "23116390",
          colour: "LIGHT GREEN",
          skus: [{ id: "23116390003", size: "8", current: 160 }],
        },
      ],
    });
    const parsed = parseMandsSsrProductDetails({
      html,
      productUrl: `${ORIGIN}/lace-v-neck-midi-shirt-dress/p/clp23116389`,
      expectedFamilyId: "P23116389",
      discoveredColourwayIds: ["23116389"],
    });
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.product.title, "Lace V Neck Midi Shirt Dress");
      assert.deepEqual(parsed.product.colorNames, ["NAVY", "LIGHT GREEN"]);
      assert.deepEqual(parsed.product.colorIds, ["23116389", "23116390"]);
      assert.equal(parsed.product.sharedPriceAmount, "160");
      assert.equal(parsed.product.currency, "GBP");
      assert.equal(parsed.product.imageUrl?.startsWith("https://assets.digitalcontent.marksandspencer.app/"), true);
    }

    const missing = parseMandsSsrProductDetails({
      html,
      productUrl: `${ORIGIN}/lace-v-neck-midi-shirt-dress/p/clp23116389`,
      expectedFamilyId: "P23116389",
      discoveredColourwayIds: ["23116389", "23999999"],
    });
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.reason, "missing_colourway");

    const conflictPrice = parseMandsSsrProductDetails({
      html: pdpHtml({
        familyId: "P23116389",
        slug: "lace-v-neck-midi-shirt-dress",
        variants: [
          {
            id: "23116389",
            colour: "NAVY",
            skus: [
              { id: "23116389003", size: "8", current: 160 },
              { id: "23116389007", size: "10", current: 140 },
            ],
          },
        ],
      }),
      productUrl: `${ORIGIN}/lace-v-neck-midi-shirt-dress/p/clp23116389`,
      expectedFamilyId: "P23116389",
      discoveredColourwayIds: ["23116389"],
    });
    assert.equal(conflictPrice.ok, true);
    if (conflictPrice.ok) assert.equal(conflictPrice.product.sharedPriceAmount, null);

    const sale = parseMandsSsrProductDetails({
      html: pdpHtml({
        familyId: "P61280030",
        slug: "polka-dot-mesh-tea-dress",
        variants: [
          {
            id: "61280030",
            colour: "BROWN MIX",
            skus: [{ id: "61280030001", size: "6", secondary: "Petite", current: 37, previous: 75 }],
          },
        ],
      }),
      productUrl: `${ORIGIN}/polka-dot-mesh-tea-dress/p/clp61280030`,
      expectedFamilyId: "P61280030",
      discoveredColourwayIds: ["61280030"],
    });
    assert.equal(sale.ok, true);
    if (sale.ok) {
      assert.deepEqual(sale.product.sizes, ["6 Petite"]);
      assert.equal(sale.product.skus[0]?.previousPriceAmount, "75");
    }

    const extracted = await mandsSsrProductionAdapter.extractFamily({
      familyId: "P23116389",
      productUrl: `${ORIGIN}/lace-v-neck-midi-shirt-dress/p/clp23116389`,
      registrableDomain: "marksandspencer.com",
      fetchPage: catalogFetch({
        [`${ORIGIN}/lace-v-neck-midi-shirt-dress/p/clp23116389`]: { body: html },
      }),
      timeoutMs: 1000,
      observedAt: NOW,
      listingColourwayIds: ["23116389"],
    });
    assert.equal(extracted.ok, true);
    if (extracted.ok) {
      assert.equal(extracted.value.distinctVariationCount, 2);
      assert.equal(extracted.value.priceAmount, "160");
      assert.equal(extracted.value.currency, "GBP");
    }
  });

  it("persists colourway evidence, resumes after process loss, and does not skip parent hydration", async () => {
    resetMands();
    const listing = listingHtml({
      path: "/l/women/jumpsuits",
      categoryId: "SubCategory_48481331",
      hits: [
        { listingId: "23116389", familyId: "P23116389", slug: "lace-v-neck-midi-shirt-dress" },
        { listingId: "23116390", familyId: "P23116389", slug: "lace-v-neck-midi-shirt-dress" },
      ],
    });
    const pdp = pdpHtml({
      familyId: "P23116389",
      slug: "lace-v-neck-midi-shirt-dress",
      name: "Lace V Neck Midi Shirt Dress",
      variants: [
        { id: "23116389", colour: "NAVY", skus: [{ id: "23116389003", size: "8", current: 40 }] },
        { id: "23116390", colour: "LIGHT GREEN", skus: [{ id: "23116390003", size: "8", current: 40 }] },
      ],
    });
    const pages = {
      [JUMPSUITS]: { body: listing },
      [`${ORIGIN}/lace-v-neck-midi-shirt-dress/p/clp23116389`]: { body: pdp },
    };
    let pdpFetches = 0;
    const fetchPage: MonitorPageFetch = async (input) => {
      if (input.url.includes("/p/clp")) pdpFetches += 1;
      return catalogFetch(pages)(input);
    };

    const clock = createClock(NOW);
    const foundation = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const monitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: null,
      configuration: {
        version: 1,
        name: "M&S jumpsuits",
        objective: "Find families with several distinct color patterns.",
        sources: [
          {
            sourceId: "marks-and-spencer",
            websiteUrl: `${ORIGIN}/`,
            selection: { mode: "categories", categoryUrls: [JUMPSUITS] },
          },
        ],
        criterion: { id: "distinctColorPatternCount", operator: "gte", minimum: 1 },
      },
    });
    await foundation.service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: monitor.id });
    const claimed = await foundation.service.claimNextMonitorJob();
    assert.equal(claimed?.disposition, "claimed");
    const finished = await executeMonitorJob({
      service: foundation.service,
      store: foundation.store,
      job: claimed!.job,
      fetchPage,
      now: clock.now,
    });
    assert.equal(finished.outcome, "completed");
    const cursor = finished.job.executionCursor.sources.find((item) => item.sourceId === "marks-and-spencer");
    assert.deepEqual(cursor?.familyColourwayIds?.P23116389, ["23116389", "23116390"]);
    assert.equal(cursor?.familyUrls?.P23116389, `${ORIGIN}/lace-v-neck-midi-shirt-dress/p/clp23116389`);
    assert.equal(pdpFetches > 0, true);
    const rows = await foundation.store.listObservations(ORG_A, finished.job.id);
    assert.equal(rows[0]?.payload.price.currency, "GBP");
    assert.equal(rows[0]?.payload.distinctVariationCount, 2);

    assertMonitorCursor(finished.job.configurationSnapshot, {
      version: 1,
      sources: [{ sourceId: "marks-and-spencer", phase: "extract", nextIndex: 0, categoryUrl: null }],
    });
    assert.throws(() =>
      assertMonitorCursor(finished.job.configurationSnapshot, {
        version: 1,
        sources: [
          {
            sourceId: "marks-and-spencer",
            phase: "extract",
            nextIndex: 0,
            categoryUrl: null,
            familyColourwayIds: { P23116389: [""] },
          },
        ],
      }),
    );

    resetMands();
    pdpFetches = 0;
    const resumed = await mandsSsrProductionAdapter.extractFamily({
      familyId: "P23116389",
      productUrl: `${ORIGIN}/lace-v-neck-midi-shirt-dress/p/clp23116389`,
      registrableDomain: "marksandspencer.com",
      fetchPage,
      timeoutMs: 1000,
      observedAt: NOW,
      listingColourwayIds: cursor?.familyColourwayIds?.P23116389,
      categoryUrls: [JUMPSUITS],
    });
    assert.equal(resumed.ok, true);
    assert.equal(pdpFetches, 1);

    const missingEvidence = await mandsSsrProductionAdapter.extractFamily({
      familyId: "P23116389",
      productUrl: `${ORIGIN}/lace-v-neck-midi-shirt-dress/p/clp23116389`,
      registrableDomain: "marksandspencer.com",
      fetchPage: catalogFetch({
        [`${ORIGIN}/lace-v-neck-midi-shirt-dress/p/clp23116389`]: { body: pdp },
      }),
      timeoutMs: 1000,
      observedAt: NOW,
    });
    assert.equal(missingEvidence.ok, false);

    resetMands();
    const yieldHits = hits(21);
    const yieldPages: Record<string, { body: string }> = {
      [JUMPSUITS]: {
        body: listingHtml({
          path: "/l/women/jumpsuits",
          categoryId: "SubCategory_48481331",
          hits: yieldHits,
        }),
      },
    };
    for (const hit of yieldHits) {
      yieldPages[`${ORIGIN}/style-${hit.listingId}/p/clp${hit.listingId}`] = {
        body: pdpHtml({
          familyId: hit.familyId,
          slug: `style-${hit.listingId}`,
          variants: [{ id: hit.listingId, colour: "NAVY", skus: [{ id: `${hit.listingId}003`, size: "8", current: 40 }] }],
        }),
      };
    }
    const yieldClock = createClock(NOW);
    const yieldFoundation = createFoundation({ plans: { [ORG_A]: "full" }, clock: yieldClock });
    const yieldMonitor = await yieldFoundation.service.createMonitor({
      organizationId: ORG_A,
      userId: null,
      configuration: {
        version: 1,
        name: "M&S jumpsuits yield",
        objective: "Find families with several distinct color patterns.",
        sources: [
          {
            sourceId: "marks-and-spencer",
            websiteUrl: `${ORIGIN}/`,
            selection: { mode: "categories", categoryUrls: [JUMPSUITS] },
          },
        ],
        criterion: { id: "distinctColorPatternCount", operator: "gte", minimum: 1 },
      },
    });
    await yieldFoundation.service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: yieldMonitor.id });
    let yieldClaim = await yieldFoundation.service.claimNextMonitorJob();
    const firstPass = await executeMonitorJob({
      service: yieldFoundation.service,
      store: yieldFoundation.store,
      job: yieldClaim!.job,
      fetchPage: catalogFetch(yieldPages),
      now: yieldClock.now,
    });
    assert.equal(firstPass.outcome, "yielded");
    const yieldedCursor = firstPass.job.executionCursor.sources.find((item) => item.sourceId === "marks-and-spencer");
    assert.equal(Object.keys(yieldedCursor?.familyColourwayIds ?? {}).length, 20);
    resetMands();
    yieldClaim = await yieldFoundation.service.claimNextMonitorJob();
    assert.equal(yieldClaim?.job.id, firstPass.job.id);
    const resumedCursor = yieldClaim!.job.executionCursor.sources.find((item) => item.sourceId === "marks-and-spencer");
    assert.deepEqual(resumedCursor?.familyColourwayIds, yieldedCursor?.familyColourwayIds);
    let resumedPdpFetches = 0;
    let resumedJob = yieldClaim!.job;
    let resumedOutcome = "claimed";
    for (let pass = 0; pass < 8; pass += 1) {
      const result = await executeMonitorJob({
        service: yieldFoundation.service,
        store: yieldFoundation.store,
        job: resumedJob,
        fetchPage: async (input) => {
          if (input.url.includes("/p/clp")) resumedPdpFetches += 1;
          return catalogFetch(yieldPages)(input);
        },
        now: yieldClock.now,
      });
      resumedJob = result.job;
      resumedOutcome = result.outcome;
      if (result.outcome !== "yielded") break;
      yieldClaim = await yieldFoundation.service.claimNextMonitorJob();
      resumedJob = yieldClaim!.job;
    }
    assert.equal(resumedOutcome, "completed");
    assert.equal(resumedPdpFetches > 0, true);
    const finishedCursor = resumedJob.executionCursor.sources.find((item) => item.sourceId === "marks-and-spencer");
    assert.equal(Object.keys(finishedCursor?.familyColourwayIds ?? {}).length, 21);
  });

  it("rebuilds listing evidence on fresh coverage reuse and keeps partial extraction incomplete", async () => {
    resetMands();
    const listing = listingHtml({
      path: "/l/women/jumpsuits",
      categoryId: "SubCategory_48481331",
      hits: [{ listingId: "23116389", familyId: "P23116389", slug: "lace-v-neck-midi-shirt-dress" }],
    });
    const pdp = pdpHtml({
      familyId: "P23116389",
      slug: "lace-v-neck-midi-shirt-dress",
      variants: [{ id: "23116389", colour: "NAVY", skus: [{ id: "23116389003", size: "8", current: 40 }] }],
    });
    const clock = createClock(NOW);
    const foundation = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const configuration = {
      version: 1 as const,
      name: "M&S jumpsuits",
      objective: "Find families with several distinct color patterns.",
      sources: [
        {
          sourceId: "marks-and-spencer",
          websiteUrl: `${ORIGIN}/`,
          selection: { mode: "categories" as const, categoryUrls: [JUMPSUITS] },
        },
      ],
      criterion: { id: "distinctColorPatternCount", operator: "gte" as const, minimum: 1 },
    };
    const firstMonitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: null,
      configuration,
    });
    await foundation.service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: firstMonitor.id });
    const firstClaim = await foundation.service.claimNextMonitorJob();
    const first = await executeMonitorJob({
      service: foundation.service,
      store: foundation.store,
      job: firstClaim!.job,
      fetchPage: catalogFetch({
        [JUMPSUITS]: { body: listing },
        [`${ORIGIN}/lace-v-neck-midi-shirt-dress/p/clp23116389`]: { body: pdp },
      }),
      now: clock.now,
    });
    assert.equal(first.outcome, "completed");

    let listingFetches = 0;
    const secondMonitor = await foundation.service.createMonitor({
      organizationId: ORG_A,
      userId: null,
      configuration: { ...configuration, name: "M&S jumpsuits reuse" },
    });
    await foundation.service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: secondMonitor.id });
    const secondClaim = await foundation.service.claimNextMonitorJob();
    const reused = await executeMonitorJob({
      service: foundation.service,
      store: foundation.store,
      job: secondClaim!.job,
      fetchPage: async (input) => {
        if (input.url.startsWith(JUMPSUITS)) listingFetches += 1;
        return catalogFetch({
          [JUMPSUITS]: { body: listing },
          [`${ORIGIN}/lace-v-neck-midi-shirt-dress/p/clp23116389`]: { body: pdp },
        })(input);
      },
      now: clock.now,
    });
    assert.equal(reused.outcome, "completed");
    assert.equal(listingFetches > 0, true);
    const reuseCursor = reused.job.executionCursor.sources.find((item) => item.sourceId === "marks-and-spencer");
    assert.deepEqual(reuseCursor?.familyColourwayIds?.P23116389, ["23116389"]);

    const failedFoundation = createFoundation({ plans: { [ORG_A]: "full" }, clock });
    const failedMonitor = await failedFoundation.service.createMonitor({
      organizationId: ORG_A,
      userId: null,
      configuration: { ...configuration, name: "M&S jumpsuits fail" },
    });
    await failedFoundation.service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: failedMonitor.id });
    const failedClaim = await failedFoundation.service.claimNextMonitorJob();
    const partial = await executeMonitorJob({
      service: failedFoundation.service,
      store: failedFoundation.store,
      job: failedClaim!.job,
      fetchPage: catalogFetch({
        [JUMPSUITS]: { body: listing },
        [`${ORIGIN}/lace-v-neck-midi-shirt-dress/p/clp23116389`]: { errorCode: "FETCH_FAILED" },
      }),
      now: clock.now,
    });
    assert.notEqual(partial.outcome, "completed");
    assert.equal(partial.job.sourceCoverage[0]?.status === "completed", false);
  });

  it("preserves ranking presentation, weekly exclusion, and existing retailer copy", () => {
    const record = weeklyProductFromObserved({
      id: "44444444-4444-4444-8444-444444444444",
      sourceId: "shared-mands",
      registeredSourceId: "marks-and-spencer",
      familyId: "P23116389",
      canonicalUrl: `${ORIGIN}/lace-v-neck-midi-shirt-dress/p/clp23116389`,
      cycleKey: "2026-W52",
      acquiredAt: NOW,
      categoryKeys: [categoryKeyFromUrl(JUMPSUITS)],
      coverageStatus: "complete",
      colorIds: ["NAVY"],
      priceAmount: "160",
      currency: "GBP",
      variantRows: [],
      popularity: [],
      prior: null,
      finalizedAt: NOW,
      createdAt: NOW,
    }) as WeeklyProductRecord;
    const [reading] = readingsFromWeeklyCycles([
      {
        registeredSourceId: "marks-and-spencer",
        retailer: "Marks & Spencer",
        allowedCategoryKeys: [categoryKeyFromUrl(JUMPSUITS)],
        current: [record],
        previous: [],
        earlier: [],
      },
    ]);
    assert.equal(reading?.popularity[0]?.state, "unsupported");
    assert.equal(reading?.popularity[0]?.rankingPresentation, "unsupported");
    assert.deepEqual(summarizeWorthWatching({ loading: false, sourceIds: ["marks-and-spencer"], candidates: 0, observedStates: [] }), {
      state: "unsupported",
    });
    const commercial = getTenantMessages("en").monitor.commercial;
    assert.equal(popularityUnsupportedCopy(["marks-and-spencer"], commercial), "Ranking not supported yet");
    assert.equal(popularityUnsupportedCopy(["dunnes-stores"], commercial), "Ranking not supported yet");
    assert.equal(popularityUnsupportedCopy(["iclothing"], commercial), "Ranking not supported yet");
    assert.equal(popularityUnsupportedCopy(["carraig-donn"], commercial), "Not provided by retailer");
    assert.equal((WEEKLY_ACQUISITION_SERVER_SOURCES as readonly string[]).includes("marks-and-spencer"), false);
    assert.equal(
      weeklyAcquisitionGate({ ATHENA_MONITOR_WEEKLY_ACQUISITION: "toscane,armand-thiery,pamela-scott,marks-and-spencer" }).enabled,
      false,
    );
  });

  it("prepares an additive identity migration that preserves existing platform rules", () => {
    const previous = readFileSync(
      join(ROOT, "supabase/migrations/20261227170000_extend_athena_monitor_sources_identity_vtex.sql"),
      "utf8",
    );
    const migration = readFileSync(
      join(ROOT, "supabase/migrations/20261227180000_extend_athena_monitor_sources_identity_mands_ssr.sql"),
      "utf8",
    );
    assert.match(previous, /platform in \('solusquare', 'sfra', 'shopify', 'vtex'\)/);
    assert.match(migration, /platform in \('solusquare', 'sfra', 'shopify', 'vtex', 'mands-ssr'\)/);
    assert.match(migration, /adapter_id = platform/);
    assert.match(migration, /registered_source_id ~ '\^\[a-z0-9-\]\{1,64\}\$'/);
    assert.match(migration, /char_length\(adapter_version\) between 1 and 32/);
    assert.match(
      migration,
      /CHECK \(\(\(registered_source_id ~ ''\^\[a-z0-9-\]\{1,64\}\$''::text\) AND \(platform = ANY \(ARRAY\[''solusquare''::text, ''sfra''::text, ''shopify''::text, ''vtex''::text\]\)\) AND \(adapter_id = platform\) AND \(\(char_length\(adapter_version\) >= 1\) AND \(char_length\(adapter_version\) <= 32\)\)\)\)/,
    );
    assert.match(
      migration,
      /CHECK \(\(\(registered_source_id ~ ''\^\[a-z0-9-\]\{1,64\}\$''::text\) AND \(platform = ANY \(ARRAY\[''solusquare''::text, ''sfra''::text, ''shopify''::text, ''vtex''::text, ''mands-ssr''::text\]\)\) AND \(adapter_id = platform\) AND \(\(char_length\(adapter_version\) >= 1\) AND \(char_length\(adapter_version\) <= 32\)\)\)\)/,
    );
    assert.match(migration, /definition is distinct from/);
    assert.match(migration, /lock table public\.athena_monitor_sources in access exclusive mode/);
    assert.match(migration, /set local lock_timeout = '5s'/);
    assert.match(migration, /set local statement_timeout = '15s'/);
    assert.match(migration, /select count\(\*\) into source_count from public\.athena_monitor_sources/);
    assert.match(migration, /where platform = 'mands-ssr'/);
    assert.match(migration, /Read-only preflight/);
    assert.match(migration, /Post-migration verification/);
    assert.match(migration, /Rollback prerequisites/);
    assert.match(migration, /Database constraint contraction is refused/);
    assert.doesNotMatch(migration, /unexpected token/);
    assert.doesNotMatch(migration, /compact :=/);
    assert.doesNotMatch(migration, /position\(/);
    assert.doesNotMatch(migration, /\b(insert into|update |delete from|truncate|grant|revoke)\b/i);
    assert.doesNotMatch(migration, /\bcreate\s+(table|policy|function|role)\b/i);
    assert.doesNotMatch(migration, /source_count\s*(=|<>|!=)\s*9/);
    assert.match(migration, /Do not assume a previous count/);
    assert.match(migration, /Do not apply this file to production from application code/i);
    assert.equal(
      "20261227180000_extend_athena_monitor_sources_identity_mands_ssr.sql" >
        "20261227170000_extend_athena_monitor_sources_identity_vtex.sql",
      true,
    );
  });
});
