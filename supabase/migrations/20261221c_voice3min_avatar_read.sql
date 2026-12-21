-- Porthio update: 3-minute voice notes; let people read their own photo files (needed for uploads).
create or replace function public.send_message(_group uuid, _client_id uuid, _kind text default 'text', _body text default null,
  _file_path text default null, _file_name text default null, _file_mime text default null,
  _file_size bigint default null, _duration_ms int default null)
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
  begin
    insert into messages(group_id, user_id, client_id, kind, body, file_path, file_name, file_mime, file_size, duration_ms, pinned_at)
    values (_group, uid, _client_id, _kind, nullif(btrim(coalesce(_body,'')),''), _file_path, left(_file_name,150), left(_file_mime,100),
            _file_size, _duration_ms, case when _kind = 'announcement' then now() end)
    returning * into rec;
  exception when unique_violation then
    select * into rec from messages where group_id = _group and user_id = uid and client_id = _client_id;
    return rec;
  end;
  update group_members set last_read_id = rec.id where group_id = _group and user_id = uid;
  return rec;
end $$;

create policy "avatars: read" on storage.objects for select to authenticated
  using (bucket_id = 'avatars');
