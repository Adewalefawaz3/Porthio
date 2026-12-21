-- =====================================================================
--  PORTHIO DATABASE  (run ONCE in a NEW Supabase project)
--  Supabase dashboard > SQL Editor > New query > paste all > Run
--  Creates: tables, security rules (RLS), functions, storage buckets,
--  realtime. Everyone's data stays in this Postgres database.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Lock down defaults: logged-out visitors can never write, and nobody
--    can TRUNCATE (TRUNCATE ignores row level security).
-- ---------------------------------------------------------------------
alter default privileges in schema public revoke truncate, references, trigger on tables from anon, authenticated;
alter default privileges in schema public revoke insert, update, delete on tables from anon;
alter default privileges in schema public revoke execute on functions from public, anon;

-- ---------------------------------------------------------------------
-- 1. TABLES
-- ---------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 60),
  school text check (school is null or char_length(school) <= 80),
  created_at timestamptz not null default now()
);

create table public.platform_admins (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 80),
  description text check (description is null or char_length(description) <= 500),
  owner_id uuid not null references public.profiles(id),
  join_mode text not null default 'approval' check (join_mode in ('auto','approval')),
  joining_paused boolean not null default false,
  posting text not null default 'everyone' check (posting in ('everyone','admins')),
  slow_mode_s int not null default 0 check (slow_mode_s in (0,10,30,60,300)),
  invite_code text not null unique,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index groups_owner_idx on public.groups(owner_id);

create table public.group_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','member')),
  last_read_id bigint not null default 0,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index group_members_user_idx on public.group_members(user_id);

