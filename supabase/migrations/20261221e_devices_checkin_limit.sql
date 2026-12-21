-- Porthio update: signed-in devices list (revoke any device), shared-device tag, rate-limited backup-code check-in.

create table if not exists public.session_meta (
  session_id uuid primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  shared boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists session_meta_user_idx on public.session_meta(user_id);
alter table public.session_meta enable row level security;
revoke all on public.session_meta from anon, authenticated;

-- Called right after sign-in to label this device (e.g. shared/public computer).
create or replace function public.tag_session(_shared boolean) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid := nullif(auth.jwt()->>'session_id','')::uuid;
begin
  perform require_user();
  if sid is null then return; end if;
  insert into session_meta(session_id, user_id, shared) values (sid, auth.uid(), coalesce(_shared,false))
  on conflict (session_id) do update set shared = excluded.shared;
end $$;

-- Every device currently signed in to my account.
create or replace function public.my_sessions()
returns table(id uuid, created_at timestamptz, last_active timestamptz, user_agent text, ip text, is_current boolean, shared boolean)
language sql stable security definer set search_path = public, auth as $$
  select s.id, s.created_at,
    greatest(s.updated_at, s.refreshed_at at time zone 'utc', s.created_at),
    s.user_agent,
    case when s.ip is null then null when family(s.ip) = 4 then regexp_replace(host(s.ip), '\.\d+\.\d+$', '.x.x') else split_part(host(s.ip), ':', 1) || ':…' end,
    s.id::text = coalesce(auth.jwt()->>'session_id',''),
    coalesce(m.shared, false)
  from auth.sessions s left join public.session_meta m on m.session_id = s.id
  where s.user_id = auth.uid() and (s.not_after is null or s.not_after > now())
  order by 3 desc
$$;

-- Sign out one device. Its current access expires within the hour and it can't refresh.
create or replace function public.revoke_session(_id uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  perform require_user();
  delete from auth.sessions where id = _id and user_id = auth.uid();
  delete from public.session_meta where session_id = _id;
end $$;

create or replace function public.check_in(_event uuid, _token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v text := btrim(coalesce(_token,'')); t tickets; nm text; tn text;
begin
  perform require_user();
  if not is_event_manager(_event) then raise exception 'Only the organizer and helpers can check people in'; end if;
  if v ~* '^gst:' then v := substr(v, 5); end if;
  if v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select * into t from tickets where event_id = _event and qr_token = v::uuid for update;
  else
    select * into t from tickets where event_id = _event and code = upper(v) for update;
  end if;
  if not found then
    -- slow down anyone guessing backup codes
    if over_limit('checkin_miss', 40, interval '10 minutes') then raise exception 'Too many invalid codes. Wait a few minutes and try again.'; end if;
    return jsonb_build_object('result', 'invalid');
  end if;
  select display_name into nm from profiles where id = t.user_id;
  select name into tn from ticket_types where id = t.ticket_type_id;
  if t.status <> 'valid' then return jsonb_build_object('result', 'cancelled', 'name', nm, 'ticket', tn); end if;
  if t.checked_in_at is not null then
    return jsonb_build_object('result', 'already', 'name', nm, 'ticket', tn, 'checked_in_at', t.checked_in_at); end if;
  update tickets set checked_in_at = now(), checked_in_by = auth.uid() where id = t.id;
  return jsonb_build_object('result', 'ok', 'name', nm, 'ticket', tn, 'code', t.code);
end $$;

revoke execute on function public.tag_session(boolean) from public, anon;
revoke execute on function public.my_sessions() from public, anon;
revoke execute on function public.revoke_session(uuid) from public, anon;
grant execute on function public.tag_session(boolean) to authenticated;
grant execute on function public.my_sessions() to authenticated;
grant execute on function public.revoke_session(uuid) to authenticated;
