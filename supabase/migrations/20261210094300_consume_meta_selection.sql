create or replace function public.consume_meta_selection(p_actor uuid,p_org uuid,p_pending uuid,p_expected text,p_page text,p_fb text,p_ig_id text,p_ig text)
returns void language plpgsql set search_path='' as $$
begin
 perform 1 from public.organizations where id=p_org and status='active' for update;
 if not found or not exists(select 1 from public.organization_members where organization_id=p_org and user_id=p_actor and role in ('owner','admin')) then raise exception 'FORBIDDEN'; end if;
 delete from public.meta_oauth_pending where id=p_pending and organization_id=p_org and user_id=p_actor and ciphertext=p_expected and expires_at>now();
 if not found then raise exception 'SELECTION_EXPIRED'; end if;
 if p_page is null or p_page !~ '^[0-9]{5,30}$' or p_fb is null then raise exception 'INVALID_PAGE'; end if;
 perform public.save_workspace_integration(p_actor,p_org,'facebook',jsonb_build_object('page_id',p_page),p_fb);
 if p_ig_id is not null then
  if p_ig_id !~ '^[0-9]{5,30}$' or p_ig is null then raise exception 'INVALID_INSTAGRAM'; end if;
  perform public.save_workspace_integration(p_actor,p_org,'instagram',jsonb_build_object('account_id',p_ig_id),p_ig);
 end if;
end; $$;
revoke all on function public.consume_meta_selection(uuid,uuid,uuid,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.consume_meta_selection(uuid,uuid,uuid,text,text,text,text,text) to service_role;
