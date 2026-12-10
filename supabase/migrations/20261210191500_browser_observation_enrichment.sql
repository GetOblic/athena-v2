-- Athena V3 MONITOR-6 M6.3H4B.
-- Additive local migration. Do not apply this file to production from application code.
-- Do not apply it during diagnosis.
--
-- A later color page of the same family enriches the private observation
-- while that browser execution is still queued or processing.
-- The parent job row is locked before that decision. Concurrent finalization
-- holds the same row lock, so the status read cannot pass under a commit
-- that has already made the execution terminal.
--
-- Lock order: this BEFORE UPDATE already holds the observation row.
-- Finalization, recovery, claim, heartbeat, yield, and cancellation lock
-- the job row and do not update an observation. Publication locks the job,
-- then inserts. This function waits on the job row only and does not lock
-- any table those functions lock after the job.
--
-- mergeBrowserEvidencePayload copies the stored payload and replaces only
-- browserEvidence. Every other payload field stays. The replacement is
-- { v: 1, variants, popularity }. Variant objects carry colorId, optionId,
-- and state, plus lengthId, values, or observedAt when the merge emits them.
-- At most 80 variants are stored. Popularity already present on the row
-- cannot be replaced. Identity columns stay immutable.
-- A terminal execution stays immutable.
-- Public observations and discovery coverage stay immutable.

create or replace function public.reject_athena_monitor_observation_mutation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  parent_status text;
  old_evidence jsonb;
  new_evidence jsonb;
  evidence_keys text[];
  variant jsonb;
  variant_key text;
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
    if new.observation_payload is distinct from old.observation_payload then
      if jsonb_typeof(old.observation_payload) is distinct from 'object'
         or jsonb_typeof(new.observation_payload) is distinct from 'object'
         or (old.observation_payload - 'browserEvidence')
            is distinct from (new.observation_payload - 'browserEvidence')
         or (
           old.observation_payload ? 'browserEvidence'
           and not (new.observation_payload ? 'browserEvidence')
         )
      then
        raise exception 'monitor_observation_immutable';
      end if;

      old_evidence := old.observation_payload -> 'browserEvidence';
      new_evidence := new.observation_payload -> 'browserEvidence';
      if jsonb_typeof(new_evidence) is distinct from 'object' then
        raise exception 'monitor_observation_immutable';
      end if;

      select coalesce(array_agg(object_key order by object_key), array[]::text[])
      into evidence_keys
      from jsonb_object_keys(new_evidence) as object_keys(object_key);
      if evidence_keys is distinct from array['popularity', 'v', 'variants']::text[]
         or jsonb_typeof(new_evidence -> 'v') is distinct from 'number'
         or new_evidence -> 'v' is distinct from '1'::jsonb
         or jsonb_typeof(new_evidence -> 'variants') is distinct from 'array'
         or jsonb_array_length(new_evidence -> 'variants') > 80
      then
        raise exception 'monitor_observation_immutable';
      end if;

      for variant in
        select value
        from jsonb_array_elements(new_evidence -> 'variants')
      loop
        if jsonb_typeof(variant) is distinct from 'object'
           or not (variant ? 'colorId')
           or not (variant ? 'optionId')
           or not (variant ? 'state')
           or (variant ->> 'state') not in (
             'AVAILABLE',
             'UNAVAILABLE',
             'UNKNOWN',
             'CONFLICTING'
           )
        then
          raise exception 'monitor_observation_immutable';
        end if;
        for variant_key in
          select object_key
          from jsonb_object_keys(variant) as object_keys(object_key)
        loop
          if variant_key not in (
            'colorId',
            'optionId',
            'lengthId',
            'state',
            'values',
            'observedAt'
          ) then
            raise exception 'monitor_observation_immutable';
          end if;
        end loop;
      end loop;

      if jsonb_typeof(new_evidence -> 'popularity') = 'object' then
        select coalesce(array_agg(object_key order by object_key), array[]::text[])
        into evidence_keys
        from jsonb_object_keys(new_evidence -> 'popularity') as object_keys(object_key);
        if evidence_keys is distinct from array[
          'complete',
          'denominator',
          'enumeratedCards',
          'position',
          'ruleId',
          'sortConfirmed'
        ]::text[] then
          raise exception 'monitor_observation_immutable';
        end if;
      elsif jsonb_typeof(new_evidence -> 'popularity') is distinct from 'null' then
        raise exception 'monitor_observation_immutable';
      end if;

      if jsonb_typeof(old_evidence) = 'object'
         and old_evidence ? 'popularity'
         and jsonb_typeof(old_evidence -> 'popularity') is distinct from 'null'
         and new_evidence -> 'popularity' is distinct from old_evidence -> 'popularity'
      then
        raise exception 'monitor_observation_immutable';
      end if;
    end if;

    -- The observation row lock is already held. Wait for the job row next.
    -- A finalization that locked the job first commits its terminal status
    -- before this read resumes. Do not skip a locked job row.
    select status
    into parent_status
    from public.athena_monitor_jobs
    where id = new.job_id
      and organization_id = new.organization_id
      and monitor_id = new.monitor_id
    for update;

    if parent_status in ('queued', 'processing') then
      return new;
    end if;
  end if;

  raise exception 'monitor_observation_immutable';
end;
$$;

comment on function public.reject_athena_monitor_observation_mutation() is
  'BEFORE UPDATE guard. Private browser evidence may gain merged variant rows only while its job row is locked and still queued or processing. Unrelated payload fields, stored popularity, identity, public observations, discovery coverage, and terminal executions stay immutable.';
