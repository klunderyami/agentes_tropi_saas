import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function WorkspacePage({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) redirect('/login');
  const { data: memberships, error } = await supabase.from('organization_members').select('organization_id, role').eq('user_id', user.id).order('organization_id');
  if (error) return <main className="p-8">No fue posible consultar tus espacios.</main>;
  if (!memberships?.length) return <main className="p-8">Tu cuenta no tiene un espacio asignado.</main>;
  const requested = (await searchParams).org;
  const membership = requested ? memberships.find(m => m.organization_id === requested) : memberships[0];
  if (!membership) return <main className="p-8">No tienes acceso a este espacio. <a href="/workspace">Volver</a></main>;
  const orgId = membership.organization_id;
  const [org, profile, catalog, entitlements] = await Promise.all([
    supabase.from('organizations').select('id,name,plan_code,billing_status').eq('id', orgId).single(),
    supabase.from('business_profiles').select('business_name,industry,description').eq('organization_id', orgId).maybeSingle(),
    supabase.from('agent_catalog').select('id,name,module,description,tier').eq('active', true).order('module').order('name'),
    supabase.from('organization_agent_entitlements').select('agent_id,starts_at,expires_at').eq('organization_id', orgId)
  ]);
  if (org.error || profile.error || catalog.error || entitlements.error || !org.data) return <main className="p-8">No fue posible cargar el espacio.</main>;
  const now = Date.now();
  const enabled = new Set((entitlements.data ?? []).filter(e => Date.parse(e.starts_at) <= now && (!e.expires_at || Date.parse(e.expires_at) > now)).map(e => e.agent_id));
  return <main className="mx-auto max-w-7xl space-y-6 p-6">
    <header className="rounded-2xl bg-brand-green p-6 text-white"><p>Agentes Tropi SaaS · {membership.role}</p><h1 className="text-3xl font-bold">{org.data.name}</h1><p>Plan: {org.data.plan_code} · {org.data.billing_status}</p></header>
    <nav className="flex flex-wrap gap-3">{memberships.map(m => <a key={m.organization_id} className="rounded border px-3 py-2" href={'/workspace?org='+m.organization_id}>{m.organization_id === orgId ? 'Espacio actual' : 'Cambiar espacio: '+m.organization_id.slice(0,8)}</a>)}</nav>
    <section className="card p-5"><h2 className="font-bold">Perfil empresarial</h2><p>{profile.data?.business_name ?? 'Sin perfil'}</p><p>{profile.data?.industry}</p><p>{profile.data?.description}</p></section>
    <section><h2 className="mb-3 text-xl font-bold">Catálogo de agentes</h2><p className="mb-4 text-sm">El motor de ejecución aún no está habilitado.</p><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{(catalog.data ?? []).map(agent => <article key={agent.id} className="card p-5"><p className="text-xs">{agent.module} · {agent.tier === 'included' ? 'Incluido' : 'Premium'}</p><h3 className="font-bold">{agent.name}</h3><p className="text-sm">{agent.description}</p><p className="mt-3 font-semibold">{enabled.has(agent.id) ? 'Acceso concedido' : 'Sin acceso'}</p></article>)}</div></section>
  </main>;
}
