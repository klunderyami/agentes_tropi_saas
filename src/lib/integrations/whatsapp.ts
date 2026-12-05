import 'server-only';

export async function verifyWhatsApp(settings: Record<string,string>, credentials: Record<string,string>) {
  const version=process.env.META_GRAPH_API_VERSION;
  const phone=settings.phone_number_id;
  const business=settings.business_account_id;
  const token=credentials.access_token;
  if(!version||!/^v[0-9]+\.[0-9]+$/.test(version)||!/^\d{5,30}$/.test(phone??'')||!/^\d{5,30}$/.test(business??'')||!token) throw new Error('WHATSAPP_NOT_CONFIGURED');
  const url=new URL('https://graph.facebook.com/'+version+'/'+business+'/phone_numbers');
  url.searchParams.set('fields','id');
  url.searchParams.set('limit','100');
  for(let page=0;page<10;page++){
    const response=await fetch(url,{headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
    if(!response.ok) throw new Error('WHATSAPP_VERIFICATION_FAILED');
    const payload=await response.json();
    if(!Array.isArray(payload.data)) throw new Error('WHATSAPP_INVALID_RESPONSE');
    if(payload.data.some((row: {id?:unknown})=>row.id===phone)) return {verified:true as const};
    const cursor=payload.paging?.cursors?.after;
    if(!payload.paging?.next||typeof cursor!=='string'||!cursor||cursor.length>2048) break;
    url.searchParams.set('after',cursor);
  }
  throw new Error('WHATSAPP_PHONE_NOT_VERIFIED');
}
