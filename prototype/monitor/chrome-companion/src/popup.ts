import { serializeMonitorLocation, workspaceLocation } from "@/lib/monitor/monitorNavigation";
import { PRODUCTION_ATHENA_ORIGIN } from "./athenaOrigin";
import {
  assignmentStorageKey,
  presentCollectionCounts,
  presentMonitorName,
  resolveAssignmentLive,
  type AssignmentProgress,
  type PriorRetailerOutcome,
} from "./assignmentState";
import { fillCompanion, companionCopy, companionLanguage, type CompanionCopy } from "./copy";
import { isExtensionContextInvalidated } from "./extensionContext";
import {
  collectionProgress,
  companionChromeActions,
  companionStatusCopy,
  companionView,
  sameCategory,
  scopeLabel,
  showsTerminalSummary,
  type CompanionView,
} from "./interaction";
import { LANGUAGE_KEY, type CompanionRequest } from "./model";
import { parseTerminalWatch, TERMINAL_WATCH_KEY, type TerminalWatch } from "./supervision";
import { registeredRetailerIdForHost } from "./commandProtocol";
import { detectSfraRetailer, type SfraRetailerConfig } from "./retailers";

type Tab = { id?: number; url?: string };
type ActiveTab = { id: number; url: string; retailer: SfraRetailerConfig };
type TerminalOutcome = {
  jobId: string;
  monitorId: string;
  monitorName: string;
  status: string;
  acceptedTotal: number;
  analyzedRetailers: string[];
};

type Assignment = {
  jobId?: string;
  sourceId?: string;
  retailer?: string;
  categoryUrls?: string[];
  contract?: unknown;
  monitorId?: string;
  monitorName?: string;
  acceptedTotal?: number;
  retailerAccepted?: number;
  retailerPosition?: number;
  requiredRetailers?: number;
  priorOutcome?: PriorRetailerOutcome;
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

async function connection(): Promise<{ connected: boolean; origin: string | null; language: unknown; invalidated: boolean }> {
  try {
    const response = await extensionChrome().runtime.sendMessage({ type: "connection-status" });
    const record = response && typeof response === "object" ? (response as { connected?: boolean; athenaOrigin?: unknown; language?: unknown }) : {};
    return {
      connected: record.connected === true,
      origin: typeof record.athenaOrigin === "string" ? record.athenaOrigin : null,
      language: record.language,
      invalidated: false,
    };
  } catch (error) {
    return { connected: false, origin: null, language: null, invalidated: isExtensionContextInvalidated(error) };
  }
}

async function liveForAssignment(assignment: Assignment | null): Promise<AssignmentProgress | null> {
  if (!assignment?.jobId || !assignment.sourceId) return null;
  const key = assignmentStorageKey(assignment.jobId, assignment.sourceId);
  const stored = await extensionChrome().storage.local.get(key);
  return resolveAssignmentLive({
    stored: stored[key],
    jobId: assignment.jobId,
    sourceId: assignment.sourceId,
    monitorName: typeof assignment.monitorName === "string" ? assignment.monitorName : null,
    executionCollected: typeof assignment.acceptedTotal === "number" ? assignment.acceptedTotal : 0,
  });
}

function parseTerminalOutcome(value: unknown): TerminalOutcome | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Partial<TerminalOutcome>;
  if (typeof record.jobId !== "string" || typeof record.monitorId !== "string" || typeof record.status !== "string") return null;
  if (record.status !== "completed" && record.status !== "partial" && record.status !== "failed" && record.status !== "blocked" && record.status !== "cancelled") {
    return null;
  }
  const acceptedTotal = typeof record.acceptedTotal === "number" && record.acceptedTotal >= 0 ? Math.floor(record.acceptedTotal) : 0;
  const analyzedRetailers = Array.isArray(record.analyzedRetailers)
    ? record.analyzedRetailers.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim())
    : [];
  return {
    jobId: record.jobId,
    monitorId: record.monitorId,
    monitorName: typeof record.monitorName === "string" ? record.monitorName : "",
    status: record.status,
    acceptedTotal,
    analyzedRetailers,
  };
}

