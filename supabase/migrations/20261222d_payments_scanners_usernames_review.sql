-- Porthio update:
--  1. Payments: accept Paystack amounts that include charges passed to the buyer (fixes "Confirming..." forever).
--  2. Platform fee 4%.
--  3. Scanners: organisers can add people who can ONLY scan tickets (helpers can still do everything).
--  4. Usernames (@handle), chosen at sign-up.
--  5. Events need a platform admin's approval before going public (first time only).
--  6. Organiser payout accounts (Paystack subaccounts); paid events need one before publishing.

-- 1 + 2. Payments -----------------------------------------------------------------
create or replace function public.fulfil_order(_reference text, _amount_kobo int, _currency text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o orders; tid uuid;
begin
  select * into o from orders where reference = _reference for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'unknown order'); end if;
  if o.ticket_id is not null then return jsonb_build_object('ok', true, 'ticket_id', o.ticket_id, 'event_id', o.event_id); end if;
  -- the buyer may pay Paystack's charges on top, so the paid amount can be higher than the ticket price
  if _currency <> 'NGN' or _amount_kobo < o.amount_kobo then
    update orders set status = 'failed', note = 'amount or currency mismatch' where id = o.id;
    return jsonb_build_object('ok', false, 'reason', 'amount mismatch');
  end if;
  insert into tickets(event_id, ticket_type_id, user_id, order_id, code, referrer_id)
  values (o.event_id, o.ticket_type_id, o.user_id, o.id, unique_ticket_code(o.event_id), o.referrer_id) returning id into tid;
  update orders set status = 'paid', paid_at = now(), ticket_id = tid, note = null where id = o.id;
  perform add_to_event_chat(o.event_id, o.user_id);
  return jsonb_build_object('ok', true, 'ticket_id', tid, 'event_id', o.event_id);
end $$;
revoke execute on function public.fulfil_order(text, int, text) from public, anon, authenticated;

-- 6 (table first, create_order uses it). Payout accounts -----------------------------
create table if not exists public.organizer_payouts (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  bank_code text not null,
  bank_name text not null,
  account_name text not null,
  account_last4 text not null check (account_last4 ~ '^[0-9]{4}$'),
  subaccount_code text not null,
  updated_at timestamptz not null default now()
);
alter table public.organizer_payouts enable row level security;
revoke insert, update, delete, truncate, references, trigger on public.organizer_payouts from anon, authenticated;
drop policy if exists organizer_payouts_own on public.organizer_payouts;
create policy organizer_payouts_own on public.organizer_payouts for select to authenticated using (user_id = (select auth.uid()));

drop function if exists public.create_order(uuid, uuid, text, text);
create function public.create_order(_user uuid, _type uuid, _reference text, _ref text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t ticket_types; e events; em text; sub text;
begin
  select * into t from ticket_types where id = _type for update;
  if not found then raise exception 'Ticket not found'; end if;
  select * into e from events where id = t.event_id;
  if e.status <> 'published' or e.ends_at < now() then raise exception 'This event is not open'; end if;
  if t.price_kobo <= 0 then raise exception 'This ticket is free'; end if;
  if t.sales_end is not null and t.sales_end < now() then raise exception 'Ticket sales have closed'; end if;
  if tickets_taken(_type) >= t.quantity then raise exception 'Sold out'; end if;
  select email into em from auth.users where id = _user;
  select subaccount_code into sub from organizer_payouts where user_id = e.organizer_id;
  insert into orders(reference, user_id, event_id, ticket_type_id, amount_kobo, fee_kobo, referrer_id)
  values (_reference, _user, t.event_id, _type, t.price_kobo, round(t.price_kobo * 0.04), ref_user(_ref, _user));
  return jsonb_build_object('amount_kobo', t.price_kobo, 'email', em, 'event_title', e.title, 'event_id', e.id, 'ticket_name', t.name, 'subaccount', sub);
end $$;
revoke execute on function public.create_order(uuid, uuid, text, text) from public, anon, authenticated;

-- 3. Scanners ------------------------------------------------------------------------
alter table public.event_staff add column if not exists role text not null default 'helper';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'event_staff_role_check') then
    alter table public.event_staff add constraint event_staff_role_check check (role in ('helper','scanner'));
  end if;
