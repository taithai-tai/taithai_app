begin;

-- A site ID and a previously shared Linktree URL can belong to the same account.
-- Public URL lookups still use the original app's namespace and publication rules.
alter table taithai_private.linktree_accounts
  add column account_alias text check (account_alias ~ '^[a-z0-9][a-z0-9_-]{1,28}[a-z0-9]$');
alter table taithai_private.linktree_accounts
  add column account_handle text generated always as (coalesce(account_alias, username)) stored unique;

create function taithai_private.follow_username_change() returns trigger language plpgsql set search_path='' as $$
begin
  new.account_alias := null;
  return new;
end $$;
create trigger follow_username_change before update of username on taithai_private.linktree_accounts
  for each row when (old.username is distinct from new.username)
  execute function taithai_private.follow_username_change();
revoke all on function taithai_private.follow_username_change() from public,anon,authenticated;

create function public.taithai_my_account_profile() returns jsonb language sql stable security definer set search_path='' as $$
  select profile || jsonb_build_object('revision',revision,'accountHandle',account_handle)
  from taithai_private.linktree_accounts where owner_id=taithai_private.account_id()
$$;
revoke all on function public.taithai_my_account_profile() from public,anon,authenticated;
grant execute on function public.taithai_my_account_profile() to authenticated;

alter table taithai_private.movies add column shared_profile boolean not null default false;

create function public.taithai_enable_movie_profile() returns text language plpgsql security definer set search_path='' as $$
declare k text := taithai_private.account_id(); h text;
begin
  select account_handle into h from taithai_private.linktree_accounts where owner_id=k;
  if h is null then raise exception 'ACCOUNT_HANDLE_REQUIRED'; end if;
  insert into taithai_private.movies(owner_id,shared_profile) values(k,true)
    on conflict(owner_id) do update set shared_profile=true;
  return h;
end $$;
revoke all on function public.taithai_enable_movie_profile() from public,anon,authenticated;
grant execute on function public.taithai_enable_movie_profile() to authenticated;

-- Older clients still submit their username. Return the authoritative account ID
-- for that same explicit publication action.
create or replace function public.taithai_movie_name(handle text) returns text
language sql security definer set search_path='' as $$
  select public.taithai_enable_movie_profile()
$$;

create or replace function public.taithai_my_movies() returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('uid',k.id,'username',coalesce(a.account_handle,m.name),
    'publicProfileEnabled',(m.name is not null or coalesce(m.shared_profile,false)),
    'displayName',coalesce(nullif(m.display_name,''),a.profile->>'displayName',''),'movies',m.collection)
  from (select taithai_private.account_id() id) k
  left join taithai_private.movies m on m.owner_id=k.id
  left join taithai_private.linktree_accounts a on a.owner_id=k.id
  where m.owner_id is not null or a.owner_id is not null
$$;

create or replace function public.taithai_movie_profile(profile_id text default null, handle text default null)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('uid',m.owner_id,'username',case when m.shared_profile or m.name is not null then coalesce(a.account_handle,m.name) end,
    'usernameLower',case when m.shared_profile or m.name is not null then coalesce(a.account_handle,m.name) end,'displayName',m.display_name,
    'publicMovies',m.published,'publicMovieCount',jsonb_array_length(m.published))
  from taithai_private.movies m left join taithai_private.linktree_accounts a on a.owner_id=m.owner_id
  where (profile_id is not null and m.owner_id=profile_id) or (handle is not null and (m.name=handle or ((m.shared_profile or m.name is not null) and a.account_handle=handle)))
  order by (m.owner_id=profile_id) desc nulls last,(m.name=handle) desc nulls last limit 1
$$;
create or replace function public.taithai_movie_search(prefix text) returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('uid',r.owner_id,'username',r.handle,'displayName',r.display_name) order by r.handle,r.owner_id),'[]'::jsonb)
  from (
    select m.owner_id,coalesce(a.account_handle,m.name) handle,m.display_name
    from taithai_private.movies m left join taithai_private.linktree_accounts a on a.owner_id=m.owner_id
    where (m.shared_profile or m.name is not null) and length(prefix)>0 and (starts_with(a.account_handle,prefix) or starts_with(m.name,prefix))
    order by handle,m.owner_id limit 12
  ) r
$$;
commit;
