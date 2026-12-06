/**
 * Holds the companion credential and calls Athena.
 * The retailer page never receives the token. Organization id is not sent.
 * Pairing and observation payloads go only to an approved Athena origin.
 */

import { acceptCompanionPairing, approvedAthenaOrigin, companionApiDestination } from "./athenaOrigin";
import { acceptedCompanionLanguage } from "./copy";
import { LANGUAGE_KEY } from "./model";

const STORAGE_KEY = "athenaCompanionCredential";

type StoredCredential = {
  token: string;
  athenaOrigin: string;
};

type ChromeMessage = {
  type?: string;
  token?: string;
  athenaOrigin?: string;
  language?: unknown;
  path?: string;
  method?: string;
  body?: unknown;
};

type MessageSender = { tab?: { url?: string }; url?: string };

function chromeApi(): {
  runtime: {
    onMessage: {
      addListener: (
        listener: (message: ChromeMessage, sender: MessageSender, sendResponse: (response: unknown) => void) => boolean | void,
      ) => void;
    };
  };
  storage: {
    local: {
      get: (keys: string) => Promise<Record<string, unknown>>;
      set: (items: Record<string, unknown>) => Promise<void>;
      remove: (keys: string) => Promise<void>;
    };
  };
} {
  return (globalThis as unknown as { chrome: ReturnType<typeof chromeApi> }).chrome;
}

function senderUrl(sender: MessageSender): string {
  return sender.tab?.url ?? sender.url ?? "";
}

async function readLanguage(): Promise<string | null> {
  const stored = await chromeApi().storage.local.get(LANGUAGE_KEY);
  return acceptedCompanionLanguage(stored[LANGUAGE_KEY]);
}

async function rememberLanguage(value: unknown): Promise<void> {
  const language = acceptedCompanionLanguage(value);
  if (!language) return;
  await chromeApi().storage.local.set({ [LANGUAGE_KEY]: language });
}

async function readCredential(): Promise<StoredCredential | null> {
  const stored = await chromeApi().storage.local.get(STORAGE_KEY);
  const value = stored[STORAGE_KEY];
  if (!value || typeof value !== "object") return null;
  const record = value as Partial<StoredCredential>;
  if (typeof record.token !== "string" || typeof record.athenaOrigin !== "string") return null;
  const origin = approvedAthenaOrigin(record.athenaOrigin);
  if (!origin) return null;
  return { token: record.token, athenaOrigin: origin };
}

async function callAthena(message: ChromeMessage): Promise<unknown> {
  const credential = await readCredential();
  if (!credential) return { ok: false, error: { code: "CREDENTIAL_REQUIRED" } };
  const path = typeof message.path === "string" ? message.path : "";
  const destination = companionApiDestination(credential.athenaOrigin, path);
  if (!destination) return { ok: false, error: { code: "INVALID_REQUEST" } };
  const method = message.method === "POST" ? "POST" : "GET";
  const response = await fetch(destination, {
    method,
    headers: {
      Authorization: `Bearer ${credential.token}`,
      ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
    },
    body: method === "POST" ? JSON.stringify(message.body ?? {}) : undefined,
  });
  return response.json();
}

chromeApi().runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "pair") {
    const paired = acceptCompanionPairing({
      senderUrl: senderUrl(sender),
      token: message.token,
      athenaOrigin: message.athenaOrigin,
    });
    if (!paired) {
      sendResponse({ ok: false });
      return false;
    }
    void Promise.all([
      chromeApi().storage.local.set({ [STORAGE_KEY]: paired }),
      rememberLanguage(message.language),
    ]).then(() => {
      sendResponse({ ok: true, connected: true });
    });
    return true;
  }
  if (message?.type === "revoke-local") {
    void chromeApi().storage.local.remove(STORAGE_KEY).then(() => sendResponse({ ok: true, connected: false }));
    return true;
  }
  if (message?.type === "connection-status") {
    void rememberLanguage(message.language).then(() => Promise.all([readCredential(), readLanguage()])).then(([credential, language]) => {
      sendResponse({
        ok: true,
        connected: credential != null,
        athenaOrigin: credential?.athenaOrigin ?? null,
        language,
      });
    });
    return true;
  }
  if (message?.type === "companion-api") {
    void callAthena(message).then(sendResponse);
    return true;
  }
  return false;
});

export {};
