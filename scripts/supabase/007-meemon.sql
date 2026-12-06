begin;
-- Historical Firebase records remain separate until the original data is available.
create table if not exists taithai_private.meemon_sessions (
  id uuid primary key default gen_random_uuid(), starts bigint not null, ends bigint,
  participants jsonb not null, voided boolean not null default false, revision integer not null default 1,
  check (starts >= 0 and (ends is null or ends >= starts))
);
create unique index if not exists meemon_one_live on taithai_private.meemon_sessions ((true)) where ends is null and not voided;
create table if not exists taithai_private.meemon_settings (
  key text primary key, value jsonb not null, revision integer not null
);
create table if not exists taithai_private.meemon_history (
  id uuid primary key default gen_random_uuid(), at bigint not null, scope text not null, event jsonb not null, actor_id uuid not null
);
revoke all on taithai_private.meemon_sessions,taithai_private.meemon_settings,taithai_private.meemon_history from public, anon, authenticated;

create or replace function taithai_private.meemon_view(s taithai_private.meemon_sessions) returns jsonb
language sql immutable strict set search_path='' as $$
  select jsonb_build_object('id',s.id,'startedAt',s.starts,'endedAt',s.ends,'participants',s.participants,'voided',s.voided,'revision',s.revision);
$$;
create or replace function taithai_private.meemon_events(section text) returns jsonb
language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(event || jsonb_build_object('at',at,'id',id,'actor','ไทยไทย') order by at desc,id),'[]'::jsonb)
  from taithai_private.meemon_history where scope=section;
$$;

