import { stripeRequest } from '@/lib/billing/stripe-client';
import { stripeBillingConfig } from '@/lib/billing/stripe-config';
import { createClient } from '@supabase/supabase-js';
import { verifyStripeEvent } from '@/lib/billing/stripe-signature';
import { readEmprendedorSubscription } from '@/lib/billing/stripe-subscription';

export const runtime = 'nodejs';
export async function POST(request: Request) {
  if (process.env.STRIPE_BILLING_ENABLED !== 'true') return new Response(null,{status:503});
  let event;
  try {
    const signature = request.headers.get('stripe-signature');
    if (!signature || !request.body) return new Response(null,{status:400});
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1048576) { await reader.cancel(); return new Response(null,{status:413}); }
      chunks.push(value);
    }
    event = verifyStripeEvent(Buffer.concat(chunks),signature);
  } catch { return new Response(null,{status:400}); }
  try {
    const object = event.object as {id?: string; subscription?: string; parent?: {subscription_details?: {subscription?: string}}};
    if(event.type==='checkout.session.expired'){
      if(typeof object.id!=='string'||!/^cs_(test|live)_[A-Za-z0-9]+$/.test(object.id)) return new Response(null,{status:400});
      const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
      const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
      if(!url||!key) throw new Error('DB_UNAVAILABLE');
      const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
      const attempt=await db.from('billing_checkout_attempts').select('id,organization_id,status').eq('stripe_session_id',object.id).maybeSingle();
      if(attempt.error) throw new Error('DB_UNAVAILABLE');
      if(!attempt.data||attempt.data.status!=='open') return new Response(null,{status:200});
      const checkout=await stripeRequest('/checkout/sessions/'+object.id) as {id?:string;status?:string;mode?:string;livemode?:boolean;subscription?:string|null;metadata?:Record<string,string>};
      if(checkout.id!==object.id||checkout.status!=='expired'||checkout.mode!=='subscription'||checkout.livemode!==stripeBillingConfig().liveMode||checkout.subscription||checkout.metadata?.organization_id!==attempt.data.organization_id||checkout.metadata?.attempt_id!==attempt.data.id) throw new Error('EXPIRATION_MISMATCH');
      const expired=await db.from('billing_checkout_attempts').update({status:'expired'}).eq('id',attempt.data.id).eq('status','open').is('subscription_id',null);
      if(expired.error) throw new Error('EXPIRATION_FAILED');
      return new Response(null,{status:200});
    }
    let id: string | undefined;
    if (['customer.subscription.created','customer.subscription.updated','customer.subscription.deleted'].includes(event.type)) id = object.id;
    else if (['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type)) id = object.subscription;
    else if (['invoice.paid','invoice.payment_failed'].includes(event.type)) id = object.parent?.subscription_details?.subscription;
    else return new Response(null,{status:200});
    if (!id) return new Response(null,{status:event.type.startsWith('invoice.')?200:422});
    const observedAt = new Date().toISOString();
    const sub = await readEmprendedorSubscription(id);
    if(!sub) return new Response(null,{status:200});
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error('DB_UNAVAILABLE');
    const db = createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
    const attempt = await db.from('billing_checkout_attempts').select('stripe_session_id,status,subscription_id').eq('id',sub.attemptId).eq('organization_id',sub.organizationId).maybeSingle();
    if (attempt.error || !attempt.data || (!['open','completed'].includes(attempt.data.status) && !(attempt.data.status==='expired' && attempt.data.subscription_id===sub.subscriptionId && ['canceled','incomplete_expired'].includes(sub.status)))) throw new Error('CHECKOUT_NOT_BOUND');
    const sessionId = attempt.data.stripe_session_id;
    if (typeof sessionId !== 'string' || !/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) throw new Error('CHECKOUT_NOT_BOUND');
    if (attempt.data.subscription_id && attempt.data.subscription_id !== sub.subscriptionId) throw new Error('CHECKOUT_NOT_BOUND');
    const checkout = await stripeRequest('/checkout/sessions/'+sessionId) as {
      id?:string; mode?:string; status?:string; livemode?:boolean; subscription?:string; customer?:string;
      client_reference_id?:string; metadata?:Record<string,string>;
    };
    if (checkout.id!==sessionId || checkout.mode!=='subscription' || checkout.status!=='complete'
      || checkout.livemode!==stripeBillingConfig().liveMode || checkout.subscription!==sub.subscriptionId
      || checkout.customer!==sub.customerId || checkout.client_reference_id!==sub.organizationId
      || checkout.metadata?.organization_id!==sub.organizationId || checkout.metadata?.attempt_id!==sub.attemptId)
      throw new Error('CHECKOUT_BINDING_MISMATCH');
    const {error} = await db.rpc('reconcile_emprendedor_subscription',{
      p_event:event.id,p_org:sub.organizationId,p_attempt:sub.attemptId,
      p_subscription:sub.subscriptionId,p_customer:sub.customerId,
      p_status:sub.status,p_eligible:sub.eligible,p_start:sub.periodStart,
      p_end:sub.periodEnd,p_cancel:sub.cancelAtPeriodEnd,p_observed_at:observedAt
    });
    if (error) throw new Error('RECONCILIATION_FAILED');
    if (['invoice.paid','invoice.payment_failed'].includes(event.type) && typeof object.id==='string' && /^in_[A-Za-z0-9]+$/.test(object.id)) {
      const notice=event.type==='invoice.paid'?'renewed':'payment_failed';
      if ((notice==='renewed' && sub.eligible) || (notice==='payment_failed' && ['past_due','incomplete'].includes(sub.status))) {
        const queued=await db.from('billing_notification_outbox').upsert({
          organization_id:sub.organizationId,notice,
          dedupe_key:'stripe:'+object.id+':'+notice
        },{onConflict:'dedupe_key',ignoreDuplicates:true});
        if(queued.error) throw new Error('NOTIFICATION_QUEUE_FAILED');
      }
    }
    return new Response(null,{status:200});
  } catch { return new Response(null,{status:503}); }
}
