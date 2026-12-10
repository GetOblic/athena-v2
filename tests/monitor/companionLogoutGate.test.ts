import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { BROWSER_ASSISTANT_DISTRIBUTION_URL, publishedDistributionUrl } from "../../lib/monitor/browserAssistantDistribution";
import {
  accountTransitionConnection,
  CONNECTION_QUARANTINE_STORAGE_KEY,
  credentialOverwritePlan,
  localRemovalAfterRelease,
  logoutSubmissionPlan,
  parseConnectionQuarantine,
  popupDisconnectPlan,
  releaseLocalDisposition,
  retailerAttentionGuidance,
  secureDisconnectConfirmed,
  type ConnectionQuarantine,
} from "../../lib/monitor/companionLogout";
import { browserJobStartPlan } from "../../lib/monitor/companionCollection";
import { applyCategoryDiscoveryResult } from "../../lib/monitor/categoryDiscoveryUx";
import { getTenantMessages } from "../../lib/tenantI18n/getTenantMessages";
import { companionCopy, COMPANION_LANGUAGES } from "../../prototype/monitor/chrome-companion/src/copy";
import { dispatchCompanionCommand, type CompanionCommandDeps } from "../../prototype/monitor/chrome-companion/src/commandDispatch";
import { COMPANION_PROTOCOL_VERSION } from "../../prototype/monitor/chrome-companion/src/commandProtocol";
import { COMPANION_CREDENTIAL_TTL_MS, rejectUntrustedReleaseBody } from "../../services/monitor/monitorCompanionAuth";
import { MonitorOperationError } from "../../services/monitor/monitorErrors";
import { ORGANIZATION_LANGUAGES } from "../../services/organizationLanguage";
import { createClock, createFoundation, ORG_A, toscaneConfiguration, USER_A } from "./helpers";

const USER_B = "44444444-4444-4444-8444-444444444444";
const BONOBO = "https://www.bonoboplanet.com/robes-femme-sc_010800";
const SENDER = "https://athena-v2.getoblic.com/monitor";
const FORBIDDEN = /bearer|token|protocol|host permission|extension context|service worker|assignment fencing/i;

function command(commandName: string, requestId: string, payload: Record<string, unknown> = {}) {
  return { type: "companion-command", protocol: COMPANION_PROTOCOL_VERSION, requestId, command: commandName, payload };
}

function deps(overrides: Partial<CompanionCommandDeps> = {}): CompanionCommandDeps {
  return {
    readCredential: async () => null,
    rememberPairing: async () => undefined,
    forgetPairing: async () => undefined,
    readSupervision: async () => null,
    probeCredential: async () => ({ ok: false }),
    retailerPermission: async () => "granted",
    ...overrides,
  };
}

function companionConfiguration() {
  return {
    version: 1 as const,
    name: "Browser retailers",
    objective: "Find families with several distinct colors.",
    sources: [
      {
        sourceId: "bonobo",
        websiteUrl: "https://www.bonoboplanet.com/",
        selection: { mode: "categories" as const, categoryUrls: [BONOBO] },
      },
    ],
    criterion: { id: "distinctColorPatternCount" as const, operator: "gte" as const, minimum: 4 },
  };
}

