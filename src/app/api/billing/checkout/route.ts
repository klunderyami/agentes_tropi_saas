import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createEmprendedorCheckout } from '@/lib/billing/stripe-checkout';
import { stripeBillingConfig } from '@/lib/billing/stripe-config';
import { stripeRequest, verifyEmprendedorPrice } from '@/lib/billing/stripe-client';

export const runtime = 'nodejs';
export async function POST(request: Request) {
  if (process.env.STRIPE_BILLING_ENABLED !== 'true') return new Response('Facturación no disponible',{status:503});
  if (request.headers.get('origin') !== 'https://agentes-tropi-saas.vercel.app') return new Response(null,{status:403});
  try {
    const form = await request.formData();
    const org = form.get('organization_id');
    if (typeof org !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(org)) return new Response(null,{status:400});
    const session = await createSupabaseServerClient();
    const {data:{user},error} = await session.auth.getUser();
    if (error || !user) return new Response(null,{status:401});
    const membership = await session.from('organization_members').select('role').eq('organization_id',org).eq('user_id',user.id).maybeSingle();
    if (membership.error || membership.data?.role !== 'owner') return new Response(null,{status:403});
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return new Response(null,{status:503});
    await verifyEmprendedorPrice();
    const db = createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
    const active = await db.from('organizations').select('id').eq('id',org).eq('status','active').maybeSingle();
    if(active.error || !active.data) return new Response(null,{status:403});
    const existing = await db.from('billing_checkout_attempts').select('id,status,stripe_session_id').eq('organization_id',org).in('status',['reserved','open','completed']).maybeSingle();
    if(existing.error) throw new Error('CHECKOUT_LOOKUP_FAILED');
    if(existing.data?.status==='open'){
      const attempt=existing.data;
      const id=attempt.stripe_session_id;
      if(typeof id!=='string'||!/^cs_(test|live)_[A-Za-z0-9]+$/.test(id)) throw new Error('INVALID_SESSION');
      const checkout=await stripeRequest('/checkout/sessions/'+id) as {id?:string;status?:string;mode?:string;livemode?:boolean;url?:string;subscription?:string|null;client_reference_id?:string;metadata?:Record<string,string>};
      if(checkout.id!==id||checkout.mode!=='subscription'||checkout.livemode!==stripeBillingConfig().liveMode||checkout.client_reference_id!==org||checkout.metadata?.organization_id!==org||checkout.metadata?.attempt_id!==attempt.id) throw new Error('SESSION_MISMATCH');
      if(checkout.status==='open'&&checkout.url){
        const resume=new URL(checkout.url);
        if(resume.origin!=='https://checkout.stripe.com'||resume.username||resume.password) throw new Error('INVALID_CHECKOUT_URL');
        return NextResponse.redirect(resume.href,303);
      }
      if(checkout.status==='complete') return NextResponse.redirect('https://agentes-tropi-saas.vercel.app/workspace?section=plans&org='+org,303);
      if(checkout.status!=='expired'||checkout.subscription) throw new Error('SESSION_NOT_RECOVERABLE');
      const released=await db.from('billing_checkout_attempts').update({status:'expired'}).eq('id',attempt.id).eq('organization_id',org).eq('status','open').is('subscription_id',null).select('id').maybeSingle();
      if(released.error||!released.data) return new Response('La contratación cambió de estado. Vuelve al panel.',{status:409});
    } else if(existing.data) {
      return new Response('Existe una contratación en procesamiento. Contacta con soporte si no se actualiza.',{status:409});
    }
    const reservation = await db.rpc('reserve_emprendedor_checkout',{p_org:org,p_actor:user.id});
    if (reservation.error || typeof reservation.data !== 'string') return new Response('No se pudo reservar la contratación',{status:409});
    const checkout = await createEmprendedorCheckout(org,reservation.data);
    const saved = await db.from('billing_checkout_attempts').update({status:'open',stripe_session_id:checkout.id}).eq('id',reservation.data).eq('organization_id',org).eq('status','reserved').select('id').single();
    if (saved.error || !saved.data) throw new Error('CHECKOUT_PERSISTENCE_FAILED');
    return NextResponse.redirect(checkout.url,303);
  } catch {
    // Never release an ambiguous reservation automatically: Stripe may have created a session.
    return new Response('No se pudo iniciar la contratación. Contacta con soporte antes de reintentar.',{status:503});
  }
}
