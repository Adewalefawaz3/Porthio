-- Porthio update: public communities in Explore, group & event categories.

alter table public.groups add column if not exists visibility text not null default 'private' check (visibility in ('private','public'));
alter table public.groups add column if not exists category text
  check (category is null or category in ('campus','department','hostel','club','faith','business','tech','sports','entertainment','other'));
create index if not exists groups_public_idx on public.groups(visibility, created_at desc) where deleted_at is null;
alter table public.events add column if not exists category text
  check (category is null or category in ('campus','music','business','tech','sports','faith','conference','other'));
grant insert (category) on public.events to authenticated;
grant update (category) on public.events to authenticated;

drop function if exists public.update_group(uuid, text, text, text, boolean, text, int, text, boolean);
create function public.update_group(_group uuid, _name text default null, _description text default null,
  _join_mode text default null, _joining_paused boolean default null, _posting text default null, _slow_mode_s int default null,
  _avatar_path text default null, _clear_avatar boolean default false, _visibility text default null, _category text default null)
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
    avatar_path = case when _clear_avatar then null else coalesce(_avatar_path, avatar_path) end,
    visibility = coalesce(_visibility, visibility),
    category = case when _category is null then category when _category = '' then null else _category end
  where id = _group;
end $$;

-- Public communities only. Never returns members, messages or invite codes.
create or replace function public.explore_groups(_q text default null, _category text default null, _limit int default 60)
returns table(id uuid, name text, description text, avatar_path text, category text, member_count int,
  join_mode text, joining_paused boolean, is_member boolean, has_request boolean)
language sql stable security definer set search_path = public as $$
  select g.id, g.name, g.description, g.avatar_path, g.category,
    (select count(*)::int from group_members m where m.group_id = g.id),
    g.join_mode, g.joining_paused,
    exists(select 1 from group_members m where m.group_id = g.id and m.user_id = auth.uid()),
    exists(select 1 from join_requests r where r.group_id = g.id and r.user_id = auth.uid())
  from groups g
  where g.visibility = 'public' and g.deleted_at is null
    and (_q is null or _q = '' or g.name ilike '%' || _q || '%' or g.description ilike '%' || _q || '%')
    and (_category is null or _category = '' or g.category = _category)
  order by (select count(*) from group_members m where m.group_id = g.id) desc, g.created_at desc
  limit least(coalesce(_limit, 60), 100)
$$;

-- Join (or request to join) a public community straight from Explore.
create or replace function public.join_public_group(_group uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); g groups;
begin
  select * into g from groups where id = _group and deleted_at is null and visibility = 'public';
  if not found then raise exception 'This community is not available'; end if;
  if exists(select 1 from group_members where group_id = g.id and user_id = uid) then
    return jsonb_build_object('status','member','group_id',g.id); end if;
  if exists(select 1 from group_bans where group_id = g.id and user_id = uid) then raise exception 'You cannot join this community.'; end if;
  if g.joining_paused then raise exception 'This community has paused new joins.'; end if;
  if over_limit('join_public', 30, interval '1 hour') then raise exception 'Too many join attempts. Try again later.'; end if;
  if g.join_mode = 'auto' then
    insert into group_members(group_id, user_id, role) values (g.id, uid, 'member') on conflict do nothing;
    return jsonb_build_object('status','member','group_id',g.id);
  end if;
  insert into join_requests(group_id, user_id) values (g.id, uid) on conflict do nothing;
  return jsonb_build_object('status','requested','group_id',g.id);
end $$;

drop function if exists public.discover_events(text, text, text, int);
create function public.discover_events(_q text default null, _school text default null, _price text default 'all', _limit int default 50, _category text default null)
returns table(id uuid, title text, starts_at timestamptz, ends_at timestamptz, venue text, school text, poster_path text,
  organizer_name text, min_price int, has_free boolean, sold_out boolean, category text)
language sql stable security definer set search_path = public as $$
  select e.id, e.title, e.starts_at, e.ends_at, e.venue, e.school, e.poster_path, p.display_name,
    (select min(t.price_kobo) from ticket_types t where t.event_id = e.id),
    exists(select 1 from ticket_types t where t.event_id = e.id and t.price_kobo = 0),
    not exists(select 1 from ticket_types t where t.event_id = e.id and tickets_taken(t.id) < t.quantity),
    e.category
  from events e join profiles p on p.id = e.organizer_id
  where e.status = 'published' and e.visibility = 'public' and e.ends_at > now()
    and (_q is null or _q = '' or e.title ilike '%' || _q || '%' or e.venue ilike '%' || _q || '%')
    and (_school is null or _school = '' or e.school ilike '%' || _school || '%')
    and (_category is null or _category = '' or e.category = _category)
    and (_price = 'all'
      or (_price = 'free' and exists(select 1 from ticket_types t where t.event_id = e.id and t.price_kobo = 0))
      or (_price = 'paid' and exists(select 1 from ticket_types t where t.event_id = e.id and t.price_kobo > 0)))
  order by e.starts_at
  limit least(coalesce(_limit, 50), 100)
$$;

revoke execute on function public.update_group(uuid, text, text, text, boolean, text, int, text, boolean, text, text) from public, anon;
revoke execute on function public.join_public_group(uuid) from public, anon;
revoke execute on function public.explore_groups(text, text, int) from public;
revoke execute on function public.discover_events(text, text, text, int, text) from public;
grant execute on function public.update_group(uuid, text, text, text, boolean, text, int, text, boolean, text, text) to authenticated;
grant execute on function public.join_public_group(uuid) to authenticated;
grant execute on function public.explore_groups(text, text, int) to anon, authenticated;
grant execute on function public.discover_events(text, text, text, int, text) to anon, authenticated;
