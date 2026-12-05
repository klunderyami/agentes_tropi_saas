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
  const { data: updated, error } = await supabase.from('business_profiles')
    .update({ business_name: businessName, industry, description, website_url: websiteUrl || null })
    .eq('organization_id', organizationId)
    .select('organization_id').maybeSingle();
  // RLS can silently update zero rows for suspended organizations.
  if (error || !updated) redirect('/workspace?org=' + organizationId + '&error=save');
  revalidatePath('/workspace');
  redirect('/workspace?org=' + organizationId + '&saved=1');
}

async function requireUserAndOrg(formData: FormData) {
  const organizationId = String(formData.get('organization_id') ?? '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(organizationId)) {
    redirect('/workspace?error=invalid-org');
  }
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  return { supabase, organizationId };
}

export async function addOrganizationMember(formData: FormData) {
  const { supabase, organizationId } = await requireUserAndOrg(formData);
  const email = String(formData.get('email') ?? '').trim().toLowerCase();
  const role = String(formData.get('role') ?? '');
  if (email.length < 5 || !email.includes('@') || !['admin','worker'].includes(role)) {
    redirect('/workspace?org=' + organizationId + '&error=invalid-member');
  }
  // Existing RPC validates actor role, target membership and user existence.
  const { error } = await supabase.rpc('add_organization_member', {
    target_organization_id: organizationId, member_email: email, member_role: role,
  });
  if (error) redirect('/workspace?org=' + organizationId + '&error=add-member');
  revalidatePath('/workspace');
  redirect('/workspace?org=' + organizationId + '&members=updated');
}

export async function updateOrganizationMemberRole(formData: FormData) {
  const { supabase, organizationId } = await requireUserAndOrg(formData);
  const memberId = String(formData.get('user_id') ?? '');
  const role = String(formData.get('role') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(memberId) || !['admin','worker'].includes(role)) {
    redirect('/workspace?org=' + organizationId + '&error=invalid-member');
  }
  const { error } = await supabase.rpc('update_organization_member_role', {
    target_organization_id: organizationId, member_user_id: memberId, new_role: role,
  });
  if (error) redirect('/workspace?org=' + organizationId + '&error=member-role');
  revalidatePath('/workspace');
  redirect('/workspace?org=' + organizationId + '&members=updated');
}

export async function removeOrganizationMember(formData: FormData) {
  const { supabase, organizationId } = await requireUserAndOrg(formData);
  const memberId = String(formData.get('user_id') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(memberId)) {
    redirect('/workspace?org=' + organizationId + '&error=invalid-member');
  }
  const { error } = await supabase.rpc('remove_organization_member', {
    target_organization_id: organizationId, member_user_id: memberId,
  });
  if (error) redirect('/workspace?org=' + organizationId + '&error=remove-member');
  revalidatePath('/workspace');
  redirect('/workspace?org=' + organizationId + '&members=updated');
}

export async function inviteOrganizationMember(formData: FormData) {
  const { supabase, organizationId } = await requireUserAndOrg(formData);
  const email = String(formData.get('email') ?? '').trim().toLowerCase();
  const role = String(formData.get('role') ?? '');
  if (email.length < 5 || email.length > 320 || !email.includes('@') || !['admin','worker'].includes(role)) {
    redirect('/workspace?org=' + organizationId + '&error=invalid-member');
  }
  // The RPC verifies active organization, actor role and the requested invitation role.
  const { error } = await supabase.rpc('invite_organization_member', {
    target_organization_id: organizationId, invite_email: email, invite_role: role,
  });
  if (error) redirect('/workspace?org=' + organizationId + '&error=invite-member');
  revalidatePath('/workspace');
  redirect('/workspace?org=' + organizationId + '&members=invited');
}

export async function revokeOrganizationInvitation(formData: FormData) {
  const { supabase, organizationId } = await requireUserAndOrg(formData);
  const id = String(formData.get('invitation_id') ?? '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    redirect('/workspace?org=' + organizationId + '&error=invalid-member');
  }
  const { error } = await supabase.rpc('revoke_organization_invitation', { target_invitation_id: id });
  if (error) redirect('/workspace?org=' + organizationId + '&error=revoke-invite');
  revalidatePath('/workspace');
  redirect('/workspace?org=' + organizationId + '&members=updated');
}

export async function acceptOrganizationInvitation(formData: FormData) {
  const id = String(formData.get('invitation_id') ?? '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    redirect('/workspace?error=invalid-invite');
  }
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: organizationId, error } = await supabase.rpc('accept_organization_invitation', {
    target_invitation_id: id,
  });
  if (error || typeof organizationId !== 'string') redirect('/workspace?error=accept-invite');
  revalidatePath('/workspace');
  redirect('/workspace?org=' + encodeURIComponent(organizationId) + '&members=joined');
}
