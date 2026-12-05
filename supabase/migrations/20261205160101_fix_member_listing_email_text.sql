create or replace function public.list_organization_members(target_organization_id uuid)
returns table(user_id uuid, email text, role text, joined_at timestamptz)
language plpgsql stable security definer set search_path=''
as $function$
declare
  actor_role text;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;
  select m.role into actor_role
  from public.organization_members m
  where m.organization_id = target_organization_id and m.user_id = auth.uid();
  if actor_role is null or actor_role not in ('owner','admin') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  return query
    select m.user_id, coalesce(u.email, '')::text, m.role, m.created_at
    from public.organization_members m
    left join auth.users u on u.id = m.user_id
    where m.organization_id = target_organization_id
    order by m.created_at asc;
end;
$function$;