-- Disposable PostgreSQL checks for source identity, weekly uniqueness,
-- organization isolation, finalized immutability, browser enrichment,
-- transactional rollback, payload compatibility, and execution provenance.
-- The caller must point this file at an isolated database. It rolls back.
-- It does not read or write production or staging data.

begin;

insert into public.organizations (id) values
  ('30000000-0000-4000-8000-00000000000a'),
  ('30000000-0000-4000-8000-00000000000b')
on conflict (id) do nothing;

insert into public.athena_monitor_sources (
  id, normalized_host, canonical_url, registered_source_id,
  platform, adapter_id, adapter_version, extraction_config,
  discovery_status, access_status
) values
(
  '31000000-0000-4000-8000-000000000001',
  'integrity-solusquare.test',
  'https://integrity-solusquare.test/',
  'integrity-solusquare',
  'solusquare', 'solusquare', '2',
  '{"version":"1","registrableDomain":"integrity-solusquare.test","adapterId":"solusquare","adapterVersion":"2","platform":"solusquare"}'::jsonb,
  'pending', 'feasible'
),
(
  '31000000-0000-4000-8000-000000000002',
  'integrity-sfra.test',
  'https://integrity-sfra.test/',
  'integrity-sfra',
  'sfra', 'sfra', '2',
  '{"version":"1","registrableDomain":"integrity-sfra.test","adapterId":"sfra","adapterVersion":"2","platform":"sfra"}'::jsonb,
  'pending', 'feasible'
),
(
  '31000000-0000-4000-8000-000000000003',
  'integrity-shopify.test',
  'https://integrity-shopify.test/',
  'integrity-shopify',
  'shopify', 'shopify', '2',
  '{"version":"1","registrableDomain":"integrity-shopify.test","adapterId":"shopify","adapterVersion":"2","platform":"shopify"}'::jsonb,
  'pending', 'feasible'
);

do $$
begin
  begin
    insert into public.athena_monitor_sources (
      id, normalized_host, canonical_url, registered_source_id,
      platform, adapter_id, adapter_version, extraction_config,
      discovery_status, access_status
    ) values (
      '31000000-0000-4000-8000-000000000004',
      'integrity-mismatch.test',
      'https://integrity-mismatch.test/',
      'integrity-mismatch',
      'shopify', 'sfra', '2',
      '{"version":"1","registrableDomain":"integrity-mismatch.test","adapterId":"sfra","adapterVersion":"2","platform":"shopify"}'::jsonb,
      'pending', 'feasible'
    );
    raise exception 'invalid adapter and platform combination was accepted';
  exception
    when check_violation then
      null;
  end;
  if exists (select 1 from public.athena_monitor_sources where registered_source_id = 'integrity-mismatch') then
    raise exception 'rejected identity row was stored';
  end if;
end $$;

insert into public.athena_monitor_weekly_indicators (
  id, source_id, registered_source_id, record_kind, family_id, canonical_url,
  cycle_key, acquired_at, observation_outcome, coverage_status, category_keys,
  payload, finalized_at, created_at
) values (
  '32000000-0000-4000-8000-000000000001',
  '31000000-0000-4000-8000-000000000001',
  'integrity-solusquare',
  'product',
  'family-public',
  'https://integrity-solusquare.test/product',
  '2026-W50',
  '2026-12-10T08:00:00Z',
  'observed',
  'complete',
  array['pantalons'],
  '{"v":"1","kind":"product","observation":"observed","acquiredAt":"2026-12-10T08:00:00Z","reusedAt":null,"coverage":{"status":"complete","categoryKeys":["pantalons"]},"colors":null,"assortment":{"comparable":false,"priorCycleKey":null,"variantIds":null,"added":null,"removed":null,"unchanged":null},"variants":null,"popularity":null,"price":{"amount":"40.00","currency":"EUR","acquiredAt":"2026-12-10T08:00:00Z","origin":"observed","priorAmount":null,"priorAcquiredAt":null,"comparable":false,"direction":null}}'::jsonb,
  '2026-12-10T09:00:00Z',
  '2026-12-10T08:00:00Z'
);

insert into public.athena_monitor_weekly_indicators (
  id, source_id, registered_source_id, record_kind,
  cycle_key, coverage_status, category_keys, payload, finalized_at, created_at
) values (
  '32000000-0000-4000-8000-000000000002',
  '31000000-0000-4000-8000-000000000001',
  'integrity-solusquare',
  'manifest',
  '2026-W50',
  'complete',
  array['pantalons'],
  '{"v":"1","kind":"manifest","status":"complete","categoryKeys":["pantalons"],"scheduledWindowStart":null,"scheduledWindowEnd":null,"acquiredAt":"2026-12-10T08:00:00Z","scopeComplete":true}'::jsonb,
  '2026-12-10T09:00:00Z',
  '2026-12-10T08:00:00Z'
);

