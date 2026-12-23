begin;
-- Mail masks: name.anything@taithai.app is forwarded to one verified Gmail address.
-- Names and reserved words repeat assets/mailmask-rules.js because clients can call these functions directly.
create table taithai_private.mailmask_settings(
  singleton boolean primary key default true check(singleton),
  is_open boolean not null default false,
  relay_key_hash text check(relay_key_hash ~ '^[0-9a-f]{64}$'),
  mask_daily int not null default 50 check(mask_daily>0),
  total_daily int not null default 80 check(total_daily>0)
);
insert into taithai_private.mailmask_settings default values;
create table taithai_private.mailmasks(
  name text primary key check(name ~ '^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$' and name !~ '--'),
  owner_id text not null, destination text, pending_destination text,
  code_hash text, code_expires_at timestamptz, code_attempts int not null default 0,
  enabled boolean not null default true, released_at timestamptz,
  created_at timestamptz not null default now()
);
-- One active name per account. Released names stay with their owner so nobody else inherits the mail.
create unique index mailmasks_one_active on taithai_private.mailmasks(owner_id) where released_at is null;
create table taithai_private.mailmask_codes(
  owner_id text not null, destination text not null, created_at timestamptz not null default now()
);
create index mailmask_codes_date on taithai_private.mailmask_codes(created_at);
create table taithai_private.mailmask_deliveries(
  key text primary key, name text not null references taithai_private.mailmasks(name),
  status text not null check(status in ('sending','sent','failed','held')),
  attempts int not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index mailmask_deliveries_date on taithai_private.mailmask_deliveries(created_at,name);
revoke all on taithai_private.mailmask_settings,taithai_private.mailmasks,taithai_private.mailmask_codes,
  taithai_private.mailmask_deliveries from public,anon,authenticated;

create function taithai_private.mailmask_account() returns text language plpgsql stable security definer set search_path='' as $$
declare uid text:=taithai_private.account_id();
begin
  if uid is null then raise exception 'EMAIL_NOT_VERIFIED'; end if;
  if not (select is_open from taithai_private.mailmask_settings) and not taithai_private.is_owner() then raise exception 'MAILMASK_CLOSED'; end if;
  return uid;
end $$;
create function taithai_private.mailmask_relay(relay_key text) returns void language plpgsql stable security definer set search_path='' as $$
begin
  if relay_key is null or length(relay_key)<32 or not exists(select 1 from taithai_private.mailmask_settings
    where relay_key_hash=encode(sha256(convert_to(relay_key,'UTF8')),'hex')) then raise exception 'RELAY_REQUIRED'; end if;
end $$;
create function taithai_private.mailmask_code_hash(uid text,code text) returns text language sql immutable set search_path='' as $$
  select encode(sha256(convert_to(uid||':'||code,'UTF8')),'hex')
$$;

create function public.taithai_mailmask() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid text:=taithai_private.mailmask_account(); m taithai_private.mailmasks;
begin
  select * into m from taithai_private.mailmasks where owner_id=uid and released_at is null;
  if not found then return jsonb_build_object('mask',null,'released',(select coalesce(jsonb_agg(name order by name),'[]'::jsonb)
    from taithai_private.mailmasks where owner_id=uid)); end if;
  return jsonb_build_object('mask',jsonb_build_object('name',m.name,'destination',m.destination,'pending',m.pending_destination,
    'enabled',m.enabled,'limit',(select mask_daily from taithai_private.mailmask_settings),
    'sent',(select count(*) from taithai_private.mailmask_deliveries where name=m.name and status='sent' and created_at>now()-interval '1 day'),
    'held',(select count(*) from taithai_private.mailmask_deliveries where name=m.name and status='held' and created_at>now()-interval '1 day')));
end $$;

create function public.taithai_mailmask_destination(email text) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid text:=taithai_private.mailmask_account(); target text:=lower(trim(email)); own boolean;
begin
  if target is null or length(target)>100 or target !~ '^[a-z0-9]([a-z0-9.]*[a-z0-9])?([+][a-z0-9._+-]*)?@(gmail|googlemail)[.]com$'
    then raise exception 'INVALID_DESTINATION'; end if;
  -- The sign-in address is already verified. The old destination keeps working until a new one is confirmed.
  own:=exists(select 1 from auth.users u where u.id=auth.uid() and lower(u.email)=target and u.email_confirmed_at is not null);
  update taithai_private.mailmasks m set
    destination=case when own then target else m.destination end,
    pending_destination=case when own or m.destination=target then null else target end,
    code_hash=null,code_expires_at=null,code_attempts=0
    where owner_id=uid and released_at is null;
  if not found then raise exception 'MASK_NOT_FOUND'; end if;
  return public.taithai_mailmask();
end $$;

create function public.taithai_mailmask_claim(mask_name text,email text) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid text:=taithai_private.mailmask_account(); wanted text:=lower(trim(mask_name)); holder text;
begin
  if wanted is null or wanted !~ '^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$' or wanted ~ '--' then raise exception 'INVALID_MASK'; end if;
  if wanted=any(array['abuse','account','accounts','admin','administrator','alert','alerts','api','app','billing','bounce','bounces',
    'contact','daemon','dmarc','dns','ftp','hello','help','helpdesk','hostmaster','imap','info','legal','login','mail',
    'mailer','mailer-daemon','mask','mask-relay','me','moderator','news','newsletter','no-reply','noc','noreply','notification',
    'notifications','official','owner','password','payment','payments','pop','postmaster','privacy','relay','root','sales',
    'security','service','smtp','spam','ssl','staff','status','support','system','taithai','team','test','verify','webmaster','www'])
    then raise exception 'MASK_TAKEN'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mailmask:'||uid,0));
  if exists(select 1 from taithai_private.mailmasks where owner_id=uid and released_at is null) then raise exception 'MASK_LIMIT'; end if;
  select owner_id into holder from taithai_private.mailmasks where name=wanted;
  if holder is null then
    if (select count(*) from taithai_private.mailmasks where owner_id=uid)>=3 then raise exception 'MASK_LIMIT'; end if;
    begin insert into taithai_private.mailmasks(name,owner_id) values(wanted,uid);
    exception when unique_violation then raise exception 'MASK_TAKEN'; end;
  elsif holder<>uid then raise exception 'MASK_TAKEN';
  else update taithai_private.mailmasks set released_at=null,enabled=true where name=wanted;
  end if;
  return public.taithai_mailmask_destination(email);
end $$;

create function public.taithai_mailmask_enable(turn_on boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid text:=taithai_private.mailmask_account();
begin
  if turn_on is null then raise exception 'INVALID_MASK'; end if;
  update taithai_private.mailmasks set enabled=turn_on where owner_id=uid and released_at is null;
  if not found then raise exception 'MASK_NOT_FOUND'; end if;
  return public.taithai_mailmask();
end $$;
create function public.taithai_mailmask_release() returns jsonb language plpgsql security definer set search_path='' as $$
declare uid text:=taithai_private.mailmask_account();
begin
  update taithai_private.mailmasks set released_at=now(),enabled=false,destination=null,pending_destination=null,
    code_hash=null,code_expires_at=null,code_attempts=0 where owner_id=uid and released_at is null;
  return public.taithai_mailmask();
end $$;
-- Wrong codes return a result: raising would undo the attempt counter.
create function public.taithai_mailmask_confirm(code text) returns text language plpgsql security definer set search_path='' as $$
declare uid text:=taithai_private.mailmask_account(); m taithai_private.mailmasks;
begin
  select * into m from taithai_private.mailmasks where owner_id=uid and released_at is null for update;
  if not found or m.pending_destination is null then return 'EXPIRED'; end if;
  if m.code_hash is null or m.code_expires_at<now() or m.code_attempts>=5 then return 'EXPIRED'; end if;
  if code is null or m.code_hash<>taithai_private.mailmask_code_hash(uid,code) then
    update taithai_private.mailmasks set code_attempts=code_attempts+1 where name=m.name;
    return 'WRONG';
  end if;
  update taithai_private.mailmasks set destination=pending_destination,pending_destination=null,
    code_hash=null,code_expires_at=null,code_attempts=0 where name=m.name;
  return 'OK';
end $$;

-- The functions below also need the relay key held by the website server.
create function public.taithai_mailmask_code(relay_key text,code text) returns text language plpgsql security definer set search_path='' as $$
declare uid text:=taithai_private.mailmask_account(); target text;
begin
  perform taithai_private.mailmask_relay(relay_key);
  if code is null or code !~ '^[0-9]{6}$' then raise exception 'INVALID_CODE'; end if;
  perform pg_catalog.pg_advisory_xact_lock(75003115);
  select pending_destination into target from taithai_private.mailmasks where owner_id=uid and released_at is null for update;
  if target is null then raise exception 'MASK_NOT_FOUND'; end if;
  delete from taithai_private.mailmask_codes where created_at<now()-interval '1 day';
  if exists(select 1 from taithai_private.mailmask_codes where owner_id=uid and created_at>now()-interval '1 minute')
    or (select count(*) from taithai_private.mailmask_codes where owner_id=uid)>=5
    or (select count(*) from taithai_private.mailmask_codes where destination=target)>=5
    or (select count(*) from taithai_private.mailmask_codes)>=20 then raise exception 'CODE_LIMIT'; end if;
  insert into taithai_private.mailmask_codes(owner_id,destination) values(uid,target);
  update taithai_private.mailmasks set code_hash=taithai_private.mailmask_code_hash(uid,code),
    code_expires_at=now()+interval '15 minutes',code_attempts=0 where owner_id=uid and released_at is null;
  return target;
end $$;

create function public.taithai_mailmask_reserve(relay_key text,mask_name text,delivery_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare m taithai_private.mailmasks; prior taithai_private.mailmask_deliveries; s taithai_private.mailmask_settings;
begin
  perform taithai_private.mailmask_relay(relay_key);
  if delivery_key is null or delivery_key !~ '^[0-9a-f]{64}$' then raise exception 'INVALID_REQUEST'; end if;
  perform pg_catalog.pg_advisory_xact_lock(75003116);
  select * into m from taithai_private.mailmasks where name=mask_name;
  if not found then return '{"action":"none"}'; end if;
  select * into prior from taithai_private.mailmask_deliveries where key=delivery_key;
  if prior.status='sent' then return '{"action":"done"}'; end if;
  if m.released_at is not null or not m.enabled or m.destination is null then return '{"action":"off"}'; end if;
  if prior.status='held' then return '{"action":"held"}'; end if;
  if prior.status='sending' and prior.updated_at>now()-interval '10 minutes' then return '{"action":"wait"}'; end if;
  select * into s from taithai_private.mailmask_settings;
  delete from taithai_private.mailmask_deliveries where created_at<now()-interval '30 days';
  if prior.attempts>=5 or prior.key is null and (select count(*) from taithai_private.mailmask_deliveries
      where name=m.name and status<>'held' and created_at>now()-interval '1 day')>=s.mask_daily then
    insert into taithai_private.mailmask_deliveries(key,name,status) values(delivery_key,m.name,'held')
      on conflict(key) do update set status='held',updated_at=now();
    return '{"action":"held"}';
  end if;
  -- Verification codes leave through the same mailbox, so they share its daily allowance.
  if prior.key is null and (select count(*) from taithai_private.mailmask_deliveries where status<>'held' and created_at>now()-interval '1 day')
    +(select count(*) from taithai_private.mailmask_codes where created_at>now()-interval '1 day')>=s.total_daily then return '{"action":"wait"}'; end if;
  insert into taithai_private.mailmask_deliveries(key,name,status) values(delivery_key,m.name,'sending')
    on conflict(key) do update set status='sending',attempts=mailmask_deliveries.attempts+1,updated_at=now();
  return jsonb_build_object('action','send','destination',m.destination);
end $$;
create function public.taithai_mailmask_finish(relay_key text,mask_name text,delivery_key text,succeeded boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform taithai_private.mailmask_relay(relay_key);
  update taithai_private.mailmask_deliveries set status=case when succeeded then 'sent' else 'failed' end,updated_at=now()
    where key=delivery_key and name=mask_name and status='sending';
end $$;

revoke all on function taithai_private.mailmask_account(),taithai_private.mailmask_relay(text),taithai_private.mailmask_code_hash(text,text),
  public.taithai_mailmask(),public.taithai_mailmask_destination(text),public.taithai_mailmask_claim(text,text),
  public.taithai_mailmask_enable(boolean),public.taithai_mailmask_release(),public.taithai_mailmask_confirm(text),
  public.taithai_mailmask_code(text,text),public.taithai_mailmask_reserve(text,text,text),public.taithai_mailmask_finish(text,text,text,boolean)
  from public,anon,authenticated;
grant execute on function public.taithai_mailmask(),public.taithai_mailmask_destination(text),public.taithai_mailmask_claim(text,text),
  public.taithai_mailmask_enable(boolean),public.taithai_mailmask_release(),public.taithai_mailmask_confirm(text),
  public.taithai_mailmask_code(text,text) to authenticated;
grant execute on function public.taithai_mailmask_reserve(text,text,text),public.taithai_mailmask_finish(text,text,text,boolean) to anon;
commit;
