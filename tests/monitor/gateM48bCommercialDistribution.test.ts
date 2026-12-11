import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import {
  COMMERCIAL_DIST_DIR,
  COMMERCIAL_ICON_FILES,
  LOADABLE_FILES,
  buildCommercialCandidate,
  buildCompanionTarget,
  commercialAssetChecksums,
  loadableChecksums,
  readCompanionIdentity,
} from "../../prototype/monitor/chrome-companion/build.mjs";
import { COMPANION_VERSION, RETAILER_HOST_PERMISSIONS } from "../../prototype/monitor/chrome-companion/src/commandProtocol";
import { COMPANION_LANGUAGES, companionCopy } from "../../prototype/monitor/chrome-companion/src/copy";

const ROOT = path.resolve(import.meta.dirname, "../..");
const EXTENSION = path.join(ROOT, "prototype/monitor/chrome-companion");
const PRODUCTION_ORIGIN = "https://athena-v2.getoblic.com";

const DEVELOPMENT_SHA256 = {
  "manifest.json": "47c59ac75ecab5e0160ec805250daa228587f88e16afe829ba7ad179b7029644",
  "popup.html": "02629a2da899dfc677278c8ee78df162bca0d0ea62cdf784ef930bf416a9ad4e",
  "popup.css": "d58334e3a0045b2c3a7999592f6efdd50d359af7e18aec7499e0ac918f4eff1b",
  "popup.js": "49090dbc5b67611eb370e8c672b33f9b275184db1dfd27abefb8df06f45df926",
  "background.js": "427cac6ca85db054bc40e6dbc921d8f59cbb63155dd3b1d5be5de7c9da5d3d83",
  "bridge.js": "2f998d2f32efeea8fd9d00e8cf465a83226fa6b6a45f98653ce7306f233d6ccc",
  "content.js": "bb9402b32d53891bc4679d44dc7b38954c8510c586128c56e76407337acb3949",
  "presence.js": "b86c14c5d3e608a54b35f80b11cb27ce5c6c376dd28924ed7ef17da3b99b7a62",
} as const;

function sha256(file: string): string {
  return crypto.createHash("sha256").update(readFileSync(file)).digest("hex");
}

