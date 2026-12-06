-- Disposable checks for the intelligence coverage request inbox.
-- This file is not a production migration.

insert into auth.users (id) values
  ('33333333-3333-4333-8333-333333333333'),
  ('44444444-4444-4444-8444-444444444444'),
  ('55555555-5555-4555-8555-555555555555')
on conflict (id) do nothing;

insert into public.organizations (id) values
  ('11111111-1111-4111-8111-111111111111'),
  ('22222222-2222-4222-8222-222222222222'),
  ('66666666-6666-4666-8666-666666666666')
on conflict (id) do nothing;

do $$
declare
  v_id uuid;
  v_duplicate uuid;
  v_other uuid;
  v_status text;
  v_email text;
  v_count integer;
  v_recent integer;
  v_policies integer;
  v_foreign_keys integer;
  v_default text;
  v_rls boolean;
  v_anon boolean;
  v_authenticated boolean;
  v_service boolean;
  v_anon_execute boolean;
  v_authenticated_execute boolean;
  v_service_execute boolean;
  v_index integer;
begin
  select column_default
  into v_default
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'athena_intelligence_coverage_requests'
    and column_name = 'status';
  if v_default is null or position('new' in v_default) = 0 then
    raise exception 'default status is not new: %', v_default;
  end if;

  select c.relrowsecurity
  into v_rls
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = 'athena_intelligence_coverage_requests';
  if v_rls is not true then
    raise exception 'row level security is not enabled';
  end if;

  select count(*)
  into v_policies
  from pg_policies
  where schemaname = 'public'
    and tablename = 'athena_intelligence_coverage_requests';
  if v_policies <> 0 then
    raise exception 'customer policies exist: %', v_policies;
  end if;

  select count(*)
  into v_foreign_keys
  from pg_constraint
  where conrelid = 'public.athena_intelligence_coverage_requests'::regclass
    and contype = 'f';
  if v_foreign_keys <> 2 then
    raise exception 'expected organization and user foreign keys, found %', v_foreign_keys;
  end if;

  select
    has_table_privilege('anon', 'public.athena_intelligence_coverage_requests', 'SELECT'),
    has_table_privilege('authenticated', 'public.athena_intelligence_coverage_requests', 'SELECT'),
    has_table_privilege('service_role', 'public.athena_intelligence_coverage_requests', 'SELECT'),
    has_function_privilege(
      'anon',
      'public.submit_athena_intelligence_coverage_request(uuid,text,uuid,text,text,text,text,text,text,text,text,text)',
      'EXECUTE'
    ),
    has_function_privilege(
      'authenticated',
      'public.submit_athena_intelligence_coverage_request(uuid,text,uuid,text,text,text,text,text,text,text,text,text)',
      'EXECUTE'
    ),
    has_function_privilege(
      'service_role',
      'public.submit_athena_intelligence_coverage_request(uuid,text,uuid,text,text,text,text,text,text,text,text,text)',
      'EXECUTE'
    )
  into v_anon, v_authenticated, v_service, v_anon_execute, v_authenticated_execute, v_service_execute;

  if v_anon or v_authenticated or v_anon_execute or v_authenticated_execute then
    raise exception 'anon or authenticated can reach the coverage inbox';
  end if;
  if not v_service or not v_service_execute then
    raise exception 'service_role cannot reach the coverage inbox';
  end if;

  select request_id
  into v_id
  from public.submit_athena_intelligence_coverage_request(
    '11111111-1111-4111-8111-111111111111',
    'Northwind',
    '33333333-3333-4333-8333-333333333333',
    null,
    'Acme',
    'https://www.acme.example/shop/',
    'https://acme.example/shop',
    'fashion-apparel',
    null,
    'Cover outerwear.',
    'en',
    lpad(to_hex(1), 64, '0')
  );

  select status, requester_email
  into v_status, v_email
  from public.athena_intelligence_coverage_requests
  where id = v_id;
  if v_status <> 'new' or v_email is not null then
    raise exception 'new request did not keep default status and an explicit null email';
  end if;

  select request_id
  into v_duplicate
  from public.submit_athena_intelligence_coverage_request(
    '11111111-1111-4111-8111-111111111111',
    'Northwind',
    '44444444-4444-4444-8444-444444444444',
    'other@northwind.test',
    'Acme',
    'https://www.acme.example/shop/',
    'https://acme.example/shop',
    'fashion-apparel',
    null,
    'Cover outerwear.',
    'fr',
    lpad(to_hex(1), 64, '0')
  );
  if v_duplicate <> v_id then
    raise exception 'duplicate fingerprint created another request';
  end if;

  select count(*)
  into v_count
  from public.athena_intelligence_coverage_requests
  where organization_id = '11111111-1111-4111-8111-111111111111'
    and fingerprint = lpad(to_hex(1), 64, '0');
  if v_count <> 1 then
    raise exception 'duplicate retry inserted another row: %', v_count;
  end if;

  select request_id
  into v_other
  from public.submit_athena_intelligence_coverage_request(
    '22222222-2222-4222-8222-222222222222',
    'Contoso',
    '44444444-4444-4444-8444-444444444444',
    'owner@contoso.test',
    'Acme',
    'https://www.acme.example/shop/',
    'https://acme.example/shop',
    'fashion-apparel',
    null,
    'Cover outerwear.',
    'es',
    lpad(to_hex(1), 64, '0')
  );
  if v_other = v_id then
    raise exception 'tenant isolation returned another organization request';
  end if;

  begin
    perform public.submit_athena_intelligence_coverage_request(
      '11111111-1111-4111-8111-111111111111',
      'Northwind',
      '33333333-3333-4333-8333-333333333333',
      null,
      'Acme',
      'https://acme.example/',
      'https://acme.example/',
      'not-an-industry',
      null,
      'Cover outerwear.',
      'en',
      lpad(to_hex(90), 64, '0')
    );
    raise exception 'invalid industry was accepted';
  exception
    when check_violation then
      null;
  end;

  begin
    perform public.submit_athena_intelligence_coverage_request(
      '99999999-9999-4999-8999-999999999999',
      'Missing',
      '33333333-3333-4333-8333-333333333333',
      null,
      'Acme',
      'https://acme.example/',
      'https://acme.example/',
      'fashion-apparel',
      null,
      'Cover outerwear.',
      'en',
      lpad(to_hex(91), 64, '0')
    );
    raise exception 'missing organization was accepted';
  exception
    when sqlstate 'P0001' then
      if sqlerrm not like '%ATHENA_INTELLIGENCE_COVERAGE_ORGANIZATION_MISSING%' then
        raise;
      end if;
  end;

  update public.athena_intelligence_coverage_requests
  set created_at = now() - interval '25 hours'
  where id = v_id;

  for v_index in 2..11 loop
    perform public.submit_athena_intelligence_coverage_request(
      '11111111-1111-4111-8111-111111111111',
      'Northwind',
      '33333333-3333-4333-8333-333333333333',
      'owner@northwind.test',
      'Brand ' || v_index::text,
      'https://brand-' || v_index::text || '.example/',
      'https://brand-' || v_index::text || '.example/',
      'hospitality',
      null,
      'Cover this market.',
      'de',
      lpad(to_hex(v_index), 64, '0')
    );
  end loop;

  begin
    perform public.submit_athena_intelligence_coverage_request(
      '11111111-1111-4111-8111-111111111111',
      'Northwind',
      '33333333-3333-4333-8333-333333333333',
      null,
      'Eleventh',
      'https://eleventh.example/',
      'https://eleventh.example/',
      'automotive',
      null,
      'Cover this market.',
      'pt',
      lpad(to_hex(12), 64, '0')
    );
    raise exception 'rate limit was not enforced';
  exception
    when sqlstate 'P0001' then
      if sqlerrm not like '%ATHENA_INTELLIGENCE_COVERAGE_RATE_LIMIT%' then
        raise;
      end if;
  end;

  select request_id
  into v_duplicate
  from public.submit_athena_intelligence_coverage_request(
    '11111111-1111-4111-8111-111111111111',
    'Northwind',
    '55555555-5555-4555-8555-555555555555',
    null,
    'Acme',
    'https://www.acme.example/shop/',
    'https://acme.example/shop',
    'fashion-apparel',
    null,
    'Cover outerwear.',
    'it',
    lpad(to_hex(1), 64, '0')
  );
  if v_duplicate <> v_id then
    raise exception 'an aged duplicate was not returned before the rate limit';
  end if;

  select count(*)
  into v_recent
  from public.athena_intelligence_coverage_requests
  where organization_id = '11111111-1111-4111-8111-111111111111'
    and created_at > now() - interval '24 hours';
  if v_recent <> 10 then
    raise exception 'rolling window count is %, expected 10', v_recent;
  end if;

  for v_index in 1..9 loop
    perform public.submit_athena_intelligence_coverage_request(
      '66666666-6666-4666-8666-666666666666',
      'Fabrikam',
      '55555555-5555-4555-8555-555555555555',
      null,
      'Held ' || v_index::text,
      'https://held-' || v_index::text || '.example/',
      'https://held-' || v_index::text || '.example/',
      'beauty-cosmetics',
      null,
      'Prepare the concurrent limit.',
      'en',
      lpad(to_hex(100 + v_index), 64, '0')
    );
  end loop;
end
$$;
