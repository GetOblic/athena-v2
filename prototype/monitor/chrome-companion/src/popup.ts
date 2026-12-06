import { PRODUCTION_ATHENA_ORIGIN } from "./athenaOrigin";
import { companionCopy, companionLanguage, type CompanionCopy } from "./copy";
import {
  collectionProgress,
  companionView,
  sameCategory,
  scopeLabel,
  type CompanionView,
} from "./interaction";
import { LANGUAGE_KEY, PROGRESS_KEY, type CompanionLiveProgress, type CompanionRequest } from "./model";
import { detectSfraRetailer, type SfraRetailerConfig } from "./retailers";

type Tab = { id?: number; url?: string };
type ActiveTab = { id: number; url: string; retailer: SfraRetailerConfig };
type Assignment = {
  jobId?: string;
  sourceId?: string;
  retailer?: string;
  categoryUrls?: string[];
  contract?: unknown;
  monitorId?: string;
};

type ExtensionChrome = {
  tabs: {
    query: (query: { active: boolean; currentWindow: boolean }) => Promise<Tab[]>;
    sendMessage: (tabId: number, message: CompanionRequest) => Promise<unknown>;
    create: (properties: { url: string }) => Promise<unknown>;
  };
  scripting: {
    executeScript: (injection: { target: { tabId: number }; files: string[] }) => Promise<unknown>;
  };
  runtime: {
    sendMessage: (message: unknown) => Promise<unknown>;
  };
  storage: {
    local: {
      get: (keys: string | string[]) => Promise<Record<string, unknown>>;
      set: (items: Record<string, unknown>) => Promise<void>;
    };
  };
};

const SOURCE_HOST: Record<string, string> = {
  bonobo: "bonoboplanet.com",
  breal: "breal.net",
  "cache-cache": "cache-cache.fr",
};

function extensionChrome(): ExtensionChrome {
  return (globalThis as unknown as { chrome: ExtensionChrome }).chrome;
}

function element<T extends Element>(id: string): T {
  const node = document.querySelector(`#${id}`);
  if (!node) throw new Error(`MISSING_${id}`);
  return node as T;
}

function browserLanguages(): string[] {
  const languages = navigator.languages?.length ? [...navigator.languages] : [];
  if (navigator.language) languages.push(navigator.language);
  return languages;
}

async function connection(): Promise<{ connected: boolean; origin: string | null; language: unknown }> {
  const response = await extensionChrome().runtime.sendMessage({ type: "connection-status" });
  const record = response && typeof response === "object" ? (response as { connected?: boolean; athenaOrigin?: unknown; language?: unknown }) : {};
  return {
    connected: record.connected === true,
    origin: typeof record.athenaOrigin === "string" ? record.athenaOrigin : null,
    language: record.language,
  };
}

async function liveProgress(): Promise<CompanionLiveProgress> {
  const stored = await extensionChrome().storage.local.get(PROGRESS_KEY);
  const value = stored[PROGRESS_KEY];
  if (!value || typeof value !== "object") return { phase: "idle", collected: 0, serverStatus: null };
  const record = value as Partial<CompanionLiveProgress>;
  const phase = record.phase === "collecting" || record.phase === "finalizing" || record.phase === "settled" ? record.phase : "idle";
  return {
    phase,
    collected: typeof record.collected === "number" ? record.collected : 0,
    serverStatus: typeof record.serverStatus === "string" ? record.serverStatus : null,
  };
}

async function readAssignment(): Promise<{ assignment: Assignment | null; updateRequired: boolean }> {
  const response = await extensionChrome().runtime.sendMessage({
    type: "companion-api",
    path: "/api/monitor/companion/session",
    method: "GET",
  });
  const record = response && typeof response === "object" ? (response as { ok?: boolean; assignment?: Assignment; error?: { code?: string } }) : {};
  if (record.error?.code === "COMPANION_UPDATE_REQUIRED") return { assignment: null, updateRequired: true };
  const assignment = record.assignment && typeof record.assignment === "object" ? record.assignment : null;
  if (!assignment?.jobId || !Array.isArray(assignment.categoryUrls)) return { assignment: null, updateRequired: false };
  return { assignment, updateRequired: false };
}

