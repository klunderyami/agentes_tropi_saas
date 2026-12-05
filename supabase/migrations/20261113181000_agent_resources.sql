-- Recovered from the applied schema_migrations history in klunder-ai-business.
-- Preserve applied migration versions for deterministic future setup.

-- Fase 1: recursos multiempresa, sin ejecución automática de agentes.
-- Aplicar DESPUÉS de 20261113180000_initial_tenant_security.sql.
create table public.organization_agents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  agent_key text not null check (agent_key ~ '^[a-z0-9][a-z0-9_-]{1,63}$'),
  enabled boolean not null default false,
  configuration jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (organization_id, agent_key)
)
;

create table public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  organization_agent_id uuid not null references public.organization_agents(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued','running','succeeded','failed','cancelled')),
  created_at timestamptz not null default now(),
  finished_at timestamptz
)
;

create index organization_agents_org_idx on public.organization_agents(organization_id)
;

create index agent_runs_org_created_idx on public.agent_runs(organization_id, created_at desc)
;

alter table public.organization_agents enable row level security
;

alter table public.agent_runs enable row level security
;

create policy organization_agents_read_member on public.organization_agents
for select to authenticated using (
  exists (select 1 from public.organization_members m
    where m.organization_id = organization_agents.organization_id
    and m.user_id = (select auth.uid()))
)
;

create policy agent_runs_read_member on public.agent_runs
for select to authenticated using (
  exists (select 1 from public.organization_members m
    where m.organization_id = agent_runs.organization_id
    and m.user_id = (select auth.uid()))
)
;

-- No client-side write policies. Writes require authorized server operations.
-- Enforce consistency between run tenant and agent tenant:
alter table public.organization_agents add constraint organization_agents_id_org_unique unique (id, organization_id)
;

alter table public.agent_runs add constraint agent_runs_agent_same_org_fk
  foreign key (organization_agent_id, organization_id)
  references public.organization_agents(id, organization_id)
;