end $$;

create or replace function public.is_event_manager(_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from events where id = _event and organizer_id = auth.uid())
      or exists(select 1 from event_staff where event_id = _event and user_id = auth.uid() and role = 'helper')
$$;
create or replace function public.is_event_scanner(_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from events where id = _event and organizer_id = auth.uid())
      or exists(select 1 from event_staff where event_id = _event and user_id = auth.uid())
$$;
grant execute on function public.is_event_scanner(uuid) to authenticated;

create or replace function public.check_in(_event uuid, _token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v text := btrim(coalesce(_token,'')); t tickets; nm text; tn text; byn text;
begin
  perform require_user();
  if not is_event_scanner(_event) then raise exception 'Only the organiser, helpers and scanners can check people in'; end if;
  if v ~* '^gst:' then v := substr(v, 5); end if;
  if v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select * into t from tickets where event_id = _event and qr_token = v::uuid for update;
  else
    select * into t from tickets where event_id = _event and code = upper(v) for update;
  end if;
  if not found then
    if over_limit('checkin_miss', 40, interval '10 minutes') then raise exception 'Too many invalid codes. Wait a few minutes and try again.'; end if;
    return jsonb_build_object('result', 'invalid');
  end if;
  select display_name into nm from profiles where id = t.user_id;
  select name into tn from ticket_types where id = t.ticket_type_id;
  if t.status <> 'valid' then return jsonb_build_object('result', 'cancelled', 'name', nm, 'ticket', tn); end if;
  if t.checked_in_at is not null then  -- each ticket works once
    select display_name into byn from profiles where id = t.checked_in_by;
    return jsonb_build_object('result', 'already', 'name', nm, 'ticket', tn, 'checked_in_at', t.checked_in_at, 'by', byn);
  end if;
  update tickets set checked_in_at = now(), checked_in_by = auth.uid() where id = t.id;
  return jsonb_build_object('result', 'ok', 'name', nm, 'ticket', tn, 'code', t.code);
end $$;

-- 4. Usernames -----------------------------------------------------------------------
alter table public.profiles add column if not exists username text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_username_format') then
    alter table public.profiles add constraint profiles_username_format check (username is null or username ~ '^[a-z0-9_.]{3,20}$');
  end if;
end $$;
create unique index if not exists profiles_username_key on public.profiles(username);

create or replace function public.make_username(_base text) returns text
language plpgsql volatile set search_path = public as $$
declare b text := left(regexp_replace(lower(coalesce(_base,'')), '[^a-z0-9_.]', '', 'g'), 14); c text; i int := 0;
begin
  if char_length(b) < 3 then b := 'user' || b; end if;
  c := b;
  while exists(select 1 from profiles where username = c) loop
    i := i + 1; c := b || (floor(random() * 9000) + 1000)::int::text;
    exit when i > 20;
  end loop;
  return c;
end $$;
revoke execute on function public.make_username(text) from public, anon, authenticated;

update public.profiles set username = make_username(display_name) where username is null;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare nm text; un text := lower(btrim(coalesce(new.raw_user_meta_data->>'username','')));
begin
  nm := left(btrim(coalesce(nullif(new.raw_user_meta_data->>'display_name',''), nullif(new.raw_user_meta_data->>'full_name',''),
         nullif(new.raw_user_meta_data->>'name',''), nullif(un,''), split_part(coalesce(new.email,'student'),'@',1))), 60);
  if nm = '' then nm := 'Student'; end if;
  if un !~ '^[a-z0-9_.]{3,20}$' or exists(select 1 from profiles where username = un) then un := make_username(coalesce(nullif(un,''), nm)); end if;
  insert into public.profiles(id, display_name, school, username)
  values (new.id, nm, nullif(left(btrim(coalesce(new.raw_user_meta_data->>'school','')), 80), ''), un)
  on conflict (id) do nothing;
  return new;
end $$;

create or replace function public.username_available(_u text) returns boolean
language sql stable security definer set search_path = public as $$
  select lower(btrim(_u)) ~ '^[a-z0-9_.]{3,20}$'
     and not exists(select 1 from profiles where username = lower(btrim(_u)) and id is distinct from auth.uid())
$$;
grant execute on function public.username_available(text) to anon, authenticated;

create or replace function public.set_username(_u text) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); v text := lower(btrim(coalesce(_u,'')));
begin
  if v !~ '^[a-z0-9_.]{3,20}$' then raise exception 'Usernames are 3 to 20 letters, numbers, dots or underscores'; end if;
  if exists(select 1 from profiles where username = v and id <> uid) then raise exception 'That username is taken'; end if;
  if over_limit('set_username', 10, interval '1 day') then raise exception 'You changed your username a lot today. Try tomorrow.'; end if;
  update profiles set username = v where id = uid;
  return v;
