-- Owner console tools: user list, and managing who is an admin (by @username or email).
create or replace function public.admin_users(_q text default null, _limit int default 50)
returns table(id uuid, display_name text, username text, school text, created_at timestamptz, last_seen timestamptz, location text, is_admin boolean, groups int, tickets int)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not is_platform_admin() then raise exception 'Admins only'; end if;
  return query
  select p.id, p.display_name, p.username, p.school, p.created_at,
    (select max(greatest(s.updated_at, s.refreshed_at at time zone 'utc', s.created_at)) from auth.sessions s where s.user_id = p.id),
    (select m.location from session_meta m where m.user_id = p.id and m.location is not null order by m.updated_at desc limit 1),
    exists(select 1 from platform_admins a where a.user_id = p.id),
    (select count(*)::int from group_members gm where gm.user_id = p.id),
    (select count(*)::int from tickets t where t.user_id = p.id and t.status = 'valid')
  from profiles p
  where _q is null or _q = '' or p.display_name ilike '%' || _q || '%' or p.username ilike '%' || ltrim(_q, '@') || '%' or p.school ilike '%' || _q || '%'
  order by p.created_at desc
  limit least(coalesce(_limit, 50), 200);
end $$;

create or replace function public.admin_list_admins()
returns table(user_id uuid, display_name text, username text, is_me boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'Admins only'; end if;
  return query select a.user_id, p.display_name, p.username, a.user_id = auth.uid()
    from platform_admins a join profiles p on p.id = a.user_id order by p.display_name;
end $$;

create or replace function public.admin_set_admin(_who text, _on boolean) returns text
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid; w text := btrim(coalesce(_who,'')); nm text;
begin
  if not is_platform_admin() then raise exception 'Admins only'; end if;
  if position('@' in w) > 1 then select id into uid from auth.users where lower(email) = lower(w);
  else select id into uid from profiles where username = lower(ltrim(w, '@')); end if;
  if uid is null then raise exception 'No account found with that username or email'; end if;
  select display_name into nm from profiles where id = uid;
  if _on then
    insert into platform_admins(user_id) values (uid) on conflict do nothing;
  else
    if (select count(*) from platform_admins) <= 1 and exists(select 1 from platform_admins where user_id = uid) then
      raise exception 'You can''t remove the last admin. Add another admin first.';
    end if;
    delete from platform_admins where user_id = uid;
  end if;
  return nm;
end $$;

revoke execute on function public.admin_users(text, int) from public, anon;
revoke execute on function public.admin_list_admins() from public, anon;
revoke execute on function public.admin_set_admin(text, boolean) from public, anon;
grant execute on function public.admin_users(text, int) to authenticated;
grant execute on function public.admin_list_admins() to authenticated;
grant execute on function public.admin_set_admin(text, boolean) to authenticated;
