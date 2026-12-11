import Link from 'next/link';
import { BillingMetrics } from './BillingMetrics';
import { redirect, notFound } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

async function requirePlatformAdmin() {
  const client = await createSupabaseServerClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) redirect('/login');
  const { data, error } = await client.rpc('is_platform_admin');
  if (error || data !== true) notFound();
  return client;
}

async function changeStatus(form: FormData) {
  'use server';
  const client = await requirePlatformAdmin();
  const id = String(form.get('organization_id') ?? '');
  const status = String(form.get('status') ?? '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) || !['active','pending','suspended'].includes(status)) {
    throw new Error('Solicitud inválida.');
  }
  const { error } = await client.rpc('set_organization_status', {
    target_organization_id: id, new_status: status,
  });
  if (error) throw new Error('No fue posible cambiar el estado.');
  revalidatePath('/platform');
  revalidatePath('/workspace');
}

type PlatformUser = {
  user_id: string;
  email: string;
  confirmed: boolean;
  created_at: string;
  organization_count: number;
};

export default async function PlatformPage({searchParams}:{searchParams:Promise<{section?:string}>}) {
  const requested=(await searchParams).section;
  const section=['companies','users','audit','plans'].includes(requested??'')?requested:'home';
  const client = await requirePlatformAdmin();
  const { error: auditError } = await client.rpc('record_platform_access');
  if (auditError) {
    return <main className="mx-auto max-w-5xl p-6"><h1 className="text-2xl font-bold">Administración global</h1><p role="alert">No se pudo registrar el acceso administrativo de forma segura.</p></main>;
  }
  const [organizations, users, audits, agents, runs, consumption] = await Promise.all([
    client.from('organizations').select('id,name,status').order('name'),
    client.rpc('list_platform_users'),
    client.from('audit_events')
      .select('id,organization_id,actor_user_id,action,entity_type,entity_id,created_at')
      .order('created_at',{ascending:false}).limit(30),
    client.from('agent_catalog').select('key', { count: 'exact', head: true }).not('external_code','is',null),
    client.from('agent_runs').select('id', { count: 'exact', head: true }),
    client.from('usage_events').select('id', { count: 'exact', head: true }),
  ]);

  if (organizations.error || users.error || audits.error || agents.error || runs.error || consumption.error) {
    return <main className="mx-auto max-w-5xl p-6">
      <h1 className="text-2xl font-bold">Administración global</h1>
      <p role="alert" className="mt-4">No fue posible consultar todos los registros. Revisa las migraciones de la Fase 2.</p>
      <Link href="/workspace" className="mt-4 inline-block underline">Volver a mi empresa</Link>
    </main>;
  }

  const commercial=section==='plans'?await Promise.all([
    client.from('subscription_plans').select('key,name,price_cents,currency,limits,is_public').order('sort_order'),
    client.from('subscriptions').select('id',{count:'exact',head:true}),
    client.from('organization_agent_entitlements').select('organization_id,agent_key,source,starts_at,expires_at').order('created_at',{ascending:false}).limit(100)
  ]):null;
  const organizationRows = organizations.data ?? [];
  const userRows = (users.data ?? []) as PlatformUser[];
  const auditRows = audits.data ?? [];
  const companyNames = new Map<string, string>(organizationRows.map(o => [o.id, o.name] as [string, string]));
  return <div className="tropi-shell"><aside className="tropi-sidebar"><Link href="/" className="tropi-brand">✦ Tropi Intelligence<span>AI SUITE</span></Link><details open><summary className="cursor-pointer font-semibold">Menú administrativo</summary><nav className="tropi-nav" aria-label="Secciones">{[["home","Inicio"],["companies","Empresas"],["users","Usuarios"],["plans","Planes y licencias"],["audit","Auditoría"]].map(([key,label])=><Link key={key} href={"/platform?section="+key} aria-current={section===key?"page":undefined}>{label}</Link>)}</nav></details><Link href="/workspace" className="tropi-side-link">Espacio empresarial</Link><form action="/auth/signout" method="post"><button className="tropi-side-link">Cerrar sesión</button></form></aside><main className="min-w-0 space-y-8 p-5 md:p-8">
    <header className="tropi-hero space-y-3"><p className="tropi-kicker">Tropi Intelligence · Control exclusivo</p>
      <Link href="/workspace" className="text-sm underline">Volver a mi empresa</Link>
      <h1 className="text-3xl font-bold">Centro de mando global</h1>
      <p className="text-sm text-stone-600">
        Exclusivo de la superadministradora. Consulta empresas, cuentas y auditoría.
        Los estados se aplican mediante controles de autorización en Supabase.
      </p>
    </header>
    {section==="home"&&<section aria-label="Indicadores globales" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      {[
        { label: 'Empresas', value: organizationRows.length },
        { label: 'Cuentas', value: userRows.length },
        { label: 'Agentes en catálogo', value: agents.count ?? 0 },
        { label: 'Ejecuciones', value: runs.count ?? 0 },
        { label: 'Eventos de consumo', value: consumption.count ?? 0 },
      ].map(stat => <article key={stat.label} className="card tropi-metric p-5">
        <p className="text-xs text-stone-600">{stat.label}</p>
        <p className="text-3xl font-bold">{stat.value}</p>
      </article>)}
    </section>}

    {process.env.BILLING_ACCESS_ENABLED==='true'&&(section==='home'||section==='plans')&&<BillingMetrics/>}
    {section==="companies"&&<section id="companies" className="space-y-3">
      <h2 className="text-xl font-bold">Empresas y control de acceso</h2>
      <p className="text-sm text-stone-600">Una empresa suspendida conserva sus datos, pero pierde acceso operativo hasta que vuelvas a activarla.</p>
      <div className="grid gap-4 md:grid-cols-2">
        {organizationRows.map(org => <article key={org.id} className="card space-y-3 p-5">
          <h3 className="font-semibold">{org.name}</h3>
          <p className="text-sm">Estado: <strong>{org.status}</strong></p>
          <p className="break-all text-xs text-stone-500">{org.id}</p>
          <Link href={"/platform/organizations/" + org.id} className="inline-block text-sm font-semibold text-brand-green underline">Ver datos y auditoría</Link>
          <form action={changeStatus} className="flex flex-wrap gap-2">
            <input type="hidden" name="organization_id" value={org.id} />
            <select name="status" defaultValue={org.status} className="rounded border p-2" aria-label={'Estado de ' + org.name}>
              <option value="active">Activa</option>
              <option value="pending">Pendiente</option>
              <option value="suspended">Suspendida</option>
            </select>
            <button className="rounded bg-brand-green px-4 py-2 text-white">Guardar estado</button>
          </form>
        </article>)}
      </div>
    </section>}

    {section==="users"&&<section id="users" className="card space-y-3 p-5">
      <h2 className="text-xl font-bold">Usuarios registrados</h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[580px] text-left text-sm">
          <thead><tr className="border-b"><th className="p-2">Correo</th><th className="p-2">Verificación</th><th className="p-2">Empresas</th><th className="p-2">Alta</th></tr></thead>
          <tbody>{userRows.map(u => <tr key={u.user_id} className="border-b">
            <td className="p-2">{u.email}</td>
            <td className="p-2">{u.confirmed ? 'Confirmado' : 'Pendiente'}</td>
            <td className="p-2">{u.organization_count}</td>
            <td className="p-2">{new Date(u.created_at).toLocaleDateString('es-MX')}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>}

    {section==="audit"&&<section id="audit" className="card space-y-3 p-5">
      <h2 className="text-xl font-bold">Auditoría de operaciones</h2>
      <p className="text-sm text-stone-600">Últimos 30 eventos registrados por las funciones empresariales y administrativas.</p>
      {auditRows.length === 0 ? <p className="text-sm">Todavía no hay eventos registrados.</p> :
        <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left text-sm">
          <thead><tr className="border-b"><th className="p-2">Fecha</th><th className="p-2">Operación</th><th className="p-2">Empresa</th><th className="p-2">Usuario</th></tr></thead>
          <tbody>{auditRows.map(event => <tr key={event.id} className="border-b">
            <td className="whitespace-nowrap p-2">{new Date(event.created_at).toLocaleString('es-MX')}</td>
            <td className="p-2">{event.action}</td>
            <td className="p-2">{event.organization_id ? companyNames.get(event.organization_id) ?? event.organization_id : 'Plataforma'}</td>
            <td className="break-all p-2 text-xs">{event.actor_user_id ?? 'Sistema'}</td>
          </tr>)}</tbody>
        </table></div>}
    </section>}
    {section==='plans'&&<section className="space-y-4">
      <h2 className="text-2xl font-bold">Planes y licencias</h2>
      {commercial?.some(r=>r.error)?<p role="alert">No se pudieron consultar todos los datos comerciales. Revisa los permisos de lectura.</p>:<>
        <div className="card p-5"><p>Suscripciones registradas</p><strong className="text-3xl">{commercial?.[1].count??0}</strong><p className="text-sm">Este indicador no representa ingresos ni pagos confirmados.</p></div>
        <div className="grid gap-4 lg:grid-cols-3">{commercial?.[0].data?.map(plan=><article key={plan.key} className="card space-y-2 p-5"><h3 className="font-bold">{plan.name}</h3><p className="text-2xl font-bold">{plan.price_cents===null?'Sin precio':(plan.price_cents/100).toLocaleString('es-MX')+' '+plan.currency}</p><p>{plan.limits?.max_agents} agentes · {plan.limits?.max_runs_per_month} ejecuciones/mes</p><p>{plan.is_public?'Visible en catálogo':'Oculto'}</p></article>)}</div>
        <div className="card space-y-3 p-5"><h3 className="font-bold">Últimas 100 licencias registradas</h3><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th>Empresa</th><th>Agente</th><th>Origen</th><th>Vigencia</th></tr></thead><tbody>{commercial?.[2].data?.map(e=><tr key={e.organization_id+':'+e.agent_key}><td>{companyNames.get(e.organization_id)??e.organization_id}</td><td>{e.agent_key}</td><td>{e.source}</td><td>{Date.parse(e.starts_at)>Date.now()?'Futura':e.expires_at&&Date.parse(e.expires_at)<=Date.now()?'Vencida':'Vigente'} · {e.expires_at?new Date(e.expires_at).toLocaleDateString('es-MX'):'Sin vencimiento'}</td></tr>)}</tbody></table></div></div>
      </>}
      <p className="text-sm">Consulta administrativa. Edición de precios, cobros y cambios de licencias desde esta pantalla aún no habilitados.</p>
    </section>}
  </main></div>;
}
