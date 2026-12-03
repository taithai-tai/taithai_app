begin;
create table taithai_private.app_visibility (
  singleton boolean primary key default true check(singleton), apps jsonb not null,
  revision integer not null default 1, updated_at timestamptz not null default now()
);
insert into taithai_private.app_visibility(apps)
 select jsonb_object_agg(id,jsonb_build_object('visibility',case when id='private-drive' then 'private' else 'public' end))
 from unnest(array['temporary-chat','qr-generator','qr-reader','shortlinks','bu-degree-plan','movie-memory','public-drive','chordly','ace','private-drive']) as a(id);
create function public.taithai_app_visibility() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('schemaVersion',1,'revision',revision,'apps',apps,'updatedAt',updated_at,'updatedBy','owner')
 from taithai_private.app_visibility where singleton
$$;
revoke all on function public.taithai_app_visibility() from public;
grant execute on function public.taithai_app_visibility() to anon,authenticated;
commit;
