create or replace function public.reserve_manual_agent_run(p_actor uuid,p_org uuid,p_agent text,p_request text,p_key uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare aid uuid; rid uuid;
begin
 if p_actor is null or p_key is null or p_request is null or length(p_request) not between 1 and 8000 then raise exception 'INVALID_REQUEST'; end if;
 perform 1 from public.organizations where id=p_org and status='active' for update;
 if not found then raise exception 'INACTIVE_ORGANIZATION'; end if;
 if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=p_actor) then raise exception 'FORBIDDEN'; end if;
 if not exists(select 1 from public.organization_agent_entitlements e join public.agent_catalog c on c.key=e.agent_key where e.organization_id=p_org and e.agent_key=p_agent and c.external_code is not null and e.starts_at<=now() and (e.expires_at is null or e.expires_at>now())) then raise exception 'ENTITLEMENT_REQUIRED'; end if;
 if exists(select 1 from public.agent_runs where organization_id=p_org and idempotency_key=p_key::text) then raise exception 'DUPLICATE_REQUEST'; end if;
 if (select count(*) from public.agent_runs where organization_id=p_org and created_at>now()-interval '24 hours')>=20 then raise exception 'DAILY_LIMIT'; end if;
 if exists(select 1 from public.agent_runs where organization_id=p_org and status='running' and started_at>now()-interval '2 minutes') then raise exception 'RUN_IN_PROGRESS'; end if;
 insert into public.organization_agents(organization_id,agent_key,enabled,created_by) values(p_org,p_agent,true,p_actor) on conflict(organization_id,agent_key) do nothing;
 select id into aid from public.organization_agents where organization_id=p_org and agent_key=p_agent and enabled;
 if aid is null then raise exception 'AGENT_DISABLED'; end if;
 insert into public.agent_runs(organization_id,organization_agent_id,status,input,requested_by,idempotency_key,started_at,attempts,max_attempts) values(p_org,aid,'running',jsonb_build_object('request',p_request),p_actor,p_key::text,now(),1,1) returning id into rid;
 return rid;
end; $$;
revoke all on function public.reserve_manual_agent_run(uuid,uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.reserve_manual_agent_run(uuid,uuid,text,text,uuid) to service_role;
