import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";

import { BrowserAssistant } from "../../components/monitor/BrowserAssistant";
import { BROWSER_ASSISTANT_DISTRIBUTION_URL, publishedDistributionUrl } from "../../lib/monitor/browserAssistantDistribution";
import {
  monitorCopyDe,
  monitorCopyEn,
  monitorCopyEs,
  monitorCopyFr,
  monitorCopyIt,
  monitorCopyPt,
} from "../../lib/tenantI18n/monitorCopy";

const STORE_URL = "https://chromewebstore.google.com/detail/iddklmkangpkoodmhmkhkeogimaahnoc";
const COPIES = [monitorCopyEn, monitorCopyFr, monitorCopyEs, monitorCopyIt, monitorCopyDe, monitorCopyPt];
const OBSOLETE_INSTALLATION = /chrome:\/\/extensions|load unpacked|developer mode|mode développeur|modo de desarrollador|entwicklermodus|unpacked extension|\.zip\b/i;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function render(copy: (typeof COPIES)[number]["assistant"], state: "not_detected" | "activation_required" | "connected"): string {
  return renderToStaticMarkup(
    createElement(BrowserAssistant, {
      copy,
      state,
      collectionProtected: false,
      onActivate: () => undefined,
      onDisconnect: () => undefined,
      onReload: () => undefined,
    }),
  ).replace(/&#x27;/g, "'");
}

describe("official Chrome Web Store onboarding", () => {
  it("uses the published unlisted listing and rejects an unsafe URL", () => {
    assert.equal(BROWSER_ASSISTANT_DISTRIBUTION_URL, STORE_URL);
    assert.equal(publishedDistributionUrl(STORE_URL), STORE_URL);
    assert.equal(publishedDistributionUrl(""), null);
    assert.equal(publishedDistributionUrl("http://chromewebstore.google.com/detail/iddklmkangpkoodmhmkhkeogimaahnoc"), null);
    assert.equal(publishedDistributionUrl("https://user:secret@chromewebstore.google.com/detail/iddklmkangpkoodmhmkhkeogimaahnoc"), null);
  });

  it("keeps the three customer states in all six languages", () => {
    const labels = new Set<string>();
    for (const copy of COPIES) {
      assert.equal(OBSOLETE_INSTALLATION.test(Object.values(copy.assistant).join(" ")), false);
      labels.add(copy.assistant.install);

      const missing = render(copy.assistant, "not_detected");
      assert.match(missing, /data-assistant-state="not_detected"/);
      assert.match(missing, new RegExp(`>${copy.assistant.install}<`));
      assert.match(missing, /data-assistant-install/);
      assert.match(missing, /target="_blank"/);
      assert.match(missing, /rel="noreferrer"/);
      assert.match(missing, /bg-\[#ff6600\]/);
      assert.match(missing, new RegExp(`href="${escapeRegExp(STORE_URL)}"`));
      assert.equal(missing.includes("data-assistant-activate"), false);
      assert.equal(missing.includes("chrome://extensions"), false);

      const installed = render(copy.assistant, "activation_required");
      assert.match(installed, /data-assistant-state="activation_required"/);
      assert.match(installed, /data-assistant-activate/);
      assert.match(installed, new RegExp(`>${copy.assistant.activate}<`));
      assert.equal(installed.includes("data-assistant-install"), false);
      assert.equal(installed.includes(STORE_URL), false);

      const connected = render(copy.assistant, "connected");
      assert.match(connected, /data-assistant-state="connected"/);
      assert.match(connected, /data-assistant-connected/);
      assert.match(connected, /bg-emerald-400/);
      assert.match(connected, /data-assistant-disconnect/);
      assert.match(connected, new RegExp(`>${copy.assistant.disconnect}<`));
      assert.equal(connected.includes("data-assistant-install"), false);
      assert.equal(connected.includes("data-assistant-activate"), false);
    }
    assert.equal(labels.size, COPIES.length);
  });

  it("leaves installation detection and developer instructions unchanged", () => {
    const hook = readFileSync("components/monitor/useBrowserAssistant.ts", "utf8");
    const assistant = readFileSync("components/monitor/BrowserAssistant.tsx", "utf8");
    const background = readFileSync("prototype/monitor/chrome-companion/src/background.ts", "utf8");
    const readme = readFileSync("prototype/monitor/chrome-companion/README.md", "utf8");
    assert.match(hook, /onBridgeReady:/);
    assert.match(hook, /visibilitychange/);
    assert.match(hook, /addEventListener\("focus"/);
    assert.equal(hook.includes("setInterval"), false);
    assert.match(assistant, /target="_blank"/);
    assert.match(assistant, /data-assistant-activate/);
    assert.match(assistant, /data-assistant-disconnect/);
    assert.match(background, /runtime\.onInstalled\.addListener/);
    assert.match(background, /injectApprovedAthenaBridges/);
    assert.match(readme, /Developer mode/);
    assert.match(readme, /Load unpacked/);
    assert.equal(OBSOLETE_INSTALLATION.test(assistant), false);
  });
});
