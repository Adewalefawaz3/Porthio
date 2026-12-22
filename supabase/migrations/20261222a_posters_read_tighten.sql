-- Fix: event poster uploads always failed (400). Storage uploads read the new row back,
-- which needs a SELECT policy on the bucket (same fix the avatars bucket got earlier).
drop policy if exists "posters: read" on storage.objects;
create policy "posters: read" on storage.objects for select using (bucket_id = 'event-posters');

-- Standalone groups are private (joined by link). These two old "public group" functions are
-- no longer used by the app, so nobody should be able to call them.
revoke execute on function public.join_public_group(uuid) from public, anon, authenticated;
revoke execute on function public.explore_groups(text, text, int) from public, anon, authenticated;
