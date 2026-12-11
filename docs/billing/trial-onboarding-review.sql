-- Candidate: requires billing_trials table. Replace existing private RPC only after tests.
create or replace function private.create_organization(org_name text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 actor_id uuid := auth.uid();
 clean_name text := btrim(coalesce(org_name,''));
 new_organization_id uuid;
begin
 if actor_id is null then raise exception 'AUTH_REQUIRED' using errcode='28000'; end if;
 if char_length(clean_name)<2 or char_length(clean_name)>120 then raise exception 'INVALID_ORGANIZATION_NAME' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor_id::text,0));
 if exists(select 1 from public.organization_members m where m.user_id=actor_id and m.role='owner') then raise exception 'OWNER_ALREADY_HAS_ORGANIZATION' using errcode='23505'; end if;
 insert into public.organizations(name) values(clean_name) returning id into new_organization_id;
 insert into public.organization_members(organization_id,user_id,role) values(new_organization_id,actor_id,'owner');
 insert into public.billing_trials(organization_id,owner_id,starts_at,ends_at)
 values(new_organization_id,actor_id,now(),now()+interval '120 hours')
 on conflict(owner_id) do nothing;
 insert into public.organization_agent_entitlements(organization_id,agent_key,source,starts_at,expires_at)
 select new_organization_id,a.key,'included',t.starts_at,t.ends_at
 from public.billing_trials t
 join public.subscription_plans p on p.key='basico'
 join public.agent_catalog a on (p.limits->'agent_keys') ? a.key
 where t.organization_id=new_organization_id and a.external_code is not null
 on conflict(organization_id,agent_key) do nothing;
 insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(new_organization_id,actor_id,'organization.created','organization',new_organization_id::text,jsonb_build_object('name',clean_name));
 return new_organization_id;
end; $$;
-- Preserve existing RPC privileges; verify authenticated wrapper and private schema exposure.
-- No backfill for existing organizations. Review organization insert triggers for permanent
-- included entitlements, and ensure effective access checks before enabling rollout.

-- Replace the existing initialization trigger function in the same migration.
-- Existing organizations and their grants are not modified.
create or replace function private.saas_initialize_organization()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.business_profiles(organization_id,business_name)
 values(new.id,new.name) on conflict(organization_id) do nothing;
 return new;
end; $$;
-- Reconciliation must convert expiring trial included grants to subscription grants
-- only when provenance matches the trial record. Preserve unrelated grants.
