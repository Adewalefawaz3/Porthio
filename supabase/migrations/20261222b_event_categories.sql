-- More event categories (food & drinks and arts are the fastest-growing event types in Nigeria).
do $$
declare r record;
begin
  for r in select conname from pg_constraint
           where contype = 'c' and conrelid = 'public.events'::regclass and pg_get_constraintdef(oid) ilike '%category%'
  loop execute format('alter table public.events drop constraint %I', r.conname); end loop;
end $$;
alter table public.events add constraint events_category_check check (category is null or category in (
  'campus','music','party','food','arts','fashion','business','tech','sports','gaming','health','faith','conference','community','other'));
