-- Athena V3 MONITOR-6 M6.3H4A.
-- Additive local migration. Do not apply this file to production from application code.
-- Do not apply it during diagnosis.
--
-- A later color page of the same family enriches the private observation
-- while that browser execution is still queued or processing.
-- Identity columns stay immutable. A terminal execution stays immutable.
-- Public observations and discovery coverage stay immutable.

create or replace function public.reject_athena_monitor_observation_mutation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  parent_status text;
begin
  if TG_TABLE_NAME = 'athena_monitor_observations'
     and TG_OP = 'UPDATE'
     and new.id is not distinct from old.id
     and new.organization_id is not distinct from old.organization_id
     and new.monitor_id is not distinct from old.monitor_id
     and new.job_id is not distinct from old.job_id
     and new.source_id is not distinct from old.source_id
     and new.family_id is not distinct from old.family_id
     and new.product_url is not distinct from old.product_url
     and new.threshold_match is not distinct from old.threshold_match
     and new.public_observation_id is not distinct from old.public_observation_id
     and new.reused is not distinct from old.reused
     and new.category_ids is not distinct from old.category_ids
     and new.discovery_coverage_id is not distinct from old.discovery_coverage_id
     and new.created_at is not distinct from old.created_at
     and new.acquisition_channel is not distinct from old.acquisition_channel
     and new.parser_version is not distinct from old.parser_version
     and new.acquisition_provenance is not distinct from old.acquisition_provenance
     and new.acquisition_channel = 'browser_companion'
     and (
       new.observation_payload is distinct from old.observation_payload
       or new.observed_at is distinct from old.observed_at
     )
  then
    select status into parent_status
    from public.athena_monitor_jobs
    where id = new.job_id
      and organization_id = new.organization_id
      and monitor_id = new.monitor_id;
    if parent_status in ('queued', 'processing') then
      return new;
    end if;
  end if;
  raise exception 'monitor_observation_immutable';
end;
$$;

comment on function public.reject_athena_monitor_observation_mutation() is
  'BEFORE UPDATE guard. Private browser evidence may be enriched only while its job is queued or processing. Identity, public observations, discovery coverage, and terminal executions stay immutable.';
