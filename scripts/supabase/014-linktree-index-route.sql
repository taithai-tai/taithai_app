begin;
-- Vercel canonicalizes /linktree/index/ to the editor at /linktree/.
create function taithai_private.check_linktree_route() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.username='index' then raise exception 'USERNAME_TAKEN'; end if;
  return new;
end $$;
revoke all on function taithai_private.check_linktree_route() from public,anon,authenticated;
create trigger check_linktree_route before insert or update of username on taithai_private.linktree_accounts
  for each row execute function taithai_private.check_linktree_route();
commit;
