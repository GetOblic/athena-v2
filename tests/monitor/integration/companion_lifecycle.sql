-- Disposable companion lifecycle contract.
-- Not a production migration and not the stuck-job recovery.
-- The runner applies the Monitor migrations, including browser recovery, first.

\set ON_ERROR_STOP on

insert into auth.users (id)
values ('9b200000-0000-4000-8000-000000000002')
on conflict (id) do nothing;

insert into public.organizations (id)
values ('9b200000-0000-4000-8000-000000000001')
on conflict (id) do nothing;

delete from public.athena_monitor_observations
where organization_id = '9b200000-0000-4000-8000-000000000001';
delete from public.athena_monitor_jobs
where organization_id = '9b200000-0000-4000-8000-000000000001';
delete from public.athena_monitors
where organization_id = '9b200000-0000-4000-8000-000000000001';

insert into public.athena_monitors (
  id, organization_id, name, configuration_version, configuration, created_by
) values
(
  '9b200000-0000-4000-8000-000000000010',
  '9b200000-0000-4000-8000-000000000001',
  'Toscane lifecycle',
  1,
  jsonb_build_object(
    'version', '1',
    'name', 'Toscane lifecycle',
    'objective', 'Find families with several distinct color patterns.',
    'sources', jsonb_build_array(jsonb_build_object(
      'sourceId', 'toscane',
      'websiteUrl', 'https://www.toscane-boutique.fr/',
      'selection', jsonb_build_object('mode', 'whole_catalog')
    )),
    'criterion', jsonb_build_object('id', 'distinctColorPatternCount', 'operator', 'gte', 'minimum', 3)
  ),
  '9b200000-0000-4000-8000-000000000002'
),
(
  '9b200000-0000-4000-8000-000000000020',
  '9b200000-0000-4000-8000-000000000001',
  'Waiting companion',
  1,
  jsonb_build_object(
    'version', '1',
    'name', 'Waiting companion',
    'objective', 'Find families with several distinct colors.',
    'sources', jsonb_build_array(jsonb_build_object(
      'sourceId', 'bonobo',
      'websiteUrl', 'https://www.bonoboplanet.com/',
      'selection', jsonb_build_object(
        'mode', 'categories',
        'categoryUrls', jsonb_build_array('https://www.bonoboplanet.com/robes-femme-sc_010800')
      )
    )),
    'criterion', jsonb_build_object('id', 'distinctColorPatternCount', 'operator', 'gte', 'minimum', 4)
  ),
  '9b200000-0000-4000-8000-000000000002'
),
(
  '9b200000-0000-4000-8000-000000000022',
  '9b200000-0000-4000-8000-000000000001',
  'Active companion',
  1,
  jsonb_build_object(
    'version', '1',
    'name', 'Active companion',
    'objective', 'Find families with several distinct colors.',
    'sources', jsonb_build_array(jsonb_build_object(
      'sourceId', 'bonobo',
      'websiteUrl', 'https://www.bonoboplanet.com/',
      'selection', jsonb_build_object(
        'mode', 'categories',
        'categoryUrls', jsonb_build_array('https://www.bonoboplanet.com/robes-femme-sc_010800')
      )
    )),
    'criterion', jsonb_build_object('id', 'distinctColorPatternCount', 'operator', 'gte', 'minimum', 4)
  ),
  '9b200000-0000-4000-8000-000000000002'
),
(
  '9b200000-0000-4000-8000-000000000024',
  '9b200000-0000-4000-8000-000000000001',
  'Live companion',
  1,
  jsonb_build_object(
    'version', '1',
    'name', 'Live companion',
    'objective', 'Find families with several distinct colors.',
    'sources', jsonb_build_array(jsonb_build_object(
      'sourceId', 'bonobo',
      'websiteUrl', 'https://www.bonoboplanet.com/',
      'selection', jsonb_build_object(
        'mode', 'categories',
        'categoryUrls', jsonb_build_array('https://www.bonoboplanet.com/robes-femme-sc_010800')
      )
    )),
    'criterion', jsonb_build_object('id', 'distinctColorPatternCount', 'operator', 'gte', 'minimum', 4)
  ),
  '9b200000-0000-4000-8000-000000000002'
),
(
  '9b200000-0000-4000-8000-000000000027',
  '9b200000-0000-4000-8000-000000000001',
  'Partial companion',
  1,
  jsonb_build_object(
    'version', '1',
    'name', 'Partial companion',
    'objective', 'Find families with several distinct colors.',
    'sources', jsonb_build_array(jsonb_build_object(
      'sourceId', 'bonobo',
      'websiteUrl', 'https://www.bonoboplanet.com/',
      'selection', jsonb_build_object(
        'mode', 'categories',
        'categoryUrls', jsonb_build_array('https://www.bonoboplanet.com/robes-femme-sc_010800')
      )
    )),
    'criterion', jsonb_build_object('id', 'distinctColorPatternCount', 'operator', 'gte', 'minimum', 4)
  ),
  '9b200000-0000-4000-8000-000000000002'
);

