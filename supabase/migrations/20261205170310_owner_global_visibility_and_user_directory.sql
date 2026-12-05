-- Owner-only global inspection. The client roles remain tenant-scoped.
drop policy if exists business_profiles_members_read on public.business_profiles;
create policy business_profiles_members_read on public.business_profiles for select to authenticated
using(public.is_org_member(organization_id) or public.is_platform_admin());
drop policy if exists org_agent_entitlements_members_read on public.organization_agent_entitlements;
create policy org_agent_entitlements_members_read on public.organization_agent_entitlements for select to authenticated
using(public.is_org_member(organization_id) or public.is_platform_admin());
drop policy if exists profiles_self_read on public.profiles;
create policy profiles_self_read on public.profiles for select to authenticated
using(id=(select auth.uid()) or public.is_platform_admin());
drop policy if exists org_invitations_managers_read on public.organization_invitations;
create policy org_invitations_managers_read on public.organization_invitations for select to authenticated
using(public.has_org_role(organization_id,array['owner','admin']) or public.is_platform_admin());
create or replace function private.list_platform_users()
returns table(user_id uuid,email text,confirmed boolean,created_at timestamptz,organization_count bigint)
language plpgsql stable security definer set search_path=''
as $$
begin
 if auth.uid() is null or not private.is_platform_admin() then
   raise exception 'FORBIDDEN' using errcode='42501';
 end if;
 return query select u.id,coalesce(u.email,'')::text,u.email_confirmed_at is not null,u.created_at,
    count(distinct m.organization_id)
 from auth.users u left join public.organization_members m on m.user_id=u.id
 group by u.id,u.email,u.email_confirmed_at,u.created_at
 order by u.created_at desc;
end;
$$;
create or replace function public.list_platform_users()
returns table(user_id uuid,email text,confirmed boolean,created_at timestamptz,organization_count bigint)
language sql stable security invoker set search_path='' as $$
 select * from private.list_platform_users();
$$;
revoke all on function private.list_platform_users(),public.list_platform_users() from public,anon;
grant execute on function private.list_platform_users(),public.list_platform_users() to authenticated,service_role;