function commercialProbe(): {
  copy: Record<string, string>;
  localhost: string | null;
  loopback: string | null;
  httpsLocal: string | null;
  production: string | null;
  pairLocal: { token: string; athenaOrigin: string } | null;
  pairProduction: { token: string; athenaOrigin: string } | null;
  apiLocal: string | null;
  apiProduction: string | null;
  bridgeLocal: string | null;
  bridgeProduction: string | null;
  patterns: string[];
  injectionOrigins: string[];
  injectionRejected: number;
  tabIds: number[];
  tabsRejected: number;
} {
  const folder = mkdtempSync(path.join(tmpdir(), "athena-commercial-probe-"));
  const file = path.join(folder, "probe.mts");
  const originModule = path.join(EXTENSION, "src/athenaOrigin.ts");
  const protocolModule = path.join(EXTENSION, "src/commandProtocol.ts");
  const copyModule = path.join(EXTENSION, "src/copy.ts");
  writeFileSync(
    file,
    `import { acceptCompanionPairing, approvedAthenaOrigin, bridgePairingTarget, companionApiDestination } from ${JSON.stringify(originModule)};
import { ATHENA_BRIDGE_MATCH_PATTERNS, bridgeInjectionPlan, selectBridgeInjectionTabs } from ${JSON.stringify(protocolModule)};
import { COMPANION_LANGUAGES, companionCopy } from ${JSON.stringify(copyModule)};

const token = "amc_commercial_probe_token";
const production = "https://athena-v2.getoblic.com";
const injection = bridgeInjectionPlan([
  "http://localhost:3000/monitor",
  "http://127.0.0.1:3000/monitor",
  production + "/monitor",
  "https://www.bonoboplanet.com/jeans",
]);
const tabs = selectBridgeInjectionTabs([
  { id: 1, url: "http://localhost:3000/monitor" },
  { id: 2, url: "https://127.0.0.1:3000/monitor" },
  { id: 3, url: production + "/monitor" },
]);
process.stdout.write(JSON.stringify({
  copy: Object.fromEntries(COMPANION_LANGUAGES.map((language) => [language, companionCopy(language).updateHow])),
  localhost: approvedAthenaOrigin("http://localhost:3000/monitor"),
  loopback: approvedAthenaOrigin("http://127.0.0.1:3000/monitor"),
  httpsLocal: approvedAthenaOrigin("https://localhost/monitor"),
  production: approvedAthenaOrigin(production + "/monitor"),
  pairLocal: acceptCompanionPairing({ senderUrl: "http://localhost:3000/monitor", token, athenaOrigin: "http://localhost:3000" }),
  pairProduction: acceptCompanionPairing({ senderUrl: production + "/monitor", token, athenaOrigin: production }),
  apiLocal: companionApiDestination("http://127.0.0.1:3000", "/api/monitor/companion/session"),
  apiProduction: companionApiDestination(production, "/api/monitor/companion/observations"),
  bridgeLocal: bridgePairingTarget("http://localhost:3000/monitor", "http://localhost:3000", true),
  bridgeProduction: bridgePairingTarget(production + "/monitor", production, true),
  patterns: ATHENA_BRIDGE_MATCH_PATTERNS,
  injectionOrigins: injection.origins,
  injectionRejected: injection.rejected,
  tabIds: tabs.targets.map((target) => target.tabId),
  tabsRejected: tabs.rejected,
}));
`,
  );
  const result = spawnSync(process.execPath, ["--import", "tsx", file], {
    cwd: ROOT,
    env: { ...process.env, COMPANION_DISTRIBUTION: "commercial" },
    encoding: "utf8",
  });
  rmSync(folder, { recursive: true, force: true });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as ReturnType<typeof commercialProbe>;
}

