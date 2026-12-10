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