create table public.join_requests (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index join_requests_user_idx on public.join_requests(user_id);

create table public.group_bans (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  banned_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index group_bans_user_idx on public.group_bans(user_id);
create index group_bans_by_idx on public.group_bans(banned_by);

create table public.messages (
  id bigint generated always as identity primary key,
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  client_id uuid not null,
  kind text not null default 'text' check (kind in ('text','announcement','voice','file')),
  body text check (body is null or char_length(body) <= 4000),
  file_path text,
  file_name text,
  file_mime text,
  file_size bigint,
  duration_ms int,
  pinned_at timestamptz,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (group_id, user_id, client_id)
);
create index messages_group_idx on public.messages(group_id, id desc);
create index messages_user_idx on public.messages(user_id, created_at desc);

create table public.announcement_reads (
  message_id bigint not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
create index announcement_reads_user_idx on public.announcement_reads(user_id);

create table public.polls (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null,
  question text not null check (char_length(question) between 2 and 200),
  closed_at timestamptz,
  created_at timestamptz not null default now()
);
create index polls_group_idx on public.polls(group_id, created_at desc);
create index polls_creator_idx on public.polls(created_by);

create table public.poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.polls(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 80),
  position int not null default 0
);
create index poll_options_poll_idx on public.poll_options(poll_id);

create table public.poll_votes (
  poll_id uuid not null references public.polls(id) on delete cascade,
  option_id uuid not null references public.poll_options(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  voted_at timestamptz not null default now(),
  primary key (poll_id, user_id)
);
create index poll_votes_option_idx on public.poll_votes(option_id);
create index poll_votes_user_idx on public.poll_votes(user_id);

create table public.schedule_items (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 100),
  kind text not null default 'class' check (kind in ('class','test','deadline','event')),
  day_of_week smallint check (day_of_week between 0 and 6),
  on_date date,
  start_time time,
  end_time time,
  venue text check (venue is null or char_length(venue) <= 80),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check ((kind = 'class' and day_of_week is not null) or (kind <> 'class' and on_date is not null))
);
create index schedule_items_group_idx on public.schedule_items(group_id);
create index schedule_items_creator_idx on public.schedule_items(created_by);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null default auth.uid() references public.profiles(id),
  title text not null check (char_length(title) between 3 and 120),
  description text check (description is null or char_length(description) <= 4000),
  venue text check (venue is null or char_length(venue) <= 160),
  school text check (school is null or char_length(school) <= 80),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  poster_path text,
  visibility text not null default 'public' check (visibility in ('public','unlisted')),
  status text not null default 'draft' check (status in ('draft','published','cancelled')),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index events_organizer_idx on public.events(organizer_id);
create index events_listing_idx on public.events(status, visibility, starts_at);

create table public.ticket_types (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  price_kobo int not null default 0 check (price_kobo = 0 or price_kobo >= 10000),
  quantity int not null check (quantity between 1 and 100000),
  sales_end timestamptz,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index ticket_types_event_idx on public.ticket_types(event_id);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  user_id uuid not null references public.profiles(id),
  event_id uuid not null references public.events(id),
  ticket_type_id uuid not null references public.ticket_types(id),
  amount_kobo int not null check (amount_kobo > 0),
  fee_kobo int not null default 0,
  status text not null default 'pending' check (status in ('pending','paid','failed')),
  note text,
  ticket_id uuid,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create index orders_user_idx on public.orders(user_id);
create index orders_event_idx on public.orders(event_id);
create index orders_type_idx on public.orders(ticket_type_id, status, created_at);

create table public.tickets (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  ticket_type_id uuid not null references public.ticket_types(id),
  user_id uuid not null references public.profiles(id),
  order_id uuid references public.orders(id),
  code text not null,
  qr_token uuid not null unique default gen_random_uuid(),
  status text not null default 'valid' check (status in ('valid','cancelled','refunded')),
  checked_in_at timestamptz,
  checked_in_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (event_id, code)
);
create index tickets_user_idx on public.tickets(user_id);
create index tickets_type_idx on public.tickets(ticket_type_id);
create index tickets_order_idx on public.tickets(order_id);
create index tickets_checker_idx on public.tickets(checked_in_by);
alter table public.orders add constraint orders_ticket_fk foreign key (ticket_id) references public.tickets(id);
create index orders_ticket_idx on public.orders(ticket_id);

create table public.event_staff (
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
create index event_staff_user_idx on public.event_staff(user_id);

create table public.event_saves (
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
create index event_saves_user_idx on public.event_saves(user_id);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('message','group','event')),
  target_id text not null,
  reason text not null check (reason in ('spam','scam','harassment','inappropriate','other')),
  note text check (note is null or char_length(note) <= 500),
  snapshot jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open','resolved','dismissed')),
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create index reports_status_idx on public.reports(status, created_at desc);
create index reports_reporter_idx on public.reports(reporter_id);
create index reports_resolver_idx on public.reports(resolved_by);

create table public.attempt_log (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  kind text not null,
  created_at timestamptz not null default now()
);
create index attempt_log_idx on public.attempt_log(user_id, kind, created_at desc);

-- Row level security ON for every table (no policy = no access).
alter table public.profiles enable row level security;
alter table public.platform_admins enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.join_requests enable row level security;
alter table public.group_bans enable row level security;
alter table public.messages enable row level security;
alter table public.announcement_reads enable row level security;
alter table public.polls enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_votes enable row level security;
alter table public.schedule_items enable row level security;
alter table public.events enable row level security;
alter table public.ticket_types enable row level security;
alter table public.orders enable row level security;
alter table public.tickets enable row level security;
alter table public.event_staff enable row level security;
alter table public.event_saves enable row level security;
alter table public.reports enable row level security;
alter table public.attempt_log enable row level security;

revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
revoke insert, update, delete on all tables in schema public from anon;
-- Writes happen through the functions below, except the few tables granted further down.
revoke insert, update, delete on all tables in schema public from authenticated;
grant update (display_name, school) on public.profiles to authenticated;
grant insert, update, delete on public.schedule_items to authenticated;
grant insert (title, description, venue, school, starts_at, ends_at, poster_path, visibility, status) on public.events to authenticated;
grant update (title, description, venue, school, starts_at, ends_at, poster_path, visibility, status) on public.events to authenticated;
grant insert, update, delete on public.ticket_types to authenticated;
grant insert, delete on public.event_saves to authenticated;

-- ---------------------------------------------------------------------
-- 2. HELPERS
-- ---------------------------------------------------------------------
-- Random code from a cryptographically random UUID. No 0/O/1/I/L.
create function public.gen_code(_len int) returns text
language plpgsql volatile set search_path = public as $$
declare chars text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; b bytea; res text := ''; i int := 0; idx int[] := array[0,1,2,3,4,5,9,10,11,12,13,14,15];
begin
  b := uuid_send(gen_random_uuid());
  while char_length(res) < _len loop
    if i >= array_length(idx, 1) then b := uuid_send(gen_random_uuid()); i := 0; end if;
    res := res || substr(chars, 1 + (get_byte(b, idx[i + 1]) % 31), 1);
    i := i + 1;
  end loop;
  return res;
end $$;

create function public.is_member(_group uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from group_members m join groups g on g.id = m.group_id
    where m.group_id = _group and m.user_id = auth.uid() and g.deleted_at is null)
$$;

create function public.is_admin(_group uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from group_members m join groups g on g.id = m.group_id
    where m.group_id = _group and m.user_id = auth.uid() and m.role in ('owner','admin') and g.deleted_at is null)
$$;

create function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from platform_admins where user_id = auth.uid())
$$;

create function public.shares_group(_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from group_members a join group_members b on a.group_id = b.group_id
    join groups g on g.id = a.group_id and g.deleted_at is null
    where a.user_id = auth.uid() and b.user_id = _user)
$$;

create function public.is_event_organizer(_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from events where id = _event and organizer_id = auth.uid())
$$;

create function public.is_event_manager(_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from events where id = _event and organizer_id = auth.uid())
      or exists(select 1 from event_staff where event_id = _event and user_id = auth.uid())
$$;

create function public.path_uuid(_name text) returns uuid
language plpgsql immutable set search_path = public as $$
declare seg text := split_part(coalesce(_name, ''), '/', 1);
begin
  if seg ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return seg::uuid; end if;
  return null;
end $$;

-- Returns true when the caller has done _kind too often; otherwise records it.
create function public.over_limit(_kind text, _max int, _window interval) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  select count(*) into n from attempt_log where user_id = auth.uid() and kind = _kind and created_at > now() - _window;
  if n >= _max then return true; end if;
  insert into attempt_log(user_id, kind) values (auth.uid(), _kind);
  return false;
end $$;

create function public.require_user() returns uuid
language plpgsql stable set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  return auth.uid();
end $$;

-- Tickets taken = issued (not cancelled) + unpaid orders from the last 30 minutes.
create function public.tickets_taken(_type uuid) returns int
language sql stable security definer set search_path = public as $$
  select (select count(*) from tickets where ticket_type_id = _type and status <> 'cancelled')::int
       + (select count(*) from orders where ticket_type_id = _type and status = 'pending' and created_at > now() - interval '30 minutes')::int
$$;

-- ---------------------------------------------------------------------
-- 3. NEW USER -> PROFILE
-- ---------------------------------------------------------------------
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare nm text;
begin
  nm := left(btrim(coalesce(nullif(new.raw_user_meta_data->>'display_name',''), nullif(new.raw_user_meta_data->>'full_name',''),
         nullif(new.raw_user_meta_data->>'name',''), split_part(coalesce(new.email,'student'),'@',1))), 60);
  if nm = '' then nm := 'Student'; end if;
  insert into public.profiles(id, display_name, school)
  values (new.id, nm, nullif(left(btrim(coalesce(new.raw_user_meta_data->>'school','')), 80), ''))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- 4. READ RULES (row level security policies)
-- ---------------------------------------------------------------------
create policy profiles_read on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.shares_group(id) or public.is_platform_admin());
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy admins_read on public.platform_admins for select to authenticated
  using (user_id = (select auth.uid()));

create policy groups_read on public.groups for select to authenticated
  using (public.is_member(id) or public.is_platform_admin());
create policy members_read on public.group_members for select to authenticated
  using (user_id = (select auth.uid()) or public.is_member(group_id));
create policy requests_read on public.join_requests for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin(group_id));
create policy bans_read on public.group_bans for select to authenticated
  using (public.is_admin(group_id));
create policy messages_read on public.messages for select to authenticated
  using (public.is_member(group_id));
create policy reads_read on public.announcement_reads for select to authenticated
  using (user_id = (select auth.uid()));
create policy polls_read on public.polls for select to authenticated
  using (public.is_member(group_id));
create policy options_read on public.poll_options for select to authenticated
  using (exists(select 1 from public.polls p where p.id = poll_id and public.is_member(p.group_id)));
create policy votes_read on public.poll_votes for select to authenticated
  using (user_id = (select auth.uid()));

create policy schedule_read on public.schedule_items for select to authenticated
  using (public.is_member(group_id));
create policy schedule_insert on public.schedule_items for insert to authenticated
  with check (public.is_admin(group_id) and created_by = (select auth.uid()));
create policy schedule_update on public.schedule_items for update to authenticated
  using (public.is_admin(group_id)) with check (public.is_admin(group_id));
create policy schedule_delete on public.schedule_items for delete to authenticated
  using (public.is_admin(group_id));

create policy events_read on public.events for select to anon, authenticated
  using (status = 'published' or organizer_id = (select auth.uid()) or public.is_event_manager(id) or public.is_platform_admin());
create policy events_insert on public.events for insert to authenticated
  with check (organizer_id = (select auth.uid()));
create policy events_update on public.events for update to authenticated
  using (organizer_id = (select auth.uid())) with check (organizer_id = (select auth.uid()));

create policy types_read on public.ticket_types for select to anon, authenticated
  using (exists(select 1 from public.events e where e.id = event_id and (e.status = 'published' or public.is_event_manager(e.id))));
create policy types_insert on public.ticket_types for insert to authenticated
  with check (public.is_event_organizer(event_id));
create policy types_update on public.ticket_types for update to authenticated
  using (public.is_event_organizer(event_id)) with check (public.is_event_organizer(event_id));
create policy types_delete on public.ticket_types for delete to authenticated
  using (public.is_event_organizer(event_id));

create policy orders_read on public.orders for select to authenticated
  using (user_id = (select auth.uid()) or public.is_event_organizer(event_id));
create policy tickets_read on public.tickets for select to authenticated
  using (user_id = (select auth.uid()) or public.is_event_manager(event_id));
create policy staff_read on public.event_staff for select to authenticated
  using (user_id = (select auth.uid()) or public.is_event_organizer(event_id));
create policy saves_read on public.event_saves for select to authenticated
  using (user_id = (select auth.uid()));
create policy saves_insert on public.event_saves for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy saves_delete on public.event_saves for delete to authenticated
  using (user_id = (select auth.uid()));
create policy reports_read on public.reports for select to authenticated
  using (reporter_id = (select auth.uid()) or public.is_platform_admin());

-- ---------------------------------------------------------------------
-- 5. GROUP FUNCTIONS
-- ---------------------------------------------------------------------
create function public.create_group(_name text, _description text default null, _join_mode text default 'approval')
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); gid uuid; c text;
begin
  if over_limit('create_group', 10, interval '1 day') then raise exception 'You have created many groups today. Try again tomorrow.'; end if;
  if char_length(btrim(coalesce(_name,''))) < 2 then raise exception 'Give the group a name'; end if;
  if _join_mode not in ('auto','approval') then raise exception 'Invalid join setting'; end if;
  loop
    c := gen_code(8);
    exit when not exists(select 1 from groups where invite_code = c);
  end loop;
  insert into groups(name, description, owner_id, join_mode, invite_code)
  values (btrim(_name), nullif(btrim(coalesce(_description,'')),''), uid, _join_mode, c) returning id into gid;
  insert into group_members(group_id, user_id, role) values (gid, uid, 'owner');
  return gid;
