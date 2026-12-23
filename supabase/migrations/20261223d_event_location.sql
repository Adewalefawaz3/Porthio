-- Pin an event on the map (venue picker) so guests get directions.
alter table public.events add column if not exists lat double precision check (lat is null or lat between -90 and 90);
alter table public.events add column if not exists lng double precision check (lng is null or lng between -180 and 180);
grant insert (lat, lng), update (lat, lng) on public.events to authenticated;
