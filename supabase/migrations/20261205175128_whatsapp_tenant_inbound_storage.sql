-- WhatsApp inbound persistence. No automatic replies.
create unique index if not exists workspace_verified_whatsapp_phone_unique
  on public.workspace_integrations ((settings->>'phone_number_id'))
  where provider='whatsapp' and status='verified';

create table public.whatsapp_conversations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  phone_number_id text not null,
  contact_wa_id text not null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  unique (organization_id, phone_number_id, contact_wa_id),
  unique (id, organization_id),
  constraint whatsapp_conversation_phone_format check (phone_number_id ~ '^[0-9]{5,30}$'),
  constraint whatsapp_conversation_contact_format check (contact_wa_id ~ '^[0-9]{4,30}$')
);

create table public.whatsapp_inbound_messages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  conversation_id uuid not null,
  phone_number_id text not null,
  provider_message_id text not null,
  sender_wa_id text not null,
  message_type text not null,
  text_body text,
  provider_timestamp timestamptz,
  processing_status text not null default 'received',
  received_at timestamptz not null default now(),
  constraint whatsapp_message_conversation_org_fk foreign key (conversation_id, organization_id)
    references public.whatsapp_conversations(id, organization_id) on delete cascade,
  constraint whatsapp_message_processing_status_check check (processing_status in ('received','reviewed','ignored')),
  constraint whatsapp_message_type_format check (message_type ~ '^[a-z_]{1,40}$'),
  constraint whatsapp_message_id_length check (length(provider_message_id) between 1 and 255),
  constraint whatsapp_message_text_length check (text_body is null or length(text_body) <= 4096),
  unique (phone_number_id, provider_message_id)
);

create index whatsapp_conversations_org_last_idx
  on public.whatsapp_conversations (organization_id, last_message_at desc);
create index whatsapp_messages_org_received_idx
  on public.whatsapp_inbound_messages (organization_id, received_at desc);
create index whatsapp_messages_conversation_received_idx
  on public.whatsapp_inbound_messages (conversation_id, received_at desc);

alter table public.whatsapp_conversations enable row level security;
alter table public.whatsapp_inbound_messages enable row level security;
revoke all on public.whatsapp_conversations, public.whatsapp_inbound_messages from public, anon, authenticated;
grant select on public.whatsapp_conversations, public.whatsapp_inbound_messages to authenticated;
grant select,insert,update,delete on public.whatsapp_conversations, public.whatsapp_inbound_messages to service_role;
create policy whatsapp_conversation_member_read
  on public.whatsapp_conversations for select to authenticated
  using ((select public.is_org_member(organization_id)) or (select public.is_platform_admin()));
create policy whatsapp_message_member_read
  on public.whatsapp_inbound_messages for select to authenticated
  using ((select public.is_org_member(organization_id)) or (select public.is_platform_admin()));

create function public.ingest_whatsapp_message(
  p_phone_number_id text,
  p_message_id text,
  p_sender_wa_id text,
  p_message_type text,
  p_body text,
  p_timestamp bigint
) returns text language plpgsql security invoker set search_path='' as $$
declare
  v_org uuid;
  v_conversation uuid;
  v_new_message uuid;
begin
  if p_phone_number_id is null or p_phone_number_id !~ '^[0-9]{5,30}$'
    or p_sender_wa_id is null or p_sender_wa_id !~ '^[0-9]{4,30}$'
    or p_message_id is null or length(p_message_id) not between 1 and 255
    or p_message_type is null or p_message_type !~ '^[a-z_]{1,40}$'
    or (p_body is not null and length(p_body)>4096)
    or p_timestamp is null or p_timestamp not between 946684800 and 4102444800
  then raise exception 'INVALID_WHATSAPP_EVENT'; end if;

  select i.organization_id into strict v_org
  from public.workspace_integrations i
  join public.organizations o on o.id=i.organization_id
  where i.provider='whatsapp' and i.status='verified'
    and i.settings->>'phone_number_id'=p_phone_number_id
    and o.status='active'
  for share of i, o;

  insert into public.whatsapp_conversations
    (organization_id, phone_number_id, contact_wa_id, last_message_at)
  values (v_org,p_phone_number_id,p_sender_wa_id,now())
  on conflict (organization_id,phone_number_id,contact_wa_id)
  do update set last_message_at=greatest(public.whatsapp_conversations.last_message_at,excluded.last_message_at)
  returning id into v_conversation;

  insert into public.whatsapp_inbound_messages
    (organization_id,conversation_id,phone_number_id,provider_message_id,sender_wa_id,message_type,text_body,provider_timestamp)
  values
    (v_org,v_conversation,p_phone_number_id,p_message_id,p_sender_wa_id,p_message_type,p_body,to_timestamp(p_timestamp))
  on conflict (phone_number_id,provider_message_id) do nothing
  returning id into v_new_message;

  return case when v_new_message is null then 'duplicate' else 'inserted' end;
exception
  when no_data_found then raise exception 'WHATSAPP_NUMBER_NOT_MAPPED';
  when too_many_rows then raise exception 'WHATSAPP_NUMBER_AMBIGUOUS';
end;
$$;
revoke all on function public.ingest_whatsapp_message(text,text,text,text,text,bigint)
  from public,anon,authenticated;
grant execute on function public.ingest_whatsapp_message(text,text,text,text,text,bigint)
  to service_role;