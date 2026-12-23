-- "Hosted by": public profiles also list the person's past public events (newest first),
-- so visitors can see an organiser's track record before buying a ticket.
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
      order by e.starts_at limit 12) x), '[]'::jsonb),
    'past_events', coalesce((select jsonb_agg(to_jsonb(x) order by x.starts_at desc) from (
      select e.id, e.title, e.starts_at, e.poster_path, e.venue, e.category,
             (select count(*) from tickets t where t.event_id = e.id and t.status = 'valid') as attendees
      from events e
      where e.organizer_id = p.id and e.status = 'published' and e.visibility = 'public' and e.ends_at <= now()
      order by e.starts_at desc limit 6) x), '[]'::jsonb)
  )
  from profiles p where p.username = lower(btrim(_username)) and p.deleted_at is null;
$$;
revoke all on function public.public_profile(text) from public;
grant execute on function public.public_profile(text) to anon, authenticated;
