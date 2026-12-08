"use client";

/**
 * Posts to Athena's existing /api/auth/logout route (Supabase signOut + redirect).
 * When Browser Assistant is present, Athena revokes this browser's credential first.
 * A missing Assistant submits the same form immediately.
 */
import { useRef, type FormEvent } from "react";

import { browserAssistantBridgePresent } from "@/lib/monitor/browserAssistantPresence";
import { createCompanionBridgeClient } from "@/lib/monitor/companionBridgeClient";
import { LOGOUT_RELEASE_TIMEOUT_MS, logoutSubmissionPlan } from "@/lib/monitor/companionLogout";

type LogoutCtaProps = {
  label?: string;
};

async function releaseCompanionBeforeLogout(): Promise<void> {
  const client = createCompanionBridgeClient({
    origin: window.location.origin,
    timeoutMs: LOGOUT_RELEASE_TIMEOUT_MS,
    postMessage: (message, origin) => window.postMessage(message, origin),
    addEventListener: (type, listener) => window.addEventListener(type, listener),
    removeEventListener: (type, listener) => window.removeEventListener(type, listener),
    bridgePresent: () => browserAssistantBridgePresent(window),
  });
  try {
    await client.release();
  } catch {
    // Logout continues. A missing confirmation is not a successful disconnect.
  } finally {
    client.dispose();
  }
}

export function LogoutCta({ label = "Log out" }: LogoutCtaProps) {
  const started = useRef(false);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    const bridgePresent = browserAssistantBridgePresent(window);
    if (logoutSubmissionPlan(bridgePresent) === "immediate") return;
    event.preventDefault();
    if (started.current) return;
    started.current = true;
    const form = event.currentTarget;
    void releaseCompanionBeforeLogout().finally(() => {
      form.submit();
    });
  }

  return (
    <form action="/api/auth/logout" method="post" onSubmit={onSubmit}>
      <button
        type="submit"
        className="shrink-0 rounded-xl border border-[var(--athena-border)] px-3 py-2 text-sm font-medium text-white/80 transition hover:bg-white/5 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--athena-orange)]"
      >
        {label}
      </button>
    </form>
  );
}