describe("current-browser credential revocation", () => {
  it("revokes only the bearer credential and rejects a page-supplied id", async () => {
    const { service } = createFoundation({ plans: { [ORG_A]: "full" } });
    const current = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    const other = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    assert.throws(
      () => rejectUntrustedReleaseBody({ credentialId: other.credential.id }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "INVALID_REQUEST",
    );
    const released = await service.releaseCurrentCompanionConnection({
      token: current.token,
      organizationId: ORG_A,
      userId: USER_A,
    });
    assert.equal(released.revoked, true);
    assert.equal(JSON.stringify(released).includes(current.token), false);
    await assert.rejects(
      () => service.verifyMonitorCompanionBinding({ token: current.token, organizationId: ORG_A, userId: USER_A }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "CREDENTIAL_REVOKED",
    );
    const stillBound = await service.verifyMonitorCompanionBinding({
      token: other.token,
      organizationId: ORG_A,
      userId: USER_A,
    });
    assert.equal(stillBound.credentialId, other.credential.id);
    const again = await service.releaseCurrentCompanionConnection({
      token: current.token,
      organizationId: ORG_A,
      userId: USER_A,
    });
    assert.equal(again.alreadyRevoked, true);
    assert.equal(again.revoked, true);
  });

  it("does not revoke a credential owned by another account or an expired credential", async () => {
    const clock = createClock("2026-12-08T10:00:00.000Z");
    const { service, store } = createFoundation({ clock, plans: { [ORG_A]: "full" } });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    await assert.rejects(
      () => service.releaseCurrentCompanionConnection({ token: issued.token, organizationId: ORG_A, userId: USER_B }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ACCOUNT_MISMATCH",
    );
    clock.advance(COMPANION_CREDENTIAL_TTL_MS + 1000);
    await assert.rejects(
      () => service.releaseCurrentCompanionConnection({ token: issued.token, organizationId: ORG_A, userId: USER_A }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "CREDENTIAL_EXPIRED",
    );
    const records = await store.listCompanionCredentials(ORG_A, USER_A);
    assert.equal(records.every((record) => record.revokedAt == null), true);
  });

  it("cancels an active browser collection without completing it or touching automatic intelligence", async () => {
    const { service, store } = createFoundation({ plans: { [ORG_A]: "full" } });
    const automaticMonitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration(),
    });
    const automatic = await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: automaticMonitor.id });
    const monitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: companionConfiguration(),
    });
    const job = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: monitor.id });
    const issued = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    await service.ingestMonitorCompanionBatch({
      token: issued.token,
      jobId: job.id,
      batchId: "batch-logout",
      observations: [
        {
          sourceId: "bonobo",
          familyId: "3612528222200",
          productUrl: "https://www.bonoboplanet.com/robe-36125282222001111.html",
          categoryUrl: BONOBO,
          productName: "Model",
          category: "Robes",
          priceAmount: "49.99",
          currency: "EUR",
          colorPatternIds: ["100", "200", "300", "400"],
          colorPatternNames: ["NOIR", "BLEU", "GRIS", "ROUGE"],
          sizes: ["32"],
          lengths: [],
          imageUrl: null,
          observedAt: "2026-11-24T12:00:00.000Z",
        },
      ],
    });
    const released = await service.releaseCurrentCompanionConnection({
      token: issued.token,
      organizationId: ORG_A,
      userId: USER_A,
    });
    assert.equal(released.cancellation, "requested");
    const stopped = await service.getMonitorJob(ORG_A, job.id);
    assert.equal(stopped.status, "processing");
    assert.equal(stopped.cancellationRequestedAt != null, true);
    assert.equal(stopped.completedAt, null);
    assert.notEqual(stopped.status, "completed");
    const observations = await store.listObservations(ORG_A, job.id);
    assert.equal(observations.length, 1);
    const untouched = await service.getMonitorJob(ORG_A, automatic.id);
    assert.equal(untouched.status, "queued");
    assert.equal(untouched.cancellationRequestedAt, null);
  });
});

