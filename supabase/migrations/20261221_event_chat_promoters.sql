-- Porthio update: official event chats + promoter (referral) links.
-- Safe to run on a live database that already has schema.sql.

-- 1. OFFICIAL EVENT CHAT ------------------------------------------------
alter table public.events add column if not exists chat_group_id uuid references public.groups(id) on delete set null;
create index if not exists events_chat_idx on public.events(chat_group_id);

-- Adds a user to the event's chat if it exists (used after a ticket is issued).
create or replace function public.add_to_event_chat(_event uuid, _user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare gid uuid;
begin
  select chat_group_id into gid from events where id = _event;
  if gid is null or not exists(select 1 from groups where id = gid and deleted_at is null) then return; end if;
  if exists(select 1 from group_bans where group_id = gid and user_id = _user) then return; end if;
  insert into group_members(group_id, user_id, role) values (gid, _user, 'member') on conflict do nothing;
end $$;

-- Opens (creating on first use) the official chat. Only ticket holders, the organizer and helpers can join.
create or replace function public.open_event_chat(_event uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); e events; gid uuid; c text; r text;
begin
  select * into e from events where id = _event for update;
  if not found then raise exception 'Event not found'; end if;
  if not (is_event_manager(_event) or exists(select 1 from tickets where event_id = _event and user_id = uid and status = 'valid')) then
    raise exception 'Get a ticket to join the event chat'; end if;
  gid := e.chat_group_id;
  if gid is null or not exists(select 1 from groups where id = gid and deleted_at is null) then
    loop
      c := gen_code(8);
      exit when not exists(select 1 from groups where invite_code = c);
    end loop;
    insert into groups(name, description, owner_id, join_mode, joining_paused, invite_code)
    values (left(e.title, 80), left('Official chat for ticket holders of ' || e.title, 500), e.organizer_id, 'approval', true, c)
    returning id into gid;
    insert into group_members(group_id, user_id, role) values (gid, e.organizer_id, 'owner') on conflict do nothing;
    insert into group_members(group_id, user_id, role) select gid, s.user_id, 'admin' from event_staff s where s.event_id = _event on conflict do nothing;
    insert into group_members(group_id, user_id, role)
      select distinct gid, t.user_id, 'member' from tickets t where t.event_id = _event and t.status = 'valid' on conflict do nothing;
    update events set chat_group_id = gid where id = _event;
  end if;
  if exists(select 1 from group_bans where group_id = gid and user_id = uid) then raise exception 'You cannot join this chat'; end if;
  r := case when uid = e.organizer_id then 'owner' when is_event_manager(_event) then 'admin' else 'member' end;
  insert into group_members(group_id, user_id, role) values (gid, uid, r) on conflict do nothing;
  return gid;
end $$;

-- 2. PROMOTER LINKS -------------------------------------------------------
alter table public.profiles add column if not exists promo_code text unique;
alter table public.profiles alter column promo_code set default public.gen_code(7);
update public.profiles set promo_code = public.gen_code(7) where promo_code is null;
alter table public.tickets add column if not exists referrer_id uuid references public.profiles(id) on delete set null;
alter table public.orders add column if not exists referrer_id uuid references public.profiles(id) on delete set null;
create index if not exists tickets_referrer_idx on public.tickets(referrer_id);
create index if not exists orders_referrer_idx on public.orders(referrer_id);

create or replace function public.ref_user(_code text, _buyer uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select id from profiles where promo_code = upper(btrim(coalesce(_code, ''))) and id <> _buyer
$$;

drop function if exists public.claim_free_ticket(uuid);
create function public.claim_free_ticket(_type uuid, _ref text default null) returns uuid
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
  insert into tickets(event_id, ticket_type_id, user_id, code, referrer_id)
  values (t.event_id, _type, uid, unique_ticket_code(t.event_id), ref_user(_ref, uid))
  returning id into tid;
  perform add_to_event_chat(t.event_id, uid);
  return tid;
end $$;

drop function if exists public.create_order(uuid, uuid, text);
create function public.create_order(_user uuid, _type uuid, _reference text, _ref text default null)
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
  insert into orders(reference, user_id, event_id, ticket_type_id, amount_kobo, fee_kobo, referrer_id)
  values (_reference, _user, t.event_id, _type, t.price_kobo, round(t.price_kobo * 0.05), ref_user(_ref, _user));
  return jsonb_build_object('amount_kobo', t.price_kobo, 'email', em, 'event_title', e.title, 'event_id', e.id, 'ticket_name', t.name);
end $$;

create or replace function public.fulfil_order(_reference text, _amount_kobo int, _currency text)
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
  insert into tickets(event_id, ticket_type_id, user_id, order_id, code, referrer_id)
  values (o.event_id, o.ticket_type_id, o.user_id, o.id, unique_ticket_code(o.event_id), o.referrer_id) returning id into tid;
  update orders set status = 'paid', paid_at = now(), ticket_id = tid, note = null where id = o.id;
  perform add_to_event_chat(o.event_id, o.user_id);
  return jsonb_build_object('ok', true, 'ticket_id', tid, 'event_id', o.event_id);
end $$;

-- What my promo link has brought in, per event.
create or replace function public.my_promoter_stats()
returns table(event_id uuid, title text, starts_at timestamptz, tickets int, paid_kobo bigint)
language sql stable security definer set search_path = public as $$
  select e.id, e.title, e.starts_at, count(t.id)::int,
    coalesce(sum(o.amount_kobo) filter (where o.status = 'paid'), 0)::bigint
  from tickets t join events e on e.id = t.event_id left join orders o on o.id = t.order_id
  where t.referrer_id = auth.uid() and t.status = 'valid'
  group by e.id, e.title, e.starts_at order by e.starts_at desc
$$;

-- Organizer: who is bringing people to my event.
create or replace function public.event_promoters(_event uuid)
returns table(user_id uuid, display_name text, tickets int, paid_kobo bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_event_organizer(_event) and not is_platform_admin() then raise exception 'Only the organizer can see this'; end if;
  return query select p.id, p.display_name, count(t.id)::int,
      coalesce(sum(o.amount_kobo) filter (where o.status = 'paid'), 0)::bigint
    from tickets t join profiles p on p.id = t.referrer_id left join orders o on o.id = t.order_id
    where t.event_id = _event and t.status = 'valid'
    group by p.id, p.display_name order by 3 desc limit 100;
end $$;

-- 3. PERMISSIONS ----------------------------------------------------------
revoke execute on function public.add_to_event_chat(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.ref_user(text, uuid) from public, anon, authenticated;
revoke execute on function public.create_order(uuid, uuid, text, text) from public, anon, authenticated;
revoke execute on function public.fulfil_order(text, int, text) from public, anon, authenticated;
grant execute on function public.create_order(uuid, uuid, text, text) to service_role;
grant execute on function public.fulfil_order(text, int, text) to service_role;
revoke execute on function public.claim_free_ticket(uuid, text) from public, anon;
revoke execute on function public.open_event_chat(uuid) from public, anon;
revoke execute on function public.my_promoter_stats() from public, anon;
revoke execute on function public.event_promoters(uuid) from public, anon;
grant execute on function public.claim_free_ticket(uuid, text) to authenticated;
grant execute on function public.open_event_chat(uuid) to authenticated;
grant execute on function public.my_promoter_stats() to authenticated;
grant execute on function public.event_promoters(uuid) to authenticated;
