-- All fixture changes are rolled back even when a check fails.
begin;
do $checks$
begin
  if has_schema_privilege('anon','taithai_private','USAGE') or has_schema_privilege('authenticated','taithai_private','USAGE')
     or has_function_privilege('anon','public.taithai_save_linktree(jsonb,integer,boolean)','EXECUTE')
     or has_function_privilege('anon','public.taithai_health_list(timestamptz,text,integer)','EXECUTE') then
    raise exception 'Unexpected client permission';
  end if;
  if (select public from storage.buckets where id='movie-tickets') is distinct from false then
    raise exception 'Private movie bucket unavailable';
  end if;
end $checks$;
insert into auth.users(id,email,email_confirmed_at) values
 ('f612ab21-0000-41d7-93ca-50cbabc00001','qa1@taithai.invalid',now()),
 ('f612ab21-0000-41d7-93ca-50cbabc00002','qa2@taithai.invalid',now());
insert into taithai_private.firebase_documents(path,fields,source_update_time)
values ('linktreeNames/legacy-name','{"uid":{"stringValue":"original-owner"}}','2026-01-01T00:00:00Z');
set local role authenticated;
select set_config('request.jwt.claim.sub','f612ab21-0000-41d7-93ca-50cbabc00001',true);
do $checks$
declare draft jsonb := '{"username":"fixture","displayName":"Fixture","links":[{"label":"Shown","url":"https://example.org/"},{"label":"Private","url":"https://example.org/private","hidden":true}],"published":true}';
begin
  perform public.taithai_save_linktree(draft,0,false);
  if public.taithai_my_account_profile()->>'accountHandle' is distinct from 'fixture' then raise exception 'Account handle mismatch'; end if;
  if jsonb_array_length(public.taithai_public_linktree('fixture')->'links')<>1 then raise exception 'Hidden link leaked'; end if;
  begin
    perform public.taithai_save_linktree(draft,0,false);
    raise exception 'Stale write succeeded';
  exception when raise_exception then if sqlerrm <> 'PROFILE_CHANGED' then raise; end if; end;
  perform public.taithai_save_movies('[{"id":"one","title":"Film","ticketImg":"private","seat":"secret","viewings":[]}]','Fixture',false);
  if (public.taithai_movie_profile('taithai:f612ab21-0000-41d7-93ca-50cbabc00001',null)::text like '%secret%') then raise exception 'Private seat leaked'; end if;
  perform public.taithai_health_save('test','data:image/jpeg;base64,/9j/AAAA');
end $checks$;
select set_config('request.jwt.claim.sub','f612ab21-0000-41d7-93ca-50cbabc00002',true);
do $checks$
begin
  if public.taithai_my_linktree() is not null or public.taithai_my_movies() is not null or public.taithai_health_list() <> '[]'::jsonb then raise exception 'Owner isolation failed'; end if;
  begin
    perform public.taithai_save_linktree('{"username":"FiXtUrE","displayName":"Other","links":[],"published":false}',0,false);
    raise exception 'Duplicate name succeeded';
  exception when raise_exception then if sqlerrm <> 'USERNAME_TAKEN' then raise; end if; end;
  begin
    perform public.taithai_save_linktree('{"username":"legacy-name","displayName":"Other","links":[],"published":false}',0,false);
    raise exception 'Legacy name claimed';
  exception when raise_exception then if sqlerrm <> 'USERNAME_TAKEN' then raise; end if; end;
  perform public.taithai_save_linktree('{"username":"X","displayName":"Other","links":[],"published":false}',0,false);
  if public.taithai_my_account_profile()->>'username' is distinct from 'x' then raise exception 'Short ID or case normalization failed'; end if;
  begin
    perform public.taithai_save_linktree('{"username":"Index","displayName":"Other","links":[],"published":false}',1,false);
    raise exception 'Editor URL claimed';
  exception when raise_exception then if sqlerrm <> 'USERNAME_TAKEN' then raise; end if; end;
end $checks$;
rollback;
