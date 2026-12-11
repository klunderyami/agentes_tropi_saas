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
