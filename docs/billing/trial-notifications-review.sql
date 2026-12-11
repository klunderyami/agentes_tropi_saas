create function public.enqueue_trial_notifications()
returns void language sql security invoker set search_path='' as $$
 insert into public.billing_notification_outbox(organization_id,notice,dedupe_key)
 select t.organization_id,
 case when t.ends_at<=now() or t.used_runs>=25 then 'trial_ended' else 'trial_expiring' end,
 'trial:'||t.organization_id::text||':'||case when t.ends_at<=now() or t.used_runs>=25 then 'ended' else 'expiring' end
 from public.billing_trials t join public.organizations o on o.id=t.organization_id
 where o.status='active' and t.starts_at<=now()
 and (t.ends_at<=now()+interval '2 days' or t.used_runs>=25)
 and not exists(select 1 from public.subscriptions s where s.organization_id=t.organization_id)
 on conflict(dedupe_key) do nothing;
$$;
revoke execute on function public.enqueue_trial_notifications() from public,anon,authenticated;
grant execute on function public.enqueue_trial_notifications() to service_role;
