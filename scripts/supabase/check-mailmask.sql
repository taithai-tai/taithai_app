-- Run after 015-mailmask.sql. Every fixture is rolled back.
begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('f612ab21-0000-41d7-93ca-50cbabc00011','qa.mask.one@gmail.com',now()),
 ('f612ab21-0000-41d7-93ca-50cbabc00012','qa.mask.two@gmail.com',now());
update taithai_private.mailmask_settings set is_open=false,mask_daily=2,total_daily=100,
  relay_key_hash=encode(sha256(convert_to(repeat('k',40),'UTF8')),'hex');
do $checks$
begin
  if has_function_privilege('anon','public.taithai_mailmask()','EXECUTE')
    or has_function_privilege('anon','public.taithai_mailmask_claim(text,text)','EXECUTE')
    or has_table_privilege('authenticated','taithai_private.mailmasks','SELECT') then raise exception 'Unexpected client permission'; end if;
end $checks$;
set local role authenticated;
select set_config('request.jwt.claim.sub','f612ab21-0000-41d7-93ca-50cbabc00011',true);
do $checks$
begin
  perform public.taithai_mailmask(); raise exception 'Closed service opened';
exception when raise_exception then if sqlerrm<>'MAILMASK_CLOSED' then raise; end if;
end $checks$;
reset role;
update taithai_private.mailmask_settings set is_open=true;
set local role authenticated;
do $checks$
declare r jsonb; bad text;
begin
  foreach bad in array array['admin','ab','a.b','-abc','a--b'] loop
    begin perform public.taithai_mailmask_claim(bad,'qa.mask.one@gmail.com'); raise exception 'Bad name accepted: %',bad;
    exception when raise_exception then if sqlerrm not in ('INVALID_MASK','MASK_TAKEN') then raise; end if; end;
  end loop;
  begin perform public.taithai_mailmask_claim('qa-fixture','someone@taithai.app'); raise exception 'Loop destination accepted';
  exception when raise_exception then if sqlerrm<>'INVALID_DESTINATION' then raise; end if; end;
  r:=public.taithai_mailmask_claim(' QA-Fixture ','qa.other@gmail.com')->'mask';
  if r->>'name'<>'qa-fixture' or r->>'destination' is not null or r->>'pending'<>'qa.other@gmail.com' then raise exception 'Unverified destination activated'; end if;
  begin perform public.taithai_mailmask_claim('qa-second','qa.other@gmail.com'); raise exception 'Second active mask';
  exception when raise_exception then if sqlerrm<>'MASK_LIMIT' then raise; end if; end;
  if public.taithai_mailmask_confirm('123456')<>'EXPIRED' then raise exception 'Unsent code accepted'; end if;
  begin perform public.taithai_mailmask_code(repeat('x',40),'123456'); raise exception 'Client issued a code';
  exception when raise_exception then if sqlerrm<>'RELAY_REQUIRED' then raise; end if; end;
  if public.taithai_mailmask_code(repeat('k',40),'123456')<>'qa.other@gmail.com' then raise exception 'Wrong code target'; end if;
  begin perform public.taithai_mailmask_code(repeat('k',40),'123456'); raise exception 'Code resent immediately';
  exception when raise_exception then if sqlerrm<>'CODE_LIMIT' then raise; end if; end;
  for i in 1..5 loop if public.taithai_mailmask_confirm('000000')<>'WRONG' then raise exception 'Wrong code result'; end if; end loop;
  if public.taithai_mailmask_confirm('123456')<>'EXPIRED' then raise exception 'Guessing was not limited'; end if;
end $checks$;
reset role;
update taithai_private.mailmasks set code_attempts=0 where name='qa-fixture';
set local role anon;
do $checks$
begin
  if public.taithai_mailmask_reserve(repeat('k',40),'qa-fixture',repeat('a',64))->>'action'<>'off' then raise exception 'Unverified mask forwarded'; end if;
  begin perform public.taithai_mailmask_reserve('guess','qa-fixture',repeat('a',64)); raise exception 'Destination leaked';
  exception when raise_exception then if sqlerrm<>'RELAY_REQUIRED' then raise; end if; end;
