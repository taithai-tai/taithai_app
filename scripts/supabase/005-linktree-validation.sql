begin;
create function taithai_private.safe_profile_image(src jsonb, max_len int) returns boolean
language sql immutable set search_path='' as $$
  select src is null or (jsonb_typeof(src)='string' and length(src#>>'{}')<=max_len and
    ((src#>>'{}')='' or (src#>>'{}') ~ '^data:image/((jpeg|webp);base64,[A-Za-z0-9+/]+|png;base64,iVBORw0KGgo[A-Za-z0-9+/]+)={0,2}$'))
$$;
alter table taithai_private.linktree_accounts add constraint valid_render_fields check(
  taithai_private.safe_profile_image(profile->'avatar',64000) and taithai_private.safe_profile_image(profile->'background',420000)
  and coalesce(profile->>'theme','monogram') in ('monogram','tidal','glacier','dusk','prism','ember','matcha','moon','pearl','orchid')
  and coalesce(profile->>'accent','#000000') ~ '^#[A-Fa-f0-9]{6}$'
  and coalesce(profile->>'textTone','dark') in ('dark','light') and coalesce(profile->>'buttonStyle','glass') in ('glass','solid','outline')
  and coalesce(profile->>'alignment','center') in ('left','center') and coalesce(profile->>'socialLabel','name') in ('name','handle')
  and coalesce(profile->>'linkLayout','list') in ('list','grid') and coalesce((profile->>'glass')::int,55) between 0 and 100
  and coalesce((profile->>'overlay')::int,4) between 0 and 100);
create function taithai_private.validate_profile_links() returns trigger language plpgsql set search_path='' as $$
declare b jsonb;
begin
 for b in select value from jsonb_array_elements(new.profile->'links') loop
   if not taithai_private.safe_profile_image(b->'thumbnail',20000) or
      coalesce(b->>'kind','link') not in ('link','heading','text','social','youtube','spotify','event','milestone','quote')
      or length(coalesce(b->>'subtitle',''))>220 then raise exception 'INVALID_LINK'; end if;
 end loop;
 return new;
end $$;
create trigger validate_linktree_blocks before insert or update on taithai_private.linktree_accounts
 for each row execute function taithai_private.validate_profile_links();
revoke all on function taithai_private.safe_profile_image(jsonb,int),taithai_private.validate_profile_links() from public,anon,authenticated;
commit;
