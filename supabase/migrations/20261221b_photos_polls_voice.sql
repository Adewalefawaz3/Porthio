-- Porthio update: profile & group photos, polls inside the chat, private voice rooms.

-- 1. PHOTOS ----------------------------------------------------------------
alter table public.profiles add column if not exists avatar_path text check (avatar_path is null or char_length(avatar_path) <= 200);
alter table public.groups add column if not exists avatar_path text check (avatar_path is null or char_length(avatar_path) <= 200);
grant update (avatar_path) on public.profiles to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
-- Path is "<your user id>/..." for your photo, or "<group id>/..." for a group photo (admins only).
create policy "avatars: own or group admin upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (public.path_uuid(name) = (select auth.uid()) or public.is_admin(public.path_uuid(name))));
create policy "avatars: own or group admin update" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (public.path_uuid(name) = (select auth.uid()) or public.is_admin(public.path_uuid(name))));
create policy "avatars: own or group admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (public.path_uuid(name) = (select auth.uid()) or public.is_admin(public.path_uuid(name))));

drop function if exists public.update_group(uuid, text, text, text, boolean, text, int);
create function public.update_group(_group uuid, _name text default null, _description text default null,
  _join_mode text default null, _joining_paused boolean default null, _posting text default null, _slow_mode_s int default null,
  _avatar_path text default null, _clear_avatar boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform require_user();
  if not is_admin(_group) then raise exception 'Only group admins can change settings'; end if;
  if _name is not null and char_length(btrim(_name)) < 2 then raise exception 'Name is too short'; end if;
  if _avatar_path is not null and path_uuid(_avatar_path) is distinct from _group then raise exception 'Invalid photo'; end if;
  update groups set
    name = coalesce(nullif(btrim(_name),''), name),
    description = case when _description is null then description else nullif(btrim(_description),'') end,
    join_mode = coalesce(_join_mode, join_mode),
    joining_paused = coalesce(_joining_paused, joining_paused),
    posting = coalesce(_posting, posting),
    slow_mode_s = coalesce(_slow_mode_s, slow_mode_s),
    avatar_path = case when _clear_avatar then null else coalesce(_avatar_path, avatar_path) end
  where id = _group;
end $$;

drop function if exists public.my_groups();
create function public.my_groups()
returns table(id uuid, name text, description text, role text, member_count int, unread int, pending_requests int,
  last_body text, last_kind text, last_at timestamptz, last_sender text, created_at timestamptz, avatar_path text)
language sql stable security definer set search_path = public as $$
  select g.id, g.name, g.description, m.role,
    (select count(*)::int from group_members x where x.group_id = g.id),
    (select count(*)::int from (select 1 from messages mm where mm.group_id = g.id and mm.id > m.last_read_id
        and mm.deleted_at is null and mm.user_id <> m.user_id limit 100) u),
    case when m.role in ('owner','admin') then (select count(*)::int from join_requests r where r.group_id = g.id) else 0 end,
    lm.body, lm.kind, lm.created_at, lp.display_name, g.created_at, g.avatar_path
  from group_members m
  join groups g on g.id = m.group_id and g.deleted_at is null
  left join lateral (select mm.body, mm.kind, mm.created_at, mm.user_id from messages mm
     where mm.group_id = g.id and mm.deleted_at is null order by mm.id desc limit 1) lm on true
  left join profiles lp on lp.id = lm.user_id
  where m.user_id = auth.uid()
  order by coalesce(lm.created_at, g.created_at) desc
$$;

drop function if exists public.group_members_list(uuid);
create function public.group_members_list(_group uuid)
returns table(user_id uuid, display_name text, school text, role text, joined_at timestamptz, avatar_path text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_member(_group) then raise exception 'You are not in this group'; end if;
  return query select m.user_id, p.display_name, p.school, m.role, m.joined_at, p.avatar_path
    from group_members m join profiles p on p.id = m.user_id where m.group_id = _group
    order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end, lower(p.display_name);
end $$;

drop function if exists public.group_requests(uuid);
create function public.group_requests(_group uuid) returns table(user_id uuid, display_name text, school text, created_at timestamptz, avatar_path text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin(_group) then raise exception 'Only group admins can see requests'; end if;
  return query select r.user_id, p.display_name, p.school, r.created_at, p.avatar_path
    from join_requests r join profiles p on p.id = r.user_id where r.group_id = _group order by r.created_at;
end $$;

drop function if exists public.invite_preview(text);
create function public.invite_preview(_code text)
returns table(group_id uuid, name text, description text, member_count int, join_mode text, joining_paused boolean, is_member boolean, has_request boolean, avatar_path text)
language sql stable security definer set search_path = public as $$
  select g.id, g.name, g.description,
    (select count(*)::int from group_members m where m.group_id = g.id),
    g.join_mode, g.joining_paused,
    exists(select 1 from group_members m where m.group_id = g.id and m.user_id = auth.uid()),
    exists(select 1 from join_requests r where r.group_id = g.id and r.user_id = auth.uid()),
    g.avatar_path
  from groups g where g.invite_code = upper(btrim(_code)) and g.deleted_at is null
$$;

-- 2. POLLS INSIDE THE CHAT ---------------------------------------------------
alter table public.messages drop constraint if exists messages_kind_check;
alter table public.messages add constraint messages_kind_check check (kind in ('text','announcement','voice','file','poll'));
alter table public.messages add column if not exists poll_id uuid references public.polls(id) on delete set null;

create or replace function public.create_poll(_group uuid, _question text, _options text[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); g groups; r text; pid uuid; opt text; i int := 0; n int;
begin
  select * into g from groups where id = _group and deleted_at is null;
  select role into r from group_members where group_id = _group and user_id = uid;
  if r is null then raise exception 'You are not in this group'; end if;
  if g.posting = 'admins' and r = 'member' then raise exception 'Only admins can post in this group right now'; end if;
  if over_limit('create_poll', 20, interval '1 hour') then raise exception 'Too many polls. Try again later.'; end if;
  if char_length(btrim(coalesce(_question,''))) < 2 then raise exception 'Write the question'; end if;
  select count(*) into n from unnest(_options) o where btrim(o) <> '';
  if n < 2 or n > 8 then raise exception 'A poll needs 2 to 8 options'; end if;
  insert into polls(group_id, created_by, question) values (_group, uid, btrim(_question)) returning id into pid;
  foreach opt in array _options loop
    continue when btrim(opt) = '';
    insert into poll_options(poll_id, label, position) values (pid, left(btrim(opt), 80), i);
    i := i + 1;
  end loop;
  insert into messages(group_id, user_id, client_id, kind, body, poll_id)
  values (_group, uid, gen_random_uuid(), 'poll', left(btrim(_question), 200), pid);
  return pid;
end $$;

-- Old polls that were posted before this update show up in the chat too.
insert into public.messages(group_id, user_id, client_id, kind, body, poll_id, created_at)
select p.group_id, p.created_by, gen_random_uuid(), 'poll', left(p.question, 200), p.id, p.created_at
from public.polls p
where p.created_by is not null and not exists(select 1 from public.messages m where m.poll_id = p.id);

-- 3. PRIVATE VOICE ROOMS ----------------------------------------------------
-- Realtime channels named "voice:<group id>" can only be used by members of that group.
create policy "voice rooms: members can listen" on realtime.messages for select to authenticated
  using (realtime.topic() like 'voice:%' and public.is_member(public.path_uuid(split_part(realtime.topic(), ':', 2))));
create policy "voice rooms: members can talk" on realtime.messages for insert to authenticated
  with check (realtime.topic() like 'voice:%' and public.is_member(public.path_uuid(split_part(realtime.topic(), ':', 2))));

-- 4. PERMISSIONS ------------------------------------------------------------
revoke execute on function public.update_group(uuid, text, text, text, boolean, text, int, text, boolean) from public, anon;
revoke execute on function public.my_groups() from public, anon;
revoke execute on function public.group_members_list(uuid) from public, anon;
revoke execute on function public.group_requests(uuid) from public, anon;
revoke execute on function public.invite_preview(text) from public;
grant execute on function public.update_group(uuid, text, text, text, boolean, text, int, text, boolean) to authenticated;
grant execute on function public.my_groups() to authenticated;
grant execute on function public.group_members_list(uuid) to authenticated;
grant execute on function public.group_requests(uuid) to authenticated;
grant execute on function public.invite_preview(text) to anon, authenticated;
