begin;
do $test$
declare
  org_one uuid;
  org_two uuid;
  result_text text;
  message_count integer;
begin
  insert into public.organizations(name,status) values('Synthetic Webhook Test A','active') returning id into org_one;
  insert into public.organizations(name,status) values('Synthetic Webhook Test B','active') returning id into org_two;
  insert into public.workspace_integrations(organization_id,provider,status,settings)
  values
    (org_one,'whatsapp','verified','{"phone_number_id":"991234567890","business_account_id":"123456789"}'::jsonb),
    (org_two,'whatsapp','verified','{"phone_number_id":"991234567891","business_account_id":"123456789"}'::jsonb);

  result_text := public.ingest_whatsapp_message('991234567890','wamid.TEST.1','525512345678','text','Hola','1796500000');
  if result_text <> 'inserted' then raise exception 'FIRST_INSERT_FAILED'; end if;

  result_text := public.ingest_whatsapp_message('991234567890','wamid.TEST.1','525512345678','text','Hola','1796500000');
  if result_text <> 'duplicate' then raise exception 'DEDUPE_FAILED'; end if;

  result_text := public.ingest_whatsapp_message('991234567891','wamid.TEST.1','525512345678','text','Segundo negocio','1796500000');
  if result_text <> 'inserted' then raise exception 'SECOND_TENANT_FAILED'; end if;

  select count(*) into message_count from public.whatsapp_inbound_messages where provider_message_id='wamid.TEST.1';
  if message_count <> 2 then raise exception 'TENANT_ISOLATION_FAILED'; end if;

  begin
    perform public.ingest_whatsapp_message('991234567899','wamid.UNMAPPED','525512345678','text','Unknown','1796500000');
    raise exception 'UNMAPPED_NUMBER_ACCEPTED';
  exception when raise_exception then
    if sqlerrm <> 'WHATSAPP_NUMBER_NOT_MAPPED' then raise; end if;
  end;

  if has_function_privilege('authenticated','public.ingest_whatsapp_message(text,text,text,text,text,bigint)','execute')
     or has_table_privilege('authenticated','public.whatsapp_inbound_messages','insert')
     or has_table_privilege('anon','public.whatsapp_conversations','select')
  then raise exception 'PUBLIC_PRIVILEGES_UNSAFE'; end if;
end
$test$;
rollback;
select 'PASS: duplicate rejected, tenants isolated, unmapped rejected, writes server only' as test_result;
