-- Review and validate before production migration.
create table public.billing_notification_outbox (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id),
 notice text not null check(notice in ('trial_expiring','trial_ended','payment_failed','renewed')),
 dedupe_key text not null unique check(length(dedupe_key) between 1 and 200),
 status text not null default 'pending' check(status in ('pending','sending','sent','failed','uncertain')),
 attempts integer not null default 0 check(attempts between 0 and 5),
 created_at timestamptz not null default now(),
 available_at timestamptz not null default now(),
 claimed_at timestamptz,
 sent_at timestamptz,
 provider_id text,
 check(status <> 'sent' or (sent_at is not null and provider_id is not null))
);
create index billing_notification_pending on public.billing_notification_outbox(available_at,id) where status='pending';
alter table public.billing_notification_outbox enable row level security;
revoke all on public.billing_notification_outbox from public,anon,authenticated;
grant select,insert,update on public.billing_notification_outbox to service_role;
create function public.claim_billing_notifications()
returns setof public.billing_notification_outbox
language sql security invoker set search_path='' as $$
 update public.billing_notification_outbox n
 set status='sending',claimed_at=now(),attempts=n.attempts+1
 where n.id in (
 select q.id from public.billing_notification_outbox q
 where q.status='pending' and q.available_at<=now() and q.attempts<5
 order by q.available_at,q.id limit 5 for update skip locked
 ) returning n.*;
$$;
revoke execute on function public.claim_billing_notifications() from public,anon,authenticated;
grant execute on function public.claim_billing_notifications() to service_role;
-- Ambiguous deliveries must be reconciled, never blindly retried after provider idempotency expires.
