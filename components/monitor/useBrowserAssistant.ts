"use client";

import { useEffect, useRef, useState } from "react";

import {
  activationCleanup,
  beginActivation,
  companionLinkFor,
  disconnectPlan,
  failedPairCleanup,
  supportedChromeEnvironment,
  type AssistantProbe,
  type AssistantReport,
  type BrowserAssistantState,
} from "@/lib/monitor/browserAssistant";
import { assistantStateAfterProbe } from "@/lib/monitor/browserAssistantRelevance";
import { browserAssistantBridgePresent } from "@/lib/monitor/browserAssistantPresence";
import { createCompanionBridgeClient, type CompanionBridgeClient } from "@/lib/monitor/companionBridgeClient";
import type { CompanionLinkState } from "@/lib/monitor/monitorWorkflowGuide";

const LANGUAGES = new Set(["en", "fr", "es", "it", "de", "pt"]);
const FOCUS_GAP_MS = 1500;

type BindingName = "bound" | "mismatch" | "unentitled" | "expired" | "revoked" | "unavailable" | "unverified" | "absent";

function bindingOf(probe: AssistantProbe): BindingName {
  if (probe.kind !== "status") return "unavailable";
  if (probe.report.connectionState === "expired") return "expired";
  if (probe.report.connectionState === "revoked" || probe.report.connectionState === "rejected") return "revoked";
  if (probe.report.workspaceBinding === "bound") return "bound";
  if (probe.report.workspaceBinding === "mismatch") return "mismatch";
  if (probe.report.workspaceBinding === "unentitled") return "unentitled";
  if (probe.report.workspaceBinding === "unavailable") return "unavailable";
  if (!probe.report.credentialPresent || probe.report.connectionState === "absent") return "absent";
  return "unverified";
}

async function confirmServerRevoke(credentialId: string): Promise<boolean> {
  try {
    const response = await fetch("/api/monitor/companion/credentials/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ credentialId }),
    });
    if (!response.ok) return false;
    const payload = (await response.json()) as { ok?: boolean; revoked?: boolean };
    return payload.ok === true && payload.revoked === true;
  } catch {
    return false;
  }
}

