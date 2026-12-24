-- "Seen by" for small groups and private chats: how far each member has read (groups up to 30 people)
create or replace function public.group_reads(_group uuid) returns table(user_id uuid, last_read_id bigint)
language sql stable security definer set search_path = public as $$
  select m.user_id, m.last_read_id from group_members m
  where m.group_id = _group and public.is_member(_group)
    and (select count(*) from group_members x where x.group_id = _group) <= 30;
$$;
revoke execute on function public.group_reads(uuid) from public, anon;
grant execute on function public.group_reads(uuid) to authenticated;
