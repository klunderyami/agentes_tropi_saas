import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { trialAccess } from './trial-policy';

type State = 'trial'|'paid'|'blocked'|'pilot'|'unavailable';
const result = (state:State,remainingDays=0,remainingRuns=0,manageSubscription=false)=>({state,remainingDays,remainingRuns,manageSubscription});
export async function workspaceBillingAccess(org:string) {
 const session=await createSupabaseServerClient();
 const {data:{user},error}=await session.auth.getUser();
 if(error||!user) return result('unavailable');
 const member=await session.from('organization_members').select('role').eq('organization_id',org).eq('user_id',user.id).maybeSingle();
 if(member.error||!member.data) return result('unavailable');
 if(org==='c09c41e8-0cbf-4c18-9736-fa33d2e20a9d'&&Date.now()<Date.parse('2027-01-09T17:45:46Z')) return result('pilot');
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
 const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key) return result('unavailable');
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const subscriptions=await db.from('subscriptions').select('status,plan_key,current_period_start,current_period_end,provider,provider_customer_id').eq('organization_id',org);
 if(subscriptions.error) return result('unavailable');
 const now=Date.now();
 const active=(subscriptions.data??[]).filter(s=>s.status==='active'&&Date.parse(s.current_period_start)<=now&&Date.parse(s.current_period_end)>now);
 if(active.length>1) return result('unavailable');
 if(active.length===1){
 const s=active[0];
 if(s.plan_key!=='basico') return result('unavailable');
 const runs=await db.from('agent_runs').select('id',{count:'exact',head:true}).eq('organization_id',org).gte('created_at',s.current_period_start).lt('created_at',s.current_period_end);
 if(runs.error||runs.count===null) return result('unavailable');
 return result('paid',Math.ceil((Date.parse(s.current_period_end)-now)/86400000),Math.max(0,300-runs.count));
 }
 if(subscriptions.data?.length) {
 const manageable=subscriptions.data.filter(s=>s.provider==='stripe'&&['active','past_due','trialing','paused','incomplete'].includes(s.status)&&s.provider_customer_id);
 if(manageable.length>1) return result('unavailable');
 return result('blocked',0,0,manageable.length===1);
 }
 const trial=await db.from('billing_trials').select('starts_at,ends_at,used_runs').eq('organization_id',org).maybeSingle();
 if(trial.error) return result('unavailable');
 const t=trialAccess(trial.data?{startsAt:trial.data.starts_at,endsAt:trial.data.ends_at,usedRuns:trial.data.used_runs}:null,now);
 return result(t.allowed?'trial':'blocked',t.remainingDays,t.remainingRuns);
}
// Display only; all execution and payment authorization must remain server-enforced.