end $$;
revoke execute on function public.set_username(text) from public, anon;
grant execute on function public.set_username(text) to authenticated;

-- staff can now be added by email or @username, as helper or scanner
drop function if exists public.add_event_staff(uuid, text);
create function public.add_event_staff(_event uuid, _who text, _role text default 'scanner') returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid; nm text; w text := btrim(coalesce(_who,''));
begin
  perform require_user();
  if not is_event_organizer(_event) then raise exception 'Only the organiser can add helpers and scanners'; end if;
  if _role not in ('helper','scanner') then raise exception 'Pick helper or scanner'; end if;
  if over_limit('add_staff', 30, interval '1 hour') then raise exception 'Too many tries. Wait a bit.'; end if;
  if position('@' in w) > 1 then
    select id into uid from auth.users where lower(email) = lower(w);
  else
    select id into uid from profiles where username = lower(ltrim(w, '@'));
  end if;
  if uid is null then raise exception 'No account found. Check the username or email, or ask them to sign up first.'; end if;
  if exists(select 1 from events where id = _event and organizer_id = uid) then raise exception 'That is you, the organiser'; end if;
  insert into event_staff(event_id, user_id, role) values (_event, uid, _role)
  on conflict (event_id, user_id) do update set role = excluded.role;
  select display_name into nm from profiles where id = uid;
  return nm;
end $$;
revoke execute on function public.add_event_staff(uuid, text, text) from public, anon;
grant execute on function public.add_event_staff(uuid, text, text) to authenticated;

