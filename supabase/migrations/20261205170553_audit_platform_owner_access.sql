-- Record every successful global panel access against the authenticated actor.
create or replace function private.record_platform_access()
returns void language plpgsql security definer set search_path=''
as $$
declare actor_id uuid := auth.uid();
begin
 if actor_id is null or not private.is_platform_admin() then
   raise exception 'FORBIDDEN' using errcode='42501';
 end if;
 insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(null,actor_id,'platform.accessed','platform',null,'{}'::jsonb);
end;
$$;
create or replace function public.record_platform_access()
returns void language sql security invoker set search_path=''
as $$ select private.record_platform_access(); $$;
revoke all on function private.record_platform_access(),public.record_platform_access() from public,anon;
grant execute on function private.record_platform_access(),public.record_platform_access() to authenticated,service_role;
