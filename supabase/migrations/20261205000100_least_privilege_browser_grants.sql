-- Agentes Tropi SaaS: least-privilege grants for browser roles.
-- The browser may request a run, but only trusted server code may write execution results,
-- provider/model metadata, token counts, cost, or lifecycle status.
-- Apply only to the new, isolated SaaS Supabase project after reviewing the SQL.

begin;

-- Remove broad/default table grants before re-granting the minimum required surface.
revoke all on table
  public.organizations,
  public.profiles,
  public.organization_members,
  public.business_profiles,
  public.agent_catalog,
  public.organization_agent_entitlements,
  public.agent_runs,
  public.usage_ledger
from public, anon, authenticated;

-- Organizations: members may read their workspace. Billing and membership mutations
-- remain server/admin-only.
grant select on public.organizations to authenticated;

-- Profiles: users may read and edit only their own profile row through RLS,
-- and only the user-editable columns.
grant select on public.profiles to authenticated;
grant update (full_name, avatar_url) on public.profiles to authenticated;

-- Memberships and entitlements are read-only to the browser. No client role can
-- invite members, elevate roles, or grant premium agents.
grant select on public.organization_members to authenticated;
grant select on public.organization_agent_entitlements to authenticated;

-- Business profile edits are restricted to business fields; organization linkage,
-- primary key and timestamps are not client-editable.
grant select on public.business_profiles to authenticated;
grant insert (
  organization_id,
  business_name,
  industry,
  description,
  website_url,
  country_code,
  timezone,
  brand_voice,
  target_audience,
  products_services,
  goals
) on public.business_profiles to authenticated;
grant update (
  business_name,
  industry,
  description,
  website_url,
  country_code,
  timezone,
  brand_voice,
  target_audience,
  products_services,
  goals,
  updated_at
) on public.business_profiles to authenticated;

-- The catalog is readable but never client-editable.
grant select on public.agent_catalog to authenticated;

-- Browser can create a queued request using only these four columns.
-- status, output, provider, model, token counts, cost, error and completion
-- timestamps retain database defaults and are writable only by trusted server code.
grant select on public.agent_runs to authenticated;
grant insert (organization_id, user_id, agent_id, input)
  on public.agent_runs to authenticated;

-- Usage ledger is an immutable read surface for the browser.
grant select on public.usage_ledger to authenticated;

commit;
