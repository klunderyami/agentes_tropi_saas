'use server';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function uploadPublicationMedia(form:FormData) {
 const org=String(form.get('org')??''),id=String(form.get('id')??'');
 if(!uuid.test(org)||!uuid.test(id)) throw new Error('INVALID_REQUEST');
 const session=await createSupabaseServerClient();
 const {data:{user},error}=await session.auth.getUser();
 if(error||!user) redirect('/login');
 let feedback='error';
 try {
  const [member,organization]=await Promise.all([
   session.from('organization_members').select('role').eq('organization_id',org).eq('user_id',user.id).maybeSingle(),
   session.from('organizations').select('status').eq('id',org).maybeSingle()
  ]);
  if(member.error||organization.error||!['owner','admin'].includes(member.data?.role??'')||organization.data?.status!=='active') throw new Error('FORBIDDEN');
  const file=form.get('image');
  if(!(file instanceof File)||file.type!=='image/jpeg'||file.size<4||file.size>5*1024*1024) throw new Error('INVALID_IMAGE');
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(bytes[0]!==255||bytes[1]!==216||bytes[2]!==255||bytes[bytes.length-2]!==255||bytes[bytes.length-1]!==217) throw new Error('INVALID_JPEG');
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!url||!key) throw new Error('NOT_CONFIGURED');
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const draft=await db.from('social_publications').select('id').eq('organization_id',org).eq('id',id).eq('provider','instagram').eq('status','draft').is('media_path',null).maybeSingle();
  if(draft.error||!draft.data) throw new Error('DRAFT_UNAVAILABLE');
  const path=org.toLowerCase()+'/'+randomUUID()+'.jpg';
  const bucket=db.storage.from('publication-media');
  const uploaded=await bucket.upload(path,bytes,{contentType:'image/jpeg',upsert:false});
  if(uploaded.error) throw new Error('UPLOAD_FAILED');
  const attached=await db.from('social_publications').update({media_path:path}).eq('organization_id',org).eq('id',id).eq('provider','instagram').eq('status','draft').is('media_path',null).select('id').maybeSingle();
  if(attached.error||!attached.data) {
   // On an ambiguous database error retain the object for later reconciliation.
   if(!attached.error) await bucket.remove([path]);
   throw new Error('ATTACH_FAILED');
  }
  feedback='media_saved';
 } catch { feedback='error'; }
 revalidatePath('/workspace');
 redirect('/workspace?org='+org+'&publication='+feedback+'#publications');
}
