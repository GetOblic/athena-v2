/**
 * Supabase persistence adapter for the future athena-v2-monitor-worker.
 * User reads filter on organization_id. Claim fencing goes through SQL functions.
 * Importing this module does not connect. The client is loaded only when a store is created.
 * This adapter is not executed by the Gate 3B tests.
 */

import { decideCollectorClaim } from "@/lib/monitor/collectorOwnership";
import { mergeBrowserEvidencePayload } from "@/lib/monitor/variantEvidence";
import {
  BROWSER_COMPANION_ACTOR,
  boundedBrowserCompanionDeadline,
  browserCompanionNextRetailerDeadline,
} from "@/services/monitor/monitorAcquisition";
import type {
  CompanionCategorySuggestion,
  CompanionCredentialRecord,
} from "@/services/monitor/monitorCompanionAuth";
import {
  MONITOR_EQUAL_TIMESTAMP_LIMITATION,
  MONITOR_STALE_REFRESH_LIMITATION,
  MONITOR_TAXONOMY_UNVERIFIED_LIMITATION,
  type SharedCategoryRefreshResult,
} from "@/services/monitor/monitorCategoryRefresh";
import {
  classifyMonitorDatabaseError,
  MonitorOperationError,
} from "@/services/monitor/monitorErrors";
import {
  mapMonitorJob,
  mapMonitorObservation,
  mapSavedMonitor,
  observationToRpcItem,
  readMonitorRpcInteger,
  readMonitorRpcRow,
} from "@/services/monitor/monitorRecords";
import {
  applyWeeklyManifestHold,
  assertWeeklyRecord,
  decideWeeklyCycleClaim,
  decideWeeklyWrite,
  releaseWeeklyManifestHold,
  weeklyCategoryKey,
  WEEKLY_OWNERSHIP_MAX_ATTEMPTS,
  type WeeklyDemandMonitor,
  type WeeklyIndicatorRecord,
  type WeeklyManifestPayload,
  type WeeklyManifestRecord,
  type WeeklyProductPayload,
} from "@/services/monitor/wsi/weeklyIndicator";
import {
  MONITOR_RESULT_FACT_LIMIT,
  type MonitorObservationFact,
  type MonitorObservationPageQuery,
} from "@/services/monitor/monitorResultPage";
import type { MonitorStore } from "@/services/monitor/monitorStore";
import { randomUUID } from "node:crypto";

import {
  ATHENA_MONITOR_WORKER_DEFAULTS,
  MONITOR_MAX_OBSERVATION_PAYLOAD_CHARS,
} from "@/services/monitor/monitorRuntime";
import type {
  MonitorJob,
  MonitorObservation,
  SavedMonitor,
  SharedDiscoveryCoverage,
  SharedMonitorCategory,
  SharedMonitorSource,
  SharedPublicObservation,
} from "@/services/monitor/monitorTypes";

type PostgrestError = { code?: string; message?: string; details?: string } | null;
type PostgrestResult = { data: unknown; error: PostgrestError };

interface FilterBuilder extends PromiseLike<PostgrestResult> {
  select(columns: string): FilterBuilder;
  eq(column: string, value: string): FilterBuilder;
  contains(column: string, value: readonly string[]): FilterBuilder;
  lte(column: string, value: string): FilterBuilder;
  is(column: string, value: null): FilterBuilder;
  order(column: string, options: { ascending: boolean }): FilterBuilder;
  limit(count: number): FilterBuilder;
  maybeSingle(): Promise<PostgrestResult>;
  single(): Promise<PostgrestResult>;
}

interface TableBuilder {
  select(columns: string): FilterBuilder;
  insert(value: unknown, options?: { onConflict?: string; ignoreDuplicates?: boolean }): FilterBuilder;
  update(value: unknown): FilterBuilder;
  delete(): FilterBuilder;
}

type SupabaseLike = {
  from: (table: string) => TableBuilder;
  rpc: (fn: string, args: Record<string, unknown>) => Promise<PostgrestResult>;
};

function raise(error: { code?: string; message?: string }): never {
  throw classifyMonitorDatabaseError(error);
}

const WEEKLY_INDICATORS_TABLE = "athena_monitor_weekly_indicators";

/** The unapplied weekly migration is absent evidence, not a V1 read failure. */
function isMissingWeeklyIndicatorsRelation(error: { code?: string; message?: string } | null): boolean {
  if (!error || (error.code !== "PGRST205" && error.code !== "42P01")) return false;
  return (error.message ?? "").includes(WEEKLY_INDICATORS_TABLE);
}

const RECONCILE_RPC = "reconcile_athena_monitor_source_categories";

function isMissingReconcileRpc(error: { code?: string; message?: string }): boolean {
  if (error.code === "PGRST202" || error.code === "42883") return true;
  const message = error.message ?? "";
  return message.includes(RECONCILE_RPC) && /does not exist|could not find the function/i.test(message);
}

function raiseReconcileError(error: { code?: string; message?: string }): never {
  if (isMissingReconcileRpc(error)) {
    throw new MonitorOperationError("PERSISTENCE_FAILED", "The request could not be saved.", {
      rpc: RECONCILE_RPC,
      reason: "missing_rpc",
    });
  }
  if ((error.message ?? "").includes("monitor_source_missing")) {
    throw new MonitorOperationError("UNSUPPORTED_SOURCE");
  }
  if (error.code === "22023" || (error.message ?? "").includes("monitor_category_publication_invalid")) {
    throw new MonitorOperationError("INVALID_CONFIGURATION", "The request could not be saved.");
  }
  throw classifyMonitorDatabaseError(error);
}

function flattenObservation(row: Record<string, unknown>): Record<string, unknown> {
  const nested = row.athena_monitor_public_observations;
  const publicRow = Array.isArray(nested) ? nested[0] : nested;
  if (!publicRow || typeof publicRow !== "object") {
    const payload = row.observation_payload ?? row.payload;
    return {
      ...row,
      payload,
      public_observation_id: row.public_observation_id ?? "",
      shared_source_id: row.shared_source_id ?? "",
      adapter_id: row.adapter_id ?? "sfra",
      adapter_version: row.parser_version ?? row.adapter_version ?? "",
      schema_version: row.schema_version ?? 1,
      content_key: row.content_key ?? "",
    };
  }
  const shared = publicRow as Record<string, unknown>;
  return {
    ...row,
    shared_source_id: shared.source_id,
    adapter_id: shared.adapter_id,
    adapter_version: shared.adapter_version,
    schema_version: shared.schema_version,
    content_key: shared.content_key,
    observed_at: shared.observed_at ?? row.observed_at,
    product_url: shared.canonical_url ?? row.product_url,
    family_id: shared.family_id ?? row.family_id,
    payload: row.payload ?? {
      version: 1,
      productName: shared.product_name ?? null,
      category: typeof shared.category_name === "string" ? shared.category_name : null,
      price: { amount: shared.price_amount ?? null, currency: shared.currency ?? null },
      colorPatternIds: shared.color_pattern_ids ?? null,
      colorPatternNames: shared.color_pattern_names ?? null,
      distinctVariationCount: shared.distinct_variation_count ?? null,
      sizes: shared.sizes ?? null,
      lengths: shared.lengths ?? null,
      imageUrl: shared.image_url ?? null,
      thresholdMatch: row.threshold_match ?? null,
    },
  };
}

async function listRows(query: FilterBuilder): Promise<Record<string, unknown>[]> {
  const result = await query;
  if (result.error) raise(result.error);
  return Array.isArray(result.data) ? (result.data as Record<string, unknown>[]) : [];
}

