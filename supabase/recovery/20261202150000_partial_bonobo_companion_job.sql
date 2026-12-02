-- SFRA-9B.2 prepared recovery for one stuck browser execution.
-- Do not execute this file against production until that recovery is authorized.
-- It is not a migration and the disposable runner does not apply it.
--
-- Expected state:
--   job e1f3e54e-3aec-43f8-88ed-737d2e92c235
--   processing, browser companion, no claim token, no execution deadline
--   115 private observations, 1 threshold match
--   this monitor has no completed baseline
--
-- Effect:
--   that job alone becomes partial
--   observations, their timestamps, and their provenance stay unchanged
--   complete coverage stays unconfirmed
--   every baseline pointer stays unchanged

begin;

do $$
declare
  v_job uuid := 'e1f3e54e-3aec-43f8-88ed-737d2e92c235';
  v_observations integer;
  v_matches integer;
  v_fingerprint text;
  v_fingerprint_after text;
  v_baseline uuid;
  v_baseline_after uuid;
  v_updated integer;
  v_status text;
  v_coverage text;
  v_discovery boolean := false;
begin
  perform 1
  from public.athena_monitor_jobs
  where id = v_job
  for update;

  select
    count(*),
    count(*) filter (where threshold_match),
    md5(string_agg(
      id::text
        || '|' || observed_at::text
        || '|' || created_at::text
        || '|' || coalesce(acquisition_channel, '')
        || '|' || coalesce(observation_payload::text, '')
        || '|' || coalesce(acquisition_provenance::text, ''),
      ',' order by id
    ))
  into v_observations, v_matches, v_fingerprint
  from public.athena_monitor_observations
  where job_id = v_job;

  select monitor.last_successful_job_id
  into v_baseline
  from public.athena_monitors monitor
  join public.athena_monitor_jobs job
    on job.monitor_id = monitor.id
   and job.organization_id = monitor.organization_id
  where job.id = v_job
  for update of monitor;

  if not exists (
    select 1
    from public.athena_monitor_jobs job
    where job.id = v_job
      and job.status = 'processing'
      and job.claimed_by = 'browser-companion'
      and job.progress->>'acquisitionMode' = 'BROWSER_COMPANION'
      and job.claim_token is null
      and job.execution_deadline_at is null
      and job.cancellation_requested_at is null
      and v_observations = 115
      and v_matches = 1
      and v_baseline is null
      and not exists (
        select 1
        from public.athena_monitor_observations observation
        where observation.job_id = v_job
          and (
            observation.acquisition_channel is distinct from 'browser_companion'
            or observation.public_observation_id is not null
          )
      )
  ) then
    raise exception 'stuck companion job preconditions were not met';
  end if;

  update public.athena_monitor_jobs job
  set
    status = 'partial',
    completed_at = coalesce(job.completed_at, clock_timestamp()),
    updated_at = clock_timestamp(),
    claim_expires_at = null,
    error_code = 'COLLECTION_INTERRUPTED',
    error_message = 'The companion finish was rejected because the execution had no persisted claim token. Accepted observations were kept. Coverage is partial and complete coverage is unconfirmed.',
    progress = job.progress || jsonb_build_object(
      'coverageClass', 'partial_sample',
      'companionPhase', null,
      'updatedAt', clock_timestamp()
    ),
    source_coverage = coalesce(
      (
        select jsonb_agg(
          element || jsonb_build_object(
            'status', 'partial',
            'discoveryStatus', 'partial',
            'discoveryCoverageId', null,
            'errorCode', 'COLLECTION_INTERRUPTED'
          )
        )
        from jsonb_array_elements(job.source_coverage) as element
      ),
      '[]'::jsonb
    )
  where job.id = v_job
    and job.status = 'processing'
    and job.claimed_by = 'browser-companion'
    and job.progress->>'acquisitionMode' = 'BROWSER_COMPANION'
    and job.claim_token is null
    and job.execution_deadline_at is null;
  get diagnostics v_updated = row_count;

  select
    count(*),
    count(*) filter (where threshold_match),
    md5(string_agg(
      id::text
        || '|' || observed_at::text
        || '|' || created_at::text
        || '|' || coalesce(acquisition_channel, '')
        || '|' || coalesce(observation_payload::text, '')
        || '|' || coalesce(acquisition_provenance::text, ''),
      ',' order by id
    ))
  into v_observations, v_matches, v_fingerprint_after
  from public.athena_monitor_observations
  where job_id = v_job;

  select monitor.last_successful_job_id, job.status, job.progress->>'coverageClass'
  into v_baseline_after, v_status, v_coverage
  from public.athena_monitors monitor
  join public.athena_monitor_jobs job
    on job.monitor_id = monitor.id
   and job.organization_id = monitor.organization_id
  where job.id = v_job;

  select coalesce(
    bool_and(element->>'discoveryStatus' = 'partial' and element->>'discoveryCoverageId' is null),
    true
  )
  into v_discovery
  from public.athena_monitor_jobs job
  cross join lateral jsonb_array_elements(job.source_coverage) as element
  where job.id = v_job;

  if v_updated <> 1
     or v_status is distinct from 'partial'
     or v_coverage is distinct from 'partial_sample'
     or v_observations <> 115
     or v_matches <> 1
     or v_fingerprint_after is distinct from v_fingerprint
     or v_baseline_after is not null
     or v_baseline is not null
     or v_discovery is distinct from true
  then
    raise exception 'stuck companion job recovery postconditions failed';
  end if;
end
$$;

commit;
