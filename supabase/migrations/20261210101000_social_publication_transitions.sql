create or replace function public.manage_social_publication(p_actor uuid,p_org uuid,p_id uuid,p_action text,p_provider text default null,p_body text default null,p_schedule timestamptz default null)
returns uuid language plpgsql set search_path='' as $$
declare v_id uuid;
begin
 perform 1 from public.organizations where id=p_org and status='active' for update;
 if not found or not exists(select 1 from public.organization_members where organization_id=p_org and user_id=p_actor and role in ('owner','admin')) then raise exception 'FORBIDDEN'; end if;
 if p_action='create' then
  insert into public.social_publications(organization_id,provider,body,created_by) values(p_org,p_provider,p_body,p_actor) returning id into v_id;
 elsif p_action='approve' then
  update public.social_publications set status=case when p_schedule is null then 'approved' else 'scheduled' end, approved_by=p_actor,approved_at=now(),scheduled_at=p_schedule where id=p_id and organization_id=p_org and status='draft' returning id into v_id;
 elsif p_action='cancel' then
  update public.social_publications set status='cancelled' where id=p_id and organization_id=p_org and status in ('draft','approved','scheduled') returning id into v_id;
 else raise exception 'INVALID_ACTION';
 end if;
 if v_id is null then raise exception 'INVALID_TRANSITION'; end if;
 return v_id;
end; $$;
revoke all on function public.manage_social_publication(uuid,uuid,uuid,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.manage_social_publication(uuid,uuid,uuid,text,text,text,timestamptz) to service_role;

create or replace function public.claim_social_publication(p_org uuid,p_id uuid)
returns boolean language plpgsql set search_path='' as $$
begin
 perform 1 from public.organizations where id=p_org and status='active' for update;
 if not found then return false; end if;
 update public.social_publications set status='sending',claimed_at=now()
 where id=p_id and organization_id=p_org and (status='approved' or (status='scheduled' and scheduled_at<=now()));
 return found;
end; $$;
revoke all on function public.claim_social_publication(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_social_publication(uuid,uuid) to service_role;