drop function if exists public.event_staff_list(uuid);
create function public.event_staff_list(_event uuid) returns table(user_id uuid, display_name text, username text, role text, added_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_event_organizer(_event) then raise exception 'Only the organiser can see helpers'; end if;
  return query select s.user_id, p.display_name, p.username, s.role, s.added_at from event_staff s join profiles p on p.id = s.user_id
    where s.event_id = _event order by s.added_at;
end $$;
revoke execute on function public.event_staff_list(uuid) from public, anon;
grant execute on function public.event_staff_list(uuid) to authenticated;

drop function if exists public.my_managed_events();
create function public.my_managed_events()
returns table(id uuid, title text, starts_at timestamptz, status text, is_organizer boolean, my_role text, poster_path text, venue text, category text)
language sql stable security definer set search_path = public as $$
  select e.id, e.title, e.starts_at, e.status, e.organizer_id = auth.uid(),
    case when e.organizer_id = auth.uid() then 'organizer' else (select s.role from event_staff s where s.event_id = e.id and s.user_id = auth.uid()) end,
    e.poster_path, e.venue, e.category
  from events e where e.organizer_id = auth.uid()
     or exists(select 1 from event_staff s where s.event_id = e.id and s.user_id = auth.uid())
  order by e.starts_at desc
$$;
revoke execute on function public.my_managed_events() from public, anon;
grant execute on function public.my_managed_events() to authenticated;

-- 5. Event review ---------------------------------------------------------------------
alter table public.events add column if not exists approved_at timestamptz;
alter table public.events add column if not exists review_note text;
alter table public.events add column if not exists submitted_at timestamptz;
do $$
declare r record;
begin
  for r in select conname from pg_constraint where contype = 'c' and conrelid = 'public.events'::regclass and pg_get_constraintdef(oid) ilike '%draft%'
  loop execute format('alter table public.events drop constraint %I', r.conname); end loop;
end $$;
alter table public.events add constraint events_status_check check (status in ('draft','pending','published','rejected','cancelled'));
update public.events set approved_at = coalesce(approved_at, now()) where status in ('published','cancelled');

create or replace function public.events_review_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    -- paid tickets need a payout account so the organiser gets the money
    if exists(select 1 from ticket_types where event_id = new.id and price_kobo > 0)
       and not exists(select 1 from organizer_payouts where user_id = new.organizer_id) then
      raise exception 'Add your bank account (Profile → Payout account) before publishing an event with paid tickets';
    end if;
    if new.approved_at is null and not is_platform_admin() then
      new.status := 'pending';  -- first publish goes to the Porthio team for a quick check
      new.review_note := null;
      new.submitted_at := now();
    end if;
  end if;
  if tg_op = 'UPDATE' and new.approved_at is distinct from old.approved_at and not is_platform_admin()
     and current_setting('role', true) <> 'service_role' then
    new.approved_at := old.approved_at;  -- only admins can approve
  end if;
  return new;
end $$;
drop trigger if exists events_review_guard on public.events;
create trigger events_review_guard before insert or update on public.events
  for each row execute function public.events_review_guard();

create or replace function public.admin_pending_events() returns table(id uuid, title text, starts_at timestamptz, venue text, organizer_name text, organizer_username text, poster_path text, category text, description text, submitted_at timestamptz, paid boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'Admins only'; end if;
  return query select e.id, e.title, e.starts_at, e.venue, p.display_name, p.username, e.poster_path, e.category, e.description, e.submitted_at,
    exists(select 1 from ticket_types t where t.event_id = e.id and t.price_kobo > 0)
  from events e join profiles p on p.id = e.organizer_id where e.status = 'pending' order by e.submitted_at;
end $$;

create or replace function public.admin_review_event(_id uuid, _approve boolean, _note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'Admins only'; end if;
  if _approve then
    update events set status = 'published', approved_at = now(), review_note = null where id = _id and status = 'pending';
  else
    update events set status = 'rejected', review_note = left(nullif(btrim(_note),''), 300) where id = _id and status = 'pending';
  end if;
end $$;
revoke execute on function public.admin_pending_events() from public, anon;
revoke execute on function public.admin_review_event(uuid, boolean, text) from public, anon;
grant execute on function public.admin_pending_events() to authenticated;
grant execute on function public.admin_review_event(uuid, boolean, text) to authenticated;

-- event page tells scanners they can scan
create or replace function public.event_detail(_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'event', to_jsonb(e),
    'organizer_name', p.display_name,
    'organizer_username', p.username,
    'is_organizer', e.organizer_id = auth.uid(),
    'is_manager', is_event_manager(e.id),
    'can_scan', is_event_scanner(e.id),
    'saved', exists(select 1 from event_saves s where s.event_id = e.id and s.user_id = auth.uid()),
    'my_tickets', (select count(*) from tickets t where t.event_id = e.id and t.user_id = auth.uid() and t.status = 'valid'),
    'ticket_types', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'price_kobo', t.price_kobo,
        'quantity', t.quantity, 'sales_end', t.sales_end, 'remaining', greatest(t.quantity - tickets_taken(t.id), 0))
        order by t.position, t.price_kobo) from ticket_types t where t.event_id = e.id), '[]'::jsonb))
  from events e join profiles p on p.id = e.organizer_id
  where e.id = _id and (e.status in ('published','cancelled') or is_event_scanner(e.id) or is_platform_admin())
$$;
