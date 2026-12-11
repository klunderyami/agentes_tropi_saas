import { timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { sendBillingNotice } from '@/lib/billing/notification-mail';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;

export async function GET(request:Request){
 const secret=process.env.AGENT_CRON_SECRET;
 const supplied=request.headers.get('authorization')??'';
 const expected='Bearer '+secret;
 if(!secret||secret.length<32||Buffer.byteLength(supplied)!==Buffer.byteLength(expected)||!timingSafeEqual(Buffer.from(supplied),Buffer.from(expected))) return new Response(null,{status:401});
 if(process.env.BILLING_EMAIL_ENABLED!=='true') return Response.json({enabled:false});
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
 const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key||!process.env.RESEND_API_KEY||!process.env.BILLING_EMAIL_FROM) return new Response(null,{status:503});
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const stale=await db.from('billing_notification_outbox').update({status:'uncertain'}).eq('status','sending').lt('claimed_at',new Date(Date.now()-900000).toISOString());
 if(stale.error) return new Response(null,{status:503});
 const enqueue=await db.rpc('enqueue_trial_notifications');
 if(enqueue.error) return new Response(null,{status:503});
 const claimed=await db.rpc('claim_billing_notifications');
 if(claimed.error||!Array.isArray(claimed.data)) return new Response(null,{status:503});
 let sent=0,failed=0;
 await Promise.all(claimed.data.map(async row=>{
  const settle=async(status:string,extra:Record<string,unknown>={})=>{
   const result=await db.from('billing_notification_outbox').update({status,...extra}).eq('id',row.id).eq('status','sending').eq('claimed_at',row.claimed_at).select('id').single();
   if(result.error||!result.data) throw new Error('SETTLEMENT_FAILED');
  };
  try{
   const org=await db.from('organizations').select('id').eq('id',row.organization_id).eq('status','active').maybeSingle();
   const owner=await db.from('organization_members').select('user_id').eq('organization_id',row.organization_id).eq('role','owner').maybeSingle();
   if(org.error||owner.error||!org.data||!owner.data) throw new Error('RECIPIENT_UNAVAILABLE');
   if(row.notice==='trial_expiring'||row.notice==='trial_ended'){
    const trial=await db.from('billing_trials').select('starts_at,ends_at,used_runs').eq('organization_id',row.organization_id).maybeSingle();
    const subs=await db.from('subscriptions').select('id').eq('organization_id',row.organization_id).limit(1);
    if(trial.error||subs.error) throw new Error('TRIAL_CHECK_FAILED');
    const now=Date.now();
    const t=trial.data;
    const ended=t&&(Date.parse(t.ends_at)<=now||t.used_runs>=25);
    const valid=t&&Date.parse(t.starts_at)<=now&&!subs.data?.length&&(row.notice==='trial_ended'?ended:!ended&&Date.parse(t.ends_at)<=now+172800000);
    if(!valid){await settle('failed');return;}
   }
   if(row.notice==='payment_failed'||row.notice==='renewed'){
    const subs=await db.from('subscriptions').select('status').eq('organization_id',row.organization_id).eq('provider','stripe').in('status',['active','past_due','incomplete']);
    if(subs.error) throw new Error('SUBSCRIPTION_CHECK_FAILED');
    if(subs.data?.length!==1||(row.notice==='renewed'?subs.data[0].status!=='active':!['past_due','incomplete'].includes(subs.data[0].status))){await settle('failed');return;}
   }
   const user=await db.auth.admin.getUserById(owner.data.user_id);
   if(user.error||!user.data.user?.email||!user.data.user.email_confirmed_at) throw new Error('RECIPIENT_UNVERIFIED');
   const id=await sendBillingNotice(user.data.user.email,row.notice,row.id);
   await settle('sent',{provider_id:id,sent_at:new Date().toISOString()});
   sent++;
  }catch{
   failed++;
   // Delivery may have succeeded despite a network or persistence failure.
   // Never automatically resend an ambiguous delivery.
   try{await settle('uncertain');}catch{/* stale recovery handles unresolved claims */}
  }
 }));
 return Response.json({sent,failed});
}
