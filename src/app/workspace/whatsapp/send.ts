'use server';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { decryptCredentials } from '@/lib/integrations/crypto';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';

export async function sendApprovedDraft(form:FormData){
 const org=String(form.get('org')??'').toLowerCase(), draft=String(form.get('draft')??''), conversation=String(form.get('conversation')??'');
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 if(![org,draft,conversation].every(v=>uuid.test(v))) throw new Error('INVALID_REQUEST');
 const back='/workspace/whatsapp?org='+org+'&conversation='+conversation;
 const session=await createSupabaseServerClient();
 const {data:{user},error}=await session.auth.getUser();
 if(error||!user) redirect('/login');
 const version=process.env.META_GRAPH_API_VERSION,url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(process.env.WHATSAPP_SEND_ENABLED!=='true'||!version||!/^v\d+\.\d+$/.test(version)||!url||!key) redirect(back+'&review=send_disabled');
 const selected=await session.from('whatsapp_drafts').select('id').eq('id',draft).eq('organization_id',org).eq('conversation_id',conversation).maybeSingle();
 if(selected.error||!selected.data) redirect(back+'&review=error');
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const reservation=await db.rpc('reserve_whatsapp_send',{p_actor:user.id,p_org:org,p_draft:draft});
 if(reservation.error||!reservation.data) redirect(back+'&review=send_blocked');
 let providerId:string|null=null;
 try{
  const {body,phone,recipient,ciphertext}=reservation.data as {body:string;phone:string;recipient:string;ciphertext:string};
  if(!/^\d{5,30}$/.test(phone)||!/^\d{4,30}$/.test(recipient)||!body||body.length>4096) throw new Error('INVALID_PAYLOAD');
  const credentials=decryptCredentials(org,'whatsapp',ciphertext);
  if(!credentials.access_token) throw new Error('INVALID_TOKEN');
  const response=await fetch('https://graph.facebook.com/'+version+'/'+phone+'/messages',{method:'POST',headers:{Authorization:'Bearer '+credentials.access_token,'Content-Type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',recipient_type:'individual',to:recipient,type:'text',text:{body,preview_url:false}}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)});
  if(response.ok){const result=await response.json();const id=result.messages?.[0]?.id;if(typeof id==='string'&&id.length<=255&&id.length>0)providerId=id;}
 }catch{/* Never retry an ambiguous provider outcome automatically. */}
 const state=providerId?'accepted':'uncertain';
 const saved=await db.from('whatsapp_drafts').update({send_status:state,provider_message_id:providerId,updated_at:new Date().toISOString()}).eq('id',draft).eq('organization_id',org).eq('send_status','reserved').select('id').single();
 revalidatePath('/workspace/whatsapp');
 redirect(back+'&review='+(saved.error?'send_uncertain':providerId?'send_accepted':'send_uncertain'));
}
