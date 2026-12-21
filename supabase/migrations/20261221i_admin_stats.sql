-- Porthio update: analytics for platform admins (users, regions, devices, activity, money).

create or replace function public.admin_stats(_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
declare d int := greatest(7, least(coalesce(_days, 30), 365)); r jsonb;
begin
  if not is_platform_admin() then raise exception 'Admins only'; end if;

  with last_seen as (            -- each user's most recent sign-in (device + city)
    select distinct on (s.user_id) s.user_id, m.device_name, m.location, s.user_agent,
           greatest(s.updated_at, s.refreshed_at at time zone 'utc', s.created_at) as seen
    from auth.sessions s left join session_meta m on m.session_id = s.id
    order by s.user_id, m.location is null, greatest(s.updated_at, s.refreshed_at at time zone 'utc', s.created_at) desc
  ), activity as (
    select user_id, max(seen) seen from last_seen group by user_id
    union all select user_id, max(created_at) from messages group by user_id
  ), act as (select user_id, max(seen) seen from activity group by user_id),
  located as (
    select p.id, ls.location,
      nullif(btrim(split_part(ls.location, ',', array_length(string_to_array(ls.location, ','), 1))), '') as country,
      case when ls.location like '%,%' then nullif(btrim(split_part(ls.location, ',', 1)), '') end as city,
      case
        when coalesce(ls.device_name, ls.user_agent) ~* 'iphone|ipad' then 'iPhone / iPad'
        when coalesce(ls.device_name, ls.user_agent) ~* 'android|samsung|tecno|infinix|itel|redmi|xiaomi|oppo|vivo|realme|pixel' then 'Android'
        when coalesce(ls.device_name, ls.user_agent) ~* 'windows' then 'Windows'
        when coalesce(ls.device_name, ls.user_agent) ~* 'mac' then 'Mac'
        when ls.user_id is null then 'Unknown'
        else 'Other' end as device
    from profiles p left join last_seen ls on ls.user_id = p.id
  )
  select jsonb_build_object(
    'days', d,
    'users', jsonb_build_object(
      'total', (select count(*) from profiles),
      'today', (select count(*) from profiles where created_at >= date_trunc('day', now())),
      'week', (select count(*) from profiles where created_at > now() - interval '7 days'),
      'month', (select count(*) from profiles where created_at > now() - interval '30 days'),
      'active_day', (select count(*) from act where seen > now() - interval '1 day'),
      'active_week', (select count(*) from act where seen > now() - interval '7 days'),
      'active_month', (select count(*) from act where seen > now() - interval '30 days'),
      'online', (select count(distinct user_id) from last_seen where seen > now() - interval '10 minutes')
    ),
    'signups', (select coalesce(jsonb_agg(jsonb_build_object('d', to_char(day, 'YYYY-MM-DD'), 'n', n) order by day), '[]'::jsonb)
                from (select gs::date as day, (select count(*) from profiles where created_at::date = gs::date) n
                      from generate_series(current_date - (d - 1), current_date, interval '1 day') gs) x),
    'messages_daily', (select coalesce(jsonb_agg(jsonb_build_object('d', to_char(day, 'YYYY-MM-DD'), 'n', n) order by day), '[]'::jsonb)
                from (select gs::date as day, (select count(*) from messages where created_at::date = gs::date) n
                      from generate_series(current_date - (d - 1), current_date, interval '1 day') gs) x),
    'countries', (select coalesce(jsonb_agg(jsonb_build_object('name', coalesce(country, 'Unknown'), 'n', n) order by n desc), '[]'::jsonb)
                  from (select country, count(*) n from located group by country) x),
    'cities', (select coalesce(jsonb_agg(jsonb_build_object('name', city || coalesce(', ' || country, ''), 'n', n) order by n desc), '[]'::jsonb)
               from (select city, country, count(*) n from located where city is not null group by city, country order by n desc limit 15) x),
    'devices', (select coalesce(jsonb_agg(jsonb_build_object('name', device, 'n', n) order by n desc), '[]'::jsonb)
                from (select device, count(*) n from located group by device) x),
    'schools', (select coalesce(jsonb_agg(jsonb_build_object('name', school, 'n', n) order by n desc), '[]'::jsonb)
                from (select btrim(school) school, count(*) n from profiles where nullif(btrim(school), '') is not null group by btrim(school) order by n desc limit 10) x),
    'content', jsonb_build_object(
      'groups', (select count(*) from groups where deleted_at is null and community_id is null),
      'communities', (select count(*) from communities where deleted_at is null),
      'rooms', (select count(*) from groups where deleted_at is null and community_id is not null),
      'messages', (select count(*) from messages),
      'messages_today', (select count(*) from messages where created_at >= date_trunc('day', now())),
      'voice_notes', (select count(*) from messages where kind = 'voice'),
      'calls', (select count(*) from group_calls),
      'events', (select count(*) from events where status = 'published'),
      'tickets', (select count(*) from tickets where status = 'valid'),
      'revenue_kobo', (select coalesce(sum(amount_kobo), 0) from orders where status = 'paid'),
      'orders_paid', (select count(*) from orders where status = 'paid')
    ),
    'top_groups', (select coalesce(jsonb_agg(jsonb_build_object('name', g.name, 'n', x.n, 'community', g.community_id is not null) order by x.n desc), '[]'::jsonb)
                   from (select group_id, count(*) n from messages where created_at > now() - interval '7 days' group by group_id order by n desc limit 8) x
                   join groups g on g.id = x.group_id),
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('name', p.display_name, 'school', p.school, 'at', p.created_at, 'location', l.location, 'device', l.device) order by p.created_at desc), '[]'::jsonb)
               from (select * from profiles order by created_at desc limit 12) p left join located l on l.id = p.id)
  ) into r;
  return r;
end $$;
revoke execute on function public.admin_stats(int) from public, anon;
grant execute on function public.admin_stats(int) to authenticated;

-- The owner's account (profile id) is the first platform admin.
insert into public.platform_admins(user_id) values ('696c4242-f0ee-406b-8bec-e2ef9b458e88') on conflict do nothing;
