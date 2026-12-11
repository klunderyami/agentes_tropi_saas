create or replace function public.reserve_instagram_publication(p_org uuid,p_id uuid)
returns table(body text,account_id text,ciphertext text,claim_time timestamptz,media_path text)
language plpgsql security invoker set search_path='' as $$
declare v_account text; v_cipher text; v_body text; v_claim timestamptz; v_media text;
begin
 perform 1 from public.organizations where id=p_org and status='active' for update;
 if not found then return; end if;
 select i.settings->>'account_id',s.ciphertext into v_account,v_cipher
 from public.workspace_integrations i join private.workspace_integration_secrets s using(organization_id,provider)
 where i.organization_id=p_org and i.provider='instagram' and i.status='verified' for update of i,s;
 if not found or v_account is null or v_account !~ '^[0-9]{5,30}$' or v_cipher is null then return; end if;
 update public.social_publications p set status='sending',claimed_at=clock_timestamp()
 where p.id=p_id and p.organization_id=p_org and p.provider='instagram'
 and (p.status='approved' or (p.status='scheduled' and p.scheduled_at<=now()))
 and p.approved_by is not null and p.approved_at is not null
 and char_length(p.body)<=2200 and p.instagram_container_id is null
 and p.media_path ~ ('^'||p_org::text||'/[0-9a-f-]{36}\.jpg$')
 returning p.body,p.claimed_at,p.media_path into v_body,v_claim,v_media;
 if not found then return; end if;
 return query select v_body,v_account,v_cipher,v_claim,v_media;
end; $$;
revoke all on function public.reserve_instagram_publication(uuid,uuid) from public,anon,authenticated;
grant execute on function public.reserve_instagram_publication(uuid,uuid) to service_role;
