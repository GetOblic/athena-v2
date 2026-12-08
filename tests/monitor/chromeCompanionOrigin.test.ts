import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import {
  PRODUCTION_ATHENA_ORIGIN,
  acceptCompanionPairing,
  approvedAthenaOrigin,
  bridgePairingTarget,
  companionApiDestination,
} from "../../prototype/monitor/chrome-companion/src/athenaOrigin";
import { ATHENA_BRIDGE_MATCH_PATTERNS, COMPANION_VERSION, RETAILER_HOST_PERMISSIONS } from "../../prototype/monitor/chrome-companion/src/commandProtocol";

const TOKEN = "amc_production_pairing_token";
const OBSERVATIONS = "/api/monitor/companion/observations";

function pair(senderUrl: string, athenaOrigin: string, token: string = TOKEN) {
  return acceptCompanionPairing({ senderUrl, token, athenaOrigin });
}

describe("chrome companion approved origins", () => {
  it("accepts the production HTTPS origin", () => {
    assert.equal(approvedAthenaOrigin(PRODUCTION_ATHENA_ORIGIN), PRODUCTION_ATHENA_ORIGIN);
    assert.equal(
      approvedAthenaOrigin("https://athena-v2.getoblic.com/monitor"),
      PRODUCTION_ATHENA_ORIGIN,
    );
    assert.equal(
      approvedAthenaOrigin("https://ATHENA-V2.GETOBLIC.COM/monitor"),
      PRODUCTION_ATHENA_ORIGIN,
    );
    assert.equal(approvedAthenaOrigin("https://athena-v2.getoblic.com:443/monitor"), PRODUCTION_ATHENA_ORIGIN);
  });

  it("accepts the existing localhost origins", () => {
    for (const value of [
      "http://localhost",
      "http://localhost:3000",
      "http://localhost:3000/monitor",
      "https://localhost",
      "https://localhost:3000/monitor",
      "http://127.0.0.1",
      "http://127.0.0.1:3000",
      "http://127.0.0.1:3000/monitor",
      "https://127.0.0.1",
      "https://127.0.0.1:3000/monitor",
    ]) {
      assert.equal(approvedAthenaOrigin(value), new URL(value).origin);
    }
  });

  it("rejects unrelated origins", () => {
    for (const value of [
      "https://example.com",
      "https://www.bonoboplanet.com/jeans.html",
      "http://192.168.1.20:3000",
      "https://getoblic.com",
      "https://www.getoblic.com",
      "file:///tmp/athena.html",
      "javascript:alert(1)",
      "",
      "not a url",
    ]) {
      assert.equal(approvedAthenaOrigin(value), null);
    }
  });

  it("rejects lookalike domains", () => {
    for (const value of [
      "https://athena-v2.getoblic.com.evil.com",
      "https://athena-v2.getoblic.com.evil.com/monitor",
      "https://not-athena-v2.getoblic.com",
      "https://athena-v2.getoblic.co",
      "https://athena-v2-getoblic.com",
      "https://evil-athena-v2.getoblic.com",
      "https://athena-v2.getoblic.com.localhost",
      "https://localhost.athena-v2.getoblic.com",
      "https://athena-v2.getoblic.com.",
      "https://user:pass@athena-v2.getoblic.com",
      "https://аthena-v2.getoblic.com",
      "http://localhost.evil.com",
      "http://127.0.0.1.nip.io",
      "https://athena-v2.getoblic.com:8443",
    ]) {
      assert.equal(approvedAthenaOrigin(value), null, value);
    }
  });

  it("rejects the production HTTP origin", () => {
    for (const value of [
      "http://athena-v2.getoblic.com",
      "http://athena-v2.getoblic.com/",
      "http://athena-v2.getoblic.com/monitor",
      "http://athena-v2.getoblic.com:80",
      "http://athena-v2.getoblic.com:443",
    ]) {
      assert.equal(approvedAthenaOrigin(value), null, value);
    }
  });
});

