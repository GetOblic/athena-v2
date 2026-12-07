/**
 * Executive Overview monitor discovery.
 * Search, filters, and sorting read the monitors already loaded for the organization.
 * They do not start an acquisition or write a monitor.
 */

import { ANALYSIS_METHODS, type AnalysisMethodId } from "@/lib/monitor/monitorDashboard";

export const MONITOR_PRESENTATION_STATUSES = [
  "completed",
  "partial",
  "in_progress",
  "not_analyzed",
  "failed",
  "cancelled",
  "blocked",
] as const;

export type MonitorPresentationStatus = (typeof MONITOR_PRESENTATION_STATUSES)[number];

export const MONITOR_SORTS = [
  "recent",
  "created",
  "name_asc",
  "name_desc",
  "opportunities",
  "models",
] as const;

export type MonitorSortId = (typeof MONITOR_SORTS)[number];

export type MonitorCollectionSource = {
  id: string;
  label: string;
};

export type MonitorCollectionCard = {
  id: string;
  name: string;
  capability?: string | null;
  retailers?: string | null;
  scope?: string | null;
  sources?: readonly MonitorCollectionSource[];
  categories?: readonly string[];
  industries?: readonly string[];
  statusCode?: string | null;
  coverageLimited?: boolean;
  acquisition?: AnalysisMethodId | null;
  analyzedAt?: string | null;
  createdAt?: string | null;
  modelsAnalyzed?: number | null;
  detectedOpportunities?: number | null;
};

export type MonitorCollectionControls = {
  query: string;
  sourceId: string;
  status: MonitorPresentationStatus | "";
  method: AnalysisMethodId | "";
  sort: MonitorSortId;
};

export const DEFAULT_MONITOR_COLLECTION: MonitorCollectionControls = {
  query: "",
  sourceId: "",
  status: "",
  method: "",
  sort: "recent",
};

/** Case, accent, and whitespace folding for customer search. Internal identifiers are not included. */
export function normalizeMonitorSearch(value: string): string {
  return value.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase().replace(/\s+/gu, " ").trim();
}

export function monitorSearchCorpus(card: MonitorCollectionCard): string {
  const categories = card.categories && card.categories.length > 0 ? card.categories : [card.scope ?? ""];
  const retailerLabels = (card.sources ?? []).map((source) => source.label);
  return [card.name, card.retailers, card.capability, ...retailerLabels, ...categories, ...(card.industries ?? [])]
    .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
    .join(" ");
}

export function monitorMatchesQuery(card: MonitorCollectionCard, query: string): boolean {
  const normalized = normalizeMonitorSearch(query);
  if (!normalized) return true;
  const haystack = normalizeMonitorSearch(monitorSearchCorpus(card));
  return normalized.split(" ").every((token) => haystack.includes(token));
}

/**
 * The badge follows the latest execution.
 * A completed baseline does not hide a newer run or a limited outcome.
 * Limited coverage joins the partial presentation when the latest execution is not a more specific state.
 */
export function monitorPresentationStatus(card: Pick<MonitorCollectionCard, "statusCode" | "coverageLimited">): MonitorPresentationStatus {
  const status = card.statusCode ?? null;
  if (status === "queued" || status === "processing") return "in_progress";
  if (status === "failed") return "failed";
  if (status === "blocked") return "blocked";
  if (status === "cancelled") return "cancelled";
  if (status === "partial") return "partial";
  if (status === "completed") return "completed";
  if (card.coverageLimited === true) return "partial";
  return "not_analyzed";
}

export function monitorMatchesSource(card: MonitorCollectionCard, sourceId: string): boolean {
  if (!sourceId) return true;
  return (card.sources ?? []).some((source) => source.id === sourceId);
}

export function monitorMatchesStatus(card: MonitorCollectionCard, status: MonitorPresentationStatus | ""): boolean {
  if (!status) return true;
  return monitorPresentationStatus(card) === status;
}

export function monitorMatchesMethod(card: MonitorCollectionCard, method: AnalysisMethodId | ""): boolean {
  if (!method) return true;
  return card.acquisition === method;
}

export function monitorCollectionIsFiltering(controls: MonitorCollectionControls): boolean {
  return normalizeMonitorSearch(controls.query).length > 0 || controls.sourceId !== "" || controls.status !== "" || controls.method !== "";
}

