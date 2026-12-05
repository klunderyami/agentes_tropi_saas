create function public.load_integration_for_verification(p_actor uuid,p_org uuid,p_provider text) returns table(settings jsonb,ciphertext text,revision timestamptz) language sql security invoker set search_path='' as $$
 select i.settings,s.ciphertext,i.updated_at from public.workspace_integrations i join private.workspace_integration_secrets s using(organization_id,provider) join public.organizations o on o.id=i.organization_id where i.organization_id=p_org and i.provider=p_provider and o.status='active' and exists(select 1 from public.organization_members m where m.organization_id=p_org and m.user_id=p_actor and m.role in ('owner','admin'));
$$;
create function public.finish_integration_verification(p_actor uuid,p_org uuid,p_provider text,p_revision timestamptz,p_verified boolean) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from public.organizations where id=p_org and status='active' for update;
 if not found or not exists(select 1 from public.organization_members where organization_id=p_org and user_id=p_actor and role in ('owner','admin')) then raise exception 'FORBIDDEN'; end if;
 update public.workspace_integrations set status=case when p_verified then 'verified' else 'error' end,updated_at=clock_timestamp() where organization_id=p_org and provider=p_provider and updated_at=p_revision;
 return found;
end; $$;
revoke all on function public.load_integration_for_verification(uuid,uuid,text),public.finish_integration_verification(uuid,uuid,text,timestamptz,boolean) from public,anon,authenticated;
grant execute on function public.load_integration_for_verification(uuid,uuid,text),public.finish_integration_verification(uuid,uuid,text,timestamptz,boolean) to service_role;