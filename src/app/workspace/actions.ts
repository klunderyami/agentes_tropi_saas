'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export async function createOrganization(formData: FormData) {
  const name = String(formData.get('name') ?? '').trim();
  if (name.length < 2 || name.length > 120) redirect('/workspace?error=invalid-name');
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  // The existing RPC enforces a single owner workspace and creates the owner membership.
  const { data, error } = await supabase.rpc('create_organization', { org_name: name });
  if (error || typeof data !== 'string') redirect('/workspace?error=organization');
  revalidatePath('/workspace');
  redirect('/workspace?org=' + encodeURIComponent(data));
}

export async function saveBusinessProfile(formData: FormData) {
  const organizationId = String(formData.get('organization_id') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(organizationId)) redirect('/workspace?error=invalid-org');
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: membership, error: memberError } = await supabase
    .from('organization_members').select('role')
    .eq('organization_id', organizationId).eq('user_id', user.id).maybeSingle();
  if (memberError || !membership || !['owner', 'admin'].includes(membership.role)) {
    redirect('/workspace?error=forbidden');
  }
  const businessName = String(formData.get('business_name') ?? '').trim();
  if (businessName.length < 2 || businessName.length > 120) redirect('/workspace?org=' + organizationId + '&error=invalid-name');
  const industry = String(formData.get('industry') ?? '').trim().slice(0, 120);
  const description = String(formData.get('description') ?? '').trim().slice(0, 2000);
  const websiteUrl = String(formData.get('website_url') ?? '').trim().slice(0, 500);
  if (websiteUrl) {
    try {
      const url = new URL(websiteUrl);
      if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Invalid protocol');
    } catch {
      redirect('/workspace?org=' + organizationId + '&error=website');
    }
  }
  const { error } = await supabase.from('business_profiles')
    .update({ business_name: businessName, industry, description, website_url: websiteUrl || null })
    .eq('organization_id', organizationId);
  if (error) redirect('/workspace?org=' + organizationId + '&error=save');
  revalidatePath('/workspace');
  redirect('/workspace?org=' + organizationId + '&saved=1');
}
