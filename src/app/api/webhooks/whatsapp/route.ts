import { createClient } from '@supabase/supabase-js';
import { parseWhatsAppWebhook } from '@/lib/integrations/whatsapp-webhook';
import { validMetaChallenge, validMetaSignature } from '@/lib/integrations/meta-signature';

export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function GET(request:Request){
  const params=new URL(request.url).searchParams;
  const challenge=params.get('hub.challenge');
  if(!challenge||!/^\d{1,128}$/.test(challenge)||!validMetaChallenge(params.get('hub.mode'),params.get('hub.verify_token'))) return new Response('Forbidden',{status:403});
  return new Response(challenge,{headers:{'Content-Type':'text/plain','Cache-Control':'no-store'}});
}

export async function POST(request:Request){
  const max=1024*1024;
  if(Number(request.headers.get('content-length')??0)>max) return new Response('Too large',{status:413});
  const reader=request.body?.getReader();
  if(!reader) return new Response('Invalid body',{status:400});
  const chunks:Uint8Array[]=[];
  let size=0;
  try {
    while(true){
      const {done,value}=await reader.read();
      if(done) break;
      size+=value.byteLength;
      if(size>max){await reader.cancel();return new Response('Too large',{status:413});}
      chunks.push(value);
    }
  } catch {return new Response('Invalid body',{status:400});}
  const body=Buffer.concat(chunks);
  if(!validMetaSignature(body,request.headers.get('x-hub-signature-256'))) return new Response('Forbidden',{status:403});
  let incoming;
  try {
    incoming=parseWhatsAppWebhook(JSON.parse(body.toString('utf8')));
  } catch {
    return new Response('Invalid event',{status:400});
  }
  if(incoming.length===0) return new Response('EVENT_RECEIVED',{status:200});
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!url||!secret) return new Response('Ingestion unavailable',{status:503,headers:{'Retry-After':'60'}});
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  for(const message of incoming) {
    const {data,error}=await db.rpc('ingest_whatsapp_message',{
      p_phone_number_id:message.phoneNumberId,
      p_message_id:message.messageId,
      p_sender_wa_id:message.senderWaId,
      p_message_type:message.messageType,
      p_body:message.textBody,
      p_timestamp:message.timestamp
    });
    if(error||(data!=='inserted'&&data!=='duplicate'))
      return new Response('Ingestion unavailable',{status:503,headers:{'Retry-After':'60'}});
  }
  return new Response('EVENT_RECEIVED',{status:200});
}
