-- Athena Monitor WSI-6E4.
-- Records the category-identity SQL already applied manually in production.
-- One manifest and one product row per source, category, and ISO week.
-- Replaces the source/week unique indexes. Does not create a table.
-- Refuses to run unless the weekly table is empty.
-- Does not modify finalized-row immutability or the primary key.
-- The earlier weekly-indicator migrations are unchanged.
-- Source record only. Do not execute this file again.

begin;

lock table public.athena_monitor_weekly_indicators in access exclusive mode;

do $$
begin
  if (select count(*) from public.athena_monitor_weekly_indicators) <> 0 then
    raise exception 'weekly category identity requires an empty athena_monitor_weekly_indicators table';
  end if;
end
$$;

alter table public.athena_monitor_weekly_indicators
  drop constraint if exists athena_monitor_weekly_indicators_category_identity_chk;

alter table public.athena_monitor_weekly_indicators
  add constraint athena_monitor_weekly_indicators_category_identity_chk
  check (cardinality(category_keys) = 1);

drop index if exists public.athena_monitor_weekly_indicators_manifest_uidx;
drop index if exists public.athena_monitor_weekly_indicators_product_uidx;

create unique index athena_monitor_weekly_indicators_manifest_category_uidx
  on public.athena_monitor_weekly_indicators (source_id, cycle_key, (category_keys[1]))
  where record_kind = 'manifest';

create unique index athena_monitor_weekly_indicators_product_category_uidx
  on public.athena_monitor_weekly_indicators (source_id, cycle_key, family_id, (category_keys[1]))
  where record_kind = 'product';

commit;