export async function createSupabaseMonitorStore(client?: SupabaseLike): Promise<MonitorStore> {
  const supabase =
    client ?? ((await import("@/lib/supabaseAdmin")).supabaseAdmin as unknown as SupabaseLike);

  return {
    async insertMonitor(monitor: SavedMonitor) {
      const result = await supabase
        .from("athena_monitors")
        .insert({
          id: monitor.id,
          organization_id: monitor.organizationId,
          name: monitor.name,
          configuration_version: monitor.configurationVersion,
          configuration: monitor.configuration,
          created_by: monitor.createdBy,
          created_at: monitor.createdAt,
          updated_at: monitor.updatedAt,
        })
        .select("*")
        .single();
      if (result.error) raise(result.error);
      const row = readMonitorRpcRow(result.data);
      if (!row) throw new MonitorOperationError("PERSISTENCE_FAILED");
      return mapSavedMonitor(row);
    },

    async updateMonitorConfiguration(monitor) {
      const result = await supabase
        .from("athena_monitors")
        .update({
          name: monitor.name,
          configuration_version: monitor.configurationVersion,
          configuration: monitor.configuration,
          updated_at: monitor.updatedAt,
        })
        .eq("id", monitor.id)
        .eq("organization_id", monitor.organizationId)
        .select("*")
        .maybeSingle();
      if (result.error) raise(result.error);
      const row = readMonitorRpcRow(result.data);
      return row ? mapSavedMonitor(row) : null;
    },

    async listMonitors(organizationId) {
      const result = await listRows(
        supabase
          .from("athena_monitors")
          .select("*")
          .eq("organization_id", organizationId)
          .order("created_at", { ascending: true }),
      );
      return result.map((row) => mapSavedMonitor(row));
    },

    async getMonitor(organizationId, monitorId) {
      const result = await supabase
        .from("athena_monitors")
        .select("*")
        .eq("id", monitorId)
        .eq("organization_id", organizationId)
        .maybeSingle();
      if (result.error) raise(result.error);
      const row = readMonitorRpcRow(result.data);
      return row ? mapSavedMonitor(row) : null;
    },

    async insertJob(job: MonitorJob) {
      const result = await supabase
        .from("athena_monitor_jobs")
        .insert({
          id: job.id,
          organization_id: job.organizationId,
          monitor_id: job.monitorId,
          status: job.status,
          configuration_version: job.configurationVersion,
          configuration_snapshot: job.configurationSnapshot,
          progress: job.progress,
          source_coverage: job.sourceCoverage,
          execution_cursor: job.executionCursor,
          claimed_by: job.claimedBy,
          claim_token: job.claimToken,
          claimed_at: job.claimedAt,
          claim_expires_at: job.claimExpiresAt,
          heartbeat_at: job.heartbeatAt,
          execution_deadline_at: job.executionDeadlineAt,
          batch_deadline_at: job.batchDeadlineAt,
          request_timeout_ms: job.requestTimeoutMs,
          started_at: job.startedAt,
          attempt_count: job.attemptCount,
          created_at: job.createdAt,
          updated_at: job.updatedAt,
        })
        .select("*")
        .single();
      if (result.error) raise(result.error);
      const row = readMonitorRpcRow(result.data);
      if (!row) throw new MonitorOperationError("PERSISTENCE_FAILED");
      return mapMonitorJob(row);
    },

    async getJob(organizationId, jobId) {
      const result = await supabase
        .from("athena_monitor_jobs")
        .select("*")
        .eq("id", jobId)
        .eq("organization_id", organizationId)
        .maybeSingle();
      if (result.error) raise(result.error);
      const row = readMonitorRpcRow(result.data);
      return row ? mapMonitorJob(row) : null;
    },

    async getJobById(jobId) {
      const result = await supabase
        .from("athena_monitor_jobs")
        .select("*")
        .eq("id", jobId)
        .maybeSingle();
      if (result.error) raise(result.error);
      const row = readMonitorRpcRow(result.data);
      return row ? mapMonitorJob(row) : null;
    },

    async listJobs(input) {
      let query = supabase
        .from("athena_monitor_jobs")
        .select("*")
        .eq("organization_id", input.organizationId);
      if (input.monitorId) {
        query = query.eq("monitor_id", input.monitorId);
      }
      const rows = await listRows(
        query.order("created_at", { ascending: false }).limit(input.limit),
      );
      return rows.map((row) => mapMonitorJob(row));
    },

    async listObservations(organizationId, jobId) {
      const result = await listRows(
        supabase
          .from("athena_monitor_observations")
          .select("*, athena_monitor_public_observations(*)")
          .eq("organization_id", organizationId)
          .eq("job_id", jobId)
          .order("created_at", { ascending: true }),
      );
      return result.map((row) => mapMonitorObservation(flattenObservation(row)));
    },

    async claimNext(input) {
      const result = await supabase.rpc("claim_athena_monitor_job", {
        p_worker_id: input.workerId,
        p_claim_token: input.claimToken,
        p_lease_seconds: input.leaseSeconds,
        p_deadline_seconds: input.executionDeadlineSeconds,
        p_batch_deadline_seconds: input.batchDeadlineSeconds,
        p_request_timeout_ms: input.requestTimeoutMs,
      });
      if (result.error) raise(result.error);
      const row = readMonitorRpcRow(result.data);
      return row ? mapMonitorJob(row) : null;
    },

    async heartbeat(input) {
      const result = await supabase.rpc("heartbeat_athena_monitor_job", {
        p_job_id: input.jobId,
        p_claim_token: input.claimToken,
        p_lease_seconds: input.leaseSeconds,
        p_progress: input.progress,
        p_source_coverage: input.sourceCoverage,
        p_execution_cursor: input.executionCursor,
      });
      if (result.error) raise(result.error);
      const row = readMonitorRpcRow(result.data);
      return row ? mapMonitorJob(row) : null;
    },

    async publishObservations(input) {
      if (input.observations.length > ATHENA_MONITOR_WORKER_DEFAULTS.batchSize) {
        throw new MonitorOperationError("BATCH_BOUND");
      }
      const result = await supabase.rpc("publish_athena_monitor_observations", {
        p_job_id: input.jobId,
        p_claim_token: input.claimToken,
        p_observations: input.observations.map((observation: MonitorObservation) =>
          observationToRpcItem(observation),
        ),
      });
      if (result.error) raise(result.error);
      return readMonitorRpcInteger(result.data);
    },

    async finalize(input) {
      const result = await supabase.rpc("finalize_athena_monitor_job", {
        p_job_id: input.jobId,
        p_claim_token: input.claimToken,
        p_status: input.status,
        p_error_code: input.errorCode,
        p_error_message: input.errorMessage,
        p_error_metadata: input.errorMetadata,
        p_source_coverage: input.sourceCoverage,
        p_progress: input.progress,
        p_execution_cursor: input.executionCursor,
      });
      if (result.error) raise(result.error);
      const row = readMonitorRpcRow(result.data);
      return row ? mapMonitorJob(row) : null;
    },

    async requestCancellation(input) {
      const result = await supabase.rpc("request_athena_monitor_job_cancellation", {
        p_organization_id: input.organizationId,
        p_job_id: input.jobId,
      });
      if (result.error) raise(result.error);
      const row = readMonitorRpcRow(result.data);
      return row ? mapMonitorJob(row) : null;
    },

    async recoverExpired() {
      const result = await supabase.rpc("recover_athena_monitor_jobs", {});
      if (result.error) raise(result.error);
      return readMonitorRpcInteger(result.data) ?? 0;
    },

    async yieldJob(input) {
      const result = await supabase.rpc("yield_athena_monitor_job", {
        p_job_id: input.jobId,
        p_claim_token: input.claimToken,
        p_progress: input.progress,
        p_source_coverage: input.sourceCoverage,
        p_execution_cursor: input.executionCursor,
      });
      if (result.error) raise(result.error);
      const row = readMonitorRpcRow(result.data);
      return row ? mapMonitorJob(row) : null;
    },

    async ensureSharedSource(source: SharedMonitorSource) {
      const existing = await supabase
        .from("athena_monitor_sources")
        .select("*")
        .eq("normalized_host", source.normalizedHost)
        .maybeSingle();
      if (existing.error) raise(existing.error);
      const found = readMonitorRpcRow(existing.data);
      if (found) return mapSharedSource(found);
      const inserted = await supabase
        .from("athena_monitor_sources")
        .insert(sharedSourceToRow(source))
        .select("*")
        .single();
      if (inserted.error) raise(inserted.error);
      const row = readMonitorRpcRow(inserted.data);
      if (!row) throw new MonitorOperationError("PERSISTENCE_FAILED");
      return mapSharedSource(row);
    },

    async getSharedSourceByHost(normalizedHost) {
      const result = await supabase
        .from("athena_monitor_sources")
        .select("*")
        .eq("normalized_host", normalizedHost)
        .maybeSingle();
      if (result.error) raise(result.error);
      const row = readMonitorRpcRow(result.data);
      return row ? mapSharedSource(row) : null;
    },

    async getSharedSourceByRegisteredId(registeredSourceId) {
      const result = await supabase
        .from("athena_monitor_sources")
        .select("*")
        .eq("registered_source_id", registeredSourceId)
        .maybeSingle();
      if (result.error) raise(result.error);
      const row = readMonitorRpcRow(result.data);
      return row ? mapSharedSource(row) : null;
    },

    async listSharedSources() {
      const rows = await listRows(
        supabase.from("athena_monitor_sources").select("*").order("normalized_host", { ascending: true }),
      );
      return rows.map((row) => mapSharedSource(row));
    },

    async recordSourceDiscovery(input) {
      const result = await supabase
        .from("athena_monitor_sources")
        .update({
          discovery_status: input.discoveryStatus,
          last_discovered_at: input.discoveredAt,
          updated_at: input.discoveredAt,
        })
        .eq("id", input.sourceId)
        .select("*")
        .maybeSingle();
      if (result.error) raise(result.error);
      const row = readMonitorRpcRow(result.data);
      return row ? mapSharedSource(row) : null;
    },

    async recordTechnicalAccess(input) {
      const result = await supabase
        .from("athena_monitor_sources")
        .update({
          access_status: input.accessStatus,
          retry_after: input.retryAfter,
          updated_at: new Date().toISOString(),
        })
        .eq("id", input.sourceId)
        .select("*")
        .maybeSingle();
      if (result.error) raise(result.error);
      const row = readMonitorRpcRow(result.data);
      return row ? mapSharedSource(row) : null;
    },

    async refreshSharedCategories(input) {
      const published = await supabase.rpc(RECONCILE_RPC, {
        p_source_id: input.sourceId,
        p_discovered_at: input.discoveredAt,
        p_authoritative: input.authoritativeTaxonomy,
        p_categories: input.categories.map((category) => ({
          categoryKey: category.categoryKey,
          displayName: category.displayName,
          canonicalUrl: category.canonicalUrl,
          parentCategoryKey: category.parentCategoryKey,
          discoveredAt: category.discoveredAt,
          discoveryStatus: category.discoveryStatus,
          productFamilyCount: category.productFamilyCount,
          productFamilyCountBasis: category.productFamilyCountBasis,
        })),
      });
      if (published.error) raiseReconcileError(published.error);
      return reconcileResultFromRpc(published.data);
    },

    async readSharedDiscoverySnapshot(sourceId) {
      const result = await supabase
        .from("athena_monitor_sources")
        .select("*, athena_monitor_source_categories(*)")
        .eq("id", sourceId)
        .maybeSingle();
      if (result.error) raise(result.error);
      const row = readMonitorRpcRow(result.data);
      if (!row || !Array.isArray(row.athena_monitor_source_categories)) {
        if (!row) return null;
        throw new MonitorOperationError("PERSISTENCE_FAILED", "The request could not be saved.");
      }
      return {
        source: mapSharedSource(row),
        categories: row.athena_monitor_source_categories
          .filter((item): item is Record<string, unknown> => !!item && typeof item === "object" && !Array.isArray(item))
          .map((item) => mapSharedCategory(item))
          .sort((left, right) => left.categoryKey.localeCompare(right.categoryKey)),
      };
    },

    async listSharedCategories(sourceId) {
      const rows = await listRows(
        supabase
          .from("athena_monitor_source_categories")
          .select("*")
          .eq("source_id", sourceId)
          .order("category_key", { ascending: true }),
      );
      return rows.map((row) => mapSharedCategory(row));
    },

    async savePublicObservation(observation: SharedPublicObservation) {
      const inserted = await supabase
        .from("athena_monitor_public_observations")
        .insert(publicObservationToRow(observation))
        .select("*")
        .maybeSingle();
      if (inserted.error?.code === "23505") {
        const existing = await supabase
          .from("athena_monitor_public_observations")
          .select("*")
          .eq("source_id", observation.sourceId)
          .eq("content_key", observation.contentKey)
          .maybeSingle();
        if (existing.error) raise(existing.error);
        const row = readMonitorRpcRow(existing.data);
        if (!row) throw new MonitorOperationError("PERSISTENCE_FAILED");
        return { observation: mapPublicObservation(row), created: false };
      }
      if (inserted.error) raise(inserted.error);
      const row = readMonitorRpcRow(inserted.data);
      if (!row) throw new MonitorOperationError("PERSISTENCE_FAILED");
      return { observation: mapPublicObservation(row), created: true };
    },

    async listPublicObservations(sourceId) {
      const rows = await listRows(
        supabase
          .from("athena_monitor_public_observations")
          .select("*")
          .eq("source_id", sourceId)
          .order("observed_at", { ascending: true }),
      );
      return rows.map((row) => mapPublicObservation(row));
    },

    async getPublicObservation(id) {
      const result = await supabase
        .from("athena_monitor_public_observations")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (result.error) raise(result.error);
      const row = readMonitorRpcRow(result.data);
      return row ? mapPublicObservation(row) : null;
    },

    async saveDiscoveryCoverage(coverage: SharedDiscoveryCoverage) {
      const inserted = await supabase
        .from("athena_monitor_discovery_coverage")
        .insert(discoveryCoverageToRow(coverage))
        .select("*")
        .single();
      if (inserted.error) raise(inserted.error);
      const row = readMonitorRpcRow(inserted.data);
      if (!row) throw new MonitorOperationError("PERSISTENCE_FAILED");
      return mapDiscoveryCoverage(row);
    },

    async listDiscoveryCoverage(sourceId) {
      const rows = await listRows(
        supabase
          .from("athena_monitor_discovery_coverage")
          .select("*")
          .eq("source_id", sourceId)
          .order("discovered_at", { ascending: true }),
      );
      return rows.map((row) => mapDiscoveryCoverage(row));
    },

    async latestDiscoveryCoverageForScope(sourceId, scopeKey) {
      // One scope, one row. id is the stable tie-break when discovered_at matches.
      const rows = await listRows(
        supabase
          .from("athena_monitor_discovery_coverage")
          .select("*")
          .eq("source_id", sourceId)
          .eq("scope_key", scopeKey)
          .order("discovered_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(1),
      );
      const row = rows[0];
      return row ? mapDiscoveryCoverage(row) : null;
    },

    async attachResolvedPublicObservations(input) {
      const jobResult = await supabase
        .from("athena_monitor_jobs")
        .select("*")
        .eq("id", input.jobId)
        .maybeSingle();
      if (jobResult.error) raise(jobResult.error);
      const jobRow = readMonitorRpcRow(jobResult.data);
      if (!jobRow) return null;
      const job = mapMonitorJob(jobRow);
      const observations: MonitorObservation[] = [];
      for (const link of input.links) {
        const sharedResult = await supabase
          .from("athena_monitor_public_observations")
          .select("*")
          .eq("id", link.publicObservationId)
          .maybeSingle();
        if (sharedResult.error) raise(sharedResult.error);
        const sharedRow = readMonitorRpcRow(sharedResult.data);
        const shared = sharedRow ? mapPublicObservation(sharedRow) : null;
        if (!shared || !job.configurationSnapshot.sources.some((source) => source.sourceId === shared.registeredSourceId)) {
          throw new MonitorOperationError("PUBLIC_OBSERVATION_NOT_ATTACHABLE");
        }
        observations.push({
          id: shared.id,
          organizationId: job.organizationId,
          monitorId: job.monitorId,
          jobId: job.id,
          sourceId: shared.registeredSourceId,
          familyId: shared.familyId,
          productUrl: shared.canonicalUrl,
          observedAt: shared.observedAt,
          thresholdMatch: link.thresholdMatch,
          payloadVersion: 1,
          payload: {
            version: 1,
            productName: shared.productName,
            category: shared.categoryName,
            price: { amount: shared.priceAmount, currency: shared.currency },
            colorPatternIds: shared.colorPatternIds,
            colorPatternNames: shared.colorPatternNames,
            distinctVariationCount: shared.distinctVariationCount,
            sizes: shared.sizes,
            lengths: shared.lengths,
            imageUrl: shared.imageUrl,
            thresholdMatch: link.thresholdMatch,
          },
          publicObservationId: shared.id,
          sharedSourceId: shared.sourceId,
          reused: true,
          adapterId: shared.adapterId,
          adapterVersion: shared.adapterVersion,
          schemaVersion: shared.schemaVersion,
          contentKey: shared.contentKey,
          categoryIds: link.categoryIds,
          discoveryCoverageId: link.discoveryCoverageId,
          createdAt: shared.createdAt,
        });
      }
      if (observations.length > ATHENA_MONITOR_WORKER_DEFAULTS.batchSize) {
        throw new MonitorOperationError("BATCH_BOUND");
      }
      const published = await supabase.rpc("publish_athena_monitor_observations", {
        p_job_id: input.jobId,
        p_claim_token: input.claimToken,
        p_observations: observations.map((observation) => observationToRpcItem(observation)),
      });
      if (published.error) raise(published.error);
      return readMonitorRpcInteger(published.data);
    },

    async pageObservations(input: MonitorObservationPageQuery) {
      const result = await supabase.rpc("page_athena_monitor_observations", {
        p_organization_id: input.organizationId,
        p_job_id: input.jobId,
        p_page: input.page,
        p_page_size: input.pageSize,
        p_source_ids: input.sourceIds,
        p_category: input.category,
        p_min_variations: input.minVariations,
        p_max_price: input.maxPrice,
        p_observed_after: input.observedAfter,
        p_sort: input.sort,
      });
      if (result.error) raiseResultError(result.error);
      const payload = readJsonObject(result.data);
      const rows = Array.isArray(payload?.rows) ? payload.rows : [];
      return {
        observations: rows.map((row) => observationFromResultRow(row)),
        total: readMonitorRpcInteger(payload?.total) ?? 0,
        page: readMonitorRpcInteger(payload?.page) ?? input.page,
        pageSize: readMonitorRpcInteger(payload?.pageSize) ?? input.pageSize,
        pageCount: readMonitorRpcInteger(payload?.pageCount) ?? 1,
      };
    },

    async listObservationFacts(organizationId, jobId) {
      const result = await supabase.rpc("list_athena_monitor_observation_facts", {
        p_organization_id: organizationId,
        p_job_id: jobId,
      });
      if (result.error) raiseResultError(result.error);
      const rows = readJsonArray(result.data);
      if (rows.length > MONITOR_RESULT_FACT_LIMIT) {
        throw new MonitorOperationError("RESULT_BOUND");
      }
      return rows.map((row) => factFromResultRow(row));
    },

    async getObservationsByIds(organizationId, jobId, observationIds) {
      if (observationIds.length > 24) throw new MonitorOperationError("RESULT_BOUND");
      const result = await supabase.rpc("get_athena_monitor_observations_by_ids", {
        p_organization_id: organizationId,
        p_job_id: jobId,
        p_observation_ids: [...observationIds],
      });
      if (result.error) raiseResultError(result.error);
      return readJsonArray(result.data).map((row) => observationFromResultRow(row));
    },

    async saveCompanionCredential(record) {
      const result = await supabase.from("athena_monitor_companion_credentials").insert(credentialToRow(record));
      if (result.error) raise(result.error);
    },

    async findCompanionCredentialByHash(tokenHash) {
      const result = await supabase
        .from("athena_monitor_companion_credentials")
        .select("*")
        .eq("token_hash", tokenHash)
        .maybeSingle();
      if (result.error) raise(result.error);
      const row = readMonitorRpcRow(result.data);
      return row ? mapCredential(row) : null;
    },

    async revokeCompanionCredential(input) {
      const result = await supabase
        .from("athena_monitor_companion_credentials")
        .update({ revoked_at: input.revokedAt })
        .eq("id", input.credentialId)
        .eq("organization_id", input.organizationId)
        .eq("user_id", input.userId)
        .select("id");
      if (result.error) raise(result.error);
      return readJsonArray(result.data).length > 0;
    },

    async listCompanionCredentials(organizationId, userId) {
      const rows = await listRows(
        supabase
          .from("athena_monitor_companion_credentials")
          .select("*")
          .eq("organization_id", organizationId)
          .eq("user_id", userId)
          .order("created_at", { ascending: false }),
      );
      return rows.map((row) => mapCredential(row));
    },

    async touchCompanionCredential(id, usedAt) {
      const result = await supabase
        .from("athena_monitor_companion_credentials")
        .update({ last_used_at: usedAt })
        .eq("id", id);
      if (result.error) raise(result.error);
    },

    async saveCompanionSuggestions(organizationId, registeredSourceId, suggestions) {
      const removed = await supabase
        .from("athena_monitor_companion_suggestions")
        .delete()
        .eq("organization_id", organizationId)
        .eq("registered_source_id", registeredSourceId);
      if (removed.error) raise(removed.error);
      if (suggestions.length === 0) return;
      const inserted = await supabase
        .from("athena_monitor_companion_suggestions")
        .insert(suggestions.map((item) => suggestionToRow(item)));
      if (inserted.error) raise(inserted.error);
    },

    async listCompanionSuggestions(organizationId, registeredSourceId) {
      const rows = await listRows(
        supabase
          .from("athena_monitor_companion_suggestions")
          .select("*")
          .eq("organization_id", organizationId)
          .eq("registered_source_id", registeredSourceId)
          .order("display_name", { ascending: true }),
      );
      return rows.map((row) => mapSuggestion(row));
    },

    async publishPrivateObservations(input) {
      const jobResult = await supabase
        .from("athena_monitor_jobs")
        .select("*")
        .eq("id", input.jobId)
        .eq("organization_id", input.organizationId)
        .maybeSingle();
      if (jobResult.error) raise(jobResult.error);
      const jobRow = readMonitorRpcRow(jobResult.data);
      if (!jobRow) return null;
      const job = mapMonitorJob(jobRow);
      if (job.progress.acquisitionMode !== "BROWSER_COMPANION") return null;
      if (job.status !== "processing" && job.status !== "queued") return null;
      const existing = await listRows(
        supabase
          .from("athena_monitor_observations")
          .select("id,source_id,family_id,observed_at,observation_payload")
          .eq("organization_id", input.organizationId)
          .eq("job_id", input.jobId),
      );
      const known = new Map(
        existing.map((row) => [`${String(row.source_id)}:${String(row.family_id)}`, row]),
      );
      const fresh: MonitorObservation[] = [];
      let merged = 0;
      for (const observation of input.observations) {
        if (observation.acquisitionChannel !== "browser_companion" || observation.organizationId !== input.organizationId) {
          continue;
        }
        const current = known.get(`${observation.sourceId}:${observation.familyId}`);
        if (!current) {
          fresh.push(observation);
          continue;
        }
        const payload = current.observation_payload;
        const existingPayload =
          payload && typeof payload === "object" && !Array.isArray(payload)
            ? (payload as Record<string, unknown>)
            : {};
        const next = mergeBrowserEvidencePayload({
          existingPayload,
          incomingPayload: observation.payload as unknown as Record<string, unknown>,
          existingObservedAt: typeof current.observed_at === "string" ? current.observed_at : observation.observedAt,
          incomingObservedAt: observation.observedAt,
        });
        if (!next.changed) continue;
        if (JSON.stringify(next.payload).length > MONITOR_MAX_OBSERVATION_PAYLOAD_CHARS) {
          throw new MonitorOperationError("INVALID_OBSERVATION", "Observation payload exceeds the bound.");
        }
        const updated = await supabase
          .from("athena_monitor_observations")
          .update({
            observation_payload: next.payload,
            observed_at: next.observedAt,
          })
          .eq("id", String(current.id))
          .eq("organization_id", input.organizationId)
          .eq("job_id", input.jobId);
        if (updated.error) raise(updated.error);
        merged += 1;
      }
      if (fresh.length === 0) return { inserted: 0, merged };
      const inserted = await supabase
        .from("athena_monitor_observations")
        .insert(fresh.map((observation) => privateObservationRow(observation)));
      if (inserted.error) raise(inserted.error);
      return { inserted: fresh.length, merged };
    },

    async claimBrowserCollector(input) {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const current = await supabase
          .from("athena_monitor_jobs")
          .select("*")
          .eq("id", input.jobId)
          .eq("organization_id", input.organizationId)
          .maybeSingle();
        if (current.error) raise(current.error);
        const row = readMonitorRpcRow(current.data);
        if (!row) return { outcome: "unavailable" as const };
        const job = mapMonitorJob(row);
        if (job.progress.acquisitionMode !== "BROWSER_COMPANION") return { outcome: "unavailable" as const };
        if (job.status !== "processing" && job.status !== "queued") {
          return { outcome: "closed" as const, job };
        }
        const decision = decideCollectorClaim(job.progress.collectorOwner, {
          sessionId: input.sessionId,
          extensionVersion: input.extensionVersion,
        });
        if (decision.action === "reject") return { outcome: "rejected" as const, job };
        const unchanged =
          decision.action === "confirm" &&
          job.progress.collectorOwner?.sessionId === decision.owner.sessionId &&
          job.progress.collectorOwner?.extensionVersion === decision.owner.extensionVersion;
        if (unchanged) return { outcome: "confirmed" as const, job };
        const stamp = new Date().toISOString();
        const updated = await supabase
          .from("athena_monitor_jobs")
          .update({
            progress: { ...job.progress, collectorOwner: decision.owner },
            updated_at: stamp,
          })
          .eq("id", job.id)
          .eq("organization_id", input.organizationId)
          .eq("updated_at", job.updatedAt)
          .select("*")
          .maybeSingle();
        if (updated.error) raise(updated.error);
        const next = readMonitorRpcRow(updated.data);
        if (!next) continue;
        const claimed = mapMonitorJob(next);
        return {
          outcome: decision.action === "establish" ? ("established" as const) : ("confirmed" as const),
          job: claimed,
        };
      }
      return { outcome: "rejected" as const, job: null };
    },

    async recordBrowserCompanionProgress(input) {
      const current = await supabase
        .from("athena_monitor_jobs")
        .select("*")
        .eq("id", input.jobId)
        .eq("organization_id", input.organizationId)
        .maybeSingle();
      if (current.error) raise(current.error);
      const row = readMonitorRpcRow(current.data);
      if (!row) return null;
      const job = mapMonitorJob(row);
      if (job.progress.acquisitionMode !== "BROWSER_COMPANION") return null;
      if (job.status !== "processing" && job.status !== "queued") return null;
      const stamp = new Date().toISOString();
      const retailerCount = Math.max(1, job.configurationSnapshot.sources.length);
      const activating = job.progress.companionPhase !== "collecting";
      const refreshedDeadline =
        input.refreshExecutionDeadline && input.executionDeadlineAt
          ? browserCompanionNextRetailerDeadline(
              job.createdAt,
              job.executionDeadlineAt,
              input.executionDeadlineAt,
              retailerCount,
            )
          : null;
      const executionDeadlineAt =
        activating && input.executionDeadlineAt
          ? boundedBrowserCompanionDeadline(job.createdAt, input.executionDeadlineAt, retailerCount)
          : (refreshedDeadline ?? job.executionDeadlineAt);
      const claimExpiresAt =
        executionDeadlineAt && input.claimExpiresAt > executionDeadlineAt
          ? executionDeadlineAt
          : input.claimExpiresAt;
      const updated = await supabase
        .from("athena_monitor_jobs")
        .update({
          status: "processing",
          claimed_by: BROWSER_COMPANION_ACTOR,
          claim_expires_at: claimExpiresAt,
          heartbeat_at: stamp,
          started_at: job.startedAt ?? stamp,
          ...((activating && input.executionDeadlineAt) || input.refreshExecutionDeadline
            ? executionDeadlineAt
              ? {
                  execution_deadline_at: executionDeadlineAt,
                  batch_deadline_at: executionDeadlineAt,
                }
              : {}
            : {}),
          progress: input.progress,
          source_coverage: input.sourceCoverage,
          updated_at: stamp,
        })
        .eq("id", job.id)
        .eq("organization_id", input.organizationId)
        .select("*")
        .maybeSingle();
      if (updated.error) raise(updated.error);
      const next = readMonitorRpcRow(updated.data);
      return next ? mapMonitorJob(next) : null;
    },

    async restoreBrowserCompanionHold(jobId, claimExpiresAt) {
      const current = await supabase.from("athena_monitor_jobs").select("*").eq("id", jobId).maybeSingle();
      if (current.error) raise(current.error);
      const row = readMonitorRpcRow(current.data);
      if (!row) return null;
      const job = mapMonitorJob(row);
      if (job.progress.acquisitionMode !== "BROWSER_COMPANION") return null;
      if (job.status !== "processing" && job.status !== "queued") return job;
      const stamp = new Date().toISOString();
      const lease =
        job.executionDeadlineAt && claimExpiresAt > job.executionDeadlineAt
          ? job.executionDeadlineAt
          : claimExpiresAt;
      const updated = await supabase
        .from("athena_monitor_jobs")
        .update({
          status: "processing",
          claimed_by: BROWSER_COMPANION_ACTOR,
          claim_expires_at: lease,
          heartbeat_at: stamp,
          updated_at: stamp,
        })
        .eq("id", job.id)
        .select("*")
        .maybeSingle();
      if (updated.error) raise(updated.error);
      const next = readMonitorRpcRow(updated.data);
      return next ? mapMonitorJob(next) : null;
    },

    async saveWeeklyIndicator(record) {
      assertWeeklyRecord(record);
      const existing = await readWeeklyIndicator(supabase, record);
      const decision = decideWeeklyWrite(existing, record);
      if (decision.action === "reject") {
        throw new MonitorOperationError("CONSTRAINT_VIOLATION", "A finalized weekly record already exists.");
      }
      if (decision.action === "keep" && existing) {
        return { record: existing, created: false, replaced: false };
      }
      if (decision.action === "update" && existing) {
        const next = { ...record, id: existing.id, createdAt: existing.createdAt, updatedAt: new Date().toISOString() };
        const updated = await supabase
          .from("athena_monitor_weekly_indicators")
          .update(weeklyIndicatorToRow(next))
          .eq("id", existing.id)
          .eq("source_id", existing.sourceId)
          .is("finalized_at", null)
          .select("*")
          .maybeSingle();
        if (updated.error) raise(updated.error);
        const row = readMonitorRpcRow(updated.data);
        if (!row) {
          const raced = await readWeeklyIndicator(supabase, next);
          const retry = decideWeeklyWrite(raced, next);
          if (retry.action === "keep" && raced) return { record: raced, created: false, replaced: false };
          throw new MonitorOperationError("CONSTRAINT_VIOLATION", "A finalized weekly record already exists.");
        }
        return { record: mapWeeklyIndicator(row), created: false, replaced: true };
      }
      const inserted = await supabase
        .from("athena_monitor_weekly_indicators")
        .insert(weeklyIndicatorToRow(record))
        .select("*")
        .maybeSingle();
      if (inserted.error?.code === "23505") {
        const raced = await readWeeklyIndicator(supabase, record);
        const retry = decideWeeklyWrite(raced, record);
        if (retry.action === "keep" && raced) return { record: raced, created: false, replaced: false };
        throw new MonitorOperationError("CONSTRAINT_VIOLATION", "A finalized weekly record already exists.");
      }
      if (inserted.error) raise(inserted.error);
      const row = readMonitorRpcRow(inserted.data);
      if (!row) throw new MonitorOperationError("PERSISTENCE_FAILED");
      return { record: mapWeeklyIndicator(row), created: true, replaced: false };
    },

    async claimWeeklyCycle(input) {
      const categoryKey = weeklyCategoryKey(input.categoryKeys);
      for (let step = 0; step < 2; step += 1) {
        const existing = await readWeeklyManifest(
          supabase,
          input.sourceId,
          input.cycleKey,
          categoryKey,
          input.organizationId ?? null,
        );
        const decision = decideWeeklyCycleClaim({
          existing,
          ownerId: input.ownerId,
          now: input.now,
          maxAttempts: WEEKLY_OWNERSHIP_MAX_ATTEMPTS,
        });
        if (decision.action !== "insert" && decision.action !== "update") {
          if (!existing) throw new MonitorOperationError("PERSISTENCE_FAILED");
          if (decision.action === "exhausted") {
            return { outcome: "exhausted", record: existing, attempts: decision.attempts };
          }
          return { outcome: decision.action, record: existing };
        }
        const next = applyWeeklyManifestHold({
          existing,
          sourceId: input.sourceId,
          registeredSourceId: input.registeredSourceId,
          cycleKey: input.cycleKey,
          categoryKeys: input.categoryKeys,
          ownerId: input.ownerId,
          now: input.now,
          leaseExpiresAt: input.leaseExpiresAt,
          attempts: decision.attempts,
          id: randomUUID(),
        });
        if (!existing) {
          const inserted = await supabase.from(WEEKLY_INDICATORS_TABLE).insert(weeklyIndicatorToRow(next)).select("*").maybeSingle();
          if (inserted.error?.code === "23505") continue;
          if (inserted.error) raise(inserted.error);
          const insertedRow = readMonitorRpcRow(inserted.data);
          if (!insertedRow) throw new MonitorOperationError("PERSISTENCE_FAILED");
          const claimed = mapWeeklyIndicator(insertedRow);
          if (claimed.recordKind !== "manifest") throw new MonitorOperationError("PERSISTENCE_FAILED");
          return { outcome: "owned", record: claimed, attempts: claimed.payload.hold?.attempts ?? decision.attempts };
        }
        const updated = await updateOpenWeeklyManifest(supabase, existing, next);
        if (updated) return { outcome: "owned", record: updated, attempts: updated.payload.hold?.attempts ?? decision.attempts };
      }
      const latest = await readWeeklyManifest(
        supabase,
        input.sourceId,
        input.cycleKey,
        categoryKey,
        input.organizationId ?? null,
      );
      if (latest?.finalizedAt) return { outcome: "finalized", record: latest };
      const settled = decideWeeklyCycleClaim({
        existing: latest,
        ownerId: input.ownerId,
        now: input.now,
        maxAttempts: WEEKLY_OWNERSHIP_MAX_ATTEMPTS,
      });
      if (settled.action === "busy" && latest) return { outcome: "busy", record: latest };
      if (settled.action === "exhausted" && latest) {
        return { outcome: "exhausted", record: latest, attempts: settled.attempts };
      }
      throw new MonitorOperationError("PERSISTENCE_FAILED");
    },

    async releaseWeeklyCycle(input) {
      const existing = await readWeeklyManifest(
        supabase,
        input.sourceId,
        input.cycleKey,
        input.categoryKey,
        input.organizationId ?? null,
      );
      if (!existing) return;
      const next = releaseWeeklyManifestHold(existing, input.ownerId, input.now);
      if (!next) return;
      await updateOpenWeeklyManifest(supabase, existing, next);
    },

    async getWeeklyManifest(sourceId, cycleKey, categoryKey, organizationId = null) {
      let query = withWeeklyOrganization(
        supabase
          .from("athena_monitor_weekly_indicators")
          .select("*")
          .eq("source_id", sourceId)
          .eq("cycle_key", cycleKey)
          .eq("record_kind", "manifest"),
        organizationId,
      );
      if (categoryKey) query = query.contains("category_keys", [categoryKey]);
      const result = await query.maybeSingle();
      if (result.error) raise(result.error);
      const row = readMonitorRpcRow(result.data);
      return row ? mapWeeklyIndicator(row) : null;
    },

    async listWeeklyProductIndicators(sourceId, cycleKey, organizationId = null) {
      const result = await withWeeklyOrganization(
        supabase
          .from(WEEKLY_INDICATORS_TABLE)
          .select("*")
          .eq("source_id", sourceId)
          .eq("cycle_key", cycleKey)
          .eq("record_kind", "product"),
        organizationId,
      ).order("family_id", { ascending: true });
      if (isMissingWeeklyIndicatorsRelation(result.error)) return [];
      if (result.error) raise(result.error);
      const rows = Array.isArray(result.data) ? (result.data as Record<string, unknown>[]) : [];
      return rows.map((row) => mapWeeklyIndicator(row));
    },

    async listWeeklyDemandMonitors() {
      const rows = await listRows(
        supabase
          .from("athena_monitors")
          .select("id, organization_id, name, configuration_version, configuration, last_successful_job_id, last_successful_at, created_by, created_at, updated_at, organizations(athena_plan)")
          .order("id", { ascending: true }),
      );
      return rows.map((row) => mapWeeklyDemand(row));
    },
  };
}

