-- Phase 2: invite by confirmed email; no public bearer tokens or service key.
create table if not exists public.organization_invitations (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 email text not null check (length(email) between 5 and 320 and email=lower(btrim(email))),
 role text not null check (role in ('admin','worker')),
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default (now()+interval '14 days'),
 accepted_at timestamptz,
 revoked_at timestamptz
);
create unique index if not exists org_invitations_one_pending_email
on public.organization_invitations(organization_id,email) where accepted_at is null and revoked_at is null;
create index if not exists org_invitations_email_active_lookup
on public.organization_invitations(email,expires_at)
where accepted_at is null and revoked_at is null;
alter table public.organization_invitations enable row level security;
revoke all on public.organization_invitations from public,anon,authenticated;
grant select on public.organization_invitations to authenticated;
create policy org_invitations_managers_read on public.organization_invitations
for select to authenticated using(public.has_org_role(organization_id,array['owner','admin']));
create or replace function private.verified_user_email()
returns text language sql stable security definer set search_path=''
as $$
 select lower(u.email)::text from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null
$$;
revoke all on function private.verified_user_email() from public,anon;
grant execute on function private.verified_user_email() to authenticated,service_role;

create or replace function private.invite_organization_member(target_organization_id uuid,invite_email text,invite_role text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare actor_id uuid:=auth.uid(); actor_role text; normalized_email text:=lower(btrim(coalesce(invite_email,''))); invite_id uuid;
begin
 if actor_id is null then raise exception 'AUTH_REQUIRED' using errcode='28000'; end if;
 if not exists(select 1 from public.organizations where id=target_organization_id and status='active') then
   raise exception 'ORGANIZATION_INACTIVE' using errcode='42501'; end if;
 select m.role into actor_role from public.organization_members m where m.organization_id=target_organization_id and m.user_id=actor_id;
 if actor_role is null or actor_role='worker' or (actor_role='admin' and invite_role<>'worker') then
   raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if invite_role not in ('worker','admin') or invite_role is null then
   raise exception 'INVALID_ROLE' using errcode='22023'; end if;
 if char_length(normalized_email)<5 or char_length(normalized_email)>320 or position('@' in normalized_email)<2 then
   raise exception 'INVALID_EMAIL' using errcode='22023'; end if;
 if exists (select 1 from public.organization_members m join auth.users u on u.id=m.user_id
   where m.organization_id=target_organization_id and lower(u.email)=normalized_email) then
   raise exception 'ALREADY_MEMBER' using errcode='23505'; end if;
 update public.organization_invitations i set revoked_at=now()
   where i.organization_id=target_organization_id and i.email=normalized_email
   and i.accepted_at is null and i.revoked_at is null and i.expires_at<=now();
 insert into public.organization_invitations(organization_id,email,role,created_by)
 values(target_organization_id,normalized_email,invite_role,actor_id)
 returning id into invite_id;
 insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(target_organization_id,actor_id,'invitation.created','organization_invitation',invite_id::text,jsonb_build_object('email',normalized_email,'role',invite_role));
 return invite_id;
end;
$$;
create or replace function private.list_my_invitations()
returns table(invitation_id uuid,organization_id uuid,organization_name text,invited_role text,expires_at timestamptz)
language sql stable security definer set search_path=''
as $$
 select i.id,i.organization_id,o.name,i.role,i.expires_at
 from public.organization_invitations i
 join public.organizations o on o.id=i.organization_id
 where i.email=private.verified_user_email()
 and i.accepted_at is null and i.revoked_at is null
 and i.expires_at>now() and o.status='active'
 and not exists(select 1 from public.organization_members m where m.organization_id=i.organization_id and m.user_id=auth.uid())
 order by i.created_at desc
$$;
create or replace function private.accept_organization_invitation(target_invitation_id uuid)
returns uuid language plpgsql security definer set search_path=''
as $$
declare actor_id uuid:=auth.uid(); actor_email text; target_org uuid; assigned_role text;
begin
 if actor_id is null then raise exception 'AUTH_REQUIRED' using errcode='28000'; end if;
 actor_email:=private.verified_user_email();
 if actor_email is null then raise exception 'CONFIRM_EMAIL_REQUIRED' using errcode='42501'; end if;
 select i.organization_id,i.role into target_org,assigned_role
 from public.organization_invitations i join public.organizations o on o.id=i.organization_id
 where i.id=target_invitation_id and i.email=actor_email
 and i.accepted_at is null and i.revoked_at is null and i.expires_at>now() and o.status='active'
 for update of i;
 if target_org is null then raise exception 'INVITATION_NOT_AVAILABLE' using errcode='42501'; end if;
 if exists(select 1 from public.organization_members where organization_id=target_org and user_id=actor_id) then
   raise exception 'ALREADY_MEMBER' using errcode='23505'; end if;
 insert into public.organization_members(organization_id,user_id,role) values(target_org,actor_id,assigned_role);
 update public.organization_invitations set accepted_at=now() where id=target_invitation_id;
 insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(target_org,actor_id,'invitation.accepted','organization_invitation',target_invitation_id::text,jsonb_build_object('role',assigned_role));
 return target_org;
end;
$$;
create or replace function private.revoke_organization_invitation(target_invitation_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare actor_id uuid:=auth.uid(); actor_role text; target_org uuid; target_role text;
begin
 if actor_id is null then raise exception 'AUTH_REQUIRED' using errcode='28000'; end if;
 select i.organization_id,i.role into target_org,target_role
 from public.organization_invitations i
 where i.id=target_invitation_id and i.accepted_at is null and i.revoked_at is null
 for update;
 if target_org is null then raise exception 'INVITATION_NOT_AVAILABLE' using errcode='42501'; end if;
 if not exists(select 1 from public.organizations where id=target_org and status='active') then raise exception 'ORGANIZATION_INACTIVE' using errcode='42501'; end if;
 select role into actor_role from public.organization_members where organization_id=target_org and user_id=actor_id;
 if actor_role is null or actor_role='worker' or (actor_role='admin' and target_role<>'worker') then
   raise exception 'FORBIDDEN' using errcode='42501'; end if;
 update public.organization_invitations set revoked_at=now() where id=target_invitation_id;
 insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(target_org,actor_id,'invitation.revoked','organization_invitation',target_invitation_id::text,jsonb_build_object('role',target_role));
end;
$$;
create or replace function public.invite_organization_member(target_organization_id uuid,invite_email text,invite_role text)
returns uuid language sql security invoker set search_path='' as $$
 select private.invite_organization_member(target_organization_id,invite_email,invite_role);
$$;
create or replace function public.list_my_invitations()
returns table(invitation_id uuid,organization_id uuid,organization_name text,invited_role text,expires_at timestamptz)
language sql stable security invoker set search_path='' as $$ select * from private.list_my_invitations(); $$;
create or replace function public.accept_organization_invitation(target_invitation_id uuid)
returns uuid language sql security invoker set search_path='' as $$
 select private.accept_organization_invitation(target_invitation_id);
$$;
create or replace function public.revoke_organization_invitation(target_invitation_id uuid)
returns void language sql security invoker set search_path='' as $$
 select private.revoke_organization_invitation(target_invitation_id);
$$;
revoke all on function private.invite_organization_member(uuid,text,text),private.list_my_invitations(),private.accept_organization_invitation(uuid),private.revoke_organization_invitation(uuid) from public,anon;
grant execute on function private.invite_organization_member(uuid,text,text),private.list_my_invitations(),private.accept_organization_invitation(uuid),private.revoke_organization_invitation(uuid) to authenticated,service_role;
revoke all on function public.invite_organization_member(uuid,text,text),public.list_my_invitations(),public.accept_organization_invitation(uuid),public.revoke_organization_invitation(uuid) from public,anon;
grant execute on function public.invite_organization_member(uuid,text,text),public.list_my_invitations(),public.accept_organization_invitation(uuid),public.revoke_organization_invitation(uuid) to authenticated,service_role;
