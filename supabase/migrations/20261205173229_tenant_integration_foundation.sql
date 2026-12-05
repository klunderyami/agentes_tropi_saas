create table public.workspace_integrations (
 organization_id uuid not null references public.organizations(id) on delete cascade,
 provider text not null check(provider in ('whatsapp','facebook','instagram','google','n8n','make','webhook')),
 status text not null default 'disconnected' check(status in ('disconnected','configured','verified','error')),
 settings jsonb not null default '{}' check(jsonb_typeof(settings)='object' and length(settings::text)<=8000),
 updated_at timestamptz not null default now(),
 primary key(organization_id,provider)
);
alter table public.workspace_integrations enable row level security;
revoke all on public.workspace_integrations from public,anon,authenticated;
grant select on public.workspace_integrations to authenticated;
grant select,insert,update,delete on public.workspace_integrations to service_role;
create policy integration_read on public.workspace_integrations for select to authenticated using (public.has_org_role(organization_id,array['owner','admin']::text[]) or (select public.is_platform_admin()));
create table private.workspace_integration_secrets (
 organization_id uuid not null,
 provider text not null,
 ciphertext text not null,
 key_version integer not null default 1,
 updated_at timestamptz not null default now(),
 primary key(organization_id,provider),
 foreign key(organization_id,provider) references public.workspace_integrations(organization_id,provider) on delete cascade
);
alter table private.workspace_integration_secrets enable row level security;
revoke all on private.workspace_integration_secrets from public,anon,authenticated;