end $checks$;
set local role authenticated;
do $checks$
begin
  if public.taithai_mailmask_confirm('123456')<>'OK' then raise exception 'Correct code rejected'; end if;
  -- A pending change must not interrupt or redirect current forwarding.
  if public.taithai_mailmask_destination('new.place@gmail.com')->'mask'->>'destination'<>'qa.other@gmail.com' then raise exception 'Old destination lost'; end if;
end $checks$;
select set_config('request.jwt.claim.sub','f612ab21-0000-41d7-93ca-50cbabc00012',true);
do $checks$
begin
  if public.taithai_mailmask()->'mask'<>'null'::jsonb then raise exception 'Owner isolation failed'; end if;
  begin perform public.taithai_mailmask_enable(false); raise exception 'Changed another account';
  exception when raise_exception then if sqlerrm<>'MASK_NOT_FOUND' then raise; end if; end;
  begin perform public.taithai_mailmask_claim('qa-fixture','qa.mask.two@gmail.com'); raise exception 'Duplicate name';
  exception when raise_exception then if sqlerrm<>'MASK_TAKEN' then raise; end if; end;
end $checks$;
set local role anon;
do $checks$
declare k text:=repeat('k',40); r jsonb;
begin
  r:=public.taithai_mailmask_reserve(k,'qa-fixture',repeat('a',64));
  if r->>'action'<>'send' or r->>'destination'<>'qa.other@gmail.com' then raise exception 'Verified mask not forwarded'; end if;
  if public.taithai_mailmask_reserve(k,'qa-fixture',repeat('a',64))->>'action'<>'wait' then raise exception 'Concurrent duplicate'; end if;
  perform public.taithai_mailmask_finish(k,'qa-fixture',repeat('a',64),false);
  if public.taithai_mailmask_reserve(k,'qa-fixture',repeat('a',64))->>'action'<>'send' then raise exception 'Failure not retried'; end if;
  perform public.taithai_mailmask_finish(k,'qa-fixture',repeat('a',64),true);
  if public.taithai_mailmask_reserve(k,'qa-fixture',repeat('a',64))->>'action'<>'done' then raise exception 'Sent twice'; end if;
  perform public.taithai_mailmask_reserve(k,'qa-fixture',repeat('b',64));
  if public.taithai_mailmask_reserve(k,'qa-fixture',repeat('c',64))->>'action'<>'held' then raise exception 'Daily limit ignored'; end if;
  if public.taithai_mailmask_reserve(k,'nobody-here',repeat('d',64))->>'action'<>'none' then raise exception 'Unknown mask'; end if;
end $checks$;
reset role;
update taithai_private.mailmask_settings set mask_daily=100,total_daily=2;
set local role anon;
do $checks$
begin
  if public.taithai_mailmask_reserve(repeat('k',40),'qa-fixture',repeat('e',64))->>'action'<>'wait' then raise exception 'Mailbox limit ignored'; end if;
end $checks$;
set local role authenticated;
select set_config('request.jwt.claim.sub','f612ab21-0000-41d7-93ca-50cbabc00011',true);
do $checks$
declare r jsonb;
begin
  r:=public.taithai_mailmask();
  if (r->'mask'->>'sent')::int<>1 or (r->'mask'->>'held')::int<>1 then raise exception 'Wrong counters'; end if;
  perform public.taithai_mailmask_release();
end $checks$;
select set_config('request.jwt.claim.sub','f612ab21-0000-41d7-93ca-50cbabc00012',true);
do $checks$
begin
  perform public.taithai_mailmask_claim('qa-fixture','qa.mask.two@gmail.com'); raise exception 'Released name inherited';
exception when raise_exception then if sqlerrm<>'MASK_TAKEN' then raise; end if;
end $checks$;
select set_config('request.jwt.claim.sub','f612ab21-0000-41d7-93ca-50cbabc00011',true);
do $checks$
begin
  if public.taithai_mailmask_claim('qa-fixture','qa.mask.one@gmail.com')->'mask'->>'destination'<>'qa.mask.one@gmail.com' then raise exception 'Owner could not reclaim'; end if;
end $checks$;
rollback;
