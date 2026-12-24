-- Calls v2: one live call per group. A call stays "live" while someone in it checks in
-- (every 30 s). Pressing call while a call is live joins it instead of ringing everyone again.
alter table public.group_calls add column if not exists last_seen_at timestamptz not null default now();
create index if not exists group_calls_live_idx on public.group_calls(group_id) where ended_at is null;

create or replace function public.join_call(_group uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); g groups; nm text; c group_calls;
begin
  select * into g from groups where id = _group and deleted_at is null;
  if not found then raise exception 'Group not found'; end if;
  if not exists (select 1 from group_members where group_id = _group and user_id = uid) then raise exception 'You are not in this group'; end if;
  -- calls nobody has checked in on for 90 seconds are over (app closed, phone died)
  update group_calls set ended_at = now()
   where group_id = _group and ended_at is null and last_seen_at < now() - interval '90 seconds';
  select * into c from group_calls where group_id = _group and ended_at is null order by created_at desc limit 1 for update;
  if found then
    update group_calls set last_seen_at = now() where id = c.id;
    return jsonb_build_object('id', c.id, 'fresh', false);
  end if;
  if over_limit('call', 10, interval '10 minutes') then raise exception 'You have started a lot of calls. Wait a few minutes.'; end if;
  select display_name into nm from profiles where id = uid;
  insert into group_calls(group_id, started_by, caller_name, group_name) values (_group, uid, nm, g.name) returning * into c;
  return jsonb_build_object('id', c.id, 'fresh', true);
end $$;

create or replace function public.call_heartbeat(_id uuid) returns void
language sql security definer set search_path = public as $$
  update group_calls set last_seen_at = now() where id = _id and ended_at is null and public.is_member(group_id);
$$;

-- the old entry point now follows the same rule, so older app versions can't double-ring a live call
create or replace function public.start_call(_group uuid) returns uuid
language sql security definer set search_path = public as $$
  select (public.join_call(_group) ->> 'id')::uuid;
$$;

revoke execute on function public.join_call(uuid) from public, anon;
revoke execute on function public.call_heartbeat(uuid) from public, anon;
grant execute on function public.join_call(uuid) to authenticated;
grant execute on function public.call_heartbeat(uuid) to authenticated;
