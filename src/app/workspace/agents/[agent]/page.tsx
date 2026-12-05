import Link from 'next/link';
import { randomUUID } from 'node:crypto';
import { redirect, notFound } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { AgentForm } from '../AgentForm';

export const dynamic = 'force-dynamic';
export default async function AgentPage({params,searchParams}:{params:Promise<{agent:string}>;searchParams:Promise<{org?:string}>}) {
  const {agent}=await params;
  const {org}=await searchParams;
  if(typeof org!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(org)) notFound();
  const db=await createSupabaseServerClient();
  const {data:{user}}=await db.auth.getUser();
  if(!user) redirect('/login');
  const [membership,organization,catalog,permission,instance]=await Promise.all([
    db.from('organization_members').select('role').eq('organization_id',org).eq('user_id',user.id).maybeSingle(),
    db.from('organizations').select('name,status').eq('id',org).maybeSingle(),
    db.from('agent_catalog').select('name,description,tier').eq('key',agent).not('external_code','is',null).maybeSingle(),
    db.from('organization_agent_entitlements').select('starts_at,expires_at').eq('organization_id',org).eq('agent_key',agent).maybeSingle(),
    db.from('organization_agents').select('id,enabled').eq('organization_id',org).eq('agent_key',agent).maybeSingle()
  ]);
  if([membership,organization,catalog,permission,instance].some(r=>r.error)) return <main className="p-8">No se pudieron consultar los permisos.</main>;
  if(!membership.data||organization.data?.status!=='active'||!catalog.data) notFound();
  const e=permission.data;
  const allowed=!!e&&Date.parse(e.starts_at)<=Date.now()&&(!e.expires_at||Date.parse(e.expires_at)>Date.now())&&instance.data?.enabled!==false;
  const history=instance.data?await db.from('agent_runs').select('id,status,created_at,input,output,tokens_input,tokens_output').eq('organization_id',org).eq('organization_agent_id',instance.data.id).order('created_at',{ascending:false}).limit(20):null;
  return <main className="mx-auto max-w-4xl space-y-6 p-6">
    <Link href={'/workspace?org='+org}>← Volver al espacio empresarial</Link>
    <header><p>{organization.data.name} · {catalog.data.tier}</p><h1 className="text-3xl font-bold">{catalog.data.name}</h1><p>{catalog.data.description}</p></header>
    {allowed?<AgentForm org={org} agent={agent} initialKey={randomUUID()}/>:<p className="card p-5">Agente sin permiso vigente o desactivado.</p>}
    <section className="space-y-3"><h2 className="text-xl font-bold">Historial de ejecuciones</h2>
      {history?.error?<p>No se pudo cargar el historial.</p>:history?.data?.length?history.data.map(r=><details key={r.id} className="card p-4"><summary>{r.status} · {new Date(r.created_at).toLocaleString('es-MX')}</summary><p className="whitespace-pre-wrap break-words">{typeof r.input?.request==='string'?r.input.request:''}</p><p className="whitespace-pre-wrap break-words">{typeof r.output?.text==='string'?r.output.text:''}</p><p className="text-xs">Tokens: {r.tokens_input??'No informado'} / {r.tokens_output??'No informado'}</p></details>):<p>Sin ejecuciones registradas.</p>}
    </section>
  </main>;
}
