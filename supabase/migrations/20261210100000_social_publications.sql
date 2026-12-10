create table public.social_publications (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 provider text not null check(provider in ('facebook','instagram')),
 body text not null check(length(btrim(body)) between 1 and 10000),
 status text not null default 'draft' check(status in ('draft','approved','scheduled','sending','published','failed','uncertain','cancelled')),
 created_by uuid references auth.users(id) on delete set null,
 approved_by uuid references auth.users(id) on delete set null,
 approved_at timestamptz,
 scheduled_at timestamptz,
 claimed_at timestamptz,
 published_at timestamptz,
 external_id text,
 created_at timestamptz not null default now(),
 check(status not in ('approved','scheduled','sending','published','failed','uncertain') or approved_at is not null),
 check(status <> 'scheduled' or scheduled_at is not null),
 check(status <> 'published' or (external_id is not null and published_at is not null))
);
alter table public.social_publications enable row level security;
revoke all on public.social_publications from public,anon,authenticated;
grant select,insert,update on public.social_publications to service_role;
create index social_publications_org_idx on public.social_publications(organization_id,created_at desc);
create index social_publications_due_idx on public.social_publications(scheduled_at) where status='scheduled';
create unique index social_publications_external_idx on public.social_publications(organization_id,provider,external_id) where external_id is not null;
