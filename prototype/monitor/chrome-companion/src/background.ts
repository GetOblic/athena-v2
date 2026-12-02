/**
 * Holds the companion credential and calls Athena.
 * The retailer page never receives the token. Organization id is not sent.
 */

const STORAGE_KEY = "athenaCompanionCredential";

type StoredCredential = {
  token: string;
  athenaOrigin: string;
};

type ChromeMessage = {
  type?: string;
  token?: string;
  athenaOrigin?: string;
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

function athenaOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") return null;
    return url.origin;
  } catch {
    return null;
  }
}

function senderIsAthena(sender: MessageSender): boolean {
  const raw = sender.tab?.url ?? sender.url ?? "";
  return athenaOrigin(raw) != null;
}

async function readCredential(): Promise<StoredCredential | null> {
  const stored = await chromeApi().storage.local.get(STORAGE_KEY);
  const value = stored[STORAGE_KEY];
  if (!value || typeof value !== "object") return null;
  const record = value as Partial<StoredCredential>;
  if (typeof record.token !== "string" || typeof record.athenaOrigin !== "string") return null;
  if (!athenaOrigin(record.athenaOrigin)) return null;
  return { token: record.token, athenaOrigin: record.athenaOrigin };
}

async function callAthena(message: ChromeMessage): Promise<unknown> {
  const credential = await readCredential();
  if (!credential) return { ok: false, error: { code: "CREDENTIAL_REQUIRED" } };
  const path = typeof message.path === "string" && message.path.startsWith("/api/monitor/companion/") ? message.path : "";
  if (!path) return { ok: false, error: { code: "INVALID_REQUEST" } };
  const method = message.method === "POST" ? "POST" : "GET";
  const response = await fetch(`${credential.athenaOrigin}${path}`, {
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
    if (!senderIsAthena(sender)) {
      sendResponse({ ok: false });
      return false;
    }
    const origin = typeof message.athenaOrigin === "string" ? athenaOrigin(message.athenaOrigin) : null;
    if (!origin || typeof message.token !== "string" || !message.token.startsWith("amc_")) {
      sendResponse({ ok: false });
      return false;
    }
    void chromeApi().storage.local.set({ [STORAGE_KEY]: { token: message.token, athenaOrigin: origin } }).then(() => {
      sendResponse({ ok: true, connected: true });
    });
    return true;
  }
  if (message?.type === "revoke-local") {
    void chromeApi().storage.local.remove(STORAGE_KEY).then(() => sendResponse({ ok: true, connected: false }));
    return true;
  }
  if (message?.type === "connection-status") {
    void readCredential().then((credential) => sendResponse({ ok: true, connected: credential != null }));
    return true;
  }
  if (message?.type === "companion-api") {
    void callAthena(message).then(sendResponse);
    return true;
  }
  return false;
});

export {};