insert into public.athena_monitor_weekly_indicators (
  id, organization_id, source_id, registered_source_id, record_kind,
  cycle_key, coverage_status, category_keys, payload, finalized_at, created_at
) values
(
  '32000000-0000-4000-8000-000000000003',
  '30000000-0000-4000-8000-00000000000a',
  '31000000-0000-4000-8000-000000000002',
  'integrity-sfra',
  'manifest',
  '2026-W50',
  'partial',
  array['robes'],
  '{"v":"1","kind":"manifest","status":"partial","categoryKeys":["robes"],"scheduledWindowStart":null,"scheduledWindowEnd":null,"acquiredAt":null,"scopeComplete":false}'::jsonb,
  '2026-12-10T09:00:00Z',
  '2026-12-10T08:00:00Z'
),
(
  '32000000-0000-4000-8000-000000000004',
  '30000000-0000-4000-8000-00000000000b',
  '31000000-0000-4000-8000-000000000002',
  'integrity-sfra',
  'manifest',
  '2026-W50',
  'partial',
  array['robes'],
  '{"v":"1","kind":"manifest","status":"partial","categoryKeys":["robes"],"scheduledWindowStart":null,"scheduledWindowEnd":null,"acquiredAt":null,"scopeComplete":false}'::jsonb,
  '2026-12-10T09:00:00Z',
  '2026-12-10T08:00:00Z'
);

do $$
begin
  begin
    insert into public.athena_monitor_weekly_indicators (
      id, source_id, registered_source_id, record_kind,
      cycle_key, coverage_status, category_keys, payload, finalized_at
    ) values (
      '32000000-0000-4000-8000-000000000005',
      '31000000-0000-4000-8000-000000000001',
      'integrity-solusquare',
      'manifest',
      '2026-W50',
      'partial',
      array['pantalons'],
      '{"v":"1","kind":"manifest","status":"partial","categoryKeys":["pantalons"],"scheduledWindowStart":null,"scheduledWindowEnd":null,"acquiredAt":null,"scopeComplete":false}'::jsonb,
      '2026-12-10T10:00:00Z'
    );
    raise exception 'duplicate public weekly manifest was accepted';
  exception
    when unique_violation then
      null;
  end;

  begin
    insert into public.athena_monitor_weekly_indicators (
      id, organization_id, source_id, registered_source_id, record_kind,
      cycle_key, coverage_status, category_keys, payload, finalized_at
    ) values (
      '32000000-0000-4000-8000-000000000006',
      '30000000-0000-4000-8000-00000000000a',
      '31000000-0000-4000-8000-000000000002',
      'integrity-sfra',
      'manifest',
      '2026-W50',
      'complete',
      array['robes'],
      '{"v":"1","kind":"manifest","status":"complete","categoryKeys":["robes"],"scheduledWindowStart":null,"scheduledWindowEnd":null,"acquiredAt":null,"scopeComplete":true}'::jsonb,
      '2026-12-10T10:00:00Z'
    );
    raise exception 'duplicate private weekly manifest was accepted';
  exception
    when unique_violation then
      null;
  end;

  begin
    insert into public.athena_monitor_weekly_indicators (
      id, source_id, registered_source_id, record_kind, family_id, canonical_url,
      cycle_key, observation_outcome, coverage_status, category_keys, payload, finalized_at
    ) values (
      '32000000-0000-4000-8000-000000000007',
      '31000000-0000-4000-8000-000000000001',
      'integrity-solusquare',
      'product',
      'family-public',
      'https://integrity-solusquare.test/product',
      '2026-W50',
      'observed',
      'complete',
      array['pantalons'],
      '{"v":"1","kind":"product","observation":"observed","acquiredAt":null,"reusedAt":null}'::jsonb,
      '2026-12-10T10:00:00Z'
    );
    raise exception 'duplicate public weekly product was accepted';
  exception
    when unique_violation then
      null;
  end;

  begin
    insert into public.athena_monitor_weekly_indicators (
      id, source_id, registered_source_id, record_kind,
      cycle_key, coverage_status, category_keys, payload, finalized_at
    ) values (
      '32000000-0000-4000-8000-000000000008',
      '31000000-0000-4000-8000-000000000001',
      'integrity-solusquare',
      'manifest',
      '2026-W51',
      'complete',
      array['pantalons'],
      '{"v":"1","kind":"manifest","status":"complete","categoryKeys":["pantalons"],"html":"<b>no</b>"}'::jsonb,
      '2026-12-17T09:00:00Z'
    );
    raise exception 'weekly payload with markup was accepted';
  exception
    when check_violation then
      null;
  end;

  begin
    update public.athena_monitor_weekly_indicators
    set payload = payload || '{"price":{"amount":"1.00"}}'::jsonb
    where id = '32000000-0000-4000-8000-000000000001';
    raise exception 'finalized weekly product was rewritten';
  exception
    when raise_exception then
      if sqlerrm not like '%immutable%' and sqlerrm not like '%not deleted%' then
        raise;
      end if;
  end;

  begin
    delete from public.athena_monitor_weekly_indicators
    where id = '32000000-0000-4000-8000-000000000002';
    raise exception 'finalized weekly manifest was deleted';
  exception
    when raise_exception then
      if sqlerrm not like '%not deleted%' and sqlerrm not like '%immutable%' then
        raise;
      end if;
  end;
