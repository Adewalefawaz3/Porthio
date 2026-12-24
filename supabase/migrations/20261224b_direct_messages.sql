-- Private (one-to-one) chats. A private chat is a group with is_direct = true and exactly two
-- members, both plain members (nobody is admin). dm_key = the two user ids sorted, so each pair
-- has one chat. Invite links never work for it (joining_paused) and it never shows in Explore.
alter table public.groups add column if not exists is_direct boolean not null default false;
alter table public.groups add column if not exists dm_key text unique;
-- who may start a private chat with me: everyone, only people who share a group with me, or nobody
alter table public.profiles add column if not exists dm_policy text not null default 'everyone'
  check (dm_policy in ('everyone','shared','nobody'));
grant update (dm_policy) on public.profiles to authenticated;

create or replace function public.open_dm(_user uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); other profiles; k text; gid uuid; c text;
begin
  if _user = uid then raise exception 'That''s you'; end if;
  select * into other from profiles where id = _user and deleted_at is null;
  if not found then raise exception 'We couldn''t find that person'; end if;
  k := least(uid::text, _user::text) || ':' || greatest(uid::text, _user::text);
  select id into gid from groups where dm_key = k;
  if found then
    update groups set deleted_at = null where id = gid and deleted_at is not null;
    insert into group_members(group_id, user_id, role) values (gid, uid, 'member') on conflict do nothing;
    return gid;
  end if;
  if other.dm_policy = 'nobody' then raise exception '% isn''t taking private messages', split_part(other.display_name, ' ', 1); end if;
  if other.dm_policy = 'shared' and not exists (
      select 1 from group_members a join group_members b on a.group_id = b.group_id
      join groups g on g.id = a.group_id and g.deleted_at is null and not g.is_direct
      where a.user_id = uid and b.user_id = _user) then
    raise exception '% only takes private messages from people in their groups', split_part(other.display_name, ' ', 1);
  end if;
  if over_limit('dm', 30, interval '1 hour') then raise exception 'You have started a lot of private chats. Wait a bit.'; end if;
  loop c := gen_code(8); exit when not exists (select 1 from groups where invite_code = c); end loop;
  insert into groups(name, owner_id, join_mode, joining_paused, invite_code, is_direct, dm_key)
    values ('Private chat', uid, 'approval', true, c, true, k) returning id into gid;
  insert into group_members(group_id, user_id, role) values (gid, uid, 'member'), (gid, _user, 'member');
  return gid;
end $$;
revoke execute on function public.open_dm(uuid) from public, anon;
grant execute on function public.open_dm(uuid) to authenticated;

-- the other person in a private chat, for the chat header
create or replace function public.dm_peer(_group uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'display_name', p.display_name, 'username', p.username, 'avatar_path', p.avatar_path)
  from groups g join group_members m on m.group_id = g.id and m.user_id <> auth.uid()
  join profiles p on p.id = m.user_id
  where g.id = _group and g.is_direct and public.is_member(g.id)
  limit 1;
$$;
revoke execute on function public.dm_peer(uuid) from public, anon;
grant execute on function public.dm_peer(uuid) to authenticated;

-- people search for "New private chat" (by name or @username), signed-in only
create or replace function public.find_people(_q text) returns table(id uuid, display_name text, username text, avatar_path text, school text)
language sql stable security definer set search_path = public as $$
  select p.id, p.display_name, p.username, p.avatar_path, p.school from profiles p
  where auth.uid() is not null and p.deleted_at is null and p.id <> auth.uid() and p.username is not null
    and char_length(btrim(coalesce(_q, ''))) >= 2
    and (p.username ilike ltrim(btrim(_q), '@') || '%' or p.display_name ilike '%' || btrim(_q) || '%')
  order by (p.username ilike ltrim(btrim(_q), '@') || '%') desc, p.display_name
  limit 12;
$$;
revoke execute on function public.find_people(text) from public, anon;
grant execute on function public.find_people(text) to authenticated;

-- chat list: private chats show the other person's name and photo
drop function if exists public.my_groups();
create function public.my_groups()
 returns table(id uuid, name text, description text, role text, member_count integer, unread integer, pending_requests integer,
   last_body text, last_kind text, last_at timestamptz, last_sender text, created_at timestamptz, avatar_path text,
   community_id uuid, community_name text, is_direct boolean, peer_id uuid, peer_username text)
 language sql stable security definer set search_path to 'public'
as $function$
  select g.id, coalesce(pp.display_name, g.name), g.description, m.role,
    (select count(*)::int from group_members x where x.group_id = g.id),
    (select count(*)::int from (select 1 from messages mm where mm.group_id = g.id and mm.id > m.last_read_id
        and mm.deleted_at is null and mm.user_id <> m.user_id limit 100) u),
    case when m.role in ('owner','admin') then (select count(*)::int from join_requests r where r.group_id = g.id) else 0 end,
    lm.body, lm.kind, lm.created_at, case when g.is_direct then null else lp.display_name end, g.created_at,
    case when g.is_direct then pp.avatar_path else coalesce(g.avatar_path, c.avatar_path) end,
    g.community_id, c.name, g.is_direct, pp.id, pp.username
  from group_members m
  join groups g on g.id = m.group_id and g.deleted_at is null
  left join communities c on c.id = g.community_id
  left join lateral (select p.id, p.display_name, p.avatar_path, p.username from group_members o join profiles p on p.id = o.user_id
     where g.is_direct and o.group_id = g.id and o.user_id <> m.user_id limit 1) pp on true
  left join lateral (select mm.body, mm.kind, mm.created_at, mm.user_id from messages mm
     where mm.group_id = g.id and mm.deleted_at is null order by mm.id desc limit 1) lm on true
  left join profiles lp on lp.id = lm.user_id
  where m.user_id = auth.uid() and (c.id is null or c.deleted_at is null)
    and (not g.is_direct or lm.created_at is not null or g.owner_id = auth.uid())
  order by coalesce(lm.created_at, g.created_at) desc
$function$;
revoke execute on function public.my_groups() from public, anon;
grant execute on function public.my_groups() to authenticated;
