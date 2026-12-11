import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createEmprendedorCheckout } from '@/lib/billing/stripe-checkout';
import { verifyEmprendedorPrice } from '@/lib/billing/stripe-client';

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
