begin;
create table taithai_private.movies (
  owner_id text primary key, name text unique, display_name text not null default '',
  collection jsonb, published jsonb not null default '[]'::jsonb,
  modified_at timestamptz not null default now()
);
insert into taithai_private.recovery(section) values ('movie-usernames');
create function public.taithai_movie_profile(profile_id text default null, handle text default null)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('uid',owner_id,'username',name,'usernameLower',name,'displayName',display_name,
      'publicMovies',published,'publicMovieCount',jsonb_array_length(published))
  from taithai_private.movies where (profile_id is not null and owner_id=profile_id) or (handle is not null and name=handle)
$$;
create function public.taithai_movie_search(prefix text) returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('uid',owner_id,'username',name,'displayName',display_name)),'[]'::jsonb)
  from (select * from taithai_private.movies where length(prefix)>0 and starts_with(name,prefix) order by name limit 12) m
$$;
create function public.taithai_my_movies() returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('uid',owner_id,'username',name,'displayName',display_name,'movies',collection)
  from taithai_private.movies where owner_id=taithai_private.account_id()
$$;
create function public.taithai_movie_name(handle text) returns text language plpgsql security definer set search_path='' as $$
declare owner_uid text := taithai_private.account_id();
begin
  if owner_uid is null then raise exception 'EMAIL_NOT_VERIFIED'; end if;
  if handle is null or length(handle) not between 3 and 30 or handle !~ '^[a-z0-9._ก-๙]+$' then raise exception 'INVALID_USERNAME'; end if;
  -- Movie Memory accepted dots before migration. An extra namespace keeps every legacy handle available to its owner.
  if not (select imported from taithai_private.recovery where section='movie-usernames') then
    if length(handle)>24 then raise exception 'INVALID_USERNAME'; end if;
    handle := '~' || handle;
  end if;
  insert into taithai_private.movies(owner_id,name) values(owner_uid,handle)
  on conflict(owner_id) do update set name=excluded.name;
  return handle;
exception when unique_violation then raise exception 'USERNAME_TAKEN';
end $$;

create function public.taithai_save_movies(items jsonb, display_name text, publish_only boolean default false) returns void
language plpgsql security definer set search_path='' as $$
declare owner_uid text := taithai_private.account_id(); visible jsonb;
begin
  if owner_uid is null then raise exception 'EMAIL_NOT_VERIFIED'; end if;
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items)>300 or octet_length(items::text)>4000000 then raise exception 'INVALID_COLLECTION'; end if;
  select coalesce(jsonb_agg(movie order by i),'[]'::jsonb) into visible from (
    select i, jsonb_strip_nulls(jsonb_build_object('id',v->'id','title',v->'title','tmdbId',v->'tmdbId',
      'watchDate',v->'watchDate','releaseDate',v->'releaseDate','format',v->'format','cinema',v->'cinema',
      'rating',v->'rating','note',v->'note','posterImg',v->'posterImg',
      'watchCount',greatest(1,jsonb_array_length(coalesce(v->'viewings','[]'::jsonb))))) movie
    from jsonb_array_elements(items) with ordinality as m(v,i) where i<=200
  ) t;
  insert into taithai_private.movies as m(owner_id,collection,published,display_name)
  values(owner_uid,case when not publish_only then items end,visible,left(coalesce(display_name,''),160))
  on conflict(owner_id) do update set collection=case when publish_only then m.collection else excluded.collection end,
      published=excluded.published, display_name=excluded.display_name, modified_at=now();
end $$;

create table taithai_private.health_images (
  owner_id text not null, id text not null, image text not null, created_at timestamptz not null default now(),
  primary key(owner_id,id)
);
create index health_images_by_owner on taithai_private.health_images(owner_id,created_at desc,id desc);
create function public.taithai_health_save(image_id text, jpeg text) returns void language plpgsql security definer set search_path='' as $$
declare owner_uid text := taithai_private.account_id();
begin
  if owner_uid is null then raise exception 'EMAIL_NOT_VERIFIED'; end if;
  if length(image_id) not between 1 and 128 or length(jpeg)>400000 or jpeg !~ '^data:image/jpeg;base64,/9j/[a-zA-Z0-9+/]*={0,2}$' then raise exception 'INVALID_IMAGE'; end if;
  insert into taithai_private.health_images(owner_id,id,image) values(owner_uid,image_id,jpeg);
end $$;
create function public.taithai_health_list(before_time timestamptz default null,before_id text default '',page_size integer default 6)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(t) order by t."createdAt" desc,t.id desc),'[]'::jsonb) from (
  select id,image,created_at as "createdAt" from taithai_private.health_images where owner_id=taithai_private.account_id()
    and (before_time is null or (created_at,id)<(before_time,before_id)) order by created_at desc,id desc limit least(greatest(page_size,1),12)
 ) t
$$;
create function public.taithai_health_delete(image_id text) returns void language sql security definer set search_path='' as $$
 delete from taithai_private.health_images where owner_id=taithai_private.account_id() and id=image_id
$$;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
  values ('movie-tickets','movie-tickets',false,2097151,array['image/jpeg','image/png','image/webp']);
create policy taithai_ticket_read on storage.objects for select to authenticated
  using (bucket_id='movie-tickets' and (storage.foldername(name))[1]=auth.uid()::text);
create policy taithai_ticket_add on storage.objects for insert to authenticated
  with check (bucket_id='movie-tickets' and (storage.foldername(name))[1]=auth.uid()::text);
create policy taithai_ticket_edit on storage.objects for update to authenticated
  using (bucket_id='movie-tickets' and (storage.foldername(name))[1]=auth.uid()::text)
  with check (bucket_id='movie-tickets' and (storage.foldername(name))[1]=auth.uid()::text);

revoke all on function public.taithai_movie_profile(text,text),public.taithai_movie_search(text),public.taithai_my_movies(),public.taithai_movie_name(text),
 public.taithai_save_movies(jsonb,text,boolean),public.taithai_health_save(text,text),public.taithai_health_list(timestamptz,text,integer),public.taithai_health_delete(text)
 from public,anon,authenticated;
grant execute on function public.taithai_movie_profile(text,text),public.taithai_movie_search(text) to anon,authenticated;
grant execute on function public.taithai_my_movies(),public.taithai_movie_name(text),public.taithai_save_movies(jsonb,text,boolean),
 public.taithai_health_save(text,text),public.taithai_health_list(timestamptz,text,integer),public.taithai_health_delete(text) to authenticated;
commit;
