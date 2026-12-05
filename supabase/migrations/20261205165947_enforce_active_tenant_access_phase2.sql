create or replace function public.is_org_member(target_organization_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members m
    join public.organizations o on o.id = m.organization_id
    where m.organization_id = target_organization_id
      and m.user_id = auth.uid()
      and o.status = 'active'
  );
$$;
create or replace function public.has_org_role(target_organization_id uuid, allowed_roles text[])
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members m
    join public.organizations o on o.id = m.organization_id
    where m.organization_id = target_organization_id
      and m.user_id = auth.uid()
      and m.role = any(allowed_roles)
      and o.status = 'active'
  );
$$;
create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.platform_admins pa
    where pa.user_id = auth.uid()
  );
$$;
drop policy if exists saas_organization_members_select on public.organization_members;
create policy saas_organization_members_select on public.organization_members
for select to authenticated using (
  ((user_id = (select auth.uid()))
    and exists (select 1 from public.organizations o where o.id = organization_id and o.status = 'active'))
  or public.has_org_role(organization_id, array['owner','admin'])
  or public.is_platform_admin()
);
-- Retain the organizations policy so owners can see their account suspension state.
-- Keep each organization status visible to its member only; all other business data is gated.
create or replace function public.assert_active_organization(target_organization_id uuid)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  if not exists (select 1 from public.organizations o
                 where o.id = target_organization_id and o.status = 'active') then
    raise exception 'ORGANIZATION_INACTIVE' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.assert_active_organization(uuid) from public,anon,authenticated;
-- Definer functions use table lookups to enforce active status, including RPC callers.
create or replace function public.add_organization_member(target_organization_id uuid, member_email text, member_role text)
returns uuid language plpgsql security definer set search_path = ''
as $$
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
$$;
create or replace function public.update_organization_member_role(target_organization_id uuid,member_user_id uuid,new_role text)
returns void language plpgsql security definer set search_path = ''
as $$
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
$$;
create or replace function public.remove_organization_member(target_organization_id uuid,member_user_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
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
$$;
create or replace function public.list_organization_members(target_organization_id uuid)
returns table(user_id uuid,email text,role text,joined_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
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
$$;
-- Ensure no business update path bypasses active-status checks.
