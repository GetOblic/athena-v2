-- Athena V3 MONITOR-3 Gate M3.7A
-- Additive GetOblic intelligence coverage request inbox.
-- Does not alter existing tables, monitors, sources, jobs, or observations.
-- Does not send email, register a source, or fetch a website.
-- Source migration only. Do not apply this file from application code.
-- Do not run this file against production Supabase until the operator accepts it.
--
-- Customers cannot set or change status. Inserts always start as new.
-- Operational statuses, changed only by a GetOblic operator in Supabase:
--   new        received, awaiting review
--   reviewing  under review
--   accepted   accepted for later coverage consideration
--   declined   will not be added
--   completed  review closed
--
-- Read-only operational review, newest new requests first:
--   select id, created_at, organization_id, organization_name,
--          requester_user_id, requester_email, company_or_brand,
--          website_input, website_normalized, industry, industry_detail,
--          requirements, workspace_language, status
--   from public.athena_intelligence_coverage_requests
--   where status = 'new'
--   order by created_at desc;

create table if not exists public.athena_intelligence_coverage_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  organization_id uuid not null
    references public.organizations(id) on delete restrict,
  organization_name text not null,
  requester_user_id uuid
    references auth.users(id) on delete set null,
  requester_email text,
  company_or_brand text not null,
  website_input text not null,
  website_normalized text not null,
  industry text not null,
  industry_detail text,
  requirements text not null,
  workspace_language text not null,
  fingerprint text not null,
  status text not null default 'new',

  constraint athena_intelligence_coverage_requests_status_chk
    check (status in ('new', 'reviewing', 'accepted', 'declined', 'completed')),

  constraint athena_intelligence_coverage_requests_organization_name_chk
    check (
      char_length(organization_name) between 1 and 200
      and organization_name = btrim(organization_name)
      and organization_name !~ '[[:cntrl:]]'
    ),

  constraint athena_intelligence_coverage_requests_email_chk
    check (
      requester_email is null
      or (
        char_length(requester_email) between 3 and 320
        and requester_email = btrim(requester_email)
        and requester_email !~ '\s'
        and position('@' in requester_email) > 1
      )
    ),

  constraint athena_intelligence_coverage_requests_company_chk
    check (
      char_length(company_or_brand) between 1 and 160
      and company_or_brand = btrim(company_or_brand)
      and company_or_brand !~ '[[:cntrl:]]'
    ),

  constraint athena_intelligence_coverage_requests_website_chk
    check (
      char_length(website_input) between 8 and 500
      and website_input ~ '^https?://'
      and char_length(website_normalized) between 8 and 300
      and website_normalized ~ '^https?://[a-z0-9.-]+(:[0-9]{1,5})?(/[^[:space:]]*)?$'
    ),

  constraint athena_intelligence_coverage_requests_industry_chk
    check (
      industry in (
        'fashion-apparel',
        'furniture-interior',
        'beauty-cosmetics',
        'automotive',
        'hospitality',
        'other'
      )
      and (
        (
          industry = 'other'
          and industry_detail is not null
          and char_length(industry_detail) between 1 and 160
          and industry_detail = btrim(industry_detail)
          and industry_detail !~ '[[:cntrl:]]'
        )
        or (
          industry <> 'other'
          and industry_detail is null
        )
      )
    ),

  constraint athena_intelligence_coverage_requests_requirements_chk
    check (
      char_length(requirements) between 1 and 2000
      and requirements = btrim(requirements)
      and requirements !~ E'[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]'
    ),

  constraint athena_intelligence_coverage_requests_language_chk
    check (workspace_language in ('en', 'fr', 'es', 'it', 'de', 'pt')),

  constraint athena_intelligence_coverage_requests_fingerprint_chk
    check (fingerprint ~ '^[0-9a-f]{64}$'),

  constraint athena_intelligence_coverage_requests_fingerprint_key
    unique (organization_id, fingerprint)
);

comment on table public.athena_intelligence_coverage_requests is
  'GetOblic intelligence coverage request inbox. service_role only. No browser access. A null requester_email means the authenticated account had no email. Organization name is a snapshot of organizations.name.';

comment on column public.athena_intelligence_coverage_requests.requester_email is
  'Snapshot of auth.users.email. Null when that address is unavailable. Never invented and never taken from organizations.business_email.';

comment on column public.athena_intelligence_coverage_requests.status is
  'Operational review state. Customers cannot set it. New rows are new.';

comment on column public.athena_intelligence_coverage_requests.fingerprint is
  'Organization-scoped sha256 of normalized company, website, industry, industry detail, and requirements. Timestamps, language, and requester identity are excluded.';

create index if not exists athena_intelligence_coverage_requests_org_created_idx
  on public.athena_intelligence_coverage_requests (organization_id, created_at desc);

create index if not exists athena_intelligence_coverage_requests_new_created_idx
  on public.athena_intelligence_coverage_requests (created_at desc)
  where status = 'new';