function credentialToRow(record: CompanionCredentialRecord): Record<string, unknown> {
  return {
    id: record.id,
    organization_id: record.organizationId,
    user_id: record.userId,
    token_hash: record.tokenHash,
    scopes: record.scopes,
    expires_at: record.expiresAt,
    revoked_at: record.revokedAt,
    created_at: record.createdAt,
    last_used_at: record.lastUsedAt,
  };
}

function mapCredential(row: Record<string, unknown>): CompanionCredentialRecord {
  return {
    id: String(row.id),
    organizationId: String(row.organization_id),
    userId: String(row.user_id),
    tokenHash: String(row.token_hash),
    scopes: Array.isArray(row.scopes) ? row.scopes.filter((item): item is string => typeof item === "string") : [],
    expiresAt: String(row.expires_at),
    revokedAt: typeof row.revoked_at === "string" ? row.revoked_at : null,
    createdAt: String(row.created_at ?? ""),
    lastUsedAt: typeof row.last_used_at === "string" ? row.last_used_at : null,
  };
}

function suggestionToRow(item: CompanionCategorySuggestion): Record<string, unknown> {
  return {
    organization_id: item.organizationId,
    registered_source_id: item.registeredSourceId,
    canonical_url: item.canonicalUrl,
    display_name: item.displayName,
    category_key: item.categoryKey,
    discovered_at: item.discoveredAt,
  };
}

