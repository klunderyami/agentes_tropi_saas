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
