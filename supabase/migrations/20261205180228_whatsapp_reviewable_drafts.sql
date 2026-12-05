create table public.whatsapp_drafts (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 conversation_id uuid not null,
 body text not null check(length(btrim(body)) between 1 and 4096),
 status text not null default 'draft' check(status in ('draft','approved','rejected')),
 created_by uuid references auth.users(id) on delete set null,
 reviewed_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 foreign key(conversation_id,organization_id) references public.whatsapp_conversations(id,organization_id) on delete cascade
);
create index whatsapp_drafts_conversation_idx on public.whatsapp_drafts(organization_id,conversation_id,created_at desc);
alter table public.whatsapp_drafts enable row level security;
revoke all on public.whatsapp_drafts from public,anon,authenticated;
grant select on public.whatsapp_drafts to authenticated;
grant select,insert,update on public.whatsapp_drafts to service_role;
create policy whatsapp_drafts_read on public.whatsapp_drafts for select to authenticated using (public.is_org_member(organization_id) or (select public.is_platform_admin()));
create function public.mutate_whatsapp_draft(p_actor uuid,p_org uuid,p_conversation uuid,p_draft uuid,p_operation text,p_body text,p_revision timestamptz) returns uuid language plpgsql security invoker set search_path='' as $$
declare v_id uuid;
begin
 perform 1 from public.organizations where id=p_org and status='active' for update;
 if not found or not exists(select 1 from public.organization_members where organization_id=p_org and user_id=p_actor and role in ('owner','admin')) then raise exception 'FORBIDDEN'; end if;
 if p_operation='create' then
 insert into public.whatsapp_drafts(organization_id,conversation_id,body,created_by) values(p_org,p_conversation,p_body,p_actor) returning id into v_id;
 elsif p_operation='edit' then
 update public.whatsapp_drafts set body=p_body,updated_at=clock_timestamp() where id=p_draft and organization_id=p_org and conversation_id=p_conversation and status='draft' and updated_at=p_revision returning id into v_id;
 elsif p_operation in ('approve','reject') then
 update public.whatsapp_drafts set status=case when p_operation='approve' then 'approved' else 'rejected' end,reviewed_by=p_actor,updated_at=clock_timestamp() where id=p_draft and organization_id=p_org and conversation_id=p_conversation and status='draft' and updated_at=p_revision returning id into v_id;
 else raise exception 'INVALID_OPERATION'; end if;
 if v_id is null then raise exception 'STALE_DRAFT'; end if;
 insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata) values(p_org,p_actor,'whatsapp.draft.'||p_operation,'whatsapp_draft',v_id::text,'{}'::jsonb);
 return v_id;
end; $$;
revoke all on function public.mutate_whatsapp_draft(uuid,uuid,uuid,uuid,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.mutate_whatsapp_draft(uuid,uuid,uuid,uuid,text,text,timestamptz) to service_role;