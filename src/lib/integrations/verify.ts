import 'server-only';
import { verifyWhatsApp } from './whatsapp';

export const verifiableProviders=['whatsapp','facebook','instagram','make'] as const;
export async function verifyIntegration(provider:string,settings:Record<string,string>,credentials:Record<string,string>){
 if(provider==='whatsapp') return verifyWhatsApp(settings,credentials);
 if(provider==='facebook'||provider==='instagram'){
  const version=process.env.META_GRAPH_API_VERSION;
  const id=provider==='facebook'?settings.page_id:settings.account_id;
  if(!version||!/^v\d+\.\d+$/.test(version)||!/^\d{5,30}$/.test(id??'')||!credentials.access_token) throw new Error('INVALID_META_CONFIG');
  const url=new URL('https://graph.facebook.com/'+version+'/'+id);
  url.searchParams.set('fields',provider==='facebook'?'id,name':'id,username');
  const response=await fetch(url,{headers:{Authorization:'Bearer '+credentials.access_token},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
  if(!response.ok) throw new Error('VERIFICATION_FAILED');
  const data=await response.json();
  if(data.id!==id||typeof data[provider==='facebook'?'name':'username']!=='string') throw new Error('VERIFICATION_FAILED');
  return;
 }
 if(provider==='make'){
  const zone=process.env.MAKE_API_ZONE;
  if(!zone||!['eu1','eu2','us1','us2'].includes(zone)||!/^\d{1,20}$/.test(settings.organization_id??'')||!credentials.api_token) throw new Error('INVALID_MAKE_CONFIG');
  const response=await fetch('https://'+zone+'.make.com/api/v2/organizations/'+settings.organization_id,{headers:{Authorization:'Token '+credentials.api_token},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
  if(!response.ok) throw new Error('VERIFICATION_FAILED');
  const data=await response.json();
  if(String(data.organization?.id)!==settings.organization_id) throw new Error('VERIFICATION_FAILED');
  return;
 }
 throw new Error('UNSUPPORTED_VERIFICATION');
}
