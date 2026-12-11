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
 insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(new_organization_id,actor_id,'organization.created','organization',new_organization_id::text,jsonb_build_object('name',clean_name));
 return new_organization_id;
end; $$;
-- Preserve existing RPC privileges; verify authenticated wrapper and private schema exposure.
-- No backfill for existing organizations. Review organization insert triggers for permanent
-- included entitlements, and ensure effective access checks before enabling rollout.
