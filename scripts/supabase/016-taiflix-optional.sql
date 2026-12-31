-- Optional manual setup only. Needs 006-site-services. No media or account is created.
-- An existing bucket of this name is a reason to abort and review, never to reuse it.
begin;
insert into storage.buckets (id, name, public, allowed_mime_types)
values ('taithai-taiflix','taithai-taiflix',false,array['video/mp4','video/webm','video/quicktime','video/x-m4v']);

create function taithai_private.taiflix_reader() returns boolean
language sql stable security definer set search_path='' as $$
  select taithai_private.is_owner() and exists (
    select 1 from storage.buckets where id='taithai-taiflix' and public is false
  )
$$;
revoke all on function taithai_private.taiflix_reader() from public, anon, authenticated;
grant execute on function taithai_private.taiflix_reader() to authenticated;
create policy taiflix_read on storage.objects for select to authenticated using (
  bucket_id='taithai-taiflix' and (select taithai_private.taiflix_reader())
);
-- Keep generic policies from widening access. Upload only from the storage admin console.
create policy taiflix_anonymous on storage.objects as restrictive for all to anon
  using (bucket_id <> 'taithai-taiflix') with check (bucket_id <> 'taithai-taiflix');
create policy taiflix_members on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'taithai-taiflix' or (select taithai_private.taiflix_reader()));
create policy taiflix_no_create on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'taithai-taiflix');
create policy taiflix_no_edit on storage.objects as restrictive for update to authenticated
  using (bucket_id <> 'taithai-taiflix') with check (bucket_id <> 'taithai-taiflix');
create policy taiflix_no_remove on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'taithai-taiflix');

create function public.taithai_taiflix_items(wanted uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not taithai_private.taiflix_reader() then
    raise exception 'OWNER_REQUIRED' using errcode='42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id', o.id, 'name', o.name, 'size', (o.metadata->>'size')::bigint
  ) order by o.name), '[]'::jsonb)
  from storage.objects o where o.bucket_id='taithai-taiflix'
    and (wanted is null or o.id=wanted)
    and o.name ~* '^[^/]+\.(mp4|webm|m4v|mov)$'
    and o.metadata->>'size' ~ '^[0-9]{1,16}$');
end
$$;
revoke all on function public.taithai_taiflix_items(uuid) from public, anon, authenticated;
grant execute on function public.taithai_taiflix_items(uuid) to authenticated;
commit;
