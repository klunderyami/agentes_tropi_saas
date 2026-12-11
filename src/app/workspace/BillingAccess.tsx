type Props = {
 organizationId: string;
 state: 'trial' | 'paid' | 'blocked' | 'pilot' | 'unavailable';
 remainingDays: number;
 remainingRuns: number;
 owner: boolean;
 billingEnabled: boolean;
 manageSubscription?: boolean;
};
export function BillingAccess({organizationId,state,remainingDays,remainingRuns,owner,billingEnabled,manageSubscription=false}:Props) {
 if(state==='pilot') return null;
 const trial=state==='trial';
 const paid=state==='paid';
 const blocked=state==='blocked';
 const portal=paid||manageSubscription;
 return <section className="rounded-2xl border p-6 space-y-4" aria-label="Estado de suscripción">
 <h2 className="text-xl font-semibold">{trial?'Tu prueba gratuita':paid?'Plan Emprendedor activo':blocked?'Activa tu suscripción':'Estado comercial no disponible'}</h2>
 {trial&&<><p>Te quedan {remainingDays} días y {remainingRuns} ejecuciones de prueba.</p><progress className="w-full" max={25} value={Math.max(0,Math.min(25,remainingRuns))}/></>}
 {trial&&remainingDays<=2&&<p role="status" className="rounded-xl border border-amber-400 bg-amber-50 p-3 text-amber-950">{remainingDays<=1?'Tu prueba termina en menos de 24 horas.':'Tu prueba termina en los próximos dos días.'} Contrata Emprendedor para continuar sin interrupciones.</p>}
 {trial&&remainingRuns<=5&&<p role="status" className="rounded-xl border border-amber-400 bg-amber-50 p-3 text-amber-950">Te quedan pocas ejecuciones gratuitas. Puedes contratar antes de agotarlas.</p>}
 {paid&&<p>{remainingRuns} ejecuciones disponibles en tu periodo actual.</p>}
 {paid&&remainingRuns===0&&<p>Agotaste las ejecuciones de este periodo. Tu suscripción sigue activa.</p>}
 {blocked&&manageSubscription&&<p>Revisa tu suscripción existente y actualiza tu método de pago si corresponde.</p>}
 {blocked&&<p>El acceso a los agentes está bloqueado. Tu información e historial permanecen guardados.</p>}
 {(trial||blocked)&&<p className="text-lg font-semibold">$299 MXN al mes · IVA incluido · 10 agentes</p>}
 {owner&&(trial||blocked||paid)&&<form method="post" action={portal?'/api/billing/portal':'/api/billing/checkout'}>
 <input type="hidden" name="organization_id" value={organizationId}/>
 <button type="submit" disabled={!billingEnabled} className="rounded-xl bg-indigo-700 px-5 py-3 text-white disabled:opacity-50">{portal?'Administrar suscripción':'Activar mi suscripción'}</button>
 {!billingEnabled&&<p className="text-sm">Contratación temporalmente no disponible.</p>}
 </form>}
 {!owner&&blocked&&<p>Solicita al propietario de la empresa que active la suscripción.</p>}
 </section>;
}
