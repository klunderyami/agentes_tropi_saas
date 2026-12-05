create or replace function private.configure_workspace_agent(p_org uuid,p_agent text,p_configuration jsonb,p_enabled boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.organization_members m join public.organizations o on o.id=m.organization_id where m.organization_id=p_org and m.user_id=auth.uid() and m.role in ('owner','admin') and o.status='active') then raise exception 'FORBIDDEN'; end if;
 if not exists(select 1 from public.organization_agent_entitlements e join public.agent_catalog c on c.key=e.agent_key where e.organization_id=p_org and e.agent_key=p_agent and c.external_code is not null and e.starts_at<=now() and (e.expires_at is null or e.expires_at>now())) then raise exception 'ENTITLEMENT_REQUIRED'; end if;
 if p_enabled is null or p_configuration is null or jsonb_typeof(p_configuration)<>'object' or length(p_configuration::text)>12000 then raise exception 'INVALID_CONFIGURATION'; end if;
 insert into public.organization_agents(organization_id,agent_key,enabled,configuration,created_by) values(p_org,p_agent,p_enabled,jsonb_build_object('tone',left(p_configuration->>'tone',200),'objectives',left(p_configuration->>'objectives',1500),'instructions',left(p_configuration->>'instructions',2000),'memory_enabled',coalesce(p_configuration->'memory_enabled'='true'::jsonb,false)),auth.uid())
 on conflict(organization_id,agent_key) do update set enabled=excluded.enabled,configuration=excluded.configuration,updated_at=now();
end; $$;
create or replace function public.configure_workspace_agent(p_org uuid,p_agent text,p_configuration jsonb,p_enabled boolean)
returns void language sql security invoker set search_path='' as $$ select private.configure_workspace_agent(p_org,p_agent,p_configuration,p_enabled); $$;
revoke all on function private.configure_workspace_agent(uuid,text,jsonb,boolean),public.configure_workspace_agent(uuid,text,jsonb,boolean) from public,anon;
grant execute on function private.configure_workspace_agent(uuid,text,jsonb,boolean),public.configure_workspace_agent(uuid,text,jsonb,boolean) to authenticated;
revoke insert,update,delete,truncate on public.organization_agents from anon,authenticated;
