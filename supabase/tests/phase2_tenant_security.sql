-- Phase 2 integration test (safe to run on a linked development database).
-- All inserted accounts, memberships, invitations, audit rows, organizations and status changes are rolled back.
begin;
insert into auth.users (id,instance_id,aud,role,email,email_confirmed_at)
values
 ('5fd00000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','phase2-test-owner@example.invalid',now()),
 ('5fd00000-0000-4000-8000-000000000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','phase2-test-worker@example.invalid',now()),
 ('5fd00000-0000-4000-8000-000000000003','00000000-0000-0000-0000-000000000000','authenticated','authenticated','phase2-test-outsider@example.invalid',now());
do $$ declare org_id uuid;
begin
  insert into public.organizations(name,status) values ('Phase2 transaction test','active') returning id into org_id;
  perform set_config('phase2.test.organization',org_id::text,true);
  insert into public.organization_members(organization_id,user_id,role)
  values(org_id,'5fd00000-0000-4000-8000-000000000001','owner');
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','5fd00000-0000-4000-8000-000000000001',true);
do $$ declare org_id uuid:=current_setting('phase2.test.organization')::uuid; invited_id uuid;
begin
 if not public.is_org_member(org_id) then raise exception 'Owner not active';end if;
 if not public.has_org_role(org_id,array['owner']) then raise exception 'Owner role denied';end if;
 invited_id:=public.invite_organization_member(org_id,'phase2-test-worker@example.invalid','worker');
 perform set_config('phase2.test.invitation',invited_id::text,true);
end $$;
select set_config('request.jwt.claim.sub','5fd00000-0000-4000-8000-000000000003',true);
do $$ declare denied boolean:=false;
begin
 if (select count(*) from public.list_my_invitations())<>0 then raise exception 'Invitation exposed to outsider';end if;
 begin perform public.accept_organization_invitation(current_setting('phase2.test.invitation')::uuid);
 exception when sqlstate '42501' then denied:=true;end;
 if not denied then raise exception 'Outsider accepted invitation';end if;
end $$;
select set_config('request.jwt.claim.sub','5fd00000-0000-4000-8000-000000000002',true);
do $$ declare org_id uuid:=current_setting('phase2.test.organization')::uuid; n integer;
begin
 select count(*) into n from public.list_my_invitations();
 if n<>1 then raise exception 'Verified invite not found';end if;
 if public.accept_organization_invitation(current_setting('phase2.test.invitation')::uuid)<>org_id then
   raise exception 'Accepted wrong organization';end if;
 if not public.is_org_member(org_id) then raise exception 'Accepted user cannot read tenant';end if;
end $$;
reset role;
update public.organizations set status='suspended'
where id=current_setting('phase2.test.organization')::uuid;
set local role authenticated;
do $$ declare org_id uuid:=current_setting('phase2.test.organization')::uuid; n integer; denied boolean:=false;
begin
 if public.is_org_member(org_id) then raise exception 'Suspended tenant still active';end if;
 select count(*) into n from public.organizations where id=org_id and status='suspended';
 if n<>1 then raise exception 'Suspension state hidden';end if;
 select count(*) into n from public.organization_agent_entitlements where organization_id=org_id;
 if n<>0 then raise exception 'Entitlements exposed under suspension';end if;
 begin perform public.list_organization_members(org_id);
 exception when sqlstate '42501' then denied:=true;end;
 if not denied then raise exception 'Member list callable during suspension';end if;
end $$;
reset role;
rollback;
select 'PASS: verified invitation, membership, suspension and rollback' as phase2_result;
