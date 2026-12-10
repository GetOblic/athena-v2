-- Monitor-6 M6.3D4 production SQL.
-- Run in the production Supabase SQL Editor.
-- Run each numbered section by itself. Do not run the recovery section.
-- Section 3 is the exact migration 20261210145000_weekly_indicator_organization_scope.sql.
-- Disposable database execution was not performed. That release risk is accepted.
--
-- Stop after section 1 unless every expected result below is true:
--   organization_id column is absent
--   private organization rows cannot exist
--   weekly row count is recorded for the later comparison
--   public evidence is the current weekly rows
--   RLS is enabled and service_role still has select, insert, and update only

-- =============================================================================
-- 1. READ-ONLY PREFLIGHT
-- =============================================================================

select
  count(*) as weekly_rows,
  count(*) filter (where record_kind = 'manifest') as manifests,
  count(*) filter (where record_kind = 'product') as products,
  count(*) filter (where registered_source_id = 'toscane') as toscane_rows,
  count(*) filter (where coverage_status = 'complete') as complete_rows,
  count(*) filter (where finalized_at is not null) as finalized_rows,
  md5(coalesce(string_agg(id::text, ',' order by id), '')) as id_checksum
from public.athena_monitor_weekly_indicators;

select registered_source_id, record_kind, coverage_status, count(*) as rows
from public.athena_monitor_weekly_indicators
group by registered_source_id, record_kind, coverage_status
order by registered_source_id, record_kind, coverage_status;

select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name = 'athena_monitor_weekly_indicators'
order by ordinal_position;

select count(*) as organization_id_columns
from information_schema.columns
where table_schema = 'public'
  and table_name = 'athena_monitor_weekly_indicators'
  and column_name = 'organization_id';

select con.conname, con.contype, pg_get_constraintdef(con.oid) as definition
from pg_constraint con
join pg_class rel on rel.oid = con.conrelid
join pg_namespace nsp on nsp.oid = rel.relnamespace
where nsp.nspname = 'public'
  and rel.relname = 'athena_monitor_weekly_indicators'
order by con.conname;

select indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and tablename = 'athena_monitor_weekly_indicators'
order by indexname;

select c.relrowsecurity as rls_enabled, c.relforcerowsecurity as rls_forced
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname = 'athena_monitor_weekly_indicators';

select pol.polname
from pg_policy pol
join pg_class rel on rel.oid = pol.polrelid
join pg_namespace nsp on nsp.oid = rel.relnamespace
where nsp.nspname = 'public'
  and rel.relname = 'athena_monitor_weekly_indicators'
order by pol.polname;

select grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name = 'athena_monitor_weekly_indicators'
order by grantee, privilege_type;

-- Expected before continuing:
-- organization_id_columns = 0. That is the absence of private organization rows.
-- rls_enabled = true.
-- no policy rows.
-- service_role privileges are select, insert, and update. Delete is absent.
-- anon, authenticated, and public have no privileges.

do $$
declare
  column_present boolean;
  private_rows bigint;
begin
  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'athena_monitor_weekly_indicators'
      and column_name = 'organization_id'
  ) into column_present;

  if column_present then
    execute
      'select count(*) from public.athena_monitor_weekly_indicators where organization_id is not null'
      into private_rows;
    raise exception
      'preflight refused: organization_id already exists (% private rows)', private_rows;
  end if;
end
$$;

-- =============================================================================
-- 2. RECOVERABLE BACKUP
-- Run only after section 1 passes.
-- The migration transaction itself rolls back on failure.
-- This copy remains if a later comparison needs the pre-migration rows.
-- =============================================================================

create table public.athena_monitor_weekly_indicators_m63d4_backup
as select * from public.athena_monitor_weekly_indicators;

alter table public.athena_monitor_weekly_indicators_m63d4_backup enable row level security;

revoke all on table public.athena_monitor_weekly_indicators_m63d4_backup from public;
revoke all on table public.athena_monitor_weekly_indicators_m63d4_backup from anon;
revoke all on table public.athena_monitor_weekly_indicators_m63d4_backup from authenticated;
revoke all on table public.athena_monitor_weekly_indicators_m63d4_backup from service_role;

select
  (select count(*) from public.athena_monitor_weekly_indicators) as live_rows,
  (select count(*) from public.athena_monitor_weekly_indicators_m63d4_backup) as backup_rows,
  (select md5(coalesce(string_agg(id::text, ',' order by id), '')) from public.athena_monitor_weekly_indicators) as live_id_checksum,
  (select md5(coalesce(string_agg(id::text, ',' order by id), '')) from public.athena_monitor_weekly_indicators_m63d4_backup) as backup_id_checksum;

-- Stop unless live_rows = backup_rows and the two checksums match.
-- Keep the backup table until the post-migration checks pass.
-- Drop it only after that acceptance:
--   drop table public.athena_monitor_weekly_indicators_m63d4_backup;