insert into public.athena_monitor_jobs (
  id, organization_id, monitor_id, status, configuration_version, configuration_snapshot,
  claimed_by, claim_token, claimed_at, claim_expires_at, heartbeat_at,
  execution_deadline_at, batch_deadline_at, progress, source_coverage, execution_cursor,
  started_at, completed_at
)
select
  '9b200000-0000-4000-8000-000000000011',
  monitor.organization_id,
  monitor.id,
  'completed',
  1,
  monitor.configuration,
  'athena-v2-monitor-worker',
  '9b200000-0000-4000-8000-000000000013',
  now() - interval '2 hours',
  null,
  now() - interval '2 hours',
  now() - interval '1 hour',
  now() - interval '1 hour',
  '{"version":1,"familiesDiscovered":1,"familiesAnalyzed":1,"familiesPersisted":1,"acquisitionMode":"SERVER","coverageClass":"completed_category"}'::jsonb,
  '[{"sourceId":"toscane","status":"completed","discoveryStatus":"completed","discoveryCoverageId":"toscane-baseline","failedFamilyIds":[]}]'::jsonb,
  '{"version":1,"sources":[]}'::jsonb,
  now() - interval '2 hours',
  now() - interval '90 minutes'
from public.athena_monitors monitor
where monitor.id = '9b200000-0000-4000-8000-000000000010';

update public.athena_monitors
set last_successful_job_id = '9b200000-0000-4000-8000-000000000011',
    last_successful_at = now() - interval '90 minutes'
where id = '9b200000-0000-4000-8000-000000000010';

insert into public.athena_monitor_jobs (
  id, organization_id, monitor_id, status, configuration_version, configuration_snapshot,
  claimed_by, claim_token, claimed_at, claim_expires_at, execution_deadline_at, batch_deadline_at,
  progress, source_coverage, execution_cursor, started_at
)
select
  '9b200000-0000-4000-8000-000000000012',
  monitor.organization_id,
  monitor.id,
  'processing',
  1,
  monitor.configuration,
  'athena-v2-monitor-worker',
  '9b200000-0000-4000-8000-000000000014',
  now() - interval '7 hours',
  now() - interval '1 minute',
  now() - interval '1 minute',
  now() - interval '1 minute',
  '{"version":1,"familiesDiscovered":0,"familiesAnalyzed":0,"familiesPersisted":0,"acquisitionMode":"SERVER"}'::jsonb,
  '[{"sourceId":"toscane","status":"extracting","discoveryStatus":null,"discoveryCoverageId":null}]'::jsonb,
  '{"version":1,"sources":[]}'::jsonb,
  now() - interval '7 hours'
from public.athena_monitors monitor
where monitor.id = '9b200000-0000-4000-8000-000000000010';

