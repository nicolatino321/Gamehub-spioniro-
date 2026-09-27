-- Keep the first completed Daily Wordle result for each account and language.
-- Reopening or replaying the daily must not improve an existing leaderboard entry.
create or replace function public.wordle_daily_submit(
  p_username text,
  p_code text,
  p_day date,
  p_language text,
  p_attempts integer,
  p_solved boolean
) returns void
language plpgsql
security definer
set search_path=public,extensions
as $$
declare
  v_me public.accounts%rowtype;
  v_attempts integer;
begin
  v_me := public._social_require_account(p_username,p_code);
  if p_language not in ('de','en') then raise exception 'invalid language'; end if;
  if p_day <> current_date then raise exception 'daily result must be for today'; end if;
  v_attempts := case when p_solved then greatest(1,least(coalesce(p_attempts,7),6)) else 7 end;

  insert into public.wordle_daily_results(user_id,day,language,attempts,solved)
  values(v_me.id,p_day,p_language,v_attempts,p_solved)
  on conflict(user_id,day,language) do nothing;
end
$$;

revoke execute on function public.wordle_daily_submit(text,text,date,text,integer,boolean) from public;
grant execute on function public.wordle_daily_submit(text,text,date,text,integer,boolean) to anon,authenticated;