-- =============================================================================
-- 3. MIGRATION
-- Exact text of supabase/migrations/20261210145000_weekly_indicator_organization_scope.sql
-- =============================================================================

-- Athena Monitor M6.3C.
-- Extends athena_monitor_weekly_indicators with organization-scoped private browser evidence.
-- Does not create a second weekly table.
-- Does not delete, rewrite, or backfill existing rows.
-- Existing rows stay organization_id NULL. Those are the public Toscane rows.
-- Private browser evidence uses the server-derived tenant UUID.
-- Source migration only. Do not apply this file to production from application code.
-- No client policies. service_role keeps select, insert, and update. No delete grant.
--
-- PostgreSQL unique indexes treat NULL as distinct from NULL.
-- A single unique index on (organization_id, source_id, cycle_key, category)
-- would allow duplicate public rows, because each NULL organization_id is distinct.
-- Public and private evidence therefore use separate partial unique indexes.
-- NULLS NOT DISTINCT is not used. The partial indexes make the two scopes explicit
-- on PostgreSQL versions that still treat NULL as distinct.

begin;

alter table public.athena_monitor_weekly_indicators
  add column if not exists organization_id uuid;

alter table public.athena_monitor_weekly_indicators
  drop constraint if exists athena_monitor_weekly_indicators_organization_fk;

alter table public.athena_monitor_weekly_indicators
  add constraint athena_monitor_weekly_indicators_organization_fk
  foreign key (organization_id) references public.organizations (id);

comment on column public.athena_monitor_weekly_indicators.organization_id is
  'NULL is public shared evidence (Toscane). A UUID is private browser evidence for that tenant. Never taken from the client.';

comment on table public.athena_monitor_weekly_indicators is
  'Compact weekly indicators. Public rows have a null organization_id. Private browser rows are organization-scoped. No raw HTML, stock quantities, or client-supplied tenant identity. service_role only.';

-- The category indexes from WSI-6E4 do not include organization_id.
-- Leaving them in place would collapse two tenants onto one Bonobo week.
drop index if exists public.athena_monitor_weekly_indicators_manifest_category_uidx;
drop index if exists public.athena_monitor_weekly_indicators_product_category_uidx;

create unique index athena_monitor_weekly_indicators_public_manifest_uidx
  on public.athena_monitor_weekly_indicators (source_id, cycle_key, (category_keys[1]))
  where record_kind = 'manifest' and organization_id is null;

create unique index athena_monitor_weekly_indicators_public_product_uidx
  on public.athena_monitor_weekly_indicators (source_id, cycle_key, family_id, (category_keys[1]))
  where record_kind = 'product' and organization_id is null;

create unique index athena_monitor_weekly_indicators_private_manifest_uidx
  on public.athena_monitor_weekly_indicators (organization_id, source_id, cycle_key, (category_keys[1]))
  where record_kind = 'manifest' and organization_id is not null;

create unique index athena_monitor_weekly_indicators_private_product_uidx
  on public.athena_monitor_weekly_indicators (organization_id, source_id, cycle_key, family_id, (category_keys[1]))
  where record_kind = 'product' and organization_id is not null;

create index if not exists athena_monitor_weekly_indicators_private_read_idx
  on public.athena_monitor_weekly_indicators (organization_id, source_id, cycle_key)
  where organization_id is not null;

create or replace function public.reject_finalized_weekly_indicator_change()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'weekly indicator records are not deleted';
  end if;
  if old.finalized_at is not null then
    raise exception 'finalized weekly indicator records are immutable';
  end if;
  if new.record_kind is distinct from old.record_kind
    or new.source_id is distinct from old.source_id
    or new.cycle_key is distinct from old.cycle_key
    or new.family_id is distinct from old.family_id
    or new.organization_id is distinct from old.organization_id then
    raise exception 'weekly indicator identity is immutable';
  end if;
  return new;
end;
$$;

comment on function public.reject_finalized_weekly_indicator_change() is
  'Open weekly rows can be retried. A finalized manifest or product row cannot be replaced or deleted. Organization scope is part of the identity.';

revoke all on function public.reject_finalized_weekly_indicator_change() from public;
revoke all on function public.reject_finalized_weekly_indicator_change() from anon;
revoke all on function public.reject_finalized_weekly_indicator_change() from authenticated;
grant execute on function public.reject_finalized_weekly_indicator_change() to service_role;

-- No weekly SQL RPC reads this table. Access stays service_role on the table.
revoke all on table public.athena_monitor_weekly_indicators from public;
revoke all on table public.athena_monitor_weekly_indicators from anon;
revoke all on table public.athena_monitor_weekly_indicators from authenticated;
grant select, insert, update on table public.athena_monitor_weekly_indicators to service_role;

commit;