function mapSuggestion(row: Record<string, unknown>): CompanionCategorySuggestion {
  return {
    organizationId: String(row.organization_id),
    registeredSourceId: String(row.registered_source_id),
    canonicalUrl: String(row.canonical_url),
    displayName: String(row.display_name),
    categoryKey: String(row.category_key),
    discoveredAt: String(row.discovered_at ?? ""),
  };
}

function privateObservationRow(observation: MonitorObservation): Record<string, unknown> {
  return {
    id: observation.id,
    organization_id: observation.organizationId,
    monitor_id: observation.monitorId,
    job_id: observation.jobId,
    source_id: observation.sourceId,
    family_id: observation.familyId,
    product_url: observation.productUrl,
    observed_at: observation.observedAt,
    threshold_match: observation.thresholdMatch,
    public_observation_id: null,
    reused: false,
    category_ids: observation.categoryIds,
    discovery_coverage_id: null,
    created_at: observation.createdAt,
    observation_payload: observation.payload,
    acquisition_channel: "browser_companion",
    parser_version: observation.parserVersion,
    acquisition_provenance: observation.provenance,
  };
}

function readJsonObject(data: unknown): Record<string, unknown> | null {
  const value = typeof data === "string" ? JSON.parse(data) as unknown : data;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function readJsonArray(data: unknown): Record<string, unknown>[] {
  const value = typeof data === "string" ? JSON.parse(data) as unknown : data;
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is Record<string, unknown> => !!item && typeof item === "object" && !Array.isArray(item));
}

