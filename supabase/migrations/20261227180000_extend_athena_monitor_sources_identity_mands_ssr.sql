-- Athena V3 MONITOR-7 M7.5D.
-- Extends public.athena_monitor_sources_identity_chk so platform mands-ssr is
-- permitted when adapter_id equals platform.
-- The registered_source_id, adapter_version, adapter_id, solusquare, sfra,
-- shopify, and vtex predicates stay in this constraint.
-- Host, status, extraction-config, nullability, and unique safeguards stay
-- on their existing constraints and columns. This file does not alter them.
-- Replaces only athena_monitor_sources_identity_chk.
-- Adding the constraint checks every existing source row before commit.
-- Any error aborts the transaction. The following COMMIT then rolls back,
-- so a failed statement cannot leave the old constraint dropped.
-- No row changes, category seeds, source rows, tables, or privileges.
-- Source migration only. Do not apply this file to production from application code.
-- The guard below refuses any definition other than the verified production
-- identity check, and refuses a table that already has mands-ssr rows.
-- Do not run this script again. This file does not change the production migration ledger.
-- Run this file as one script.
--
-- Verified production definition from M7.4F.2B, preserved except for the
-- additive mands-ssr membership:
--   CHECK (((registered_source_id ~ '^[a-z0-9-]{1,64}$'::text) AND (platform = ANY (ARRAY['solusquare'::text, 'sfra'::text, 'shopify'::text, 'vtex'::text])) AND (adapter_id = platform) AND ((char_length(adapter_version) >= 1) AND (char_length(adapter_version) <= 32))))
--
-- Expected replacement definition:
--   CHECK (((registered_source_id ~ '^[a-z0-9-]{1,64}$'::text) AND (platform = ANY (ARRAY['solusquare'::text, 'sfra'::text, 'shopify'::text, 'vtex'::text, 'mands-ssr'::text])) AND (adapter_id = platform) AND ((char_length(adapter_version) >= 1) AND (char_length(adapter_version) <= 32))))
--
-- Read-only preflight, later database gate only. Do not run from application code:
--   select con.conname, con.convalidated, pg_get_constraintdef(con.oid)
--   from pg_constraint con
--   join pg_class rel on rel.oid = con.conrelid
--   join pg_namespace nsp on nsp.oid = rel.relnamespace
--   where nsp.nspname = 'public'
--     and rel.relname = 'athena_monitor_sources'
--     and con.conname = 'athena_monitor_sources_identity_chk';
--   Expect the verified vtex definition above and no mands-ssr membership.
--   Also confirm no athena_monitor_sources row already uses platform mands-ssr.
--   Capture the current source row count. Do not assume a previous count.
--
-- Post-migration verification, later database gate only:
--   the same constraint query must show a validated check whose definition
--   is exactly the expected replacement above.
--   The source row count must equal the count captured under lock.
--
-- Rollback prerequisites:
--   restore the verified vtex definition.
--   Database constraint contraction is refused while any
--   athena_monitor_sources row still has platform mands-ssr.
--   Application rollback remains backward-compatible and does not require
--   contracting this constraint while mands-ssr rows exist.
--   Existing rows stay.

begin;

set local lock_timeout = '5s';
set local statement_timeout = '15s';

lock table public.athena_monitor_sources in access exclusive mode;

do $identity_guard$
declare
  definition text;
  validated boolean;
  source_count integer;
  mands_count integer;
begin
  select pg_get_constraintdef(con.oid), con.convalidated
    into definition, validated
  from pg_constraint con
  join pg_class rel on rel.oid = con.conrelid
  join pg_namespace nsp on nsp.oid = rel.relnamespace
  where nsp.nspname = 'public'
    and rel.relname = 'athena_monitor_sources'
    and con.conname = 'athena_monitor_sources_identity_chk'
    and con.contype = 'c';

  if definition is null or validated is not true then
    raise exception 'athena_monitor_sources_identity_chk is missing or not a validated check';
  end if;

  if definition is distinct from 'CHECK (((registered_source_id ~ ''^[a-z0-9-]{1,64}$''::text) AND (platform = ANY (ARRAY[''solusquare''::text, ''sfra''::text, ''shopify''::text, ''vtex''::text])) AND (adapter_id = platform) AND ((char_length(adapter_version) >= 1) AND (char_length(adapter_version) <= 32))))' then
    raise exception 'refusing to replace athena_monitor_sources_identity_chk because its definition is not the verified production identity check';
  end if;

  select count(*) into source_count from public.athena_monitor_sources;
  select count(*) into mands_count
  from public.athena_monitor_sources
  where platform = 'mands-ssr';

  if mands_count <> 0 then
    raise exception 'refusing to replace athena_monitor_sources_identity_chk because mands-ssr rows already exist';
  end if;

  perform set_config('athena.mands_ssr_identity_source_count', source_count::text, true);
end
$identity_guard$;

alter table public.athena_monitor_sources
  drop constraint athena_monitor_sources_identity_chk;

alter table public.athena_monitor_sources
  add constraint athena_monitor_sources_identity_chk
  check (
    registered_source_id ~ '^[a-z0-9-]{1,64}$'
    and platform in ('solusquare', 'sfra', 'shopify', 'vtex', 'mands-ssr')
    and adapter_id = platform
    and char_length(adapter_version) between 1 and 32
  );

do $identity_replaced$
declare
  definition text;
  validated boolean;
  source_count integer;
  expected_count integer;
begin
  select pg_get_constraintdef(con.oid), con.convalidated
    into definition, validated
  from pg_constraint con
  join pg_class rel on rel.oid = con.conrelid
  join pg_namespace nsp on nsp.oid = rel.relnamespace
  where nsp.nspname = 'public'
    and rel.relname = 'athena_monitor_sources'
    and con.conname = 'athena_monitor_sources_identity_chk'
    and con.contype = 'c';

  if validated is not true
     or definition is distinct from 'CHECK (((registered_source_id ~ ''^[a-z0-9-]{1,64}$''::text) AND (platform = ANY (ARRAY[''solusquare''::text, ''sfra''::text, ''shopify''::text, ''vtex''::text, ''mands-ssr''::text])) AND (adapter_id = platform) AND ((char_length(adapter_version) >= 1) AND (char_length(adapter_version) <= 32))))' then
    raise exception 'athena_monitor_sources_identity_chk was not replaced by the expected validated mands-ssr identity check';
  end if;

  expected_count := current_setting('athena.mands_ssr_identity_source_count')::integer;
  select count(*) into source_count from public.athena_monitor_sources;
  if source_count is distinct from expected_count then
    raise exception 'athena_monitor_sources row count changed during identity constraint replacement';
  end if;
end
$identity_replaced$;

commit;