describe("logout stops the local collector without claiming a failed revoke", () => {
  it("stops collection and discovery, then removes the local credential only after server confirmation", async () => {
    let forgot = 0;
    let halted = 0;
    let cancelled = 0;
    let cleared: unknown = "unset";
    const result = await dispatchCompanionCommand({
      message: command("release-connection", "release-active"),
      senderOrigin: SENDER,
      deps: deps({
        readCredential: async () => ({ token: `amc_${"c".repeat(48)}`, athenaOrigin: SENDER }),
        readSupervision: async () => ({ jobId: "job-1", sourceId: "bonobo", tabId: 4, phase: "collecting", generation: 2 }),
        cancelCollection: async () => {
          cancelled += 1;
          return { ok: true, continuation: false };
        },
        writeDiscovery: async (record) => {
          cleared = record;
        },
        haltCollector: () => {
          halted += 1;
        },
        releaseOnServer: async () => ({ ok: true, revoked: true, cancellation: "requested" }),
        forgetPairing: async () => {
          forgot += 1;
        },
        writeQuarantine: async (record) => {
          assert.equal(record, null);
        },
      }),
    });
    assert.equal(result.ok, true);
    assert.equal(result.revoked, true);
    assert.equal(result.localRemoved, true);
    assert.equal(result.quarantined, false);
    assert.equal(result.stopped, true);
    assert.equal(result.cancellation, "requested");
    assert.equal(cancelled, 1);
    assert.equal(halted, 1);
    assert.equal(cleared, null);
    assert.equal(forgot, 1);
    assert.equal(JSON.stringify(result).includes("amc_"), false);
    assert.equal(secureDisconnectConfirmed({ revoked: true, localRemoved: true }), true);
  });

  it("keeps the local credential when revocation fails or the account does not own it", async () => {
    let forgot = 0;
    const token = `amc_${"d".repeat(48)}`;
    const stored: { record: ConnectionQuarantine | null } = { record: null };
    const failed = await dispatchCompanionCommand({
      message: command("release-connection", "release-failed"),
      senderOrigin: SENDER,
      deps: deps({
        readCredential: async () => ({ token, athenaOrigin: SENDER }),
        readBoundCredential: async () => "66666666-6666-4666-8666-666666666666",
        releaseOnServer: async () => ({ ok: false, error: { code: "REQUEST_NETWORK" } }),
        forgetPairing: async () => {
          forgot += 1;
        },
        writeQuarantine: async (record) => {
          stored.record = record;
        },
        haltCollector: () => undefined,
      }),
    });
    assert.equal(failed.ok, false);
    assert.equal(failed.revoked, false);
    assert.equal(failed.localRemoved, false);
    assert.equal(failed.quarantined, true);
    assert.equal(failed.stopped, true);
    assert.equal(forgot, 0);
    assert.equal(secureDisconnectConfirmed({ revoked: false, localRemoved: false }), false);
    assert.equal(JSON.stringify(failed).includes(token), false);
    assert.equal(JSON.stringify(stored.record).includes(token), false);
    assert.equal(stored.record?.reason, "revocation_unconfirmed");
    assert.equal(stored.record?.credentialId, "66666666-6666-4666-8666-666666666666");
    assert.equal(releaseLocalDisposition({
      credentialPresent: true,
      serverRevoked: false,
      alreadyRevoked: false,
      ownershipRejected: false,
    }), "quarantine");

    let mismatchQuarantine: ConnectionQuarantine | null | "unset" = "unset";
    const mismatch = await dispatchCompanionCommand({
      message: command("release-connection", "release-mismatch"),
      senderOrigin: SENDER,
      deps: deps({
        readCredential: async () => ({ token: `amc_${"e".repeat(48)}`, athenaOrigin: SENDER }),
        releaseOnServer: async () => ({ ok: false, error: { code: "ACCOUNT_MISMATCH" } }),
        forgetPairing: async () => {
          forgot += 1;
        },
        writeQuarantine: async (record) => {
          mismatchQuarantine = record;
        },
      }),
    });
    assert.equal(mismatch.revoked, false);
    assert.equal(mismatch.localRemoved, false);
    assert.equal(mismatch.quarantined, false);
    assert.equal((mismatch.error as { code?: string }).code, "ACCOUNT_MISMATCH");
    assert.equal(forgot, 0);
    assert.equal(mismatchQuarantine, "unset");
    assert.equal(localRemovalAfterRelease({ serverRevoked: false, alreadyRevoked: false, ownershipRejected: true }), false);
  });

  it("reports a local cleanup failure after the server has revoked the credential", async () => {
    const result = await dispatchCompanionCommand({
      message: command("release-connection", "release-local-fail"),
      senderOrigin: SENDER,
      deps: deps({
        readCredential: async () => ({ token: `amc_${"f".repeat(48)}`, athenaOrigin: SENDER }),
        releaseOnServer: async () => ({ ok: true, revoked: true, cancellation: "none" }),
        forgetPairing: async () => {
          throw new Error("storage unavailable");
        },
      }),
    });
    assert.equal(result.ok, false);
    assert.equal(result.revoked, true);
    assert.equal(result.localRemoved, false);
    assert.equal(secureDisconnectConfirmed({ revoked: true, localRemoved: false }), false);
  });

  it("does not accept a credential id from the page and does not overwrite a stored credential silently", async () => {
    const dirty = await dispatchCompanionCommand({
      message: command("release-connection", "release-dirty", { credentialId: "66666666-6666-4666-8666-666666666666" }),
      senderOrigin: SENDER,
      deps: deps(),
    });
    assert.equal((dirty.error as { code?: string }).code, "UNEXPECTED_FIELD");
    let remembered = 0;
    const refused = await dispatchCompanionCommand({
      message: command("pair", "pair-silent", { token: `amc_${"a".repeat(48)}` }),
      senderOrigin: SENDER,
      deps: deps({
        readCredential: async () => ({ token: `amc_${"b".repeat(48)}`, athenaOrigin: SENDER }),
        rememberPairing: async () => {
          remembered += 1;
        },
      }),
    });
    assert.equal((refused.error as { code?: string }).code, "CREDENTIAL_MISMATCH");
    assert.equal(remembered, 0);
    assert.equal(credentialOverwritePlan({ stored: true, sameToken: false, explicitReplace: false, activeCollection: false }), "refuse");
    assert.equal(credentialOverwritePlan({ stored: true, sameToken: false, explicitReplace: true, activeCollection: true }), "refuse");
    assert.equal(credentialOverwritePlan({ stored: true, sameToken: false, explicitReplace: true, activeCollection: false }), "replace");
  });

  it("leaves logout unchanged when no Assistant is present", () => {
    assert.equal(logoutSubmissionPlan(false), "immediate");
    assert.equal(logoutSubmissionPlan(true), "release");
    const athena = readFileSync("app/api/auth/logout/route.ts", "utf8");
    const licensee = readFileSync("app/api/licensee/logout/route.ts", "utf8");
    const supervisor = readFileSync("app/api/super/logout/route.ts", "utf8");
    const cta = readFileSync("components/auth/LogoutCta.tsx", "utf8");
    assert.match(athena, /supabase\.auth\.signOut/);
    assert.match(athena, /clearLicenseeOriginCookie/);
    assert.doesNotMatch(athena, /companion/);
    assert.doesNotMatch(licensee, /companion/);
    assert.doesNotMatch(supervisor, /companion/);
    assert.match(cta, /action="\/api\/auth\/logout"/);
    assert.match(cta, /method="post"/);
    assert.match(cta, /logoutSubmissionPlan/);
    assert.match(cta, /form\.submit\(\)/);
    assert.match(cta, /finally/);
    assert.doesNotMatch(cta, /tenantI18n|getTenantLocalization/);
  });
});