function raiseResultError(error: { code?: string; message?: string }): never {
  if (error.message?.includes("monitor_result_fact_bound") || error.message?.includes("monitor_result_page_bound")) {
    throw new MonitorOperationError("RESULT_BOUND", error.message);
  }
  raise(error);
}

function observationFromResultRow(row: Record<string, unknown>): ReturnType<typeof mapMonitorObservation> {
  return mapMonitorObservation({
    ...row,
    payload: {
      version: 1,
      productName: typeof row.product_name === "string" ? row.product_name : null,
      category: typeof row.category_name === "string" ? row.category_name : null,
      price: {
        amount: typeof row.price_amount === "string" ? row.price_amount : null,
        currency: typeof row.currency === "string" ? row.currency : null,
      },
      colorPatternIds: Array.isArray(row.color_pattern_ids) ? row.color_pattern_ids : null,
      colorPatternNames: Array.isArray(row.color_pattern_names) ? row.color_pattern_names : null,
      distinctVariationCount:
        typeof row.distinct_variation_count === "number" ? row.distinct_variation_count : null,
      sizes: Array.isArray(row.sizes) ? row.sizes : null,
      lengths: Array.isArray(row.lengths) ? row.lengths : null,
      imageUrl: typeof row.image_url === "string" ? row.image_url : null,
      thresholdMatch: typeof row.threshold_match === "boolean" ? row.threshold_match : null,
    },
  });
}

