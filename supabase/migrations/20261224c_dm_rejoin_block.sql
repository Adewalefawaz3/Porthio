-- Private chats: a new message brings the chat back for someone who deleted it,
-- and people can block someone from messaging them privately. (Applied live 2026-12-24.)
create table if not exists public.user_blocks (
  blocker uuid not null references public.profiles(id) on delete cascade,
  blocked uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked)
);
create index if not exists user_blocks_blocked_idx on public.user_blocks(blocked);
alter table public.user_blocks enable row level security;
revoke all on public.user_blocks from anon, authenticated;
grant select on public.user_blocks to authenticated;
create policy user_blocks_mine on public.user_blocks for select to authenticated using (blocker = (select auth.uid()));

create or replace function public.set_block(_user uuid, _blocked boolean) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user();
begin
  if _user = uid then raise exception 'That''s you'; end if;
  if _blocked then insert into user_blocks(blocker, blocked) values (uid, _user) on conflict do nothing;
  else delete from user_blocks where blocker = uid and blocked = _user; end if;
end $$;
revoke execute on function public.set_block(uuid, boolean) from public, anon;
grant execute on function public.set_block(uuid, boolean) to authenticated;

create or replace function public.dm_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare k text; a uuid; b uuid;
begin
  select dm_key into k from groups where id = new.group_id and is_direct;
  if k is null then return new; end if;
  a := split_part(k, ':', 1)::uuid; b := split_part(k, ':', 2)::uuid;
  if exists (select 1 from user_blocks where (blocker = a and blocked = b) or (blocker = b and blocked = a)) then
    raise exception 'You can''t message this person';
  end if;
  insert into group_members(group_id, user_id, role) values (new.group_id, a, 'member'), (new.group_id, b, 'member') on conflict do nothing;
  return new;
end $$;
drop trigger if exists messages_dm_guard on public.messages;
create trigger messages_dm_guard before insert on public.messages for each row execute function public.dm_guard();
-- open_dm (see 20261224b) was replaced with the same function plus:
--   if exists (select 1 from user_blocks where blocker = _user and blocked = uid) then raise exception 'You can''t message this person'; end if;
