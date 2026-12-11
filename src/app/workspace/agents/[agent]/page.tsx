import Link from 'next/link';
import { workspaceBillingAccess } from '@/lib/billing/workspace-access';
import { randomUUID } from 'node:crypto';
import { redirect, notFound } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { supportsWhatsAppDraft } from '@/lib/agents/whatsapp-context';
import { AgentForm } from '../AgentForm';
import { configureAgent } from '../configure';
import { normalizeCustomization } from '@/lib/agents/customization';

export const dynamic = 'force-dynamic';
export default async function AgentPage({params,searchParams}:{params:Promise<{agent:string}>;searchParams:Promise<{org?:string;configuration?:string;source?:string}>}) {
  const {agent}=await params;
  const {org,configuration,source}=await searchParams;
  if(typeof org!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(org)) notFound();
  const db=await createSupabaseServerClient();
  const {data:{user}}=await db.auth.getUser();
  if(!user) redirect('/login');
  const [membership,organization,catalog,permission,instance]=await Promise.all([
    db.from('organization_members').select('role').eq('organization_id',org).eq('user_id',user.id).maybeSingle(),
    db.from('organizations').select('name,status').eq('id',org).maybeSingle(),
    db.from('agent_catalog').select('name,description,tier').eq('key',agent).not('external_code','is',null).maybeSingle(),
    db.from('organization_agent_entitlements').select('starts_at,expires_at').eq('organization_id',org).eq('agent_key',agent).maybeSingle(),
    db.from('organization_agents').select('id,enabled,configuration').eq('organization_id',org).eq('agent_key',agent).maybeSingle()
  ]);
  if([membership,organization,catalog,permission,instance].some(r=>r.error)) return <main className="p-8">No se pudieron consultar los permisos.</main>;
  if(!membership.data||organization.data?.status!=='active'||!catalog.data) notFound();
  const e=permission.data;
  const entitled=!!e&&Date.parse(e.starts_at)<=Date.now()&&(!e.expires_at||Date.parse(e.expires_at)>Date.now());
  const billing=process.env.BILLING_ACCESS_ENABLED==='true'?await workspaceBillingAccess(org):null;
  const commercialAllowed=!billing||billing.state==='pilot'||((billing.state==='trial'||billing.state==='paid')&&billing.remainingRuns>0);
  const allowed=entitled&&commercialAllowed&&instance.data?.enabled!==false;
  const aiReady=/^[a-f0-9]{32}$/i.test(process.env.CLOUDFLARE_ACCOUNT_ID??'')&&Boolean(process.env.CLOUDFLARE_AI_API_TOKEN?.trim())&&/^@cf\/[a-z0-9_-]+\/[a-z0-9_.-]+$/i.test(process.env.CLOUDFLARE_AI_MODEL??'')&&Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY)&&Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const custom=normalizeCustomization(instance.data?.configuration);
  const history=instance.data?await db.from('agent_runs').select('id,status,created_at,input,output,tokens_input,tokens_output').eq('organization_id',org).eq('organization_agent_id',instance.data.id).order('created_at',{ascending:false}).limit(20):null;
  const [sourceRuns,sourceAgents,sourcePermissions]=await Promise.all([
    db.from('agent_runs').select('id,organization_agent_id,created_at').eq('organization_id',org).eq('status','succeeded').order('created_at',{ascending:false}).limit(30),
    db.from('organization_agents').select('id,agent_key,display_name').eq('organization_id',org).eq('enabled',true),
    db.from('organization_agent_entitlements').select('agent_key,starts_at,expires_at').eq('organization_id',org)
  ]);
  const validKeys=new Set((sourcePermissions.data??[]).filter(e=>Date.parse(e.starts_at)<=Date.now()&&(!e.expires_at||Date.parse(e.expires_at)>Date.now())).map(e=>e.agent_key));
  if(!commercialAllowed) validKeys.clear();
  const targetCatalog=await db.from('agent_catalog').select('key,name').not('external_code','is',null);
  const disabledAgents=await db.from('organization_agents').select('agent_key').eq('organization_id',org).eq('enabled',false);
  const disabledKeys=new Set((disabledAgents.data??[]).map(a=>a.agent_key));
  const targets=(disabledAgents.error||sourcePermissions.error||targetCatalog.error?[]:targetCatalog.data??[]).filter(t=>t.key!==agent&&validKeys.has(t.key)&&!disabledKeys.has(t.key)).map(t=>({key:t.key,label:t.name}));
  const sources=(sourceRuns.data??[]).flatMap(run=>{
    const source=sourceAgents.data?.find(a=>a.id===run.organization_agent_id&&a.agent_key!==agent&&validKeys.has(a.agent_key));
    return source?[{id:run.id,label:(source.display_name||source.agent_key)+' · '+new Date(run.created_at).toLocaleString('es-MX')}]:[];
  });
  const conversationRows=allowed&&supportsWhatsAppDraft(agent)?await db.from('whatsapp_conversations').select('id,contact_wa_id,last_message_at').eq('organization_id',org).order('last_message_at',{ascending:false}).limit(50):null;
  const conversations=(conversationRows?.data??[]).map(c=>({id:c.id,label:c.contact_wa_id+' · '+new Date(c.last_message_at).toLocaleString('es-MX')}));
  return <main className="mx-auto max-w-4xl space-y-6 p-6">
    <Link href={'/workspace?org='+org+'&section=agents'}>← Volver al espacio empresarial</Link>
    <header><p>{organization.data.name} · {catalog.data.tier}</p><h1 className="text-3xl font-bold">{catalog.data.name}</h1><p>{catalog.data.description}</p></header>
    {configuration==='saved'&&<p role="status">Configuración guardada.</p>}
    {configuration==='error'&&<p role="alert">No se pudo guardar la configuración.</p>}
    {entitled&&['owner','admin'].includes(membership.data.role)&&<details className="card p-5"><summary className="font-bold">Configurar agente</summary>
      <form action={configureAgent} className="mt-4 space-y-4">
        <input type="hidden" name="org" value={org}/><input type="hidden" name="agent" value={agent}/>
        <label className="block">Tono de comunicación<input name="tone" maxLength={200} defaultValue={custom.tone} className="w-full rounded border p-2"/></label>
        <label className="block">Objetivos<textarea name="objectives" maxLength={1500} defaultValue={custom.objectives} className="w-full rounded border p-2"/></label>
        <label className="block">Instrucciones adicionales<textarea name="instructions" maxLength={2000} defaultValue={custom.instructions} className="w-full rounded border p-2"/></label>
        <label className="block"><input type="checkbox" name="enabled" defaultChecked={instance.data?.enabled!==false}/> Agente habilitado</label>
        <label className="block"><input type="checkbox" name="memory_enabled" defaultChecked={instance.data?.configuration?.memory_enabled===true}/> Usar las últimas cinco ejecuciones exitosas como contexto</label>
        <button className="rounded bg-brand-green px-4 py-2 text-white">Guardar configuración</button>
      </form>
    </details>}
    {allowed&&<p role="status" className="card p-4 text-sm">{aiReady?'Motor IA configurado. La conexión real se comprueba al ejecutar una tarea.':'Motor IA no disponible: falta configuración válida del servidor. Contacta con administración.'}</p>}
    {allowed&&aiReady?<AgentForm org={org} agent={agent} initialKey={randomUUID()} sources={sources} conversations={conversations} targets={targets} initialSource={sources.some(s=>s.id===source)?source:undefined}/>:!allowed?<p className="card p-5">{commercialAllowed?'Agente sin permiso vigente o desactivado.':'Tu acceso comercial está bloqueado o agotado.'} {!commercialAllowed&&<Link href={'/workspace?org='+org+'&section=plans'}>Consultar mi plan</Link>}</p>:null}
    <section className="space-y-3"><h2 className="text-xl font-bold">Historial de ejecuciones</h2>
      {history?.error?<p>No se pudo cargar el historial.</p>:history?.data?.length?history.data.map(r=><details key={r.id} className="card p-4"><summary>{r.status} · {new Date(r.created_at).toLocaleString('es-MX')}</summary><p className="whitespace-pre-wrap break-words">{typeof r.input?.request==='string'?r.input.request:''}</p><p className="whitespace-pre-wrap break-words">{typeof r.output?.text==='string'?r.output.text:''}</p><p className="text-xs">Tokens: {r.tokens_input??'No informado'} / {r.tokens_output??'No informado'}</p></details>):<p>Sin ejecuciones registradas.</p>}
    </section>
  </main>;
}
