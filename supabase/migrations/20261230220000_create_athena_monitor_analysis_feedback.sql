-- Athena V3 MONITOR-11 Gate M11.6B / M11.6C
-- Additive customer feedback for one Monitor analysis.
-- One row per authenticated user per analysis. A later submission updates that row.
-- Does not alter existing Monitor tables, jobs, observations, or weekly indicators.
-- Does not create SQL functions or triggers.
-- Source migration only. Do not apply this file from application code.
-- Do not run this file against production Supabase until the operator accepts it.
--
-- Composite identity:
--   athena_monitor_jobs already declares
--   constraint athena_monitor_jobs_identity_key unique (id, monitor_id, organization_id)
--   Feedback references that exact key so a job, Monitor, and organization cannot be mixed.
--   athena_monitors already declares
--   constraint athena_monitors_id_organization_key unique (id, organization_id)
--
-- Retention:
--   Feedback cascades when the owning job, Monitor, organization, or user is deleted.
--   There is no customer or Super Admin feedback deletion endpoint.
--   Cascading deletion removes historical feedback from later statistics.
--
-- Missing schema:
--   Application reads must treat an absent table as migration-pending, not as zero feedback.
--
-- Existing relation:
--   CREATE TABLE IF NOT EXISTS is not used. An existing relation of this name
--   must abort the migration so an incompatible table cannot be silently accepted.

do $$
begin
  if to_regclass('public.athena_monitor_analysis_feedback') is not null then
    raise exception
      'public.athena_monitor_analysis_feedback already exists; refuse silent acceptance of an existing relation';
  end if;
end
$$;

create table public.athena_monitor_analysis_feedback (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null
    references public.organizations(id) on delete cascade,
  user_id uuid not null
    references auth.users(id) on delete cascade,
  monitor_id uuid not null,
  job_id uuid not null,
  rating text not null,
  comment text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint athena_monitor_analysis_feedback_user_job_key
    unique (user_id, job_id),

  constraint athena_monitor_analysis_feedback_job_owner_fk
    foreign key (job_id, monitor_id, organization_id)
    references public.athena_monitor_jobs (id, monitor_id, organization_id)
    on delete cascade,

  constraint athena_monitor_analysis_feedback_monitor_owner_fk
    foreign key (monitor_id, organization_id)
    references public.athena_monitors (id, organization_id)
    on delete cascade,

  constraint athena_monitor_analysis_feedback_rating_chk
    check (rating in ('useful', 'not_quite')),

  constraint athena_monitor_analysis_feedback_comment_chk
    check (
      comment is null
      or (
        comment = btrim(comment)
        and char_length(comment) between 1 and 2000
        and comment !~ E'[\\x01-\\x08\\t\\x0B\\x0C\\x0E-\\x1F\\x7F-\\x9F]'
      )
    ),

  constraint athena_monitor_analysis_feedback_timestamp_chk
    check (updated_at >= created_at)
);

comment on table public.athena_monitor_analysis_feedback is
  'Private customer rating of one Monitor analysis. One row per user and job. Cascades with job, Monitor, organization, or user deletion, which removes those rows from later Super Admin statistics. service_role only.';

comment on column public.athena_monitor_analysis_feedback.rating is
  'Current customer rating: useful or not_quite. Updates replace the stored rating. Rating revision history is not retained.';

comment on column public.athena_monitor_analysis_feedback.comment is
  'Optional trimmed customer comment, at most 2000 characters. Ordinary line breaks are preserved. Empty comments are stored as null.';

comment on column public.athena_monitor_analysis_feedback.created_at is
  'Original submission time. Later updates must not change this value.';

comment on column public.athena_monitor_analysis_feedback.updated_at is
  'Latest successful update time. Equal to created_at on first submission.';

create index athena_monitor_analysis_feedback_organization_created_idx
  on public.athena_monitor_analysis_feedback (organization_id, created_at desc, id desc);

create index athena_monitor_analysis_feedback_monitor_created_idx
  on public.athena_monitor_analysis_feedback (monitor_id, created_at desc, id desc);

create index athena_monitor_analysis_feedback_job_idx
  on public.athena_monitor_analysis_feedback (job_id);

create index athena_monitor_analysis_feedback_rating_created_idx
  on public.athena_monitor_analysis_feedback (rating, created_at desc, id desc);

create index athena_monitor_analysis_feedback_created_idx
  on public.athena_monitor_analysis_feedback (created_at desc, id desc);

alter table public.athena_monitor_analysis_feedback enable row level security;
revoke all on table public.athena_monitor_analysis_feedback from public;
revoke all on table public.athena_monitor_analysis_feedback from anon;
revoke all on table public.athena_monitor_analysis_feedback from authenticated;
grant all on table public.athena_monitor_analysis_feedback to service_role;