end $$;

create function public.invite_preview(_code text)
returns table(group_id uuid, name text, description text, member_count int, join_mode text, joining_paused boolean, is_member boolean, has_request boolean)
language sql stable security definer set search_path = public as $$
  select g.id, g.name, g.description,
    (select count(*)::int from group_members m where m.group_id = g.id),
    g.join_mode, g.joining_paused,
    exists(select 1 from group_members m where m.group_id = g.id and m.user_id = auth.uid()),
    exists(select 1 from join_requests r where r.group_id = g.id and r.user_id = auth.uid())
  from groups g where g.invite_code = upper(btrim(_code)) and g.deleted_at is null
$$;

create function public.join_group(_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); g groups;
begin
  select * into g from groups where invite_code = upper(btrim(coalesce(_code,''))) and deleted_at is null;
  if not found then
    if over_limit('join_fail', 20, interval '10 minutes') then raise exception 'Too many wrong codes. Wait 10 minutes.'; end if;
    raise exception 'That link or code is not valid. Ask for a new one.';
  end if;
  if exists(select 1 from group_members where group_id = g.id and user_id = uid) then
    return jsonb_build_object('status','member','group_id',g.id);
  end if;
  if exists(select 1 from group_bans where group_id = g.id and user_id = uid) then raise exception 'You cannot join this group.'; end if;
  if g.joining_paused then raise exception 'This group is not accepting new members right now.'; end if;
  if g.join_mode = 'auto' then
    insert into group_members(group_id, user_id, role) values (g.id, uid, 'member') on conflict do nothing;
    delete from join_requests where group_id = g.id and user_id = uid;
    return jsonb_build_object('status','member','group_id',g.id);
  end if;
  insert into join_requests(group_id, user_id) values (g.id, uid) on conflict do nothing;
  return jsonb_build_object('status','requested','group_id',g.id);
end $$;

create function public.cancel_join_request(_group uuid) returns void
language sql security definer set search_path = public as $$
  delete from join_requests where group_id = _group and user_id = auth.uid()
$$;

