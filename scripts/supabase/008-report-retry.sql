begin;
create or replace function public.taithai_submit_report(report_id text, report jsonb) returns void language plpgsql security definer set search_path='' as $$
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
 'status','open','publicReply','','ownerUid',coalesce(uid,''),'ownerEmail',coalesce(e,''),'ownerName','')) on conflict(id) do nothing;
 if not found and not exists(select 1 from taithai_private.site_reports r where r.id=report_id
   and r.owner_id is not distinct from uid and r.payload @> report) then raise exception 'INVALID_REPORT'; end if;
end $$;
commit;
