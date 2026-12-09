-- Athena Monitor WSI-4A.
-- One additive table for compact weekly product records and cycle manifests.
-- No raw HTML, no expanded evidence documents, no organization id.
-- RLS is enabled. There are no client policies.
-- Direct table access is service_role only.
-- Source migration only. Do not apply this file from application code.
-- No backfill. No deletes of existing data. No production data changes.

create or replace function public.athena_monitor_weekly_payload_ok(
  p_kind text,
  p_outcome text,
  p_coverage text,
  p_payload jsonb
) returns boolean
language sql
immutable
security invoker
set search_path = pg_catalog, public
as $$
  select coalesce(
    (
    p_payload is not null
    and jsonb_typeof(p_payload) = 'object'
    and p_payload->>'v' = '1'
    and p_payload->>'kind' = p_kind
    and octet_length(p_payload::text) <= 12288
    and p_payload::text !~ '<'
    and p_payload::text !~ '"stock"|"html"|"rawHtml"|"description"|"composition"'
    and not (
      p_payload ?| array[
        'html',
        'rawHtml',
        'raw_html',
        'stock',
        'description',
        'composition',
        'organizationId',
        'organization_id',
        'imageBinary',
        'imageBytes',
        'script'
      ]
    )
    and (
      (
        p_kind = 'manifest'
        and p_outcome is null
        and p_payload->>'status' = p_coverage
        and p_coverage in ('open', 'complete', 'partial', 'failed', 'missed')
      )
      or (
        p_kind = 'product'
        and p_payload->>'observation' = p_outcome
        and p_outcome in ('observed', 'cached', 'missing', 'failed', 'conflict')
        and p_coverage in ('complete', 'partial', 'failed', 'missed')
      )
    )
    ),
    false
  );
$$;

comment on function public.athena_monitor_weekly_payload_ok(text, text, text, jsonb) is
  'Bounds a weekly indicator payload. Rejects null, markup, sheet stock, and expanded prose fields.';

create table if not exists athena_monitor_weekly_indicators (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references athena_monitor_sources(id),
  registered_source_id text not null,
  record_kind text not null,
  family_id text,
  canonical_url text,
  cycle_key text not null,
  scheduled_window_start timestamptz,
  scheduled_window_end timestamptz,
  acquired_at timestamptz,
  reused_at timestamptz,
  observation_outcome text,
  coverage_status text not null,
  category_keys text[] not null,
  payload jsonb not null,
  finalized_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint athena_monitor_weekly_indicators_kind_chk check (
    record_kind in ('product', 'manifest')
    and registered_source_id ~ '^[a-z0-9-]{1,64}$'
    and cycle_key ~ '^[0-9]{4}-W(0[1-9]|[1-4][0-9]|5[0-3])$'
    and cardinality(category_keys) <= 32
    and (
      scheduled_window_start is null
      or scheduled_window_end is null
      or scheduled_window_end >= scheduled_window_start
    )
    and (
      (
        record_kind = 'manifest'
        and family_id is null
        and canonical_url is null
        and observation_outcome is null
        and coverage_status in ('open', 'complete', 'partial', 'failed', 'missed')
        and (
          (coverage_status = 'open' and finalized_at is null)
          or (coverage_status <> 'open' and finalized_at is not null)
        )
      )
      or (
        record_kind = 'product'
        and family_id is not null
        and char_length(family_id) between 1 and 200
        and canonical_url ~ '^https://'
        and observation_outcome in ('observed', 'cached', 'missing', 'failed', 'conflict')
        and coverage_status in ('complete', 'partial', 'failed', 'missed')
        and (
          observation_outcome <> 'cached'
          or (acquired_at is not null and reused_at is not null)
        )
        and (
          observation_outcome <> 'missing'
          or coverage_status = 'complete'
        )
      )
    )
    and public.athena_monitor_weekly_payload_ok(
      record_kind,
      observation_outcome,
      coverage_status,
      payload
    )
  )
);

comment on table athena_monitor_weekly_indicators is
  'Compact weekly product indicators and one manifest per source cycle. No organization id, raw HTML, or expanded fact documents. service_role only.';

create unique index if not exists athena_monitor_weekly_indicators_manifest_uidx
  on athena_monitor_weekly_indicators (source_id, cycle_key)
  where record_kind = 'manifest';

create unique index if not exists athena_monitor_weekly_indicators_product_uidx
  on athena_monitor_weekly_indicators (source_id, cycle_key, family_id)
  where record_kind = 'product';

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

comment on function public.reject_finalized_weekly_indicator_change() is
  'Open weekly rows can be retried. A finalized manifest or product row cannot be replaced or deleted.';

drop trigger if exists athena_monitor_weekly_indicators_finalized
  on athena_monitor_weekly_indicators;

create trigger athena_monitor_weekly_indicators_finalized
  before update or delete on athena_monitor_weekly_indicators
  for each row
  execute function public.reject_finalized_weekly_indicator_change();

alter table athena_monitor_weekly_indicators enable row level security;
revoke all on table athena_monitor_weekly_indicators from public;
revoke all on table athena_monitor_weekly_indicators from anon;
revoke all on table athena_monitor_weekly_indicators from authenticated;
grant select, insert, update on table athena_monitor_weekly_indicators to service_role;

revoke all on function public.athena_monitor_weekly_payload_ok(text, text, text, jsonb) from public;
revoke all on function public.athena_monitor_weekly_payload_ok(text, text, text, jsonb) from anon;
revoke all on function public.athena_monitor_weekly_payload_ok(text, text, text, jsonb) from authenticated;
grant execute on function public.athena_monitor_weekly_payload_ok(text, text, text, jsonb) to service_role;

revoke all on function public.reject_finalized_weekly_indicator_change() from public;
revoke all on function public.reject_finalized_weekly_indicator_change() from anon;
revoke all on function public.reject_finalized_weekly_indicator_change() from authenticated;
grant execute on function public.reject_finalized_weekly_indicator_change() to service_role;