describe("chrome companion pairing and API destination", () => {
  it("sends pairing and API requests to the approved production origin", () => {
    const paired = pair("https://athena-v2.getoblic.com/monitor", "https://athena-v2.getoblic.com/monitor");
    assert.deepEqual(paired, { token: TOKEN, athenaOrigin: PRODUCTION_ATHENA_ORIGIN });
    const destination = companionApiDestination(paired!.athenaOrigin, OBSERVATIONS);
    assert.equal(destination, `${PRODUCTION_ATHENA_ORIGIN}${OBSERVATIONS}`);
    assert.equal(new URL(destination!).origin, PRODUCTION_ATHENA_ORIGIN);
    assert.equal(
      bridgePairingTarget("https://athena-v2.getoblic.com/monitor", PRODUCTION_ATHENA_ORIGIN, true),
      PRODUCTION_ATHENA_ORIGIN,
    );
  });

  it("keeps localhost pairing and API requests on that localhost origin", () => {
    const paired = pair("http://localhost:3000/monitor", "http://localhost:3000");
    assert.deepEqual(paired, { token: TOKEN, athenaOrigin: "http://localhost:3000" });
    assert.equal(
      companionApiDestination(paired!.athenaOrigin, "/api/monitor/companion/session"),
      "http://localhost:3000/api/monitor/companion/session",
    );
    assert.equal(bridgePairingTarget("http://127.0.0.1:3000/monitor", "http://127.0.0.1:3000", true), "http://127.0.0.1:3000");
  });

  it("refuses a claimed origin that is not the sender", () => {
    assert.equal(pair("http://localhost:3000/monitor", PRODUCTION_ATHENA_ORIGIN), null);
    assert.equal(pair("https://athena-v2.getoblic.com/monitor", "http://localhost:3000"), null);
    assert.equal(pair("https://example.com/monitor", PRODUCTION_ATHENA_ORIGIN), null);
    assert.equal(pair("https://athena-v2.getoblic.com.evil.com/monitor", "https://athena-v2.getoblic.com.evil.com"), null);
    assert.equal(pair("http://athena-v2.getoblic.com/monitor", "http://athena-v2.getoblic.com"), null);
    assert.equal(pair(PRODUCTION_ATHENA_ORIGIN, PRODUCTION_ATHENA_ORIGIN, "session_token"), null);
    assert.equal(bridgePairingTarget("https://athena-v2.getoblic.com/monitor", "http://localhost:3000", true), null);
    assert.equal(bridgePairingTarget("https://example.com", "https://example.com", true), null);
    assert.equal(bridgePairingTarget(PRODUCTION_ATHENA_ORIGIN, PRODUCTION_ATHENA_ORIGIN, false), null);
  });

  it("refuses an API destination that leaves the approved origin", () => {
    assert.equal(companionApiDestination("https://evil.example", OBSERVATIONS), null);
    assert.equal(companionApiDestination("http://athena-v2.getoblic.com", OBSERVATIONS), null);
    assert.equal(companionApiDestination("https://athena-v2.getoblic.com.evil.com", OBSERVATIONS), null);
    assert.equal(companionApiDestination(PRODUCTION_ATHENA_ORIGIN, "//evil.com/api/monitor/companion/observations"), null);
    assert.equal(companionApiDestination(PRODUCTION_ATHENA_ORIGIN, "https://evil.com/api/monitor/companion/observations"), null);
    assert.equal(companionApiDestination(PRODUCTION_ATHENA_ORIGIN, "/api/monitor/companion/../../secret"), null);
    assert.equal(companionApiDestination(PRODUCTION_ATHENA_ORIGIN, "/api/monitor/companion/%2e%2e/%2e%2e/secret"), null);
    assert.equal(companionApiDestination(PRODUCTION_ATHENA_ORIGIN, "/\\api/monitor/companion/observations"), null);
    assert.equal(companionApiDestination(PRODUCTION_ATHENA_ORIGIN, "/api/monitor/jobs"), null);
    const posted = companionApiDestination(PRODUCTION_ATHENA_ORIGIN, `${OBSERVATIONS}?batch=1`);
    assert.equal(new URL(posted!).origin, PRODUCTION_ATHENA_ORIGIN);
  });
});

describe("chrome companion manifest host permissions", () => {
  it("keeps Athena matches and adds only the registered retailer hosts", () => {
    const manifestPath = path.resolve("prototype/monitor/chrome-companion/manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      version: string;
      permissions: string[];
      host_permissions: string[];
      content_scripts: Array<{ matches: string[]; js: string[]; world?: string }>;
    };
    const athena = [...ATHENA_BRIDGE_MATCH_PATTERNS];
    assert.equal(manifest.version, COMPANION_VERSION);
    assert.deepEqual(manifest.host_permissions, [...athena, ...RETAILER_HOST_PERMISSIONS]);
    assert.equal(manifest.content_scripts.length, 2);
    assert.deepEqual(manifest.content_scripts[0]?.matches, athena);
    assert.deepEqual(manifest.content_scripts[1]?.matches, athena);
    assert.deepEqual(manifest.content_scripts[0]?.js, ["bridge.js"]);
    assert.deepEqual(manifest.content_scripts[1]?.js, ["presence.js"]);
    assert.equal(manifest.content_scripts[1]?.world, "MAIN");
    assert.deepEqual(manifest.permissions, ["activeTab", "alarms", "storage", "scripting"]);
    for (const pattern of [...manifest.host_permissions, ...manifest.content_scripts.flatMap((script) => script.matches)]) {
      assert.equal(pattern.includes("*."), false, pattern);
      assert.equal(pattern.startsWith("*"), false, pattern);
      assert.equal(pattern.includes("https://*"), false, pattern);
      assert.equal(pattern.includes("http://*"), false, pattern);
    }
  });
});
