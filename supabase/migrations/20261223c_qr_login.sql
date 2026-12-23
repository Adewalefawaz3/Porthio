-- Sign in on a shared/café computer by scanning a QR code with your phone (like WhatsApp Web).
-- Only the qr-login edge function (service role) touches this table.
create table if not exists public.login_requests (
  id uuid primary key default gen_random_uuid(),
  secret_hash text not null,
  match_code int not null check (match_code between 10 and 99),
  status text not null default 'waiting' check (status in ('waiting','approved','used','declined')),
  device text check (device is null or char_length(device) <= 120),
  place text check (place is null or char_length(place) <= 120),
  user_id uuid references auth.users(id) on delete cascade,
  token_hash text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '3 minutes'
);
alter table public.login_requests enable row level security;
revoke all on public.login_requests from anon, authenticated;
create index if not exists login_requests_created_idx on public.login_requests(created_at);
