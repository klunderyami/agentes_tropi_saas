import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { metaOAuthConfig } from '@/lib/integrations/meta-oauth';
import { openMetaSelection } from '@/lib/integrations/meta-pending';
import { encryptCredentials } from '@/lib/integrations/crypto';
export const runtime='nodejs';

export async function POST(request:NextRequest) {
  let origin:string;
  try { origin=metaOAuthConfig().origin; } catch { return new NextResponse('Meta no configurado',{status:503}); }
  if(request.headers.get('origin')!==origin) return new NextResponse('Origen no autorizado',{status:403});
  let org='';
  function finish(status:string) {
    const url=new URL('/workspace',origin);
    if(org) url.searchParams.set('org',org);
    url.searchParams.set('integration',status);
    url.hash='integrations';
    const response=NextResponse.redirect(url,303);
    response.headers.set('Cache-Control','no-store');
    return response;
  }
  try {
    const form=await request.formData();
    org=String(form.get('org')??'');
    const pageId=String(form.get('meta_page')??'');
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(org)||!/^\d{5,30}$/.test(pageId)) return new NextResponse('Selección inválida',{status:400});
    const session=await createSupabaseServerClient();
    const {data:{user},error}=await session.auth.getUser();
    if(error||!user) return new NextResponse('Sesión requerida',{status:401});
    const [member,organization]=await Promise.all([
      session.from('organization_members').select('role').eq('organization_id',org).eq('user_id',user.id).maybeSingle(),
      session.from('organizations').select('status').eq('id',org).maybeSingle()
    ]);
    if(member.error||organization.error||!['owner','admin'].includes(member.data?.role??'')||organization.data?.status!=='active') return new NextResponse('Acceso no autorizado',{status:403});
    const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
    if(!url||!key) return finish('meta_failed');
    const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
    const pending=await db.from('meta_oauth_pending').select('id,ciphertext').eq('organization_id',org).eq('user_id',user.id).gt('expires_at',new Date().toISOString()).maybeSingle();
    if(pending.error||!pending.data) return finish('meta_failed');
    const page=openMetaSelection(org,user.id,pending.data.ciphertext).find(p=>p.id===pageId);
    if(!page) return finish('meta_failed');
    const ig=form.get('connect_instagram')==='yes'?page.instagram_business_account?.id:null;
    const result=await db.rpc('consume_meta_selection',{
      p_actor:user.id,p_org:org,p_pending:pending.data.id,p_expected:pending.data.ciphertext,p_page:page.id,
      p_fb:encryptCredentials(org,'facebook',{access_token:page.access_token}),
      p_ig_id:ig??null,p_ig:ig?encryptCredentials(org,'instagram',{access_token:page.access_token}):null
    });
    return finish(result.error?'meta_failed':'meta_saved');
  } catch { return finish('meta_failed'); }
}