end $$;

do $$
declare
  kept text;
  org_a integer;
  org_b integer;
begin
  select payload->'price'->>'amount' into kept
  from public.athena_monitor_weekly_indicators
  where id = '32000000-0000-4000-8000-000000000001';
  if kept is distinct from '40.00' then
    raise exception 'finalized price evidence changed';
  end if;
  select count(*) into org_a
  from public.athena_monitor_weekly_indicators
  where organization_id = '30000000-0000-4000-8000-00000000000a';
  select count(*) into org_b
  from public.athena_monitor_weekly_indicators
  where organization_id = '30000000-0000-4000-8000-00000000000b';
  if org_a <> 1 or org_b <> 1 then
    raise exception 'organization isolation counts were % and %', org_a, org_b;
  end if;
  if exists (
    select 1 from public.athena_monitor_weekly_indicators
    where id = '32000000-0000-4000-8000-000000000003'
      and organization_id is distinct from '30000000-0000-4000-8000-00000000000a'
  ) then
    raise exception 'private weekly row crossed organizations';
  end if;
end $$;

insert into public.athena_monitors (
  id, organization_id, name, configuration_version, configuration
) values (
  '33000000-0000-4000-8000-000000000001',
  '30000000-0000-4000-8000-00000000000a',
  'Integrity',
  1,
  '{"version":"1","name":"Integrity","objective":"Disposable weekly integrity fixture.","sources":[{"sourceId":"integrity-solusquare","websiteUrl":"https://integrity-solusquare.test/","selection":{"mode":"categories","categoryUrls":["https://integrity-solusquare.test/pantalons"]}}],"criterion":{"id":"distinctColorPatternCount","operator":"gte","minimum":"3"}}'::jsonb
);

insert into public.athena_monitor_jobs (
  id, organization_id, monitor_id, status, configuration_version, configuration_snapshot, progress
) values (
  '34000000-0000-4000-8000-000000000001',
  '30000000-0000-4000-8000-00000000000a',
  '33000000-0000-4000-8000-000000000001',
  'completed',
  1,
  '{"version":"1","name":"Integrity","objective":"Disposable weekly integrity fixture.","sources":[{"sourceId":"integrity-solusquare","websiteUrl":"https://integrity-solusquare.test/","selection":{"mode":"categories","categoryUrls":["https://integrity-solusquare.test/pantalons"]}}],"criterion":{"id":"distinctColorPatternCount","operator":"gte","minimum":"3"}}'::jsonb,
  jsonb_build_object(
    'version', 1,
    'familiesDiscovered', 1,
    'familiesAnalyzed', 1,
    'familiesPersisted', 1,
    'weeklyEvidence', jsonb_build_object(
      'version', 1,
      'sealedAt', '2026-12-17T08:00:00Z',
      'refs', jsonb_build_array(jsonb_build_object(
        'manifestId', '32000000-0000-4000-8000-000000000002',
        'sourceId', '31000000-0000-4000-8000-000000000001',
        'registeredSourceId', 'integrity-solusquare',
        'organizationId', null,
        'cycleKey', '2026-W50',
        'categoryKey', 'pantalons'
      ))
    )
  )
);

update public.athena_monitor_jobs
set progress = progress || jsonb_build_object('familiesPersisted', 4)
where id = '34000000-0000-4000-8000-000000000001';

do $$
declare
  manifest text;
  legacy_has boolean;
