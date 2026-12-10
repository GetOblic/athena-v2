-- Public-only checks for the weekly organization migration.
-- Synthetic rows. Not a production migration. The caller has already applied
-- 20261210145000 and inserted the public Toscane fixtures.

\set ON_ERROR_STOP on

-- 1. Existing public rows survive unchanged.
do $$
declare
  product_payload jsonb;
  manifest_payload jsonb;
begin
  if (select count(*) from public.athena_monitor_weekly_indicators where organization_id is not null) <> 0 then
    raise exception 'public phase found a private row';
  end if;
  select payload into product_payload
  from public.athena_monitor_weekly_indicators
  where id = 'a1000000-0000-4000-8000-000000000001';
  select payload into manifest_payload
  from public.athena_monitor_weekly_indicators
  where id = 'a1000000-0000-4000-8000-000000000002';
  if product_payload is null
    or product_payload->>'v' is distinct from '1'
    or product_payload->>'kind' is distinct from 'product'
    or product_payload->>'observation' is distinct from 'observed'
    or product_payload->>'acquiredAt' is distinct from '2026-12-10T08:00:00Z'
    or product_payload ? 'note' then
    raise exception 'public product payload changed: %', product_payload;
  end if;
  if manifest_payload is null
    or manifest_payload->>'v' is distinct from '1'
    or manifest_payload->>'kind' is distinct from 'manifest'
    or manifest_payload->>'status' is distinct from 'complete'
    or manifest_payload->>'scopeComplete' is distinct from 'true' then
    raise exception 'public manifest payload changed: %', manifest_payload;
  end if;
  if exists (
    select 1
    from public.athena_monitor_weekly_indicators
    where id in (
      'a1000000-0000-4000-8000-000000000001',
      'a1000000-0000-4000-8000-000000000002',
      'a1000000-0000-4000-8000-000000000003'
    )
      and (
        organization_id is not null
        or source_id is distinct from '10000000-0000-4000-8000-000000000001'::uuid
        or cycle_key is distinct from '2026-W50'
      )
  ) then
    raise exception 'public row identity changed';
  end if;
end $$;

-- 2. Public NULL-organization uniqueness.
do $$
begin
  insert into public.athena_monitor_weekly_indicators (
    source_id, registered_source_id, record_kind, family_id, canonical_url,
    cycle_key, acquired_at, observation_outcome, coverage_status, category_keys,
    payload, finalized_at
  ) values (
    '10000000-0000-4000-8000-000000000001',
    'toscane',
    'product',
    'family-public',
    'https://toscane-boutique.fr/fr/pantalons/modele-p-family-public-coul-2.htm',
    '2026-W50',
    '2026-12-10T08:00:00Z',
    'observed',
    'complete',
    array['pantalons'],
    '{"v":"1","kind":"product","observation":"observed","acquiredAt":"2026-12-10T08:00:00Z"}'::jsonb,
    '2026-12-10T09:00:00Z'
  );
  raise exception 'duplicate public product was accepted';
exception
  when unique_violation then
    null;
end $$;

-- 7. Finalized rows remain immutable.
do $$
begin
  update public.athena_monitor_weekly_indicators
  set payload = '{"v":"1","kind":"product","observation":"observed","acquiredAt":"2026-12-10T08:00:00Z","note":"changed"}'::jsonb
  where id = 'a1000000-0000-4000-8000-000000000001';
  raise exception 'finalized public product was updated';
exception
  when others then
    if sqlerrm not like '%immutable%' then
      raise;
    end if;
end $$;

do $$
begin
  delete from public.athena_monitor_weekly_indicators
  where id = 'a1000000-0000-4000-8000-000000000001';
  raise exception 'finalized public product was deleted';
exception
  when others then
    if sqlerrm not like '%not deleted%' then
      raise;
    end if;
end $$;

-- 8. Organization identity cannot be changed, including an open public row.
do $$
begin
  update public.athena_monitor_weekly_indicators
  set organization_id = '20000000-0000-4000-8000-00000000000a'
  where id = 'a1000000-0000-4000-8000-000000000003';
  raise exception 'public organization identity was changed';
