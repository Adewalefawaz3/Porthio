-- Phone/computer notifications even when Porthio is closed (Web Push).
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique check (char_length(endpoint) <= 1000),
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  ua text check (ua is null or char_length(ua) <= 200),
  created_at timestamptz not null default now(),
  last_ok_at timestamptz
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;

-- The server's signing key for Web Push (VAPID). Made by the push function itself; nobody else can read it.
create table if not exists public.push_config (
  id int primary key default 1 check (id = 1),
  public_key text not null,
  private_jwk jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;

create or replace function public.save_push_subscription(_endpoint text, _p256dh text, _auth text, _ua text default null) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user();
begin
  if _endpoint !~ '^https://' then raise exception 'Bad subscription'; end if;
  insert into push_subscriptions(user_id, endpoint, p256dh, auth, ua) values (uid, _endpoint, _p256dh, _auth, left(_ua, 200))
  on conflict (endpoint) do update set user_id = uid, p256dh = excluded.p256dh, auth = excluded.auth, ua = excluded.ua;
end $$;
create or replace function public.delete_push_subscription(_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from push_subscriptions where endpoint = _endpoint and user_id = auth.uid();
$$;
revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
revoke all on function public.delete_push_subscription(text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;
grant execute on function public.delete_push_subscription(text) to authenticated;

-- Mute a group's notifications (until a time, or for good with 'infinity').
alter table public.group_members add column if not exists muted_until timestamptz;
create or replace function public.set_group_mute(_group uuid, _until timestamptz) returns void
language sql security definer set search_path = public as $$
  update group_members set muted_until = _until where group_id = _group and user_id = auth.uid();
$$;
revoke all on function public.set_group_mute(uuid, timestamptz) from public, anon;
grant execute on function public.set_group_mute(uuid, timestamptz) to authenticated;

-- Indexes the database advisor flagged
create index if not exists group_calls_started_by_idx on public.group_calls(started_by);
create index if not exists login_requests_user_idx on public.login_requests(user_id);
create index if not exists message_reactions_user_idx on public.message_reactions(user_id);
create index if not exists messages_poll_idx on public.messages(poll_id);
create index if not exists messages_reply_idx on public.messages(reply_to);