begin
  select progress->'weeklyEvidence'->'refs'->0->>'manifestId' into manifest
  from public.athena_monitor_jobs
  where id = '34000000-0000-4000-8000-000000000001';
  if manifest is distinct from '32000000-0000-4000-8000-000000000002' then
    raise exception 'progress provenance was not durable';
  end if;
  if (select progress->>'familiesPersisted' from public.athena_monitor_jobs where id = '34000000-0000-4000-8000-000000000001') is distinct from '4' then
    raise exception 'progress continuation did not keep the count';
  end if;
  insert into public.athena_monitor_jobs (
    id, organization_id, monitor_id, status, configuration_version, configuration_snapshot, progress, completed_at
  ) values (
    '34000000-0000-4000-8000-000000000002',
    '30000000-0000-4000-8000-00000000000a',
    '33000000-0000-4000-8000-000000000001',
    'completed',
    1,
    '{"version":"1","name":"Integrity","objective":"Disposable weekly integrity fixture.","sources":[{"sourceId":"integrity-solusquare","websiteUrl":"https://integrity-solusquare.test/","selection":{"mode":"categories","categoryUrls":["https://integrity-solusquare.test/pantalons"]}}],"criterion":{"id":"distinctColorPatternCount","operator":"gte","minimum":"3"}}'::jsonb,
    '{"version":1,"familiesDiscovered":0,"familiesAnalyzed":0,"familiesPersisted":0}'::jsonb,
    '2026-12-10T09:00:00Z'
  );
  select progress ? 'weeklyEvidence' into legacy_has
  from public.athena_monitor_jobs
  where id = '34000000-0000-4000-8000-000000000002';
  if legacy_has then
    raise exception 'legacy execution received retroactive provenance';
  end if;
end $$;

insert into public.athena_monitor_public_observations (
  id, source_id, registered_source_id, family_id, adapter_id, adapter_version,
  schema_version, canonical_url, observed_at, provenance, content_key
) values (
  '35000000-0000-4000-8000-000000000001',
  '31000000-0000-4000-8000-000000000001',
  'integrity-solusquare',
  'family-public',
  'solusquare',
  '2',
  1,
  'https://integrity-solusquare.test/product',
  '2026-12-10T08:00:00Z',
  '{"channel":"server","adapterId":"solusquare"}'::jsonb,
  'family-public-v1'
);

insert into public.athena_monitors (
  id, organization_id, name, configuration_version, configuration
) values (
  '33000000-0000-4000-8000-000000000002',
  '30000000-0000-4000-8000-00000000000a',
  'Browser integrity',
  1,
  '{"version":"1","name":"Browser integrity","objective":"Disposable browser enrichment fixture.","sources":[{"sourceId":"integrity-sfra","websiteUrl":"https://integrity-sfra.test/","selection":{"mode":"categories","categoryUrls":["https://integrity-sfra.test/robes"]}}],"criterion":{"id":"distinctColorPatternCount","operator":"gte","minimum":"3"}}'::jsonb
);

insert into public.athena_monitor_jobs (
  id, organization_id, monitor_id, status, configuration_version, configuration_snapshot, progress
) values (
  '34000000-0000-4000-8000-000000000003',
  '30000000-0000-4000-8000-00000000000a',
  '33000000-0000-4000-8000-000000000002',
  'processing',
  1,
  '{"version":"1","name":"Browser integrity","objective":"Disposable browser enrichment fixture.","sources":[{"sourceId":"integrity-sfra","websiteUrl":"https://integrity-sfra.test/","selection":{"mode":"categories","categoryUrls":["https://integrity-sfra.test/robes"]}}],"criterion":{"id":"distinctColorPatternCount","operator":"gte","minimum":"3"}}'::jsonb,
  '{"version":1,"familiesDiscovered":1,"familiesAnalyzed":1,"familiesPersisted":1,"acquisitionMode":"BROWSER_COMPANION"}'::jsonb
);

insert into public.athena_monitor_observations (
  id, organization_id, monitor_id, job_id, source_id, family_id, product_url,
  observed_at, threshold_match, public_observation_id, reused, category_ids
) values (
  '36000000-0000-4000-8000-000000000002',
  '30000000-0000-4000-8000-00000000000a',
  '33000000-0000-4000-8000-000000000002',
  '34000000-0000-4000-8000-000000000003',
  'integrity-sfra',
  'family-server',
  'https://integrity-sfra.test/server-product',
  '2026-12-10T08:00:00Z',
  true,
  '35000000-0000-4000-8000-000000000001',
  false,
  '[]'::jsonb
);

