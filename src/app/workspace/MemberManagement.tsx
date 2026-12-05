import { createSupabaseServerClient } from '@/lib/supabase/server';
import { addOrganizationMember, removeOrganizationMember, updateOrganizationMemberRole } from './actions';

type Member = { user_id: string; email: string; role: 'owner'|'admin'|'worker'; joined_at: string };

export async function MemberManagement({ organizationId, actorRole }: { organizationId: string; actorRole: string }) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !['owner','admin'].includes(actorRole)) return null;
  // The RPC checks real org membership and manager role before returning addresses.
  const { data, error } = await supabase.rpc('list_organization_members', {
    target_organization_id: organizationId,
  });
  if (error) return <section className="card p-5"><h2 className="font-bold">Equipo</h2><p>No fue posible consultar los miembros.</p></section>;
  const members = (data ?? []) as Member[];
  return <section className="card space-y-4 p-6">
    <h2 className="text-xl font-bold">Equipo y roles</h2>
    <p className="text-sm">Puedes agregar usuarios que ya tengan cuenta. Propietario y administrador tienen permisos distintos.</p>
    <form action={addOrganizationMember} className="flex flex-wrap gap-3">
      <input type="hidden" name="organization_id" value={organizationId} />
      <input type="email" name="email" required placeholder="usuario@empresa.com" aria-label="Correo del usuario" className="min-w-48 flex-1 rounded border p-2" />
      <select name="role" aria-label="Rol de acceso" className="rounded border p-2">
        <option value="worker">Colaborador</option>
        {actorRole === 'owner' && <option value="admin">Administrador</option>}
      </select>
      <button className="rounded bg-brand-green px-4 py-2 text-white">Agregar usuario existente</button>
    </form>
    <div className="space-y-3">{members.map(member => <div key={member.user_id} className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
      <div className="min-w-48 flex-1"><p className="font-semibold">{member.email}</p><p className="text-xs">{member.role}</p></div>
      {actorRole === 'owner' && member.role !== 'owner' && <form action={updateOrganizationMemberRole} className="flex gap-2">
        <input type="hidden" name="organization_id" value={organizationId} />
        <input type="hidden" name="user_id" value={member.user_id} />
        <select name="role" defaultValue={member.role} aria-label={'Cambiar rol de ' + member.email} className="rounded border p-2">
          <option value="worker">Colaborador</option><option value="admin">Administrador</option>
        </select>
        <button className="rounded border px-3 py-2">Actualizar</button>
      </form>}
      {member.role !== 'owner' && (actorRole === 'owner' || member.role === 'worker') && <form action={removeOrganizationMember}>
        <input type="hidden" name="organization_id" value={organizationId} />
        <input type="hidden" name="user_id" value={member.user_id} />
        <button className="rounded border border-red-300 px-3 py-2 text-red-700">Quitar</button>
      </form>}
    </div>)}</div>
  </section>;
}