insert into public.athena_monitor_jobs (
  id, organization_id, monitor_id, status, configuration_version, configuration_snapshot,
  claimed_by, claim_token, claimed_at, claim_expires_at, execution_deadline_at, batch_deadline_at,
  progress, source_coverage, execution_cursor, started_at
)
select
  job_id,
  monitor.organization_id,
  monitor.id,
  'processing',
  1,
  monitor.configuration,
  'browser-companion',
  claim_token,
  now() - interval '40 minutes',
  claim_expires_at,
  execution_deadline_at,
  execution_deadline_at,
  progress,
  '[{"sourceId":"bonobo","status":"pending","discoveryStatus":null,"discoveryCoverageId":null}]'::jsonb,
  '{"version":1,"sources":[]}'::jsonb,
  now() - interval '40 minutes'
from public.athena_monitors monitor
join (
  values
    (
      '9b200000-0000-4000-8000-000000000020'::uuid,
      '9b200000-0000-4000-8000-000000000021'::uuid,
      '9b200000-0000-4000-8000-000000000041'::uuid,
      now() - interval '1 minute',
      now() - interval '1 minute',
      '{"version":1,"familiesDiscovered":0,"familiesAnalyzed":0,"familiesPersisted":0,"acquisitionMode":"BROWSER_COMPANION","companionPhase":"awaiting","coverageClass":null}'::jsonb
    ),
    (
      '9b200000-0000-4000-8000-000000000022'::uuid,
      '9b200000-0000-4000-8000-000000000023'::uuid,
      '9b200000-0000-4000-8000-000000000042'::uuid,
      now() - interval '1 minute',
      now() - interval '1 minute',
      '{"version":1,"familiesDiscovered":1,"familiesAnalyzed":1,"familiesPersisted":1,"acquisitionMode":"BROWSER_COMPANION","companionPhase":"collecting","coverageClass":null}'::jsonb
    ),
    (
      '9b200000-0000-4000-8000-000000000024'::uuid,
      '9b200000-0000-4000-8000-000000000025'::uuid,
      '9b200000-0000-4000-8000-000000000026'::uuid,
      now() + interval '10 minutes',
      now() + interval '10 minutes',
      '{"version":1,"familiesDiscovered":0,"familiesAnalyzed":0,"familiesPersisted":0,"acquisitionMode":"BROWSER_COMPANION","companionPhase":"collecting","coverageClass":null}'::jsonb
    ),
    (
      '9b200000-0000-4000-8000-000000000027'::uuid,
      '9b200000-0000-4000-8000-000000000028'::uuid,
      '9b200000-0000-4000-8000-000000000029'::uuid,
      now() + interval '10 minutes',
      now() + interval '10 minutes',
      '{"version":1,"familiesDiscovered":0,"familiesAnalyzed":0,"familiesPersisted":0,"acquisitionMode":"BROWSER_COMPANION","companionPhase":"collecting","coverageClass":null}'::jsonb
    )
) as seed(monitor_id, job_id, claim_token, claim_expires_at, execution_deadline_at, progress)
  on seed.monitor_id = monitor.id;

insert into public.athena_monitor_observations (
  id, organization_id, monitor_id, job_id, source_id, family_id, product_url,
  observed_at, threshold_match, public_observation_id, reused, category_ids,
  observation_payload, acquisition_channel, acquisition_provenance, created_at
) values (
  '9b200000-0000-4000-8000-000000000043',
  '9b200000-0000-4000-8000-000000000001',
  '9b200000-0000-4000-8000-000000000022',
  '9b200000-0000-4000-8000-000000000023',
  'bonobo',
  '3612528222200',
  'https://www.bonoboplanet.com/robe-longue-36125282222001111.html',
  '2026-12-02T09:43:48.526Z',
  true,
  null,
  false,
  '[]'::jsonb,
  '{"productName":"Robe longue","category":"Robes"}'::jsonb,
  'browser_companion',
  '{"version":1,"channel":"browser_companion","adapterId":"sfra","parserVersion":"sfra-companion-1"}'::jsonb,
  '2026-12-02T09:43:48.526Z'
);

