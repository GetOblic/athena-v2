-- Athena V3 MONITOR-2 Gate SFRA-7.
-- Additive local migration. Do not apply this file to production.
-- Do not apply it from application code.
--
-- Purpose:
-- 1. Keep browser-companion executions out of claim_athena_monitor_job.
-- 2. Store companion observations on the private job row, with no shared public observation.
-- 3. Store only hashes of scoped, expiring, revocable companion credentials.
-- 4. Store organization-scoped category suggestions. They are not shared taxonomy.
--
-- Existing Toscane rows stay acquisition_channel = server and keep their public observation id.
-- No deletes. No backfill of product data. No production data changes.

alter table public.athena_monitor_observations
  alter column public_observation_id drop not null;

alter table public.athena_monitor_observations
  add column if not exists observation_payload jsonb,
  add column if not exists acquisition_channel text not null default 'server',
  add column if not exists parser_version text,
  add column if not exists acquisition_provenance jsonb;

alter table public.athena_monitor_observations
  drop constraint if exists athena_monitor_observations_channel_chk;

alter table public.athena_monitor_observations
  add constraint athena_monitor_observations_channel_chk check (
    acquisition_channel in ('server', 'browser_companion')
    and (
      (
        acquisition_channel = 'server'
        and public_observation_id is not null
        and observation_payload is null
      )
      or (
        acquisition_channel = 'browser_companion'
        and public_observation_id is null
        and jsonb_typeof(observation_payload) = 'object'
        and jsonb_typeof(acquisition_provenance) = 'object'
        and acquisition_provenance->>'channel' = 'browser_companion'
        and not (
          acquisition_provenance ?| array[
            'organizationId',
            'organization_id',
            'html',
            'rawHtml',
            'imageBinary'
          ]
        )
      )
    )
  );

comment on column public.athena_monitor_observations.acquisition_channel is
  'server rows use the shared public observation. browser_companion rows keep the payload private to the job organization.';

create table if not exists public.athena_monitor_companion_credentials (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id),
  user_id uuid not null references auth.users(id),
  token_hash text not null,
  scopes text[] not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,

  constraint athena_monitor_companion_credentials_hash_key unique (token_hash),
  constraint athena_monitor_companion_credentials_hash_chk check (token_hash ~ '^[a-f0-9]{64}$'),
  constraint athena_monitor_companion_credentials_scope_chk check (
    scopes = array['monitor:collect']::text[]
  )
);

comment on table public.athena_monitor_companion_credentials is
  'Hashed companion credentials bound to one user and organization. The plaintext token is not stored. service_role only.';

create table if not exists public.athena_monitor_companion_suggestions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  registered_source_id text not null,
  canonical_url text not null,
  display_name text not null,
  category_key text not null,
  discovered_at timestamptz not null,
  created_at timestamptz not null default now(),

  constraint athena_monitor_companion_suggestions_identity
    unique (organization_id, registered_source_id, canonical_url),
  constraint athena_monitor_companion_suggestions_shape_chk check (
    registered_source_id ~ '^[a-z0-9-]{1,64}$'
    and canonical_url ~ '^https://'
    and char_length(display_name) between 1 and 200
    and category_key ~ '^[a-z0-9][a-z0-9./_-]{0,199}$'
  )
);

comment on table public.athena_monitor_companion_suggestions is
  'Organization-scoped category links discovered by the companion. Not the shared website taxonomy.';

alter table public.athena_monitor_companion_credentials enable row level security;
alter table public.athena_monitor_companion_suggestions enable row level security;

revoke all on table public.athena_monitor_companion_credentials from public;
revoke all on table public.athena_monitor_companion_credentials from anon;
revoke all on table public.athena_monitor_companion_credentials from authenticated;
grant all on table public.athena_monitor_companion_credentials to service_role;

revoke all on table public.athena_monitor_companion_suggestions from public;
revoke all on table public.athena_monitor_companion_suggestions from anon;
revoke all on table public.athena_monitor_companion_suggestions from authenticated;
grant all on table public.athena_monitor_companion_suggestions to service_role;

create or replace function public.claim_athena_monitor_job(
  p_worker_id text,
  p_claim_token uuid,
  p_lease_seconds integer default 120,
  p_deadline_seconds integer default 21600,
  p_batch_deadline_seconds integer default 600,
  p_request_timeout_ms integer default 20000
)
returns public.athena_monitor_jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.athena_monitor_jobs;
  v_now timestamptz := now();
  v_lease_seconds integer := greatest(coalesce(p_lease_seconds, 120), 30);
  v_deadline_seconds integer := greatest(coalesce(p_deadline_seconds, 21600), 60);
  v_batch_seconds integer := greatest(coalesce(p_batch_deadline_seconds, 600), 30);
  v_request_timeout_ms integer := coalesce(p_request_timeout_ms, 20000);
  v_overall timestamptz;
  v_batch timestamptz;