create or replace function public.touch_athena_intelligence_coverage_request()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.status := 'new';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists athena_intelligence_coverage_requests_touch
  on public.athena_intelligence_coverage_requests;

create trigger athena_intelligence_coverage_requests_touch
  before insert or update on public.athena_intelligence_coverage_requests
  for each row
  execute function public.touch_athena_intelligence_coverage_request();

create or replace function public.submit_athena_intelligence_coverage_request(
  p_organization_id uuid,
  p_organization_name text,
  p_requester_user_id uuid,
  p_requester_email text,
  p_company_or_brand text,
  p_website_input text,
  p_website_normalized text,
  p_industry text,
  p_industry_detail text,
  p_requirements text,
  p_workspace_language text,
  p_fingerprint text
)
returns table (
  request_id uuid,
  request_created_at timestamptz,
  is_duplicate boolean
)
language plpgsql
set search_path = public
as $$
declare
  v_id uuid;
  v_created timestamptz;
  v_recent integer;
begin
  if p_organization_id is null or p_requester_user_id is null then
    raise exception 'ATHENA_INTELLIGENCE_COVERAGE_REQUESTER_MISSING'
      using errcode = 'P0001';
  end if;
  if p_fingerprint !~ '^[0-9a-f]{64}$' then
    raise exception 'ATHENA_INTELLIGENCE_COVERAGE_FINGERPRINT_INVALID'
      using errcode = 'P0001';
  end if;

  -- One organization at a time, so concurrent submissions share one count.
  perform 1
  from public.organizations
  where id = p_organization_id
  for update;

  if not found then
    raise exception 'ATHENA_INTELLIGENCE_COVERAGE_ORGANIZATION_MISSING'
      using errcode = 'P0001';
  end if;

  select existing.id, existing.created_at
  into v_id, v_created
  from public.athena_intelligence_coverage_requests as existing
  where existing.organization_id = p_organization_id
    and existing.fingerprint = p_fingerprint;

  if found then
    return query select v_id, v_created, true;
    return;
  end if;

  select count(*)::integer
  into v_recent
  from public.athena_intelligence_coverage_requests as recent
  where recent.organization_id = p_organization_id
    and recent.created_at > now() - interval '24 hours';

  if v_recent >= 10 then
    raise exception 'ATHENA_INTELLIGENCE_COVERAGE_RATE_LIMIT'
      using errcode = 'P0001';
  end if;

  begin
    insert into public.athena_intelligence_coverage_requests (
      organization_id,
      organization_name,
      requester_user_id,
      requester_email,
      company_or_brand,
      website_input,
      website_normalized,
      industry,
      industry_detail,
      requirements,
      workspace_language,
      fingerprint
    ) values (
      p_organization_id,
      p_organization_name,
      p_requester_user_id,
      nullif(btrim(p_requester_email), ''),
      p_company_or_brand,
      p_website_input,
      p_website_normalized,
      p_industry,
      p_industry_detail,
      p_requirements,
      p_workspace_language,
      p_fingerprint
    )
    returning id, created_at into v_id, v_created;
  exception
    when unique_violation then
      select existing.id, existing.created_at
      into v_id, v_created
      from public.athena_intelligence_coverage_requests as existing
      where existing.organization_id = p_organization_id
        and existing.fingerprint = p_fingerprint;
      if not found then
        raise;
      end if;
      return query select v_id, v_created, true;
      return;
  end;

  return query select v_id, v_created, false;
end;
$$;

comment on function public.submit_athena_intelligence_coverage_request(
  uuid, text, uuid, text, text, text, text, text, text, text, text, text
) is
  'Inserts one new coverage request or returns the existing organization fingerprint. Duplicate retries do not consume the 10-request rolling day. Status is always new. service_role only.';

revoke all on function public.touch_athena_intelligence_coverage_request() from public;
revoke all on function public.touch_athena_intelligence_coverage_request() from anon;
revoke all on function public.touch_athena_intelligence_coverage_request() from authenticated;
grant execute on function public.touch_athena_intelligence_coverage_request() to service_role;

revoke all on function public.submit_athena_intelligence_coverage_request(uuid, text, uuid, text, text, text, text, text, text, text, text, text) from public;
revoke all on function public.submit_athena_intelligence_coverage_request(uuid, text, uuid, text, text, text, text, text, text, text, text, text) from anon;
revoke all on function public.submit_athena_intelligence_coverage_request(uuid, text, uuid, text, text, text, text, text, text, text, text, text) from authenticated;
grant execute on function public.submit_athena_intelligence_coverage_request(uuid, text, uuid, text, text, text, text, text, text, text, text, text) to service_role;

alter table public.athena_intelligence_coverage_requests enable row level security;
revoke all on table public.athena_intelligence_coverage_requests from public;
revoke all on table public.athena_intelligence_coverage_requests from anon;
revoke all on table public.athena_intelligence_coverage_requests from authenticated;
grant all on table public.athena_intelligence_coverage_requests to service_role;
