-- Wordle-Daily: Freundesliste liefert Benutzername und Profilbild (gleiche Bestenlisten-Zeilen wie die anderen Spiele)
drop function if exists public.wordle_daily_friends(text,text,date,text);
create or replace function public.wordle_daily_friends(
  p_username text,
  p_code text,
  p_day date,
  p_language text
) returns table(display_name text,attempts integer,solved boolean,is_me boolean,user_id uuid,username text,avatar text)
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
  select a.display_name,r.attempts,r.solved,(r.user_id=v_me.id),a.id,a.username,coalesce(av.value,nullif(a.avatar,''))
  from public.wordle_daily_results r
  join public.accounts a on a.id=r.user_id
  left join public.avatars av on av.id=a.avatar_id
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
    and (a.id=v_me.id or not coalesce(a.ban_leaderboard,false))
  order by (r.user_id=v_me.id) desc,r.solved desc,r.attempts,a.display_name;
end
$$;

revoke execute on function public.wordle_daily_friends(text,text,date,text) from public;
grant execute on function public.wordle_daily_friends(text,text,date,text) to anon,authenticated;
