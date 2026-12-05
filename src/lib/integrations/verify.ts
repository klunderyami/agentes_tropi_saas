import 'server-only';
import { verifyWhatsApp } from './whatsapp';

export const verifiableProviders=['whatsapp','facebook','instagram','make','google','n8n'] as const;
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
 if(provider==='google'){
  const clientId=process.env.GOOGLE_OAUTH_CLIENT_ID, clientSecret=process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  if(!clientId||!clientSecret||!credentials.refresh_token||!settings.account_email) throw new Error('INVALID_GOOGLE_CONFIG');
  const token=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,refresh_token:credentials.refresh_token,grant_type:'refresh_token'}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
  if(!token.ok) throw new Error('VERIFICATION_FAILED');
  const data=await token.json();
  if(typeof data.access_token!=='string') throw new Error('VERIFICATION_FAILED');
  const response=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+data.access_token},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
  if(!response.ok) throw new Error('VERIFICATION_FAILED');
  const profile=await response.json();
  if(profile.email_verified!==true||typeof profile.email!=='string'||profile.email.toLowerCase()!==settings.account_email.toLowerCase()) throw new Error('VERIFICATION_FAILED');
  return;
 }
 if(provider==='n8n'){
  const url=new URL(settings.instance_url);
  const allowed=(process.env.N8N_ALLOWED_ORIGINS??'').split(',').map(s=>s.trim());
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/'||!allowed.includes(url.origin)||!credentials.api_key) throw new Error('INVALID_N8N_CONFIG');
  const response=await fetch(new URL('/api/v1/workflows?limit=1',url),{headers:{'X-N8N-API-KEY':credentials.api_key},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
  if(!response.ok) throw new Error('VERIFICATION_FAILED');
  const data=await response.json();
  if(!Array.isArray(data.data)) throw new Error('VERIFICATION_FAILED');
  return;
 }
 throw new Error('UNSUPPORTED_VERIFICATION');
}