function supportedTab(tab: Tab | undefined): ActiveTab | null {
  if (!tab?.id || !tab.url) return null;
  try {
    const url = new URL(tab.url);
    if (url.protocol !== "https:") return null;
    const retailer = detectSfraRetailer(url.hostname);
    if (!retailer) return null;
    return { id: tab.id, url: tab.url, retailer };
  } catch {
    return null;
  }
}

function paint(input: {
  copy: CompanionCopy;
  view: CompanionView;
  retailer: string;
  analysis: string;
  scope: string;
  collected: number;
  progressMode: "indeterminate" | "determinate";
  expected: number | null;
  connected: boolean;
  busy: boolean;
}): void {
  document.documentElement.lang = document.documentElement.lang || "en";
  element("title").textContent = input.copy.name;
  element("connection").textContent = input.connected ? input.copy.connected : input.copy.notConnected;
  element("retailer-label").textContent = input.copy.retailer;
  element("analysis-label").textContent = input.copy.analysis;
  element("scope-label").textContent = input.copy.scope;
  element("retailer").textContent = input.retailer || input.copy.noRetailer;
  element("analysis").textContent = input.analysis || "—";
  element("scope").textContent = input.scope || "—";
  const statement: Record<CompanionView, string> = {
    unsupported: input.copy.unsupported,
    disconnected: input.copy.disconnected,
    "update-required": input.copy.updateRequired,
    idle: input.copy.idle,
    "awaiting-category": input.copy.awaiting,
    ready: input.copy.ready,
    collecting: input.copy.collecting,
    finalizing: input.copy.finalizing,
    completed: input.copy.completed,
    partial: input.copy.partial,
    failed: input.copy.failed,
  };
  element("action").textContent = statement[input.view];
  element("count").textContent = `${input.copy.collected}: ${input.collected}`;
  const progress = element<HTMLDivElement>("progress");
  const moving = input.view === "collecting" || input.view === "finalizing";
  progress.hidden = !moving;
  progress.dataset.mode = input.progressMode;
  if (input.progressMode === "determinate" && input.expected) {
    progress.style.setProperty("--progress", String(input.collected / input.expected));
  }
  const primary = element<HTMLButtonElement>("primary");
  const primaryLabel =
    input.view === "disconnected"
      ? input.copy.connect
      : input.view === "ready"
        ? input.copy.collect
        : input.view === "completed" || input.view === "partial"
          ? input.copy.viewResults
          : input.copy.openAthena;
  primary.textContent = primaryLabel;
  primary.hidden = input.view === "awaiting-category";
  primary.disabled = input.busy || input.view === "collecting" || input.view === "finalizing" || input.view === "awaiting-category";
  const discover = element<HTMLButtonElement>("discover");
  discover.textContent = input.copy.discover;
  discover.hidden = !input.connected || input.view === "unsupported" || input.view === "collecting" || input.view === "finalizing";
  discover.disabled = input.busy;
  element<HTMLButtonElement>("open").textContent = input.copy.openAthena;
  const disconnect = element<HTMLButtonElement>("disconnect");
  disconnect.textContent = input.copy.disconnect;
  disconnect.hidden = !input.connected;
  const note = element<HTMLParagraphElement>("error");
  if (input.view === "update-required") {
    note.hidden = false;
    note.textContent = input.copy.updateHow;
  } else {
    note.hidden = true;
    note.textContent = "";
  }
}

async function send(tabId: number, message: CompanionRequest): Promise<unknown> {
  await extensionChrome().scripting.executeScript({ target: { tabId }, files: ["content.js"] });
  return extensionChrome().tabs.sendMessage(tabId, message);
}

