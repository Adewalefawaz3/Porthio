-- 2026-12-23: richer profiles, public profile pages, delete my account, Paystack test-mode checkout.

-- 1. Profile: short bio and social links -------------------------------------------------
alter table public.profiles add column if not exists bio text check (bio is null or char_length(bio) <= 160);
alter table public.profiles add column if not exists links jsonb not null default '{}'::jsonb
  check (jsonb_typeof(links) = 'object' and octet_length(links::text) <= 800);
alter table public.profiles add column if not exists deleted_at timestamptz;
grant update (bio, links) on public.profiles to authenticated;

-- Public profile (/u/:username). Never returns email. Anyone can open it, like an organiser page.
create or replace function public.public_profile(_username text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id, 'display_name', p.display_name, 'username', p.username, 'avatar_path', p.avatar_path,
    'bio', p.bio, 'school', p.school, 'links', p.links, 'joined', p.created_at,
    'is_me', p.id = auth.uid(),
    'shared_groups', case when auth.uid() is null or auth.uid() = p.id then 0 else (
      select count(distinct a.group_id) from group_members a join group_members b on a.group_id = b.group_id
      join groups g on g.id = a.group_id and g.deleted_at is null
      where a.user_id = auth.uid() and b.user_id = p.id) end,
    'hosted_count', (select count(*) from events e where e.organizer_id = p.id and e.status = 'published'),
    'events', coalesce((select jsonb_agg(to_jsonb(x) order by x.starts_at) from (
      select e.id, e.title, e.starts_at, e.poster_path, e.venue, e.category from events e
      where e.organizer_id = p.id and e.status = 'published' and e.visibility = 'public' and e.ends_at > now()
      order by e.starts_at limit 12) x), '[]'::jsonb)
  )
  from profiles p where p.username = lower(btrim(_username)) and p.deleted_at is null;
$$;
revoke all on function public.public_profile(text) from public;
grant execute on function public.public_profile(text) to anon, authenticated;

