import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { IntelligenceCoverageRequest } from "../../components/monitor/IntelligenceCoverageRequest";
import {
  COVERAGE_REQUEST_LIMIT,
  normalizeCoverageWebsite,
  parseCoverageRequest,
} from "../../lib/monitor/intelligenceCoverageRequest";
import { de } from "../../lib/tenantI18n/messages/de";
import { en } from "../../lib/tenantI18n/messages/en";
import { es } from "../../lib/tenantI18n/messages/es";
import { fr } from "../../lib/tenantI18n/messages/fr";
import { it as itMessages } from "../../lib/tenantI18n/messages/it";
import { pt } from "../../lib/tenantI18n/messages/pt";
import { requireMonitorOperatorContext } from "../../services/monitor/monitorAuthorization";
import {
  coverageRequestFingerprint,
  createMemoryCoveragePersistence,
  submitAuthorizedCoverageRequest,
  type CoverageRequestIdentity,
} from "../../services/monitor/intelligenceCoverageRequest";
import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import { ORG_A, ORG_B, USER_A } from "./helpers";

const USER_B = "44444444-4444-4444-8444-444444444444";
const ROOT = process.cwd();

function body(overrides?: Record<string, unknown>) {
  return {
    companyOrBrand: "Acme",
    websiteUrl: "https://www.acme.example/shop/",
    industry: "fashion-apparel",
    requirements: "Cover outerwear.",
    ...overrides,
  };
}

function identity(overrides?: Partial<CoverageRequestIdentity>): CoverageRequestIdentity {
  return {
    organizationId: ORG_A,
    organizationName: "Northwind",
    requesterUserId: USER_A,
    requesterEmail: "owner@northwind.test",
    workspaceLanguage: "fr",
    ...overrides,
  };
}

function authorize(organizationId = ORG_A, userId = USER_A) {
  return requireMonitorOperatorContext({
    requireOrganizationContext: async () => ({ organizationId, userId }),
    resolvePlan: async () => "full",
  });
}

describe("intelligence coverage request contract", () => {
  it("normalizes equivalent websites and rejects malformed urls", () => {
    assert.equal(normalizeCoverageWebsite("HTTPS://WWW.Acme.example/shop/"), "https://acme.example/shop");
    assert.equal(normalizeCoverageWebsite("http://acme.example"), "http://acme.example/");
    assert.equal(normalizeCoverageWebsite("https://user:secret@acme.example"), null);
    assert.equal(normalizeCoverageWebsite("ftp://acme.example"), null);
    assert.equal(normalizeCoverageWebsite("https://acme.example/shop?utm=1#top"), "https://acme.example/shop");
  });

  it("rejects untrusted identity fields and incomplete requests", () => {
    const untrusted = parseCoverageRequest({ ...body(), organizationId: ORG_B, status: "accepted" });
    assert.equal(untrusted.ok, false);
    const missing = parseCoverageRequest({ ...body(), companyOrBrand: "  " });
    assert.equal(missing.ok, false);
    const other = parseCoverageRequest({ ...body(), industry: "other" });
    assert.equal(other.ok, false);
    const otherOk = parseCoverageRequest({ ...body(), industry: "other", industryDetail: "Marine" });
    assert.equal(otherOk.ok, true);
    if (otherOk.ok) assert.equal(otherOk.value.industryDetail, "Marine");
  });

  it("builds one organization-scoped fingerprint without transient fields", () => {
    const first = coverageRequestFingerprint({
      organizationId: ORG_A,
      companyOrBrand: "  Acme  ",
      websiteNormalized: "https://acme.example/shop",
      industry: "fashion-apparel",
      industryDetail: null,
      requirements: "Cover\nouterwear.",
    });
    const same = coverageRequestFingerprint({
      organizationId: ORG_A,
      companyOrBrand: "acme",
      websiteNormalized: "https://acme.example/shop",
      industry: "fashion-apparel",
      industryDetail: "",
      requirements: "cover outerwear.",
    });
    const otherOrg = coverageRequestFingerprint({
      organizationId: ORG_B,
      companyOrBrand: "Acme",
      websiteNormalized: "https://acme.example/shop",
      industry: "fashion-apparel",
      industryDetail: null,
      requirements: "Cover outerwear.",
    });
    assert.equal(first, same);
    assert.notEqual(first, otherOrg);
    assert.match(first, /^[0-9a-f]{64}$/);
  });
});

