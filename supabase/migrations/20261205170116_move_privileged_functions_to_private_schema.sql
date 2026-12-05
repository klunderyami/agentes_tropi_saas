-- Privileged functions in nonexposed schema; invoker public RPC contracts retained.
grant usage on schema private to authenticated, service_role;
CREATE OR REPLACE FUNCTION private.add_organization_member(target_organization_id uuid, member_email text, member_role text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor_id uuid := auth.uid(); actor_role text; target_user_id uuid;
clean_email text := lower(btrim(coalesce(member_email, '')));
begin
 if actor_id is null then raise exception 'AUTH_REQUIRED' using errcode='28000'; end if;
 if not exists (select 1 from public.organizations where id=target_organization_id and status='active') then
   raise exception 'ORGANIZATION_INACTIVE' using errcode='42501'; end if;
 if member_role is null or member_role not in ('admin','worker') then raise exception 'INVALID_ROLE' using errcode='22023'; end if;
 select role into actor_role from public.organization_members where organization_id=target_organization_id and user_id=actor_id;
 if actor_role is null or actor_role='worker' or (actor_role='admin' and member_role<>'worker') then
   raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if char_length(clean_email)<5 or position('@' in clean_email)<2 then raise exception 'INVALID_EMAIL' using errcode='22023'; end if;
 select id into target_user_id from auth.users where lower(email)=clean_email limit 1;
 if target_user_id is null then raise exception 'USER_NOT_FOUND' using errcode='P0002'; end if;
 if exists(select 1 from public.organization_members where organization_id=target_organization_id and user_id=target_user_id) then
   raise exception 'ALREADY_MEMBER' using errcode='23505'; end if;
 insert into public.organization_members(organization_id,user_id,role) values(target_organization_id,target_user_id,member_role);
 insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(target_organization_id,actor_id,'member.added','user',target_user_id::text,jsonb_build_object('role',member_role,'email',clean_email));
 return target_user_id;
end;
$function$;
CREATE OR REPLACE FUNCTION private.create_organization(org_name text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
CREATE OR REPLACE FUNCTION private.has_org_role(target_organization_id uuid, allowed_roles text[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from public.organization_members m
    join public.organizations o on o.id = m.organization_id
    where m.organization_id = target_organization_id
      and m.user_id = auth.uid()
      and m.role = any(allowed_roles)
      and o.status = 'active'
  );
$function$;
CREATE OR REPLACE FUNCTION private.is_org_member(target_organization_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from public.organization_members m
    join public.organizations o on o.id = m.organization_id
    where m.organization_id = target_organization_id
      and m.user_id = auth.uid()
      and o.status = 'active'
  );
$function$;
CREATE OR REPLACE FUNCTION private.is_platform_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from public.platform_admins pa
    where pa.user_id = auth.uid()
  );
$function$;
CREATE OR REPLACE FUNCTION private.list_organization_members(target_organization_id uuid)
 RETURNS TABLE(user_id uuid, email text, role text, joined_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode='28000'; end if;
 if not exists(select 1 from public.organizations where id=target_organization_id and status='active') then
   raise exception 'ORGANIZATION_INACTIVE' using errcode='42501'; end if;
 if not exists(select 1 from public.organization_members m where m.organization_id=target_organization_id and m.user_id=auth.uid() and m.role in('owner','admin')) then
   raise exception 'FORBIDDEN' using errcode='42501'; end if;
 return query select m.user_id,coalesce(u.email,'')::text,m.role,m.created_at
 from public.organization_members m left join auth.users u on u.id=m.user_id
 where m.organization_id=target_organization_id order by m.created_at;
end;
$function$;
CREATE OR REPLACE FUNCTION private.remove_organization_member(target_organization_id uuid, member_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor_id uuid := auth.uid(); actor_role text; target_role text;
begin
 if actor_id is null then raise exception 'AUTH_REQUIRED' using errcode='28000'; end if;
 if not exists(select 1 from public.organizations where id=target_organization_id and status='active') then
   raise exception 'ORGANIZATION_INACTIVE' using errcode='42501'; end if;
 select role into actor_role from public.organization_members where organization_id=target_organization_id and user_id=actor_id;
 if actor_role is null or actor_role not in('owner','admin') then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 select role into target_role from public.organization_members where organization_id=target_organization_id and user_id=member_user_id;
 if target_role is null then raise exception 'MEMBER_NOT_FOUND' using errcode='P0002'; end if;
 if target_role='owner' then raise exception 'OWNER_CANNOT_BE_REMOVED' using errcode='42501'; end if;
 if actor_role='admin' and target_role<>'worker' then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 delete from public.organization_members where organization_id=target_organization_id and user_id=member_user_id;
 insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(target_organization_id,actor_id,'member.removed','user',member_user_id::text,jsonb_build_object('role',target_role));
end;
$function$;
CREATE OR REPLACE FUNCTION private.set_organization_status(target_organization_id uuid, new_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
CREATE OR REPLACE FUNCTION private.update_organization_member_role(target_organization_id uuid, member_user_id uuid, new_role text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor_id uuid := auth.uid(); current_role text;
begin
 if actor_id is null then raise exception 'AUTH_REQUIRED' using errcode='28000'; end if;
 if not exists(select 1 from public.organizations where id=target_organization_id and status='active') then
   raise exception 'ORGANIZATION_INACTIVE' using errcode='42501'; end if;
 if new_role is null or new_role not in('admin','worker') then raise exception 'INVALID_ROLE' using errcode='22023'; end if;
 if not exists(select 1 from public.organization_members where organization_id=target_organization_id and user_id=actor_id and role='owner') then
   raise exception 'FORBIDDEN' using errcode='42501'; end if;
 select role into current_role from public.organization_members where organization_id=target_organization_id and user_id=member_user_id;
 if current_role is null then raise exception 'MEMBER_NOT_FOUND' using errcode='P0002'; end if;
 if current_role='owner' then raise exception 'OWNER_ROLE_IMMUTABLE' using errcode='42501'; end if;
 update public.organization_members set role=new_role where organization_id=target_organization_id and user_id=member_user_id;
 insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(target_organization_id,actor_id,'member.role_changed','user',member_user_id::text,jsonb_build_object('from',current_role,'to',new_role));
end;
$function$;
CREATE OR REPLACE FUNCTION public.add_organization_member(target_organization_id uuid, member_email text, member_role text) returns uuid language sql security invoker set search_path = '' as $$select private.add_organization_member(target_organization_id,member_email,member_role);$$;
CREATE OR REPLACE FUNCTION public.create_organization(org_name text) returns uuid language sql security invoker set search_path = '' as $$select private.create_organization(org_name);$$;
CREATE OR REPLACE FUNCTION public.has_org_role(target_organization_id uuid, allowed_roles text[]) returns boolean language sql stable security invoker set search_path = '' as $$select private.has_org_role(target_organization_id,allowed_roles);$$;
CREATE OR REPLACE FUNCTION public.is_org_member(target_organization_id uuid) returns boolean language sql stable security invoker set search_path = '' as $$select private.is_org_member(target_organization_id);$$;
CREATE OR REPLACE FUNCTION public.is_platform_admin() returns boolean language sql stable security invoker set search_path = '' as $$select private.is_platform_admin();$$;
CREATE OR REPLACE FUNCTION public.list_organization_members(target_organization_id uuid) returns table(user_id uuid,email text,role text,joined_at timestamptz) language sql stable security invoker set search_path = '' as $$select * from private.list_organization_members(target_organization_id);$$;
CREATE OR REPLACE FUNCTION public.remove_organization_member(target_organization_id uuid,member_user_id uuid) returns void language sql security invoker set search_path = '' as $$select private.remove_organization_member(target_organization_id,member_user_id);$$;
CREATE OR REPLACE FUNCTION public.set_organization_status(target_organization_id uuid,new_status text) returns void language sql security invoker set search_path = '' as $$select private.set_organization_status(target_organization_id,new_status);$$;
CREATE OR REPLACE FUNCTION public.update_organization_member_role(target_organization_id uuid,member_user_id uuid,new_role text) returns void language sql security invoker set search_path = '' as $$select private.update_organization_member_role(target_organization_id,member_user_id,new_role);$$;
revoke all on function private.add_organization_member(target_organization_id uuid, member_email text, member_role text) from public,anon;
grant execute on function private.add_organization_member(target_organization_id uuid, member_email text, member_role text) to authenticated,service_role;
revoke all on function public.add_organization_member(target_organization_id uuid, member_email text, member_role text) from public,anon;
grant execute on function public.add_organization_member(target_organization_id uuid, member_email text, member_role text) to authenticated,service_role;
revoke all on function private.create_organization(org_name text) from public,anon;
grant execute on function private.create_organization(org_name text) to authenticated,service_role;
revoke all on function public.create_organization(org_name text) from public,anon;
grant execute on function public.create_organization(org_name text) to authenticated,service_role;
revoke all on function private.has_org_role(target_organization_id uuid, allowed_roles text[]) from public,anon;
grant execute on function private.has_org_role(target_organization_id uuid, allowed_roles text[]) to authenticated,service_role;
revoke all on function public.has_org_role(target_organization_id uuid, allowed_roles text[]) from public,anon;
grant execute on function public.has_org_role(target_organization_id uuid, allowed_roles text[]) to authenticated,service_role;
revoke all on function private.is_org_member(target_organization_id uuid) from public,anon;
grant execute on function private.is_org_member(target_organization_id uuid) to authenticated,service_role;
revoke all on function public.is_org_member(target_organization_id uuid) from public,anon;
grant execute on function public.is_org_member(target_organization_id uuid) to authenticated,service_role;
revoke all on function private.is_platform_admin() from public,anon;
grant execute on function private.is_platform_admin() to authenticated,service_role;
revoke all on function public.is_platform_admin() from public,anon;
grant execute on function public.is_platform_admin() to authenticated,service_role;
revoke all on function private.list_organization_members(target_organization_id uuid) from public,anon;
grant execute on function private.list_organization_members(target_organization_id uuid) to authenticated,service_role;
revoke all on function public.list_organization_members(target_organization_id uuid) from public,anon;
grant execute on function public.list_organization_members(target_organization_id uuid) to authenticated,service_role;
revoke all on function private.remove_organization_member(target_organization_id uuid,member_user_id uuid) from public,anon;
grant execute on function private.remove_organization_member(target_organization_id uuid,member_user_id uuid) to authenticated,service_role;
revoke all on function public.remove_organization_member(target_organization_id uuid,member_user_id uuid) from public,anon;
grant execute on function public.remove_organization_member(target_organization_id uuid,member_user_id uuid) to authenticated,service_role;
revoke all on function private.set_organization_status(target_organization_id uuid,new_status text) from public,anon;
grant execute on function private.set_organization_status(target_organization_id uuid,new_status text) to authenticated,service_role;
revoke all on function public.set_organization_status(target_organization_id uuid,new_status text) from public,anon;
grant execute on function public.set_organization_status(target_organization_id uuid,new_status text) to authenticated,service_role;
revoke all on function private.update_organization_member_role(target_organization_id uuid,member_user_id uuid,new_role text) from public,anon;
grant execute on function private.update_organization_member_role(target_organization_id uuid,member_user_id uuid,new_role text) to authenticated,service_role;
revoke all on function public.update_organization_member_role(target_organization_id uuid,member_user_id uuid,new_role text) from public,anon;
grant execute on function public.update_organization_member_role(target_organization_id uuid,member_user_id uuid,new_role text) to authenticated,service_role;
