-- Campus: department resources (notes, past questions…) and a campus ideas board.
-- Everything is for signed-in people; reported items can be hidden by Porthio admins.

alter table public.profiles add column if not exists department text check (department is null or char_length(department) <= 80);
alter table public.profiles add column if not exists level text check (level is null or char_length(level) <= 20);
grant update (department, level) on public.profiles to authenticated;

create or replace function public.norm(_t text) returns text language sql immutable as $$
  select nullif(regexp_replace(lower(btrim(coalesce(_t, ''))), '\s+', ' ', 'g'), '')
$$;

-- 1. Resources -------------------------------------------------------------------------------
create table if not exists public.resources (
  id uuid primary key default gen_random_uuid(),
  school text not null check (char_length(school) between 2 and 120),
  department text check (department is null or char_length(department) <= 80),
  course_code text check (course_code is null or char_length(course_code) <= 16),
  title text not null check (char_length(title) between 3 and 120),
  kind text not null default 'notes' check (kind in ('notes','past_question','slides','textbook','assignment','other')),
  session text check (session is null or char_length(session) <= 20),
  file_path text, file_name text, file_mime text, file_size int,
  url text check (url is null or url ~ '^https://'),
  uploader uuid not null references public.profiles(id) on delete cascade,
  downloads int not null default 0,
  created_at timestamptz not null default now(),
  hidden_at timestamptz,
  check (file_path is not null or url is not null)
);
create index if not exists resources_school_idx on public.resources(public.norm(school), created_at desc) where hidden_at is null;
create index if not exists resources_uploader_idx on public.resources(uploader);
alter table public.resources enable row level security;
revoke all on public.resources from anon, authenticated;

