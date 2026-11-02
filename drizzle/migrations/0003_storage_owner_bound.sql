drop policy if exists "avatars public read" on storage.objects;
drop policy if exists "avatars own update" on storage.objects;
create policy "avatars own read" on storage.objects for select to authenticated using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = public.app_uid() or public.app_is_admin()));
create policy "avatars own update" on storage.objects for update to authenticated using (bucket_id = 'avatars' and (storage.foldername(name))[1] = public.app_uid()) with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = public.app_uid());
create policy "avatars own delete" on storage.objects for delete to authenticated using (bucket_id = 'avatars' and (storage.foldername(name))[1] = public.app_uid());