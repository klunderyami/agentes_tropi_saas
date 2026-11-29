-- Phase 1 security hardening: prevent authenticated clients from forging agent run results.
-- The browser may submit only the organization, user, agent and input payload.
-- Status, output, provider/model, token counts, costs, errors and completion time
-- remain server-controlled (service role / trusted backend only).

begin;

revoke insert on table public.agent_runs from public, anon, authenticated;
revoke update, delete on table public.agent_runs from public, anon, authenticated;

grant insert (organization_id, user_id, agent_id, input)
  on table public.agent_runs to authenticated;

drop policy if exists "members create own runs" on public.agent_runs;
drop policy if exists "members run entitled agents" on public.agent_runs;

create policy "members run entitled agents"
  on public.agent_runs
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and private.is_org_member(organization_id)
    and private.has_agent_entitlement(organization_id, agent_id)
  );

commit;