function factFromResultRow(row: Record<string, unknown>): MonitorObservationFact {
  return {
    id: String(row.id ?? ""),
    sourceId: String(row.sourceId ?? row.source_id ?? ""),
    familyId: String(row.familyId ?? row.family_id ?? ""),
    observedAt: String(row.observedAt ?? row.observed_at ?? ""),
    reused: row.reused === true,
    thresholdMatch: typeof row.thresholdMatch === "boolean"
      ? row.thresholdMatch
      : typeof row.threshold_match === "boolean"
        ? row.threshold_match
        : null,
    publicObservationId: String(row.publicObservationId ?? row.public_observation_id ?? ""),
    category: typeof row.category === "string" ? row.category : null,
    categoryIds: Array.isArray(row.categoryIds)
      ? row.categoryIds.filter((item): item is string => typeof item === "string")
      : Array.isArray(row.category_ids)
        ? row.category_ids.filter((item): item is string => typeof item === "string")
        : [],
    priceAmount: typeof row.priceAmount === "string"
      ? row.priceAmount
      : typeof row.price_amount === "string"
        ? row.price_amount
        : null,
    currency: typeof row.currency === "string" ? row.currency : null,
    distinctVariationCount:
      typeof row.distinctVariationCount === "number"
        ? row.distinctVariationCount
        : typeof row.distinct_variation_count === "number"
          ? row.distinct_variation_count
          : null,
    colorPatternIds: Array.isArray(row.colorPatternIds)
      ? row.colorPatternIds as string[]
      : Array.isArray(row.color_pattern_ids)
        ? row.color_pattern_ids as string[]
        : null,
  };
}

