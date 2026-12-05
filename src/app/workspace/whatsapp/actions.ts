'use server';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';

export async function mutateDraft(form:FormData){
 const org=String(form.get('org')??''), conversation=String(form.get('conversation')??''), draft=String(form.get('draft')??''), operation=String(form.get('operation')??''), body=String(form.get('body')??'').trim(), revision=String(form.get('revision')??'');
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 if(!uuid.test(org)||!uuid.test(conversation)||!['create','edit','approve','reject'].includes(operation)||(operation!=='create'&&(!uuid.test(draft)||!Number.isFinite(Date.parse(revision))))||(['create','edit'].includes(operation)&&(!body||body.length>4096))) throw new Error('INVALID_REQUEST');
 const session=await createSupabaseServerClient();
 const {data:{user},error}=await session.auth.getUser();
 if(error||!user) redirect('/login');
 let status='error';
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(url&&key){
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const result=await db.rpc('mutate_whatsapp_draft',{p_actor:user.id,p_org:org,p_conversation:conversation,p_draft:draft||null,p_operation:operation,p_body:body||null,p_revision:revision||null});
  if(!result.error&&typeof result.data==='string') status='saved';
 }
 revalidatePath('/workspace/whatsapp');
 redirect('/workspace/whatsapp?org='+org+'&conversation='+conversation+'&review='+status);
}
