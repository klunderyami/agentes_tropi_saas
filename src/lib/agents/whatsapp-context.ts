import 'server-only';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const whatsappDraftAgents=['agt_neg_wt','agt_neg_ca','agt_eng_co','agt_soc_md'] as const;
export function supportsWhatsAppDraft(agent:string){
  return whatsappDraftAgents.some(key=>key===agent);
}
export async function loadWhatsAppContext(org:string,agent:string,conversation:string){
  if(!supportsWhatsAppDraft(agent)||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(conversation)) throw new Error('INVALID_CONVERSATION');
  const db=await createSupabaseServerClient();
  const {data:{user}}=await db.auth.getUser();
  if(!user) throw new Error('AUTH_REQUIRED');
  const [membership,organization,selected]=await Promise.all([
    db.from('organization_members').select('role').eq('organization_id',org).eq('user_id',user.id).maybeSingle(),
    db.from('organizations').select('status').eq('id',org).maybeSingle(),
    db.from('whatsapp_conversations').select('id').eq('organization_id',org).eq('id',conversation).maybeSingle()
  ]);
  if(membership.error||organization.error||selected.error||!membership.data||organization.data?.status!=='active'||!selected.data) throw new Error('CONVERSATION_FORBIDDEN');
  const messages=await db.from('whatsapp_inbound_messages').select('text_body,received_at').eq('organization_id',org).eq('conversation_id',conversation).eq('message_type','text').order('received_at',{ascending:false}).limit(8);
  if(messages.error||!messages.data?.length) throw new Error('CONVERSATION_EMPTY');
  return {conversationId:conversation,messages:messages.data.slice().reverse().map(m=>({text:String(m.text_body??'').slice(0,1000),receivedAt:m.received_at}))};
}
