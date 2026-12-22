-- Events search: the "City, school or area" box now matches the venue as well as the school.
create or replace function public.discover_events(_q text default null, _school text default null, _price text default 'all', _limit int default 50, _category text default null)
returns table(id uuid, title text, starts_at timestamptz, ends_at timestamptz, venue text, school text, poster_path text, organizer_name text, min_price int, has_free boolean, sold_out boolean, category text)
language sql stable security definer set search_path = public as $$
  select e.id, e.title, e.starts_at, e.ends_at, e.venue, e.school, e.poster_path, p.display_name,
    (select min(t.price_kobo) from ticket_types t where t.event_id = e.id),
    exists(select 1 from ticket_types t where t.event_id = e.id and t.price_kobo = 0),
    not exists(select 1 from ticket_types t where t.event_id = e.id and tickets_taken(t.id) < t.quantity),
    e.category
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
