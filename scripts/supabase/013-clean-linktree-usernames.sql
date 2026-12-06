begin;
lock table taithai_private.linktree_accounts in share row exclusive mode;

-- Only addresses actually issued in the old namespace redirect. They follow the
-- owner even if that owner later edits their username or unpublishes the page.
create table taithai_private.linktree_old_urls (
  slug text primary key check (slug like 't.%'),
  owner_id text not null references taithai_private.linktree_accounts(owner_id)
    on update cascade on delete cascade
);
revoke all on taithai_private.linktree_old_urls from public, anon, authenticated;

insert into taithai_private.linktree_old_urls(slug,owner_id)
select username,owner_id from taithai_private.linktree_accounts where username like 't.%';

create function taithai_private.legacy_linktree_name_taken(slug text, owner_key text)
returns boolean language sql stable set search_path='' as $$
  select coalesce(
    (select (fields#>>'{uid,stringValue}') is distinct from owner_key
       from taithai_private.firebase_documents where path='linktreeNames/'||slug),
    exists (select 1 from taithai_private.firebase_documents where path='linktreeProfiles/'||slug)
  )
$$;
revoke all on function taithai_private.legacy_linktree_name_taken(text,text) from public,anon,authenticated;

do $migration$
declare r record; chosen text; stem text; n integer;
begin
  for r in select owner_id, username, account_alias from taithai_private.linktree_accounts where username like 't.%' order by username loop
    stem := coalesce(r.account_alias, substr(r.username,3));
    chosen := stem;
    n := 0;
    while exists (select 1 from taithai_private.linktree_accounts
                  where owner_id<>r.owner_id and (username=chosen or account_handle=chosen))
       or taithai_private.legacy_linktree_name_taken(chosen,r.owner_id) loop
      n := n+1;
      chosen := left(stem,29-length(n::text)) || '-' || n::text;
    end loop;
    update taithai_private.linktree_accounts set username=chosen, profile=jsonb_set(profile,'{username}',to_jsonb(chosen)), revision=revision+1
      where owner_id=r.owner_id;
  end loop;
end $migration$;

create or replace function public.taithai_save_linktree(candidate jsonb, expected_revision integer, provision boolean default false)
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
  if jsonb_typeof(candidate->'username') is distinct from 'string' then raise exception 'INVALID_USERNAME'; end if;
  handle := lower(btrim(handle) collate "C");
  -- Browsers running an earlier release can still submit the old dotted ID.
  if handle like 't.%' then
    if exists (select 1 from taithai_private.linktree_old_urls where slug=handle and owner_id<>account) then
      raise exception 'USERNAME_TAKEN';
    end if;
    if exists (select 1 from taithai_private.linktree_old_urls where slug=handle and owner_id=account) then
      handle := prior.username;
    else
      handle := substr(handle,3);
    end if;
  end if;
  if handle is null or handle !~ '^[a-z0-9]([a-z0-9_-]{0,28}[a-z0-9])?$' then raise exception 'INVALID_USERNAME'; end if;
  if handle is distinct from prior.username and taithai_private.legacy_linktree_name_taken(handle,account)
    then raise exception 'USERNAME_TAKEN'; end if;
  candidate := jsonb_set(candidate,'{username}',to_jsonb(handle));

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

create or replace function public.taithai_public_linktree(handle text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare p jsonb; via_alias boolean;
begin
  select a.profile, a.username <> handle into p, via_alias
    from taithai_private.linktree_accounts a
    where a.username=handle or a.owner_id=(select owner_id from taithai_private.linktree_old_urls where slug=handle);
  if found then
    if p->'published' <> 'true'::jsonb then return null; end if;
    return (case when via_alias then jsonb_build_object('redirectedFrom',handle) else '{}'::jsonb end) ||
       (p - array['links','initialAccount','hiddenLinks']) || jsonb_build_object('links',
       coalesce((select jsonb_agg(value - 'hidden' order by ord) from jsonb_array_elements(p->'links') with ordinality b(value,ord)
                 where (value->'hidden') is distinct from 'true'::jsonb),'[]'::jsonb));
  end if;
  if handle ~ '^[a-z0-9][a-z0-9_-]{1,28}[a-z0-9]$' and not (select imported from taithai_private.recovery where section='linktree') then
    raise exception 'LEGACY_LOOKUP_PENDING';
  end if;
  return null;
end $$;
commit;