exception
  when others then
    if sqlerrm not like '%identity is immutable%' then
      raise;
    end if;
end $$;

do $$
begin
  if (
    select organization_id
    from public.athena_monitor_weekly_indicators
    where id = 'a1000000-0000-4000-8000-000000000003'
  ) is not null then
    raise exception 'open public row gained an organization';
  end if;
end $$;

-- 9. Payload bounds remain enforced.
do $$
begin
  insert into public.athena_monitor_weekly_indicators (
    source_id, registered_source_id, record_kind, family_id, canonical_url,
    cycle_key, acquired_at, observation_outcome, coverage_status, category_keys,
    payload, finalized_at
  ) values (
    '10000000-0000-4000-8000-000000000001',
    'toscane',
    'product',
    'family-html',
    'https://toscane-boutique.fr/fr/pantalons/modele-p-family-html-coul-1.htm',
    '2026-W49',
    '2026-12-03T08:00:00Z',
    'observed',
    'complete',
    array['pantalons'],
    '{"v":"1","kind":"product","observation":"observed","html":"x"}'::jsonb,
    '2026-12-03T09:00:00Z'
  );
  raise exception 'html payload was accepted';
exception
  when check_violation then
    null;
end $$;

do $$
begin
  insert into public.athena_monitor_weekly_indicators (
    source_id, registered_source_id, record_kind, family_id, canonical_url,
    cycle_key, acquired_at, observation_outcome, coverage_status, category_keys,
    payload, finalized_at
  ) values (
    '10000000-0000-4000-8000-000000000001',
    'toscane',
    'product',
    'family-large',
    'https://toscane-boutique.fr/fr/pantalons/modele-p-family-large-coul-1.htm',
    '2026-W49',
    '2026-12-03T08:00:00Z',
    'observed',
    'complete',
    array['pantalons'],
    jsonb_build_object('v', '1', 'kind', 'product', 'observation', 'observed', 'pad', repeat('a', 13000)),
    '2026-12-03T09:00:00Z'
  );
  raise exception 'oversized payload was accepted';
exception
  when check_violation then
    null;
end $$;

-- 10. RLS remains enabled and no client policy exists.
do $$
begin
  if not exists (
    select 1
    from pg_class
    where oid = 'public.athena_monitor_weekly_indicators'::regclass
      and relrowsecurity
  ) then
    raise exception 'weekly indicator RLS is not enabled';
  end if;
  if (
    select count(*)
    from pg_policies
    where schemaname = 'public'
      and tablename = 'athena_monitor_weekly_indicators'
  ) <> 0 then
    raise exception 'a client policy was added to weekly indicators';
  end if;
end $$;

-- 11. service_role keeps select, insert, and update, and does not receive delete.
do $$
begin
  if not has_table_privilege('service_role', 'public.athena_monitor_weekly_indicators', 'select')
    or not has_table_privilege('service_role', 'public.athena_monitor_weekly_indicators', 'insert')
    or not has_table_privilege('service_role', 'public.athena_monitor_weekly_indicators', 'update')
    or has_table_privilege('service_role', 'public.athena_monitor_weekly_indicators', 'delete') then
    raise exception 'service_role grants are not select, insert, and update';
  end if;
  if has_table_privilege('anon', 'public.athena_monitor_weekly_indicators', 'select')
    or has_table_privilege('authenticated', 'public.athena_monitor_weekly_indicators', 'select')
    or has_table_privilege('anon', 'public.athena_monitor_weekly_indicators', 'insert')
    or has_table_privilege('authenticated', 'public.athena_monitor_weekly_indicators', 'insert') then
    raise exception 'a client role can access weekly indicators';
  end if;
end $$;

-- 16. Public Toscane rows stay on the null organization scope.
do $$
begin
  if (
    select count(*)
    from public.athena_monitor_weekly_indicators
    where registered_source_id = 'toscane'
      and organization_id is null
  ) <> 3 then
    raise exception 'public Toscane row count changed';
  end if;
end $$;