function mapSharedSource(row: Record<string, unknown>): SharedMonitorSource {
  return {
    id: String(row.id),
    normalizedHost: String(row.normalized_host),
    canonicalUrl: String(row.canonical_url),
    registeredSourceId: String(row.registered_source_id),
    platform: String(row.platform),
    adapterId: String(row.adapter_id),
    adapterVersion: String(row.adapter_version),
    extractionConfig: row.extraction_config as SharedMonitorSource["extractionConfig"],
    discoveryStatus: row.discovery_status as SharedMonitorSource["discoveryStatus"],
    lastDiscoveredAt: typeof row.last_discovered_at === "string" ? row.last_discovered_at : null,
    accessStatus: row.access_status as SharedMonitorSource["accessStatus"],
    retryAfter: typeof row.retry_after === "string" ? row.retry_after : null,
    createdAt: String(row.created_at ?? ""),
    updatedAt: String(row.updated_at ?? ""),
  };
}

function sharedSourceToRow(source: SharedMonitorSource): Record<string, unknown> {
  return {
    id: source.id,
    normalized_host: source.normalizedHost,
    canonical_url: source.canonicalUrl,
    registered_source_id: source.registeredSourceId,
    platform: source.platform,
    adapter_id: source.adapterId,
    adapter_version: source.adapterVersion,
    extraction_config: source.extractionConfig,
    discovery_status: source.discoveryStatus,
    last_discovered_at: source.lastDiscoveredAt,
    access_status: source.accessStatus,
    retry_after: source.retryAfter,
    created_at: source.createdAt,
    updated_at: source.updatedAt,
  };
}

function mapSharedCategory(row: Record<string, unknown>): SharedMonitorCategory {
  return {
    id: String(row.id),
    sourceId: String(row.source_id),
    categoryKey: String(row.category_key),
    displayName: String(row.display_name),
    canonicalUrl: String(row.canonical_url),
    parentCategoryId: typeof row.parent_category_id === "string" ? row.parent_category_id : null,
    parentCategoryKey: typeof row.parent_category_key === "string" ? row.parent_category_key : null,
    discoveredAt: String(row.discovered_at ?? ""),
    discoveryStatus: row.discovery_status as SharedMonitorCategory["discoveryStatus"],
    productFamilyCount: typeof row.product_family_count === "number" ? row.product_family_count : null,
    productFamilyCountBasis: row.product_family_count_basis as SharedMonitorCategory["productFamilyCountBasis"],
    createdAt: String(row.created_at ?? ""),
    updatedAt: String(row.updated_at ?? ""),
  };
}

function reconcileResultFromRpc(data: unknown): SharedCategoryRefreshResult {
  const payload = readJsonObject(data);
  const outcome = payload?.outcome;
  if (
    !payload ||
    (outcome !== "published" && outcome !== "stale" && outcome !== "empty" && outcome !== "already_published") ||
    !Array.isArray(payload.categories)
  ) {
    throw new MonitorOperationError("PERSISTENCE_FAILED", "The request could not be saved.");
  }
  const categories = payload.categories.map((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      throw new MonitorOperationError("PERSISTENCE_FAILED", "The request could not be saved.");
    }
    return mapReconciledCategory(row as Record<string, unknown>);
  });
  const authoritative = outcome === "published" && payload.taxonomyCompleteness === "authoritative";
  return {
    outcome,
    categories,
    taxonomyCompleteness: authoritative ? "authoritative" : "unverified",
    absentCategoriesPreserved: outcome !== "published" || payload.absentCategoriesPreserved !== false,
    freshnessAdvanced: outcome === "published" && payload.freshnessAdvanced === true,
    limitation: authoritative
      ? null
      : outcome === "stale"
        ? MONITOR_STALE_REFRESH_LIMITATION
        : outcome === "already_published"
          ? MONITOR_EQUAL_TIMESTAMP_LIMITATION
          : MONITOR_TAXONOMY_UNVERIFIED_LIMITATION,
  };
}

function requiredText(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new MonitorOperationError("PERSISTENCE_FAILED", "The request could not be saved.");
  }
  return value;
}

function mapReconciledCategory(row: Record<string, unknown>): SharedMonitorCategory {
  const status = row.discoveryStatus ?? row.discovery_status;
  if (status !== "current" && status !== "removed" && status !== "partial") {
    throw new MonitorOperationError("PERSISTENCE_FAILED", "The request could not be saved.");
  }
  return mapSharedCategory({
    id: requiredText(row.id),
    source_id: requiredText(row.sourceId ?? row.source_id),
    category_key: requiredText(row.categoryKey ?? row.category_key),
    display_name: requiredText(row.displayName ?? row.display_name),
    canonical_url: requiredText(row.canonicalUrl ?? row.canonical_url),
    parent_category_id: row.parentCategoryId ?? row.parent_category_id,
    parent_category_key: row.parentCategoryKey ?? row.parent_category_key,
    discovered_at: requiredText(row.discoveredAt ?? row.discovered_at),
    discovery_status: status,
    product_family_count: row.productFamilyCount ?? row.product_family_count,
    product_family_count_basis: row.productFamilyCountBasis ?? row.product_family_count_basis,
    created_at: requiredText(row.createdAt ?? row.created_at),
    updated_at: requiredText(row.updatedAt ?? row.updated_at),
  });
}

function mapPublicObservation(row: Record<string, unknown>): SharedPublicObservation {
  return {
    id: String(row.id),
    sourceId: String(row.source_id),
    registeredSourceId: String(row.registered_source_id),
    familyId: String(row.family_id),
    adapterId: String(row.adapter_id),
    adapterVersion: String(row.adapter_version),
    schemaVersion: typeof row.schema_version === "number" ? row.schema_version : 1,
    productName: typeof row.product_name === "string" ? row.product_name : null,
    canonicalUrl: String(row.canonical_url),
    priceAmount: typeof row.price_amount === "string" ? row.price_amount : null,
    currency: typeof row.currency === "string" ? row.currency : null,
    colorPatternIds: Array.isArray(row.color_pattern_ids) ? row.color_pattern_ids as string[] : null,
    colorPatternNames: Array.isArray(row.color_pattern_names) ? row.color_pattern_names as string[] : null,
    distinctVariationCount:
      typeof row.distinct_variation_count === "number" ? row.distinct_variation_count : null,
    sizes: Array.isArray(row.sizes) ? row.sizes as string[] : null,
    lengths: Array.isArray(row.lengths) ? row.lengths as string[] : null,
    imageUrl: typeof row.image_url === "string" ? row.image_url : null,
    categoryName: typeof row.category_name === "string" ? row.category_name : null,
    observedAt: String(row.observed_at ?? ""),
    provenance: row.provenance as SharedPublicObservation["provenance"],
    contentKey: String(row.content_key),
    createdAt: String(row.created_at ?? ""),
  };
}

function publicObservationToRow(observation: SharedPublicObservation): Record<string, unknown> {
  return {
    id: observation.id,
    source_id: observation.sourceId,
    registered_source_id: observation.registeredSourceId,
    family_id: observation.familyId,
    adapter_id: observation.adapterId,
    adapter_version: observation.adapterVersion,
    schema_version: observation.schemaVersion,
    product_name: observation.productName,
    canonical_url: observation.canonicalUrl,
    price_amount: observation.priceAmount,
    currency: observation.currency,
    color_pattern_ids: observation.colorPatternIds,
    color_pattern_names: observation.colorPatternNames,
    distinct_variation_count: observation.distinctVariationCount,
    sizes: observation.sizes,
    lengths: observation.lengths,
    image_url: observation.imageUrl,
    observed_at: observation.observedAt,
    provenance: observation.provenance,
    content_key: observation.contentKey,
    created_at: observation.createdAt,
  };
}