describe("revocation after entitlement downgrade", () => {
  it("releases the owned bearer after Full Athena is removed and still rejects free operations", async () => {
    const { service, store, plans } = createFoundation({ plans: { [ORG_A]: "full" } });
    const current = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    const other = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    const spare = await service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A });
    const automaticMonitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: toscaneConfiguration(),
    });
    const automatic = await service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: automaticMonitor.id });
    const browserMonitor = await service.createMonitor({
      organizationId: ORG_A,
      userId: USER_A,
      configuration: companionConfiguration(),
    });
    const browser = await service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: browserMonitor.id });
    plans.set(ORG_A, "free");

    await assert.rejects(
      () => service.authorizeOperator(),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ENTITLEMENT_REQUIRED",
    );
    await assert.rejects(
      () => service.issueMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_A }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ENTITLEMENT_REQUIRED" && !String(error).includes(current.token),
    );
    await assert.rejects(
      () => service.createMonitor({ organizationId: ORG_A, userId: USER_A, configuration: toscaneConfiguration() }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ENTITLEMENT_REQUIRED",
    );
    await assert.rejects(
      () => service.enqueueMonitorJob({ organizationId: ORG_A, monitorId: automaticMonitor.id }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ENTITLEMENT_REQUIRED",
    );
    await assert.rejects(
      () => service.enqueueBrowserCompanionJob({ organizationId: ORG_A, monitorId: browserMonitor.id }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ENTITLEMENT_REQUIRED",
    );
    await assert.rejects(
      () => service.verifyMonitorCompanionBinding({ token: current.token, organizationId: ORG_A, userId: USER_A }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ENTITLEMENT_REQUIRED" && !String(error).includes(current.token),
    );
    await assert.rejects(
      () => service.readMonitorCompanionAssignment(current.token),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ENTITLEMENT_REQUIRED",
    );
    await assert.rejects(
      () => service.listMonitorCompanionCredentials(ORG_A, USER_A),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ENTITLEMENT_REQUIRED",
    );
    await assert.rejects(
      () =>
        service.ingestMonitorCompanionBatch({
          token: current.token,
          jobId: browser.id,
          batchId: "batch-free",
          observations: [],
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ENTITLEMENT_REQUIRED" && !String(error).includes(current.token),
    );
    await assert.rejects(
      () =>
        service.saveMonitorCompanionCategories({
          token: current.token,
          websiteUrl: "https://www.bonoboplanet.com/",
          categories: [],
        }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ENTITLEMENT_REQUIRED",
    );
    await assert.rejects(
      () => service.releaseCurrentCompanionConnection({ token: current.token, organizationId: ORG_A, userId: USER_B }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ACCOUNT_MISMATCH",
    );
    assert.throws(
      () => rejectUntrustedReleaseBody({ credentialId: other.credential.id }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "INVALID_REQUEST",
    );
    const api = readFileSync("services/monitor/monitorCustomerApi.ts", "utf8");
    const issueFn = api.slice(api.indexOf("export async function issueCredentialForOperator"), api.indexOf("export async function revokeCredentialForOperator"));
    const revokeFn = api.slice(api.indexOf("export async function revokeCredentialForOperator"), api.indexOf("export async function releaseCurrentCompanionForOperator"));
    const releaseFn = api.slice(api.indexOf("export async function releaseCurrentCompanionForOperator"), api.indexOf("export async function readCompanionBinding"));
    assert.match(issueFn, /authorizeOperator\(\)/);
    assert.match(revokeFn, /authenticateOwner\(\)/);
    assert.doesNotMatch(revokeFn, /authorizeOperator\(\)/);
    assert.match(releaseFn, /authenticateOwner\(\)/);
    assert.doesNotMatch(releaseFn, /authorizeOperator\(\)/);
    assert.match(releaseFn, /rejectUntrustedReleaseBody/);

    const released = await service.releaseCurrentCompanionConnection({
      token: current.token,
      organizationId: ORG_A,
      userId: USER_A,
    });
    assert.equal(released.revoked, true);
    assert.equal(released.alreadyRevoked, false);
    assert.equal(released.cancellation, "requested");
    assert.equal(JSON.stringify(released).includes(current.token), false);
    const records = await store.listCompanionCredentials(ORG_A, USER_A);
    assert.equal(records.find((record) => record.id === current.credential.id)?.revokedAt != null, true);
    assert.equal(records.find((record) => record.id === other.credential.id)?.revokedAt, null);
    assert.equal(records.find((record) => record.id === spare.credential.id)?.revokedAt, null);
    const stopped = await store.getJob(ORG_A, browser.id);
    const untouched = await store.getJob(ORG_A, automatic.id);
    assert.equal(stopped?.cancellationRequestedAt != null, true);
    assert.equal(untouched?.status, "queued");
    assert.equal(untouched?.cancellationRequestedAt, null);
    await assert.rejects(
      () => service.ingestMonitorCompanionBatch({ token: spare.token, jobId: browser.id, batchId: "batch-spare", observations: [] }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "ENTITLEMENT_REQUIRED",
    );
    await assert.rejects(
      () => service.revokeMonitorCompanionCredential({ organizationId: ORG_A, userId: USER_B, credentialId: spare.credential.id }),
      (error: unknown) => error instanceof MonitorOperationError && error.code === "NOT_FOUND",
    );
    const revokedOther = await service.revokeMonitorCompanionCredential({
      organizationId: ORG_A,
      userId: USER_A,
      credentialId: other.credential.id,
    });
    assert.equal(revokedOther.revoked, true);
    assert.equal((await store.listCompanionCredentials(ORG_A, USER_A)).find((record) => record.id === spare.credential.id)?.revokedAt, null);
  });
});

describe("failed revocation quarantine", () => {
  const boundId = "66666666-6666-4666-8666-666666666666";

  function durableStore(token: string) {
    let credential: { token: string; athenaOrigin: string } | null = { token, athenaOrigin: SENDER };
    let quarantine: ConnectionQuarantine | null = null;
    const counts = { probes: 0, discoveries: 0, collections: 0 };
    const shared = (): Partial<CompanionCommandDeps> => ({
      readCredential: async () => credential,
      rememberPairing: async (paired) => {
        credential = paired;
      },
      forgetPairing: async () => {
        credential = null;
      },
      readBoundCredential: async () => boundId,
      readQuarantine: async () => quarantine,
      writeQuarantine: async (record) => {
        quarantine = record;
      },
      probeCredential: async () => {
        counts.probes += 1;
        return { ok: true };
      },
      probeWorkspaceBinding: async () => ({ ok: true, bound: true, credentialId: boundId }),
      retailerPermission: async () => "granted",
      runDiscovery: async () => {
        counts.discoveries += 1;
        return { ok: true, opened: true, synchronized: true, categoryCount: 1 };
      },
      runCollection: async () => {
        counts.collections += 1;
        return { ok: true };
      },
      haltCollector: () => undefined,
      now: () => Date.parse("2026-12-08T12:00:00.000Z"),
    });
    return {
      counts,
      shared,
      read: () => ({ credential, quarantine }),
    };
  }

  it("quarantines the local connection when logout revocation is unconfirmed and keeps Athena logout able to finish", async () => {
    const token = `amc_${"q".repeat(48)}`;
    const store = durableStore(token);
    const failed = await dispatchCompanionCommand({
      message: command("release-connection", "quarantine-release"),
      senderOrigin: SENDER,
      deps: deps({
        ...store.shared(),
        releaseOnServer: async () => ({ ok: false, error: { code: "REQUEST_NETWORK" } }),
      }),
    });
    assert.equal(failed.ok, false);
    assert.equal(failed.quarantined, true);
    assert.equal(secureDisconnectConfirmed({ revoked: Boolean(failed.revoked), localRemoved: Boolean(failed.localRemoved) }), false);
    const saved = store.read();
    assert.equal(saved.credential?.token, token);
    assert.equal(parseConnectionQuarantine(saved.quarantine)?.reason, "revocation_unconfirmed");
    assert.equal(JSON.stringify(saved.quarantine).includes(token), false);
    assert.equal(parseConnectionQuarantine({ ...(saved.quarantine as object), token }), null);
    const cta = readFileSync("components/auth/LogoutCta.tsx", "utf8");
    assert.match(cta, /await client\.release\(\)/);
    assert.match(cta, /form\.submit\(\)/);
    const background = readFileSync("prototype/monitor/chrome-companion/src/background.ts", "utf8");
    assert.equal(CONNECTION_QUARANTINE_STORAGE_KEY, "athenaCompanionConnectionQuarantine");
    assert.match(background, /storage\.local\.get\(CONNECTION_QUARANTINE_STORAGE_KEY\)/);
    assert.match(background, /storage\.local\.set\(\{ \[CONNECTION_QUARANTINE_STORAGE_KEY\]: record \}\)/);
    assert.doesNotMatch(background, /let quarantine/);
    const releaseSource = background.slice(background.indexOf("async function callRelease"), background.indexOf("function haltCollector"));
    assert.doesNotMatch(releaseSource, /readQuarantine|operationBlockedByQuarantine/);
    assert.match(background.slice(background.indexOf("async function callAthena"), background.indexOf("async function readSupervision")), /operationBlockedByQuarantine/);
    assert.match(background.slice(background.indexOf("async function reconcile"), background.indexOf("async function retailerPermission")), /operationBlockedByQuarantine/);
  });

  it("keeps the quarantine after a fresh dispatch and recovers only by explicit replace or confirmed release", async () => {
    const token = `amc_${"r".repeat(48)}`;
    const store = durableStore(token);
    await dispatchCompanionCommand({
      message: command("release-connection", "quarantine-first"),
      senderOrigin: SENDER,
      deps: deps({
        ...store.shared(),
        releaseOnServer: async () => {
          throw new Error("socket closed");
        },
      }),
    });
    assert.equal(store.read().quarantine != null, true);

    const discovered = await dispatchCompanionCommand({
      message: command("discover-registered-retailer", "quarantine-discover", { sourceId: "bonobo" }),
      senderOrigin: SENDER,
      deps: deps(store.shared()),
    });
    const continued = await dispatchCompanionCommand({
      message: command("continue-assigned", "quarantine-continue"),
      senderOrigin: SENDER,
      deps: deps(store.shared()),
    });
    const collected = await dispatchCompanionCommand({
      message: command("collect-assigned", "quarantine-collect"),
      senderOrigin: SENDER,
      deps: deps(store.shared()),
    });
    const status = await dispatchCompanionCommand({
      message: command("status", "quarantine-status", { checkConnection: true }),
      senderOrigin: SENDER,
      deps: deps(store.shared()),
    });
    const silent = await dispatchCompanionCommand({
      message: command("pair", "quarantine-silent", { token }),
      senderOrigin: SENDER,
      deps: deps(store.shared()),
    });
    assert.equal((discovered.error as { code?: string }).code, "CREDENTIAL_QUARANTINED");
    assert.equal((continued.error as { code?: string }).code, "CREDENTIAL_QUARANTINED");
    assert.equal((collected.error as { code?: string }).code, "CREDENTIAL_QUARANTINED");
    assert.equal((silent.error as { code?: string }).code, "CREDENTIAL_QUARANTINED");
    assert.equal(store.counts.discoveries, 0);
    assert.equal(store.counts.collections, 0);
    assert.equal(store.counts.probes, 0);
    const report = status.status as { credentialPresent: boolean; connection: { state: string; workspaceBinding: string } };
    assert.equal(report.credentialPresent, true);
    assert.equal(report.connection.state, "unavailable");
    assert.equal(report.connection.workspaceBinding, "unverified");
    assert.equal(JSON.stringify(status).includes(token), false);
    assert.equal(store.read().credential?.token, token);

    const replacement = `amc_${"s".repeat(48)}`;
    const recovered = await dispatchCompanionCommand({
      message: command("pair", "quarantine-recover", { token: replacement, replace: true }),
      senderOrigin: SENDER,
      deps: deps(store.shared()),
    });
    assert.equal(recovered.ok, true);
    assert.equal(store.read().quarantine, null);
    assert.equal(store.read().credential?.token, replacement);
    assert.equal(JSON.stringify(recovered).includes(replacement), false);
    const afterRecovery = await dispatchCompanionCommand({
      message: command("discover-registered-retailer", "recovered-discover", { sourceId: "bonobo" }),
      senderOrigin: SENDER,
      deps: deps(store.shared()),
    });
    assert.equal(afterRecovery.ok, true);
    assert.equal(store.counts.discoveries, 1);

    await dispatchCompanionCommand({
      message: command("release-connection", "quarantine-again"),
      senderOrigin: SENDER,
      deps: deps({
        ...store.shared(),
        releaseOnServer: async () => ({ ok: false, error: { code: "REQUEST_NETWORK" } }),
      }),
    });
    assert.equal(store.read().quarantine != null, true);
    const released = await dispatchCompanionCommand({
      message: command("release-connection", "quarantine-confirmed"),
      senderOrigin: SENDER,
      deps: deps({
        ...store.shared(),
        releaseOnServer: async () => ({ ok: true, revoked: true, cancellation: "none" }),
      }),
    });
    assert.equal(released.ok, true);
    assert.equal(released.revoked, true);
    assert.equal(released.localRemoved, true);
    assert.equal(released.quarantined, false);
    assert.equal(secureDisconnectConfirmed({ revoked: true, localRemoved: true }), true);
    assert.equal(store.read().credential, null);
    assert.equal(store.read().quarantine, null);
  });
});

describe("account transition, popup disconnect, recovery, and attention", () => {
  it("does not treat an unverified or foreign credential as connected", () => {
    assert.equal(
      accountTransitionConnection({
        sessionUserId: USER_B,
        credentialUserId: USER_A,
        credentialRevoked: false,
        bindingVerified: true,
      }),
      "different_account",
    );
    assert.equal(
      accountTransitionConnection({
        sessionUserId: USER_A,
        credentialUserId: USER_A,
        credentialRevoked: true,
        bindingVerified: true,
      }),
      "expired_or_revoked",
    );
    assert.equal(
      accountTransitionConnection({
        sessionUserId: USER_A,
        credentialUserId: USER_A,
        credentialRevoked: false,
        bindingVerified: false,
      }),
      "unverified",
    );
    assert.equal(
      accountTransitionConnection({
        sessionUserId: null,
        credentialUserId: null,
        credentialRevoked: false,
        bindingVerified: true,
      }),
      "activation_required",
    );
    assert.deepEqual(popupDisconnectPlan(), { removeLocal: false, claimSecureDisconnect: false, openAthena: true });
    const popup = readFileSync("prototype/monitor/chrome-companion/src/popup.ts", "utf8");
    assert.doesNotMatch(popup, /revoke-local/);
    assert.match(popup, /disconnectInAthena/);
    assert.match(popup, /\/monitor/);
  });

  it("keeps explicit resume and distinguishes retailer attention from a finished analysis", () => {
    assert.deepEqual(
      browserJobStartPlan({
        readinessOk: false,
        activeJob: { id: "job-1", status: "processing", cancellationRequested: false },
      }),
      { action: "resume", jobId: "job-1" },
    );
    assert.deepEqual(
      browserJobStartPlan({
        readinessOk: true,
        activeJob: { id: "job-1", status: "completed", cancellationRequested: false },
      }),
      { action: "enqueue" },
    );
    assert.deepEqual(
      browserJobStartPlan({
        readinessOk: true,
        activeJob: { id: "job-1", status: "processing", cancellationRequested: true },
      }),
      { action: "blocked" },
    );
    assert.deepEqual(retailerAttentionGuidance({ kind: "discovery", jobTerminal: false }), {
      focusOwnedRetailer: true,
      followUp: "retry-discovery",
    });
    assert.deepEqual(retailerAttentionGuidance({ kind: "analysis", jobTerminal: false }), {
      focusOwnedRetailer: true,
      followUp: "resume-analysis",
    });
    assert.deepEqual(retailerAttentionGuidance({ kind: "analysis", jobTerminal: true }), {
      focusOwnedRetailer: true,
      followUp: "new-analysis",
    });
    const preserved = applyCategoryDiscoveryResult({
      previous: { mode: "categories", categories: [{ categoryKey: "robes" }], selectedKeys: ["robes"] },
      command: { ok: false, errorCode: "REQUEST_NETWORK", synchronized: false, categoryCount: 0 },
      fetched: null,
    });
    assert.deepEqual(preserved.categories, [{ categoryKey: "robes" }]);
    assert.equal(
      BROWSER_ASSISTANT_DISTRIBUTION_URL,
      "https://chromewebstore.google.com/detail/iddklmkangpkoodmhmkhkeogimaahnoc",
    );
    assert.equal(publishedDistributionUrl(BROWSER_ASSISTANT_DISTRIBUTION_URL), BROWSER_ASSISTANT_DISTRIBUTION_URL);
    assert.equal(publishedDistributionUrl(""), null);
    const creation = readFileSync("components/monitor/MonitorCreation.tsx", "utf8");
    assert.match(creation, /data-discovery-focus/);
    assert.match(creation, /attentionNext/);
    const monitorPage = readFileSync("app/monitor/page.tsx", "utf8");
    assert.match(monitorPage, /entitled \?/);
    assert.match(monitorPage, /UpgradeUnavailableCard/);
  });

  it("keeps customer copy in six languages without internal vocabulary", () => {
    assert.deepEqual(ORGANIZATION_LANGUAGES, ["en", "fr", "es", "it", "de", "pt"]);
    const seen = new Set<string>();
    for (const language of ORGANIZATION_LANGUAGES) {
      const copy = getTenantMessages(language).monitor;
      for (const value of [copy.tasks.attentionResume, copy.tasks.runNewAnalysis, copy.intelligence.discovery.attentionNext]) {
        assert.equal(value.trim().length > 0, true, language);
        assert.equal(FORBIDDEN.test(value), false, `${language}:${value}`);
        seen.add(value);
      }
    }
    assert.equal(seen.size, ORGANIZATION_LANGUAGES.length * 3);
    for (const language of COMPANION_LANGUAGES) {
      const value = companionCopy(language).disconnectInAthena;
      assert.equal(value.trim().length > 0, true, language);
      assert.equal(FORBIDDEN.test(value), false, value);
    }
  });
});
