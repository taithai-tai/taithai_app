begin;
create function taithai_private.is_owner() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users where id=auth.uid() and email='taithai5002@gmail.com'
   and email_confirmed_at is not null and not coalesce(is_anonymous,false) and (banned_until is null or banned_until<=now()))
$$;
create table taithai_private.site_reports(id text primary key, owner_id text, payload jsonb not null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index reports_owner_date on taithai_private.site_reports(owner_id,created_at desc,id desc);
create table taithai_private.site_events(id text primary key,payload jsonb not null,created_at timestamptz not null default now());
create index events_date on taithai_private.site_events(created_at desc,id desc);
create table taithai_private.site_audit(id bigint generated always as identity primary key, actor_id uuid not null,
 action text not null, payload jsonb not null,created_at timestamptz not null default now());
create table taithai_private.private_settings(id text primary key,payload jsonb not null);

create function public.taithai_set_visibility(modes jsonb, expected_revision int) returns jsonb language plpgsql security definer set search_path='' as $$
declare prior taithai_private.app_visibility%rowtype; entry record;
begin
 if not taithai_private.is_owner() then raise exception 'OWNER_REQUIRED'; end if;
 select * into strict prior from taithai_private.app_visibility where singleton for update;
 if prior.revision is distinct from expected_revision then raise exception 'PROFILE_CHANGED'; end if;
 if jsonb_typeof(modes) is distinct from 'object' or modes->'private-drive' is distinct from '{"visibility":"private"}'::jsonb then raise exception 'INVALID_SETTINGS'; end if;
 if (select array_agg(k order by k) from jsonb_object_keys(modes) as x(k)) is distinct from
    (select array_agg(k order by k) from jsonb_object_keys(prior.apps) as x(k)) then raise exception 'INVALID_SETTINGS'; end if;
 for entry in select value from jsonb_each(modes) loop
   if entry.value not in ('{"visibility":"private"}','{"visibility":"unlisted"}','{"visibility":"public"}') then raise exception 'INVALID_SETTINGS'; end if;
 end loop;
 update taithai_private.app_visibility set apps=modes,revision=prior.revision+1,updated_at=now() where singleton;
 insert into taithai_private.site_audit(actor_id,action,payload) values(auth.uid(),'app_visibility_update',jsonb_build_object('before',prior.apps,'after',modes));
 return public.taithai_app_visibility();
end $$;

create function public.taithai_private_drive() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not taithai_private.is_owner() then raise exception 'OWNER_REQUIRED'; end if;
 return (select payload from taithai_private.private_settings where id='privateDrive');
end $$;
create function public.taithai_submit_report(report_id text, report jsonb) returns void language plpgsql security definer set search_path='' as $$
declare uid text:=taithai_private.account_id(); e text;
begin
 if report_id !~ '^[A-Za-z0-9_-]{12,128}$' or jsonb_typeof(report) is distinct from 'object' or
 not report ?& array['app','type','subject','description','steps','expected','contact'] or
 (report-array['app','type','subject','description','steps','expected','contact']) <> '{}'::jsonb or
 exists(select 1 from jsonb_each(report) where jsonb_typeof(value)<>'string') or
 length(trim(report->>'app')) not between 1 and 80 or report->>'type' not in ('bug','complaint','feedback','privacy','accessibility') or
 length(trim(report->>'subject')) not between 5 and 160 or length(trim(report->>'description')) not between 10 and 6000 or
 length(report->>'steps')>3000 or length(report->>'expected')>3000 or length(report->>'contact')>254 then raise exception 'INVALID_REPORT'; end if;
 select email into e from auth.users where id=auth.uid();
 insert into taithai_private.site_reports(id,owner_id,payload) values(report_id,uid,report||jsonb_build_object(
 'status','open','publicReply','','ownerUid',coalesce(uid,''),'ownerEmail',coalesce(e,''),'ownerName',''));
end $$;
create function public.taithai_reports(report_id text default null, status_filter text default null, mine boolean default true,
 cursor_time timestamptz default null,cursor_id text default '',page_size int default 50) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid text:=taithai_private.account_id(); admin boolean:=taithai_private.is_owner();
begin
 if uid is null or not mine and not admin then raise exception 'OWNER_REQUIRED'; end if;
 return (select coalesce(jsonb_agg(row_data order by created_at desc,id desc),'[]'::jsonb) from (
 select id,created_at,payload||jsonb_build_object('id',id,'createdAt',created_at,'updatedAt',updated_at) as row_data from taithai_private.site_reports r
 where (not mine and admin or r.owner_id=uid) and (report_id is null or id=report_id) and (status_filter is null or payload->>'status'=status_filter)
 and (cursor_time is null or (created_at,id)<(cursor_time,cursor_id)) order by created_at desc,id desc limit least(greatest(page_size,1),50)) t);
end $$;
create function public.taithai_update_report(report_id text, changes jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare prior jsonb; next jsonb;
begin
 if not taithai_private.is_owner() then raise exception 'OWNER_REQUIRED'; end if;
 if jsonb_typeof(changes) is distinct from 'object' or changes='{}'::jsonb or changes-array['status','publicReply']<>'{}'::jsonb or
 exists(select 1 from jsonb_each(changes) where jsonb_typeof(value)<>'string') or
 changes->>'status' not in ('open','in_progress','resolved','closed') or length(changes->>'publicReply')>6000 then raise exception 'INVALID_REPORT'; end if;
 select payload into strict prior from taithai_private.site_reports where id=report_id for update;
 next:=prior||changes;
 update taithai_private.site_reports set payload=next,updated_at=now() where id=report_id;
 insert into taithai_private.site_audit(actor_id,action,payload) values(auth.uid(),'report_update',jsonb_build_object('id',report_id,'fromStatus',prior->>'status','toStatus',next->>'status','publicReply',next->>'publicReply'));
 return jsonb_build_object('id',report_id,'status',next->>'status','publicReply',next->>'publicReply');
end $$;
create function public.taithai_track_events(events jsonb) returns void language plpgsql security definer set search_path='' as $$
declare e jsonb; uid text:=taithai_private.account_id(); email text;
begin
 if jsonb_typeof(events) is distinct from 'array' or jsonb_array_length(events) not between 1 and 20 then raise exception 'INVALID_EVENTS'; end if;
 select u.email into email from auth.users u where id=auth.uid();
 for e in select value from jsonb_array_elements(events) loop
 if not e ?& array['eventId','sessionId','name','app','path','action','device','durationSeconds','clientAt','consentVersion'] or
 e-array['eventId','sessionId','name','app','path','action','device','durationSeconds','clientAt','consentVersion']<>'{}'::jsonb
 or exists(select 1 from jsonb_each(e-array['durationSeconds','consentVersion']) where jsonb_typeof(value)<>'string')
 or e->>'eventId' !~ '^[A-Za-z0-9_-]{12,128}$' or e->>'sessionId' !~ '^[A-Za-z0-9_-]{12,64}$' or
 e->>'name' not in ('page_view','app_open','preference_change','report_submitted','help_view','signin','signout','click','heartbeat')
 or e->>'device' not in ('mobile','tablet','desktop') or length(e->>'app') not between 1 and 80 or length(e->>'action')>80
 or length(e->>'path')>240 or e->>'path' !~ '^/([^/?#][^?#]*)?$' or e->'consentVersion' <> '1'::jsonb
 or jsonb_typeof(e->'durationSeconds')<>'number' or (e->>'durationSeconds')::integer not between 0 and 60 or length(e->>'clientAt')>40
 then raise exception 'INVALID_EVENT'; end if;
 insert into taithai_private.site_events(id,payload) values(e->>'eventId',e||jsonb_build_object(
 'actorUid',coalesce(uid,''),'actorEmail',coalesce(email,''),'actorName',''));
 end loop;
end $$;
create function public.taithai_events(start_time timestamptz default null,end_time timestamptz default null,
 cursor_time timestamptz default null,cursor_id text default '',page_size int default 500) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not taithai_private.is_owner() then raise exception 'OWNER_REQUIRED'; end if;
 return (select coalesce(jsonb_agg(row_data order by created_at desc,id desc),'[]'::jsonb) from (
 select id,created_at,payload||jsonb_build_object('id',id,'createdAt',created_at) as row_data from taithai_private.site_events
 where (start_time is null or created_at>=start_time) and (end_time is null or created_at<=end_time)
 and (cursor_time is null or (created_at,id)<(cursor_time,cursor_id)) order by created_at desc,id desc limit least(greatest(page_size,1),500)) t);
end $$;
revoke all on function taithai_private.is_owner(),public.taithai_set_visibility(jsonb,int),public.taithai_private_drive(),
 public.taithai_submit_report(text,jsonb),public.taithai_reports(text,text,boolean,timestamptz,text,int),
 public.taithai_update_report(text,jsonb),public.taithai_track_events(jsonb),public.taithai_events(timestamptz,timestamptz,timestamptz,text,int)
 from public,anon,authenticated;
grant execute on function public.taithai_submit_report(text,jsonb),public.taithai_track_events(jsonb) to anon,authenticated;
grant execute on function public.taithai_set_visibility(jsonb,int),public.taithai_private_drive(),public.taithai_reports(text,text,boolean,timestamptz,text,int),
public.taithai_update_report(text,jsonb),public.taithai_events(timestamptz,timestamptz,timestamptz,text,int) to authenticated;
commit;
