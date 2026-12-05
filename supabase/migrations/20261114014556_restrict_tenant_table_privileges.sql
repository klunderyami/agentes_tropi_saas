-- Recovered from the applied schema_migrations history in klunder-ai-business.
-- Preserve applied migration versions for deterministic future setup.

revoke all privileges on table public.organizations, public.organization_members, public.organization_agents, public.agent_runs from anon, authenticated;
grant select on table public.organizations, public.organization_members, public.organization_agents, public.agent_runs to authenticated;
;
