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
