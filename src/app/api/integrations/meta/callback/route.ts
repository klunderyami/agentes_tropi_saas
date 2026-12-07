import { createClient } from '@supabase/supabase-js';
import { sealMetaSelection } from '@/lib/integrations/meta-pending';
import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { metaOAuthConfig, readMetaState } from '@/lib/integrations/meta-oauth';
import { exchangeMetaCode, discoverMetaPages } from '@/lib/integrations/meta-graph';

export const runtime = 'nodejs';
export async function GET(request: NextRequest) {
  let origin: string;
  try { origin = metaOAuthConfig().origin; } catch { return new NextResponse('Meta no configurado',{status:503}); }
  let org = '';
  function finish(status:string) {
    const url = new URL('/workspace',origin);
    if(org) url.searchParams.set('org',org);
    url.searchParams.set('integration',status);
    url.hash='integrations';
    const response = NextResponse.redirect(url,303);
    response.cookies.set('tropi_meta_state','',{httpOnly:true,secure:true,sameSite:'lax',path:'/api/integrations/meta/callback',maxAge:0});
    response.headers.set('Cache-Control','no-store');
    response.headers.set('Referrer-Policy','no-referrer');
    return response;
  }
  try {
    const state = request.nextUrl.searchParams.get('state') ?? '';
    if (!state || state !== request.cookies.get('tropi_meta_state')?.value) return finish('meta_invalid_state');
    const verified = readMetaState(state);
    const db = await createSupabaseServerClient();
    const {data:{user},error} = await db.auth.getUser();
    if(error || !user || user.id !== verified.user) return finish('meta_invalid_state');
    const [membership,organization] = await Promise.all([
      db.from('organization_members').select('role').eq('organization_id',verified.org).eq('user_id',user.id).maybeSingle(),
      db.from('organizations').select('status').eq('id',verified.org).maybeSingle()
    ]);
    if(membership.error || organization.error || !['owner','admin'].includes(membership.data?.role ?? '') || organization.data?.status !== 'active') return finish('meta_invalid_state');
    org = verified.org;
    if(request.nextUrl.searchParams.has('error')) return finish('meta_denied');
    const token = await exchangeMetaCode(request.nextUrl.searchParams.get('code') ?? '');
    const {pages} = await discoverMetaPages(token);
    if (!pages.length) return finish('meta_no_accounts');
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return finish('meta_failed');
    const server = createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
    const {error:cleanupError} = await server.from('meta_oauth_pending').delete().lt('expires_at',new Date().toISOString());
    if (cleanupError) return finish('meta_failed');
    const {error:saveError} = await server.from('meta_oauth_pending').upsert({
      organization_id:org,user_id:user.id,ciphertext:sealMetaSelection(org,user.id,pages),
      expires_at:new Date(Date.now()+600000).toISOString()
    },{onConflict:'organization_id,user_id'});
    if (saveError) return finish('meta_failed');
    return finish('meta_discovered');
  } catch { return finish('meta_failed'); }
}
