-- Campus ambassadors: credit new sign-ups to whoever invited them (porthio.com/?ref=CODE). Applied live 2026-12-24.
alter table public.profiles add column if not exists referred_by uuid references public.profiles(id) on delete set null;
create index if not exists profiles_referred_by_idx on public.profiles(referred_by);
-- functions: claim_referral(_code), my_referrals(), ambassador_board(_school) (see the live database)