async function main(): Promise<void> {
  const link = await connection();
  let connected = link.connected;
  const storedLanguage = await extensionChrome().storage.local.get(LANGUAGE_KEY);
  const language = companionLanguage(link.language ?? storedLanguage[LANGUAGE_KEY], browserLanguages());
  const copy = companionCopy(language);
  document.documentElement.lang = language;
  const [tab] = await extensionChrome().tabs.query({ active: true, currentWindow: true });
  const active = supportedTab(tab);
  const origin = link.origin ?? PRODUCTION_ATHENA_ORIGIN;
  let assignment: Assignment | null = null;
  let updateRequired = false;
  let live = await liveProgress();
  if (connected && active) {
    try {
      const session = await readAssignment();
      assignment = session.assignment;
      updateRequired = session.updateRequired;
    } catch {
      assignment = null;
    }
  }
  const onSelected =
    Boolean(active && assignment?.categoryUrls && sameCategory(active.url, assignment.categoryUrls)) &&
    (!assignment?.sourceId || SOURCE_HOST[assignment.sourceId] === active?.retailer.id);
  const render = (busy: boolean) => {
    const progress = collectionProgress(live.collected, null);
    paint({
      copy,
      view: companionView({
        supportedRetailer: Boolean(active),
        connected,
        contract: assignment?.contract,
        updateRequired,
        hasAssignment: Boolean(assignment?.jobId),
        onSelectedCategory: onSelected,
        phase: live.phase,
        serverStatus: live.serverStatus,
      }),
      retailer: active?.retailer.label ?? "",
      analysis: assignment?.retailer ?? "",
      scope: assignment?.categoryUrls?.length ? scopeLabel(assignment.categoryUrls) : "",
      collected: progress.collected,
      progressMode: progress.mode,
      expected: progress.expected,
      connected,
      busy,
    });
  };
  render(false);

  element("primary").addEventListener("click", () => {
    const view = companionView({
      supportedRetailer: Boolean(active),
      connected,
      contract: assignment?.contract,
      updateRequired,
      hasAssignment: Boolean(assignment?.jobId),
      onSelectedCategory: onSelected,
      phase: live.phase,
      serverStatus: live.serverStatus,
    });
    if (view === "disconnected" || view === "update-required" || view === "completed" || view === "partial" || view === "idle" || view === "failed" || view === "unsupported") {
      void extensionChrome().tabs.create({ url: `${origin}/monitor` });
      return;
    }
    if (view !== "ready" || !active) return;
    void (async () => {
      live = { phase: "collecting", collected: live.collected, serverStatus: null };
      render(true);
      const timer = window.setInterval(() => {
        void liveProgress().then((next) => {
          live = next.phase === "idle" ? { phase: "collecting", collected: next.collected, serverStatus: null } : next;
          render(true);
        });
      }, 800);
      try {
        const response = await send(active.id, { type: "collect-assigned" });
        const record = response && typeof response === "object" ? (response as { ok?: boolean; error?: string; serverStatus?: string | null; collected?: number }) : {};
        live = await liveProgress();
        if (record.ok !== true) {
          live = { phase: "settled", collected: live.collected, serverStatus: live.serverStatus ?? "failed" };
          element<HTMLParagraphElement>("error").hidden = false;
          element<HTMLParagraphElement>("error").textContent = record.error ?? copy.failed;
        }
      } catch {
        live = { phase: "settled", collected: live.collected, serverStatus: "failed" };
        element<HTMLParagraphElement>("error").hidden = false;
        element<HTMLParagraphElement>("error").textContent = copy.failed;
      } finally {
        window.clearInterval(timer);
        render(false);
      }
    })();
  });

  element("discover").addEventListener("click", () => {
    if (!active) return;
    void (async () => {
      render(true);
      try {
        const response = await send(active.id, { type: "discover-categories" });
        const record = response as { ok?: boolean; error?: string };
        if (!record.ok) {
          element<HTMLParagraphElement>("error").hidden = false;
          element<HTMLParagraphElement>("error").textContent = record.error ?? copy.failed;
        }
      } catch {
        element<HTMLParagraphElement>("error").hidden = false;
        element<HTMLParagraphElement>("error").textContent = copy.failed;
      } finally {
        render(false);
      }
    })();
  });

  element("open").addEventListener("click", () => {
    void extensionChrome().tabs.create({ url: `${origin}/monitor` });
  });
  element("disconnect").addEventListener("click", () => {
    void extensionChrome().runtime.sendMessage({ type: "revoke-local" }).then(() => {
      connected = false;
      assignment = null;
      live = { phase: "idle", collected: 0, serverStatus: null };
      render(false);
    });
  });
}

void main();
