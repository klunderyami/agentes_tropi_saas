import 'server-only';
import { encryptCredentials, decryptCredentials } from './crypto';
import type { MetaPage } from './meta-graph';

export function sealMetaSelection(org:string,user:string,pages:MetaPage[]) {
  return encryptCredentials(org,'meta-pending:'+user,{
    expires:String(Date.now()+600000),
    pages:JSON.stringify(pages)
  });
}

export function openMetaSelection(org:string,user:string,envelope:string):MetaPage[] {
  const payload=decryptCredentials(org,'meta-pending:'+user,envelope);
  const expires=Number(payload.expires);
  if(!Number.isFinite(expires)||expires<=Date.now()) throw new Error('META_SELECTION_EXPIRED');
  const pages:unknown=JSON.parse(payload.pages);
  if(!Array.isArray(pages)||pages.some(p=>!p||typeof p.id!=='string'||!/^\d+$/.test(p.id)||typeof p.name!=='string'||typeof p.access_token!=='string'||!p.access_token)) throw new Error('META_SELECTION_INVALID');
  return pages as MetaPage[];
}

export function publicMetaAccounts(pages:MetaPage[]) {
  return pages.map(page=>({
    id:page.id,
    name:page.name,
    instagram:page.instagram_business_account ? {
      id:page.instagram_business_account.id,
      username:page.instagram_business_account.username
    }:null
  }));
}
