-- Porthio Ops: list every event, cancel it, or delete it for good.
create or replace function public.admin_events(_q text default null, _status text default null)
returns table(id uuid, title text, status text, starts_at timestamptz, ends_at timestamptz, venue text, category text, poster_path text,
              organizer_name text, organizer_username text, tickets int, paid_orders int, revenue_kobo bigint, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'Admins only'; end if;
  return query
  select e.id, e.title, e.status, e.starts_at, e.ends_at, e.venue, e.category, e.poster_path, p.display_name, p.username,
    (select count(*)::int from tickets t where t.event_id = e.id and t.status = 'valid'),
    (select count(*)::int from orders o where o.event_id = e.id and o.status = 'paid'),
    coalesce((select sum(o.amount_kobo) from orders o where o.event_id = e.id and o.status = 'paid'), 0)::bigint,
    e.created_at
  from events e join profiles p on p.id = e.organizer_id
  where (_status is null or _status = 'all' or e.status = _status)
    and (_q is null or _q = '' or e.title ilike '%' || _q || '%' or e.venue ilike '%' || _q || '%' or p.display_name ilike '%' || _q || '%' or p.username ilike '%' || _q || '%')
  order by e.created_at desc limit 200;
end $$;
revoke all on function public.admin_events(text, text) from public, anon;
grant execute on function public.admin_events(text, text) to authenticated;

create or replace function public.admin_set_event_status(_id uuid, _status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'Admins only'; end if;
  if _status not in ('draft','cancelled') then raise exception 'Use review to publish'; end if;
  update events set status = _status where id = _id;
end $$;
revoke all on function public.admin_set_event_status(uuid, text) from public, anon;
grant execute on function public.admin_set_event_status(uuid, text) to authenticated;

-- Delete for good. Refused when real money was paid: cancel instead so buyers are told, and refund on Paystack.
create or replace function public.admin_delete_event(_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare chat uuid;
begin
  if not is_platform_admin() then raise exception 'Admins only'; end if;
  if exists (select 1 from orders where event_id = _id and status = 'paid') then
    raise exception 'This event has paid tickets. Cancel it instead so buyers are told, and refund them on Paystack.';
  end if;
  select chat_group_id into chat from events where id = _id;
  delete from orders where event_id = _id;
  delete from events where id = _id;
  if chat is not null then update groups set deleted_at = now() where id = chat; end if;
end $$;
revoke all on function public.admin_delete_event(uuid) from public, anon;
grant execute on function public.admin_delete_event(uuid) to authenticated;
