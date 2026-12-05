import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }> };

export default async function PlatformOrganizationDetails({ params }: Props) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();

  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: isAdmin, error: roleError } = await supabase.rpc('is_platform_admin');
  if (roleError || isAdmin !== true) notFound();
  const { error: auditError } = await supabase.rpc('record_platform_access');
  if (auditError) return <main className="p-8"><p role="alert">No fue posible registrar el acceso de forma segura.</p></main>;

  const [org, profile, membership, permissions, runs, usage, invites, audit, users] = await Promise.all([
    supabase.from('organizations').select('id,name,status,timezone,created_at').eq('id', id).maybeSingle(),
    supabase.from('business_profiles').select('business_name,industry,description,website_url').eq('organization_id', id).maybeSingle(),
    supabase.from('organization_members').select('user_id,role,created_at').eq('organization_id', id).order('created_at'),
    supabase.from('organization_agent_entitlements').select('agent_key,source,starts_at,expires_at').eq('organization_id', id).order('agent_key'),
    supabase.from('agent_runs').select('id,status,created_at').eq('organization_id', id).order('created_at', { ascending: false }).limit(20),
    supabase.from('usage_events').select('id,metric,quantity,unit,occurred_at').eq('organization_id', id).order('occurred_at', { ascending: false }).limit(20),
    supabase.from('organization_invitations').select('id,email,role,created_at,expires_at,accepted_at,revoked_at').eq('organization_id',id).order('created_at',{ascending:false}).limit(20),
    supabase.from('audit_events').select('id,action,actor_user_id,created_at').eq('organization_id',id).order('created_at',{ascending:false}).limit(20),
    supabase.rpc('list_platform_users'),
  ]);
  if (org.error || profile.error || membership.error || permissions.error ||
      runs.error || usage.error || invites.error || audit.error || users.error) {
    return <main className="p-8"><p role="alert">No se pudieron consultar los datos de esta empresa.</p>
      <Link href="/platform" className="underline">Volver al panel global</Link></main>;
  }
  if (!org.data) notFound();
  const directory = new Map<string, string>(
    ((users.data ?? []) as { user_id: string; email: string }[]).map(u => [u.user_id, u.email] as [string, string])
  );

  return <main className="mx-auto max-w-6xl space-y-7 p-6 md:p-8">
    <Link href="/platform" className="text-sm underline">Volver a la administración global</Link>
    <header className="space-y-2">
      <h1 className="text-3xl font-bold">{org.data.name}</h1>
      <p>Estado: <strong>{org.data.status}</strong> · Zona horaria: {org.data.timezone}</p>
      <p className="text-xs text-stone-500">ID: {org.data.id}</p>
    </header>

    <section className="card space-y-3 p-6">
      <h2 className="text-xl font-bold">Perfil empresarial</h2>
      {profile.data ? <>
        <p><strong>Nombre comercial:</strong> {profile.data.business_name}</p>
        <p><strong>Sector:</strong> {profile.data.industry || 'Sin especificar'}</p>
        <p><strong>Descripción:</strong> {profile.data.description || 'Sin especificar'}</p>
        {profile.data.website_url && <p><strong>Sitio:</strong> <a href={profile.data.website_url} rel="noreferrer noopener" target="_blank" className="underline">{profile.data.website_url}</a></p>}
      </> : <p>Sin perfil empresarial.</p>}
    </section>

    <section className="grid gap-4 md:grid-cols-2">
      <article className="card space-y-3 p-5">
        <h2 className="text-xl font-bold">Equipo ({membership.data?.length ?? 0})</h2>
        {(membership.data ?? []).map(m => <div key={m.user_id} className="border-b py-2">
          <p className="break-all font-medium">{directory.get(m.user_id) ?? m.user_id}</p>
          <p className="text-xs text-stone-600">{m.role}</p>
        </div>)}
      </article>
      <article className="card space-y-3 p-5">
        <h2 className="text-xl font-bold">Permisos de agentes ({permissions.data?.length ?? 0})</h2>
        <div className="max-h-80 space-y-2 overflow-auto">
          {(permissions.data ?? []).map(p => <p key={p.agent_key} className="border-b pb-2 text-sm">
            {p.agent_key} · {p.source}
            {p.expires_at && <span className="block text-xs">Vence: {new Date(p.expires_at).toLocaleDateString('es-MX')}</span>}
          </p>)}
        </div>
      </article>
    </section>

    <section className="card space-y-3 p-5">
      <h2 className="text-xl font-bold">Invitaciones recientes</h2>
      {(invites.data ?? []).length === 0 && <p>Sin invitaciones.</p>}
      {(invites.data ?? []).map(i => <p key={i.id} className="border-b py-2 text-sm">
        {i.email} · {i.role} · {i.accepted_at ? 'Aceptada' : i.revoked_at ? 'Revocada' : new Date(i.expires_at) < new Date() ? 'Expirada' : 'Pendiente'}
      </p>)}
    </section>

    <section className="grid gap-4 md:grid-cols-2">
      <article className="card space-y-2 p-5">
        <h2 className="text-xl font-bold">Ejecuciones recientes</h2>
        {(runs.data ?? []).length === 0 ? <p>Sin ejecuciones.</p> :
          (runs.data ?? []).map(r => <p key={r.id} className="border-b py-2 text-sm">{r.status} · {new Date(r.created_at).toLocaleString('es-MX')}</p>)}
      </article>
      <article className="card space-y-2 p-5">
        <h2 className="text-xl font-bold">Consumo reciente</h2>
        {(usage.data ?? []).length === 0 ? <p>Sin consumos.</p> :
          (usage.data ?? []).map(u => <p key={u.id} className="border-b py-2 text-sm">{u.metric}: {u.quantity} {u.unit}</p>)}
      </article>
    </section>

    <section className="card space-y-2 p-5">
      <h2 className="text-xl font-bold">Auditoría de la empresa</h2>
      {(audit.data ?? []).length === 0 ? <p>Sin eventos.</p> :
        (audit.data ?? []).map(e => <p key={e.id} className="border-b py-2 text-sm">
          {new Date(e.created_at).toLocaleString('es-MX')} · {e.action} · {e.actor_user_id ? directory.get(e.actor_user_id) ?? e.actor_user_id : 'Sistema'}
        </p>)}
    </section>
  </main>;
}
