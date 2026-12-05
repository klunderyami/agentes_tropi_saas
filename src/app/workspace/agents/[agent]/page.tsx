import Link from 'next/link';
import { randomUUID } from 'node:crypto';
import { redirect, notFound } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { AgentForm } from '../AgentForm';
import { configureAgent } from '../configure';
import { normalizeCustomization } from '@/lib/agents/customization';

export const dynamic = 'force-dynamic';
export default async function AgentPage({params,searchParams}:{params:Promise<{agent:string}>;searchParams:Promise<{org?:string;configuration?:string}>}) {
  const {agent}=await params;
  const {org,configuration}=await searchParams;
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
  const allowed=entitled&&instance.data?.enabled!==false;
  const custom=normalizeCustomization(instance.data?.configuration);
  const history=instance.data?await db.from('agent_runs').select('id,status,created_at,input,output,tokens_input,tokens_output').eq('organization_id',org).eq('organization_agent_id',instance.data.id).order('created_at',{ascending:false}).limit(20):null;
  return <main className="mx-auto max-w-4xl space-y-6 p-6">
    <Link href={'/workspace?org='+org}>← Volver al espacio empresarial</Link>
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
    {allowed?<AgentForm org={org} agent={agent} initialKey={randomUUID()}/>:<p className="card p-5">Agente sin permiso vigente o desactivado.</p>}
    <section className="space-y-3"><h2 className="text-xl font-bold">Historial de ejecuciones</h2>
      {history?.error?<p>No se pudo cargar el historial.</p>:history?.data?.length?history.data.map(r=><details key={r.id} className="card p-4"><summary>{r.status} · {new Date(r.created_at).toLocaleString('es-MX')}</summary><p className="whitespace-pre-wrap break-words">{typeof r.input?.request==='string'?r.input.request:''}</p><p className="whitespace-pre-wrap break-words">{typeof r.output?.text==='string'?r.output.text:''}</p><p className="text-xs">Tokens: {r.tokens_input??'No informado'} / {r.tokens_output??'No informado'}</p></details>):<p>Sin ejecuciones registradas.</p>}
    </section>
  </main>;
}
