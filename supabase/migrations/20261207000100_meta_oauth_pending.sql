-- Temporary encrypted Meta OAuth selections; never accessible to browser roles.
create table if not exists public.meta_oauth_pending (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 ciphertext text not null check (length(ciphertext) between 1 and 24000),
 expires_at timestamptz not null default (now() + interval '10 minutes'),
 unique (organization_id,user_id)
);
alter table public.meta_oauth_pending enable row level security;
revoke all on public.meta_oauth_pending from public, anon, authenticated;
grant select,insert,update,delete on public.meta_oauth_pending to service_role;
create index if not exists meta_oauth_pending_expiry_idx on public.meta_oauth_pending(expires_at);
