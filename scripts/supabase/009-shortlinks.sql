begin;
create table if not exists taithai_private.shortlinks (
  code text primary key, owner_id text, request_id uuid unique not null,
  destination text not null, label text not null default '', active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists shortlinks_owner_created on taithai_private.shortlinks(owner_id,created_at desc);
revoke all on taithai_private.shortlinks from public,anon,authenticated;
create or replace function public.taithai_shortlink_create(destination_url text, request_id uuid) returns text
language plpgsql security definer set search_path='' as $$
declare uid text:=taithai_private.account_id(); existing taithai_private.shortlinks; token text;
begin
  if destination_url is null or length(destination_url) not between 10 and 4096 or destination_url !~* '^https?://[^/@?#[:space:]]+([/?#]|$)'
    or destination_url ~ '[[:space:][:cntrl:]]' or request_id is null then raise exception 'INVALID_URL'; end if;
  perform pg_advisory_xact_lock(75003109);
  select * into existing from taithai_private.shortlinks s where s.request_id=$2;
  if found then
    if existing.destination=destination_url and existing.owner_id is not distinct from uid then return existing.code; end if;
    raise exception 'INVALID_REQUEST';
  end if;
  if (select count(*) from taithai_private.shortlinks where created_at>now()-interval '1 minute' and owner_id is not distinct from uid)>=
    (case when uid is null then 100 else 30 end) then raise exception 'SHORTLINK_LIMIT'; end if;
  token:='t-'||left(replace(gen_random_uuid()::text,'-',''),14);
  insert into taithai_private.shortlinks(code,owner_id,request_id,destination) values(token,uid,$2,destination_url);
  return token;
end $$;
create or replace function public.taithai_shortlink_resolve(short_code text) returns text
language sql stable security definer set search_path='' as $$
  select case when active then destination else '' end from taithai_private.shortlinks where code=short_code;
$$;
create or replace function public.taithai_shortlink_list(before_time timestamptz default null, before_code text default '') returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(s) order by created_at desc,code desc),'[]'::jsonb) from (
    select code,destination,label,active,created_at from taithai_private.shortlinks
    where owner_id=taithai_private.account_id() and (before_time is null or (created_at,code)<(before_time,before_code))
    order by created_at desc,code desc limit 50
  ) s;
$$;
create or replace function public.taithai_shortlink_update(short_code text,title text,enabled boolean) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if title is null or length(title)>80 or enabled is null then raise exception 'INVALID_REQUEST'; end if;
  update taithai_private.shortlinks set label=trim(title),active=enabled
    where code=short_code and owner_id=taithai_private.account_id();
  return found;
end $$;
revoke all on function public.taithai_shortlink_create(text,uuid),public.taithai_shortlink_resolve(text),public.taithai_shortlink_list(timestamptz,text),public.taithai_shortlink_update(text,text,boolean) from public,anon,authenticated;
grant execute on function public.taithai_shortlink_create(text,uuid),public.taithai_shortlink_resolve(text) to anon,authenticated;
grant execute on function public.taithai_shortlink_list(timestamptz,text),public.taithai_shortlink_update(text,text,boolean) to authenticated;
commit;
