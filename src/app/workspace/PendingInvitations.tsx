import { acceptOrganizationInvitation } from './actions';

export type PendingInvitation = {
  invitation_id: string;
  organization_id: string;
  organization_name: string;
  invited_role: string;
  expires_at: string;
};

export function PendingInvitations({ invitations }: { invitations: PendingInvitation[] }) {
  if (invitations.length === 0) return null;
  return <section className="card space-y-3 p-6">
    <h2 className="text-xl font-bold">Invitaciones para ti</h2>
    <p className="text-sm text-stone-600">
      Se asignarán únicamente si aceptas desde tu cuenta con el correo ya confirmado.
    </p>
    {invitations.map(invitation => <div key={invitation.invitation_id} className="flex flex-wrap items-center gap-3 rounded border p-3">
      <div className="min-w-48 flex-1">
        <p className="font-semibold">{invitation.organization_name}</p>
        <p className="text-xs text-stone-600">
          Rol: {invitation.invited_role} · Hasta el {new Date(invitation.expires_at).toLocaleDateString('es-MX')}
        </p>
      </div>
      <form action={acceptOrganizationInvitation}>
        <input type="hidden" name="invitation_id" value={invitation.invitation_id} />
        <button className="rounded bg-brand-green px-4 py-2 text-white">Aceptar invitación</button>
      </form>
    </div>)}
  </section>;
}
