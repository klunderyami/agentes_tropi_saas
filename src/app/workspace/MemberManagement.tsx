import { createSupabaseServerClient } from '@/lib/supabase/server';
import {
  addOrganizationMember,
  inviteOrganizationMember,
  removeOrganizationMember,
  revokeOrganizationInvitation,
  updateOrganizationMemberRole,
} from './actions';

type Member = { user_id: string; email: string; role: 'owner'|'admin'|'worker'; joined_at: string };
type Invitation = { id: string; email: string; role: 'admin'|'worker'; expires_at: string; accepted_at: string|null; revoked_at: string|null };

export async function MemberManagement({ organizationId, actorRole }: { organizationId: string; actorRole: string }) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !['owner','admin'].includes(actorRole)) return null;

  const [memberResult, inviteResult] = await Promise.all([
    supabase.rpc('list_organization_members', { target_organization_id: organizationId }),
    supabase.from('organization_invitations')
      .select('id,email,role,expires_at,accepted_at,revoked_at')
      .eq('organization_id', organizationId)
      .is('accepted_at', null)
      .is('revoked_at', null)
      .order('created_at', { ascending: false }),
  ]);
  if (memberResult.error || inviteResult.error) {
    return <section className="card p-5"><h2 className="font-bold">Equipo</h2><p>No fue posible consultar los usuarios e invitaciones.</p></section>;
  }
  const members = (memberResult.data ?? []) as Member[];
  const invitations = ((inviteResult.data ?? []) as Invitation[])
    .filter(invitation => Date.parse(invitation.expires_at) > Date.now());

  return <section className="card space-y-5 p-6">
    <h2 className="text-xl font-bold">Equipo, roles e invitaciones</h2>

    <div className="space-y-3">
      <h3 className="font-semibold">Invitar a una persona</h3>
      <p className="text-sm text-stone-600">
        Puedes invitar incluso a quienes aún no tienen cuenta. La invitación se acepta
        al iniciar sesión con ese correo ya confirmado; vence en 14 días.
        El aviso al destinatario se comparte manualmente mientras se configura el envío de correos.
      </p>
      <form action={inviteOrganizationMember} className="flex flex-wrap gap-3">
        <input type="hidden" name="organization_id" value={organizationId} />
        <input type="email" name="email" required placeholder="persona@empresa.com" aria-label="Correo a invitar" className="min-w-48 flex-1 rounded border p-2" />
        <select name="role" aria-label="Rol de la invitación" className="rounded border p-2">
          <option value="worker">Colaborador</option>
          {actorRole === 'owner' && <option value="admin">Administrador</option>}
        </select>
        <button className="rounded bg-brand-green px-4 py-2 text-white">Crear invitación</button>
      </form>
      {invitations.length > 0 && <div className="space-y-2">
        <h4 className="font-semibold">Invitaciones pendientes</h4>
        {invitations.map(invitation => <div key={invitation.id} className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
          <div className="min-w-48 flex-1">
            <p className="font-medium">{invitation.email}</p>
            <p className="text-xs text-stone-600">{invitation.role} · Vence el {new Date(invitation.expires_at).toLocaleDateString('es-MX')}</p>
          </div>
          {(actorRole === 'owner' || invitation.role === 'worker') && <form action={revokeOrganizationInvitation}>
            <input type="hidden" name="organization_id" value={organizationId} />
            <input type="hidden" name="invitation_id" value={invitation.id} />
            <button className="rounded border border-red-300 px-3 py-2 text-red-700">Revocar</button>
          </form>}
        </div>)}
      </div>}
    </div>

    <div className="space-y-3 border-t pt-5">
      <h3 className="font-semibold">Agregar usuario registrado</h3>
      <p className="text-sm text-stone-600">
        Esta acción incorpora directamente una cuenta existente. Para personas nuevas utiliza una invitación.
      </p>
      <form action={addOrganizationMember} className="flex flex-wrap gap-3">
        <input type="hidden" name="organization_id" value={organizationId} />
        <input type="email" name="email" required placeholder="usuario@empresa.com" aria-label="Correo del usuario" className="min-w-48 flex-1 rounded border p-2" />
        <select name="role" aria-label="Rol de acceso" className="rounded border p-2">
          <option value="worker">Colaborador</option>
          {actorRole === 'owner' && <option value="admin">Administrador</option>}
        </select>
        <button className="rounded border px-4 py-2">Agregar usuario existente</button>
      </form>
    </div>

    <div className="space-y-3 border-t pt-5">
      <h3 className="font-semibold">Usuarios de la empresa</h3>
      {members.map(member => <div key={member.user_id} className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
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
      </div>)}
    </div>
  </section>;
}
