-- Porthio update: device names + locations on the Signed-in devices page, and ringing group calls.

-- 1. Device name and approximate location for each signed-in session -----------
alter table public.session_meta add column if not exists device_name text;
alter table public.session_meta add column if not exists location text;
alter table public.session_meta add column if not exists updated_at timestamptz not null default now();

create or replace function public.set_device(_name text, _location text) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid := nullif(auth.jwt()->>'session_id','')::uuid;
begin
  perform require_user();
  if sid is null then return; end if;
  insert into session_meta(session_id, user_id, device_name, location, updated_at)
  values (sid, auth.uid(), left(nullif(btrim(_name),''), 60), left(nullif(btrim(_location),''), 80), now())
  on conflict (session_id) do update
    set device_name = coalesce(excluded.device_name, session_meta.device_name),
        location = coalesce(excluded.location, session_meta.location),
        updated_at = now()
  where session_meta.user_id = auth.uid();
end $$;
revoke execute on function public.set_device(text, text) from public, anon;
grant execute on function public.set_device(text, text) to authenticated;

drop function if exists public.my_sessions();
create function public.my_sessions()
returns table(id uuid, created_at timestamptz, last_active timestamptz, user_agent text, ip text, is_current boolean, shared boolean, device_name text, location text)
language sql stable security definer set search_path = public, auth as $$
  select s.id, s.created_at,
    greatest(s.updated_at, s.refreshed_at at time zone 'utc', s.created_at),
    s.user_agent,
    case when s.ip is null then null when family(s.ip) = 4 then regexp_replace(host(s.ip), '\.\d+\.\d+$', '.x.x') else split_part(host(s.ip), ':', 1) || ':…' end,
    s.id::text = coalesce(auth.jwt()->>'session_id',''),
    coalesce(m.shared, false),
    m.device_name,
    m.location
  from auth.sessions s left join public.session_meta m on m.session_id = s.id
  where s.user_id = auth.uid() and (s.not_after is null or s.not_after > now())
  order by 3 desc
$$;
revoke execute on function public.my_sessions() from public, anon;
grant execute on function public.my_sessions() to authenticated;

-- 2. Ringing: a row per call start; members' apps hear it over Realtime and ring -------
create table if not exists public.group_calls (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  started_by uuid not null references public.profiles(id) on delete cascade,
  caller_name text,
  group_name text,
  created_at timestamptz not null default now(),
  ended_at timestamptz
);
create index if not exists group_calls_group_idx on public.group_calls(group_id, created_at desc);
alter table public.group_calls enable row level security;
revoke insert, update, delete, truncate, references, trigger on public.group_calls from anon, authenticated;
create policy group_calls_read on public.group_calls for select to authenticated using (public.is_member(group_id));

create or replace function public.start_call(_group uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); g groups; nm text; cid uuid;
begin
  select * into g from groups where id = _group and deleted_at is null;
  if not found then raise exception 'Group not found'; end if;
  if not exists (select 1 from group_members where group_id = _group and user_id = uid) then raise exception 'You are not in this group'; end if;
  -- someone already ringing this group in the last 45 seconds: join that call instead of ringing again
  select id into cid from group_calls where group_id = _group and ended_at is null and created_at > now() - interval '45 seconds' limit 1;
  if found then return cid; end if;
  if over_limit('call', 10, interval '10 minutes') then raise exception 'You have started a lot of calls. Wait a few minutes.'; end if;
  select display_name into nm from profiles where id = uid;
  insert into group_calls(group_id, started_by, caller_name, group_name) values (_group, uid, nm, g.name) returning id into cid;
  return cid;
end $$;

create or replace function public.end_call(_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_user();
  update group_calls set ended_at = now()
  where id = _id and ended_at is null and is_member(group_id);
end $$;
revoke execute on function public.start_call(uuid) from public, anon;
revoke execute on function public.end_call(uuid) from public, anon;
grant execute on function public.start_call(uuid) to authenticated;
grant execute on function public.end_call(uuid) to authenticated;

alter publication supabase_realtime add table public.group_calls;
