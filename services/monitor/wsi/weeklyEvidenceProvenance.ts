/**
 * Execution-specific weekly provenance.
 * The reference lives on the existing job progress document.
 * It names manifests. It does not copy weekly product rows.
 */

import { MonitorOperationError } from "@/services/monitor/monitorErrors";
import type { MonitorStore } from "@/services/monitor/monitorStore";
import type {
  MonitorJob,
  MonitorProgress,
  WeeklyEvidenceProvenance,
  WeeklyEvidenceRef,
} from "@/services/monitor/monitorTypes";
import { categoryKeysForSelection, weeklyCycleKeys, weeklyRecordEstablishedBy } from "@/services/monitor/wsi/commercialProjection";
import { weeklyReadOrganization } from "@/services/monitor/wsi/browserSfraCapabilities";
import type { WeeklyIndicatorRecord } from "@/services/monitor/wsi/weeklyIndicator";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CYCLE_KEY = /^[0-9]{4}-W(?:0[1-9]|[1-4][0-9]|5[0-3])$/;
const SOURCE_ID = /^[a-z0-9-]{1,64}$/;
const MAX_REFS = 96;

export type WeeklyEvidenceReading =
  | { kind: "legacy" }
  | { kind: "explicit"; provenance: WeeklyEvidenceProvenance }
  | { kind: "unusable" };

function text(value: unknown, pattern: RegExp): string | null {
  return typeof value === "string" && pattern.test(value) ? value : null;
}

function evidenceRef(value: unknown): WeeklyEvidenceRef | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const manifestId = text(row.manifestId, UUID);
  const sourceId = text(row.sourceId, UUID);
  const registeredSourceId = text(row.registeredSourceId, SOURCE_ID);
  const cycleKey = text(row.cycleKey, CYCLE_KEY);
  const categoryKey = typeof row.categoryKey === "string" ? row.categoryKey : "";
  const organizationId = row.organizationId == null ? null : text(row.organizationId, UUID);
  if (
    !manifestId ||
    !sourceId ||
    !registeredSourceId ||
    !cycleKey ||
    (row.organizationId != null && organizationId == null) ||
    categoryKey.length < 1 ||
    categoryKey.length > 300 ||
    categoryKey.includes("<") ||
    /[\u0000-\u001f]/.test(categoryKey)
  ) {
    return null;
  }
  return { manifestId, sourceId, registeredSourceId, organizationId, cycleKey, categoryKey };
}

export function readWeeklyEvidence(progress: Pick<MonitorProgress, "weeklyEvidence"> | null | undefined): WeeklyEvidenceReading {
  if (!progress || !Object.prototype.hasOwnProperty.call(progress, "weeklyEvidence")) return { kind: "legacy" };
  const value = progress.weeklyEvidence;
  if (!value || typeof value !== "object" || Array.isArray(value)) return { kind: "unusable" };
  if (value.version !== 1 || !Array.isArray(value.refs) || value.refs.length > MAX_REFS) return { kind: "unusable" };
  if (typeof value.sealedAt !== "string" || !Number.isFinite(Date.parse(value.sealedAt))) return { kind: "unusable" };
  const refs: WeeklyEvidenceRef[] = [];
  const manifests = new Set<string>();
  const scopes = new Set<string>();
  for (const item of value.refs) {
    const ref = evidenceRef(item);
    if (!ref) return { kind: "unusable" };
    const scope = `${ref.organizationId ?? ""}\u0000${ref.sourceId}\u0000${ref.cycleKey}\u0000${ref.categoryKey}`;
    if (manifests.has(ref.manifestId) || scopes.has(scope)) return { kind: "unusable" };
    manifests.add(ref.manifestId);
    scopes.add(scope);
    refs.push(ref);
  }
  return { kind: "explicit", provenance: { version: 1, sealedAt: value.sealedAt, refs } };
}