begin
  if p_worker_id is null or length(btrim(p_worker_id)) = 0 then
    raise exception 'worker_id required';
  end if;
  if p_claim_token is null then
    raise exception 'claim_token required';
  end if;
  if v_request_timeout_ms < 1000 or v_request_timeout_ms > 120000 then
    raise exception 'request_timeout_out_of_bounds';
  end if;

  perform public.recover_athena_monitor_jobs();

  select job.*
  into v_job
  from public.athena_monitor_jobs job
  where coalesce(job.progress->>'acquisitionMode', 'SERVER') <> 'BROWSER_COMPANION'
    and coalesce(job.claimed_by, '') <> 'browser-companion'
    and (
      job.status = 'queued'
      or (
        job.status = 'processing'
        and job.cancellation_requested_at is null
        and job.claim_expires_at is not null
        and job.claim_expires_at < v_now
        and (
          job.execution_deadline_at is null
          or job.execution_deadline_at > v_now
        )
      )
    )
  order by coalesce(job.batch_completed_at, job.created_at) asc, job.created_at asc, job.id asc
  for update skip locked
  limit 1;

  if not found then
    return null;
  end if;

  v_overall := coalesce(
    v_job.execution_deadline_at,
    v_now + make_interval(secs => v_deadline_seconds)
  );
  v_batch := least(v_now + make_interval(secs => v_batch_seconds), v_overall);

  update public.athena_monitor_jobs
  set
    status = 'processing',
    claimed_by = btrim(p_worker_id),
    claim_token = p_claim_token,
    claimed_at = v_now,
    heartbeat_at = v_now,
    execution_deadline_at = v_overall,
    batch_deadline_at = v_batch,
    request_timeout_ms = v_request_timeout_ms,
    claim_expires_at = least(
      v_now + make_interval(secs => v_lease_seconds),
      v_batch,
      v_overall
    ),
    started_at = coalesce(started_at, v_now),
    attempt_count = attempt_count + 1,
    updated_at = v_now
  where id = v_job.id
  returning * into v_job;

  return v_job;
end;
$$;

comment on function public.claim_athena_monitor_job(text, uuid, integer, integer, integer, integer) is
  'Claims one server execution. Browser-companion jobs are excluded even when their lease has expired.';

create or replace function public.list_athena_monitor_observation_facts(
  p_organization_id uuid,
  p_job_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_count integer;
  v_rows jsonb;
begin
  if p_organization_id is null or p_job_id is null then
    raise exception 'monitor_result_scope_required';
  end if;
  if not exists (
    select 1
    from public.athena_monitor_jobs job
    where job.id = p_job_id
      and job.organization_id = p_organization_id
  ) then
    return '[]'::jsonb;
  end if;

  select count(*)::integer
  into v_count
  from public.athena_monitor_observations obs
  where obs.organization_id = p_organization_id
    and obs.job_id = p_job_id;

  if v_count > 20000 then
    raise exception 'monitor_result_fact_bound';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', obs.id,
    'sourceId', obs.source_id,
    'familyId', obs.family_id,
    'observedAt', obs.observed_at,
    'reused', obs.reused,
    'thresholdMatch', obs.threshold_match,
    'publicObservationId', obs.public_observation_id,
    'category', coalesce(pub.category_name, obs.observation_payload->>'category'),
    'priceAmount', coalesce(pub.price_amount, obs.observation_payload#>>'{price,amount}'),
    'currency', coalesce(pub.currency, obs.observation_payload#>>'{price,currency}'),
    'distinctVariationCount', coalesce(
      pub.distinct_variation_count,
      nullif(obs.observation_payload->>'distinctVariationCount', '')::integer
    ),
    'colorPatternIds', coalesce(pub.color_pattern_ids, obs.observation_payload->'colorPatternIds')
  ) order by obs.id), '[]'::jsonb)
  into v_rows
  from public.athena_monitor_observations obs
  left join public.athena_monitor_public_observations pub
    on pub.id = obs.public_observation_id
  where obs.organization_id = p_organization_id
    and obs.job_id = p_job_id
    and (pub.id is not null or obs.acquisition_channel = 'browser_companion');

  return v_rows;
