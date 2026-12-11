import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '@/lib/supabase/server';
export async function BillingMetrics(){
 const session=await createSupabaseServerClient();
 const {data:{user},error}=await session.auth.getUser();
 if(error||!user) return null;
 const admin=await session.rpc('is_platform_admin');
 if(admin.error||admin.data!==true) return null;
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
 const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key) return <p>Indicadores comerciales no disponibles.</p>;
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const metrics=await db.rpc('platform_billing_metrics');
 if(metrics.error||!metrics.data) return <p role="status">Indicadores comerciales pendientes de configuración.</p>;
 const m=metrics.data;
 const fields=[['Pruebas registradas','trials_total'],['Pruebas activas','trials_active'],['Próximas a vencer','trials_expiring'],['Pruebas finalizadas sin suscripción','trials_ended'],['Pruebas con suscripción activa','trials_with_active_subscription'],['Empresas Emprendedor activas','active_emprendedor_companies'],['Registros de suscripción cancelados','canceled_subscription_records'],['MRR bruto estimado (MXN)','estimated_gross_mrr_mxn']];
 if(fields.some(([,k])=>typeof m[k]!=='number'||!Number.isFinite(m[k])||m[k]<0)) return <p>Indicadores comerciales no disponibles.</p>;
 return <section className="space-y-4"><h2 className="text-xl font-bold">Indicadores comerciales</h2><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{fields.map(([label,k])=><article key={k} className="card tropi-metric p-5"><p>{label}</p><strong className="text-2xl">{m[k].toLocaleString('es-MX')}</strong></article>)}</div><p>Proporción de pruebas con suscripción actualmente activa: {m.trials_total?((100*m.trials_with_active_subscription/m.trials_total).toFixed(1)+'%'):'Sin datos'}.</p><p className="text-sm">MRR estimado a precio de lista con IVA; no representa cobros confirmados. La proporción no es una conversión histórica.</p></section>;
}