async function readSession(watch: TerminalWatch | null): Promise<{
  assignment: Assignment | null;
  terminal: TerminalOutcome | null;
  updateRequired: boolean;
}> {
  const path = watch?.jobId
    ? `/api/monitor/companion/session?jobId=${encodeURIComponent(watch.jobId)}`
    : "/api/monitor/companion/session";
  const response = await extensionChrome().runtime.sendMessage({
    type: "companion-api",
    path,
    method: "GET",
  });
  const record = response && typeof response === "object"
    ? (response as { ok?: boolean; assignment?: Assignment; terminal?: unknown; error?: { code?: string } })
    : {};
  if (record.error?.code === "COMPANION_UPDATE_REQUIRED") return { assignment: null, terminal: null, updateRequired: true };
  const assignment = record.assignment && typeof record.assignment === "object" ? record.assignment : null;
  if (assignment?.jobId && Array.isArray(assignment.categoryUrls)) {
    return { assignment, terminal: null, updateRequired: false };
  }
  if (record.error) return { assignment: null, terminal: null, updateRequired: false };
  return { assignment: null, terminal: parseTerminalOutcome(record.terminal), updateRequired: false };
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

function visibleLive(assignment: Assignment | null, live: AssignmentProgress | null, onSelected: boolean): {
  phase: AssignmentProgress["phase"];
  serverStatus: string | null;
  priorOutcome: PriorRetailerOutcome;
} {
  const phase = live?.phase ?? "idle";
  const prior = assignment?.priorOutcome === "complete" || assignment?.priorOutcome === "limited" || assignment?.priorOutcome === "failed"
    ? assignment.priorOutcome
    : live?.priorOutcome ?? null;
  if (assignment?.jobId && !onSelected && phase === "idle" && prior) {
    return { phase: "settled", serverStatus: "next_retailer", priorOutcome: prior };
  }
  return { phase, serverStatus: live?.serverStatus ?? null, priorOutcome: live?.priorOutcome ?? null };
}

function countValue(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

function paint(input: {
  copy: CompanionCopy;
  view: CompanionView;
  retailer: string;
  analysis: string;
  scope: string;
  position: string;
  retailerCollected: number;
  totalCollected: number;
  progressMode: "indeterminate" | "determinate";
  expected: number | null;
  connected: boolean;
  busy: boolean;
  priorOutcome: PriorRetailerOutcome;
  invalidated: boolean;
  disconnectNotice: boolean;
  terminal: { monitorName: string; retailers: string; outcome: string; acceptedTotal: number } | null;
}): void {
  element("title").textContent = input.copy.name;
  element("connection").textContent = input.connected ? input.copy.connected : input.copy.notConnected;
  const terminalLayout = input.terminal != null;
  element<HTMLElement>("assignment").hidden = terminalLayout;
  element<HTMLElement>("terminal").hidden = !terminalLayout;
  element("retailer-label").textContent = input.copy.retailer;
  element("analysis-label").textContent = input.copy.analysis;
  element("scope-label").textContent = input.copy.scope;
  element("retailer").textContent = input.retailer || input.copy.noRetailer;
  element("analysis").textContent = input.analysis || "—";
  element("scope").textContent = input.scope || "—";
  const positionRow = element<HTMLParagraphElement>("position-row");
  positionRow.hidden = terminalLayout || !input.position;
  element("position").textContent = input.position;
  element("terminal-monitor-label").textContent = input.copy.analysis;
  element("terminal-retailers-label").textContent = input.copy.terminalRetailers;
  element("terminal-outcome-label").textContent = input.copy.terminalOutcome;
  element("terminal-monitor").textContent = input.terminal?.monitorName || "—";
  element("terminal-retailers").textContent = input.terminal?.retailers || "—";
  element("terminal-outcome").textContent = input.terminal?.outcome || "—";
  element("terminal-count").textContent = input.terminal
    ? `${input.copy.terminalProducts}: ${input.terminal.acceptedTotal}`
    : "";
  element("action").textContent = companionStatusCopy(input.view, input.copy, input.priorOutcome);
  element("count").textContent = terminalLayout
    ? ""
    : input.retailer
      ? `${fillCompanion(input.copy.retailerCollected, { retailer: input.retailer })}: ${input.retailerCollected}`
      : `${input.copy.collected}: ${input.retailerCollected}`;
  element("total").textContent = terminalLayout ? "" : `${input.copy.totalCollected}: ${input.totalCollected}`;
  const progress = element<HTMLDivElement>("progress");
  const moving = input.view === "collecting" || input.view === "finalizing";
  progress.hidden = !moving;
  progress.dataset.mode = input.progressMode;
  if (input.progressMode === "determinate" && input.expected) {
    progress.style.setProperty("--progress", String(input.retailerCollected / input.expected));
  }
  const actions = companionChromeActions(input.view);
  const primary = element<HTMLButtonElement>("primary");
  const primaryLabel =
    input.view === "disconnected"
      ? input.copy.connect
      : input.view === "ready"
        ? input.copy.collect
        : input.view === "next-retailer"
          ? input.copy.continueNext
          : input.view === "partial"
          ? input.copy.viewAvailable
          : input.view === "completed"
            ? input.copy.viewResults
            : input.copy.openAthena;
  primary.textContent = input.busy && actions.primary ? input.copy.working : primaryLabel;
  primary.hidden = !actions.primary;
  primary.disabled = input.busy;
  primary.setAttribute("aria-busy", input.busy && actions.primary ? "true" : "false");
  const discover = element<HTMLButtonElement>("discover");
  discover.hidden = !input.connected || input.terminal != null || input.view === "unsupported" || input.view === "collecting" || input.view === "finalizing";
  discover.textContent = input.busy && !discover.hidden ? input.copy.working : input.copy.discover;
  discover.disabled = input.busy;
  discover.setAttribute("aria-busy", input.busy && !discover.hidden ? "true" : "false");
  const open = element<HTMLButtonElement>("open");
  open.textContent = input.copy.openAthena;
  open.hidden = !actions.openAthena;
  const disconnect = element<HTMLButtonElement>("disconnect");
  disconnect.textContent = input.copy.disconnect;
  disconnect.hidden = !input.connected;
  const note = element<HTMLParagraphElement>("error");
  if (input.invalidated) {
    note.hidden = false;
    note.textContent = input.copy.refreshPage;
  } else if (input.view === "update-required") {
    note.hidden = false;
    note.textContent = input.copy.updateHow;
  } else if (input.view === "disconnected") {
    note.hidden = false;
    note.textContent = input.copy.pairingRefresh;
  } else if (input.disconnectNotice && input.connected) {
    note.hidden = false;
    note.textContent = input.copy.disconnectInAthena;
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
  let invalidated = link.invalidated;
  let disconnectNotice = false;
  const storedLanguage = await extensionChrome().storage.local.get(LANGUAGE_KEY);
  const language = companionLanguage(link.language ?? storedLanguage[LANGUAGE_KEY], browserLanguages());
  const copy = companionCopy(language);
  document.documentElement.lang = language;
  const [tab] = await extensionChrome().tabs.query({ active: true, currentWindow: true });
  const active = supportedTab(tab);
  const origin = link.origin ?? PRODUCTION_ATHENA_ORIGIN;
  let assignment: Assignment | null = null;
  let terminal: TerminalOutcome | null = null;
  let updateRequired = false;
  let live = await liveForAssignment(null);
  if (connected) {
    try {
      const storedWatch = await extensionChrome().storage.local.get(TERMINAL_WATCH_KEY);
      const session = await readSession(parseTerminalWatch(storedWatch[TERMINAL_WATCH_KEY]));
      assignment = session.assignment;
      terminal = assignment ? null : session.terminal;
      updateRequired = session.updateRequired;
      live = await liveForAssignment(assignment);
    } catch (error) {
      assignment = null;
      terminal = null;
      if (isExtensionContextInvalidated(error)) invalidated = true;
    }
  }
  const resultUrl = terminal
    ? `${origin}/monitor${serializeMonitorLocation(workspaceLocation(terminal.monitorId, "latest", terminal.jobId))}`
    : null;
  const onSelected =
    Boolean(active && assignment?.categoryUrls && sameCategory(active.url, assignment.categoryUrls)) &&
    (!assignment?.sourceId || SOURCE_HOST[assignment.sourceId] === active?.retailer.id);
  const counts = () => {
    if (assignment) {
      return presentCollectionCounts({
        serverAcceptedTotal: countValue(assignment.acceptedTotal),
        serverRetailerAccepted: countValue(assignment.retailerAccepted),
        localCollected: live ? live.collected : null,
      });
    }
    if (terminal) return { retailer: terminal.acceptedTotal, total: terminal.acceptedTotal };
    return { retailer: 0, total: 0 };
  };
  const currentView = () => {
    const visible = visibleLive(assignment, live, onSelected);
    return companionView({
      supportedRetailer: Boolean(active),
      connected,
      contract: assignment?.contract,
      updateRequired,
      hasAssignment: Boolean(assignment?.jobId),
      onSelectedCategory: onSelected,
      phase: terminal && !assignment ? "settled" : visible.phase,
      serverStatus: terminal && !assignment ? terminal.status : visible.serverStatus,
      liveApplies: !terminal || Boolean(assignment),
      confirmedTerminal: Boolean(terminal) && !assignment,
    });
  };
  const render = (busy: boolean) => {
    const shown = counts();
    const progress = collectionProgress(shown.retailer, null);
    const visible = visibleLive(assignment, live, onSelected);
    const view = currentView();
    const position =
      assignment?.retailerPosition && assignment.requiredRetailers
        ? fillCompanion(copy.position, { position: assignment.retailerPosition, total: assignment.requiredRetailers })
        : "";
    const terminalSummary = showsTerminalSummary({
      confirmedTerminal: Boolean(terminal) && !assignment,
      hasAssignment: Boolean(assignment?.jobId),
    }) && terminal
      ? {
          monitorName: presentMonitorName(terminal.monitorName),
          retailers: terminal.analyzedRetailers.join(", "),
          outcome: companionStatusCopy(view, copy, null),
          acceptedTotal: terminal.acceptedTotal,
        }
      : null;
    paint({
      copy,
      view,
      retailer: assignment ? assignment.retailer || active?.retailer.label || "" : terminalSummary ? "" : active?.retailer.label || "",
      analysis: presentMonitorName(assignment?.monitorName || (terminal ? terminal.monitorName : live?.monitorName)),
      scope: assignment?.categoryUrls?.length ? scopeLabel(assignment.categoryUrls) : "",
      position,
      retailerCollected: shown.retailer,
      totalCollected: shown.total,
      progressMode: progress.mode,
      expected: progress.expected,
      connected,
      busy,
      priorOutcome: assignment ? visible.priorOutcome : null,
      invalidated,
      disconnectNotice,
      terminal: terminalSummary,
    });
  };
  render(false);

  const runPopupCollection = (command: "collect-assigned" | "continue-assigned") => {
    void (async () => {
      render(true);
      try {
        const response = await extensionChrome().runtime.sendMessage({
          type: "popup-collection",
          command,
          requestId: `p${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`,
          tabId: active?.id ?? null,
        });
        const record = response && typeof response === "object" ? (response as { ok?: boolean }) : {};
        live = (await liveForAssignment(assignment)) ?? live;
        if (record.ok !== true) {
          element<HTMLParagraphElement>("error").hidden = false;
          element<HTMLParagraphElement>("error").textContent = copy.failed;
        }
      } catch (error) {
        element<HTMLParagraphElement>("error").hidden = false;
        element<HTMLParagraphElement>("error").textContent = isExtensionContextInvalidated(error) ? copy.refreshPage : copy.failed;
      } finally {
        render(false);
      }
    })();
  };

  element("primary").addEventListener("click", () => {
    const view = currentView();
    if (resultUrl && (view === "completed" || view === "partial" || view === "failed")) {
      void extensionChrome().tabs.create({ url: resultUrl });
      return;
    }
    if (view === "next-retailer") {
      void runPopupCollection("continue-assigned");
      return;
    }
    if (view === "disconnected" || view === "update-required" || view === "completed" || view === "partial" || view === "idle" || view === "failed" || view === "unsupported") {
      void extensionChrome().tabs.create({ url: `${origin}/monitor` });
      return;
    }
    if (view !== "ready" || !active) return;
    void (async () => {
      const baseline = live ?? {
        jobId: assignment?.jobId ?? "",
        sourceId: assignment?.sourceId ?? "",
        generation: 0,
        phase: "collecting" as const,
        collected: countValue(assignment?.retailerAccepted),
        executionCollected: countValue(assignment?.acceptedTotal),
        serverStatus: null,
        nextUrl: null,
        nextRetailer: null,
        priorOutcome: null,
        monitorName: presentMonitorName(assignment?.monitorName) || null,
      };
      live = { ...baseline, phase: "collecting", serverStatus: null, nextUrl: null, nextRetailer: null, priorOutcome: null };
      render(true);
      const timer = window.setInterval(() => {
        void liveForAssignment(assignment).then((next) => {
          if (!next) return;
          live = next.phase === "idle" ? { ...next, phase: "collecting", serverStatus: null } : next;
          render(true);
        });
      }, 800);
      try {
        const response = await extensionChrome().runtime.sendMessage({
          type: "popup-collection",
          command: "collect-assigned",
          requestId: `p${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`,
          tabId: active.id,
        });
        const record = response && typeof response === "object" ? (response as { ok?: boolean; error?: { code?: string } }) : {};
        live = (await liveForAssignment(assignment)) ?? live;
        if (record.ok !== true) {
          live = { ...live, phase: "settled", serverStatus: live.serverStatus ?? "failed" };
          element<HTMLParagraphElement>("error").hidden = false;
          element<HTMLParagraphElement>("error").textContent = copy.failed;
        }
      } catch (error) {
        live = live ? { ...live, phase: "settled", serverStatus: "failed" } : live;
        element<HTMLParagraphElement>("error").hidden = false;
        element<HTMLParagraphElement>("error").textContent = isExtensionContextInvalidated(error) ? copy.refreshPage : copy.failed;
      } finally {
        window.clearInterval(timer);
        render(false);
      }
    })();
  });

  element("discover").addEventListener("click", () => {
    const sourceId = active ? registeredRetailerIdForHost(active.retailer.id) : null;
    if (!sourceId) return;
    void (async () => {
      render(true);
      try {
        const requestId = `p${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
        const response = await extensionChrome().runtime.sendMessage({ type: "popup-discover", sourceId, requestId });
        const record = response && typeof response === "object" ? (response as { ok?: boolean; error?: { code?: string }; synchronized?: boolean; categoryCount?: number }) : {};
        if (record.ok === true && record.synchronized !== true && record.categoryCount === 0) {
          element<HTMLParagraphElement>("error").hidden = false;
          element<HTMLParagraphElement>("error").textContent = copy.discoverEmpty;
        } else if (record.ok !== true || record.synchronized !== true) {
          element<HTMLParagraphElement>("error").hidden = false;
          element<HTMLParagraphElement>("error").textContent = copy.discoverFailed;
        }
      } catch (error) {
        element<HTMLParagraphElement>("error").hidden = false;
        element<HTMLParagraphElement>("error").textContent = isExtensionContextInvalidated(error) ? copy.refreshPage : copy.discoverFailed;
      } finally {
        render(false);
      }
    })();
  });

  element("open").addEventListener("click", () => {
    void extensionChrome().tabs.create({ url: `${origin}/monitor` });
  });
  element("disconnect").addEventListener("click", () => {
    disconnectNotice = true;
    void extensionChrome().tabs.create({ url: `${origin}/monitor` });
    render(false);
  });
}

void main();
