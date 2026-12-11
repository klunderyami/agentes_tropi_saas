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
