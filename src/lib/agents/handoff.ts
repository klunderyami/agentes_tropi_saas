import 'server-only';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export async function loadAgentHandoff(org: string, runId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(runId)) throw new Error('INVALID_HANDOFF');
  const db = await createSupabaseServerClient();
  const { data: run, error } = await db.from('agent_runs').select('id,organization_agent_id,output').eq('organization_id',org).eq('id',runId).eq('status','succeeded').single();
  if(error || !run || typeof run.output?.text !== 'string') throw new Error('HANDOFF_UNAVAILABLE');
  const {data: source,error: sourceError} = await db.from('organization_agents').select('agent_key,enabled').eq('organization_id',org).eq('id',run.organization_agent_id).single();
  if(sourceError || !source?.enabled) throw new Error('HANDOFF_UNAVAILABLE');
  const {data: entitlement,error: permissionError} = await db.from('organization_agent_entitlements').select('starts_at,expires_at').eq('organization_id',org).eq('agent_key',source.agent_key).maybeSingle();
  const now=Date.now();
  if(permissionError || !entitlement || Date.parse(entitlement.starts_at)>now || (entitlement.expires_at && Date.parse(entitlement.expires_at)<=now)) throw new Error('HANDOFF_UNAVAILABLE');
  return {sourceRunId:run.id,sourceAgent:source.agent_key,response:run.output.text.slice(0,4000)};
}