end;
$$;

create or replace function public.page_athena_monitor_observations(
  p_organization_id uuid,
  p_job_id uuid,
  p_page integer,
  p_page_size integer,
  p_source_ids text[],
  p_category text,
  p_min_variations integer,
  p_max_price numeric,
  p_observed_after timestamptz,
  p_sort text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_page_size integer;
  v_sort text;
  v_result jsonb;
begin
  if p_organization_id is null or p_job_id is null then
    raise exception 'monitor_result_scope_required';
  end if;
  if p_page_size is null or p_page_size < 1 or p_page_size > 24 then
    raise exception 'monitor_result_page_bound';
  end if;
  v_page_size := p_page_size;
  v_sort := case
    when p_sort in ('website', 'category', 'variations', 'price', 'observed') then p_sort
    else 'observed'
  end;

  if not exists (
    select 1
    from public.athena_monitor_jobs job
    where job.id = p_job_id
      and job.organization_id = p_organization_id
  ) then
    return jsonb_build_object(
      'total', 0,
      'page', 1,
      'pageSize', v_page_size,
      'pageCount', 1,
      'rows', '[]'::jsonb
    );
  end if;

  with matched as (
    select
      obs.id,
      obs.organization_id,
      obs.monitor_id,
      obs.job_id,
      obs.source_id,
      obs.family_id,
      obs.product_url,
      obs.observed_at,
      obs.threshold_match,
      obs.public_observation_id,
      obs.reused,
      obs.category_ids,
      obs.discovery_coverage_id,
      obs.created_at,
      coalesce(pub.product_name, obs.observation_payload->>'productName') as product_name,
      coalesce(pub.category_name, obs.observation_payload->>'category') as category_name,
      coalesce(pub.price_amount, obs.observation_payload#>>'{price,amount}') as price_amount,
      coalesce(pub.currency, obs.observation_payload#>>'{price,currency}') as currency,
      coalesce(pub.color_pattern_ids, obs.observation_payload->'colorPatternIds') as color_pattern_ids,
      coalesce(pub.color_pattern_names, obs.observation_payload->'colorPatternNames') as color_pattern_names,
      coalesce(
        pub.distinct_variation_count,
        nullif(obs.observation_payload->>'distinctVariationCount', '')::integer
      ) as distinct_variation_count,
      coalesce(pub.sizes, obs.observation_payload->'sizes') as sizes,
      coalesce(pub.lengths, obs.observation_payload->'lengths') as lengths,
      coalesce(pub.image_url, obs.observation_payload->>'imageUrl') as image_url,
      coalesce(pub.adapter_id, 'sfra') as adapter_id,
      coalesce(pub.adapter_version, obs.parser_version, '2') as adapter_version,
      coalesce(pub.schema_version, 1) as schema_version,
      coalesce(pub.content_key, 'browser:' || obs.id::text) as content_key,
      coalesce(pub.source_id::text, '') as shared_source_id
    from public.athena_monitor_observations obs
    left join public.athena_monitor_public_observations pub
      on pub.id = obs.public_observation_id
    where obs.organization_id = p_organization_id
      and obs.job_id = p_job_id
      and (pub.id is not null or obs.acquisition_channel = 'browser_companion')
      and (p_source_ids is null or obs.source_id = any (p_source_ids))
      and (
        p_category is null
        or coalesce(pub.category_name, obs.observation_payload->>'category') = p_category
      )
      and (
        p_min_variations is null
        or coalesce(
          pub.distinct_variation_count,
          nullif(obs.observation_payload->>'distinctVariationCount', '')::integer
        ) >= p_min_variations
      )
      and (
        p_max_price is null
        or (
          coalesce(pub.price_amount, obs.observation_payload#>>'{price,amount}')
            ~ '^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,2})?$'
          and coalesce(pub.price_amount, obs.observation_payload#>>'{price,amount}')::numeric <= p_max_price
        )
      )
      and (p_observed_after is null or obs.observed_at >= p_observed_after)
  ),
  ranked as (
    select
      row_number() over (
        order by
          case when v_sort = 'website' then
            case matched.source_id
              when 'bonobo' then 'Bonobo'
              when 'breal' then 'Bréal'
              when 'cache-cache' then 'Cache Cache'
              when 'toscane' then 'Toscane'
              else matched.source_id
            end
          end asc nulls last,
          case when v_sort = 'category' then coalesce(matched.category_name, '') end asc nulls last,
          case when v_sort = 'variations' then matched.distinct_variation_count end desc nulls last,
          case
            when v_sort = 'price'
             and matched.price_amount ~ '^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,2})?$'
            then matched.price_amount::numeric
          end asc nulls last,
          case when v_sort = 'observed' then matched.observed_at end desc nulls last,
          matched.id asc
      ) as ordinal,
      matched.*
    from matched
  ),
  bounds as (
    select
      count(*)::integer as total,
      greatest(1, ceil(count(*)::numeric / v_page_size)::integer) as page_count,
      least(
        greatest(coalesce(p_page, 1), 1),
        greatest(1, ceil(count(*)::numeric / v_page_size)::integer)
      ) as page
    from matched
  )
  select jsonb_build_object(
    'total', bounds.total,
    'page', bounds.page,
    'pageSize', v_page_size,
    'pageCount', bounds.page_count,
    'rows', coalesce((
      select jsonb_agg((to_jsonb(ranked) - 'ordinal') order by ranked.ordinal)
      from ranked, bounds
      where ranked.ordinal > (bounds.page - 1) * v_page_size
        and ranked.ordinal <= bounds.page * v_page_size
    ), '[]'::jsonb)
  )
  into v_result
  from bounds;

  return v_result;
end;
$$;

create or replace function public.get_athena_monitor_observations_by_ids(
  p_organization_id uuid,
  p_job_id uuid,
  p_observation_ids uuid[]
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_rows jsonb;
begin
  if p_organization_id is null or p_job_id is null then
    raise exception 'monitor_result_scope_required';
  end if;
  if p_observation_ids is null or cardinality(p_observation_ids) > 24 then
    raise exception 'monitor_result_page_bound';
  end if;

  select coalesce(jsonb_agg((to_jsonb(selected) - 'ordinal') order by selected.ordinal), '[]'::jsonb)
  into v_rows
  from (
    select
      array_position(p_observation_ids, obs.id) as ordinal,
      obs.id,
      obs.organization_id,
      obs.monitor_id,
      obs.job_id,
      obs.source_id,
      obs.family_id,
      obs.product_url,
      obs.observed_at,
      obs.threshold_match,
      obs.public_observation_id,
      obs.reused,
      obs.category_ids,
      obs.discovery_coverage_id,
      obs.created_at,
      coalesce(pub.product_name, obs.observation_payload->>'productName') as product_name,
      coalesce(pub.category_name, obs.observation_payload->>'category') as category_name,
      coalesce(pub.price_amount, obs.observation_payload#>>'{price,amount}') as price_amount,
      coalesce(pub.currency, obs.observation_payload#>>'{price,currency}') as currency,
      coalesce(pub.color_pattern_ids, obs.observation_payload->'colorPatternIds') as color_pattern_ids,
      coalesce(pub.color_pattern_names, obs.observation_payload->'colorPatternNames') as color_pattern_names,
      coalesce(
        pub.distinct_variation_count,
        nullif(obs.observation_payload->>'distinctVariationCount', '')::integer
      ) as distinct_variation_count,
      coalesce(pub.sizes, obs.observation_payload->'sizes') as sizes,
      coalesce(pub.lengths, obs.observation_payload->'lengths') as lengths,
      coalesce(pub.image_url, obs.observation_payload->>'imageUrl') as image_url,
      coalesce(pub.adapter_id, 'sfra') as adapter_id,
      coalesce(pub.adapter_version, obs.parser_version, '2') as adapter_version,
      coalesce(pub.schema_version, 1) as schema_version,
      coalesce(pub.content_key, 'browser:' || obs.id::text) as content_key,
      pub.source_id as shared_source_id
    from public.athena_monitor_observations obs
    left join public.athena_monitor_public_observations pub
      on pub.id = obs.public_observation_id
    where obs.organization_id = p_organization_id
      and obs.job_id = p_job_id
      and obs.id = any (p_observation_ids)
      and (pub.id is not null or obs.acquisition_channel = 'browser_companion')
  ) selected;

  return v_rows;
end;
$$;

revoke all on function public.get_athena_monitor_observations_by_ids(uuid, uuid, uuid[]) from public;
revoke all on function public.get_athena_monitor_observations_by_ids(uuid, uuid, uuid[]) from anon;
revoke all on function public.get_athena_monitor_observations_by_ids(uuid, uuid, uuid[]) from authenticated;
grant execute on function public.get_athena_monitor_observations_by_ids(uuid, uuid, uuid[]) to service_role;
