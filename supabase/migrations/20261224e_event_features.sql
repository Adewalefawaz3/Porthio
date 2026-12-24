-- Events: reminders, waitlist for sold-out tickets, ticket transfer, daily sales,
-- verified organisers and short video previews.

-- 1. Verified organisers (Porthio admins set this) --------------------------------------------
alter table public.profiles add column if not exists verified boolean not null default false;
create or replace function public.admin_set_verified(_user uuid, _verified boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'Admins only'; end if;
  update profiles set verified = _verified where id = _user;
end $$;
revoke execute on function public.admin_set_verified(uuid, boolean) from public, anon;
grant execute on function public.admin_set_verified(uuid, boolean) to authenticated;

-- 2. Short video preview for the swipe feed ----------------------------------------------------
alter table public.events add column if not exists video_path text check (video_path is null or char_length(video_path) <= 300);
grant update (video_path) on public.events to authenticated;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-videos', 'event-videos', true, 26214400, array['video/mp4','video/webm','video/quicktime'])
on conflict (id) do nothing;
drop policy if exists "videos: organizer upload" on storage.objects;
create policy "videos: organizer upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'event-videos' and public.is_event_organizer(public.path_uuid(name)));
drop policy if exists "videos: organizer delete" on storage.objects;
create policy "videos: organizer delete" on storage.objects for delete to authenticated
  using (bucket_id = 'event-videos' and public.is_event_organizer(public.path_uuid(name)));

-- feed and search show the video, the organiser's @username and the verified tick
drop function if exists public.discover_events(text, text, text, int, text);
create function public.discover_events(_q text default null, _school text default null, _price text default 'all', _limit int default 50, _category text default null)
returns table(id uuid, title text, starts_at timestamptz, ends_at timestamptz, venue text, school text, poster_path text, organizer_name text,
  min_price int, has_free boolean, sold_out boolean, category text, video_path text, organizer_username text, organizer_verified boolean)
language sql stable security definer set search_path = public as $$
  select e.id, e.title, e.starts_at, e.ends_at, e.venue, e.school, e.poster_path, p.display_name,
    (select min(t.price_kobo) from ticket_types t where t.event_id = e.id),
    exists(select 1 from ticket_types t where t.event_id = e.id and t.price_kobo = 0),
    not exists(select 1 from ticket_types t where t.event_id = e.id and tickets_taken(t.id) < t.quantity),
    e.category, e.video_path, p.username, p.verified
  from events e join profiles p on p.id = e.organizer_id
  where e.status = 'published' and e.visibility = 'public' and e.ends_at > now()
    and (_q is null or _q = '' or e.title ilike '%' || _q || '%' or e.venue ilike '%' || _q || '%')
    and (_school is null or _school = '' or e.school ilike '%' || _school || '%' or e.venue ilike '%' || _school || '%')
    and (_category is null or _category = '' or e.category = _category)
    and (_price = 'all'
      or (_price = 'free' and exists(select 1 from ticket_types t where t.event_id = e.id and t.price_kobo = 0))
      or (_price = 'paid' and exists(select 1 from ticket_types t where t.event_id = e.id and t.price_kobo > 0)))
  order by e.starts_at
  limit least(coalesce(_limit, 50), 100)
$$;
grant execute on function public.discover_events(text, text, text, int, text) to anon, authenticated;

-- 3. Waitlist ---------------------------------------------------------------------------------
-- When a ticket frees up, the first person waiting gets 30 minutes to buy it (a "hold").
create table if not exists public.event_waitlist (
  ticket_type_id uuid not null references public.ticket_types(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  hold_until timestamptz,
  notified_at timestamptz,
  status text not null default 'waiting' check (status in ('waiting','offered','expired','done')),
  primary key (ticket_type_id, user_id)
);
create index if not exists event_waitlist_queue_idx on public.event_waitlist(ticket_type_id, status, created_at);
create index if not exists event_waitlist_user_idx on public.event_waitlist(user_id);
create index if not exists event_waitlist_event_idx on public.event_waitlist(event_id);
alter table public.event_waitlist enable row level security;
revoke all on public.event_waitlist from anon, authenticated;
grant select on public.event_waitlist to authenticated;
create policy event_waitlist_mine on public.event_waitlist for select to authenticated using (user_id = (select auth.uid()));

-- tickets taken = issued + checkouts in progress + other people's holds
drop function if exists public.tickets_taken(uuid);
create function public.tickets_taken(_type uuid, _for uuid default null) returns int
language sql stable security definer set search_path = public as $$
  select (select count(*) from tickets where ticket_type_id = _type and status <> 'cancelled')::int
       + (select count(*) from orders where ticket_type_id = _type and status = 'pending' and created_at > now() - interval '30 minutes')::int
       + (select count(*) from event_waitlist w where w.ticket_type_id = _type and w.status = 'offered' and w.hold_until > now()
            and w.user_id is distinct from coalesce(_for, auth.uid()))::int
$$;
grant execute on function public.tickets_taken(uuid, uuid) to anon, authenticated;

create or replace function public.create_order(_user uuid, _type uuid, _reference text, _ref text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t ticket_types; e events; em text; sub text;
begin
  select * into t from ticket_types where id = _type for update;
  if not found then raise exception 'Ticket not found'; end if;
  select * into e from events where id = t.event_id;
  if e.status <> 'published' or e.ends_at < now() then raise exception 'This event is not open'; end if;
  if t.price_kobo <= 0 then raise exception 'This ticket is free'; end if;
  if t.sales_end is not null and t.sales_end < now() then raise exception 'Ticket sales have closed'; end if;
  if tickets_taken(_type, _user) >= t.quantity then raise exception 'Sold out'; end if;
  select email into em from auth.users where id = _user;
  select subaccount_code into sub from organizer_payouts where user_id = e.organizer_id;
  insert into orders(reference, user_id, event_id, ticket_type_id, amount_kobo, fee_kobo, referrer_id)
  values (_reference, _user, t.event_id, _type, t.price_kobo, round(t.price_kobo * 0.04), ref_user(_ref, _user));
  return jsonb_build_object('amount_kobo', t.price_kobo, 'email', em, 'event_title', e.title, 'event_id', e.id, 'ticket_name', t.name, 'subaccount', sub);
end $$;

-- getting a ticket ends your place in that line
create or replace function public.waitlist_done() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update event_waitlist set status = 'done' where ticket_type_id = new.ticket_type_id and user_id = new.user_id;
  return new;
end $$;
drop trigger if exists tickets_waitlist_done on public.tickets;
create trigger tickets_waitlist_done after insert on public.tickets for each row execute function public.waitlist_done();

create or replace function public.join_waitlist(_type uuid, _on boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); t ticket_types; pos int;
begin
  select * into t from ticket_types where id = _type;
  if not found then raise exception 'Ticket not found'; end if;
  if not _on then delete from event_waitlist where ticket_type_id = _type and user_id = uid; return jsonb_build_object('on', false); end if;
  if not exists (select 1 from events where id = t.event_id and status = 'published' and ends_at > now()) then raise exception 'This event is not open'; end if;
  if exists (select 1 from tickets where ticket_type_id = _type and user_id = uid and status = 'valid') then raise exception 'You already have this ticket'; end if;
  insert into event_waitlist(ticket_type_id, event_id, user_id) values (_type, t.event_id, uid)
    on conflict (ticket_type_id, user_id) do update set status = 'waiting', hold_until = null, created_at = now()
      where event_waitlist.status in ('expired','done');
  select count(*) into pos from event_waitlist w where w.ticket_type_id = _type and w.status = 'waiting'
    and w.created_at <= (select created_at from event_waitlist where ticket_type_id = _type and user_id = uid);
  return jsonb_build_object('on', true, 'position', pos);
end $$;
revoke execute on function public.join_waitlist(uuid, boolean) from public, anon;
grant execute on function public.join_waitlist(uuid, boolean) to authenticated;

create or replace function public.my_waitlist(_event uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(w.ticket_type_id, jsonb_build_object('status', w.status, 'hold_until', w.hold_until,
    'position', (select count(*) from event_waitlist x where x.ticket_type_id = w.ticket_type_id and x.status = 'waiting' and x.created_at <= w.created_at))), '{}'::jsonb)
  from event_waitlist w where w.event_id = _event and w.user_id = auth.uid() and w.status in ('waiting','offered');
$$;
revoke execute on function public.my_waitlist(uuid) from public, anon;
grant execute on function public.my_waitlist(uuid) to authenticated;

-- run by the scheduler (service role): free tickets go to the next people waiting
create or replace function public.process_waitlists() returns table(user_id uuid, event_id uuid, title text, ticket_name text, hold_until timestamptz)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare tt record; free int; w record;
begin
  update event_waitlist x set status = 'expired' where x.status = 'offered' and x.hold_until <= now();
  for tt in select distinct x.ticket_type_id from event_waitlist x where x.status = 'waiting' loop
    select greatest(t.quantity - tickets_taken(t.id, '00000000-0000-0000-0000-000000000000'::uuid), 0) into free from ticket_types t where t.id = tt.ticket_type_id;
    for w in select x.* from event_waitlist x join events e on e.id = x.event_id and e.status = 'published' and e.ends_at > now()
             where x.ticket_type_id = tt.ticket_type_id and x.status = 'waiting' order by x.created_at limit coalesce(free, 0) loop
      update event_waitlist x set status = 'offered', hold_until = now() + interval '30 minutes', notified_at = now()
        where x.ticket_type_id = w.ticket_type_id and x.user_id = w.user_id;
      return query select w.user_id, w.event_id, e.title, t.name, now() + interval '30 minutes'
        from events e join ticket_types t on t.id = w.ticket_type_id where e.id = w.event_id;
    end loop;
  end loop;
end $$;
revoke execute on function public.process_waitlists() from public, anon, authenticated;

-- 4. Reminders 24 hours and 1 hour before ------------------------------------------------------
create table if not exists public.event_reminders_sent (
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('day','hour')),
  sent_at timestamptz not null default now(),
  primary key (event_id, user_id, kind)
);
create index if not exists event_reminders_sent_user_idx on public.event_reminders_sent(user_id);
alter table public.event_reminders_sent enable row level security;
revoke all on public.event_reminders_sent from anon, authenticated;

create or replace function public.due_reminders() returns table(user_id uuid, event_id uuid, title text, starts_at timestamptz, venue text, kind text)
language sql volatile security definer set search_path = public as $$
  with due as (
    select distinct t.user_id, e.id event_id, e.title, e.starts_at, e.venue,
      case when e.starts_at <= now() + interval '75 minutes' then 'hour' else 'day' end kind
    from tickets t join events e on e.id = t.event_id
    where t.status = 'valid' and e.status = 'published' and e.starts_at > now() and e.starts_at <= now() + interval '24 hours'
  ), fresh as (
    insert into event_reminders_sent(event_id, user_id, kind)
    select d.event_id, d.user_id, d.kind from due d
    where not (d.kind = 'day' and d.starts_at <= now() + interval '3 hours') -- too late for "tomorrow"
    on conflict do nothing
    returning event_reminders_sent.event_id, event_reminders_sent.user_id, event_reminders_sent.kind
  )
  select d.user_id, d.event_id, d.title, d.starts_at, d.venue, d.kind from due d join fresh f using (event_id, user_id, kind);
$$;
revoke execute on function public.due_reminders() from public, anon, authenticated;

-- 5. Ticket transfer to a friend's @username ----------------------------------------------------
create table if not exists public.ticket_transfers (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  from_user uuid not null references public.profiles(id) on delete cascade,
  to_user uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists ticket_transfers_ticket_idx on public.ticket_transfers(ticket_id);
create index if not exists ticket_transfers_from_idx on public.ticket_transfers(from_user);
create index if not exists ticket_transfers_to_idx on public.ticket_transfers(to_user);
alter table public.ticket_transfers enable row level security;
revoke all on public.ticket_transfers from anon, authenticated;

create or replace function public.transfer_ticket(_ticket uuid, _to text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); t tickets; e events; dest profiles;
begin
  select * into t from tickets where id = _ticket for update;
  if not found or t.user_id <> uid then raise exception 'Ticket not found'; end if;
  if t.status <> 'valid' then raise exception 'This ticket can''t be sent'; end if;
  if t.checked_in_at is not null then raise exception 'This ticket was already used at the gate'; end if;
  select * into e from events where id = t.event_id;
  if e.ends_at < now() or e.status <> 'published' then raise exception 'This event is over'; end if;
  select * into dest from profiles where username = lower(ltrim(btrim(coalesce(_to, '')), '@')) and deleted_at is null;
  if not found then raise exception 'No one on Porthio has that @username'; end if;
  if dest.id = uid then raise exception 'That''s you'; end if;
  if (select count(*) from ticket_transfers where ticket_id = _ticket) >= 3 then raise exception 'This ticket has been sent too many times'; end if;
  if over_limit('transfer', 10, interval '1 day') then raise exception 'You have sent a lot of tickets today'; end if;
  -- a new QR and backup code, so a screenshot of the old one stops working
  update tickets set user_id = dest.id, qr_token = gen_random_uuid(), code = unique_ticket_code(t.event_id) where id = t.id;
  insert into ticket_transfers(ticket_id, from_user, to_user) values (t.id, uid, dest.id);
  perform add_to_event_chat(t.event_id, dest.id);
  return jsonb_build_object('to_name', dest.display_name, 'to_username', dest.username);
end $$;
revoke execute on function public.transfer_ticket(uuid, text) from public, anon;
grant execute on function public.transfer_ticket(uuid, text) to authenticated;

-- 6. Sales per day for the organiser's sales page ---------------------------------------------
create or replace function public.event_sales_daily(_event uuid) returns table(day date, tickets int, gross_kobo bigint, checked_in int)
language sql stable security definer set search_path = public as $$
  select (t.created_at at time zone 'Africa/Lagos')::date, count(*)::int,
    coalesce(sum(case when o.status = 'paid' then o.amount_kobo else 0 end), 0)::bigint,
    count(t.checked_in_at)::int
  from tickets t left join orders o on o.id = t.order_id
  where t.event_id = _event and t.status = 'valid' and is_event_manager(_event)
  group by 1 order by 1;
$$;
revoke execute on function public.event_sales_daily(uuid) from public, anon;
grant execute on function public.event_sales_daily(uuid) to authenticated;

-- 7. Profiles and event pages show the verified tick ----------------------------------------
create or replace function public.event_detail(_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'event', to_jsonb(e),
    'organizer_name', p.display_name,
    'organizer_username', p.username,
    'organizer_verified', p.verified,
    'organizer_hosted', (select count(*) from events x where x.organizer_id = e.organizer_id and x.status = 'published'),
    'is_organizer', e.organizer_id = auth.uid(),
    'is_manager', is_event_manager(e.id),
    'can_scan', is_event_scanner(e.id),
    'saved', exists(select 1 from event_saves s where s.event_id = e.id and s.user_id = auth.uid()),
    'my_tickets', (select count(*) from tickets t where t.event_id = e.id and t.user_id = auth.uid() and t.status = 'valid'),
    'ticket_types', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'price_kobo', t.price_kobo,
        'quantity', t.quantity, 'sales_end', t.sales_end, 'remaining', greatest(t.quantity - tickets_taken(t.id), 0),
        'waiting', (select count(*) from event_waitlist w where w.ticket_type_id = t.id and w.status = 'waiting'))
        order by t.position, t.price_kobo) from ticket_types t where t.event_id = e.id), '[]'::jsonb))
  from events e join profiles p on p.id = e.organizer_id
  where e.id = _id and (e.status in ('published','cancelled') or is_event_scanner(e.id) or is_platform_admin())
$$;