-- =============================================================================
-- 4. POST-MIGRATION CHECKS
-- Read-only. Run after section 3 commits.
-- =============================================================================

select
  (select count(*) from public.athena_monitor_weekly_indicators) as live_rows,
  (select count(*) from public.athena_monitor_weekly_indicators_m63d4_backup) as backup_rows,
  (select count(*) from public.athena_monitor_weekly_indicators where organization_id is null) as public_rows,
  (select count(*) from public.athena_monitor_weekly_indicators where organization_id is not null) as private_rows,
  (
    select count(*)
    from public.athena_monitor_weekly_indicators live
    join public.athena_monitor_weekly_indicators_m63d4_backup backup on backup.id = live.id
    where live.payload = backup.payload
      and live.source_id = backup.source_id
      and live.cycle_key = backup.cycle_key
      and live.record_kind = backup.record_kind
      and live.family_id is not distinct from backup.family_id
      and live.finalized_at is not distinct from backup.finalized_at
      and live.organization_id is null
  ) as preserved_public_rows;

-- Expected: live_rows = backup_rows = public_rows = preserved_public_rows, and private_rows = 0.

select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name = 'athena_monitor_weekly_indicators'
  and column_name = 'organization_id';

-- Expected: one row, uuid, YES.

select indexname
from pg_indexes
where schemaname = 'public'
  and tablename = 'athena_monitor_weekly_indicators'
  and indexname in (
    'athena_monitor_weekly_indicators_public_manifest_uidx',
    'athena_monitor_weekly_indicators_public_product_uidx',
    'athena_monitor_weekly_indicators_private_manifest_uidx',
    'athena_monitor_weekly_indicators_private_product_uidx',
    'athena_monitor_weekly_indicators_private_read_idx'
  )
order by indexname;

-- Expected: all five names.
-- The previous category unique indexes must be gone.

select indexname
from pg_indexes
where schemaname = 'public'
  and tablename = 'athena_monitor_weekly_indicators'
  and indexname in (
    'athena_monitor_weekly_indicators_manifest_category_uidx',
    'athena_monitor_weekly_indicators_product_category_uidx'
  );

-- Expected: no rows.

select c.relrowsecurity as rls_enabled
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname = 'athena_monitor_weekly_indicators';

select count(*) as policy_count
from pg_policy pol
join pg_class rel on rel.oid = pol.polrelid
join pg_namespace nsp on nsp.oid = rel.relnamespace
where nsp.nspname = 'public'
  and rel.relname = 'athena_monitor_weekly_indicators';

select grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name = 'athena_monitor_weekly_indicators'
order by grantee, privilege_type;

-- Expected: rls_enabled = true, policy_count = 0.
-- service_role has select, insert, and update. It does not have delete.
-- anon, authenticated, and public have no privileges.

select tg.tgname as trigger_name
from pg_trigger tg
join pg_class rel on rel.oid = tg.tgrelid
join pg_namespace nsp on nsp.oid = rel.relnamespace
where nsp.nspname = 'public'
  and rel.relname = 'athena_monitor_weekly_indicators'
  and not tg.tgisinternal
order by tg.tgname;

-- Expected: athena_monitor_weekly_indicators_finalized.

-- =============================================================================
-- 5. RECOVERY — DO NOT RUN DURING THE MIGRATION
-- =============================================================================
-- If section 3 fails, PostgreSQL rolls that transaction back.
-- The live table is unchanged. Leave the backup in place until the failure is understood.
--
-- If section 3 commits and section 4 shows private_rows = 0 but a live id is missing,
-- insert only the missing ids. Do not update or delete finalized rows.
--
-- insert into public.athena_monitor_weekly_indicators (
--   id, source_id, registered_source_id, record_kind, family_id, canonical_url,
--   cycle_key, scheduled_window_start, scheduled_window_end, acquired_at, reused_at,
--   observation_outcome, coverage_status, category_keys, payload, finalized_at,
--   created_at, updated_at, organization_id
-- )
-- select
--   backup.id, backup.source_id, backup.registered_source_id, backup.record_kind,
--   backup.family_id, backup.canonical_url, backup.cycle_key,
--   backup.scheduled_window_start, backup.scheduled_window_end, backup.acquired_at,
--   backup.reused_at, backup.observation_outcome, backup.coverage_status,
--   backup.category_keys, backup.payload, backup.finalized_at, backup.created_at,
--   backup.updated_at, null
-- from public.athena_monitor_weekly_indicators_m63d4_backup backup
-- where not exists (
--   select 1 from public.athena_monitor_weekly_indicators live where live.id = backup.id
-- );
--
-- Schema return, only when private rows are still zero:
-- supabase/rollbacks/20261210145000_weekly_indicator_organization_scope_rollback.sql
-- That rollback refuses while any organization_id is not null.
-- Do not drop the backup before the rollback comparison is finished.
