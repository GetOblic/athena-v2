/**
 * SOURCE CONTRACT ONLY.
 * These tests read the Monitor migration and adapter as text.
 * They do not open a PostgreSQL connection and they do not apply SQL.
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { readMonitorRpcInteger, readMonitorRpcRow } from "../../services/monitor/monitorRecords";

const ROOT = process.cwd();
const MIGRATION_NAME = "20261124000001_create_athena_monitors.sql";
const RECONCILE_NAME = "20261126000001_reconcile_athena_monitor_source_categories.sql";
const COMPANION_NAME = "20261201180000_browser_companion.sql";
const COMPANION_RECOVERY_NAME = "20261202150000_recover_browser_companion_jobs.sql";
const COVERAGE_REQUEST_NAME = "20261206230000_create_athena_intelligence_coverage_requests.sql";
const RETAILER_RECOVERY_NAME = "20261207033000_preserve_companion_retailer_coverage.sql";
const WEEKLY_INDICATOR_NAME = "20261209170000_create_athena_monitor_weekly_indicators.sql";
const WEEKLY_PRIVILEGE_NAME = "20261209201500_restrict_weekly_indicator_service_role.sql";
const WEEKLY_CATEGORY_IDENTITY_NAME = "20261209214500_weekly_indicator_category_identity.sql";
const WEEKLY_ORGANIZATION_SCOPE_NAME = "20261210145000_weekly_indicator_organization_scope.sql";
const BROWSER_ENRICHMENT_NAME = "20261210191500_browser_observation_enrichment.sql";
const SOURCE_IDENTITY_NAME = "20261211011000_extend_athena_monitor_sources_identity.sql";
const VTEX_IDENTITY_NAME = "20261227170000_extend_athena_monitor_sources_identity_vtex.sql";
const MANDS_IDENTITY_NAME = "20261227180000_extend_athena_monitor_sources_identity_mands_ssr.sql";
const WEEKLY_PAYLOAD_NAME = "20261230143000_increase_weekly_payload_limit.sql";
const FEEDBACK_NAME = "20261230220000_create_athena_monitor_analysis_feedback.sql";
const MIGRATION = `supabase/migrations/${MIGRATION_NAME}`;
const ORIGINAL_MIGRATION_SHA256 = "6a4865a833a5f62f95ba1bb5d5feafc9fb0105dd29ff705341f152c99b8d6529";

function read(relativePath: string): string {
  return readFileSync(join(ROOT, relativePath), "utf8");
}

describe("Monitor schema source contract — not a PostgreSQL runtime test", () => {
  const sql = read(MIGRATION);

  it("does not connect to a database or apply the migration", () => {
    assert.equal(existsSync(join(ROOT, MIGRATION)), true);
    assert.match(sql, /Do not apply this file from application code/i);
    assert.doesNotMatch(sql, /postgres:\/\//i);
    assert.doesNotMatch(sql, /\bdblink\b/i);
    assert.equal(process.env.MONITOR_RUN_POSTGRES, undefined);
    const names = readdirSync(join(ROOT, "supabase/migrations")).filter((name) => name.endsWith(".sql"));
    assert.equal(names.filter((name) => name.includes("athena_monitor")).length, 7);
    assert.deepEqual(names.filter((name) => name > MIGRATION_NAME), [
      RECONCILE_NAME,
      COMPANION_NAME,
      COMPANION_RECOVERY_NAME,
      COVERAGE_REQUEST_NAME,
      RETAILER_RECOVERY_NAME,
      WEEKLY_INDICATOR_NAME,
      WEEKLY_PRIVILEGE_NAME,
      WEEKLY_CATEGORY_IDENTITY_NAME,
      WEEKLY_ORGANIZATION_SCOPE_NAME,
      BROWSER_ENRICHMENT_NAME,
      SOURCE_IDENTITY_NAME,
      VTEX_IDENTITY_NAME,
      MANDS_IDENTITY_NAME,
      WEEKLY_PAYLOAD_NAME,
      FEEDBACK_NAME,
    ]);
    assert.equal(
      createHash("sha256").update(readFileSync(join(ROOT, MIGRATION))).digest("hex"),
      ORIGINAL_MIGRATION_SHA256,
    );
    const enrichment = read(`supabase/migrations/${BROWSER_ENRICHMENT_NAME}`);
    assert.match(enrichment, /Do not apply this file to production from application code/i);
    assert.match(enrichment, /create or replace function public\.reject_athena_monitor_observation_mutation/);
    assert.doesNotMatch(enrichment, /\bdrop\s+/i);
    assert.doesNotMatch(enrichment, /\bdelete\s+from\b/i);
    assert.doesNotMatch(enrichment, /postgres:\/\//i);
  });

  it("locks the open parent job and allows only a browserEvidence variant merge", () => {
    const enrichment = read(`supabase/migrations/${BROWSER_ENRICHMENT_NAME}`);
    assert.match(enrichment, /security definer/);
    assert.match(enrichment, /set search_path = pg_catalog, public, pg_temp/);
    assert.doesNotMatch(enrichment, /set search_path = public\b/);
    assert.match(
      enrichment,
      /from public\.athena_monitor_jobs[\s\S]*?organization_id = new\.organization_id[\s\S]*?monitor_id = new\.monitor_id[\s\S]*?for update;/,
    );
    assert.doesNotMatch(enrichment, /for update skip locked/i);
    assert.match(enrichment, /old\.observation_payload - 'browserEvidence'/);
    assert.match(enrichment, /new\.observation_payload - 'browserEvidence'/);
    assert.match(enrichment, /array\['popularity', 'v', 'variants'\]/);
    assert.match(enrichment, /jsonb_array_length\(new_evidence -> 'variants'\) > 80/);
    assert.match(
      enrichment,
      /'colorId',\s*'optionId',\s*'lengthId',\s*'state',\s*'values',\s*'observedAt'/,
    );
    assert.match(enrichment, /'AVAILABLE',\s*'UNAVAILABLE',\s*'UNKNOWN',\s*'CONFLICTING'/);
    assert.match(
      enrichment,
      /'complete',\s*'denominator',\s*'enumeratedCards',\s*'position',\s*'ruleId',\s*'sortConfirmed'/,
    );
    assert.match(enrichment, /new_evidence -> 'popularity' is distinct from old_evidence -> 'popularity'/);
    assert.match(enrichment, /acquisition_channel = 'browser_companion'/);
    assert.match(enrichment, /parent_status in \('queued', 'processing'\)/);
    assert.match(enrichment, /raise exception 'monitor_observation_immutable'/);
    assert.match(enrichment, /TG_TABLE_NAME = 'athena_monitor_observations'/);
    for (const column of [
      "id",
      "organization_id",
      "monitor_id",
      "job_id",
      "source_id",
      "family_id",
      "product_url",
      "threshold_match",
      "public_observation_id",
      "reused",
      "category_ids",
      "discovery_coverage_id",
      "created_at",
      "acquisition_channel",
      "parser_version",
      "acquisition_provenance",
    ]) {
      assert.match(
        enrichment,
        new RegExp(`new\\.${column} is not distinct from old\\.${column}`),
      );
    }
    assert.doesNotMatch(enrichment, /athena_monitor_public_observations'/);
    assert.doesNotMatch(enrichment, /\bgrant\s+execute\b/i);
    assert.doesNotMatch(enrichment, /\bdrop\s+/i);
    assert.doesNotMatch(enrichment, /\bdelete\s+from\b/i);
  });

  it("keeps finished retailer coverage in the corrective recovery function", () => {
    const sql = read(`supabase/migrations/${RETAILER_RECOVERY_NAME}`);
    assert.match(sql, /create or replace function public\.recover_athena_monitor_jobs\(\)/);
    assert.match(sql, /returns integer/);
    assert.match(sql, /security definer/);
    assert.match(sql, /set search_path = public/);
    assert.match(sql, /for update of candidate skip locked/);
    assert.match(sql, /'completed', 'partial', 'failed', 'blocked', 'cancelled'/);
    assert.match(sql, /retailerOutcomes/);
    assert.match(sql, /COLLECTION_INTERRUPTED/);
    assert.doesNotMatch(sql, /last_successful_job_id\s*=/);
    assert.doesNotMatch(sql, /update\s+public\.athena_monitors/i);
    assert.doesNotMatch(sql, /\bcreate\s+table\b/i);
    assert.doesNotMatch(sql, /\balter\s+table\b/i);
    assert.doesNotMatch(sql, /\bdrop\s+/i);
    assert.match(sql, /revoke all on function public\.recover_athena_monitor_jobs\(\) from public/);
    assert.match(sql, /revoke all on function public\.recover_athena_monitor_jobs\(\) from anon/);
    assert.match(sql, /revoke all on function public\.recover_athena_monitor_jobs\(\) from authenticated/);
    assert.match(sql, /grant execute on function public\.recover_athena_monitor_jobs\(\) to service_role/);
    assert.doesNotMatch(sql, /create or replace function public\.(?!recover_athena_monitor_jobs)/);
  });

  it("keeps the private tables and adds shared website intelligence without client policies", () => {
    assert.equal((sql.match(/\bcreate\s+table\s+if\s+not\s+exists\b/gi) ?? []).length, 7);
    const privateTables = ["athena_monitors", "athena_monitor_jobs", "athena_monitor_observations"];
    const sharedTables = [
      "athena_monitor_sources",
      "athena_monitor_source_categories",
      "athena_monitor_public_observations",
      "athena_monitor_discovery_coverage",
    ];
    for (const table of [...privateTables, ...sharedTables]) {
      assert.match(sql, new RegExp(`create table if not exists ${table}\\b`));
      assert.match(sql, new RegExp(`alter table ${table} enable row level security`));
      assert.match(sql, new RegExp(`revoke all on table ${table} from public`));
      assert.match(sql, new RegExp(`revoke all on table ${table} from anon`));
      assert.match(sql, new RegExp(`revoke all on table ${table} from authenticated`));
      assert.match(sql, new RegExp(`grant all on table ${table} to service_role`));
    }
    for (const table of sharedTables) {
      const body = sql.match(new RegExp(`create table if not exists ${table} \\(([\\s\\S]*?)\\n\\);`));
      assert.ok(body?.[1]);
      assert.doesNotMatch(body?.[1] ?? "", /\borganization_id\s+(uuid|text|bigint)\b/);
    }
    assert.match(
      sql,
      /foreign key \(monitor_id, organization_id\)\s+references athena_monitors \(id, organization_id\)/i,
    );
    assert.match(
      sql,
      /foreign key \(job_id, monitor_id, organization_id\)\s+references athena_monitor_jobs \(id, monitor_id, organization_id\)/i,
    );
    assert.match(sql, /public_observation_id uuid not null references athena_monitor_public_observations\(id\)/);
    assert.match(sql, /public_observation_id_rejected/);
    assert.match(sql, /batch_deadline_at/);
    assert.match(sql, /request_timeout_ms/);
    assert.doesNotMatch(sql, /\bcreate\s+policy\b/i);
    assert.doesNotMatch(sql, /\bgrant\s+[a-z,\s]+\s+to\s+(anon|authenticated)\b/i);
    assert.doesNotMatch(sql, /\bdrop\s+table\b/i);
    assert.doesNotMatch(sql, /\btruncate\b/i);
    assert.doesNotMatch(sql, /\bdelete\s+from\b/i);
    assert.doesNotMatch(sql, /\balter\s+table\s+(public\.)?organizations\b/i);
    assert.doesNotMatch(sql, /\balter\s+table\s+(public\.)?athena_generation_jobs\b/i);
    const inserts = [...sql.matchAll(/\binsert\s+into\s+((?:public\.)?athena_monitor_[a-z_]+)/gi)].map(
      (match) => match[1] ?? "",
    );
    assert.ok(inserts.length >= 2);
    assert.ok(inserts.every((target) => target.startsWith("public.athena_monitor_")));
  });

  it("defines the lifecycle fence, immutable snapshot, and idempotent observation identity", () => {
    assert.match(sql, /status in \([\s\S]*'queued'[\s\S]*'processing'[\s\S]*'completed'[\s\S]*'partial'[\s\S]*'failed'[\s\S]*'blocked'[\s\S]*'cancelled'/);
    assert.match(sql, /where status in \('queued', 'processing'\)/);
    assert.match(sql, /cancellation_requested_at is null/);
    assert.match(sql, /claim_expires_at < v_now/);
    assert.match(sql, /claim_token = p_claim_token/);
    assert.match(sql, /claim_expires_at > v_now/);
    assert.match(sql, /on conflict \(job_id, source_id, family_id\) do nothing/i);
    assert.match(sql, /monitor_observation_immutable/);
    assert.match(sql, /monitor_job_snapshot_immutable/);
    assert.match(sql, /p_status = 'completed'/);
    assert.match(sql, /last_successful_job_id = v_job\.id/);
    assert.match(sql, /for update skip locked/i);
    assert.match(sql, /athena_monitor_observations_result_page_idx/);
    assert.match(sql, /monitor_result_page_bound/);
    assert.match(sql, /monitor_result_fact_bound/);
    assert.match(sql, /p_page_size > 24/);
    assert.match(sql, /category_name/);
    assert.match(sql, /rawHtml/);
    assert.doesNotMatch(sql, /\bhtml_body\b|\braw_html\b|\bbytea\b/i);
    for (const name of [
      "claim_athena_monitor_job",
      "heartbeat_athena_monitor_job",
      "publish_athena_monitor_observations",
      "yield_athena_monitor_job",
      "finalize_athena_monitor_job",
      "request_athena_monitor_job_cancellation",
      "recover_athena_monitor_jobs",
      "page_athena_monitor_observations",
      "list_athena_monitor_observation_facts",
      "get_athena_monitor_observations_by_ids",
    ]) {
      assert.match(sql, new RegExp(`revoke all on function public\\.${name}\\b`));
      assert.match(sql, new RegExp(`grant execute on function public\\.${name}\\b`));
    }
  });

  it("keeps the Supabase adapter on organization filters and SQL functions", () => {
    const adapter = read("services/monitor/monitorSupabaseStore.ts");
    assert.match(adapter, /claim_athena_monitor_job/);
    assert.match(adapter, /publish_athena_monitor_observations/);
    assert.match(adapter, /finalize_athena_monitor_job/);
    assert.match(adapter, /\.eq\("organization_id"/);
    assert.match(adapter, /does not connect/i);
    assert.doesNotMatch(adapter, /athenaWorker|ecosystem\.config|playwright|openai/i);
    const domain = readdirSync(join(ROOT, "services/monitor"))
      .filter((name) => name.endsWith(".ts"))
      .map((name) => read(`services/monitor/${name}`))
      .join("\n");
    assert.doesNotMatch(domain, /playwright|crawlee|openai|anthropic|generateText/);
    assert.equal(readMonitorRpcRow([{ id: null }]), null);
    assert.equal(readMonitorRpcRow({ id: "job-1", status: "processing" })?.id, "job-1");
    assert.equal(readMonitorRpcInteger(null), null);
    assert.equal(readMonitorRpcInteger(2), 2);
    assert.match(adapter, /reconcile_athena_monitor_source_categories/);
    assert.doesNotMatch(adapter, /from\("athena_monitor_source_categories"\)[\s\S]{0,80}\.(insert|update|delete)\(/);
  });

  it("keeps the additive category publication function server-side", () => {
    const sql = read(`supabase/migrations/${RECONCILE_NAME}`);
    assert.match(sql, /reconcile_athena_monitor_source_categories/);
    assert.match(sql, /for update/);
    assert.match(sql, /security invoker/i);
    assert.match(sql, /set search_path = pg_catalog, public/);
    assert.match(sql, /revoke all on function public\.reconcile_athena_monitor_source_categories\(uuid, timestamptz, boolean, jsonb\) from public/);
    assert.match(sql, /revoke all on function public\.reconcile_athena_monitor_source_categories\(uuid, timestamptz, boolean, jsonb\) from anon/);
    assert.match(sql, /revoke all on function public\.reconcile_athena_monitor_source_categories\(uuid, timestamptz, boolean, jsonb\) from authenticated/);
    assert.match(sql, /grant execute on function public\.reconcile_athena_monitor_source_categories\(uuid, timestamptz, boolean, jsonb\) to service_role/);
    assert.doesNotMatch(sql, /\bdelete\s+from\b/i);
    assert.doesNotMatch(sql, /\bdrop\s+table\b/i);
    assert.doesNotMatch(sql, /organization_id/i);
    assert.doesNotMatch(sql, /^\s*execute\s+/im);
    assert.doesNotMatch(sql, /athena_monitors|athena_monitor_jobs|athena_monitor_observations|athena_monitor_discovery_coverage|athena_monitor_public_observations/);
  });

  it("adds private analysis feedback without changing existing Monitor tables", () => {
    const sql = read(`supabase/migrations/${FEEDBACK_NAME}`);
    const jobs = read(MIGRATION);
    assert.match(jobs, /constraint athena_monitor_jobs_identity_key unique \(id, monitor_id, organization_id\)/);
    assert.match(sql, /Do not apply this file from application code/i);
    assert.match(sql, /to_regclass\('public\.athena_monitor_analysis_feedback'\) is not null/);
    assert.match(sql, /refuse silent acceptance of an existing relation/);
    assert.match(sql, /create table public\.athena_monitor_analysis_feedback/);
    assert.doesNotMatch(sql, /create table if not exists public\.athena_monitor_analysis_feedback/);
    assert.match(sql, /unique \(user_id, job_id\)/);
    assert.match(
      sql,
      /foreign key \(job_id, monitor_id, organization_id\)\s+references public\.athena_monitor_jobs \(id, monitor_id, organization_id\)\s+on delete cascade/i,
    );
    assert.match(sql, /references public\.organizations\(id\) on delete cascade/);
    assert.match(sql, /references auth\.users\(id\) on delete cascade/);
    assert.match(sql, /rating in \('useful', 'not_quite'\)/);
    assert.match(sql, /char_length\(comment\) between 1 and 2000/);
    assert.match(sql, /comment = btrim\(comment\)/);
    assert.equal(
      sql.includes("comment !~ E'[\\\\x01-\\\\x08\\\\t\\\\x0B\\\\x0C\\\\x0E-\\\\x1F\\\\x7F-\\\\x9F]'"),
      true,
    );
    assert.equal(sql.includes("x00"), false);
    assert.match(sql, /athena_monitor_analysis_feedback_organization_created_idx/);
    assert.match(sql, /athena_monitor_analysis_feedback_monitor_created_idx/);
    assert.match(sql, /athena_monitor_analysis_feedback_job_idx/);
    assert.match(sql, /athena_monitor_analysis_feedback_rating_created_idx/);
    assert.match(sql, /athena_monitor_analysis_feedback_created_idx/);
    assert.match(sql, /alter table public\.athena_monitor_analysis_feedback enable row level security/);
    assert.match(sql, /revoke all on table public\.athena_monitor_analysis_feedback from public/);
    assert.match(sql, /revoke all on table public\.athena_monitor_analysis_feedback from anon/);
    assert.match(sql, /revoke all on table public\.athena_monitor_analysis_feedback from authenticated/);
    assert.match(sql, /grant all on table public\.athena_monitor_analysis_feedback to service_role/);
    assert.match(sql, /Cascading deletion removes historical feedback from later statistics/);
    assert.doesNotMatch(sql, /\bcreate\s+(or replace\s+)?function\b/i);
    assert.doesNotMatch(sql, /\bcreate\s+trigger\b/i);
    assert.doesNotMatch(sql, /\bcreate\s+policy\b/i);
    assert.doesNotMatch(sql, /\balter\s+table\s+(public\.)?athena_monitor_jobs\b/i);
    assert.doesNotMatch(sql, /\balter\s+table\s+(public\.)?athena_monitors\b/i);
    assert.doesNotMatch(sql, /\bdrop\s+table\b/i);
    assert.doesNotMatch(sql, /postgres:\/\//i);
  });
});
