import { timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { executeFacebookPublication } from '@/lib/integrations/publication-executor';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;

export async function GET(request:Request) {
 const secret=process.env.CRON_SECRET;
 if(!secret) return new Response('Unavailable',{status:503});
 const expected=Buffer.from('Bearer '+secret), actual=Buffer.from(request.headers.get('authorization')??'');
 if(actual.length!==expected.length||!timingSafeEqual(actual,expected)) return new Response('Unauthorized',{status:401});
 if(process.env.FACEBOOK_PUBLISH_ENABLED!=='true'||process.env.PUBLICATION_CRON_ENABLED!=='true') return Response.json({status:'disabled'});
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key) return new Response('Unavailable',{status:503});
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 // A stale reservation may have reached Meta. Never return it to the send queue.
 const cutoff=new Date(Date.now()-15*60*1000).toISOString();
 const recovery=await db.from('social_publications').update({status:'uncertain'}).eq('status','sending').lt('claimed_at',cutoff).select('id');
 if(recovery.error) return new Response('Recovery unavailable',{status:503});
 const {data,error}=await db.from('social_publications').select('id,organization_id').eq('provider','facebook').eq('status','scheduled').lte('scheduled_at',new Date().toISOString()).order('scheduled_at').limit(3);
 if(error) return new Response('Unavailable',{status:503});
 const outcomes:Record<string,number>={};
 for(const row of data??[]) {
  let status:string;
  try { status=await executeFacebookPublication(row.organization_id,row.id); }
  catch { status='execution_error'; }
  outcomes[status]=(outcomes[status]??0)+1;
 }
 return Response.json({status:'completed',recovered:recovery.data?.length??0,outcomes},{headers:{'Cache-Control':'no-store'}});
}