export function useBrowserAssistant(locale: string): {
  state: BrowserAssistantState;
  link: CompanionLinkState;
  connected: boolean;
  collectionProtected: boolean;
  activate: () => Promise<void>;
  disconnect: () => Promise<void>;
  discover: (sourceId: string) => Promise<{ ok: boolean; errorCode: string | null; synchronized: boolean; categoryCount: number; opened: boolean }>;
  prepareCollection: () => Promise<AssistantReport | null>;
  startCollection: () => Promise<{ ok: boolean; errorCode: string | null }>;
  resumeCollection: () => Promise<{ ok: boolean; errorCode: string | null }>;
  cancelCollection: () => Promise<{ ok: boolean; errorCode: string | null }>;
  focusRetailer: () => Promise<{ ok: boolean; errorCode: string | null }>;
  refresh: () => Promise<void>;
  reload: () => void;
} {
  const [state, setState] = useState<BrowserAssistantState>("checking");
  const stateRef = useRef<BrowserAssistantState>("checking");
  function publish(next: BrowserAssistantState): void {
    stateRef.current = next;
    setState(next);
  }
  const [collectionProtected, setCollectionProtected] = useState(false);
  const clientRef = useRef<CompanionBridgeClient | null>(null);
  const activationRef = useRef(false);
  const credentialRef = useRef<string | null>(null);
  const lastProbeRef = useRef(0);
  const refreshRef = useRef<() => Promise<void>>(async () => undefined);
  const localeRef = useRef(locale);
  localeRef.current = locale;

  function apply(probe: AssistantProbe, browserSupported: boolean): void {
    if (probe.kind === "status") {
      if (probe.report.credentialId) credentialRef.current = probe.report.credentialId;
      setCollectionProtected(probe.report.activeCollection);
    }
    publish(
      assistantStateAfterProbe({
        browserSupported,
        phase: "ready",
        probe,
        prior: stateRef.current,
        bridgePresent: browserAssistantBridgePresent(typeof window === "undefined" ? {} : window),
      }),
    );
  }

  useEffect(() => {
    const browserSupported = supportedChromeEnvironment(window.navigator.userAgent);
    if (!browserSupported) {
      publish("unsupported_browser");
      return;
    }
    let disposed = false;
    const client = createCompanionBridgeClient({
      origin: window.location.origin,
      postMessage: (message, origin) => window.postMessage(message, origin),
      addEventListener: (type, listener) => window.addEventListener(type, listener),
      removeEventListener: (type, listener) => window.removeEventListener(type, listener),
      bridgePresent: () => browserAssistantBridgePresent(window),
      onBridgeReady: () => {
        if (!activationRef.current) void refresh();
      },
    });
    clientRef.current = client;

    async function refresh(): Promise<void> {
      if (disposed || activationRef.current || !clientRef.current) return;
      const probe = await clientRef.current.probe({ checkConnection: true });
      if (disposed || activationRef.current) return;
      apply(probe, true);
    }

    const onVisible = () => {
      if (document.visibilityState === "hidden") return;
      const now = Date.now();
      if (now - lastProbeRef.current < FOCUS_GAP_MS) return;
      lastProbeRef.current = now;
      void refresh();
    };

    lastProbeRef.current = Date.now();
    refreshRef.current = refresh;
    void refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      disposed = true;
      client.dispose();
      clientRef.current = null;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);

  async function activate(): Promise<void> {
    if (beginActivation(activationRef.current) === "ignore") return;
    const client = clientRef.current;
    if (!client || state === "unsupported_browser") return;
    activationRef.current = true;
    publish("verifying");
    setCollectionProtected(false);
    let issuedId: string | null = null;
    try {
      const availability = await client.probe({ checkConnection: false });
      if (availability.kind === "legacy" || availability.kind === "incompatible") {
        publish("update_required");
        return;
      }
      if (availability.kind === "no_signal") {
        publish("not_detected");
        return;
      }
      if (availability.kind !== "status") {
        publish("temporarily_unavailable");
        return;
      }
      if (availability.kind === "status" && availability.report.activeCollection) {
        setCollectionProtected(true);
        apply(availability, true);
        return;
      }
      if (availability.kind === "status" && availability.report.workspaceBinding === "bound" && !availability.report.retailerMissing) {
        apply(availability, true);
        return;
      }
      const response = await fetch("/api/monitor/companion/credentials", { method: "POST", cache: "no-store" });
      const payload = (await response.json()) as { ok?: boolean; token?: unknown; credentialId?: unknown };
      if (!response.ok || payload.ok !== true || typeof payload.token !== "string") {
        publish("temporarily_unavailable");
        return;
      }
      issuedId = typeof payload.credentialId === "string" ? payload.credentialId : null;
      const language = LANGUAGES.has(localeRef.current) ? localeRef.current : null;
      const paired = await client.pair(payload.token, language, true);
      if (!paired.ok) {
        const cleanup = failedPairCleanup(issuedId != null);
        if (cleanup.revokeIssued && issuedId) await confirmServerRevoke(issuedId);
        if (paired.errorCode === "PROTOCOL_UNSUPPORTED") {
          publish("update_required");
          return;
        }
        const again = await client.probe({ checkConnection: true });
        if (again.kind === "status") {
          if (paired.errorCode === "COLLECTION_ACTIVE" || again.report.activeCollection) setCollectionProtected(true);
          apply(again, true);
          return;
        }
        if (paired.errorCode === "COLLECTION_ACTIVE") setCollectionProtected(true);
        publish("temporarily_unavailable");
        return;
      }
      const verified = await client.probe({ checkConnection: true });
      const cleanup = activationCleanup({
        issued: issuedId != null,
        pairStored: true,
        binding: bindingOf(verified),
      });
      if (cleanup.revokeIssued && issuedId) {
        const confirmed = await confirmServerRevoke(issuedId);
        if (confirmed && cleanup.forgetLocal && paired.pairingGeneration) {
          await client.revoke({ pairingGeneration: paired.pairingGeneration });
        }
      } else if (cleanup.forgetLocal && paired.pairingGeneration) {
        await client.revoke({ pairingGeneration: paired.pairingGeneration });
      }
      if (!cleanup.connected) credentialRef.current = null;
      if (verified.kind === "status" && verified.report.activeCollection && !cleanup.connected) setCollectionProtected(true);
      apply(verified, true);
      if (!cleanup.connected && verified.kind === "status" && bindingOf(verified) === "unavailable") {
        publish("temporarily_unavailable");
      }
    } catch {
      if (issuedId) await confirmServerRevoke(issuedId);
      publish("temporarily_unavailable");
    } finally {
      activationRef.current = false;
    }
  }

  async function disconnect(): Promise<void> {
    const client = clientRef.current;
    if (!client || activationRef.current) return;
    const probe = await client.probe({ checkConnection: true });
    if (probe.kind !== "status") {
      publish("temporarily_unavailable");
      return;
    }
    const plan = disconnectPlan({
      rememberedId: credentialRef.current,
      reportedId: probe.report.credentialId,
      activeCollection: probe.report.activeCollection,
      workspaceBinding: probe.report.workspaceBinding,
    });
    if (plan.action === "blocked") {
      setCollectionProtected(true);
      apply(probe, true);
      return;
    }
    if (plan.action !== "revoke-server") {
      apply(probe, true);
      return;
    }
    const released = await client.release();
    if (!released.revoked || !released.localRemoved) {
      const again = await client.probe({ checkConnection: true });
      if (again.kind === "status") apply(again, true);
      else publish("temporarily_unavailable");
      return;
    }
    credentialRef.current = null;
    setCollectionProtected(false);
    publish("activation_required");
  }

  async function prepareCollection(): Promise<AssistantReport | null> {
    const client = clientRef.current;
    if (!client) return null;
    const probe = await client.probe({ checkConnection: true });
    if (probe.kind !== "status") return null;
    apply(probe, true);
    return probe.report;
  }

  async function commandResult(run: (client: CompanionBridgeClient) => Promise<{ ok: boolean; errorCode: string | null }>) {
    const client = clientRef.current;
    if (!client) return { ok: false, errorCode: "UNAVAILABLE" };
    return run(client);
  }

  async function discover(sourceId: string) {
    const client = clientRef.current;
    if (!client) return { ok: false, errorCode: "UNAVAILABLE", synchronized: false, categoryCount: 0, opened: false };
    const result = await client.discover(sourceId);
    return {
      ok: result.ok,
      errorCode: result.errorCode,
      synchronized: result.synchronized,
      categoryCount: result.categoryCount,
      opened: result.opened === true,
    };
  }

  return {
    state,
    link: companionLinkFor(state),
    connected: state === "connected",
    collectionProtected,
    activate,
    disconnect,
    discover,
    prepareCollection,
    startCollection: () => commandResult((client) => client.collect()),
    resumeCollection: () => commandResult((client) => client.continueCollection()),
    cancelCollection: () => commandResult((client) => client.cancelCollection()),
    focusRetailer: () => commandResult((client) => client.focusRetailer()),
    refresh: () => refreshRef.current(),
    reload: () => window.location.reload(),
  };
}
