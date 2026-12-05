-- There must never be more than one SaaS superadministrator.
create unique index if not exists platform_admins_single_owner
on public.platform_admins ((true));