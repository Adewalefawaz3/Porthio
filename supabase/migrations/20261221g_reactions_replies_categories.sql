-- Porthio update: swipe-to-reply, emoji reactions, wider (not only school) categories.

-- 1. Wider categories for groups and communities ---------------------------
do $$
declare r record;
begin
  for r in select conrelid::regclass as tbl, conname from pg_constraint
           where contype = 'c' and conrelid in ('public.groups'::regclass, 'public.communities'::regclass)
             and pg_get_constraintdef(oid) ilike '%category%'
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;
end $$;

alter table public.groups add constraint groups_category_check check (category is null or category in (
  'friends','family','campus','department','hostel','club','faith','business','work','tech','creators','gaming',
  'sports','entertainment','fashion','food','health','finance','learning','local','travel','news','other'));
alter table public.communities add constraint communities_category_check check (category is null or category in (
  'friends','family','campus','department','hostel','club','faith','business','work','tech','creators','gaming',
  'sports','entertainment','fashion','food','health','finance','learning','local','travel','news','other'));

-- 2. Replies -----------------------------------------------------------------
alter table public.messages add column if not exists reply_to bigint references public.messages(id) on delete set null;

drop function if exists public.send_message(uuid, uuid, text, text, text, text, text, bigint, int);
create or replace function public.send_message(_group uuid, _client_id uuid, _kind text default 'text', _body text default null,
  _file_path text default null, _file_name text default null, _file_mime text default null,
  _file_size bigint default null, _duration_ms int default null, _reply_to bigint default null)
returns public.messages language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); g groups; m group_members; rec messages; last_at timestamptz; recent int;
begin
  select * into rec from messages where group_id = _group and user_id = uid and client_id = _client_id;
  if found then return rec; end if;
  select * into g from groups where id = _group and deleted_at is null;
  if not found then raise exception 'Group not found'; end if;
  select * into m from group_members where group_id = _group and user_id = uid;
  if not found then raise exception 'You are not in this group'; end if;
  if _kind not in ('text','announcement','voice','file') then raise exception 'Invalid message type'; end if;
  if _kind = 'announcement' and m.role = 'member' then raise exception 'Only admins can post announcements'; end if;
  if g.posting = 'admins' and m.role = 'member' then raise exception 'Only admins can post in this group right now'; end if;
  if g.slow_mode_s > 0 and m.role = 'member' then
    select max(created_at) into last_at from messages where group_id = _group and user_id = uid;
    if last_at > now() - make_interval(secs => g.slow_mode_s) then
      raise exception 'Slow mode is on. Wait % seconds between messages.', g.slow_mode_s; end if;
  end if;
  select count(*) into recent from messages where user_id = uid and created_at > now() - interval '1 minute';
  if recent >= 40 then raise exception 'You are sending too fast. Slow down a little.'; end if;
  if _kind in ('text','announcement') and coalesce(btrim(_body),'') = '' then raise exception 'Write a message first'; end if;
  if char_length(coalesce(_body,'')) > 4000 then raise exception 'Message is too long (4000 characters max)'; end if;
  if _kind in ('voice','file') then
    if _file_path is null or path_uuid(_file_path) is distinct from _group then raise exception 'Invalid file'; end if;
    if _kind = 'voice' and coalesce(_duration_ms,0) > 181000 then raise exception 'Voice notes can be up to 3 minutes'; end if;
  end if;
  if _reply_to is not null and not exists (select 1 from messages where id = _reply_to and group_id = _group) then
    _reply_to := null;
  end if;
  begin
    insert into messages(group_id, user_id, client_id, kind, body, file_path, file_name, file_mime, file_size, duration_ms, pinned_at, reply_to)
    values (_group, uid, _client_id, _kind, nullif(btrim(coalesce(_body,'')),''), _file_path, left(_file_name,150), left(_file_mime,100),
            _file_size, _duration_ms, case when _kind = 'announcement' then now() end, _reply_to)
    returning * into rec;
  exception when unique_violation then
    select * into rec from messages where group_id = _group and user_id = uid and client_id = _client_id;
    return rec;
  end;
  update group_members set last_read_id = rec.id where group_id = _group and user_id = uid;
  return rec;
end $$;
revoke execute on function public.send_message(uuid, uuid, text, text, text, text, text, bigint, int, bigint) from public, anon;
grant execute on function public.send_message(uuid, uuid, text, text, text, text, text, bigint, int, bigint) to authenticated;

-- 3. Reactions (one per person per message; emoji null = removed) -------------
create table if not exists public.message_reactions (
  message_id bigint not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  group_id uuid not null references public.groups(id) on delete cascade,
  emoji text check (emoji is null or char_length(emoji) between 1 and 16),
  updated_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
create index if not exists message_reactions_group_idx on public.message_reactions(group_id, message_id);
alter table public.message_reactions enable row level security;
revoke insert, update, delete, truncate, references, trigger on public.message_reactions from anon, authenticated;
create policy message_reactions_read on public.message_reactions for select to authenticated
  using (public.is_member(group_id));

create or replace function public.react_message(_id bigint, _emoji text default null)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); msg messages; recent int;
begin
  select * into msg from messages where id = _id and deleted_at is null;
  if not found then raise exception 'Message not found'; end if;
  if not exists (select 1 from group_members where group_id = msg.group_id and user_id = uid) then
    raise exception 'You are not in this group'; end if;
  _emoji := nullif(btrim(coalesce(_emoji,'')),'');
  if _emoji is not null and char_length(_emoji) > 16 then raise exception 'Invalid reaction'; end if;
  select count(*) into recent from message_reactions where user_id = uid and updated_at > now() - interval '1 minute';
  if recent >= 60 then raise exception 'You are reacting too fast. Slow down a little.'; end if;
  insert into message_reactions(message_id, user_id, group_id, emoji, updated_at)
  values (_id, uid, msg.group_id, _emoji, now())
  on conflict (message_id, user_id) do update set emoji = excluded.emoji, updated_at = now();
end $$;
revoke execute on function public.react_message(bigint, text) from public, anon;
grant execute on function public.react_message(bigint, text) to authenticated;

alter publication supabase_realtime add table public.message_reactions;