export function monitorCollectionIsDefault(controls: MonitorCollectionControls): boolean {
  return !monitorCollectionIsFiltering(controls) && controls.sort === DEFAULT_MONITOR_COLLECTION.sort;
}

export function monitorSourceChoices(
  cards: readonly MonitorCollectionCard[],
  selectedId: string,
  locale: string,
): MonitorCollectionSource[] {
  const labels = new Map<string, string>();
  for (const card of cards) {
    for (const source of card.sources ?? []) {
      if (!source.id || labels.has(source.id)) continue;
      labels.set(source.id, source.label.trim() || source.id);
    }
  }
  if (selectedId && !labels.has(selectedId)) labels.set(selectedId, selectedId);
  return [...labels.entries()]
    .map(([id, label]) => ({ id, label }))
    .sort((left, right) => left.label.localeCompare(right.label, locale, { sensitivity: "base" }) || left.id.localeCompare(right.id));
}

export function monitorStatusChoices(
  cards: readonly MonitorCollectionCard[],
  selected: MonitorPresentationStatus | "",
): MonitorPresentationStatus[] {
  const present = new Set<MonitorPresentationStatus>();
  for (const card of cards) present.add(monitorPresentationStatus(card));
  if (selected) present.add(selected);
  return MONITOR_PRESENTATION_STATUSES.filter((status) => present.has(status));
}

export function monitorMethodChoices(
  cards: readonly MonitorCollectionCard[],
  selected: AnalysisMethodId | "",
): AnalysisMethodId[] {
  const present = new Set<AnalysisMethodId>();
  for (const card of cards) {
    if (card.acquisition === "automatic" || card.acquisition === "companion") present.add(card.acquisition);
  }
  if (selected === "automatic" || selected === "companion") present.add(selected);
  return ANALYSIS_METHODS.filter((method) => present.has(method));
}

function timestamp(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function compareKnownDesc(left: number | null, right: number | null): number | null {
  if (left == null && right == null) return null;
  if (left == null) return 1;
  if (right == null) return -1;
  if (left === right) return null;
  return right - left;
}

function compareCountDesc(left: number | null | undefined, right: number | null | undefined): number | null {
  const leftKnown = typeof left === "number" && Number.isFinite(left) ? left : null;
  const rightKnown = typeof right === "number" && Number.isFinite(right) ? right : null;
  return compareKnownDesc(leftKnown, rightKnown);
}

function tieBreak(left: MonitorCollectionCard, right: MonitorCollectionCard): number {
  const byName = left.name.localeCompare(right.name, undefined, { sensitivity: "base", numeric: true });
  if (byName !== 0) return byName;
  return left.id.localeCompare(right.id);
}

export function compareMonitorCards(left: MonitorCollectionCard, right: MonitorCollectionCard, sort: MonitorSortId): number {
  if (sort === "name_asc" || sort === "name_desc") {
    const byName = left.name.localeCompare(right.name, undefined, { sensitivity: "base", numeric: true });
    if (byName !== 0) return sort === "name_asc" ? byName : -byName;
    return left.id.localeCompare(right.id);
  }
  const ranked =
    sort === "created"
      ? compareKnownDesc(timestamp(left.createdAt), timestamp(right.createdAt))
      : sort === "opportunities"
        ? compareCountDesc(left.detectedOpportunities, right.detectedOpportunities)
        : sort === "models"
          ? compareCountDesc(left.modelsAnalyzed, right.modelsAnalyzed)
          : compareKnownDesc(timestamp(left.analyzedAt), timestamp(right.analyzedAt));
  return ranked ?? tieBreak(left, right);
}

/** Returns a new array. The supplied collection and its retailer assignments stay in place. */
export function arrangeMonitors<T extends MonitorCollectionCard>(
  cards: readonly T[],
  controls: MonitorCollectionControls,
): T[] {
  const visible = cards.filter(
    (card) =>
      monitorMatchesQuery(card, controls.query) &&
      monitorMatchesSource(card, controls.sourceId) &&
      monitorMatchesStatus(card, controls.status) &&
      monitorMatchesMethod(card, controls.method),
  );
  return visible.slice().sort((left, right) => compareMonitorCards(left, right, controls.sort));
}