create function public.my_join_requests() returns table(group_id uuid, name text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select g.id, g.name, r.created_at from join_requests r join groups g on g.id = r.group_id and g.deleted_at is null
  where r.user_id = auth.uid() order by r.created_at desc
$$;

create function public.group_requests(_group uuid) returns table(user_id uuid, display_name text, school text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin(_group) then raise exception 'Only group admins can see requests'; end if;
  return query select r.user_id, p.display_name, p.school, r.created_at
    from join_requests r join profiles p on p.id = r.user_id where r.group_id = _group order by r.created_at;
end $$;

create function public.decide_request(_group uuid, _user uuid, _approve boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_user();
  if not is_admin(_group) then raise exception 'Only group admins can do that'; end if;
  if not exists(select 1 from join_requests where group_id = _group and user_id = _user) then raise exception 'Request not found'; end if;
  delete from join_requests where group_id = _group and user_id = _user;
  if _approve then insert into group_members(group_id, user_id, role) values (_group, _user, 'member') on conflict do nothing; end if;
end $$;

create function public.approve_all(_group uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform require_user();
  if not is_admin(_group) then raise exception 'Only group admins can do that'; end if;
  insert into group_members(group_id, user_id, role)
    select group_id, user_id, 'member' from join_requests where group_id = _group on conflict do nothing;
  get diagnostics n = row_count;
  delete from join_requests where group_id = _group;
  return n;
end $$;

create function public.update_group(_group uuid, _name text default null, _description text default null,
  _join_mode text default null, _joining_paused boolean default null, _posting text default null, _slow_mode_s int default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform require_user();
  if not is_admin(_group) then raise exception 'Only group admins can change settings'; end if;
  if _name is not null and char_length(btrim(_name)) < 2 then raise exception 'Name is too short'; end if;
  update groups set
    name = coalesce(nullif(btrim(_name),''), name),
    description = case when _description is null then description else nullif(btrim(_description),'') end,
    join_mode = coalesce(_join_mode, join_mode),
    joining_paused = coalesce(_joining_paused, joining_paused),
    posting = coalesce(_posting, posting),
    slow_mode_s = coalesce(_slow_mode_s, slow_mode_s)
  where id = _group;
end $$;

create function public.rotate_invite(_group uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  perform require_user();
  if not is_admin(_group) then raise exception 'Only group admins can reset the link'; end if;
  loop
    c := gen_code(8);
    exit when not exists(select 1 from groups where invite_code = c);
  end loop;
  update groups set invite_code = c where id = _group;
  return c;
end $$;

create function public.set_member_role(_group uuid, _user uuid, _role text) returns void
language plpgsql security definer set search_path = public as $$
declare my_role text; their_role text;
begin
  perform require_user();
  select role into my_role from group_members where group_id = _group and user_id = auth.uid();
  if my_role is distinct from 'owner' then raise exception 'Only the owner can change admins'; end if;
  if _role not in ('admin','member') then raise exception 'Invalid role'; end if;
  select role into their_role from group_members where group_id = _group and user_id = _user;
  if their_role is null then raise exception 'Member not found'; end if;
  if their_role = 'owner' then raise exception 'Use transfer ownership instead'; end if;
  update group_members set role = _role where group_id = _group and user_id = _user;
end $$;

create function public.transfer_ownership(_group uuid, _user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_user();
  if not exists(select 1 from group_members where group_id = _group and user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can do that'; end if;
  if not exists(select 1 from group_members where group_id = _group and user_id = _user) or _user = auth.uid() then
    raise exception 'Pick another member of this group'; end if;
  update group_members set role = 'admin' where group_id = _group and user_id = auth.uid();
  update group_members set role = 'owner' where group_id = _group and user_id = _user;
  update groups set owner_id = _user where id = _group;
end $$;

create function public.remove_member(_group uuid, _user uuid, _ban boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare my_role text; their_role text;
begin
  perform require_user();
  select role into my_role from group_members where group_id = _group and user_id = auth.uid();
  if my_role is null or my_role = 'member' then raise exception 'Only group admins can do that'; end if;
  if _user = auth.uid() then raise exception 'Use Leave group instead'; end if;
  select role into their_role from group_members where group_id = _group and user_id = _user;
  if their_role = 'owner' then raise exception 'The owner cannot be removed'; end if;
  if their_role = 'admin' and my_role <> 'owner' then raise exception 'Only the owner can remove an admin'; end if;
  delete from group_members where group_id = _group and user_id = _user;
  delete from join_requests where group_id = _group and user_id = _user;
  if _ban then
    insert into group_bans(group_id, user_id, banned_by) values (_group, _user, auth.uid()) on conflict do nothing;
  end if;
end $$;

create function public.unban_member(_group uuid, _user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_user();
  if not is_admin(_group) then raise exception 'Only group admins can do that'; end if;
  delete from group_bans where group_id = _group and user_id = _user;
end $$;

create function public.group_bans_list(_group uuid) returns table(user_id uuid, display_name text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin(_group) then raise exception 'Only group admins can see this'; end if;
  return query select b.user_id, p.display_name, b.created_at from group_bans b join profiles p on p.id = b.user_id
    where b.group_id = _group order by b.created_at desc;
end $$;

create function public.leave_group(_group uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r text; others int;
begin
  perform require_user();
  select role into r from group_members where group_id = _group and user_id = auth.uid();
  if r is null then return; end if;
  if r = 'owner' then
    select count(*) into others from group_members where group_id = _group and user_id <> auth.uid();
    if others > 0 then raise exception 'Make another member the owner first (Members > Make owner)'; end if;
    update groups set deleted_at = now() where id = _group;
  end if;
  delete from group_members where group_id = _group and user_id = auth.uid();
end $$;

create function public.delete_group(_group uuid, _confirm_name text) returns void
language plpgsql security definer set search_path = public as $$
declare g groups;
begin
  perform require_user();
  select * into g from groups where id = _group and deleted_at is null;
  if not found then raise exception 'Group not found'; end if;
  if g.owner_id <> auth.uid() and not is_platform_admin() then raise exception 'Only the owner can delete this group'; end if;
  if btrim(coalesce(_confirm_name,'')) <> g.name then raise exception 'The name you typed does not match'; end if;
  update groups set deleted_at = now() where id = _group;
end $$;

create function public.my_groups()
returns table(id uuid, name text, description text, role text, member_count int, unread int, pending_requests int,
  last_body text, last_kind text, last_at timestamptz, last_sender text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select g.id, g.name, g.description, m.role,
    (select count(*)::int from group_members x where x.group_id = g.id),
    (select count(*)::int from (select 1 from messages mm where mm.group_id = g.id and mm.id > m.last_read_id
        and mm.deleted_at is null and mm.user_id <> m.user_id limit 100) u),
    case when m.role in ('owner','admin') then (select count(*)::int from join_requests r where r.group_id = g.id) else 0 end,
    lm.body, lm.kind, lm.created_at, lp.display_name, g.created_at
  from group_members m
  join groups g on g.id = m.group_id and g.deleted_at is null
  left join lateral (select mm.body, mm.kind, mm.created_at, mm.user_id from messages mm
     where mm.group_id = g.id and mm.deleted_at is null order by mm.id desc limit 1) lm on true
  left join profiles lp on lp.id = lm.user_id
  where m.user_id = auth.uid()
  order by coalesce(lm.created_at, g.created_at) desc
$$;

create function public.group_members_list(_group uuid)
returns table(user_id uuid, display_name text, school text, role text, joined_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_member(_group) then raise exception 'You are not in this group'; end if;
  return query select m.user_id, p.display_name, p.school, m.role, m.joined_at
    from group_members m join profiles p on p.id = m.user_id where m.group_id = _group
    order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end, lower(p.display_name);
end $$;

-- ---------------------------------------------------------------------
-- 6. MESSAGES
-- ---------------------------------------------------------------------
create function public.send_message(_group uuid, _client_id uuid, _kind text default 'text', _body text default null,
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
    if _kind = 'voice' and coalesce(_duration_ms,0) > 61000 then raise exception 'Voice notes can be up to 60 seconds'; end if;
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

create function public.delete_message(_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare msg messages;
begin
  perform require_user();
  select * into msg from messages where id = _id and deleted_at is null;
  if not found then raise exception 'Message not found'; end if;
  if msg.user_id <> auth.uid() and not is_admin(msg.group_id) and not is_platform_admin() then
    raise exception 'You cannot delete this message'; end if;
  update messages set deleted_at = now(), body = null, pinned_at = null, file_path = null, file_name = null where id = _id;
end $$;

create function public.pin_message(_id bigint, _pinned boolean) returns void
language plpgsql security definer set search_path = public as $$
declare gid uuid;
begin
  perform require_user();
  select group_id into gid from messages where id = _id and deleted_at is null;
  if gid is null or not is_admin(gid) then raise exception 'Only group admins can pin messages'; end if;
  update messages set pinned_at = case when _pinned then now() end where id = _id;
end $$;

create function public.mark_read(_group uuid, _last_id bigint) returns void
language sql security definer set search_path = public as $$
  update group_members set last_read_id = greatest(last_read_id, _last_id)
  where group_id = _group and user_id = auth.uid()
$$;

create function public.mark_announcements_read(_ids bigint[]) returns void
language sql security definer set search_path = public as $$
  insert into announcement_reads(message_id, user_id)
  select m.id, auth.uid() from messages m
  where m.id = any(_ids) and m.kind = 'announcement' and auth.uid() is not null and is_member(m.group_id)
  on conflict do nothing
$$;

create function public.announcement_read_counts(_group uuid) returns table(message_id bigint, reads int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin(_group) then raise exception 'Only group admins can see this'; end if;
  return query select m.id, (select count(*)::int from announcement_reads r where r.message_id = m.id)
    from messages m where m.group_id = _group and m.kind = 'announcement' and m.deleted_at is null;
end $$;

-- ---------------------------------------------------------------------
-- 7. POLLS
-- ---------------------------------------------------------------------
create function public.create_poll(_group uuid, _question text, _options text[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); g groups; r text; pid uuid; opt text; i int := 0; n int;
begin
  select * into g from groups where id = _group and deleted_at is null;
  select role into r from group_members where group_id = _group and user_id = uid;
  if r is null then raise exception 'You are not in this group'; end if;
  if g.posting = 'admins' and r = 'member' then raise exception 'Only admins can post in this group right now'; end if;
  if char_length(btrim(coalesce(_question,''))) < 2 then raise exception 'Write the question'; end if;
  select count(*) into n from unnest(_options) o where btrim(o) <> '';
  if n < 2 or n > 8 then raise exception 'A poll needs 2 to 8 options'; end if;
  insert into polls(group_id, created_by, question) values (_group, uid, btrim(_question)) returning id into pid;
  foreach opt in array _options loop
    continue when btrim(opt) = '';
    insert into poll_options(poll_id, label, position) values (pid, left(btrim(opt), 80), i);
    i := i + 1;
  end loop;
  return pid;
end $$;

create function public.vote_poll(_poll uuid, _option uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); p polls;
begin
  select * into p from polls where id = _poll;
  if not found or not is_member(p.group_id) then raise exception 'Poll not found'; end if;
  if p.closed_at is not null then raise exception 'This poll is closed'; end if;
  if not exists(select 1 from poll_options where id = _option and poll_id = _poll) then raise exception 'Invalid option'; end if;
  insert into poll_votes(poll_id, option_id, user_id) values (_poll, _option, uid)
  on conflict (poll_id, user_id) do update set option_id = excluded.option_id, voted_at = now();
end $$;

create function public.close_poll(_poll uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p polls;
begin
  perform require_user();
  select * into p from polls where id = _poll;
  if not found then raise exception 'Poll not found'; end if;
  if p.created_by is distinct from auth.uid() and not is_admin(p.group_id) then raise exception 'Only the poll creator or an admin can close it'; end if;
  update polls set closed_at = now() where id = _poll and closed_at is null;
end $$;

create function public.poll_results(_group uuid)
returns table(poll_id uuid, question text, created_by uuid, author text, created_at timestamptz, closed_at timestamptz,
  option_id uuid, label text, pos int, votes int, mine boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_member(_group) then raise exception 'You are not in this group'; end if;
  return query
    select p.id, p.question, p.created_by, pr.display_name, p.created_at, p.closed_at, o.id, o.label, o.position,
      (select count(*)::int from poll_votes v where v.option_id = o.id),
      exists(select 1 from poll_votes v where v.option_id = o.id and v.user_id = auth.uid())
    from polls p join poll_options o on o.poll_id = p.id left join profiles pr on pr.id = p.created_by
    where p.group_id = _group order by p.created_at desc, o.position;
end $$;

-- ---------------------------------------------------------------------
-- 8. TODAY (schedule across my groups, Lagos time)
-- ---------------------------------------------------------------------
create function public.my_today()
returns table(id uuid, group_id uuid, group_name text, title text, kind text, on_date date, start_time time, end_time time, venue text, section text)
language sql stable security definer set search_path = public as $$
  with t as (select (now() at time zone 'Africa/Lagos')::date as d)
  select s.id, s.group_id, g.name, s.title, s.kind, s.on_date, s.start_time, s.end_time, s.venue,
    case when s.on_date = t.d or (s.kind = 'class' and s.day_of_week = extract(dow from t.d)::int) then 'today' else 'upcoming' end
  from schedule_items s
  join group_members m on m.group_id = s.group_id and m.user_id = auth.uid()
  join groups g on g.id = s.group_id and g.deleted_at is null
  cross join t
  where (s.kind = 'class' and s.day_of_week = extract(dow from t.d)::int)
     or (s.kind <> 'class' and s.on_date between t.d and t.d + 7)
  order by coalesce(s.on_date, t.d), s.start_time nulls last
  limit 30
$$;

-- ---------------------------------------------------------------------
-- 9. REPORTS AND PLATFORM ADMIN
-- ---------------------------------------------------------------------
create function public.report_content(_type text, _target text, _reason text, _note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); snap jsonb := '{}'::jsonb; mid bigint;
begin
  if over_limit('report', 15, interval '1 hour') then raise exception 'Too many reports. Try again later.'; end if;
  if _type = 'message' then
    mid := _target::bigint;
    select jsonb_build_object('body', m.body, 'kind', m.kind, 'file_name', m.file_name, 'sender', p.display_name,
      'sender_id', m.user_id, 'group', g.name, 'group_id', g.id, 'sent_at', m.created_at) into snap
    from messages m join profiles p on p.id = m.user_id join groups g on g.id = m.group_id
    where m.id = mid and is_member(m.group_id);
  elsif _type = 'group' then
    select jsonb_build_object('name', g.name, 'description', g.description, 'owner', p.display_name, 'group_id', g.id,
      'members', (select count(*) from group_members x where x.group_id = g.id)) into snap
    from groups g join profiles p on p.id = g.owner_id where g.id = _target::uuid and is_member(g.id);
  elsif _type = 'event' then
    select jsonb_build_object('title', e.title, 'organizer', p.display_name, 'event_id', e.id, 'starts_at', e.starts_at) into snap
    from events e join profiles p on p.id = e.organizer_id where e.id = _target::uuid and e.status = 'published';
  else
    raise exception 'Invalid report';
  end if;
  if snap is null then raise exception 'Nothing to report'; end if;
  insert into reports(reporter_id, target_type, target_id, reason, note, snapshot)
  values (uid, _type, _target, _reason, nullif(left(btrim(coalesce(_note,'')),500),''), snap);
end $$;

create function public.admin_reports(_status text default 'open')
returns table(id uuid, target_type text, target_id text, reason text, note text, snapshot jsonb, status text,
  reporter text, created_at timestamptz, resolved_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'Admins only'; end if;
  return query select r.id, r.target_type, r.target_id, r.reason, r.note, r.snapshot, r.status, p.display_name, r.created_at, r.resolved_at
    from reports r join profiles p on p.id = r.reporter_id
    where (_status = 'all' or r.status = _status) order by r.created_at desc limit 200;
end $$;

-- _action: none | delete_message | remove_group | cancel_event
create function public.resolve_report(_id uuid, _status text, _action text default 'none') returns void
language plpgsql security definer set search_path = public as $$
declare r reports;
begin
  if not is_platform_admin() then raise exception 'Admins only'; end if;
  if _status not in ('resolved','dismissed') then raise exception 'Invalid status'; end if;
  select * into r from reports where id = _id;
  if not found then raise exception 'Report not found'; end if;
  if _action = 'delete_message' and r.target_type = 'message' then
    update messages set deleted_at = now(), body = null, pinned_at = null, file_path = null, file_name = null where id = r.target_id::bigint;
  elsif _action = 'remove_group' and r.target_type = 'group' then
    update groups set deleted_at = now() where id = r.target_id::uuid;
  elsif _action = 'remove_group' and r.target_type = 'message' then
    update groups set deleted_at = now() where id = (r.snapshot->>'group_id')::uuid;
  elsif _action = 'cancel_event' and r.target_type = 'event' then
    update events set status = 'cancelled' where id = r.target_id::uuid;
  end if;
  update reports set status = _status, resolved_by = auth.uid(), resolved_at = now()
  where id = _id or (target_type = r.target_type and target_id = r.target_id and status = 'open');
end $$;

-- ---------------------------------------------------------------------
-- 10. EVENTS AND TICKETS
-- ---------------------------------------------------------------------
create function public.discover_events(_q text default null, _school text default null, _price text default 'all', _limit int default 50)
returns table(id uuid, title text, starts_at timestamptz, ends_at timestamptz, venue text, school text, poster_path text,
  organizer_name text, min_price int, has_free boolean, sold_out boolean)
language sql stable security definer set search_path = public as $$
  select e.id, e.title, e.starts_at, e.ends_at, e.venue, e.school, e.poster_path, p.display_name,
    (select min(t.price_kobo) from ticket_types t where t.event_id = e.id),
    exists(select 1 from ticket_types t where t.event_id = e.id and t.price_kobo = 0),
    not exists(select 1 from ticket_types t where t.event_id = e.id and tickets_taken(t.id) < t.quantity)
  from events e join profiles p on p.id = e.organizer_id
  where e.status = 'published' and e.visibility = 'public' and e.ends_at > now()
    and (_q is null or _q = '' or e.title ilike '%' || _q || '%' or e.venue ilike '%' || _q || '%')
    and (_school is null or _school = '' or e.school ilike '%' || _school || '%')
    and (_price = 'all'
      or (_price = 'free' and exists(select 1 from ticket_types t where t.event_id = e.id and t.price_kobo = 0))
      or (_price = 'paid' and exists(select 1 from ticket_types t where t.event_id = e.id and t.price_kobo > 0)))
  order by e.starts_at
  limit least(coalesce(_limit, 50), 100)
$$;

create function public.event_detail(_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'event', to_jsonb(e),
    'organizer_name', p.display_name,
    'is_organizer', e.organizer_id = auth.uid(),
    'is_manager', is_event_manager(e.id),
    'saved', exists(select 1 from event_saves s where s.event_id = e.id and s.user_id = auth.uid()),
    'my_tickets', (select count(*) from tickets t where t.event_id = e.id and t.user_id = auth.uid() and t.status = 'valid'),
    'ticket_types', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'price_kobo', t.price_kobo,
        'quantity', t.quantity, 'sales_end', t.sales_end, 'remaining', greatest(t.quantity - tickets_taken(t.id), 0))
        order by t.position, t.price_kobo) from ticket_types t where t.event_id = e.id), '[]'::jsonb))
  from events e join profiles p on p.id = e.organizer_id
  where e.id = _id and (e.status in ('published','cancelled') or is_event_manager(e.id) or is_platform_admin())
$$;

create function public.unique_ticket_code(_event uuid) returns text
language plpgsql volatile set search_path = public as $$
declare c text;
begin
  loop
    c := gen_code(6);
    exit when not exists(select 1 from tickets where event_id = _event and code = c);
  end loop;
  return c;
end $$;

create function public.claim_free_ticket(_type uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); t ticket_types; e events; tid uuid;
begin
  select * into t from ticket_types where id = _type for update;
  if not found then raise exception 'Ticket not found'; end if;
  select * into e from events where id = t.event_id;
  if e.status <> 'published' then raise exception 'This event is not open'; end if;
  if e.ends_at < now() then raise exception 'This event has ended'; end if;
  if t.price_kobo > 0 then raise exception 'This ticket is not free'; end if;
  if t.sales_end is not null and t.sales_end < now() then raise exception 'Ticket sales have closed'; end if;
  if exists(select 1 from tickets where ticket_type_id = _type and user_id = uid and status = 'valid') then
    raise exception 'You already have this ticket. See My tickets.'; end if;
  if tickets_taken(_type) >= t.quantity then raise exception 'Sold out'; end if;
  insert into tickets(event_id, ticket_type_id, user_id, code) values (t.event_id, _type, uid, unique_ticket_code(t.event_id))
  returning id into tid;
  return tid;
end $$;

-- Called by the payment server (service role) only.
create function public.create_order(_user uuid, _type uuid, _reference text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t ticket_types; e events; em text;
begin
  select * into t from ticket_types where id = _type for update;
  if not found then raise exception 'Ticket not found'; end if;
  select * into e from events where id = t.event_id;
  if e.status <> 'published' or e.ends_at < now() then raise exception 'This event is not open'; end if;
  if t.price_kobo <= 0 then raise exception 'This ticket is free'; end if;
  if t.sales_end is not null and t.sales_end < now() then raise exception 'Ticket sales have closed'; end if;
  if tickets_taken(_type) >= t.quantity then raise exception 'Sold out'; end if;
  select email into em from auth.users where id = _user;
  insert into orders(reference, user_id, event_id, ticket_type_id, amount_kobo, fee_kobo)
  values (_reference, _user, t.event_id, _type, t.price_kobo, round(t.price_kobo * 0.05));
  return jsonb_build_object('amount_kobo', t.price_kobo, 'email', em, 'event_title', e.title, 'event_id', e.id, 'ticket_name', t.name);
end $$;

-- Called by the payment server (service role) only, after Paystack confirms.
-- One transaction: either the order is paid AND has a ticket, or nothing changes.
create function public.fulfil_order(_reference text, _amount_kobo int, _currency text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o orders; tid uuid;
begin
  select * into o from orders where reference = _reference for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'unknown order'); end if;
  if o.ticket_id is not null then return jsonb_build_object('ok', true, 'ticket_id', o.ticket_id, 'event_id', o.event_id); end if;
  if _currency <> 'NGN' or _amount_kobo <> o.amount_kobo then
    update orders set status = 'failed', note = 'amount or currency mismatch' where id = o.id;
    return jsonb_build_object('ok', false, 'reason', 'amount mismatch');
  end if;
  insert into tickets(event_id, ticket_type_id, user_id, order_id, code)
  values (o.event_id, o.ticket_type_id, o.user_id, o.id, unique_ticket_code(o.event_id)) returning id into tid;
  update orders set status = 'paid', paid_at = now(), ticket_id = tid, note = null where id = o.id;
  return jsonb_build_object('ok', true, 'ticket_id', tid, 'event_id', o.event_id);
end $$;

create function public.my_tickets()
returns table(id uuid, event_id uuid, title text, starts_at timestamptz, ends_at timestamptz, venue text, poster_path text,
  event_status text, type_name text, price_kobo int, code text, qr_token uuid, status text, checked_in_at timestamptz, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select t.id, e.id, e.title, e.starts_at, e.ends_at, e.venue, e.poster_path, e.status, tt.name, tt.price_kobo,
    t.code, t.qr_token, t.status, t.checked_in_at, t.created_at
  from tickets t join events e on e.id = t.event_id join ticket_types tt on tt.id = t.ticket_type_id
  where t.user_id = auth.uid()
  order by e.starts_at desc
$$;

create function public.check_in(_event uuid, _token text) returns jsonb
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
  if not found then return jsonb_build_object('result', 'invalid'); end if;
  select display_name into nm from profiles where id = t.user_id;
  select name into tn from ticket_types where id = t.ticket_type_id;
  if t.status <> 'valid' then return jsonb_build_object('result', 'cancelled', 'name', nm, 'ticket', tn); end if;
  if t.checked_in_at is not null then
    return jsonb_build_object('result', 'already', 'name', nm, 'ticket', tn, 'checked_in_at', t.checked_in_at); end if;
  update tickets set checked_in_at = now(), checked_in_by = auth.uid() where id = t.id;
  return jsonb_build_object('result', 'ok', 'name', nm, 'ticket', tn, 'code', t.code);
end $$;

create function public.event_attendees(_event uuid)
returns table(ticket_id uuid, display_name text, type_name text, code text, status text, checked_in_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_event_manager(_event) then raise exception 'Only the organizer and helpers can see this'; end if;
  return query select t.id, p.display_name, tt.name, t.code, t.status, t.checked_in_at, t.created_at
    from tickets t join profiles p on p.id = t.user_id join ticket_types tt on tt.id = t.ticket_type_id
    where t.event_id = _event order by t.created_at;
end $$;

create function public.event_sales(_event uuid)
returns table(type_id uuid, name text, price_kobo int, quantity int, issued int, checked_in int, gross_kobo bigint, fee_kobo bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_event_organizer(_event) and not is_platform_admin() then raise exception 'Only the organizer can see sales'; end if;
  return query select tt.id, tt.name, tt.price_kobo, tt.quantity,
    (select count(*)::int from tickets t where t.ticket_type_id = tt.id and t.status = 'valid'),
    (select count(*)::int from tickets t where t.ticket_type_id = tt.id and t.checked_in_at is not null),
    coalesce((select sum(o.amount_kobo) from orders o where o.ticket_type_id = tt.id and o.status = 'paid'), 0)::bigint,
    coalesce((select sum(o.fee_kobo) from orders o where o.ticket_type_id = tt.id and o.status = 'paid'), 0)::bigint
  from ticket_types tt where tt.event_id = _event order by tt.position, tt.price_kobo;
end $$;

create function public.add_event_staff(_event uuid, _email text) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid; nm text;
begin
  perform require_user();
  if not is_event_organizer(_event) then raise exception 'Only the organizer can add helpers'; end if;
  if over_limit('add_staff', 30, interval '1 hour') then raise exception 'Too many tries. Wait a bit.'; end if;
  select id into uid from auth.users where lower(email) = lower(btrim(_email));
  if uid is null then raise exception 'No account uses that email. Ask them to sign up first.'; end if;
  insert into event_staff(event_id, user_id) values (_event, uid) on conflict do nothing;
  select display_name into nm from profiles where id = uid;
  return nm;
end $$;

create function public.remove_event_staff(_event uuid, _user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_user();
  if not is_event_organizer(_event) then raise exception 'Only the organizer can remove helpers'; end if;
  delete from event_staff where event_id = _event and user_id = _user;
end $$;

create function public.event_staff_list(_event uuid) returns table(user_id uuid, display_name text, added_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_event_organizer(_event) then raise exception 'Only the organizer can see helpers'; end if;
  return query select s.user_id, p.display_name, s.added_at from event_staff s join profiles p on p.id = s.user_id
    where s.event_id = _event order by s.added_at;
end $$;

create function public.my_managed_events()
returns table(id uuid, title text, starts_at timestamptz, status text, is_organizer boolean)
language sql stable security definer set search_path = public as $$
  select e.id, e.title, e.starts_at, e.status, e.organizer_id = auth.uid()
  from events e where e.organizer_id = auth.uid()
     or exists(select 1 from event_staff s where s.event_id = e.id and s.user_id = auth.uid())
  order by e.starts_at desc
$$;

-- ---------------------------------------------------------------------
-- 11. FUNCTION PERMISSIONS
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated, service_role;
-- internal / server-only
revoke execute on function public.create_order(uuid, uuid, text) from authenticated;
revoke execute on function public.fulfil_order(text, int, text) from authenticated;
revoke execute on function public.handle_new_user() from authenticated;
revoke execute on function public.over_limit(text, int, interval) from authenticated;
-- needed by logged-out visitors (invite page, event pages, policies)
grant execute on function public.invite_preview(text) to anon;
grant execute on function public.discover_events(text, text, text, int) to anon;
grant execute on function public.event_detail(uuid) to anon;
grant execute on function public.is_event_manager(uuid) to anon;
grant execute on function public.is_platform_admin() to anon;
grant execute on function public.tickets_taken(uuid) to anon;

-- ---------------------------------------------------------------------
-- 12. FILE STORAGE (private group files, public event posters)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('group-files', 'group-files', false, 10485760, array[
  'image/jpeg','image/png','image/webp','image/gif','application/pdf','text/plain',
  'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/aac','audio/x-m4a'])
on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-posters', 'event-posters', true, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy "group files: members read" on storage.objects for select to authenticated
  using (bucket_id = 'group-files' and public.is_member(public.path_uuid(name)));
create policy "group files: members upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'group-files' and public.is_member(public.path_uuid(name)));
create policy "posters: organizer upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'event-posters' and public.is_event_organizer(public.path_uuid(name)));
create policy "posters: organizer update" on storage.objects for update to authenticated
  using (bucket_id = 'event-posters' and public.is_event_organizer(public.path_uuid(name)));
create policy "posters: organizer delete" on storage.objects for delete to authenticated
  using (bucket_id = 'event-posters' and public.is_event_organizer(public.path_uuid(name)));

-- ---------------------------------------------------------------------
-- 13. REALTIME (live chat, polls, join requests)
-- ---------------------------------------------------------------------
alter publication supabase_realtime add table public.messages, public.polls, public.join_requests;

-- =====================================================================
--  DONE. To make yourself platform admin (to review reports), sign up in
--  the app first, then run:
--    insert into public.platform_admins(user_id)
--    select id from auth.users where email = 'YOUR-EMAIL@example.com';
-- =====================================================================
