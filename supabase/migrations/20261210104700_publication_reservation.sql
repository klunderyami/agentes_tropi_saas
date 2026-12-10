create or replace function public.reserve_facebook_publication(p_org uuid,p_id uuid)
returns table(body text,page_id text,ciphertext text,claim_time timestamptz)
language plpgsql set search_path='' as $$
declare v_page text; v_cipher text; v_body text; v_claim timestamptz;
begin
 perform 1 from public.organizations where id=p_org and status='active' for update;
 if not found then return; end if;
 select i.settings->>'page_id',s.ciphertext into v_page,v_cipher
 from public.workspace_integrations i join private.workspace_integration_secrets s using(organization_id,provider)
 where i.organization_id=p_org and i.provider='facebook' and i.status='verified' for update of i,s;
 if not found or v_page is null or v_page !~ '^[0-9]{5,30}$' or v_cipher is null then return; end if;
 update public.social_publications p set status='sending',claimed_at=clock_timestamp()
 where p.id=p_id and p.organization_id=p_org and p.provider='facebook' and (p.status='approved' or (p.status='scheduled' and p.scheduled_at<=now()))
 returning p.body,p.claimed_at into v_body,v_claim;
 if not found then return; end if;
 return query select v_body,v_page,v_cipher,v_claim;
end; $$;
revoke all on function public.reserve_facebook_publication(uuid,uuid) from public,anon,authenticated;
grant execute on function public.reserve_facebook_publication(uuid,uuid) to service_role;

create or replace function public.finish_social_publication(p_org uuid,p_id uuid,p_claim timestamptz,p_status text,p_external_id text default null)
returns boolean language plpgsql set search_path='' as $$
begin
 if p_status is null or p_status not in ('published','failed','uncertain') then raise exception 'INVALID_OUTCOME'; end if;
 if p_status='published' and (p_external_id is null or p_external_id !~ '^[0-9]+(_[0-9]+)?$') then raise exception 'INVALID_EXTERNAL_ID'; end if;
 update public.social_publications set status=p_status,external_id=case when p_status='published' then p_external_id else null end,published_at=case when p_status='published' then now() else null end
 where id=p_id and organization_id=p_org and status='sending' and claimed_at=p_claim;
 return found;
end; $$;
revoke all on function public.finish_social_publication(uuid,uuid,timestamptz,text,text) from public,anon,authenticated;
grant execute on function public.finish_social_publication(uuid,uuid,timestamptz,text,text) to service_role;
