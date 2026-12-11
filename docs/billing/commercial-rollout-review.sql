-- Review bundle; not yet applied. Execute transactionally after validation.

-- trial-reservation
-- Candidate SQL. Apply only together with onboarding and execution enforcement.
create table public.billing_trials (
 organization_id uuid primary key references public.organizations(id) on delete restrict,
 owner_id uuid not null unique,
 starts_at timestamptz not null default now(),
 ends_at timestamptz not null,
 used_runs integer not null default 0 check (used_runs between 0 and 25),
 check (ends_at = starts_at + interval '120 hours')
);
alter table public.billing_trials enable row level security;
revoke all on public.billing_trials from public,anon,authenticated;
grant select,insert,update on public.billing_trials to service_role;

create function public.start_business_trial(p_org uuid,p_actor uuid)
returns void language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from public.organizations where id=p_org and status='active' for update;
 if not found then raise exception 'INACTIVE_ORGANIZATION'; end if;
 perform 1 from public.organization_members where organization_id=p_org and user_id=p_actor and role='owner' for share;
 if not found then raise exception 'OWNER_REQUIRED'; end if;
 if exists(select 1 from public.subscriptions where organization_id=p_org) then raise exception 'SUBSCRIPTION_EXISTS'; end if;
 insert into public.billing_trials(organization_id,owner_id,starts_at,ends_at)
 values(p_org,p_actor,now(),now()+interval '120 hours');
end; $$;
revoke execute on function public.start_business_trial(uuid,uuid) from public,anon,authenticated;
grant execute on function public.start_business_trial(uuid,uuid) to service_role;

-- Internal helper: invoke inside the same transaction as reserve_manual_agent_run,
-- after locking the organization and checking membership, agent and idempotency.
-- Paid subscription and explicit pilot access must be evaluated first.
create function public.consume_business_trial_run(p_org uuid,p_agent text)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from public.subscription_plans p where p.key='basico' and (p.limits->'agent_keys') ? p_agent) then raise exception 'TRIAL_AGENT_UNAVAILABLE'; end if;
 update public.billing_trials set used_runs=used_runs+1
 where organization_id=p_org and starts_at<=now() and ends_at>now() and used_runs<25;
 if not found then raise exception 'TRIAL_EXPIRED_OR_LIMIT'; end if;
end; $$;
revoke execute on function public.consume_business_trial_run(uuid,text) from public,anon,authenticated;
grant execute on function public.consume_business_trial_run(uuid,text) to service_role;
-- No client-side write access. Preserve trial history; account deletion and
-- retention policy require review. Unique owner UUID does not prevent new-account abuse.
-- Do not grant permanent included entitlements during trial.


-- checkout-reservation
-- Candidate SQL: validate before migration. No automatic release of ambiguous attempts.
create table public.billing_checkout_attempts (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id),
 requested_by uuid not null,
 status text not null default 'reserved' check (status in ('reserved','open','completed','expired')),
 stripe_session_id text unique,
 created_at timestamptz not null default now()
);
create unique index billing_one_pending_checkout on public.billing_checkout_attempts(organization_id)
 where status in ('reserved','open','completed');
alter table public.billing_checkout_attempts enable row level security;
revoke all on public.billing_checkout_attempts from public,anon,authenticated;
grant select,insert,update on public.billing_checkout_attempts to service_role;

