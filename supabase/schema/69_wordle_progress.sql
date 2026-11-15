-- Own-account Wordle words. Access follows the existing custom account/code authentication.
-- No direct Data API access: the RPC checks credentials before reading or locking a row.
create table if not exists public.wordle_daily_progress (
  user_id uuid not null references public.accounts(id) on delete cascade,
  day date not null,
  language text not null check (language in ('de','en')),
  state jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, day, language)
);
alter table public.wordle_daily_progress enable row level security;
revoke all on public.wordle_daily_progress from public, anon, authenticated;

create or replace function public.wordle_daily_sync(
  p_username text, p_code text, p_day date, p_language text, p_state jsonb default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_me public.accounts%rowtype;
  v_old jsonb;
  v_state jsonb;
  v_guesses jsonb;
  v_count integer;
  v_solved boolean;
  v_today date := (pg_catalog.now() at time zone 'Europe/Berlin')::date;
begin
  v_me := public._social_require_account(p_username, p_code);
  if p_language is null or p_language not in ('de','en') then raise exception 'invalid language'; end if;
  if p_day is null or p_day not in (v_today, v_today-1) then raise exception 'invalid day'; end if;
  if p_state is null then
    select state into v_old from public.wordle_daily_progress where user_id=v_me.id and day=p_day and language=p_language;
    return v_old;
  end if;
  if pg_catalog.jsonb_typeof(p_state) <> 'object' or pg_catalog.octet_length(p_state::text)>2048
    or coalesce(p_state->>'answer','') !~ '^[A-Z]{5}$'
    or p_state->>'sourceVersion' is distinct from '2'
    or pg_catalog.jsonb_typeof(p_state->'guesses') is distinct from 'array' then raise exception 'invalid state'; end if;
  v_guesses := p_state->'guesses';
  v_count := pg_catalog.jsonb_array_length(v_guesses);
  if v_count>6 or exists(select 1 from pg_catalog.jsonb_array_elements(v_guesses) g where pg_catalog.jsonb_typeof(g) <> 'string' or (g #>> '{}') !~ '^[A-Z]{5}$')
    or exists(select 1 from pg_catalog.jsonb_array_elements_text(v_guesses) with ordinality g(word,n) where word=p_state->>'answer' and n<v_count)
    then raise exception 'invalid guesses'; end if;
  v_solved := coalesce(v_guesses->>(v_count-1)=p_state->>'answer',false);
  v_state := pg_catalog.jsonb_build_object('sourceVersion',2,'answer',p_state->>'answer','guesses',v_guesses,'ended',v_solved or v_count=6,'solved',v_solved);

  -- Import an old local board only when it matches the already submitted first result.
  if exists(select 1 from public.wordle_daily_results where user_id=v_me.id and day=p_day and language=p_language
      and (not (v_solved or v_count=6) or solved<>v_solved or attempts<>case when v_solved then v_count else 7 end))
    and not exists(select 1 from public.wordle_daily_progress where user_id=v_me.id and day=p_day and language=p_language) then return null; end if;
  insert into public.wordle_daily_progress(user_id,day,language,state) values(v_me.id,p_day,p_language,v_state)
    on conflict(user_id,day,language) do nothing;
  select state into v_old from public.wordle_daily_progress where user_id=v_me.id and day=p_day and language=p_language for update;
  -- Only append to the same history. A stale device cannot erase words or restart a completed day.
  if not (v_old->>'ended')::boolean and v_old->>'answer'=v_state->>'answer'
    and pg_catalog.jsonb_array_length(v_old->'guesses')<=v_count
    and not exists(select 1 from pg_catalog.jsonb_array_elements(v_old->'guesses') with ordinality g(word,n) where word is distinct from v_guesses->(n::integer-1)) then
    update public.wordle_daily_progress set state=v_state,updated_at=pg_catalog.now() where user_id=v_me.id and day=p_day and language=p_language;
    v_old := v_state;
  end if;
  if (v_old->>'ended')::boolean then
    insert into public.wordle_daily_results(user_id,day,language,attempts,solved)
      values(v_me.id,p_day,p_language,case when (v_old->>'solved')::boolean then pg_catalog.jsonb_array_length(v_old->'guesses') else 7 end,(v_old->>'solved')::boolean)
      on conflict(user_id,day,language) do nothing;
  end if;
  return v_old;
end $$;
revoke all on function public.wordle_daily_sync(text,text,date,text,jsonb) from public;
grant execute on function public.wordle_daily_sync(text,text,date,text,jsonb) to anon,authenticated;

-- Keep the legacy submission endpoint aligned with the browser's Berlin day.
create or replace function public.wordle_daily_submit(p_username text,p_code text,p_day date,p_language text,p_attempts integer,p_solved boolean)
returns void language plpgsql security definer set search_path='' as $$
declare v_me public.accounts%rowtype; v_today date := (pg_catalog.now() at time zone 'Europe/Berlin')::date;
begin
  v_me := public._social_require_account(p_username,p_code);
  if p_language is null or p_language not in ('de','en') then raise exception 'invalid language'; end if;
  if p_day is null or p_day not in (v_today,v_today-1) then raise exception 'invalid day'; end if;
  if p_solved is null or p_attempts is null or p_attempts not between 1 and 7 then raise exception 'invalid result'; end if;
  insert into public.wordle_daily_results(user_id,day,language,attempts,solved)
    values(v_me.id,p_day,p_language,case when p_solved then least(p_attempts,6) else 7 end,p_solved)
    on conflict(user_id,day,language) do nothing;
end $$;
revoke all on function public.wordle_daily_submit(text,text,date,text,integer,boolean) from public;
grant execute on function public.wordle_daily_submit(text,text,date,text,integer,boolean) to anon,authenticated;