create or replace function public.taithai_meemon(action text, payload jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  ms bigint; s taithai_private.meemon_sessions; old_value jsonb; next_value jsonb; result jsonb;
  roster jsonb:=payload->'participants'; members jsonb; person text; member_email text;
  period text:=payload->>'month'; reason text:=trim(payload->>'reason'); slot text; section text;
  rev integer; event jsonb; amount numeric; field text;
begin
  if not taithai_private.is_owner() then raise exception 'OWNER_REQUIRED'; end if;
  if jsonb_typeof(payload) is distinct from 'object' or octet_length(payload::text)>12000 then raise exception 'INVALID_MEEMON'; end if;
  if action in ('start','stop','edit','saveTeam','savePayroll') then perform pg_advisory_xact_lock(75003108); end if;
  ms:=floor(extract(epoch from clock_timestamp())*1000);
  if action='live' then
    return jsonb_build_object('serverNow',ms,'actor','ไทยไทย','memberId','taithai','isOwner',true,
      'sessions',(select coalesce(jsonb_agg(taithai_private.meemon_view(r) order by r.starts desc,r.id),'[]'::jsonb) from taithai_private.meemon_sessions r),
      'events',taithai_private.meemon_events('live'));
  end if;
  if action in ('payroll','savePayroll') and coalesce(period,'') !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then raise exception 'INVALID_MEEMON'; end if;
  if action='team' then
    select value,revision into members,rev from taithai_private.meemon_settings where key='team';
    return jsonb_build_object('members',coalesce(members,'{"nay":null,"phone":null}'),'revision',coalesce(rev,0),'audits',taithai_private.meemon_events('team'));
  elsif action='payroll' then
    select jsonb_object_agg(p,r.value) into result from unnest(array['nay','taithai','phone']) p
    left join taithai_private.meemon_settings r on r.key=period||'/'||p;
    return jsonb_build_object('records',result,'audits',taithai_private.meemon_events(period));
  end if;
  if action in ('edit','saveTeam','savePayroll') and coalesce(length(reason),0) not between 1 and 500 then raise exception 'INVALID_MEEMON'; end if;
  if action in ('start','edit') then
    if jsonb_typeof(roster) is distinct from 'array' then raise exception 'INVALID_MEEMON'; end if;
    if jsonb_array_length(roster) not between 1 and 3 or exists(select 1 from jsonb_array_elements_text(roster) p
        group by p having p is null or p not in ('nay','taithai','phone') or count(*)>1) then raise exception 'INVALID_MEEMON'; end if;
  end if;
  if action in ('start','stop','edit') then
    if action='start' then
      insert into taithai_private.meemon_sessions(starts,participants) values(ms,roster) returning * into s;
    else
      select * into s from taithai_private.meemon_sessions where id=(payload->>'id')::uuid;
      if not found then raise exception 'MEEMON_NOT_FOUND'; end if;
      if s.revision is distinct from (payload->>'revision')::integer then raise exception 'MEEMON_CHANGED'; end if;
      old_value:=taithai_private.meemon_view(s);
      if action='stop' then
        if s.voided or s.ends is not null then raise exception 'MEEMON_CHANGED'; end if;
        s.ends:=ms;
      else
        if jsonb_typeof(payload->'startedAt') is distinct from 'number' or not payload ? 'endedAt'
          or jsonb_typeof(payload->'endedAt') not in ('null','number') then raise exception 'INVALID_MEEMON'; end if;
        s.starts:=(payload->>'startedAt')::bigint; s.ends:=(payload->>'endedAt')::bigint;
        if s.starts<0 or s.starts>ms or s.ends>ms or s.ends<s.starts then raise exception 'INVALID_MEEMON'; end if;
        s.participants:=roster; s.voided:=coalesce((payload->>'voided')::boolean,s.voided);
      end if;
      update taithai_private.meemon_sessions set starts=s.starts, ends=s.ends, voided=s.voided, participants=s.participants, revision=s.revision+1
        where id=s.id returning * into s;
    end if;
    next_value:=taithai_private.meemon_view(s); section:='live';
    event:=jsonb_build_object('type',case when action='edit' and s.voided and not (old_value->>'voided')::boolean then 'void' else action end,
      'memberId','taithai','sessionId',s.id,'reason',reason,'before',old_value,'after',next_value);
    result:=jsonb_build_object('session',next_value,'serverNow',ms);
  elsif action in ('saveTeam','savePayroll') then
    if action='saveTeam' then
      slot:='team'; section:='team'; members:=payload->'members'; next_value:='{}';
      if jsonb_typeof(members) is distinct from 'object' or not members ?& array['nay','phone'] then raise exception 'INVALID_MEEMON'; end if;
      foreach person in array array['nay','phone'] loop
        member_email:=nullif(lower(trim(members->>person)),'');
        if member_email is not null and (length(member_email)>254 or member_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
          or member_email=lower(auth.jwt()->>'email')) then raise exception 'INVALID_MEEMON'; end if;
        next_value:=next_value||jsonb_build_object(person,member_email);
      end loop;
      if next_value->>'nay'=next_value->>'phone' then raise exception 'INVALID_MEEMON'; end if;
    else
      person:=payload->>'person';
      if coalesce(person,'') not in ('nay','taithai','phone') then raise exception 'INVALID_MEEMON'; end if;
      slot:=period||'/'||person; section:=period; next_value:='{}';
      foreach field in array array['base','work','spirit'] loop
        if jsonb_typeof(payload->field) is distinct from 'number' then raise exception 'INVALID_MEEMON'; end if;
        amount:=(payload->>field)::numeric;
        if amount<0 or amount>(case when field='base' then 100000000 else 15 end) or amount<>round(amount,2) then raise exception 'INVALID_MEEMON'; end if;
        next_value:=next_value||jsonb_build_object(field,amount);
      end loop;
    end if;
    select value,revision into old_value,rev from taithai_private.meemon_settings where key=slot;
    rev:=coalesce(rev,0);
    if rev is distinct from (payload->>'revision')::int then raise exception 'MEEMON_CHANGED'; end if;
    rev:=rev+1;
    if action='savePayroll' then next_value:=next_value||jsonb_build_object('revision',rev); end if;
    insert into taithai_private.meemon_settings(key,value,revision) values(slot,next_value,rev)
      on conflict(key) do update set value=excluded.value,revision=excluded.revision;
    event:=jsonb_build_object('type',case when action='saveTeam' then 'team' else 'payroll' end,'memberId',case when action='savePayroll' then person else null end,'reason',reason,'before',old_value,'after',next_value);
    result:=case when action='saveTeam' then jsonb_build_object('members',next_value,'revision',rev) else jsonb_build_object('record',next_value) end;
  else raise exception 'INVALID_MEEMON'; end if;
  insert into taithai_private.meemon_history(at,scope,event,actor_id) values(ms,section,event,auth.uid());
  return result;
exception when unique_violation then raise exception 'MEEMON_ACTIVE';
  when invalid_text_representation or numeric_value_out_of_range then raise exception 'INVALID_MEEMON';
end $$;
revoke all on function public.taithai_meemon(text,jsonb) from public,anon;
grant execute on function public.taithai_meemon(text,jsonb) to authenticated;
commit;
