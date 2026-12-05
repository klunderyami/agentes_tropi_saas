grant usage on schema private to service_role;
grant select,insert,update,delete on private.workspace_integration_secrets to service_role;
create function public.save_workspace_integration(p_actor uuid,p_org uuid,p_provider text,p_settings jsonb,p_ciphertext text) returns void language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from public.organizations where id=p_org and status='active' for update;
 if not found or not exists(select 1 from public.organization_members where organization_id=p_org and user_id=p_actor and role in ('owner','admin')) then raise exception 'FORBIDDEN'; end if;
 if p_ciphertext is null or length(p_ciphertext)>24000 or p_ciphertext not like 'v1.%' then raise exception 'INVALID_CIPHERTEXT'; end if;
 insert into public.workspace_integrations(organization_id,provider,settings,status) values(p_org,p_provider,p_settings,'configured') on conflict(organization_id,provider) do update set settings=excluded.settings,status='configured',updated_at=now();
 insert into private.workspace_integration_secrets(organization_id,provider,ciphertext) values(p_org,p_provider,p_ciphertext) on conflict(organization_id,provider) do update set ciphertext=excluded.ciphertext,updated_at=now();
end; $$;
create function public.disconnect_workspace_integration(p_actor uuid,p_org uuid,p_provider text) returns void language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from public.organizations where id=p_org and status='active' for update;
 if not found or not exists(select 1 from public.organization_members where organization_id=p_org and user_id=p_actor and role in ('owner','admin')) then raise exception 'FORBIDDEN'; end if;
 delete from public.workspace_integrations where organization_id=p_org and provider=p_provider;
end; $$;
revoke all on function public.save_workspace_integration(uuid,uuid,text,jsonb,text),public.disconnect_workspace_integration(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.save_workspace_integration(uuid,uuid,text,jsonb,text),public.disconnect_workspace_integration(uuid,uuid,text) to service_role;