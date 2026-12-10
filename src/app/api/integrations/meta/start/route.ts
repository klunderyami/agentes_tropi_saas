import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createMetaState, metaAuthorizationUrl, metaOAuthConfig } from '@/lib/integrations/meta-oauth';

export const runtime = 'nodejs';
export async function POST(request: NextRequest) {
  try {
    const config = metaOAuthConfig();
    if (request.headers.get('origin') !== config.origin) return new NextResponse('Origen no autorizado', {status:403});
    const form = await request.formData();
    const org = String(form.get('org') ?? '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(org)) return new NextResponse('Empresa no válida',{status:400});
    const db = await createSupabaseServerClient();
    const {data:{user},error} = await db.auth.getUser();
    if (error || !user) return new NextResponse('Sesión requerida',{status:401});
    const [membership, organization] = await Promise.all([
      db.from('organization_members').select('role').eq('organization_id',org).eq('user_id',user.id).maybeSingle(),
      db.from('organizations').select('status').eq('id',org).maybeSingle()
    ]);
    if (membership.error || organization.error || !['owner','admin'].includes(membership.data?.role ?? '') || organization.data?.status !== 'active') return new NextResponse('Acceso no autorizado',{status:403});
    const state = createMetaState(org,user.id);
    const response = NextResponse.redirect(metaAuthorizationUrl(state),303);
    response.cookies.set('tropi_meta_state',state,{httpOnly:true,secure:true,sameSite:'lax',path:'/api/integrations/meta/callback',maxAge:600});
    response.headers.set('Cache-Control','no-store');
    return response;
  } catch (error) {
    const code=error instanceof Error?error.message:'';
    const known=['META_APP_ID_INVALID','META_APP_SECRET_MISSING','META_GRAPH_API_VERSION_INVALID','META_OAUTH_ORIGIN_MISSING','INVALID_META_ORIGIN'];
    const diagnostic=known.includes(code)?code:'META_START_FAILED';
    console.warn('Meta OAuth start:',diagnostic);
    return new NextResponse('Conexión Meta no disponible. Código de diagnóstico: '+diagnostic,{status:503,headers:{'Cache-Control':'no-store'}});
  }
}
