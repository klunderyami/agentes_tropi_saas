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
    // Discovery only: do not persist or expose credentials until explicit account selection is implemented.
    return finish(pages.length ? 'meta_discovered' : 'meta_no_accounts');
  } catch { return finish('meta_failed'); }
}
