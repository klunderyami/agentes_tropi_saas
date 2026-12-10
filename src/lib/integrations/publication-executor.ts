import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { decryptCredentials } from './crypto';
import { publishFacebookText } from './facebook-publish';

export async function executeFacebookPublication(org:string,id:string) {
 if(process.env.FACEBOOK_PUBLISH_ENABLED!=='true') return 'disabled';
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key) throw new Error('NOT_CONFIGURED');
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const reservation=await db.rpc('reserve_facebook_publication',{p_org:org,p_id:id}).maybeSingle();
 if(reservation.error) throw new Error('RESERVATION_FAILED');
 if(!reservation.data) return 'unavailable';
 const row=reservation.data as {body:string;page_id:string;ciphertext:string;claim_time:string};
 let status='failed',externalId:string|null=null;
 try {
  const credentials=decryptCredentials(org,'facebook',row.ciphertext);
  if(!credentials.access_token) throw new Error('MISSING_TOKEN');
  // Once an external request is attempted, any error is treated as ambiguous.
  status='uncertain';
  externalId=await publishFacebookText(row.page_id,credentials.access_token,row.body);
  status='published';
 } catch { /* Never automatically retry an ambiguous external request. */ }
 const result=await db.rpc('finish_social_publication',{p_org:org,p_id:id,p_claim:row.claim_time,p_status:status,p_external_id:externalId});
 if(result.error||result.data!==true) throw new Error('OUTCOME_NOT_RECORDED');
 return status;
}
