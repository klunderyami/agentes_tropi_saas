import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { decryptCredentials } from './crypto';
import { publishFacebookText } from './facebook-publish';

export async function executeFacebookPublication(org:string,id:string) {
 if(process.env.FACEBOOK_PUBLISH_ENABLED!=='true') return 'disabled';
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key) throw new Error('NOT_CONFIGURED');
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const publication=await db.from('social_publications').select('id,body,provider,status').eq('organization_id',org).eq('id',id).maybeSingle();
 if(publication.error||!publication.data||publication.data.provider!=='facebook') return 'unavailable';
 const connection=await db.from('workspace_integrations').select('settings,status').eq('organization_id',org).eq('provider','facebook').maybeSingle();
 if(connection.error||connection.data?.status!=='verified') return 'unverified';
 // Credential retrieval and claim must be bound to the same integration revision.
 // Until the transactional credential reservation RPC exists, fail closed.
 return 'reservation_required';
}
