-- Recovered from the applied schema_migrations history in klunder-ai-business.
-- Preserve applied migration versions for deterministic future setup.

-- Fase 1: superadministrador de plataforma, funciones auxiliares de rol
-- y políticas de lectura ampliadas. No elimina ni modifica las políticas existentes.
--
-- Aplicar DESPUÉS de 20261114012500_restrict_tenant_table_privileges.sql.
-- El primer superadministrador se designa manualmente desde el SQL Editor:
--   insert into public.platform_admins (user_id)
--   select id from auth.users where lower(email) = lower('correo@klunderstudio.com')
--   on conflict (user_id) do nothing;

create table public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
)
;

alter table public.platform_admins enable row level security
;

-- Cada usuario solo puede comprobar si él mismo es superadministrador.
create policy platform_admins_read_self on public.platform_admins
for select to authenticated
using (user_id = (select auth.uid()))
;

revoke all privileges on table public.platform_admins from anon, authenticated
;

grant select on table public.platform_admins to authenticated
;

-- Funciones SECURITY DEFINER: consultan membresías sin disparar las políticas
-- de organization_members y, por tanto, sin recursión. El search_path fijo evita
-- que un esquema manipulado por el cliente redirija las referencias.
create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.platform_admins pa
    where pa.user_id = auth.uid()
  );
$$
;

create or replace function public.is_org_member(target_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members m
    where m.organization_id = target_organization_id
      and m.user_id = auth.uid()
  );
$$
;

create or replace function public.has_org_role(
  target_organization_id uuid,
  allowed_roles text[]
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members m
    where m.organization_id = target_organization_id
      and m.user_id = auth.uid()
      and m.role = any (allowed_roles)
  );
$$
;

-- Ningún rol anónimo puede invocar las funciones auxiliares.
revoke all on function public.is_platform_admin() from public, anon
;

revoke all on function public.is_org_member(uuid) from public, anon
;

revoke all on function public.has_org_role(uuid, text[]) from public, anon
;

grant execute on function public.is_platform_admin() to authenticated
;

grant execute on function public.is_org_member(uuid) to authenticated
;

grant execute on function public.has_org_role(uuid, text[]) to authenticated
;

-- Ampliación de organizaciones para estado operativo y configuración.
alter table public.organizations
  add column status text not null default 'active',
  add column timezone text not null default 'UTC',
  add column settings jsonb not null default '{}'::jsonb,
  add column updated_at timestamptz not null default now()
;

alter table public.organizations
  add constraint organizations_status_check
  check (status in ('active', 'suspended', 'pending'))
;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$
;

create trigger organizations_set_updated_at
before update on public.organizations
for each row execute function public.set_updated_at()
;

-- Lectura para el superadministrador de Klunder Studio.
create policy organizations_read_platform_admin on public.organizations
for select to authenticated
using (public.is_platform_admin())
;

-- Propietarios y administradores pueden ver los miembros de su propia empresa.
create policy organization_members_read_managers on public.organization_members
for select to authenticated
using (public.has_org_role(organization_id, array['owner', 'admin']::text[]))
;

create policy organization_members_read_platform_admin on public.organization_members
for select to authenticated
using (public.is_platform_admin())
;

create policy organization_agents_read_platform_admin on public.organization_agents
for select to authenticated
using (public.is_platform_admin())
;

create policy agent_runs_read_platform_admin on public.agent_runs
for select to authenticated
using (public.is_platform_admin())
;
