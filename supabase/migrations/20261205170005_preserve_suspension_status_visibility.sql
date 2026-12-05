create or replace function private.is_org_member_any_status(target_organization_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
 select exists (select 1 from public.organization_members m
 where m.organization_id=target_organization_id and m.user_id=auth.uid());
$$;
revoke all on function private.is_org_member_any_status(uuid) from public,anon;
grant usage on schema private to authenticated;
grant execute on function private.is_org_member_any_status(uuid) to authenticated;
drop policy if exists saas_organizations_select on public.organizations;
create policy saas_organizations_select on public.organizations for select to authenticated
using (private.is_org_member_any_status(id) or public.is_platform_admin());
drop policy if exists saas_organization_members_select on public.organization_members;
create policy saas_organization_members_select on public.organization_members for select to authenticated
using (user_id=(select auth.uid()) or public.has_org_role(organization_id,array['owner','admin']) or public.is_platform_admin());
