-- Account-IDs f?r anklickbare Daily-Freundeslisten.
drop function if exists public.wordle_daily_friends(text,text,date,text);
create or replace function public.wordle_daily_friends(
  p_username text,
  p_code text,
  p_day date,
  p_language text
) returns table(display_name text,attempts integer,solved boolean,is_me boolean,user_id uuid)
language plpgsql
security definer
set search_path=public,extensions
as $$
declare
  v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_username,p_code);
  if p_language not in ('de','en') then raise exception 'invalid language'; end if;
  return query
  select a.display_name,r.attempts,r.solved,(r.user_id=v_me.id),a.id
  from public.wordle_daily_results r
  join public.accounts a on a.id=r.user_id
  where r.day=p_day
    and r.language=p_language
    and (
      r.user_id=v_me.id
      or exists(
        select 1 from public.friendships f
        where f.status='accepted'
          and ((f.requester_id=v_me.id and f.addressee_id=r.user_id)
            or (f.addressee_id=v_me.id and f.requester_id=r.user_id))
      )
    )
    and not public._social_is_blocked(v_me.id,r.user_id)
  order by (r.user_id=v_me.id) desc,r.solved desc,r.attempts,a.display_name;
end
$$;


revoke execute on function public.wordle_daily_friends(text,text,date,text) from public;
grant execute on function public.wordle_daily_friends(text,text,date,text) to anon, authenticated;
drop function if exists public.sudoku_daily_friends(text,text,date);
create or replace function public.sudoku_daily_friends(p_username text, p_code text, p_day date)
returns table(display_name text, seconds integer, is_me boolean,user_id uuid)
language plpgsql security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_username, p_code);
  return query
  select a.display_name, r.seconds, (r.user_id = v_me.id),a.id
  from public.sudoku_daily_results r
  join public.accounts a on a.id = r.user_id
  where r.day = p_day
    and (
      r.user_id = v_me.id
      or exists (
        select 1 from public.friendships f
        where f.status = 'accepted'
          and ((f.requester_id = v_me.id and f.addressee_id = r.user_id)
            or (f.addressee_id = v_me.id and f.requester_id = r.user_id))
      )
    )
    and not public._social_is_blocked(v_me.id, r.user_id)
  order by r.seconds, a.display_name;
end $$;


revoke execute on function public.sudoku_daily_friends(text,text,date) from public;
grant execute on function public.sudoku_daily_friends(text,text,date) to anon, authenticated;
notify pgrst, 'reload schema';