insert into public.athena_monitor_observations (
  id, organization_id, monitor_id, job_id, source_id, family_id, product_url,
  observed_at, threshold_match, public_observation_id, reused, category_ids,
  acquisition_channel, observation_payload, acquisition_provenance
) values (
  '36000000-0000-4000-8000-000000000001',
  '30000000-0000-4000-8000-00000000000a',
  '33000000-0000-4000-8000-000000000002',
  '34000000-0000-4000-8000-000000000003',
  'integrity-sfra',
  'family-browser',
  'https://integrity-sfra.test/product',
  '2026-12-10T08:00:00Z',
  true,
  null,
  false,
  '[]'::jsonb,
  'browser_companion',
  '{"productName":"Coat","price":{"amount":"40.00","currency":"EUR"},"browserEvidence":{"v":1,"variants":[{"colorId":"navy","optionId":"38","state":"AVAILABLE"}],"popularity":null}}'::jsonb,
  '{"version":1,"channel":"browser_companion","adapterId":"sfra","adapterVersion":"2","parserVersion":"1"}'::jsonb
);

do $$
begin
  begin
    update public.athena_monitor_public_observations
    set product_name = 'changed'
    where id = '35000000-0000-4000-8000-000000000001';
    raise exception 'public observation was rewritten';
  exception
    when raise_exception then
      if sqlerrm not like '%immutable%' then
        raise;
      end if;
  end;
  begin
    update public.athena_monitor_observations
    set product_url = 'https://integrity-sfra.test/changed'
    where id = '36000000-0000-4000-8000-000000000002';
    raise exception 'server observation identity was rewritten';
  exception
    when raise_exception then
      if sqlerrm not like '%immutable%' then
        raise;
      end if;
  end;
end $$;

update public.athena_monitor_observations
set observation_payload = '{"productName":"Coat","price":{"amount":"40.00","currency":"EUR"},"browserEvidence":{"v":1,"variants":[{"colorId":"navy","optionId":"38","state":"AVAILABLE"},{"colorId":"red","optionId":"40","state":"UNAVAILABLE"}],"popularity":null}}'::jsonb
where id = '36000000-0000-4000-8000-000000000001';

do $$
declare
  variants integer;
  link uuid;
begin
  select jsonb_array_length(observation_payload->'browserEvidence'->'variants'), public_observation_id
  into variants, link
  from public.athena_monitor_observations
  where id = '36000000-0000-4000-8000-000000000001';
  if variants is distinct from 2 then
    raise exception 'browser evidence was not enriched';
  end if;
  if link is not null then
    raise exception 'browser row kept a public observation link';
  end if;
  if (
    select public_observation_id
    from public.athena_monitor_observations
    where id = '36000000-0000-4000-8000-000000000002'
  ) is distinct from '35000000-0000-4000-8000-000000000001'::uuid then
    raise exception 'original V1 observation link changed';
  end if;
  begin
    update public.athena_monitor_observations
    set observation_payload = observation_payload || '{"productName":"Changed"}'::jsonb
    where id = '36000000-0000-4000-8000-000000000001';
    raise exception 'browser enrichment changed a non-evidence field';
  exception
    when raise_exception then
      if sqlerrm not like '%immutable%' then
        raise;
      end if;
  end;
  update public.athena_monitor_jobs
  set status = 'completed', completed_at = '2026-12-17T08:00:00Z'
  where id = '34000000-0000-4000-8000-000000000003';
  begin
    update public.athena_monitor_observations
    set observation_payload = '{"productName":"Coat","price":{"amount":"40.00","currency":"EUR"},"browserEvidence":{"v":1,"variants":[{"colorId":"navy","optionId":"38","state":"UNKNOWN"}],"popularity":null}}'::jsonb
    where id = '36000000-0000-4000-8000-000000000001';
    raise exception 'terminal execution accepted browser enrichment';
  exception
    when raise_exception then
      if sqlerrm not like '%immutable%' then
        raise;
      end if;
  end;
end $$;

savepoint before_rollback_probe;
insert into public.athena_monitor_weekly_indicators (
  id, source_id, registered_source_id, record_kind,
  cycle_key, coverage_status, category_keys, payload, finalized_at
) values (
  '32000000-0000-4000-8000-000000000099',
  '31000000-0000-4000-8000-000000000003',
  'integrity-shopify',
  'manifest',
  '2026-W50',
  'failed',
  array['dresses'],
  '{"v":"1","kind":"manifest","status":"failed","categoryKeys":["dresses"],"scheduledWindowStart":null,"scheduledWindowEnd":null,"acquiredAt":null,"scopeComplete":false}'::jsonb,
  '2026-12-10T09:00:00Z'
);
rollback to savepoint before_rollback_probe;

do $$
begin
  if exists (
    select 1 from public.athena_monitor_weekly_indicators
    where id = '32000000-0000-4000-8000-000000000099'
  ) then
    raise exception 'rolled back weekly row remained';
  end if;
end $$;

rollback;