export function retainWeeklyEvidence(rebuilt: MonitorProgress, previous: MonitorProgress): MonitorProgress {
  const stored = readWeeklyEvidence(previous);
  if (stored.kind === "legacy") {
    if (!Object.prototype.hasOwnProperty.call(rebuilt, "weeklyEvidence")) return rebuilt;
    const { weeklyEvidence: _forged, ...rest } = rebuilt;
    return rest;
  }
  return { ...rebuilt, weeklyEvidence: previous.weeklyEvidence };
}

export function weeklyRowsForExplicitEvidence(input: {
  rows: readonly WeeklyIndicatorRecord[];
  sealedAt: string;
  allowedCategoryKeys: readonly string[];
  manifestIdByCategory: ReadonlyMap<string, string | null>;
}): WeeklyIndicatorRecord[] {
  const allowed = new Set(input.allowedCategoryKeys);
  return input.rows.filter((row) => {
    const categoryKey = row.categoryKeys[0];
    if (!categoryKey || !allowed.has(categoryKey)) return false;
    if (input.manifestIdByCategory.get(categoryKey) == null) return false;
    return weeklyRecordEstablishedBy(row, input.sealedAt);
  });
}

type EvidenceStore = Pick<MonitorStore, "getSharedSourceByRegisteredId" | "getWeeklyManifest">;

export async function attachWeeklyEvidence(input: {
  job: MonitorJob;
  progress: MonitorProgress;
  sealedAt: string;
  store: EvidenceStore;
}): Promise<MonitorProgress> {
  const stored = readWeeklyEvidence(input.job.progress);
  if (stored.kind !== "legacy") {
    return { ...input.progress, weeklyEvidence: input.job.progress.weeklyEvidence };
  }
  if (!Number.isFinite(Date.parse(input.sealedAt))) return retainWeeklyEvidence(input.progress, input.job.progress);
  const resolved = await resolveWeeklyEvidence(input.job, input.sealedAt, input.store);
  if (!resolved) return retainWeeklyEvidence(input.progress, input.job.progress);
  return { ...retainWeeklyEvidence(input.progress, input.job.progress), weeklyEvidence: resolved };
}

async function resolveWeeklyEvidence(
  job: MonitorJob,
  sealedAt: string,
  store: EvidenceStore,
): Promise<WeeklyEvidenceProvenance | null> {
  const cycles = weeklyCycleKeys(sealedAt);
  const cycleKeys = [cycles.current, cycles.previous, cycles.earlier];
  const refs: WeeklyEvidenceRef[] = [];
  try {
    for (const source of job.configurationSnapshot.sources) {
      const categoryKeys = categoryKeysForSelection(source.selection);
      if (categoryKeys.length === 0) continue;
      const shared = await store.getSharedSourceByRegisteredId(source.sourceId);
      if (!shared || shared.registeredSourceId !== source.sourceId) continue;
      const organizationId = weeklyReadOrganization(source.sourceId, job.organizationId);
      for (const cycleKey of cycleKeys) {
        for (const categoryKey of categoryKeys) {
          const manifest = await store.getWeeklyManifest(shared.id, cycleKey, categoryKey, organizationId);
          if (!manifest || manifest.recordKind !== "manifest") continue;
          if (manifest.finalizedAt == null || manifest.coverageStatus === "open") continue;
          if ((manifest.organizationId ?? null) !== organizationId) continue;
          if (manifest.registeredSourceId !== source.sourceId || manifest.categoryKeys[0] !== categoryKey) continue;
          if (!weeklyRecordEstablishedBy(manifest, sealedAt)) continue;
          refs.push({
            manifestId: manifest.id,
            sourceId: manifest.sourceId,
            registeredSourceId: manifest.registeredSourceId,
            organizationId: manifest.organizationId ?? null,
            cycleKey: manifest.cycleKey,
            categoryKey,
          });
        }
      }
    }
  } catch (error) {
    if (error instanceof MonitorOperationError && error.code === "PERSISTENCE_FAILED") return null;
    throw error;
  }
  // Keep every reference. The reader refuses a list longer than MAX_REFS
  // instead of keeping the first 96 or falling back to a cutoff.
  return { version: 1, sealedAt, refs };
}
