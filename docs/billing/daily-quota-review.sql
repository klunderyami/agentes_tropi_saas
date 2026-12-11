update public.subscription_plans set limits=jsonb_set(limits,'{max_runs_per_day}',to_jsonb(case key when 'basico' then 30 when 'profesional' then 100 else 300 end)) where key in ('basico','profesional','empresarial');
CREATE OR REPLACE FUNCTION public.reserve_manual_agent_run(p_actor uuid, p_org uuid, p_agent text, p_request text, p_key uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare aid uuid; rid uuid; trial_mode boolean:=false; monthly_cap integer; daily_cap integer:=20; period_start timestamptz; period_end timestamptz;
begin
 if p_actor is null or p_key is null or p_request is null or length(p_request) not between 1 and 8000 then raise exception 'INVALID_REQUEST'; end if;
 perform 1 from public.organizations where id=p_org and status='active' for update;
 if not found then raise exception 'INACTIVE_ORGANIZATION'; end if;
 if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=p_actor) then raise exception 'FORBIDDEN'; end if;
 if not exists(select 1 from public.agent_catalog where key=p_agent and external_code is not null) then raise exception 'AGENT_UNAVAILABLE'; end if;
 if exists(select 1 from public.agent_runs where organization_id=p_org and idempotency_key=p_key::text) then raise exception 'DUPLICATE_REQUEST'; end if;
 if p_org='c09c41e8-0cbf-4c18-9736-fa33d2e20a9d'::uuid and now()<'2027-01-09 17:45:46+00'::timestamptz then
 if not exists(select 1 from public.organization_agent_entitlements e where e.organization_id=p_org and e.agent_key=p_agent and e.starts_at<=now() and (e.expires_at is null or e.expires_at>now())) then raise exception 'ENTITLEMENT_REQUIRED'; end if;
 daily_cap:=300; monthly_cap:=3000; period_start:=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC'; period_end:=period_start+interval '1 month';
 else
 select (p.limits->>'max_runs_per_month')::integer,s.current_period_start,s.current_period_end,coalesce((p.limits->>'max_runs_per_day')::integer,20) into monthly_cap,period_start,period_end,daily_cap from public.subscriptions s join public.subscription_plans p on p.key=s.plan_key where s.organization_id=p_org and s.status='active' and (p.limits->'agent_keys') ? p_agent and s.current_period_start<=now() and s.current_period_end>now() order by s.current_period_end desc limit 1;
 end if;
 if monthly_cap is null then
 if exists(select 1 from public.subscriptions where organization_id=p_org) then raise exception 'SUBSCRIPTION_REQUIRED'; end if;
 perform public.consume_business_trial_run(p_org,p_agent);
 trial_mode:=true; daily_cap:=20;
 elsif monthly_cap<=0 then raise exception 'SUBSCRIPTION_REQUIRED'; end if;
 if not trial_mode and (select count(*) from public.agent_runs where organization_id=p_org and created_at>=period_start and created_at<period_end)>=monthly_cap then raise exception 'MONTHLY_LIMIT'; end if;
 if (select count(*) from public.agent_runs where organization_id=p_org and created_at>now()-interval '24 hours')>=coalesce(daily_cap,20) then raise exception 'DAILY_LIMIT'; end if;
 if exists(select 1 from public.agent_runs where organization_id=p_org and status='running' and started_at>now()-interval '2 minutes') then raise exception 'RUN_IN_PROGRESS'; end if;
 insert into public.organization_agents(organization_id,agent_key,enabled,created_by) values(p_org,p_agent,true,p_actor) on conflict(organization_id,agent_key) do nothing;
 select id into aid from public.organization_agents where organization_id=p_org and agent_key=p_agent and enabled;
 if aid is null then raise exception 'AGENT_DISABLED'; end if;
 insert into public.agent_runs(organization_id,organization_agent_id,status,input,requested_by,idempotency_key,started_at,attempts,max_attempts) values(p_org,aid,'running',jsonb_build_object('request',p_request),p_actor,p_key::text,now(),1,1) returning id into rid;
 return rid;
end; $function$
;
revoke execute on function public.reserve_manual_agent_run(uuid,uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.reserve_manual_agent_run(uuid,uuid,text,text,uuid) to service_role;