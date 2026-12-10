-- Rollback for 20261210145000_weekly_indicator_organization_scope.sql.
-- Do not apply this to production as part of M6.3C.
-- Private rows (organization_id is not null) must be absent before the column is dropped.
-- Public Toscane rows (organization_id is null) are preserved and return to the WSI-6E4 indexes.
-- This restores the previous trigger body. It does not delete public rows.

begin;

do $$
begin
  if (select count(*) from public.athena_monitor_weekly_indicators where organization_id is not null) <> 0 then
    raise exception 'rollback refused: private weekly rows exist';
  end if;
end
$$;

drop index if exists public.athena_monitor_weekly_indicators_private_read_idx;
drop index if exists public.athena_monitor_weekly_indicators_private_manifest_uidx;
drop index if exists public.athena_monitor_weekly_indicators_private_product_uidx;
drop index if exists public.athena_monitor_weekly_indicators_public_manifest_uidx;
drop index if exists public.athena_monitor_weekly_indicators_public_product_uidx;

create unique index athena_monitor_weekly_indicators_manifest_category_uidx
  on public.athena_monitor_weekly_indicators (source_id, cycle_key, (category_keys[1]))
  where record_kind = 'manifest';

create unique index athena_monitor_weekly_indicators_product_category_uidx
  on public.athena_monitor_weekly_indicators (source_id, cycle_key, family_id, (category_keys[1]))
  where record_kind = 'product';

alter table public.athena_monitor_weekly_indicators
  drop constraint if exists athena_monitor_weekly_indicators_organization_fk;

alter table public.athena_monitor_weekly_indicators
  drop column if exists organization_id;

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
    or new.family_id is distinct from old.family_id then
    raise exception 'weekly indicator identity is immutable';
  end if;
  return new;
end;
$$;

comment on table public.athena_monitor_weekly_indicators is
  'Compact weekly product indicators and one manifest per source cycle. No organization id, raw HTML, or expanded fact documents. service_role only.';

revoke all on table public.athena_monitor_weekly_indicators from public;
revoke all on table public.athena_monitor_weekly_indicators from anon;
revoke all on table public.athena_monitor_weekly_indicators from authenticated;
grant select, insert, update on table public.athena_monitor_weekly_indicators to service_role;

commit;
