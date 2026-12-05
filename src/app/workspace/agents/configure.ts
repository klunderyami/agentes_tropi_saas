'use server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { normalizeCustomization } from '@/lib/agents/customization';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

export async function configureAgent(form: FormData) {
  const org = String(form.get('org') ?? '');
  const agent = String(form.get('agent') ?? '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(org) || !/^agt_[a-z0-9_]+$/.test(agent)) throw new Error('INVALID_REQUEST');
  const db = await createSupabaseServerClient();
  const {data:{user},error:authError} = await db.auth.getUser();
  if(authError || !user) redirect('/login');
  const configuration = {...normalizeCustomization({tone:form.get('tone'),objectives:form.get('objectives'),instructions:form.get('instructions')}),memory_enabled:form.get('memory_enabled')==='on'};
  const {error} = await db.rpc('configure_workspace_agent',{p_org:org,p_agent:agent,p_configuration:configuration,p_enabled:form.get('enabled')==='on'});
  const path='/workspace/agents/'+agent;
  revalidatePath(path);
  redirect(path+'?org='+org+'&configuration='+(error?'error':'saved'));
}