function mapDiscoveryCoverage(row: Record<string, unknown>): SharedDiscoveryCoverage {
  return {
    id: String(row.id),
    sourceId: String(row.source_id),
    scopeKind: row.scope_kind as SharedDiscoveryCoverage["scopeKind"],
    categoryId: typeof row.category_id === "string" ? row.category_id : null,
    scopeKey: String(row.scope_key),
    status: row.status as SharedDiscoveryCoverage["status"],
    adapterId: String(row.adapter_id),
    adapterVersion: String(row.adapter_version),
    schemaVersion: typeof row.schema_version === "number" ? row.schema_version : 1,
    discoveredAt: String(row.discovered_at ?? ""),
    familyIds: Array.isArray(row.family_ids) ? row.family_ids.filter((item): item is string => typeof item === "string") : [],
    familyCount: typeof row.family_count === "number" ? row.family_count : 0,
    createdAt: String(row.created_at ?? ""),
  };
}

function discoveryCoverageToRow(coverage: SharedDiscoveryCoverage): Record<string, unknown> {
  return {
    id: coverage.id,
    source_id: coverage.sourceId,
    scope_kind: coverage.scopeKind,
    category_id: coverage.categoryId,
    scope_key: coverage.scopeKey,
    status: coverage.status,
    adapter_id: coverage.adapterId,
    adapter_version: coverage.adapterVersion,
    schema_version: coverage.schemaVersion,
    discovered_at: coverage.discoveredAt,
    family_ids: coverage.familyIds,
    family_count: coverage.familyCount,
    created_at: coverage.createdAt,
  };
}

function weeklyIndicatorToRow(record: WeeklyIndicatorRecord): Record<string, unknown> {
  return {
    id: record.id,
    organization_id: record.organizationId ?? null,
    source_id: record.sourceId,
    registered_source_id: record.registeredSourceId,
    record_kind: record.recordKind,
    family_id: record.familyId,
    canonical_url: record.canonicalUrl,
    cycle_key: record.cycleKey,
    scheduled_window_start: record.scheduledWindowStart,
    scheduled_window_end: record.scheduledWindowEnd,
    acquired_at: record.acquiredAt,
    reused_at: record.reusedAt,
    observation_outcome: record.observationOutcome,
    coverage_status: record.coverageStatus,
    category_keys: record.categoryKeys,
    payload: record.payload,
    finalized_at: record.finalizedAt,
    created_at: record.createdAt,
    updated_at: record.updatedAt,
  };
}

function mapWeeklyIndicator(row: Record<string, unknown>): WeeklyIndicatorRecord {
  const kind = row.record_kind;
  const payload = row.payload;
  if ((kind !== "product" && kind !== "manifest") || !payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new MonitorOperationError("PERSISTENCE_FAILED", "The request could not be saved.");
  }
  const categoryKeys = Array.isArray(row.category_keys)
    ? row.category_keys.filter((item): item is string => typeof item === "string")
    : [];
  const base = {
    id: String(row.id),
    organizationId: typeof row.organization_id === "string" ? row.organization_id : null,
    sourceId: String(row.source_id),
    registeredSourceId: String(row.registered_source_id),
    cycleKey: String(row.cycle_key),
    scheduledWindowStart: typeof row.scheduled_window_start === "string" ? row.scheduled_window_start : null,
    scheduledWindowEnd: typeof row.scheduled_window_end === "string" ? row.scheduled_window_end : null,
    acquiredAt: typeof row.acquired_at === "string" ? row.acquired_at : null,
    reusedAt: typeof row.reused_at === "string" ? row.reused_at : null,
    categoryKeys,
    finalizedAt: typeof row.finalized_at === "string" ? row.finalized_at : null,
    createdAt: String(row.created_at ?? ""),
    updatedAt: String(row.updated_at ?? ""),
  };
  if (kind === "manifest") {
    return {
      ...base,
      recordKind: "manifest",
      familyId: null,
      canonicalUrl: null,
      observationOutcome: null,
      coverageStatus: row.coverage_status as WeeklyIndicatorRecord["coverageStatus"],
      payload: payload as WeeklyManifestPayload,
    };
  }
  return {
    ...base,
    recordKind: "product",
    familyId: String(row.family_id),
    canonicalUrl: String(row.canonical_url),
    observationOutcome: row.observation_outcome as Extract<
      WeeklyIndicatorRecord,
      { recordKind: "product" }
    >["observationOutcome"],
    coverageStatus: row.coverage_status as Extract<
      WeeklyIndicatorRecord,
      { recordKind: "product" }
    >["coverageStatus"],
    payload: payload as WeeklyProductPayload,
  };
}

function mapWeeklyDemand(row: Record<string, unknown>): WeeklyDemandMonitor {
  const monitor = mapSavedMonitor(row);
  const joined = row.organizations;
  let plan = "";
  if (joined && typeof joined === "object" && !Array.isArray(joined)) {
    const value = (joined as { athena_plan?: unknown }).athena_plan;
    plan = typeof value === "string" ? value : "";
  } else if (Array.isArray(joined) && joined[0] && typeof joined[0] === "object") {
    const value = (joined[0] as { athena_plan?: unknown }).athena_plan;
    plan = typeof value === "string" ? value : "";
  }
  return {
    organizationId: monitor.organizationId,
    monitorId: monitor.id,
    plan,
    configuration: monitor.configuration,
  };
}

function withWeeklyOrganization<T extends { eq: (column: string, value: string) => T; is: (column: string, value: null) => T }>(
  query: T,
  organizationId: string | null,
): T {
  return organizationId ? query.eq("organization_id", organizationId) : query.is("organization_id", null);
}

async function readWeeklyManifest(
  supabase: SupabaseLike,
  sourceId: string,
  cycleKey: string,
  categoryKey: string,
  organizationId: string | null = null,
): Promise<WeeklyManifestRecord | null> {
  const result = await withWeeklyOrganization(
    supabase
      .from(WEEKLY_INDICATORS_TABLE)
      .select("*")
      .eq("source_id", sourceId)
      .eq("cycle_key", cycleKey)
      .eq("record_kind", "manifest")
      .contains("category_keys", [categoryKey]),
    organizationId,
  ).maybeSingle();
  if (result.error) raise(result.error);
  const row = readMonitorRpcRow(result.data);
  if (!row) return null;
  const mapped = mapWeeklyIndicator(row);
  return mapped.recordKind === "manifest" ? mapped : null;
}

async function updateOpenWeeklyManifest(
  supabase: SupabaseLike,
  existing: WeeklyManifestRecord,
  next: WeeklyManifestRecord,
): Promise<WeeklyManifestRecord | null> {
  const updated = await supabase
    .from(WEEKLY_INDICATORS_TABLE)
    .update(weeklyIndicatorToRow(next))
    .eq("id", existing.id)
    .eq("source_id", existing.sourceId)
    .eq("updated_at", existing.updatedAt)
    .is("finalized_at", null)
    .select("*")
    .maybeSingle();
  if (updated.error) raise(updated.error);
  const row = readMonitorRpcRow(updated.data);
  if (!row) return null;
  const mapped = mapWeeklyIndicator(row);
  return mapped.recordKind === "manifest" ? mapped : null;
}

async function readWeeklyIndicator(
  supabase: SupabaseLike,
  record: WeeklyIndicatorRecord,
): Promise<WeeklyIndicatorRecord | null> {
  let query = withWeeklyOrganization(
    supabase
      .from("athena_monitor_weekly_indicators")
      .select("*")
      .eq("source_id", record.sourceId)
      .eq("cycle_key", record.cycleKey)
      .eq("record_kind", record.recordKind),
    record.organizationId ?? null,
  );
  query = record.familyId == null ? query.is("family_id", null) : query.eq("family_id", record.familyId);
  query = query.contains("category_keys", record.categoryKeys);
  const result = await query.maybeSingle();
  if (result.error) raise(result.error);
  const row = readMonitorRpcRow(result.data);
  return row ? mapWeeklyIndicator(row) : null;
}