describe("commercial extension distribution", () => {
  it("keeps the accepted unpacked development bundles unchanged", () => {
    for (const [name, checksum] of Object.entries(DEVELOPMENT_SHA256)) {
      assert.equal(sha256(path.join(EXTENSION, name)), checksum, name);
    }
    assert.match(companionCopy("en").updateHow, /chrome:\/\/extensions/);
    assert.match(readFileSync(path.join(EXTENSION, "src/content.ts"), "utf8"), /extract-current/);
    assert.match(readFileSync(path.join(EXTENSION, "src/content.ts"), "utf8"), /collect-sample/);
    assert.equal(readFileSync(path.join(EXTENSION, "manifest.json"), "utf8").includes('"activeTab"'), true);
  });

  it("refuses development origins when the commercial distribution flag is set", () => {
    const probe = commercialProbe();
    assert.equal(probe.localhost, null);
    assert.equal(probe.loopback, null);
    assert.equal(probe.httpsLocal, null);
    assert.equal(probe.production, PRODUCTION_ORIGIN);
    assert.equal(probe.pairLocal, null);
    assert.deepEqual(probe.pairProduction, { token: "amc_commercial_probe_token", athenaOrigin: PRODUCTION_ORIGIN });
    assert.equal(probe.apiLocal, null);
    assert.equal(probe.apiProduction, `${PRODUCTION_ORIGIN}/api/monitor/companion/observations`);
    assert.equal(probe.bridgeLocal, null);
    assert.equal(probe.bridgeProduction, PRODUCTION_ORIGIN);
    assert.deepEqual(probe.patterns, [`${PRODUCTION_ORIGIN}/*`]);
    assert.deepEqual(probe.injectionOrigins, [PRODUCTION_ORIGIN]);
    assert.equal(probe.injectionRejected, 3);
    assert.deepEqual(probe.tabIds, [3]);
    assert.equal(probe.tabsRejected, 2);
    assert.deepEqual([...COMPANION_LANGUAGES], ["en", "fr", "es", "it", "de", "pt"]);
    for (const language of COMPANION_LANGUAGES) {
      const text = probe.copy[language] ?? "";
      assert.equal(text.length > 0, true, language);
      assert.equal(text.includes("chrome://extensions"), false, language);
      assert.match(text, /Chrome Web Store/, language);
      assert.equal(text.includes("http://"), false, language);
      assert.equal(text.includes("https://"), false, language);
    }
  });

  it("publishes a reproducible commercial candidate without development access", { timeout: 180_000 }, async () => {
    const identity = readCompanionIdentity();
    assert.equal(identity.version, "0.4.2");
    assert.equal(identity.protocol, 1);
    assert.equal(COMPANION_VERSION, identity.version);

    const published = await buildCommercialCandidate();
    assert.equal(published.outdir, COMMERCIAL_DIST_DIR);
    const fresh = mkdtempSync(path.join(tmpdir(), "athena-commercial-check-"));
    try {
      await buildCompanionTarget({ target: "commercial", outdir: fresh });
      assert.deepEqual(loadableChecksums(fresh), published.checksums);
      assert.deepEqual(commercialAssetChecksums(fresh), commercialAssetChecksums(COMMERCIAL_DIST_DIR));
    } finally {
      rmSync(fresh, { recursive: true, force: true });
    }

    assert.deepEqual(readdirSync(COMMERCIAL_DIST_DIR).sort(), [...LOADABLE_FILES, "icons"].sort());
    assert.deepEqual(readdirSync(path.join(COMMERCIAL_DIST_DIR, "icons")).sort(), COMMERCIAL_ICON_FILES.map((name) => path.basename(name)).sort());
    const manifest = JSON.parse(readFileSync(path.join(COMMERCIAL_DIST_DIR, "manifest.json"), "utf8")) as {
      version: string;
      icons?: Record<string, string>;
      action?: { default_icon?: Record<string, string> };
      permissions: string[];
      host_permissions: string[];
      content_scripts: Array<{ matches: string[]; js: string[]; world?: string }>;
      content_security_policy?: unknown;
      externally_connectable?: unknown;
      update_url?: unknown;
    };
    assert.deepEqual(manifest.icons, {
      "16": "icons/icon-16.png",
      "32": "icons/icon-32.png",
      "48": "icons/icon-48.png",
      "128": "icons/icon-128.png",
    });
    assert.deepEqual(manifest.action?.default_icon, {
      "16": "icons/icon-16.png",
      "32": "icons/icon-32.png",
      "48": "icons/icon-48.png",
    });
    for (const [size, name] of Object.entries(manifest.icons ?? {})) {
      const bytes = readFileSync(path.join(COMMERCIAL_DIST_DIR, name));
      assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", name);
      assert.equal(bytes.readUInt32BE(16), Number(size), name);
      assert.equal(bytes.readUInt32BE(20), Number(size), name);
    }
    assert.equal(manifest.version, "0.4.2");
    assert.deepEqual(manifest.permissions, ["alarms", "storage", "scripting"]);
    assert.deepEqual(manifest.host_permissions, [`${PRODUCTION_ORIGIN}/*`, ...RETAILER_HOST_PERMISSIONS]);
    assert.equal(RETAILER_HOST_PERMISSIONS.length, 6);
    assert.deepEqual(manifest.content_scripts[0]?.matches, [`${PRODUCTION_ORIGIN}/*`]);
    assert.deepEqual(manifest.content_scripts[1]?.matches, [`${PRODUCTION_ORIGIN}/*`]);
    assert.deepEqual(manifest.content_scripts[0]?.js, ["bridge.js"]);
    assert.deepEqual(manifest.content_scripts[1]?.js, ["presence.js"]);
    assert.equal(manifest.content_scripts[1]?.world, "MAIN");
    assert.equal(manifest.content_security_policy, undefined);
    assert.equal(manifest.externally_connectable, undefined);
    assert.equal(manifest.update_url, undefined);
    for (const pattern of manifest.host_permissions) {
      assert.equal(pattern.includes("*."), false, pattern);
      assert.equal(pattern.includes("https://*"), false, pattern);
      assert.equal(pattern.includes("http://"), false, pattern);
    }

    const popupHtml = readFileSync(path.join(COMMERCIAL_DIST_DIR, "popup.html"), "utf8");
    assert.match(popupHtml, /<title>Athena Browser Assistant<\/title>/);
    assert.equal(popupHtml.includes("Athena Intelligence Companion"), false);

    const bundled = LOADABLE_FILES.map((name) => readFileSync(path.join(COMMERCIAL_DIST_DIR, name), "utf8")).join("\n");
    for (const forbidden of [
      "localhost",
      "127.0.0.1",
      "chrome://extensions",
      "extract-current",
      "collect-sample",
      "monitorCompanion",
      "activeTab",
      "all_urls",
      "<all_urls>",
      "webRequest",
      "unsafe-eval",
    ]) {
      assert.equal(bundled.includes(forbidden), false, forbidden);
    }
    assert.equal(/\beval\s*\(/.test(bundled), false);
    assert.equal(/new Function\s*\(/.test(bundled), false);
    assert.equal(/<script[^>]+src=["']https?:/.test(bundled), false);
    assert.equal(/-----BEGIN |service_role|SUPABASE_|sk_live_|amc_[A-Za-z0-9]{12,}/.test(bundled), false);
    assert.equal(bundled.includes("process.env"), false);

    const background = readFileSync(path.join(COMMERCIAL_DIST_DIR, "background.js"), "utf8");
    const bridge = readFileSync(path.join(COMMERCIAL_DIST_DIR, "bridge.js"), "utf8");
    const content = readFileSync(path.join(COMMERCIAL_DIST_DIR, "content.js"), "utf8");
    const popup = readFileSync(path.join(COMMERCIAL_DIST_DIR, "popup.js"), "utf8");
    for (const file of [background, bridge]) {
      assert.match(file, /lib\/monitor\/companionCommandProtocol\.ts/);
      assert.match(file, /COMPANION_PROTOCOL_VERSION = 1/);
    }
    assert.match(background, /COMPANION_VERSION = "0\.4\.2"/);
    const frozenZip = path.join(EXTENSION, "dist/athena-browser-assistant-0.4.1-commercial.zip");
    assert.equal(sha256(frozenZip), "0ef368932f7e16eed70c8cc994a74840bea7379042caef83128ed0c0698bdcbc");
    const frozenManifest = spawnSync("unzip", ["-p", frozenZip, "manifest.json"], { encoding: "utf8" });
    assert.equal(frozenManifest.status, 0, frozenManifest.stderr);
    assert.match(frozenManifest.stdout, /"version": "0\.4\.1"/);
    assert.equal(frozenManifest.stdout.includes('"version": "0.4.2"'), false);
    assert.equal(frozenManifest.stdout.includes('"key"'), false);
    assert.match(background, /authorizeCollection/);
    assert.match(background, /cancel-assigned/);
    assert.match(background, /continue-assigned/);
    assert.match(background, /collect-assigned/);
    assert.match(background, /athena-companion-supervision/);
    assert.match(background, /CREDENTIAL_REVOKED/);
    assert.match(content, /collect-assigned/);
    assert.match(content, /\/api\/monitor\/companion\/session/);
    assert.match(popup, /popup-collection/);
    assert.match(popup, /popup-discover/);
    assert.equal(popup.includes("executeScript"), false);
    for (const language of COMPANION_LANGUAGES) {
      assert.equal(popup.includes(companionCopy(language).name), true, language);
    }
    assert.match(popup, /Chrome Web Store/);
    const packagedBytes = LOADABLE_FILES.reduce((total, name) => total + statSync(path.join(COMMERCIAL_DIST_DIR, name)).size, 0);
    assert.equal(packagedBytes > 0, true);
    assert.equal(readdirSync(path.join(EXTENSION, "dist")).includes("commercial"), true);
    assert.equal(readdirSync(path.join(EXTENSION, "dist", "commercial"), { recursive: true }).some((name) => String(name).endsWith(".zip")), false);
  });
});
