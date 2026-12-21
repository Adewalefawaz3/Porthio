-- Porthio update: COMMUNITIES (Telegram/Discord style).
-- A community is its own space (name, description, rules, members, admins) with several ROOMS.
-- A room is a normal group whose community_id is set. Groups without a community stay standalone chats.
-- Room access:  open    = any community member can enter (auto_join rooms are added on joining)
--               private = members must be added or request access; hidden from people who aren't in it.

create table if not exists public.communities (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 80),
  description text check (description is null or char_length(description) <= 1000),
  rules text check (rules is null or char_length(rules) <= 2000),
  avatar_path text check (avatar_path is null or char_length(avatar_path) <= 200),
  category text check (category is null or category in ('campus','department','hostel','club','faith','business','tech','sports','entertainment','other')),
  visibility text not null default 'public' check (visibility in ('public','private')),
  join_mode text not null default 'auto' check (join_mode in ('auto','approval')),
  joining_paused boolean not null default false,
  invite_code text not null unique,
  owner_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists communities_owner_idx on public.communities(owner_id);
create index if not exists communities_public_idx on public.communities(visibility, created_at desc) where deleted_at is null;

create table if not exists public.community_members (
  community_id uuid not null references public.communities(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','member')),
  joined_at timestamptz not null default now(),
  primary key (community_id, user_id)
);
create index if not exists community_members_user_idx on public.community_members(user_id);

create table if not exists public.community_requests (
  community_id uuid not null references public.communities(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (community_id, user_id)
);
create index if not exists community_requests_user_idx on public.community_requests(user_id);

create table if not exists public.community_bans (
  community_id uuid not null references public.communities(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  banned_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (community_id, user_id)
);
create index if not exists community_bans_user_idx on public.community_bans(user_id);
create index if not exists community_bans_by_idx on public.community_bans(banned_by);

alter table public.groups add column if not exists community_id uuid references public.communities(id) on delete cascade;
alter table public.groups add column if not exists room_access text not null default 'open' check (room_access in ('open','private'));
alter table public.groups add column if not exists auto_join boolean not null default false;
alter table public.groups add column if not exists position int not null default 0;
create index if not exists groups_community_idx on public.groups(community_id, position) where deleted_at is null;

alter table public.communities enable row level security;
alter table public.community_members enable row level security;
alter table public.community_requests enable row level security;
alter table public.community_bans enable row level security;
revoke insert, update, delete, truncate, references, trigger on public.communities, public.community_members, public.community_requests, public.community_bans from anon, authenticated;

-- helpers
create or replace function public.is_community_member(_c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from community_members m join communities c on c.id = m.community_id
    where m.community_id = _c and m.user_id = auth.uid() and c.deleted_at is null)
$$;
create or replace function public.is_community_admin(_c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from community_members m join communities c on c.id = m.community_id
    where m.community_id = _c and m.user_id = auth.uid() and m.role in ('owner','admin') and c.deleted_at is null)
$$;

create policy communities_read on public.communities for select to authenticated
  using (deleted_at is null and (visibility = 'public' or public.is_community_member(id) or public.is_platform_admin()));
create policy community_members_read on public.community_members for select to authenticated
  using (public.is_community_member(community_id));
create policy community_requests_read on public.community_requests for select to authenticated
  using (user_id = (select auth.uid()) or public.is_community_admin(community_id));
create policy community_bans_read on public.community_bans for select to authenticated
  using (public.is_community_admin(community_id));

-- room membership role for a community member (community owner/admin are admins of every room)
create or replace function public.room_role_for(_c uuid, _user uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when role in ('owner','admin') then 'admin' else 'member' end from community_members where community_id = _c and user_id = _user
$$;

-- CREATE ---------------------------------------------------------------------
create or replace function public.create_room(_community uuid, _name text, _access text default 'open', _posting text default 'everyone', _auto_join boolean default false, _description text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); cm communities; gid uuid; c text; pos int;
begin
  select * into cm from communities where id = _community and deleted_at is null;
  if not found then raise exception 'Community not found'; end if;
  if not is_community_admin(_community) then raise exception 'Only community admins can add rooms'; end if;
  if _access not in ('open','private') or _posting not in ('everyone','admins') then raise exception 'Invalid room settings'; end if;
  if char_length(btrim(coalesce(_name,''))) < 2 then raise exception 'Give the room a name'; end if;
  if (select count(*) from groups where community_id = _community and deleted_at is null) >= 50 then raise exception 'A community can have up to 50 rooms'; end if;
  loop c := gen_code(8); exit when not exists(select 1 from groups where invite_code = c); end loop;
  select coalesce(max(position), -1) + 1 into pos from groups where community_id = _community;
  insert into groups(name, description, owner_id, join_mode, invite_code, community_id, room_access, posting, auto_join, position, joining_paused)
  values (btrim(_name), nullif(btrim(coalesce(_description,'')),''), cm.owner_id, 'approval', c, _community, _access, _posting,
          _access = 'open' and coalesce(_auto_join,false), pos, _access = 'open')
  returning id into gid;
  -- community admins run every room
  insert into group_members(group_id, user_id, role)
    select gid, m.user_id, case when m.user_id = cm.owner_id then 'owner' else 'admin' end
    from community_members m where m.community_id = _community and m.role in ('owner','admin')
  on conflict do nothing;
  if _access = 'open' and coalesce(_auto_join,false) then
    insert into group_members(group_id, user_id, role)
      select gid, m.user_id, 'member' from community_members m where m.community_id = _community on conflict do nothing;
  end if;
  return gid;
end $$;

create or replace function public.create_community(_name text, _description text default null, _category text default null,
  _visibility text default 'public', _join_mode text default 'auto', _rooms text[] default array['General','Announcements'], _rules text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); cid uuid; c text; r text; i int := 0;
begin
  if over_limit('create_community', 5, interval '1 day') then raise exception 'You have created many communities today. Try again tomorrow.'; end if;
  if char_length(btrim(coalesce(_name,''))) < 2 then raise exception 'Give the community a name'; end if;
  if _visibility not in ('public','private') or _join_mode not in ('auto','approval') then raise exception 'Invalid settings'; end if;
  loop c := gen_code(8); exit when not exists(select 1 from communities where invite_code = c); end loop;
  insert into communities(name, description, rules, category, visibility, join_mode, invite_code, owner_id)
  values (btrim(_name), nullif(btrim(coalesce(_description,'')),''), nullif(btrim(coalesce(_rules,'')),''), nullif(_category,''), _visibility, _join_mode, c, uid)
  returning id into cid;
  insert into community_members(community_id, user_id, role) values (cid, uid, 'owner');
  foreach r in array coalesce(_rooms, array['General']) loop
    continue when btrim(coalesce(r,'')) = '';
    perform create_room(cid, left(btrim(r), 80), 'open', case when lower(btrim(r)) = 'announcements' then 'admins' else 'everyone' end,
      lower(btrim(r)) in ('general','announcements'),
      case lower(btrim(r)) when 'general' then 'Chat with everyone in the community.' when 'announcements' then 'Official updates from the admins.' else null end);
    i := i + 1;
    exit when i >= 12;
  end loop;
  return cid;
end $$;

-- READ -----------------------------------------------------------------------
-- Rooms I can see: open rooms for members (and public previews), private rooms only if I'm in them or I'm an admin.
create or replace function public.community_detail(_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare cm communities; my_role text; is_admin_ boolean; out jsonb;
begin
  select * into cm from communities where id = _id and deleted_at is null;
  if not found then return null; end if;
  select role into my_role from community_members where community_id = _id and user_id = auth.uid();
  if cm.visibility = 'private' and my_role is null and not is_platform_admin() then return null; end if;
  is_admin_ := my_role in ('owner','admin');
  select jsonb_build_object(
    'community', jsonb_build_object('id', cm.id, 'name', cm.name, 'description', cm.description, 'rules', cm.rules, 'avatar_path', cm.avatar_path,
       'category', cm.category, 'visibility', cm.visibility, 'join_mode', cm.join_mode, 'joining_paused', cm.joining_paused, 'owner_id', cm.owner_id,
       'created_at', cm.created_at, 'invite_code', case when is_admin_ then cm.invite_code end),
    'member_count', (select count(*) from community_members where community_id = _id),
    'my_role', my_role,
    'has_request', exists(select 1 from community_requests where community_id = _id and user_id = auth.uid()),
    'pending_requests', case when is_admin_ then (select count(*) from community_requests where community_id = _id) else 0 end,
    'rooms', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'description', g.description, 'room_access', g.room_access,
        'posting', g.posting, 'auto_join', g.auto_join, 'avatar_path', g.avatar_path,
        'member_count', (select count(*) from group_members x where x.group_id = g.id),
        'is_member', exists(select 1 from group_members x where x.group_id = g.id and x.user_id = auth.uid()),
        'has_request', exists(select 1 from join_requests x where x.group_id = g.id and x.user_id = auth.uid()),
        'unread', (select count(*) from (select 1 from messages mm join group_members gm on gm.group_id = mm.group_id and gm.user_id = auth.uid()
                    where mm.group_id = g.id and mm.id > gm.last_read_id and mm.deleted_at is null and mm.user_id <> auth.uid() limit 100) u)
      ) order by g.position, g.created_at)
      from groups g where g.community_id = _id and g.deleted_at is null
        and (g.room_access = 'open' or is_admin_ or exists(select 1 from group_members x where x.group_id = g.id and x.user_id = auth.uid()))), '[]'::jsonb)
  ) into out;
  return out;
end $$;

-- Invite preview by code (works for private communities too, but shows no rooms or members).
create or replace function public.community_preview(_code text)
returns table(id uuid, name text, description text, rules text, avatar_path text, category text, member_count int, join_mode text, joining_paused boolean, visibility text, is_member boolean, has_request boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.name, c.description, c.rules, c.avatar_path, c.category,
    (select count(*)::int from community_members m where m.community_id = c.id),
    c.join_mode, c.joining_paused, c.visibility,
    exists(select 1 from community_members m where m.community_id = c.id and m.user_id = auth.uid()),
    exists(select 1 from community_requests r where r.community_id = c.id and r.user_id = auth.uid())
  from communities c where c.invite_code = upper(btrim(_code)) and c.deleted_at is null
$$;

create or replace function public.explore_communities(_q text default null, _category text default null, _limit int default 60)
returns table(id uuid, name text, description text, avatar_path text, category text, member_count int, room_count int,
  join_mode text, joining_paused boolean, is_member boolean, has_request boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.name, c.description, c.avatar_path, c.category,
    (select count(*)::int from community_members m where m.community_id = c.id),
    (select count(*)::int from groups g where g.community_id = c.id and g.deleted_at is null and g.room_access = 'open'),
    c.join_mode, c.joining_paused,
    exists(select 1 from community_members m where m.community_id = c.id and m.user_id = auth.uid()),
    exists(select 1 from community_requests r where r.community_id = c.id and r.user_id = auth.uid())
  from communities c
  where c.visibility = 'public' and c.deleted_at is null
    and (_q is null or _q = '' or c.name ilike '%' || _q || '%' or c.description ilike '%' || _q || '%')
    and (_category is null or _category = '' or c.category = _category)
  order by (select count(*) from community_members m where m.community_id = c.id) desc, c.created_at desc
  limit least(coalesce(_limit, 60), 100)
$$;

create or replace function public.my_communities()
returns table(id uuid, name text, avatar_path text, role text, unread int, pending_requests int)
language sql stable security definer set search_path = public as $$
  select c.id, c.name, c.avatar_path, m.role,
    (select count(*)::int from (select 1 from messages mm join groups g on g.id = mm.group_id and g.community_id = c.id and g.deleted_at is null
        join group_members gm on gm.group_id = mm.group_id and gm.user_id = auth.uid()
        where mm.id > gm.last_read_id and mm.deleted_at is null and mm.user_id <> auth.uid() limit 100) u),
    case when m.role in ('owner','admin') then (select count(*)::int from community_requests r where r.community_id = c.id) else 0 end
  from community_members m join communities c on c.id = m.community_id and c.deleted_at is null
  where m.user_id = auth.uid()
  order by c.name
$$;

create or replace function public.community_members_list(_id uuid)
returns table(user_id uuid, display_name text, school text, role text, joined_at timestamptz, avatar_path text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_community_member(_id) then raise exception 'Join the community to see its members'; end if;
  return query select m.user_id, p.display_name, p.school, m.role, m.joined_at, p.avatar_path
    from community_members m join profiles p on p.id = m.user_id where m.community_id = _id
    order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end, lower(p.display_name) limit 1000;
end $$;

create or replace function public.community_requests_list(_id uuid)
returns table(user_id uuid, display_name text, school text, created_at timestamptz, avatar_path text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_community_admin(_id) then raise exception 'Only community admins can see requests'; end if;
  return query select r.user_id, p.display_name, p.school, r.created_at, p.avatar_path
    from community_requests r join profiles p on p.id = r.user_id where r.community_id = _id order by r.created_at;
end $$;

-- JOIN / LEAVE ---------------------------------------------------------------
create or replace function public.add_community_member(_c uuid, _user uuid, _role text default 'member') returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into community_members(community_id, user_id, role) values (_c, _user, _role) on conflict do nothing;
  delete from community_requests where community_id = _c and user_id = _user;
  insert into group_members(group_id, user_id, role)
    select g.id, _user, 'member' from groups g where g.community_id = _c and g.deleted_at is null and g.auto_join
  on conflict do nothing;
end $$;

create or replace function public.join_community(_id uuid default null, _code text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); cm communities;
begin
  if _code is not null and btrim(_code) <> '' then
    select * into cm from communities where invite_code = upper(btrim(_code)) and deleted_at is null;
  else
    select * into cm from communities where id = _id and deleted_at is null and visibility = 'public';
  end if;
  if not found then
    if over_limit('join_fail', 20, interval '10 minutes') then raise exception 'Too many wrong codes. Wait 10 minutes.'; end if;
    raise exception 'This community is not available. Ask for a new invite link.';
  end if;
  if exists(select 1 from community_members where community_id = cm.id and user_id = uid) then return jsonb_build_object('status','member','community_id',cm.id); end if;
  if exists(select 1 from community_bans where community_id = cm.id and user_id = uid) then raise exception 'You cannot join this community.'; end if;
  if cm.joining_paused then raise exception 'This community has paused new joins.'; end if;
  if cm.join_mode = 'auto' then
    perform add_community_member(cm.id, uid);
    return jsonb_build_object('status','member','community_id',cm.id);
  end if;
  insert into community_requests(community_id, user_id) values (cm.id, uid) on conflict do nothing;
  return jsonb_build_object('status','requested','community_id',cm.id);
end $$;

create or replace function public.decide_community_request(_id uuid, _user uuid, _approve boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_user();
  if not is_community_admin(_id) then raise exception 'Only community admins can do that'; end if;
  if not exists(select 1 from community_requests where community_id = _id and user_id = _user) then raise exception 'Request not found'; end if;
  if _approve then perform add_community_member(_id, _user); else delete from community_requests where community_id = _id and user_id = _user; end if;
end $$;

-- Enter an open room (adds you to it), or ask for access to a private room.
create or replace function public.open_room(_group uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); g groups;
begin
  select * into g from groups where id = _group and deleted_at is null and community_id is not null;
  if not found then raise exception 'Room not found'; end if;
  if exists(select 1 from group_members where group_id = g.id and user_id = uid) then return jsonb_build_object('status','member','group_id',g.id); end if;
  if not exists(select 1 from community_members where community_id = g.community_id and user_id = uid) then raise exception 'Join the community first'; end if;
  if exists(select 1 from group_bans where group_id = g.id and user_id = uid) then raise exception 'You cannot join this room.'; end if;
  if g.room_access = 'open' then
    insert into group_members(group_id, user_id, role) values (g.id, uid, room_role_for(g.community_id, uid)) on conflict do nothing;
    return jsonb_build_object('status','member','group_id',g.id);
  end if;
  insert into join_requests(group_id, user_id) values (g.id, uid) on conflict do nothing;
  return jsonb_build_object('status','requested','group_id',g.id);
end $$;

create or replace function public.leave_community(_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); r text;
begin
  select role into r from community_members where community_id = _id and user_id = uid;
  if r is null then return; end if;
  if r = 'owner' then raise exception 'Make another member the owner first, or delete the community'; end if;
  delete from group_members gm using groups g where g.id = gm.group_id and g.community_id = _id and gm.user_id = uid and gm.role <> 'owner';
  delete from community_members where community_id = _id and user_id = uid;
end $$;

-- MANAGE ---------------------------------------------------------------------
create or replace function public.update_community(_id uuid, _name text default null, _description text default null, _rules text default null,
  _category text default null, _visibility text default null, _join_mode text default null, _joining_paused boolean default null,
  _avatar_path text default null, _clear_avatar boolean default false) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_user();
  if not is_community_admin(_id) then raise exception 'Only community admins can change settings'; end if;
  if _name is not null and char_length(btrim(_name)) < 2 then raise exception 'Name is too short'; end if;
  if _avatar_path is not null and path_uuid(_avatar_path) is distinct from _id then raise exception 'Invalid photo'; end if;
  update communities set
    name = coalesce(nullif(btrim(_name),''), name),
    description = case when _description is null then description else nullif(btrim(_description),'') end,
    rules = case when _rules is null then rules else nullif(btrim(_rules),'') end,
    category = case when _category is null then category when _category = '' then null else _category end,
    visibility = coalesce(_visibility, visibility),
    join_mode = coalesce(_join_mode, join_mode),
    joining_paused = coalesce(_joining_paused, joining_paused),
    avatar_path = case when _clear_avatar then null else coalesce(_avatar_path, avatar_path) end
  where id = _id;
end $$;

create or replace function public.update_room(_group uuid, _name text default null, _description text default null, _access text default null,
  _posting text default null, _auto_join boolean default null, _position int default null) returns void
language plpgsql security definer set search_path = public as $$
declare g groups;
begin
  perform require_user();
  select * into g from groups where id = _group and deleted_at is null and community_id is not null;
  if not found then raise exception 'Room not found'; end if;
  if not is_community_admin(g.community_id) then raise exception 'Only community admins can change rooms'; end if;
  update groups set
    name = coalesce(nullif(btrim(_name),''), name),
    description = case when _description is null then description else nullif(btrim(_description),'') end,
    room_access = coalesce(_access, room_access),
    joining_paused = coalesce(_access, room_access) = 'open',
    posting = coalesce(_posting, posting),
    auto_join = case when coalesce(_access, room_access) = 'private' then false else coalesce(_auto_join, auto_join) end,
    position = coalesce(_position, position)
  where id = _group;
end $$;

create or replace function public.delete_room(_group uuid) returns void
language plpgsql security definer set search_path = public as $$
declare g groups;
begin
  perform require_user();
  select * into g from groups where id = _group and deleted_at is null and community_id is not null;
  if not found then raise exception 'Room not found'; end if;
  if not is_community_admin(g.community_id) then raise exception 'Only community admins can delete rooms'; end if;
  update groups set deleted_at = now() where id = _group;
end $$;

create or replace function public.set_community_role(_id uuid, _user uuid, _role text) returns void
language plpgsql security definer set search_path = public as $$
declare mine text; theirs text;
begin
  perform require_user();
  select role into mine from community_members where community_id = _id and user_id = auth.uid();
  if mine is distinct from 'owner' then raise exception 'Only the owner can change admins'; end if;
  if _role not in ('admin','member') then raise exception 'Invalid role'; end if;
  select role into theirs from community_members where community_id = _id and user_id = _user;
  if theirs is null then raise exception 'Member not found'; end if;
  if theirs = 'owner' then raise exception 'Use transfer ownership instead'; end if;
  update community_members set role = _role where community_id = _id and user_id = _user;
  if _role = 'admin' then
    insert into group_members(group_id, user_id, role) select g.id, _user, 'admin' from groups g where g.community_id = _id and g.deleted_at is null
    on conflict (group_id, user_id) do update set role = 'admin' where group_members.role <> 'owner';
  else
    update group_members gm set role = 'member' from groups g where g.id = gm.group_id and g.community_id = _id and gm.user_id = _user and gm.role = 'admin';
  end if;
end $$;

create or replace function public.transfer_community(_id uuid, _user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_user();
  if not exists(select 1 from community_members where community_id = _id and user_id = auth.uid() and role = 'owner') then raise exception 'Only the owner can do that'; end if;
  if _user = auth.uid() or not exists(select 1 from community_members where community_id = _id and user_id = _user) then raise exception 'Pick another member'; end if;
  update community_members set role = 'admin' where community_id = _id and user_id = auth.uid();
  update community_members set role = 'owner' where community_id = _id and user_id = _user;
  update communities set owner_id = _user where id = _id;
  update groups set owner_id = _user where community_id = _id;
  update group_members gm set role = 'admin' from groups g where g.id = gm.group_id and g.community_id = _id and gm.user_id = auth.uid() and gm.role = 'owner';
  insert into group_members(group_id, user_id, role) select g.id, _user, 'owner' from groups g where g.community_id = _id and g.deleted_at is null
  on conflict (group_id, user_id) do update set role = 'owner';
end $$;

create or replace function public.remove_community_member(_id uuid, _user uuid, _ban boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare mine text; theirs text;
begin
  perform require_user();
  select role into mine from community_members where community_id = _id and user_id = auth.uid();
  if mine is null or mine = 'member' then raise exception 'Only community admins can do that'; end if;
  if _user = auth.uid() then raise exception 'Use Leave community instead'; end if;
  select role into theirs from community_members where community_id = _id and user_id = _user;
  if theirs = 'owner' then raise exception 'The owner cannot be removed'; end if;
  if theirs = 'admin' and mine <> 'owner' then raise exception 'Only the owner can remove an admin'; end if;
  delete from group_members gm using groups g where g.id = gm.group_id and g.community_id = _id and gm.user_id = _user;
  delete from join_requests jr using groups g where g.id = jr.group_id and g.community_id = _id and jr.user_id = _user;
  delete from community_members where community_id = _id and user_id = _user;
  delete from community_requests where community_id = _id and user_id = _user;
  if _ban then insert into community_bans(community_id, user_id, banned_by) values (_id, _user, auth.uid()) on conflict do nothing; end if;
end $$;

create or replace function public.unban_community_member(_id uuid, _user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_user();
  if not is_community_admin(_id) then raise exception 'Only community admins can do that'; end if;
  delete from community_bans where community_id = _id and user_id = _user;
end $$;

create or replace function public.rotate_community_invite(_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  perform require_user();
  if not is_community_admin(_id) then raise exception 'Only community admins can reset the link'; end if;
  loop c := gen_code(8); exit when not exists(select 1 from communities where invite_code = c); end loop;
  update communities set invite_code = c where id = _id;
  return c;
end $$;

create or replace function public.delete_community(_id uuid, _confirm_name text) returns void
language plpgsql security definer set search_path = public as $$
declare cm communities;
begin
  perform require_user();
  select * into cm from communities where id = _id and deleted_at is null;
  if not found then raise exception 'Community not found'; end if;
  if cm.owner_id <> auth.uid() and not is_platform_admin() then raise exception 'Only the owner can delete this community'; end if;
  if btrim(coalesce(_confirm_name,'')) <> cm.name then raise exception 'The name you typed does not match'; end if;
  update communities set deleted_at = now() where id = _id;
  update groups set deleted_at = now() where community_id = _id and deleted_at is null;
end $$;

-- Room invite links only work for people already in the community.
create or replace function public.join_group(_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); g groups;
begin
  select * into g from groups where invite_code = upper(btrim(coalesce(_code,''))) and deleted_at is null;
  if not found then
    if over_limit('join_fail', 20, interval '10 minutes') then raise exception 'Too many wrong codes. Wait 10 minutes.'; end if;
    raise exception 'That link or code is not valid. Ask for a new one.';
  end if;
  if exists(select 1 from group_members where group_id = g.id and user_id = uid) then
    return jsonb_build_object('status','member','group_id',g.id);
  end if;
  if g.community_id is not null then
    if not exists(select 1 from community_members where community_id = g.community_id and user_id = uid) then
      raise exception 'This room is part of a community. Join the community first.'; end if;
    return open_room(g.id);
  end if;
  if exists(select 1 from group_bans where group_id = g.id and user_id = uid) then raise exception 'You cannot join this group.'; end if;
  if g.joining_paused then raise exception 'This group is not accepting new members right now.'; end if;
  if g.join_mode = 'auto' then
    insert into group_members(group_id, user_id, role) values (g.id, uid, 'member') on conflict do nothing;
    delete from join_requests where group_id = g.id and user_id = uid;
    return jsonb_build_object('status','member','group_id',g.id);
  end if;
  insert into join_requests(group_id, user_id) values (g.id, uid) on conflict do nothing;
  return jsonb_build_object('status','requested','group_id',g.id);
end $$;

-- Chats list: show which community a room belongs to.
drop function if exists public.my_groups();
create function public.my_groups()
returns table(id uuid, name text, description text, role text, member_count int, unread int, pending_requests int,
  last_body text, last_kind text, last_at timestamptz, last_sender text, created_at timestamptz, avatar_path text,
  community_id uuid, community_name text)
language sql stable security definer set search_path = public as $$
  select g.id, g.name, g.description, m.role,
    (select count(*)::int from group_members x where x.group_id = g.id),
    (select count(*)::int from (select 1 from messages mm where mm.group_id = g.id and mm.id > m.last_read_id
        and mm.deleted_at is null and mm.user_id <> m.user_id limit 100) u),
    case when m.role in ('owner','admin') then (select count(*)::int from join_requests r where r.group_id = g.id) else 0 end,
    lm.body, lm.kind, lm.created_at, lp.display_name, g.created_at, coalesce(g.avatar_path, c.avatar_path),
    g.community_id, c.name
  from group_members m
  join groups g on g.id = m.group_id and g.deleted_at is null
  left join communities c on c.id = g.community_id
  left join lateral (select mm.body, mm.kind, mm.created_at, mm.user_id from messages mm
     where mm.group_id = g.id and mm.deleted_at is null order by mm.id desc limit 1) lm on true
  left join profiles lp on lp.id = lm.user_id
  where m.user_id = auth.uid() and (c.id is null or c.deleted_at is null)
  order by coalesce(lm.created_at, g.created_at) desc
$$;

-- Community photos go in the "avatars" bucket under "<community id>/...".
create policy "avatars: community admin upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and public.is_community_admin(public.path_uuid(name)));

-- PERMISSIONS ----------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'public.is_community_member(uuid)','public.is_community_admin(uuid)','public.create_room(uuid, text, text, text, boolean, text)',
    'public.create_community(text, text, text, text, text, text[], text)','public.community_detail(uuid)','public.my_communities()',
    'public.community_members_list(uuid)','public.community_requests_list(uuid)','public.join_community(uuid, text)',
    'public.decide_community_request(uuid, uuid, boolean)','public.open_room(uuid)','public.leave_community(uuid)',
    'public.update_community(uuid, text, text, text, text, text, text, boolean, text, boolean)',
    'public.update_room(uuid, text, text, text, text, boolean, int)','public.delete_room(uuid)','public.set_community_role(uuid, uuid, text)',
    'public.transfer_community(uuid, uuid)','public.remove_community_member(uuid, uuid, boolean)','public.unban_community_member(uuid, uuid)',
    'public.rotate_community_invite(uuid)','public.delete_community(uuid, text)','public.join_group(text)','public.my_groups()'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke execute on function public.add_community_member(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.room_role_for(uuid, uuid) from public, anon, authenticated;
grant execute on function public.community_preview(text) to anon, authenticated;
grant execute on function public.explore_communities(text, text, int) to anon, authenticated;
grant execute on function public.community_detail(uuid) to anon, authenticated;
grant execute on function public.is_community_member(uuid) to anon;