create function public.reserve_emprendedor_checkout(p_org uuid,p_actor uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare rid uuid;
begin
 if p_org is null or p_actor is null then raise exception 'INVALID_REQUEST'; end if;
 perform 1 from public.organizations where id=p_org and status='active' for update;
 if not found then raise exception 'INACTIVE_ORGANIZATION'; end if;
 perform 1 from public.organization_members where organization_id=p_org and user_id=p_actor and role='owner' for share;
 if not found then raise exception 'OWNER_REQUIRED'; end if;
 if exists(select 1 from public.subscriptions where organization_id=p_org and status not in ('canceled','cancelled','incomplete_expired')) then
 raise exception 'SUBSCRIPTION_EXISTS';
 end if;
 if exists(select 1 from public.billing_checkout_attempts where organization_id=p_org and status in ('reserved','open','completed')) then
 raise exception 'CHECKOUT_ALREADY_RESERVED';
 end if;
 insert into public.billing_checkout_attempts(organization_id,requested_by) values(p_org,p_actor) returning id into rid;
 return rid;
end; $$;
revoke execute on function public.reserve_emprendedor_checkout(uuid,uuid) from public,anon,authenticated;
grant execute on function public.reserve_emprendedor_checkout(uuid,uuid) to service_role;
-- Release only after verified Stripe expiration or verified terminal subscription reconciliation.
-- Webhook reconciliation and attempt recovery are required before exposing Checkout.


-- subscription-reconciliation
-- Candidate; requires checkout reservation schema and entitlement integration review.
create table public.billing_processed_events (
 event_id text primary key,
 processed_at timestamptz not null default now()
);
alter table public.billing_processed_events enable row level security;
revoke all on public.billing_processed_events from public,anon,authenticated;
grant select,insert on public.billing_processed_events to service_role;
alter table public.billing_checkout_attempts add column subscription_id text unique;
alter table public.billing_checkout_attempts add column observed_at timestamptz;
create function public.reconcile_emprendedor_subscription(
 p_event text,p_org uuid,p_attempt uuid,p_subscription text,p_customer text,
 p_status text,p_eligible boolean,p_start timestamptz,p_end timestamptz,
 p_cancel boolean,p_observed_at timestamptz
) returns void language plpgsql security invoker set search_path='' as $$
declare a public.billing_checkout_attempts%rowtype; mapped text; keys jsonb;
begin
 if p_event is null or p_event !~ '^evt_[A-Za-z0-9]+$' or p_subscription is null or p_subscription !~ '^sub_[A-Za-z0-9]+$' or p_customer is null or p_customer !~ '^cus_[A-Za-z0-9]+$' or p_start is null or p_end is null or p_end<=p_start or p_observed_at is null then raise exception 'INVALID_EVENT'; end if;
 perform 1 from public.organizations where id=p_org for update;
 if not found then raise exception 'ORGANIZATION_NOT_FOUND'; end if;
 select * into a from public.billing_checkout_attempts where id=p_attempt and organization_id=p_org for update;
 if not found or (a.status not in ('open','completed') and not (a.status='expired' and a.subscription_id=p_subscription and p_status in ('canceled','incomplete_expired'))) or a.stripe_session_id is null or (a.subscription_id is not null and a.subscription_id<>p_subscription) then raise exception 'ATTEMPT_MISMATCH'; end if;
 insert into public.billing_processed_events(event_id) values(p_event) on conflict do nothing;
 if not found then return; end if;
 if a.observed_at>=p_observed_at then return; end if;
 -- A terminal attempt is immutable; late events must not revoke a newer subscription.
 if a.status='expired' and a.subscription_id=p_subscription then return; end if;
 if exists(select 1 from public.subscriptions where provider='stripe' and provider_subscription_id=p_subscription and (organization_id<>p_org or provider_customer_id is distinct from p_customer)) then raise exception 'SUBSCRIPTION_MISMATCH'; end if;
 if exists(select 1 from public.subscriptions where organization_id=p_org and status<>'canceled' and (provider<>'stripe' or provider_subscription_id is distinct from p_subscription)) then raise exception 'SUBSCRIPTION_CONFLICT'; end if;
 mapped:=case when p_status in ('canceled','incomplete_expired') then 'canceled' when p_status='active' and p_eligible is true and p_start<=now() and p_end>now() then 'active' when p_status in ('paused','unpaid') then 'paused' when p_status in ('incomplete','trialing') then 'incomplete' else 'past_due' end;
 insert into public.subscriptions(organization_id,plan_key,provider,provider_subscription_id,provider_customer_id,status,current_period_start,current_period_end,cancel_at_period_end)
 values(p_org,'basico','stripe',p_subscription,p_customer,mapped,p_start,p_end,coalesce(p_cancel,false))
 on conflict(provider,provider_subscription_id) do update set status=excluded.status,current_period_start=excluded.current_period_start,current_period_end=excluded.current_period_end,cancel_at_period_end=excluded.cancel_at_period_end,updated_at=now();
 -- Remove only included grants whose timestamps match this organization's trial.
 -- Do not touch permanent included grants or independent purchases/admin grants.
 delete from public.organization_agent_entitlements e using public.billing_trials t
 where e.organization_id=p_org and t.organization_id=p_org
 and e.source='included' and e.starts_at=t.starts_at and e.expires_at=t.ends_at;
 if mapped='active' then
 select limits->'agent_keys' into keys from public.subscription_plans where key='basico';
 if keys is null or jsonb_typeof(keys)<>'array' or jsonb_array_length(keys)<>10 then raise exception 'INVALID_PLAN'; end if;
 if (select count(*) from public.agent_catalog c where c.external_code is not null and keys ? c.key)<>10 then raise exception 'INVALID_PLAN_AGENTS'; end if;
 insert into public.organization_agent_entitlements(organization_id,agent_key,source,starts_at,expires_at)
 select p_org,k,'subscription',p_start,p_end from jsonb_array_elements_text(keys) as t(k)
 on conflict(organization_id,agent_key) do update set starts_at=excluded.starts_at,expires_at=excluded.expires_at
 where organization_agent_entitlements.source='subscription';
 else
 delete from public.organization_agent_entitlements where organization_id=p_org and source='subscription';
 end if;
 update public.billing_checkout_attempts set status=case when mapped='canceled' then 'expired' else 'completed' end,subscription_id=p_subscription,observed_at=p_observed_at where id=p_attempt;
end; $$;
revoke execute on function public.reconcile_emprendedor_subscription(text,uuid,uuid,text,text,text,boolean,timestamptz,timestamptz,boolean,timestamptz) from public,anon,authenticated;
grant execute on function public.reconcile_emprendedor_subscription(text,uuid,uuid,text,text,text,boolean,timestamptz,timestamptz,boolean,timestamptz) to service_role;
-- Remaining gates: verify Checkout session/subscription binding, handle overlapping
-- entitlement sources (including expiring grants), terminal attempt release,
-- concurrent reconciliation, and validate actual plan JSON before deployment.


-- trial-onboarding
-- Candidate: requires billing_trials table. Replace existing private RPC only after tests.
create or replace function private.create_organization(org_name text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 actor_id uuid := auth.uid();
 clean_name text := btrim(coalesce(org_name,''));
 new_organization_id uuid;
begin
 if actor_id is null then raise exception 'AUTH_REQUIRED' using errcode='28000'; end if;
 if char_length(clean_name)<2 or char_length(clean_name)>120 then raise exception 'INVALID_ORGANIZATION_NAME' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor_id::text,0));
 if exists(select 1 from public.organization_members m where m.user_id=actor_id and m.role='owner') then raise exception 'OWNER_ALREADY_HAS_ORGANIZATION' using errcode='23505'; end if;
 insert into public.organizations(name) values(clean_name) returning id into new_organization_id;
 insert into public.organization_members(organization_id,user_id,role) values(new_organization_id,actor_id,'owner');
 insert into public.billing_trials(organization_id,owner_id,starts_at,ends_at)
 values(new_organization_id,actor_id,now(),now()+interval '120 hours')
 on conflict(owner_id) do nothing;
 insert into public.organization_agent_entitlements(organization_id,agent_key,source,starts_at,expires_at)
 select new_organization_id,a.key,'included',t.starts_at,t.ends_at
 from public.billing_trials t
 join public.subscription_plans p on p.key='basico'
 join public.agent_catalog a on (p.limits->'agent_keys') ? a.key
 where t.organization_id=new_organization_id and a.external_code is not null
 on conflict(organization_id,agent_key) do nothing;
 insert into public.audit_events(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(new_organization_id,actor_id,'organization.created','organization',new_organization_id::text,jsonb_build_object('name',clean_name));
 return new_organization_id;
end; $$;
-- Preserve existing RPC privileges; verify authenticated wrapper and private schema exposure.
-- No backfill for existing organizations. Review organization insert triggers for permanent
-- included entitlements, and ensure effective access checks before enabling rollout.

-- Replace the existing initialization trigger function in the same migration.
-- Existing organizations and their grants are not modified.
create or replace function private.saas_initialize_organization()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.business_profiles(organization_id,business_name)
 values(new.id,new.name) on conflict(organization_id) do nothing;
 return new;
end; $$;
-- Reconciliation must convert expiring trial included grants to subscription grants
-- only when provenance matches the trial record. Preserve unrelated grants.


-- monthly-quota
-- Review and test before applying to production.
CREATE OR REPLACE FUNCTION public.reserve_manual_agent_run(p_actor uuid, p_org uuid, p_agent text, p_request text, p_key uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare aid uuid; rid uuid; trial_mode boolean:=false; monthly_cap integer; period_start timestamptz; period_end timestamptz;
begin
 if p_actor is null or p_key is null or p_request is null or length(p_request) not between 1 and 8000 then raise exception 'INVALID_REQUEST'; end if;
 perform 1 from public.organizations where id=p_org and status='active' for update;
 if not found then raise exception 'INACTIVE_ORGANIZATION'; end if;
 if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=p_actor) then raise exception 'FORBIDDEN'; end if;
 if not exists(select 1 from public.agent_catalog where key=p_agent and external_code is not null) then raise exception 'AGENT_UNAVAILABLE'; end if;
 if exists(select 1 from public.agent_runs where organization_id=p_org and idempotency_key=p_key::text) then raise exception 'DUPLICATE_REQUEST'; end if;
 if p_org='c09c41e8-0cbf-4c18-9736-fa33d2e20a9d'::uuid and now()<'2027-01-09 17:45:46+00'::timestamptz then
 if not exists(select 1 from public.organization_agent_entitlements e where e.organization_id=p_org and e.agent_key=p_agent and e.starts_at<=now() and (e.expires_at is null or e.expires_at>now())) then raise exception 'ENTITLEMENT_REQUIRED'; end if;
 monthly_cap:=3000; period_start:=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC'; period_end:=period_start+interval '1 month';
 else
 select (p.limits->>'max_runs_per_month')::integer,s.current_period_start,s.current_period_end into monthly_cap,period_start,period_end from public.subscriptions s join public.subscription_plans p on p.key=s.plan_key where s.organization_id=p_org and s.status='active' and (p.limits->'agent_keys') ? p_agent and s.current_period_start<=now() and s.current_period_end>now() order by s.current_period_end desc limit 1;
 end if;
 if monthly_cap is null then
 if exists(select 1 from public.subscriptions where organization_id=p_org) then raise exception 'SUBSCRIPTION_REQUIRED'; end if;
 perform public.consume_business_trial_run(p_org,p_agent);
 trial_mode:=true;
 elsif monthly_cap<=0 then raise exception 'SUBSCRIPTION_REQUIRED'; end if;
 if not trial_mode and (select count(*) from public.agent_runs where organization_id=p_org and created_at>=period_start and created_at<period_end)>=monthly_cap then raise exception 'MONTHLY_LIMIT'; end if;
 if (select count(*) from public.agent_runs where organization_id=p_org and created_at>now()-interval '24 hours')>=20 then raise exception 'DAILY_LIMIT'; end if;
 if exists(select 1 from public.agent_runs where organization_id=p_org and status='running' and started_at>now()-interval '2 minutes') then raise exception 'RUN_IN_PROGRESS'; end if;
 insert into public.organization_agents(organization_id,agent_key,enabled,created_by) values(p_org,p_agent,true,p_actor) on conflict(organization_id,agent_key) do nothing;
 select id into aid from public.organization_agents where organization_id=p_org and agent_key=p_agent and enabled;
 if aid is null then raise exception 'AGENT_DISABLED'; end if;
 insert into public.agent_runs(organization_id,organization_agent_id,status,input,requested_by,idempotency_key,started_at,attempts,max_attempts) values(p_org,aid,'running',jsonb_build_object('request',p_request),p_actor,p_key::text,now(),1,1) returning id into rid;
 return rid;
end; $function$
;
REVOKE EXECUTE ON FUNCTION public.reserve_manual_agent_run(uuid,uuid,text,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_manual_agent_run(uuid,uuid,text,text,uuid) TO service_role;


-- platform-metrics
-- Requires billing_trials and subscription reconciliation migrations.
create function public.platform_billing_metrics()
returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
 -- Service-only RPC; application must independently verify platform administrator.
 select jsonb_build_object(
 'trials_total',count(*),
 'trials_active',count(*) filter(where t.ends_at>now() and t.used_runs<25 and not exists(select 1 from public.subscriptions s where s.organization_id=t.organization_id)),
 'trials_expiring',count(*) filter(where t.ends_at>now() and t.ends_at<=now()+interval '48 hours' and t.used_runs<25 and not exists(select 1 from public.subscriptions s where s.organization_id=t.organization_id)),
 'trials_ended',count(*) filter(where (t.ends_at<=now() or t.used_runs>=25) and not exists(select 1 from public.subscriptions s where s.organization_id=t.organization_id)),
 'trials_with_active_subscription',count(*) filter(where exists(select 1 from public.subscriptions s where s.organization_id=t.organization_id and s.provider='stripe' and s.status='active' and s.current_period_start<=now() and s.current_period_end>now()))
 ) into result from public.billing_trials t;
 return result || (select jsonb_build_object(
 'active_emprendedor_companies',count(distinct organization_id) filter(where status='active' and current_period_start<=now() and current_period_end>now()),
 'canceled_subscription_records',count(*) filter(where status='canceled'),
 'estimated_gross_mrr_mxn',299*count(distinct organization_id) filter(where status='active' and current_period_start<=now() and current_period_end>now())
 ) from public.subscriptions where provider='stripe' and plan_key='basico');
end; $$;
revoke execute on function public.platform_billing_metrics() from public,anon,authenticated;
grant execute on function public.platform_billing_metrics() to service_role;
-- Active trial conversion snapshot, not lifetime conversion.
-- MRR is list-price estimate including IVA, not cash collected or net revenue.

