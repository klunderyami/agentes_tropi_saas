-- Recovered from the applied schema_migrations history in klunder-ai-business.
-- Preserve applied migration versions for deterministic future setup.

-- Fase 1: esquema multiempresa (NO aplicado).
-- Requiere revisión y pruebas en proyecto Supabase independiente.
create extension if not exists pgcrypto
;

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  created_at timestamptz not null default now()
)
;

create table public.organization_members (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','admin','worker')),
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
)
;

create index organization_members_user_idx on public.organization_members(user_id)
;

alter table public.organizations enable row level security
;

alter table public.organization_members enable row level security
;

-- Lectura limitada a organizaciones propias; los cambios se harán
-- mediante operaciones de backend autorizadas y auditadas.
create policy organizations_read_member on public.organizations
for select to authenticated
using (
  exists (
    select 1 from public.organization_members m
    where m.organization_id = organizations.id
      and m.user_id = (select auth.uid())
  )
)
;

-- Evitar políticas recursivas sobre organization_members.
-- La lectura inicial solo permite al usuario consultar su propia membresía.
create policy organization_members_read_self on public.organization_members
for select to authenticated
using (user_id = (select auth.uid()))
;

-- No se conceden políticas INSERT/UPDATE/DELETE al cliente.
-- El aprovisionamiento inicial y las invitaciones requieren endpoints
-- privilegiados con comprobación explícita de identidad y permisos.
;
