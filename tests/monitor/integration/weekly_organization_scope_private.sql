-- Private-row checks. Run only after the public-only rollback has been
-- reapplied, so this file is the first writer of organization_id values.
-- Synthetic tenants. Not a production migration.

\set ON_ERROR_STOP on

insert into public.organizations (id)
values
  ('20000000-0000-4000-8000-00000000000a'),
  ('20000000-0000-4000-8000-00000000000b')
on conflict (id) do nothing;

-- 3, 4, and 14. The same source, week, and category can exist for two organizations.
insert into public.athena_monitor_weekly_indicators (
  id, organization_id, source_id, registered_source_id, record_kind, family_id, canonical_url,
  cycle_key, acquired_at, observation_outcome, coverage_status, category_keys,
  payload, finalized_at
) values
(
  'b1000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-00000000000a',
  '10000000-0000-4000-8000-000000000003',
  'bonobo',
  'product',
  'family-private',
  'https://bonoboplanet.com/robe-longue-36125282222001111.html',
  '2026-W50',
  '2026-12-10T11:00:00Z',
  'observed',
  'complete',
  array['robes'],
  '{"v":"1","kind":"product","observation":"observed","acquiredAt":"2026-12-10T11:00:00Z"}'::jsonb,
  '2026-12-10T12:00:00Z'
),
(
  'b1000000-0000-4000-8000-000000000002',
  '20000000-0000-4000-8000-00000000000b',
  '10000000-0000-4000-8000-000000000003',
  'bonobo',
  'product',
  'family-private',
  'https://bonoboplanet.com/robe-longue-36125282222001111.html',
  '2026-W50',
  '2026-12-10T11:05:00Z',
  'observed',
  'complete',
  array['robes'],
  '{"v":"1","kind":"product","observation":"observed","acquiredAt":"2026-12-10T11:05:00Z"}'::jsonb,
  '2026-12-10T12:00:00Z'
);

-- 5 and 13. A second row in the same organization scope is rejected, so reuse cannot insert another baseline.
do $$
begin
  insert into public.athena_monitor_weekly_indicators (
    organization_id, source_id, registered_source_id, record_kind, family_id, canonical_url,
    cycle_key, acquired_at, observation_outcome, coverage_status, category_keys,
    payload, finalized_at
  ) values (
    '20000000-0000-4000-8000-00000000000a',
    '10000000-0000-4000-8000-000000000003',
    'bonobo',
    'product',
    'family-private',
    'https://bonoboplanet.com/robe-longue-36125282222001111.html',
    '2026-W50',
    '2026-12-10T11:30:00Z',
    'observed',
    'complete',
    array['robes'],
    '{"v":"1","kind":"product","observation":"observed","acquiredAt":"2026-12-10T11:30:00Z"}'::jsonb,
    '2026-12-10T12:30:00Z'
  );
  raise exception 'duplicate private product was accepted';
exception
  when unique_violation then
    null;
end $$;

-- 8. Private organization identity cannot move to the other tenant.
do $$
begin
  update public.athena_monitor_weekly_indicators
  set organization_id = '20000000-0000-4000-8000-00000000000b'
  where id = 'b1000000-0000-4000-8000-000000000001';
  raise exception 'private organization identity was changed';
exception
  when others then
    if sqlerrm not like '%immutable%' then
      raise;
    end if;
end $$;

do $$
begin
  if (
    select organization_id::text
    from public.athena_monitor_weekly_indicators
    where id = 'b1000000-0000-4000-8000-000000000001'
  ) is distinct from '20000000-0000-4000-8000-00000000000a' then
    raise exception 'private row organization changed';
  end if;
  if (
    select acquired_at
    from public.athena_monitor_weekly_indicators
    where id = 'b1000000-0000-4000-8000-000000000001'
  ) is distinct from '2026-12-10T11:00:00Z'::timestamptz then
    raise exception 'private row timestamp changed';
  end if;
  if (
    select count(*)
    from public.athena_monitor_weekly_indicators
    where registered_source_id = 'toscane'
      and organization_id is null
  ) <> 3 then
    raise exception 'private inserts changed public Toscane rows';
  end if;
end $$;
