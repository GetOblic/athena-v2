-- Disposable multi-retailer recovery contract.
-- Not a production migration. The runner applies Monitor migrations first.

\set ON_ERROR_STOP on

insert into auth.users (id)
values ('9b210000-0000-4000-8000-000000000002')
on conflict (id) do nothing;

insert into public.organizations (id)
values ('9b210000-0000-4000-8000-000000000001')
on conflict (id) do nothing;

delete from public.athena_monitor_observations
where organization_id = '9b210000-0000-4000-8000-000000000001';
delete from public.athena_monitor_jobs
where organization_id = '9b210000-0000-4000-8000-000000000001';
delete from public.athena_monitors
where organization_id = '9b210000-0000-4000-8000-000000000001';

do $$
declare
  v_org uuid := '9b210000-0000-4000-8000-000000000001';
  v_user uuid := '9b210000-0000-4000-8000-000000000002';
  v_recovered integer;
  v_again integer;
  v_fingerprint text;
  v_coverage jsonb;
  v_baseline uuid;
  v_baseline_at timestamptz;
  v_claimed uuid;
  v_finalized_id uuid;
  v_three jsonb;
  v_one jsonb;
  v_server jsonb;
begin
  v_three := jsonb_build_object(
    'version', '1',
    'objective', 'Find families with several distinct colors.',
    'criterion', jsonb_build_object('id', 'distinctColorPatternCount', 'operator', 'gte', 'minimum', 4),
    'sources', jsonb_build_array(
      jsonb_build_object('sourceId', 'breal', 'websiteUrl', 'https://www.breal.net/', 'selection', jsonb_build_object('mode', 'categories', 'categoryUrls', jsonb_build_array('https://www.breal.net/jeans-femme-sc_020100'))),
      jsonb_build_object('sourceId', 'bonobo', 'websiteUrl', 'https://www.bonoboplanet.com/', 'selection', jsonb_build_object('mode', 'categories', 'categoryUrls', jsonb_build_array('https://www.bonoboplanet.com/robes-femme-sc_010800'))),
      jsonb_build_object('sourceId', 'cache-cache', 'websiteUrl', 'https://www.cache-cache.fr/', 'selection', jsonb_build_object('mode', 'categories', 'categoryUrls', jsonb_build_array('https://www.cache-cache.fr/robes-femme-sc_030100')))
    )
  );
  v_one := jsonb_build_object(
    'version', '1',
    'name', 'Single companion',
    'objective', 'Find families with several distinct colors.',
    'criterion', jsonb_build_object('id', 'distinctColorPatternCount', 'operator', 'gte', 'minimum', 4),
    'sources', jsonb_build_array(
      jsonb_build_object('sourceId', 'bonobo', 'websiteUrl', 'https://www.bonoboplanet.com/', 'selection', jsonb_build_object('mode', 'categories', 'categoryUrls', jsonb_build_array('https://www.bonoboplanet.com/robes-femme-sc_010800')))
    )
  );
  v_server := jsonb_build_object(
    'version', '1',
    'name', 'Server acquisition',
    'objective', 'Find families with several distinct colors.',
    'criterion', jsonb_build_object('id', 'distinctColorPatternCount', 'operator', 'gte', 'minimum', 3),
    'sources', jsonb_build_array(
      jsonb_build_object('sourceId', 'toscane', 'websiteUrl', 'https://www.toscane-boutique.fr/', 'selection', jsonb_build_object('mode', 'whole_catalog'))
    )
  );

  insert into public.athena_monitors (id, organization_id, name, configuration_version, configuration, created_by)
  values
    ('9b210000-0000-4000-8000-000000000010', v_org, 'Two completed', 1, v_three || jsonb_build_object('name', 'Two completed'), v_user),
    ('9b210000-0000-4000-8000-000000000020', v_org, 'Partial retailer', 1, v_three || jsonb_build_object('name', 'Partial retailer'), v_user),
    ('9b210000-0000-4000-8000-000000000030', v_org, 'Failed retailer', 1, v_three || jsonb_build_object('name', 'Failed retailer'), v_user),
    ('9b210000-0000-4000-8000-000000000040', v_org, 'Single companion', 1, v_one, v_user),
    ('9b210000-0000-4000-8000-000000000050', v_org, 'Server acquisition', 1, v_server, v_user),
    ('9b210000-0000-4000-8000-000000000060', v_org, 'Live companion', 1, v_one || jsonb_build_object('name', 'Live companion'), v_user),
    ('9b210000-0000-4000-8000-000000000070', v_org, 'Queued server', 1, v_server || jsonb_build_object('name', 'Queued server'), v_user);

  insert into public.athena_monitor_jobs (
    id, organization_id, monitor_id, status, configuration_version, configuration_snapshot,
    progress, source_coverage, execution_cursor, started_at, completed_at
  )
  select
    '9b210000-0000-4000-8000-000000000011',
    monitor.organization_id,
    monitor.id,
    'completed',
    1,
    monitor.configuration,
    '{"version":1,"familiesDiscovered":1,"familiesAnalyzed":1,"familiesPersisted":1,"acquisitionMode":"BROWSER_COMPANION","coverageClass":"completed_category","companionPhase":null,"retailerOutcomes":{"breal":"completed","bonobo":"completed","cache-cache":"completed"}}'::jsonb,
    '[{"sourceId":"breal","status":"completed","discoveryStatus":"completed","discoveryCoverageId":"browser:baseline:breal","errorCode":null},{"sourceId":"bonobo","status":"completed","discoveryStatus":"completed","discoveryCoverageId":"browser:baseline:bonobo","errorCode":null},{"sourceId":"cache-cache","status":"completed","discoveryStatus":"completed","discoveryCoverageId":"browser:baseline:cache-cache","errorCode":null}]'::jsonb,
    '{"version":1,"sources":[]}'::jsonb,
    now() - interval '1 day',
    now() - interval '1 day'
  from public.athena_monitors monitor
  where monitor.id = '9b210000-0000-4000-8000-000000000010';

  update public.athena_monitors
  set last_successful_job_id = '9b210000-0000-4000-8000-000000000011',
      last_successful_at = now() - interval '1 day'
  where id = '9b210000-0000-4000-8000-000000000010';

  insert into public.athena_monitor_jobs (
    id, organization_id, monitor_id, status, configuration_version, configuration_snapshot,
    claimed_by, claim_token, claimed_at, claim_expires_at, heartbeat_at,
    execution_deadline_at, batch_deadline_at, progress, source_coverage, execution_cursor, started_at
  )
  select
    '9b210000-0000-4000-8000-000000000012',
    monitor.organization_id,
    monitor.id,
    'processing',
    1,
    monitor.configuration,
    'browser-companion',
    '9b210000-0000-4000-8000-0000000000c1',
    now() - interval '2 hours',
    now() - interval '1 minute',
    now() - interval '1 minute',
    now() - interval '1 minute',
    now() - interval '1 minute',
    '{"version":1,"familiesDiscovered":2,"familiesAnalyzed":2,"familiesPersisted":2,"acquisitionMode":"BROWSER_COMPANION","companionPhase":"awaiting","coverageClass":null,"currentSourceId":"cache-cache","retailerOutcomes":{"breal":"completed","bonobo":"completed"}}'::jsonb,
    '[{"sourceId":"breal","status":"completed","discoveryStatus":"completed","discoveryCoverageId":"browser:open:breal","errorCode":null,"familiesAnalyzed":3},{"sourceId":"bonobo","status":"completed","discoveryStatus":"completed","discoveryCoverageId":"browser:open:bonobo","errorCode":null,"familiesAnalyzed":2},{"sourceId":"cache-cache","status":"pending","discoveryStatus":null,"discoveryCoverageId":null,"errorCode":null,"familiesAnalyzed":0}]'::jsonb,
    '{"version":1,"sources":[]}'::jsonb,
    now() - interval '2 hours'
  from public.athena_monitors monitor
  where monitor.id = '9b210000-0000-4000-8000-000000000010';

  insert into public.athena_monitor_jobs (
    id, organization_id, monitor_id, status, configuration_version, configuration_snapshot,
    claimed_by, claim_token, claimed_at, claim_expires_at, execution_deadline_at, batch_deadline_at,
    progress, source_coverage, execution_cursor, started_at
  )
  select
    '9b210000-0000-4000-8000-000000000021',
    monitor.organization_id,
    monitor.id,
    'processing',
    1,
    monitor.configuration,
    'browser-companion',
    '9b210000-0000-4000-8000-0000000000c2',
    now() - interval '2 hours',
    now() - interval '1 minute',
    now() - interval '1 minute',
    now() - interval '1 minute',
    '{"version":1,"familiesDiscovered":2,"familiesAnalyzed":2,"familiesPersisted":2,"acquisitionMode":"BROWSER_COMPANION","companionPhase":"awaiting","coverageClass":null,"currentSourceId":"cache-cache","retailerOutcomes":{"breal":"completed","bonobo":"partial"}}'::jsonb,
    '[{"sourceId":"breal","status":"completed","discoveryStatus":"completed","discoveryCoverageId":"browser:partial:breal","errorCode":null,"familiesAnalyzed":1},{"sourceId":"bonobo","status":"partial","discoveryStatus":"partial","discoveryCoverageId":null,"errorCode":"PARTIAL_COVERAGE","familiesAnalyzed":1},{"sourceId":"cache-cache","status":"pending","discoveryStatus":null,"discoveryCoverageId":null,"errorCode":null,"familiesAnalyzed":0}]'::jsonb,
    '{"version":1,"sources":[]}'::jsonb,
    now() - interval '2 hours'
  from public.athena_monitors monitor
  where monitor.id = '9b210000-0000-4000-8000-000000000020';

  insert into public.athena_monitor_jobs (
    id, organization_id, monitor_id, status, configuration_version, configuration_snapshot,
    claimed_by, claim_token, claimed_at, claim_expires_at, execution_deadline_at, batch_deadline_at,
    progress, source_coverage, execution_cursor, started_at
  )
  select
    '9b210000-0000-4000-8000-000000000031',
    monitor.organization_id,
    monitor.id,
    'processing',
    1,
    monitor.configuration,
    'browser-companion',
    '9b210000-0000-4000-8000-0000000000c3',
    now() - interval '2 hours',
    now() - interval '1 minute',
    now() - interval '1 minute',
    now() - interval '1 minute',
    '{"version":1,"familiesDiscovered":1,"familiesAnalyzed":1,"familiesPersisted":1,"acquisitionMode":"BROWSER_COMPANION","companionPhase":"collecting","coverageClass":null,"currentSourceId":"bonobo","retailerOutcomes":{"breal":"blocked"}}'::jsonb,
    '[{"sourceId":"breal","status":"blocked","discoveryStatus":"failed","discoveryCoverageId":null,"errorCode":"ACCESS_DENIED","familiesAnalyzed":0},{"sourceId":"bonobo","status":"extracting","discoveryStatus":null,"discoveryCoverageId":null,"errorCode":null,"familiesAnalyzed":1},{"sourceId":"cache-cache","status":"pending","discoveryStatus":null,"discoveryCoverageId":null,"errorCode":null,"familiesAnalyzed":0}]'::jsonb,
    '{"version":1,"sources":[]}'::jsonb,
    now() - interval '2 hours'
  from public.athena_monitors monitor
  where monitor.id = '9b210000-0000-4000-8000-000000000030';

  insert into public.athena_monitor_jobs (
    id, organization_id, monitor_id, status, configuration_version, configuration_snapshot,
    claimed_by, claim_token, claimed_at, claim_expires_at, execution_deadline_at, batch_deadline_at,
    progress, source_coverage, execution_cursor, started_at
  )
  select
    '9b210000-0000-4000-8000-000000000041',
    monitor.organization_id,
    monitor.id,
    'processing',
    1,
    monitor.configuration,
    'browser-companion',
    '9b210000-0000-4000-8000-0000000000c4',
    now() - interval '40 minutes',
    now() - interval '1 minute',
    now() - interval '1 minute',
    now() - interval '1 minute',
    '{"version":1,"familiesDiscovered":0,"familiesAnalyzed":0,"familiesPersisted":0,"acquisitionMode":"BROWSER_COMPANION","companionPhase":"awaiting","coverageClass":null}'::jsonb,
    '[{"sourceId":"bonobo","status":"pending","discoveryStatus":null,"discoveryCoverageId":null,"errorCode":null,"familiesAnalyzed":0}]'::jsonb,
    '{"version":1,"sources":[]}'::jsonb,
    now() - interval '40 minutes'
  from public.athena_monitors monitor
  where monitor.id = '9b210000-0000-4000-8000-000000000040';

  insert into public.athena_monitor_jobs (
    id, organization_id, monitor_id, status, configuration_version, configuration_snapshot,
    progress, source_coverage, execution_cursor, started_at, completed_at
  )
  select
    '9b210000-0000-4000-8000-000000000051',
    monitor.organization_id,
    monitor.id,
    'completed',
    1,
    monitor.configuration,
    '{"version":1,"familiesDiscovered":1,"familiesAnalyzed":1,"familiesPersisted":1,"acquisitionMode":"SERVER","coverageClass":"completed_category"}'::jsonb,
    '[{"sourceId":"toscane","status":"completed","discoveryStatus":"completed","discoveryCoverageId":"toscane-baseline","failedFamilyIds":[]}]'::jsonb,
    '{"version":1,"sources":[]}'::jsonb,
    now() - interval '2 days',
    now() - interval '2 days'
  from public.athena_monitors monitor
  where monitor.id = '9b210000-0000-4000-8000-000000000050';

  update public.athena_monitors
  set last_successful_job_id = '9b210000-0000-4000-8000-000000000051',
      last_successful_at = now() - interval '2 days'
  where id = '9b210000-0000-4000-8000-000000000050';

  insert into public.athena_monitor_jobs (
    id, organization_id, monitor_id, status, configuration_version, configuration_snapshot,
    claimed_by, claim_token, claimed_at, claim_expires_at, execution_deadline_at, batch_deadline_at,
    progress, source_coverage, execution_cursor, started_at
  )
  select
    '9b210000-0000-4000-8000-000000000052',
    monitor.organization_id,
    monitor.id,
    'processing',
    1,
    monitor.configuration,
    'athena-v2-monitor-worker',
    '9b210000-0000-4000-8000-0000000000c5',
    now() - interval '7 hours',
    now() - interval '1 minute',
    now() - interval '1 minute',
    now() - interval '1 minute',
    '{"version":1,"familiesDiscovered":0,"familiesAnalyzed":0,"familiesPersisted":0,"acquisitionMode":"SERVER"}'::jsonb,
    '[{"sourceId":"toscane","status":"extracting","discoveryStatus":null,"discoveryCoverageId":null,"familiesAnalyzed":4}]'::jsonb,
    '{"version":1,"sources":[]}'::jsonb,
    now() - interval '7 hours'
  from public.athena_monitors monitor
  where monitor.id = '9b210000-0000-4000-8000-000000000050';

  insert into public.athena_monitor_jobs (
    id, organization_id, monitor_id, status, configuration_version, configuration_snapshot,
    claimed_by, claim_token, claimed_at, claim_expires_at, execution_deadline_at, batch_deadline_at,
    progress, source_coverage, execution_cursor, started_at
  )
  select
    '9b210000-0000-4000-8000-000000000061',
    monitor.organization_id,
    monitor.id,
    'processing',
    1,
    monitor.configuration,
    'browser-companion',
    '9b210000-0000-4000-8000-0000000000c6',
    now() - interval '5 minutes',
    now() + interval '10 minutes',
    now() + interval '10 minutes',
    now() + interval '10 minutes',
    '{"version":1,"familiesDiscovered":0,"familiesAnalyzed":0,"familiesPersisted":0,"acquisitionMode":"BROWSER_COMPANION","companionPhase":"collecting","coverageClass":null}'::jsonb,
    '[{"sourceId":"bonobo","status":"extracting","discoveryStatus":null,"discoveryCoverageId":null}]'::jsonb,
    '{"version":1,"sources":[]}'::jsonb,
    now() - interval '5 minutes'
  from public.athena_monitors monitor
  where monitor.id = '9b210000-0000-4000-8000-000000000060';

  insert into public.athena_monitor_jobs (
    id, organization_id, monitor_id, status, configuration_version, configuration_snapshot,
    progress, source_coverage, execution_cursor
  )
  select
    '9b210000-0000-4000-8000-000000000071',
    monitor.organization_id,
    monitor.id,
    'queued',
    1,
    monitor.configuration,
    '{"version":1,"familiesDiscovered":0,"familiesAnalyzed":0,"familiesPersisted":0,"acquisitionMode":"SERVER"}'::jsonb,
    '[{"sourceId":"toscane","status":"pending","discoveryStatus":null,"discoveryCoverageId":null}]'::jsonb,
    '{"version":1,"sources":[]}'::jsonb
  from public.athena_monitors monitor
  where monitor.id = '9b210000-0000-4000-8000-000000000070';

  insert into public.athena_monitor_observations (
    id, organization_id, monitor_id, job_id, source_id, family_id, product_url,
    observed_at, threshold_match, public_observation_id, reused, category_ids,
    observation_payload, acquisition_channel, acquisition_provenance, created_at
  ) values
    (
      '9b210000-0000-4000-8000-000000000081', v_org, '9b210000-0000-4000-8000-000000000010', '9b210000-0000-4000-8000-000000000012',
      'breal', '3612528222300', 'https://www.breal.net/jean-36125282223001111.html',
      '2026-12-07T01:00:00Z', true, null, false, '[]'::jsonb,
      '{"productName":"Jean","category":"Jeans"}'::jsonb, 'browser_companion',
      '{"version":1,"channel":"browser_companion","adapterId":"sfra","parserVersion":"sfra-companion-1"}'::jsonb,
      '2026-12-07T01:00:00Z'
    ),
    (
      '9b210000-0000-4000-8000-000000000082', v_org, '9b210000-0000-4000-8000-000000000010', '9b210000-0000-4000-8000-000000000012',
      'bonobo', '3612528222200', 'https://www.bonoboplanet.com/robe-36125282222001111.html',
      '2026-12-07T01:05:00Z', true, null, false, '[]'::jsonb,
      '{"productName":"Robe","category":"Robes"}'::jsonb, 'browser_companion',
      '{"version":1,"channel":"browser_companion","adapterId":"sfra","parserVersion":"sfra-companion-1"}'::jsonb,
      '2026-12-07T01:05:00Z'
    ),
    (
      '9b210000-0000-4000-8000-000000000083', v_org, '9b210000-0000-4000-8000-000000000020', '9b210000-0000-4000-8000-000000000021',
      'bonobo', '3612528222200', 'https://www.bonoboplanet.com/robe-36125282222001111.html',
      '2026-12-07T01:10:00Z', false, null, false, '[]'::jsonb,
      '{"productName":"Robe","category":"Robes"}'::jsonb, 'browser_companion',
      '{"version":1,"channel":"browser_companion","adapterId":"sfra","parserVersion":"sfra-companion-1"}'::jsonb,
      '2026-12-07T01:10:00Z'
    ),
    (
      '9b210000-0000-4000-8000-000000000084', v_org, '9b210000-0000-4000-8000-000000000030', '9b210000-0000-4000-8000-000000000031',
      'bonobo', '3612528222210', 'https://www.bonoboplanet.com/jean-36125282222101111.html',
      '2026-12-07T01:15:00Z', true, null, false, '[]'::jsonb,
      '{"productName":"Jean","category":"Jeans"}'::jsonb, 'browser_companion',
      '{"version":1,"channel":"browser_companion","adapterId":"sfra","parserVersion":"sfra-companion-1"}'::jsonb,
      '2026-12-07T01:15:00Z'
    );

  select md5(string_agg(
    id::text || '|' || observed_at::text || '|' || created_at::text
      || '|' || observation_payload::text || '|' || acquisition_provenance::text,
    ',' order by id
  ))
  into v_fingerprint
  from public.athena_monitor_observations
  where organization_id = v_org;

  select last_successful_job_id, last_successful_at
  into v_baseline, v_baseline_at
  from public.athena_monitors
  where id = '9b210000-0000-4000-8000-000000000010';

  v_recovered := public.recover_athena_monitor_jobs();
  if v_recovered <> 5 then
    raise exception 'expected five expired executions, recovered %', v_recovered;
  end if;

  if (select status || '|' || coalesce(error_code, '') || '|' || coalesce(progress->>'coverageClass', '') || '|' || coalesce(claim_expires_at::text, '')
      from public.athena_monitor_jobs where id = '9b210000-0000-4000-8000-000000000012')
     is distinct from 'partial|COLLECTION_INTERRUPTED|partial_sample|'
     or (select string_agg((element->>'sourceId') || ':' || (element->>'status') || ':' || coalesce(element->>'errorCode', '') || ':' || coalesce(element->>'discoveryCoverageId', ''), '>' order by ordinality)
         from public.athena_monitor_jobs job
         cross join lateral jsonb_array_elements(job.source_coverage) with ordinality as coverage(element, ordinality)
         where job.id = '9b210000-0000-4000-8000-000000000012')
        is distinct from 'breal:completed::browser:open:breal>bonobo:completed::browser:open:bonobo>cache-cache:partial:COLLECTION_INTERRUPTED:'
     or (select progress->'retailerOutcomes'->>'breal' || '|' || (progress->'retailerOutcomes'->>'bonobo') || '|' || (progress->'retailerOutcomes'->>'cache-cache')
         from public.athena_monitor_jobs where id = '9b210000-0000-4000-8000-000000000012')
        is distinct from 'completed|completed|partial'
     or (select last_successful_job_id from public.athena_monitors where id = '9b210000-0000-4000-8000-000000000010') is distinct from v_baseline
     or (select last_successful_at from public.athena_monitors where id = '9b210000-0000-4000-8000-000000000010') is distinct from v_baseline_at
  then
    raise exception 'two completed retailers were not preserved';
  end if;

  if (select string_agg((element->>'status') || ':' || coalesce(element->>'errorCode', '') || ':' || coalesce(element->>'discoveryCoverageId', ''), '>' order by ordinality)
      from public.athena_monitor_jobs job
      cross join lateral jsonb_array_elements(job.source_coverage) with ordinality as coverage(element, ordinality)
      where job.id = '9b210000-0000-4000-8000-000000000021')
     is distinct from 'completed::browser:partial:breal>partial:PARTIAL_COVERAGE:>partial:COLLECTION_INTERRUPTED:'
     or (select progress->'retailerOutcomes'->>'breal' || '|' || (progress->'retailerOutcomes'->>'bonobo') || '|' || (progress->'retailerOutcomes'->>'cache-cache')
         from public.athena_monitor_jobs where id = '9b210000-0000-4000-8000-000000000021')
        is distinct from 'completed|partial|partial'
  then
    raise exception 'recorded partial coverage was rewritten';
  end if;

  if (select string_agg((element->>'status') || ':' || coalesce(element->>'errorCode', ''), '>' order by ordinality)
      from public.athena_monitor_jobs job
      cross join lateral jsonb_array_elements(job.source_coverage) with ordinality as coverage(element, ordinality)
      where job.id = '9b210000-0000-4000-8000-000000000031')
     is distinct from 'blocked:ACCESS_DENIED>partial:COLLECTION_INTERRUPTED>partial:COLLECTION_INTERRUPTED'
     or (select progress->'retailerOutcomes'->>'breal' from public.athena_monitor_jobs where id = '9b210000-0000-4000-8000-000000000031')
        is distinct from 'blocked'
     or (select (element->>'familiesAnalyzed')::int
         from public.athena_monitor_jobs job
         cross join lateral jsonb_array_elements(job.source_coverage) element
         where job.id = '9b210000-0000-4000-8000-000000000031' and element->>'sourceId' = 'bonobo')
        is distinct from 1
  then
    raise exception 'failed retailer was not preserved beside the abandoned retailer';
  end if;

  if (select status || '|' || coalesce(error_message, '') from public.athena_monitor_jobs where id = '9b210000-0000-4000-8000-000000000041')
     not like 'partial|The companion did not start before the waiting deadline%'
     or (select progress->'retailerOutcomes'->>'bonobo' from public.athena_monitor_jobs where id = '9b210000-0000-4000-8000-000000000041')
        is distinct from 'partial'
     or (select element->>'status' from public.athena_monitor_jobs job cross join lateral jsonb_array_elements(job.source_coverage) element
         where job.id = '9b210000-0000-4000-8000-000000000041')
        is distinct from 'partial'
  then
    raise exception 'single-retailer expiration changed';
  end if;

  if (select status || '|' || coalesce(error_code, '') from public.athena_monitor_jobs where id = '9b210000-0000-4000-8000-000000000052')
     is distinct from 'failed|EXECUTION_DEADLINE'
     or (select (element->>'status') || ':' || coalesce(element->>'familiesAnalyzed', '') from public.athena_monitor_jobs job
         cross join lateral jsonb_array_elements(job.source_coverage) element
         where job.id = '9b210000-0000-4000-8000-000000000052')
        is distinct from 'extracting:4'
     or (select last_successful_job_id from public.athena_monitors where id = '9b210000-0000-4000-8000-000000000050')
        is distinct from '9b210000-0000-4000-8000-000000000051'
     or (select status from public.athena_monitor_jobs where id = '9b210000-0000-4000-8000-000000000051')
        is distinct from 'completed'
  then
    raise exception 'server acquisition expiration changed';
  end if;

  if (select status from public.athena_monitor_jobs where id = '9b210000-0000-4000-8000-000000000061') is distinct from 'processing'
     or (select claim_token from public.athena_monitor_jobs where id = '9b210000-0000-4000-8000-000000000061')
        is distinct from '9b210000-0000-4000-8000-0000000000c6'
     or (select element->>'status' from public.athena_monitor_jobs job cross join lateral jsonb_array_elements(job.source_coverage) element
         where job.id = '9b210000-0000-4000-8000-000000000061')
        is distinct from 'extracting'
  then
    raise exception 'live companion claim was recovered';
  end if;

  if (select count(*) from public.athena_monitor_observations where organization_id = v_org) <> 4
     or (select md5(string_agg(
            id::text || '|' || observed_at::text || '|' || created_at::text
              || '|' || observation_payload::text || '|' || acquisition_provenance::text,
            ',' order by id
          ))
         from public.athena_monitor_observations where organization_id = v_org)
        is distinct from v_fingerprint
  then
    raise exception 'recovery changed accepted observations';
  end if;

  v_finalized_id := (
    public.finalize_athena_monitor_job(
      '9b210000-0000-4000-8000-000000000012',
      '9b210000-0000-4000-8000-0000000000c1',
      'completed',
      null,
      null,
      null,
      null,
      null,
      null
    )
  ).id;
  if v_finalized_id is not null
     or (select last_successful_job_id from public.athena_monitors where id = '9b210000-0000-4000-8000-000000000010')
        is distinct from v_baseline
  then
    raise exception 'finalization rewrote an already recovered execution';
  end if;

  select source_coverage into v_coverage
  from public.athena_monitor_jobs
  where id = '9b210000-0000-4000-8000-000000000012';

  v_again := public.recover_athena_monitor_jobs();
  if v_again <> 0
     or (select source_coverage from public.athena_monitor_jobs where id = '9b210000-0000-4000-8000-000000000012')
        is distinct from v_coverage
     or (select status from public.athena_monitor_jobs where id = '9b210000-0000-4000-8000-000000000052')
        is distinct from 'failed'
  then
    raise exception 'repeated recovery was not idempotent';
  end if;

  insert into public.athena_monitor_jobs (
    id, organization_id, monitor_id, status, configuration_version, configuration_snapshot,
    claimed_by, claim_token, claimed_at, claim_expires_at, execution_deadline_at, batch_deadline_at,
    progress, source_coverage, execution_cursor, started_at
  )
  select
    '9b210000-0000-4000-8000-000000000015',
    monitor.organization_id,
    monitor.id,
    'processing',
    1,
    monitor.configuration,
    'browser-companion',
    '9b210000-0000-4000-8000-0000000000c7',
    now(),
    now() + interval '10 minutes',
    now() + interval '10 minutes',
    now() + interval '10 minutes',
    '{"version":1,"familiesDiscovered":0,"familiesAnalyzed":0,"familiesPersisted":0,"acquisitionMode":"BROWSER_COMPANION","companionPhase":"awaiting"}'::jsonb,
    '[{"sourceId":"breal","status":"pending"}]'::jsonb,
    '{"version":1,"sources":[]}'::jsonb,
    now()
  from public.athena_monitors monitor
  where monitor.id = '9b210000-0000-4000-8000-000000000010';

  select id into v_claimed
  from public.claim_athena_monitor_job(
    'athena-v2-monitor-worker',
    '9b210000-0000-4000-8000-000000000099',
    120,
    21600,
    600,
    20000
  );
  if v_claimed is distinct from '9b210000-0000-4000-8000-000000000071' then
    raise exception 'server worker claimed a companion execution or missed the queued server job: %', v_claimed;
  end if;

  if has_function_privilege('public', 'public.recover_athena_monitor_jobs()', 'execute')
     or has_function_privilege('anon', 'public.recover_athena_monitor_jobs()', 'execute')
     or has_function_privilege('authenticated', 'public.recover_athena_monitor_jobs()', 'execute')
     or not has_function_privilege('service_role', 'public.recover_athena_monitor_jobs()', 'execute')
  then
    raise exception 'recovery function privileges changed';
  end if;
end
$$;

do $$
begin
  execute 'set local role anon';
  begin
    perform public.recover_athena_monitor_jobs();
    raise exception 'anon executed recovery';
  exception
    when insufficient_privilege then
      null;
  end;
end
$$;

do $$
begin
  execute 'set local role service_role';
  if public.recover_athena_monitor_jobs() < 0 then
    raise exception 'service role could not execute recovery';
  end if;
end
$$;
