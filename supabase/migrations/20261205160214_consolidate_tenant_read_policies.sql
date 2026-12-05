begin;
create policy "saas_organizations_select" on public.organizations for select to authenticated
using(public.is_org_member(id) or public.is_platform_admin());
drop policy if exists organizations_read_member on public.organizations;
drop policy if exists organizations_read_platform_admin on public.organizations;

create policy "saas_organization_members_select" on public.organization_members for select to authenticated
using(user_id=(select auth.uid()) or public.has_org_role(organization_id,array['owner','admin']) or public.is_platform_admin());
drop policy if exists organization_members_read_self on public.organization_members;
drop policy if exists organization_members_read_managers on public.organization_members;
drop policy if exists organization_members_read_platform_admin on public.organization_members;

create policy "saas_organization_agents_select" on public.organization_agents for select to authenticated
using(public.is_org_member(organization_id) or public.is_platform_admin());
drop policy if exists organization_agents_read_member on public.organization_agents;
drop policy if exists organization_agents_read_platform_admin on public.organization_agents;

create policy "saas_agent_runs_select" on public.agent_runs for select to authenticated
using(public.is_org_member(organization_id) or public.is_platform_admin());
drop policy if exists agent_runs_read_member on public.agent_runs;
drop policy if exists agent_runs_read_platform_admin on public.agent_runs;
commit;