import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { openMetaSelection, publicMetaAccounts } from './meta-pending';

export async function loadMetaChoices(org: string) {
  const session = await createSupabaseServerClient();
  const {data:{user},error} = await session.auth.getUser();
  if (error || !user) return [];
  const [member,organization] = await Promise.all([
    session.from('organization_members').select('role').eq('organization_id',org).eq('user_id',user.id).maybeSingle(),
    session.from('organizations').select('status').eq('id',org).maybeSingle()
  ]);
  if(member.error || organization.error || !['owner','admin'].includes(member.data?.role ?? '') || organization.data?.status !== 'active') return [];
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return [];
  const db = createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const pending = await db.from('meta_oauth_pending').select('ciphertext').eq('organization_id',org).eq('user_id',user.id).gt('expires_at',new Date().toISOString()).maybeSingle();
  if(pending.error || !pending.data) return [];
  try { return publicMetaAccounts(openMetaSelection(org,user.id,pending.data.ciphertext)); }
  catch { return []; }
}
