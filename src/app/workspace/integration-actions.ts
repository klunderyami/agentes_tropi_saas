'use server';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { findIntegration } from '@/lib/integrations/catalog';
import { verifyIntegration, verifiableProviders } from '@/lib/integrations/verify';
import { encryptCredentials, decryptCredentials } from '@/lib/integrations/crypto';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';

export async function mutateIntegration(form: FormData) {
  const org=String(form.get('org')??'').toLowerCase();
  const provider=findIntegration(String(form.get('provider')??''));
  if(!provider||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(org)) throw new Error('INVALID_REQUEST');
  const session=await createSupabaseServerClient();
  const {data:{user},error}=await session.auth.getUser();
  if(error||!user) redirect('/login');
  let status='error';
  try {
    const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
    if(!url||!key) throw new Error('NOT_CONFIGURED');
    const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
    if(form.get('operation')==='verify' && verifiableProviders.some(p=>p===provider.key)){
      const {data,error}=await db.rpc('load_integration_for_verification',{p_actor:user.id,p_org:org,p_provider:provider.key}).single();
      if(error||!data) throw new Error('VERIFICATION_UNAVAILABLE');
      const row=data as {settings:Record<string,string>;ciphertext:string;revision:string};
      let verified=false;
      try {
        await verifyIntegration(provider.key,row.settings,decryptCredentials(org,provider.key,row.ciphertext));
        verified=true;
      } catch { verified=false; }
      const result=await db.rpc('finish_integration_verification',{p_actor:user.id,p_org:org,p_provider:provider.key,p_revision:row.revision,p_verified:verified});
      if(result.error||result.data!==true) throw new Error('VERIFICATION_STALE');
      status=verified?'verified':'verification_failed';
    } else if(form.get('operation')==='disconnect'){
      const {error}=await db.rpc('disconnect_workspace_integration',{p_actor:user.id,p_org:org,p_provider:provider.key});
      if(error) throw new Error('DISCONNECT_FAILED');
      status='disconnected';
    } else if(form.get('operation')==='save'){
      const settings:Record<string,string>={};
      const secrets:Record<string,string>={};
      for(const field of provider.fields){
        const value=String(form.get(field)??'').trim();
        if(!value||value.length>1000) throw new Error('INVALID_SETTINGS');
        if(field.endsWith('_url')) {const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash) throw new Error('INVALID_URL');}
        settings[field]=value;
      }
      for(const field of provider.secretFields){
        const value=String(form.get(field)??'').trim();
        if(!value||value.length>8000) throw new Error('INVALID_SECRET');
        secrets[field]=value;
      }
      const ciphertext=encryptCredentials(org,provider.key,secrets);
      const {error}=await db.rpc('save_workspace_integration',{p_actor:user.id,p_org:org,p_provider:provider.key,p_settings:settings,p_ciphertext:ciphertext});
      if(error) throw new Error('SAVE_FAILED');
      status='saved';
    }
  } catch { status='error'; }
  revalidatePath('/workspace');
  redirect('/workspace?org='+org+'&integration='+status+'#integrations');
}