describe("intelligence coverage request persistence", () => {
  it("requires Full Athena and does not persist for Free or anonymous callers", async () => {
    const store = createMemoryCoveragePersistence();
    let resolved = false;
    await assert.rejects(
      () =>
        submitAuthorizedCoverageRequest({
          body: body(),
          authorize: () =>
            requireMonitorOperatorContext({
              requireOrganizationContext: async () => ({ organizationId: ORG_A, userId: USER_A }),
              resolvePlan: async () => "free",
            }),
          resolveIdentity: async () => {
            resolved = true;
            return identity();
          },
          persistence: store,
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ENTITLEMENT_REQUIRED",
    );
    await assert.rejects(
      () =>
        submitAuthorizedCoverageRequest({
          body: body(),
          authorize: async () => {
            throw Object.assign(new Error("Authentication required."), { name: "OrganizationAccessError" });
          },
          resolveIdentity: async () => identity(),
          persistence: store,
        }),
      (error: unknown) => error instanceof Error && error.name === "OrganizationAccessError",
    );
    assert.equal(resolved, false);
    assert.equal(store.snapshot(ORG_A).length, 0);
  });

  it("persists a server-derived identity and ignores customer status and organization ids", async () => {
    const store = createMemoryCoveragePersistence();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = () => {
      throw new Error("website fetch");
    };
    try {
      await assert.rejects(
        () =>
          submitAuthorizedCoverageRequest({
            body: { ...body(), organizationId: ORG_B, status: "accepted", requesterEmail: "intruder@example.com" },
            authorize: () => authorize(),
            resolveIdentity: async () => identity({ requesterEmail: null }),
            persistence: store,
          }),
        (error: unknown) => error instanceof MonitorOperationError && error.code === "INVALID_REQUEST",
      );
      assert.equal(store.snapshot(ORG_A).length, 0);
      const result = await submitAuthorizedCoverageRequest({
        body: body(),
        authorize: () => authorize(),
        resolveIdentity: async () => identity({ requesterEmail: null }),
        persistence: store,
      });
      assert.equal(result.coverageRequest.duplicate, false);
      assert.equal("requesterEmail" in result.coverageRequest, false);
      const [row] = store.snapshot(ORG_A);
      assert.equal(row?.organizationId, ORG_A);
      assert.equal(row?.organizationName, "Northwind");
      assert.equal(row?.requesterUserId, USER_A);
      assert.equal(row?.requesterEmail, null);
      assert.equal(row?.status, "new");
      assert.equal(row?.workspaceLanguage, "fr");
      assert.equal(row?.websiteNormalized, "https://acme.example/shop");
      assert.equal(store.snapshot(ORG_B).length, 0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("returns the existing request before applying the rolling limit", async () => {
    const store = createMemoryCoveragePersistence({ now: () => new Date("2026-12-06T12:00:00.000Z") });
    const first = await submitAuthorizedCoverageRequest({
      body: body(),
      authorize: () => authorize(),
      resolveIdentity: async () => identity(),
      persistence: store,
    });
    for (let index = 0; index < COVERAGE_REQUEST_LIMIT - 1; index += 1) {
      await submitAuthorizedCoverageRequest({
        body: body({ companyOrBrand: `Brand ${index}` }),
        authorize: () => authorize(),
        resolveIdentity: async () => identity(),
        persistence: store,
      });
    }
    const duplicate = await submitAuthorizedCoverageRequest({
      body: body({ companyOrBrand: "  ACME " }),
      authorize: () => authorize(ORG_A, USER_B),
      resolveIdentity: async () => identity({ requesterUserId: USER_B, requesterEmail: "other@northwind.test" }),
      persistence: store,
    });
    assert.equal(duplicate.coverageRequest.id, first.coverageRequest.id);
    assert.equal(duplicate.coverageRequest.duplicate, true);
    assert.equal("requesterEmail" in duplicate.coverageRequest, false);
    assert.equal(store.snapshot(ORG_A).length, COVERAGE_REQUEST_LIMIT);
    await assert.rejects(
      () =>
        submitAuthorizedCoverageRequest({
          body: body({ companyOrBrand: "Eleventh" }),
          authorize: () => authorize(),
          resolveIdentity: async () => identity(),
          persistence: store,
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "RATE_LIMITED",
    );
  });

  it("serializes concurrent submissions for one organization", async () => {
    const store = createMemoryCoveragePersistence();
    const [first, second] = await Promise.all([
      submitAuthorizedCoverageRequest({
        body: body(),
        authorize: () => authorize(),
        resolveIdentity: async () => identity(),
        persistence: store,
      }),
      submitAuthorizedCoverageRequest({
        body: body({ companyOrBrand: "acme" }),
        authorize: () => authorize(),
        resolveIdentity: async () => identity(),
        persistence: store,
      }),
    ]);
    assert.equal(first.coverageRequest.id, second.coverageRequest.id);
    assert.equal(first.coverageRequest.duplicate || second.coverageRequest.duplicate, true);
    assert.equal(store.snapshot(ORG_A).length, 1);

    for (let index = 0; index < COVERAGE_REQUEST_LIMIT - 2; index += 1) {
      await submitAuthorizedCoverageRequest({
        body: body({ companyOrBrand: `Held ${index}` }),
        authorize: () => authorize(),
        resolveIdentity: async () => identity(),
        persistence: store,
      });
    }
    const raced = await Promise.allSettled([
      submitAuthorizedCoverageRequest({
        body: body({ companyOrBrand: "Race A" }),
        authorize: () => authorize(),
        resolveIdentity: async () => identity(),
        persistence: store,
      }),
      submitAuthorizedCoverageRequest({
        body: body({ companyOrBrand: "Race B" }),
        authorize: () => authorize(),
        resolveIdentity: async () => identity(),
        persistence: store,
      }),
    ]);
    assert.equal(raced.filter((item) => item.status === "fulfilled").length, 1);
    assert.equal(raced.filter((item) => item.status === "rejected").length, 1);
    assert.equal(store.snapshot(ORG_A).length, COVERAGE_REQUEST_LIMIT);
  });

  it("keeps a failed save from confirming success and preserves the attempted content", async () => {
    const calls: string[] = [];
    await assert.rejects(
      () =>
        submitAuthorizedCoverageRequest({
          body: body(),
          authorize: () => authorize(),
          resolveIdentity: async () => identity({ organizationName: "   " }),
          persistence: {
            async submit() {
              calls.push("submit");
              return { id: "should-not-exist", duplicate: false };
            },
          },
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "IDENTITY_UNAVAILABLE",
    );
    await assert.rejects(
      () =>
        submitAuthorizedCoverageRequest({
          body: body(),
          authorize: () => authorize(),
          resolveIdentity: async () => identity(),
          persistence: {
            async submit() {
              throw new Error("database unavailable");
            },
          },
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "PERSISTENCE_FAILED",
    );
    assert.deepEqual(calls, []);
    const html = renderToStaticMarkup(createElement(IntelligenceCoverageRequest, { copy: en.monitor }));
    assert.match(html, /value=""/);
    assert.match(html, /Request intelligence coverage/);
    assert.doesNotMatch(html, /Intelligence coverage requested/);
    const source = readFileSync(join(ROOT, "components/monitor/IntelligenceCoverageRequest.tsx"), "utf8");
    assert.match(source, /disabled=\{submitting \|\| incomplete\}/);
    assert.match(source, /data-coverage-submit-reason/);
    assert.match(source, /\/api\/monitor\/coverage-requests/);
    assert.doesNotMatch(source, /setCompanyOrBrand\(""\)|setWebsiteUrl\(""\)|setRequirements\(""\)/);
  });

  it("does not create monitors, register sources, or read a commercial email", () => {
    const service = readFileSync(join(ROOT, "services/monitor/intelligenceCoverageRequest.ts"), "utf8");
    const route = readFileSync(join(ROOT, "app/api/monitor/coverage-requests/route.ts"), "utf8");
    const migration = readFileSync(
      join(ROOT, "supabase/migrations/20261206230000_create_athena_intelligence_coverage_requests.sql"),
      "utf8",
    );
    for (const source of [service, route]) {
      assert.doesNotMatch(source, /createMonitor|enqueueMonitorJob|athena_monitors|athena_monitor_jobs|athena_monitor_sources/);
      assert.doesNotMatch(source, /business_email/);
      assert.doesNotMatch(source, /fetch\(/);
    }
    assert.match(service, /auth\.admin\.getUserById/);
    assert.match(service, /organization\?\.name/);
    assert.match(migration, /where status = 'new'/);
    assert.match(migration, /order by created_at desc/);
    assert.match(migration, /v_recent >= 10/);
    assert.match(migration, /enable row level security/);
    assert.match(migration, /grant all on table public\.athena_intelligence_coverage_requests to service_role/);
    assert.doesNotMatch(migration, /grant .+ to (anon|authenticated)/i);
    assert.match(migration, /alter table public\.organizations|references public\.organizations/);
    assert.doesNotMatch(migration, /alter table public\.organizations/);
    assert.doesNotMatch(migration, /alter table public\.athena_monitors/);
  });
});

describe("coverage request copy", () => {
  it("provides the confirmation and validation copy in six languages", () => {
    const catalogs = [en, fr, es, itMessages, de, pt];
    const englishKeys = JSON.stringify(Object.keys(en.monitor.intelligence.coverageRequest).sort());
    for (const messages of catalogs) {
      const block = messages.monitor.intelligence.coverageRequest;
      assert.equal(JSON.stringify(Object.keys(block).sort()), englishKeys);
      assert.equal("requestPreviewLabel" in messages.monitor.intelligence, false);
      assert.match(block.successTitle, /\S/);
      assert.match(block.successBody, /GetOblic/);
      assert.doesNotMatch(block.successBody, /e-mail|email|activado|attivato|aktiviert|ativado|activated/i);
      assert.equal(block.industries.other.length > 0, true);
      assert.equal(block.industries["furniture-interior"].length > 0, true);
      for (const value of Object.values(block.errors)) assert.match(value, /\S/);
    }
  });
});
