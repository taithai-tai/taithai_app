begin;
create table taithai_private.auth_channels (
  singleton boolean primary key default true check(singleton), email_ready boolean not null default false
);
insert into taithai_private.auth_channels default values;
create function public.taithai_auth_channels() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('email',email_ready,'google',false) from taithai_private.auth_channels where singleton
$$;
revoke all on function public.taithai_auth_channels() from public;
grant execute on function public.taithai_auth_channels() to anon,authenticated;
commit;
