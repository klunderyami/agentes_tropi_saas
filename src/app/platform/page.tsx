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
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) || !['active','pending','suspended'].includes(status)) throw new Error('Solicitud inválida.');
  const { error } = await client.rpc('set_organization_status', { target_organization_id: id, new_status: status });
  if (error) throw new Error('No fue posible cambiar el estado.');
  revalidatePath('/platform');
}

export default async function PlatformPage() {
  const client = await requirePlatformAdmin();
  const { data, error } = await client.from('organizations').select('id,name,status').order('name');
  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <a href="/workspace" className="text-sm underline">Volver a mi empresa</a>
      <h1 className="text-3xl font-bold">Administración de plataforma</h1>
      <p>Gestión de empresas del SaaS. Los cambios de estado se registran en auditoría.</p>
      {error ? <p role="alert">No fue posible consultar las empresas.</p> : (data ?? []).map(org => (
        <section key={org.id} className="rounded-xl border bg-white p-4">
          <h2 className="font-semibold">{org.name}</h2>
          <p className="text-sm">Estado actual: {org.status}</p>
          <form action={changeStatus} className="mt-3 flex flex-wrap gap-3">
            <input type="hidden" name="organization_id" value={org.id} />
            <select name="status" defaultValue={org.status} className="rounded border p-2" aria-label="Nuevo estado">
              <option value="active">Activa</option><option value="pending">Pendiente</option><option value="suspended">Suspendida</option>
            </select>
            <button className="rounded bg-brand-green px-4 py-2 text-white">Guardar estado</button>
          </form>
        </section>
      ))}
    </main>
  );
}
