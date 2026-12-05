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
  try {
    const payload=JSON.parse(body.toString('utf8'));
    if(payload?.object!=='whatsapp_business_account'||!Array.isArray(payload.entry)) return new Response('Invalid event',{status:400});
  } catch {return new Response('Invalid event',{status:400});}
  // Fail closed until durable, tenant-scoped ingestion is implemented.
  return new Response('Ingestion unavailable',{status:503,headers:{'Retry-After':'60'}});
}
