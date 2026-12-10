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
create table public.media_model_pricing (
 model_key text primary key,
 kind text not null check (kind in ('image','video')),
 max_cost_per_unit_microusd bigint not null check (max_cost_per_unit_microusd between 1 and 1000000000),
 enabled boolean not null default false,
 verified_at timestamptz not null,
 pricing_source text not null
);
alter table public.media_model_pricing enable row level security;
revoke all on public.media_model_pricing from public,anon,authenticated;
grant select,insert,update on public.media_model_pricing to service_role;
alter table public.media_usage_reservations add column model_key text not null references public.media_model_pricing(model_key);
-- Each model key must identify a fixed provider, resolution and generation configuration.
-- No prices are seeded until independently verified.
create function public.reserve_image_quota(p_org uuid,p_actor uuid,p_key uuid,p_units integer,p_model text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare cap integer; ps timestamptz; pe timestamptz; rid uuid; global_cap bigint; tenant_cap bigint; month_start timestamptz; p_estimate bigint; unit_cost bigint;
begin
 if p_key is null or p_units is null or p_units not between 1 and 10 or p_model is null then raise exception 'INVALID_REQUEST'; end if;
 select max_cost_per_unit_microusd into unit_cost from public.media_model_pricing where model_key=p_model and kind='image' and enabled and verified_at<=now() and verified_at>now()-interval '30 days' for share;
 if unit_cost is null then raise exception 'MODEL_PRICING_UNAVAILABLE'; end if;
 p_estimate:=unit_cost*p_units;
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
 insert into public.media_usage_reservations(organization_id,request_key,kind,units,period_start,period_end,estimated_cost_microusd,model_key) values(p_org,p_key,'image',p_units,ps,pe,p_estimate,p_model) returning id into rid;
 return rid;
end; $$;
revoke execute on function public.reserve_image_quota(uuid,uuid,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.reserve_image_quota(uuid,uuid,uuid,integer,text) to service_role;

-- Settlement is service-only. Caller must verify provider evidence before settlement.
alter table public.media_usage_reservations add column settled_at timestamptz;
alter table public.media_usage_reservations add column provider_reference text check (length(provider_reference)<=512);
create function public.settle_media_reservation(p_org uuid,p_id uuid,p_status text,p_actual bigint,p_reference text)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if p_status is null or p_status not in ('completed','uncertain','nonbillable') then raise exception 'INVALID_STATUS'; end if;
 if p_status='completed' and (p_actual is null or p_actual<0 or nullif(trim(p_reference),'') is null) then raise exception 'INVALID_SETTLEMENT'; end if;
 if p_status='nonbillable' and (p_actual is distinct from 0 or nullif(trim(p_reference),'') is null) then raise exception 'EVIDENCE_REQUIRED'; end if;
 if p_status='uncertain' and p_actual is not null then raise exception 'INVALID_SETTLEMENT'; end if;
 perform 1 from public.media_budget_config where scope='global' for update;
 if not found then raise exception 'BUDGET_UNAVAILABLE'; end if;
 update public.media_usage_reservations set status=p_status,actual_cost_microusd=p_actual,provider_reference=p_reference,settled_at=case when p_status='uncertain' then null else now() end
 where id=p_id and organization_id=p_org and status in ('reserved','uncertain');
 if not found then raise exception 'RESERVATION_NOT_SETTLEABLE'; end if;
end; $$;
revoke execute on function public.settle_media_reservation(uuid,uuid,text,bigint,text) from public,anon,authenticated;
grant execute on function public.settle_media_reservation(uuid,uuid,text,bigint,text) to service_role;
-- Terminal reservations cannot be reopened. Ambiguous outcomes retain their estimated budget.
-- Provider reconciliation and verified nonbillable evidence must be implemented before enabling dispatch.
