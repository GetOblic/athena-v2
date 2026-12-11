"use client";

import { monitorPrimaryClass, monitorSecondaryClass, monitorTertiaryClass } from "@/components/monitor/monitorInteraction";
import type { BrowserAssistantState } from "@/lib/monitor/browserAssistant";
import { BROWSER_ASSISTANT_DISTRIBUTION_URL, publishedDistributionUrl } from "@/lib/monitor/browserAssistantDistribution";

type AssistantCopy = {
  title: string;
  checking: string;
  notDetectedTitle: string;
  notDetectedBody: string;
  install: string;
  listingUnavailableTitle: string;
  listingUnavailableBody: string;
  installedTitle: string;
  installedBody: string;
  activate: string;
  verifying: string;
  connectedTitle: string;
  connectedBody: string;
  disconnect: string;
  expiredTitle: string;
  expiredBody: string;
  reconnect: string;
  mismatchTitle: string;
  mismatchBody: string;
  renewalTitle: string;
  renewalBody: string;
  updateTitle: string;
  update: string;
  retailerTitle: string;
  retailerBody: string;
  unsupportedTitle: string;
  unsupportedBody: string;
  unavailableTitle: string;
  unavailableBody: string;
  reload: string;
  collectionProtected: string;
};

export function BrowserAssistant({
  copy,
  state,
  collectionProtected,
  onActivate,
  onDisconnect,
  onReload,
  required = true,
}: {
  copy: AssistantCopy;
  state: BrowserAssistantState;
  collectionProtected: boolean;
  onActivate: () => void;
  onDisconnect: () => void;
  onReload: () => void;
  /** Server-only work does not surface an assistant failure. */
  required?: boolean;
}) {
  if (!required && state !== "connected") return null;
  const listing = publishedDistributionUrl(BROWSER_ASSISTANT_DISTRIBUTION_URL);
  const busy = state === "checking" || state === "verifying";
  const connected = state === "connected";

  return (
    <section
      data-browser-assistant
      data-assistant-state={state}
      aria-live="polite"
      className={`mb-4 min-w-0 rounded-[24px] border border-white/10 bg-[var(--athena-card)] ${connected ? "px-4 py-3" : "p-4"}`}
    >
      {connected ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <span className="inline-flex h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-400" data-assistant-connected />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-emerald-200">{copy.connectedTitle}</p>
              <p className="text-sm text-white/70">{copy.connectedBody}</p>
            </div>
          </div>
          <button type="button" className={monitorTertiaryClass} data-assistant-disconnect onClick={onDisconnect}>
            {copy.disconnect}
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white">{heading(copy, state, listing != null)}</p>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-white/65">{body(copy, state, listing != null)}</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">{actions(copy, state, listing, busy, onActivate, onReload)}</div>
        </div>
      )}
      {collectionProtected ? <p className="mt-3 text-sm leading-6 text-amber-50">{copy.collectionProtected}</p> : null}
    </section>
  );
}

function heading(copy: AssistantCopy, state: BrowserAssistantState, listingReady: boolean): string {
  if (state === "checking") return copy.checking;
  if (state === "verifying") return copy.verifying;
  if (state === "not_detected") return listingReady ? copy.notDetectedTitle : copy.listingUnavailableTitle;
  if (state === "activation_required") return copy.installedTitle;
  if (state === "expired_or_revoked") return copy.expiredTitle;
  if (state === "different_account") return copy.mismatchTitle;
  if (state === "connection_renewal") return copy.renewalTitle;
  if (state === "update_required") return copy.updateTitle;
  if (state === "retailer_access_missing") return copy.retailerTitle;
  if (state === "unsupported_browser") return copy.unsupportedTitle;
  return copy.unavailableTitle;
}

function body(copy: AssistantCopy, state: BrowserAssistantState, listingReady: boolean): string {
  if (state === "checking" || state === "verifying") return "";
  if (state === "not_detected") return listingReady ? copy.notDetectedBody : copy.listingUnavailableBody;
  if (state === "activation_required") return copy.installedBody;
  if (state === "expired_or_revoked") return copy.expiredBody;
  if (state === "different_account") return copy.mismatchBody;
  if (state === "connection_renewal") return copy.renewalBody;
  if (state === "update_required") return listingReady ? "" : copy.listingUnavailableBody;
  if (state === "retailer_access_missing") return copy.retailerBody;
  if (state === "unsupported_browser") return copy.unsupportedBody;
  return copy.unavailableBody;
}

function actions(
  copy: AssistantCopy,
  state: BrowserAssistantState,
  listing: string | null,
  busy: boolean,
  onActivate: () => void,
  onReload: () => void,
) {
  if (busy) return null;
  if (state === "not_detected" || state === "update_required") {
    if (!listing) return null;
    const label = state === "update_required" ? copy.update : copy.install;
    return (
      <a className={monitorPrimaryClass} data-assistant-install href={listing} target="_blank" rel="noreferrer">
        {label}
      </a>
    );
  }
  if (state === "activation_required" || state === "expired_or_revoked" || state === "different_account" || state === "connection_renewal") {
    const label = state === "activation_required" ? copy.activate : copy.reconnect;
    return (
      <button type="button" className={monitorPrimaryClass} data-assistant-activate onClick={onActivate}>
        {label}
      </button>
    );
  }
  if (state === "temporarily_unavailable" || state === "retailer_access_missing") {
    return (
      <button type="button" className={monitorSecondaryClass} data-assistant-reload onClick={onReload}>
        {copy.reload}
      </button>
    );
  }
  return null;
}