do $$
declare
  v_toscane_baseline uuid;
  v_toscane_at timestamptz;
  v_fingerprint text;
  v_live_at timestamptz;
  v_finalized public.athena_monitor_jobs;
begin
  select last_successful_job_id, last_successful_at
  into v_toscane_baseline, v_toscane_at
  from public.athena_monitors
  where id = '9b200000-0000-4000-8000-000000000010';

  select md5(string_agg(
    id::text || '|' || observed_at::text || '|' || created_at::text
      || '|' || observation_payload::text || '|' || acquisition_provenance::text,
    ',' order by id
  ))
  into v_fingerprint
  from public.athena_monitor_observations
  where job_id = '9b200000-0000-4000-8000-000000000023';

  perform public.recover_athena_monitor_jobs();

  if (select status || '|' || coalesce(error_code, '') from public.athena_monitor_jobs where id = '9b200000-0000-4000-8000-000000000021')
     is distinct from 'partial|COLLECTION_INTERRUPTED'
     or (select progress->>'coverageClass' from public.athena_monitor_jobs where id = '9b200000-0000-4000-8000-000000000021')
        is distinct from 'partial_sample'
     or (select last_successful_job_id from public.athena_monitors where id = '9b200000-0000-4000-8000-000000000020')
        is not null
  then
    raise exception 'waiting companion expiration did not stay partial';
  end if;

  if (select status from public.athena_monitor_jobs where id = '9b200000-0000-4000-8000-000000000023') is distinct from 'partial'
     or (select progress->>'coverageClass' from public.athena_monitor_jobs where id = '9b200000-0000-4000-8000-000000000023')
        is distinct from 'partial_sample'
     or exists (
       select 1
       from public.athena_monitor_jobs job
       cross join lateral jsonb_array_elements(job.source_coverage) element
       where job.id = '9b200000-0000-4000-8000-000000000023'
         and (
           element->>'discoveryStatus' is distinct from 'partial'
           or element->>'discoveryCoverageId' is not null
           or element->>'status' = 'completed'
         )
     )
     or (select count(*) from public.athena_monitor_observations where job_id = '9b200000-0000-4000-8000-000000000023') <> 1
     or (select md5(string_agg(
            id::text || '|' || observed_at::text || '|' || created_at::text
              || '|' || observation_payload::text || '|' || acquisition_provenance::text,
            ',' order by id
          ))
          from public.athena_monitor_observations
          where job_id = '9b200000-0000-4000-8000-000000000023')
        is distinct from v_fingerprint
  then
    raise exception 'expired active companion did not keep a partial observation';
  end if;

  if (select status || '|' || coalesce(error_code, '') from public.athena_monitor_jobs where id = '9b200000-0000-4000-8000-000000000012')
     is distinct from 'failed|EXECUTION_DEADLINE'
     or (select last_successful_job_id from public.athena_monitors where id = '9b200000-0000-4000-8000-000000000010')
        is distinct from v_toscane_baseline
     or (select last_successful_at from public.athena_monitors where id = '9b200000-0000-4000-8000-000000000010')
        is distinct from v_toscane_at
     or (select status from public.athena_monitor_jobs where id = '9b200000-0000-4000-8000-000000000011')
        is distinct from 'completed'
  then
    raise exception 'Toscane server lifecycle changed';
  end if;

  if (select status from public.athena_monitor_jobs where id = '9b200000-0000-4000-8000-000000000025') is distinct from 'processing'
     or (select claim_token from public.athena_monitor_jobs where id = '9b200000-0000-4000-8000-000000000025')
        is distinct from '9b200000-0000-4000-8000-000000000026'
  then
    raise exception 'live companion claim was not preserved';
  end if;

  v_finalized := public.finalize_athena_monitor_job(
    '9b200000-0000-4000-8000-000000000025',
    '9b200000-0000-4000-8000-000000000026',
    'completed',
    null,
    null,
    null,
    '[{"sourceId":"bonobo","status":"completed","discoveryStatus":"completed","discoveryCoverageId":"browser:live","failedFamilyIds":[]}]'::jsonb,
    '{"version":1,"familiesDiscovered":0,"familiesAnalyzed":0,"familiesPersisted":0,"acquisitionMode":"BROWSER_COMPANION","coverageClass":"completed_category","companionPhase":null}'::jsonb,
    '{"version":1,"sources":[]}'::jsonb
  );
  if v_finalized.status is distinct from 'completed'
     or (select last_successful_job_id from public.athena_monitors where id = '9b200000-0000-4000-8000-000000000024')
        is distinct from '9b200000-0000-4000-8000-000000000025'
  then
    raise exception 'completed companion finalization did not commit';
  end if;

  select last_successful_at into v_live_at
  from public.athena_monitors
  where id = '9b200000-0000-4000-8000-000000000024';

  v_finalized := public.finalize_athena_monitor_job(
    '9b200000-0000-4000-8000-000000000025',
    '9b200000-0000-4000-8000-000000000026',
    'completed',
    null,
    null,
    null,
    null,
    null,
    null
  );
  if v_finalized.status is distinct from 'completed'
     or (select last_successful_at from public.athena_monitors where id = '9b200000-0000-4000-8000-000000000024')
        is distinct from v_live_at
  then
    raise exception 'duplicate companion finalization was not idempotent';
  end if;

  v_finalized := public.finalize_athena_monitor_job(
    '9b200000-0000-4000-8000-000000000028',
    '9b200000-0000-4000-8000-000000000029',
    'partial',
    'PARTIAL_COVERAGE',
    'Category collection did not reach an accessible end. Coverage stays partial.',
    null,
    '[{"sourceId":"bonobo","status":"partial","discoveryStatus":"partial","discoveryCoverageId":null,"failedFamilyIds":[]}]'::jsonb,
    '{"version":1,"familiesDiscovered":0,"familiesAnalyzed":0,"familiesPersisted":0,"acquisitionMode":"BROWSER_COMPANION","coverageClass":"partial_sample","companionPhase":null}'::jsonb,
    '{"version":1,"sources":[]}'::jsonb
  );
  if v_finalized.status is distinct from 'partial'
     or (select last_successful_job_id from public.athena_monitors where id = '9b200000-0000-4000-8000-000000000027') is not null
     or (select last_successful_job_id from public.athena_monitors where id = '9b200000-0000-4000-8000-000000000024')
        is distinct from '9b200000-0000-4000-8000-000000000025'
     or (select last_successful_job_id from public.athena_monitors where id = '9b200000-0000-4000-8000-000000000010')
        is distinct from v_toscane_baseline
  then
    raise exception 'partial companion finalization moved a completed baseline';
  end if;

  if public.finalize_athena_monitor_job(
    '9b200000-0000-4000-8000-000000000021',
    '9b200000-0000-4000-8000-000000000041',
    'completed',
    null,
    null,
    null,
    '[{"sourceId":"bonobo","status":"completed","discoveryStatus":"completed","discoveryCoverageId":"browser:late","failedFamilyIds":[]}]'::jsonb,
    '{"version":1,"familiesDiscovered":0,"familiesAnalyzed":0,"familiesPersisted":0,"acquisitionMode":"BROWSER_COMPANION","coverageClass":"completed_category"}'::jsonb,
    '{"version":1,"sources":[]}'::jsonb
  ) is not null
     or (select status from public.athena_monitor_jobs where id = '9b200000-0000-4000-8000-000000000021') is distinct from 'partial'
     or (select progress->>'coverageClass' from public.athena_monitor_jobs where id = '9b200000-0000-4000-8000-000000000021')
        is distinct from 'partial_sample'
  then
    raise exception 'finalization replaced an expired partial execution';
  end if;
end
$$;
