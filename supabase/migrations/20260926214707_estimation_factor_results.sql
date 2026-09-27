-- First Daily guess wins. Returning the raw guesses is only allowed after the
-- caller has submitted for that day, so the answer is not exposed beforehand.
create or replace function public.estimation_daily_submit_v2(
  p_player_id text, p_player_name text, p_guess numeric, p_answer numeric,
  p_source_id text, p_day date default current_date
) returns void language plpgsql security definer set search_path='' as $$
declare v_difference numeric; v_accuracy numeric;
begin
  if p_guess is null or p_guess<0 or p_answer is null or p_answer<=0 then raise exception 'guess and answer must be positive'; end if;
  if p_source_id is null or p_source_id not like 'wiki:%' then raise exception 'invalid source'; end if;
  v_difference:=abs(p_guess-p_answer);
  v_accuracy:=greatest(0,100-(v_difference/p_answer*100));
  insert into public.estimation_daily_scores(day,player_id,player_name,guess,answer,difference,accuracy)
  values(p_day,p_player_id,left(coalesce(nullif(trim(p_player_name),''),'Gast'),24),p_guess,p_answer,v_difference,v_accuracy)
  on conflict(day,player_id) do nothing;
end $$;

create or replace function public.estimation_daily_leaderboard_v2(
  p_day date default current_date, p_player_id text default ''
) returns table(player_name text, guess numeric, answer numeric, factor numeric, distance numeric, is_me boolean)
language sql stable security definer set search_path='' as $$
  select s.player_name,s.guess,s.answer::numeric,
    s.guess/nullif(s.answer,0),
    case when s.guess>0 and s.answer>0 then abs(ln(s.guess/s.answer)) else null end,
    s.player_id=p_player_id
  from public.estimation_daily_scores s
  where s.day=p_day
    and p_player_id<>''
    and exists(select 1 from public.estimation_daily_scores mine where mine.day=p_day and mine.player_id=p_player_id)
  order by case when s.guess>0 and s.answer>0 then abs(ln(s.guess/s.answer)) else null end nulls last,s.created_at
  limit 500
$$;

revoke execute on function public.estimation_daily_leaderboard_v2(date,text) from public;
grant execute on function public.estimation_daily_leaderboard_v2(date,text) to anon,authenticated;