create table if not exists public.resource_votes (
  resource_id uuid not null references public.resources(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (resource_id, user_id)
);
create index if not exists resource_votes_user_idx on public.resource_votes(user_id);
alter table public.resource_votes enable row level security;
revoke all on public.resource_votes from anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('resources', 'resources', false, 15728640, array[
  'application/pdf','image/jpeg','image/png','image/webp','text/plain',
  'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do nothing;
drop policy if exists "resources: signed-in read" on storage.objects;
create policy "resources: signed-in read" on storage.objects for select to authenticated using (bucket_id = 'resources');
drop policy if exists "resources: upload own folder" on storage.objects;
create policy "resources: upload own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'resources' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "resources: delete own" on storage.objects;
create policy "resources: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'resources' and (storage.foldername(name))[1] = (select auth.uid())::text);

create or replace function public.campus_resources(_school text, _department text default null, _q text default null, _kind text default null, _limit int default 60)
returns table(id uuid, school text, department text, course_code text, title text, kind text, session text,
  file_name text, file_mime text, file_size int, url text, has_file boolean, downloads int, created_at timestamptz,
  uploader uuid, uploader_name text, uploader_username text, votes int, my_vote boolean)
language sql stable security definer set search_path = public as $$
  select r.id, r.school, r.department, r.course_code, r.title, r.kind, r.session, r.file_name, r.file_mime, r.file_size, r.url,
    r.file_path is not null, r.downloads, r.created_at, r.uploader, p.display_name, p.username,
    (select count(*)::int from resource_votes v where v.resource_id = r.id),
    exists (select 1 from resource_votes v where v.resource_id = r.id and v.user_id = auth.uid())
  from resources r join profiles p on p.id = r.uploader
  where auth.uid() is not null and r.hidden_at is null and norm(r.school) = norm(_school)
    and (norm(_department) is null or norm(r.department) = norm(_department))
    and (_kind is null or r.kind = _kind)
    and (norm(_q) is null or r.title ilike '%' || btrim(_q) || '%'
         or replace(r.course_code, ' ', '') ilike '%' || replace(btrim(_q), ' ', '') || '%')
  order by (select count(*) from resource_votes v where v.resource_id = r.id) desc, r.created_at desc
  limit least(greatest(coalesce(_limit, 60), 1), 200);
$$;

create or replace function public.add_resource(_school text, _department text, _course_code text, _title text, _kind text, _session text,
  _file_path text default null, _file_name text default null, _file_mime text default null, _file_size int default null, _url text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); rid uuid;
begin
  if over_limit('resource', 30, interval '1 day') then raise exception 'You have shared a lot today. Try again tomorrow.'; end if;
  if norm(_school) is null then raise exception 'Pick your school first'; end if;
  if char_length(btrim(coalesce(_title, ''))) < 3 then raise exception 'Give it a clear title, like "CSC 201 notes, chapter 1-4"'; end if;
  if _file_path is null and nullif(btrim(coalesce(_url, '')), '') is null then raise exception 'Add a file or a link'; end if;
  if _file_path is not null and split_part(_file_path, '/', 1) <> uid::text then raise exception 'Upload the file again'; end if;
  if _url is not null and _url !~ '^https://' then raise exception 'Links must start with https://'; end if;
  insert into resources(school, department, course_code, title, kind, session, file_path, file_name, file_mime, file_size, url, uploader)
  values (btrim(_school), nullif(btrim(coalesce(_department, '')), ''), nullif(upper(regexp_replace(btrim(coalesce(_course_code, '')), '\s+', ' ', 'g')), ''),
    btrim(_title), coalesce(_kind, 'notes'), nullif(btrim(coalesce(_session, '')), ''), _file_path, _file_name, _file_mime, _file_size, nullif(btrim(coalesce(_url, '')), ''), uid)
  returning id into rid;
  return rid;
end $$;

create or replace function public.vote_resource(_id uuid, _on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user();
begin
  if _on then insert into resource_votes(resource_id, user_id) select _id, uid where exists (select 1 from resources where id = _id and hidden_at is null) on conflict do nothing;
  else delete from resource_votes where resource_id = _id and user_id = uid; end if;
end $$;

create or replace function public.open_resource(_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); r resources;
begin
  update resources set downloads = downloads + 1 where id = _id and hidden_at is null returning * into r;
  if not found then raise exception 'This resource was removed'; end if;
  return jsonb_build_object('file_path', r.file_path, 'url', r.url, 'file_name', r.file_name);
end $$;

create or replace function public.delete_resource(_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); p text;
begin
  delete from resources where id = _id and (uploader = uid or is_platform_admin()) returning file_path into p;
  if not found then raise exception 'Only the person who shared it can delete it'; end if;
  return p;
end $$;

-- 2. Ideas board -----------------------------------------------------------------------------
create table if not exists public.ideas (
  id uuid primary key default gen_random_uuid(),
  school text check (school is null or char_length(school) <= 120),
  title text not null check (char_length(title) between 5 and 120),
  body text check (body is null or char_length(body) <= 1000),
  tag text not null default 'campus' check (tag in ('campus','study','business','event','porthio','other')),
  author uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  hidden_at timestamptz
);
create index if not exists ideas_school_idx on public.ideas(public.norm(school), created_at desc) where hidden_at is null;
create index if not exists ideas_author_idx on public.ideas(author);
alter table public.ideas enable row level security;
revoke all on public.ideas from anon, authenticated;

create table if not exists public.idea_votes (
  idea_id uuid not null references public.ideas(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (idea_id, user_id)
);
create index if not exists idea_votes_user_idx on public.idea_votes(user_id);
alter table public.idea_votes enable row level security;
revoke all on public.idea_votes from anon, authenticated;

create table if not exists public.idea_comments (
  id bigint generated always as identity primary key,
  idea_id uuid not null references public.ideas(id) on delete cascade,
  author uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists idea_comments_idea_idx on public.idea_comments(idea_id, id);
create index if not exists idea_comments_author_idx on public.idea_comments(author);
alter table public.idea_comments enable row level security;
revoke all on public.idea_comments from anon, authenticated;

create or replace function public.campus_ideas(_school text, _sort text default 'top', _tag text default null)
returns table(id uuid, school text, title text, body text, tag text, created_at timestamptz, author uuid, author_name text,
  author_username text, author_avatar text, votes int, my_vote boolean, comments int)
language sql stable security definer set search_path = public as $$
  select i.id, i.school, i.title, i.body, i.tag, i.created_at, i.author, p.display_name, p.username, p.avatar_path,
    (select count(*)::int from idea_votes v where v.idea_id = i.id),
    exists (select 1 from idea_votes v where v.idea_id = i.id and v.user_id = auth.uid()),
    (select count(*)::int from idea_comments c where c.idea_id = i.id)
  from ideas i join profiles p on p.id = i.author
  where auth.uid() is not null and i.hidden_at is null
    and (norm(_school) is null or norm(i.school) = norm(_school) or i.school is null)
    and (_tag is null or i.tag = _tag)
  order by case when _sort = 'new' then 0 else (select count(*) from idea_votes v where v.idea_id = i.id) end desc, i.created_at desc
  limit 100;
$$;

create or replace function public.add_idea(_school text, _title text, _body text, _tag text) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user(); iid uuid;
begin
  if over_limit('idea', 10, interval '1 day') then raise exception 'You have shared a lot of ideas today. Try again tomorrow.'; end if;
  if char_length(btrim(coalesce(_title, ''))) < 5 then raise exception 'Say your idea in a few words (at least 5 letters)'; end if;
  insert into ideas(school, title, body, tag, author)
  values (nullif(btrim(coalesce(_school, '')), ''), btrim(_title), nullif(btrim(coalesce(_body, '')), ''), coalesce(_tag, 'campus'), uid)
  returning id into iid;
  insert into idea_votes(idea_id, user_id) values (iid, uid);
  return iid;
end $$;

create or replace function public.vote_idea(_id uuid, _on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user();
begin
  if _on then insert into idea_votes(idea_id, user_id) select _id, uid where exists (select 1 from ideas where id = _id and hidden_at is null) on conflict do nothing;
  else delete from idea_votes where idea_id = _id and user_id = uid; end if;
end $$;

create or replace function public.idea_thread(_id uuid)
returns table(id bigint, body text, created_at timestamptz, author uuid, author_name text, author_avatar text)
language sql stable security definer set search_path = public as $$
  select c.id, c.body, c.created_at, c.author, p.display_name, p.avatar_path
  from idea_comments c join profiles p on p.id = c.author
  join ideas i on i.id = c.idea_id and i.hidden_at is null
  where auth.uid() is not null and c.idea_id = _id order by c.id limit 200;
$$;

create or replace function public.add_idea_comment(_id uuid, _body text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user();
begin
  if over_limit('idea_comment', 60, interval '1 hour') then raise exception 'Slow down a little.'; end if;
  if char_length(btrim(coalesce(_body, ''))) = 0 then raise exception 'Write something first'; end if;
  if not exists (select 1 from ideas where id = _id and hidden_at is null) then raise exception 'This idea was removed'; end if;
  insert into idea_comments(idea_id, author, body) values (_id, uid, left(btrim(_body), 500));
end $$;

create or replace function public.delete_idea(_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := require_user();
begin
  delete from ideas where id = _id and (author = uid or is_platform_admin());
  if not found then raise exception 'Only the person who shared it can delete it'; end if;
end $$;

-- 3. Campus overview: departments people have set, and how much is shared per department ----
create or replace function public.campus_overview(_school text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'students', (select count(*) from profiles where norm(school) = norm(_school) and deleted_at is null),
    'resources', (select count(*) from resources where norm(school) = norm(_school) and hidden_at is null),
    'ideas', (select count(*) from ideas where norm(school) = norm(_school) and hidden_at is null),
    'departments', coalesce((select jsonb_agg(d order by d->>'name') from (
       select jsonb_build_object('name', min(x.department), 'students', sum(x.s), 'resources', sum(x.r)) d
       from (select department, 1 s, 0 r from profiles where norm(school) = norm(_school) and department is not null and deleted_at is null
             union all select department, 0, 1 from resources where norm(school) = norm(_school) and department is not null and hidden_at is null) x
       group by norm(x.department)) q), '[]'::jsonb)
  ) where auth.uid() is not null;
$$;

do $$ declare f text; begin
  foreach f in array array['campus_resources(text,text,text,text,int)','add_resource(text,text,text,text,text,text,text,text,text,int,text)',
    'vote_resource(uuid,boolean)','open_resource(uuid)','delete_resource(uuid)','campus_ideas(text,text,text)','add_idea(text,text,text,text)',
    'vote_idea(uuid,boolean)','idea_thread(uuid)','add_idea_comment(uuid,text)','delete_idea(uuid)','campus_overview(text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- 4. Reports cover resources and ideas too -------------------------------------------------
alter table public.reports drop constraint if exists reports_target_type_check;
alter table public.reports add constraint reports_target_type_check check (target_type in ('message','group','event','resource','idea'));
create or replace function public.report_content(_type text, _target text, _reason text, _note text default null)
returns void language plpgsql security definer set search_path = public as $$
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
  elsif _type = 'resource' then
    select jsonb_build_object('title', r.title, 'course', r.course_code, 'school', r.school, 'uploader', p.display_name, 'resource_id', r.id, 'url', r.url, 'file', r.file_name) into snap
    from resources r join profiles p on p.id = r.uploader where r.id = _target::uuid and r.hidden_at is null;
  elsif _type = 'idea' then
    select jsonb_build_object('title', i.title, 'body', i.body, 'author', p.display_name, 'idea_id', i.id) into snap
    from ideas i join profiles p on p.id = i.author where i.id = _target::uuid and i.hidden_at is null;
  else
    raise exception 'Invalid report';
  end if;
  if snap is null then raise exception 'Nothing to report'; end if;
  insert into reports(reporter_id, target_type, target_id, reason, note, snapshot)
  values (uid, _type, _target, _reason, nullif(left(btrim(coalesce(_note,'')),500),''), snap);
end $$;

-- admins can hide a reported resource or idea
create or replace function public.admin_hide_content(_type text, _id uuid, _hidden boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'Admins only'; end if;
  if _type = 'resource' then update resources set hidden_at = case when _hidden then now() end where id = _id;
  elsif _type = 'idea' then update ideas set hidden_at = case when _hidden then now() end where id = _id;
  else raise exception 'Invalid type'; end if;
end $$;
revoke execute on function public.admin_hide_content(text, uuid, boolean) from public, anon;
grant execute on function public.admin_hide_content(text, uuid, boolean) to authenticated;
