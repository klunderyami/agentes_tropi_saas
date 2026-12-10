-- Candidate migration; validate on isolated database before applying.
create table public.media_usage_reservations (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id),
 request_key uuid not null,
 kind text not null check (kind in ('image','video')),
 units integer not null check (units between 1 and 10),
 period_start timestamptz not null,
 period_end timestamptz not null check (period_end > period_start),
 status text not null default 'reserved' check (status in ('reserved','completed','uncertain','nonbillable')),
 estimated_cost_microusd bigint not null check (estimated_cost_microusd >= 0),
 actual_cost_microusd bigint check (actual_cost_microusd >= 0),
 created_at timestamptz not null default now(),
 unique (organization_id,request_key)
);
alter table public.media_usage_reservations enable row level security;
revoke all on public.media_usage_reservations from public,anon,authenticated;
grant select,insert,update on public.media_usage_reservations to service_role;
create index media_usage_period_idx on public.media_usage_reservations(organization_id,kind,period_start,period_end);
-- Explicit budgets, disabled by default until configured by platform administration.
create table public.media_budget_config (
 scope text primary key,
 monthly_cap_microusd bigint not null check (monthly_cap_microusd >= 0),
 enabled boolean not null default false
);
alter table public.media_budget_config enable row level security;
revoke all on public.media_budget_config from public,anon,authenticated;
grant select,insert,update on public.media_budget_config to service_role;
insert into public.media_budget_config(scope,monthly_cap_microusd,enabled) values ('global',0,false);
-- Reservation is deliberately not a provider authorization yet.
-- Add trusted model pricing, tenant/global budget and settlement RPC before dispatch.
create function public.reserve_image_quota(p_org uuid,p_actor uuid,p_key uuid,p_units integer,p_estimate bigint)
returns uuid language plpgsql security invoker set search_path='' as $$
declare cap integer; ps timestamptz; pe timestamptz; rid uuid; global_cap bigint; tenant_cap bigint; month_start timestamptz;
begin
 if p_key is null or p_units is null or p_units not between 1 and 10 or p_estimate is null or p_estimate<=0 then raise exception 'INVALID_REQUEST'; end if;
 -- All media reservations must acquire the same global budget lock first.
 select monthly_cap_microusd into global_cap from public.media_budget_config where scope='global' and enabled for update;
 if global_cap is null or global_cap<=0 then raise exception 'MEDIA_BUDGET_DISABLED'; end if;
 month_start:=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC';
 if (select coalesce(sum(greatest(estimated_cost_microusd,coalesce(actual_cost_microusd,0))),0) from public.media_usage_reservations where created_at>=month_start and status<>'nonbillable')+p_estimate>global_cap then raise exception 'GLOBAL_BUDGET_LIMIT'; end if;
 select monthly_cap_microusd into tenant_cap from public.media_budget_config where scope=p_org::text and enabled for update;
 if tenant_cap is null or tenant_cap<=0 then raise exception 'TENANT_BUDGET_DISABLED'; end if;
 if (select coalesce(sum(greatest(estimated_cost_microusd,coalesce(actual_cost_microusd,0))),0) from public.media_usage_reservations where organization_id=p_org and created_at>=month_start and status<>'nonbillable')+p_estimate>tenant_cap then raise exception 'TENANT_BUDGET_LIMIT'; end if;
 perform 1 from public.organizations where id=p_org and status='active' for update;
 if not found then raise exception 'INACTIVE_ORGANIZATION'; end if;
 if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=p_actor and role in ('owner','admin')) then raise exception 'FORBIDDEN'; end if;
 select (p.limits->>'max_generated_images_per_month')::integer,s.current_period_start,s.current_period_end into cap,ps,pe
 from public.subscriptions s join public.subscription_plans p on p.key=s.plan_key
 where s.organization_id=p_org and s.status='active' and s.current_period_start<=now() and s.current_period_end>now()
 order by s.current_period_end desc limit 1;
 if cap is null or cap<=0 then raise exception 'QUOTA_UNAVAILABLE'; end if;
 if exists(select 1 from public.media_usage_reservations where organization_id=p_org and request_key=p_key) then raise exception 'DUPLICATE_REQUEST'; end if;
 if (select coalesce(sum(units),0) from public.media_usage_reservations where organization_id=p_org and kind='image' and created_at>=ps and created_at<pe and status<>'nonbillable')+p_units>cap then raise exception 'MONTHLY_LIMIT'; end if;
 insert into public.media_usage_reservations(organization_id,request_key,kind,units,period_start,period_end,estimated_cost_microusd) values(p_org,p_key,'image',p_units,ps,pe,p_estimate) returning id into rid;
 return rid;
end; $$;
revoke execute on function public.reserve_image_quota(uuid,uuid,uuid,integer,bigint) from public,anon,authenticated;
grant execute on function public.reserve_image_quota(uuid,uuid,uuid,integer,bigint) to service_role;
