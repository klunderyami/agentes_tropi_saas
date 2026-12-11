import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createBillingPortal } from '@/lib/billing/stripe-portal';

export const runtime = 'nodejs';
export async function POST(request: Request) {
  if (process.env.STRIPE_BILLING_ENABLED !== 'true') return new Response('Facturación no disponible', {status:503});
  if (request.headers.get('origin') !== 'https://agentes-tropi-saas.vercel.app') return new Response(null,{status:403});
  try {
    const form = await request.formData();
    const org = form.get('organization_id');
    if (typeof org !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(org)) return new Response(null,{status:400});
    const db = await createSupabaseServerClient();
    const {data:{user},error} = await db.auth.getUser();
    if (error || !user) return new Response(null,{status:401});
    const member = await db.from('organization_members').select('role').eq('organization_id',org).eq('user_id',user.id).maybeSingle();
    if (member.error || member.data?.role !== 'owner') return new Response(null,{status:403});
    const subscription = await db.from('subscriptions').select('provider_customer_id').eq('organization_id',org).eq('provider','stripe').in('status',['active','past_due','trialing','paused','incomplete']).maybeSingle();
    if (subscription.error || !subscription.data?.provider_customer_id) return new Response(null,{status:409});
    const url = await createBillingPortal(subscription.data.provider_customer_id,randomUUID());
    return NextResponse.redirect(url,303);
  } catch {
    return new Response('No se pudo abrir el portal de facturación',{status:503});
  }
}
