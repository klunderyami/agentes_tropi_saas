import 'server-only';
import { metaOAuthConfig } from './meta-oauth';

async function graph(path: string, fields: string, token: string) {
  const {version} = metaOAuthConfig();
  const url = new URL('https://graph.facebook.com/' + version + '/' + path);
  url.searchParams.set('fields',fields);
  const response = await fetch(url,{headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
  if (!response.ok) throw new Error('META_GRAPH_FAILED');
  return response.json();
}
export async function exchangeMetaCode(code: string): Promise<string> {
  const config = metaOAuthConfig();
  if (!code || code.length > 4096) throw new Error('INVALID_CODE');
  const url = new URL('https://graph.facebook.com/'+config.version+'/oauth/access_token');
  url.search = new URLSearchParams({client_id:config.appId,client_secret:config.secret,redirect_uri:config.redirectUri,code}).toString();
  const response = await fetch(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
  if (!response.ok) throw new Error('META_EXCHANGE_FAILED');
  const result = await response.json();
  if (typeof result.access_token !== 'string' || !result.access_token) throw new Error('META_TOKEN_MISSING');
  return result.access_token;
}
export type MetaPage = {id:string;name:string;access_token:string;instagram_business_account?:{id:string;username?:string}};
export async function discoverMetaPages(token:string): Promise<{pages:MetaPage[];hasMore:boolean}> {
  const result = await graph('me/accounts','id,name,access_token,instagram_business_account{id,username}',token);
  if (!Array.isArray(result.data)) throw new Error('META_ACCOUNTS_FAILED');
  const pages = result.data.filter((page:MetaPage)=>/^\d+$/.test(page.id)&&typeof page.name==='string'&&typeof page.access_token==='string'&&page.access_token.length>0);
  return {pages,hasMore:Boolean(result.paging?.next)};
}
