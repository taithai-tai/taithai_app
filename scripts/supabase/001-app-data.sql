begin;
create schema if not exists taithai_private;
revoke all on schema taithai_private from public, anon, authenticated;

-- Keep source types and original IDs intact until a verified recovery can be reconciled.
create table taithai_private.firebase_documents (
  path text primary key,
  fields jsonb not null check (jsonb_typeof(fields) = 'object'),
  source_update_time text not null
);
create table taithai_private.firebase_accounts (
  firebase_uid text primary key,
  google_subject text unique,
  auth_id uuid unique references auth.users(id)
);
create table taithai_private.linktree_accounts (
  owner_id text primary key,
  username text not null unique,
  profile jsonb not null,
  revision integer not null check (revision > 0),
  check (profile->>'username' = username),
  check (jsonb_typeof(profile) = 'object' and octet_length(profile::text) <= 900000)
);
create table taithai_private.recovery (
  section text primary key,
  imported boolean not null default false
);
insert into taithai_private.recovery(section) values ('linktree');
revoke all on all tables in schema taithai_private from public, anon, authenticated;

create function taithai_private.account_id() returns text language sql stable
security definer set search_path = '' as $$
  select coalesce(a.firebase_uid, 'taithai:' || u.id::text)
  from auth.users u left join taithai_private.firebase_accounts a on a.auth_id = u.id
  where u.id = auth.uid() and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
$$;

create function public.taithai_my_linktree() returns jsonb language sql stable security definer set search_path = '' as $$
  select profile || jsonb_build_object('revision', revision)
  from taithai_private.linktree_accounts where owner_id = taithai_private.account_id()
$$;

create function public.taithai_save_linktree(candidate jsonb, expected_revision integer, provision boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  account text := taithai_private.account_id();
  handle text := candidate->>'username';
  prior taithai_private.linktree_accounts%rowtype;
  b jsonb;
  clean jsonb;
  total integer;
  next_revision integer;
begin
  if account is null then raise exception 'EMAIL_NOT_VERIFIED'; end if;
  -- Serializes first sign-in and concurrent inserts before an account row exists.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(account, 0));
  select * into prior from taithai_private.linktree_accounts where owner_id = account for update;
  if provision and found then return prior.profile || jsonb_build_object('revision',prior.revision); end if;
  if expected_revision is distinct from coalesce(prior.revision,0) then raise exception 'PROFILE_CHANGED'; end if;
  if handle is null or not (handle ~ '^[a-z0-9][a-z0-9_-]{1,28}[a-z0-9]$' or handle ~ '^t\.[a-z0-9][a-z0-9_-]{0,25}[a-z0-9]$') then raise exception 'INVALID_USERNAME'; end if;
  if handle is distinct from prior.username and handle not like 't.%'
     and not (select imported from taithai_private.recovery where section='linktree')
     then raise exception 'LEGACY_NAME_RESERVED'; end if;

  if jsonb_typeof(candidate) is distinct from 'object' or
     not candidate ?& array['username','displayName','links','published'] or
     (candidate - array['username','displayName','bio','avatar','background','theme','accent','textTone','buttonStyle','glass','overlay','alignment','linkLayout','socialLabel','published','links','initialAccount']) <> '{}'::jsonb
     or jsonb_typeof(candidate->'displayName') is distinct from 'string'
     or length(trim(candidate->>'displayName')) not between 1 and 80 or length(coalesce(candidate->>'bio','')) > 360
     or jsonb_typeof(candidate->'published') is distinct from 'boolean'
     or jsonb_typeof(candidate->'links') is distinct from 'array'
     or (candidate ? 'initialAccount' and (candidate->'initialAccount' <> 'true'::jsonb or candidate->'published' <> 'false'::jsonb))
     then raise exception 'INVALID_PROFILE'; end if;
  total := jsonb_array_length(candidate->'links');
  if total > 12 then raise exception 'INVALID_LINKS'; end if;
  for b in select value from jsonb_array_elements(candidate->'links') loop
    if jsonb_typeof(b) is distinct from 'object'
       or (b - array['label','url','kind','subtitle','thumbnail','hidden','featured']) <> '{}'::jsonb
       or jsonb_typeof(b->'label') is distinct from 'string' or length(trim(b->>'label')) not between 1 and 80
       or jsonb_typeof(b->'url') is distinct from 'string' or length(b->>'url') > 1024
       or (b->>'url' <> '' and b->>'url' !~ '^https?://[^/@[:space:]?#]+([/?#][^[:space:]]*)?$')
       or (b ? 'hidden' and jsonb_typeof(b->'hidden') <> 'boolean')
       then raise exception 'INVALID_LINK'; end if;
  end loop;
  clean := candidate;
  next_revision := coalesce(prior.revision,0) + 1;
  insert into taithai_private.linktree_accounts as a(owner_id,username,profile,revision)
  values (account, handle, clean, next_revision)
  on conflict (owner_id) do update set username=excluded.username, profile=excluded.profile, revision=excluded.revision;
  return clean || jsonb_build_object('revision',next_revision);
exception when unique_violation then raise exception 'USERNAME_TAKEN';
end $$;

create function public.taithai_public_linktree(handle text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare p jsonb;
begin
  select profile into p from taithai_private.linktree_accounts where username=handle;
  if found then
    if p->'published' <> 'true'::jsonb then return null; end if;
    return (p - array['links','initialAccount','hiddenLinks']) || jsonb_build_object('links',
       coalesce((select jsonb_agg(value - 'hidden' order by ord) from jsonb_array_elements(p->'links') with ordinality b(value,ord)
                 where (value->'hidden') is distinct from 'true'::jsonb),'[]'::jsonb));
  end if;
  if handle not like 't.%' and not (select imported from taithai_private.recovery where section='linktree') then
    raise exception 'LEGACY_LOOKUP_PENDING';
  end if;
  return null;
end $$;

revoke all on all functions in schema taithai_private from public, anon, authenticated;
revoke all on function public.taithai_my_linktree(), public.taithai_save_linktree(jsonb,integer,boolean), public.taithai_public_linktree(text) from public, anon, authenticated;
grant execute on function public.taithai_my_linktree(), public.taithai_save_linktree(jsonb,integer,boolean) to authenticated;
grant execute on function public.taithai_public_linktree(text) to anon, authenticated;
commit;
