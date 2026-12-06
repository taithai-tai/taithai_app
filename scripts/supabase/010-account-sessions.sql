begin;
create or replace function public.taithai_my_sessions() returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'current', id::text=(auth.jwt()->>'session_id'), 'seen', coalesce(refreshed_at,updated_at,created_at),
    'browser', case when user_agent ilike '%Edg%' then 'Edge' when user_agent ilike '%Firefox%' then 'Firefox'
      when user_agent ilike '%Chrome%' or user_agent ilike '%CriOS%' then 'Chrome' when user_agent ilike '%Safari%' then 'Safari' else '' end,
    'platform',case when user_agent ilike '%iPhone%' then 'iPhone' when user_agent ilike '%iPad%' then 'iPad'
      when user_agent ilike '%Android%' then 'Android' when user_agent ilike '%Windows%' then 'Windows'
      when user_agent ilike '%Macintosh%' then 'Mac' when user_agent ilike '%Linux%' then 'Linux' else '' end
  ) order by coalesce(refreshed_at,updated_at,created_at) desc),'[]'::jsonb)
  from auth.sessions where user_id=auth.uid() and (not_after is null or not_after>now());
$$;
revoke all on function public.taithai_my_sessions() from public,anon;
grant execute on function public.taithai_my_sessions() to authenticated;
commit;