-- 2. Delete my account (called only by the delete-account edge function, with the service role) -------
create or replace function public.delete_account_data(_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record; heir uuid;
begin
  if exists (select 1 from events e where e.organizer_id = _user and e.status in ('published','pending') and e.ends_at > now()
             and exists (select 1 from tickets t where t.event_id = e.id and t.status = 'valid')) then
    raise exception 'You are hosting an upcoming event that has tickets. Cancel it or wait until it ends, then delete your account.';
  end if;
  -- hand groups to the next admin (or longest member); a group with nobody else in it is closed
  for r in select id from groups where owner_id = _user and deleted_at is null loop
    select user_id into heir from group_members where group_id = r.id and user_id <> _user
      order by (role = 'admin') desc, joined_at limit 1;
    if heir is null then update groups set deleted_at = now() where id = r.id;
    else update groups set owner_id = heir where id = r.id;
         update group_members set role = 'owner' where group_id = r.id and user_id = heir; end if;
  end loop;
  for r in select id from communities where owner_id = _user and deleted_at is null loop
    select user_id into heir from community_members where community_id = r.id and user_id <> _user
      order by (role = 'admin') desc, joined_at limit 1;
    if heir is null then update communities set deleted_at = now() where id = r.id;
    else update communities set owner_id = heir where id = r.id;
         update community_members set role = 'owner' where community_id = r.id and user_id = heir; end if;
  end loop;
  update events set status = 'cancelled' where organizer_id = _user and status in ('draft','pending','published') and ends_at > now();
  delete from group_members where user_id = _user;
  delete from community_members where user_id = _user;
  delete from join_requests where user_id = _user;
  delete from community_requests where user_id = _user;
  delete from event_staff where user_id = _user;
  delete from event_saves where user_id = _user;
  delete from organizer_payouts where user_id = _user;
  delete from session_meta where user_id = _user;
  delete from platform_admins where user_id = _user;
  update profiles set display_name = 'Deleted user', username = null, avatar_path = null, school = null,
    bio = null, links = '{}'::jsonb, promo_code = null, deleted_at = now() where id = _user;
end $$;
revoke all on function public.delete_account_data(uuid) from public, anon, authenticated;

-- 3. Paystack test mode: organisers (and Porthio admins) can run a real checkout with Paystack's
--    test keys. Test orders never issue tickets, never use up tickets and never count as sales.
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check
  check (status in ('pending','paid','failed','test_pending','test_paid','test_failed'));

create or replace function public.create_test_order(_user uuid, _type uuid, _reference text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t ticket_types; e events; em text;
begin
  select * into t from ticket_types where id = _type;
  if not found then raise exception 'Ticket not found'; end if;
  select * into e from events where id = t.event_id;
  if not (e.organizer_id = _user
          or exists (select 1 from event_staff where event_id = e.id and user_id = _user and role = 'helper')
          or exists (select 1 from platform_admins where user_id = _user)) then
    raise exception 'Only the organiser and helpers can run a test payment';
  end if;
  if t.price_kobo <= 0 then raise exception 'Pick a paid ticket to test'; end if;
  select email into em from auth.users where id = _user;
  insert into orders(reference, user_id, event_id, ticket_type_id, amount_kobo, fee_kobo, status, note)
  values (_reference, _user, t.event_id, _type, t.price_kobo, round(t.price_kobo * 0.04), 'test_pending', 'test');
  return jsonb_build_object('amount_kobo', t.price_kobo, 'email', em, 'event_title', e.title, 'event_id', e.id, 'ticket_name', t.name);
end $$;
revoke all on function public.create_test_order(uuid, uuid, text) from public, anon, authenticated;

create or replace function public.fulfil_test_order(_reference text, _amount_kobo integer, _currency text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  select * into o from orders where reference = _reference and status like 'test_%' for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'unknown order'); end if;
  if o.status = 'test_paid' then return jsonb_build_object('ok', true, 'test', true, 'event_id', o.event_id, 'amount_kobo', o.amount_kobo); end if;
  if _currency <> 'NGN' or _amount_kobo < o.amount_kobo then
    update orders set status = 'test_failed', note = 'test: amount or currency mismatch' where id = o.id;
    return jsonb_build_object('ok', false, 'test', true, 'reason', 'amount mismatch');
  end if;
  update orders set status = 'test_paid', paid_at = now(), note = 'test' where id = o.id;
  return jsonb_build_object('ok', true, 'test', true, 'event_id', o.event_id, 'amount_kobo', o.amount_kobo);
end $$;
revoke all on function public.fulfil_test_order(text, integer, text) from public, anon, authenticated;

-- organiser's own list of recent test payments (Manage → Overview)
create or replace function public.event_test_payments(_event uuid) returns table(reference text, ticket_name text, amount_kobo int, status text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select o.reference, tt.name, o.amount_kobo, o.status, o.created_at from orders o join ticket_types tt on tt.id = o.ticket_type_id
  where o.event_id = _event and o.status like 'test_%' and (is_event_manager(_event) or is_platform_admin())
  order by o.created_at desc limit 5;
$$;
revoke all on function public.event_test_payments(uuid) from public, anon;
grant execute on function public.event_test_payments(uuid) to authenticated;

-- 4. A test order can never become a real ticket (applied as 20261223b_fulfil_order_guard)
create or replace function public.fulfil_order(_reference text, _amount_kobo integer, _currency text)
 returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare o orders; tid uuid;
begin
  select * into o from orders where reference = _reference for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'unknown order'); end if;
  if o.status like 'test_%' then return jsonb_build_object('ok', false, 'reason', 'test order'); end if;
  if o.ticket_id is not null then return jsonb_build_object('ok', true, 'ticket_id', o.ticket_id, 'event_id', o.event_id); end if;
  if _currency <> 'NGN' or _amount_kobo < o.amount_kobo then
    update orders set status = 'failed', note = 'amount or currency mismatch' where id = o.id;
    return jsonb_build_object('ok', false, 'reason', 'amount mismatch');
  end if;
  insert into tickets(event_id, ticket_type_id, user_id, order_id, code, referrer_id)
  values (o.event_id, o.ticket_type_id, o.user_id, o.id, unique_ticket_code(o.event_id), o.referrer_id) returning id into tid;
  update orders set status = 'paid', paid_at = now(), ticket_id = tid, note = null where id = o.id;
  perform add_to_event_chat(o.event_id, o.user_id);
  return jsonb_build_object('ok', true, 'ticket_id', tid, 'event_id', o.event_id);
end $function$;
