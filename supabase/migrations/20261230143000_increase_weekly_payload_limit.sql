-- Athena Monitor M10.10A.
-- Increases the weekly indicator payload bound from 12288 to 32768 bytes.
-- Replaces only public.athena_monitor_weekly_payload_ok.
-- Preserves every other payload predicate, grant, table check, index, and identity constraint.
-- Does not create tables, columns, or indexes.
-- Does not rewrite, backfill, or delete existing weekly rows.
-- Source migration only. Do not apply this file from application code.
-- CTO execution only. Do not apply from a local production build.

begin;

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
    and octet_length(p_payload::text) <= 32768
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

revoke all on function public.athena_monitor_weekly_payload_ok(text, text, text, jsonb) from public;
revoke all on function public.athena_monitor_weekly_payload_ok(text, text, text, jsonb) from anon;
revoke all on function public.athena_monitor_weekly_payload_ok(text, text, text, jsonb) from authenticated;
grant execute on function public.athena_monitor_weekly_payload_ok(text, text, text, jsonb) to service_role;

commit;
