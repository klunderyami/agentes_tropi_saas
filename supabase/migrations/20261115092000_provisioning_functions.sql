-- Recovered from the applied schema_migrations history in klunder-ai-business.
-- Preserve applied migration versions for deterministic future setup.

-- Fase 1: aprovisionamiento seguro de organizaciones y miembros.
-- Aplicar DESPUÉS de 20261115091000_business_tables.sql.
--
-- Todas las funciones son SECURITY DEFINER con search_path fijo, validan
-- auth.uid(), comprueban el rol del actor y registran auditoría. Ninguna
-- acepta un identificador de usuario sin verificar quién la invoca.

create or replace function public.create_organization(org_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  clean_name text := btrim(coalesce(org_name, ''));
  new_organization_id uuid;
begin
  if actor_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  if char_length(clean_name) < 2 or char_length(clean_name) > 120 then
    raise exception 'INVALID_ORGANIZATION_NAME' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.organization_members m
    where m.user_id = actor_id and m.role = 'owner'
  ) then
    raise exception 'OWNER_ALREADY_HAS_ORGANIZATION' using errcode = '23505';
  end if;

  insert into public.organizations (name)
  values (clean_name)
  returning id into new_organization_id;

  insert into public.organization_members (organization_id, user_id, role)
  values (new_organization_id, actor_id, 'owner');

  insert into public.audit_events
    (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values
    (new_organization_id, actor_id, 'organization.created', 'organization',
     new_organization_id::text, jsonb_build_object('name', clean_name));

  return new_organization_id;
end;
$$
;

create or replace function public.add_organization_member(
  target_organization_id uuid,
  member_email text,
  member_role text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  actor_role text;
  target_user_id uuid;
  clean_email text := lower(btrim(coalesce(member_email, '')));
begin
  if actor_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  if member_role is null or member_role not in ('admin', 'worker') then
    raise exception 'INVALID_ROLE' using errcode = '22023';
  end if;

  select m.role into actor_role
  from public.organization_members m
  where m.organization_id = target_organization_id
    and m.user_id = actor_id;

  if actor_role is null then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  if actor_role = 'worker' or (actor_role = 'admin' and member_role <> 'worker') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  if char_length(clean_email) < 5 or position('@' in clean_email) < 2 then
    raise exception 'INVALID_EMAIL' using errcode = '22023';
  end if;

  select u.id into target_user_id
  from auth.users u
  where lower(u.email) = clean_email
  limit 1;

  if target_user_id is null then
    raise exception 'USER_NOT_FOUND' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.organization_members m
    where m.organization_id = target_organization_id
      and m.user_id = target_user_id
  ) then
    raise exception 'ALREADY_MEMBER' using errcode = '23505';
  end if;

  insert into public.organization_members (organization_id, user_id, role)
  values (target_organization_id, target_user_id, member_role);

  insert into public.audit_events
    (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values
    (target_organization_id, actor_id, 'member.added', 'user',
     target_user_id::text, jsonb_build_object('role', member_role, 'email', clean_email));

  return target_user_id;
end;
$$
;

create or replace function public.update_organization_member_role(
  target_organization_id uuid,
  member_user_id uuid,
  new_role text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  current_role text;
begin
  if actor_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  if new_role is null or new_role not in ('admin', 'worker') then
    raise exception 'INVALID_ROLE' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.organization_members m
    where m.organization_id = target_organization_id
      and m.user_id = actor_id
      and m.role = 'owner'
  ) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  select m.role into current_role
  from public.organization_members m
  where m.organization_id = target_organization_id
    and m.user_id = member_user_id;

  if current_role is null then
    raise exception 'MEMBER_NOT_FOUND' using errcode = 'P0002';
  end if;

  if current_role = 'owner' then
    raise exception 'OWNER_ROLE_IMMUTABLE' using errcode = '42501';
  end if;

  update public.organization_members m
  set role = new_role
  where m.organization_id = target_organization_id
    and m.user_id = member_user_id;

  insert into public.audit_events
    (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values
    (target_organization_id, actor_id, 'member.role_changed', 'user',
     member_user_id::text,
     jsonb_build_object('from', current_role, 'to', new_role));
end;
$$
;

create or replace function public.remove_organization_member(
  target_organization_id uuid,
  member_user_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  actor_role text;
  target_role text;
begin
  if actor_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  select m.role into actor_role
  from public.organization_members m
  where m.organization_id = target_organization_id
    and m.user_id = actor_id;

  if actor_role is null or actor_role not in ('owner', 'admin') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  select m.role into target_role
  from public.organization_members m
  where m.organization_id = target_organization_id
    and m.user_id = member_user_id;

  if target_role is null then
    raise exception 'MEMBER_NOT_FOUND' using errcode = 'P0002';
  end if;

  if target_role = 'owner' then
    raise exception 'OWNER_CANNOT_BE_REMOVED' using errcode = '42501';
  end if;

  if actor_role = 'admin' and target_role <> 'worker' then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  delete from public.organization_members m
  where m.organization_id = target_organization_id
    and m.user_id = member_user_id;

  insert into public.audit_events
    (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values
    (target_organization_id, actor_id, 'member.removed', 'user',
     member_user_id::text, jsonb_build_object('role', target_role));
end;
$$
;

create or replace function public.set_organization_status(
  target_organization_id uuid,
  new_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  current_status text;
begin
  if actor_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  if not public.is_platform_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  if new_status is null or new_status not in ('active', 'suspended', 'pending') then
    raise exception 'INVALID_STATUS' using errcode = '22023';
  end if;

  select o.status into current_status
  from public.organizations o
  where o.id = target_organization_id;

  if current_status is null then
    raise exception 'ORGANIZATION_NOT_FOUND' using errcode = 'P0002';
  end if;

  update public.organizations o
  set status = new_status
  where o.id = target_organization_id;

  insert into public.audit_events
    (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values
    (target_organization_id, actor_id, 'organization.status_changed', 'organization',
     target_organization_id::text,
     jsonb_build_object('from', current_status, 'to', new_status));
end;
$$
;

-- Listado de miembros con correo. Solo propietario/administrador de la empresa.
-- Evita exponer auth.users al cliente y no requiere clave de servicio.
create or replace function public.list_organization_members(target_organization_id uuid)
returns table (
  user_id uuid,
  email text,
  role text,
  joined_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_role text;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  select m.role into actor_role
  from public.organization_members m
  where m.organization_id = target_organization_id
    and m.user_id = auth.uid();

  if actor_role is null or actor_role not in ('owner', 'admin') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  return query
    select m.user_id, coalesce(u.email, ''), m.role, m.created_at
    from public.organization_members m
    left join auth.users u on u.id = m.user_id
    where m.organization_id = target_organization_id
    order by m.created_at asc;
end;
$$
;

revoke all on function public.list_organization_members(uuid) from public, anon
;

grant execute on function public.list_organization_members(uuid) to authenticated
;

revoke all on function public.create_organization(text) from public, anon
;

revoke all on function public.add_organization_member(uuid, text, text) from public, anon
;

revoke all on function public.update_organization_member_role(uuid, uuid, text) from public, anon
;

revoke all on function public.remove_organization_member(uuid, uuid) from public, anon
;

revoke all on function public.set_organization_status(uuid, text) from public, anon
;

grant execute on function public.create_organization(text) to authenticated
;

grant execute on function public.add_organization_member(uuid, text, text) to authenticated
;

grant execute on function public.update_organization_member_role(uuid, uuid, text) to authenticated
;

grant execute on function public.remove_organization_member(uuid, uuid) to authenticated
;

grant execute on function public.set_organization_status(uuid, text) to authenticated
;

comment on function public.create_organization(text) is
  'Crea una organización y su membresía owner para auth.uid(). Una organización por propietario.'
;

comment on function public.add_organization_member(uuid, text, text) is
  'Añade un usuario existente a la organización. Owner: admin/worker. Admin: solo worker.'
;

comment on function public.update_organization_member_role(uuid, uuid, text) is
  'Cambia el rol de un miembro. Solo el propietario. El rol owner no es mutable.'
;

comment on function public.remove_organization_member(uuid, uuid) is
  'Elimina un miembro. Un admin solo puede eliminar trabajadores.'
;

comment on function public.set_organization_status(uuid, text) is
  'Activa, suspende o deja pendiente una organización. Solo superadministrador.'
;
