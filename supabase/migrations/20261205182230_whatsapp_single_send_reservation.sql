alter table public.whatsapp_drafts add column send_status text not null default 'not_sent' check(send_status in ('not_sent','reserved','accepted','uncertain')), add column send_reserved_at timestamptz, add column provider_message_id text;
create function public.reserve_whatsapp_send(p_actor uuid,p_org uuid,p_draft uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare d public.whatsapp_drafts%rowtype; c public.whatsapp_conversations%rowtype; secret text;
begin
 perform 1 from public.organizations where id=p_org and status='active' for update;
 if not found or not exists(select 1 from public.organization_members where organization_id=p_org and user_id=p_actor and role in ('owner','admin')) then raise exception 'FORBIDDEN'; end if;
 select * into strict d from public.whatsapp_drafts where id=p_draft and organization_id=p_org and status='approved' and send_status='not_sent' for update;
 select * into strict c from public.whatsapp_conversations where id=d.conversation_id and organization_id=p_org;
 if not exists(select 1 from public.whatsapp_inbound_messages where conversation_id=c.id and organization_id=p_org and provider_timestamp > now()-interval '23 hours 55 minutes' and provider_timestamp <= now()) then raise exception 'WINDOW_CLOSED'; end if;
 select s.ciphertext into strict secret from public.workspace_integrations i join private.workspace_integration_secrets s using(organization_id,provider) where i.organization_id=p_org and i.provider='whatsapp' and i.status='verified' and i.settings->>'phone_number_id'=c.phone_number_id;
 update public.whatsapp_drafts set send_status='reserved',send_reserved_at=now() where id=d.id;
 insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata) values(p_org,p_actor,'whatsapp.send.reserve','whatsapp_draft',d.id::text,'{}');
 return jsonb_build_object('body',d.body,'phone',c.phone_number_id,'recipient',c.contact_wa_id,'ciphertext',secret);
end; $$;
revoke all on function public.reserve_whatsapp_send(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.reserve_whatsapp_send(uuid,uuid,uuid) to service_role;