'use server';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function managePublication(form:FormData) {
  const org=String(form.get('org')??'');
  if(!uuid.test(org)) throw new Error('INVALID_ORGANIZATION');
  const session=await createSupabaseServerClient();
  const {data:{user},error}=await session.auth.getUser();
  if(error||!user) redirect('/login');
  let status='error';
  try {
    const action=String(form.get('operation')??'');
    const id=String(form.get('id')??'');
    const provider=String(form.get('provider')??'');
    const body=String(form.get('body')??'').trim();
    const schedule=String(form.get('schedule')??'').trim();
    if(!['create','approve','cancel'].includes(action)) throw new Error('INVALID_ACTION');
    if(action!=='create'&&!uuid.test(id)) throw new Error('INVALID_ID');
    if(action==='create'&&(!['facebook','instagram'].includes(provider)||!body||body.length>10000)) throw new Error('INVALID_CONTENT');
    if(schedule&&(action!=='approve'||!/(Z|[+-]\d{2}:\d{2})$/.test(schedule)||!Number.isFinite(Date.parse(schedule))||Date.parse(schedule)<=Date.now())) throw new Error('INVALID_SCHEDULE');
    const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
    if(!url||!key) throw new Error('NOT_CONFIGURED');
    const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
    const result=await db.rpc('manage_social_publication',{p_actor:user.id,p_org:org,p_id:action==='create'?null:id,p_action:action,p_provider:action==='create'?provider:null,p_body:action==='create'?body:null,p_schedule:schedule?new Date(schedule).toISOString():null});
    if(result.error) throw new Error('PUBLICATION_FAILED');
    status='saved';
  } catch { status='error'; }
  revalidatePath('/workspace');
  redirect('/workspace?org='+org+'&section=publications&publication='+status+'#publications');
}

export async function sendApprovedPublication(form:FormData) {
 const org=String(form.get('org')??''),id=String(form.get('id')??'');
 if(!uuid.test(org)||!uuid.test(id)) throw new Error('INVALID_REQUEST');
 const session=await createSupabaseServerClient();
 const {data:{user},error}=await session.auth.getUser();
 if(error||!user) redirect('/login');
 let status='error';
 try {
  if(form.get('confirm')!=='yes') throw new Error('CONFIRMATION_REQUIRED');
  const [member,organization]=await Promise.all([
   session.from('organization_members').select('role').eq('organization_id',org).eq('user_id',user.id).maybeSingle(),
   session.from('organizations').select('status').eq('id',org).maybeSingle()
  ]);
  if(member.error||organization.error||!['owner','admin'].includes(member.data?.role??'')||organization.data?.status!=='active') throw new Error('FORBIDDEN');
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!url||!key) throw new Error('NOT_CONFIGURED');
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const publication=await db.from('social_publications').select('id').eq('organization_id',org).eq('id',id).eq('provider','facebook').eq('status','approved').maybeSingle();
  if(publication.error||!publication.data) throw new Error('NOT_APPROVED');
  const {executeFacebookPublication}=await import('@/lib/integrations/publication-executor');
  status=await executeFacebookPublication(org,id);
 } catch { status='error'; }
 revalidatePath('/workspace');
 redirect('/workspace?org='+org+'&section=publications&publication='+encodeURIComponent(status)+'#publications');
}
