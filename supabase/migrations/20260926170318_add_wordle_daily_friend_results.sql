-- Wordle Daily results visible only to the player and accepted friends.
create table if not exists public.wordle_daily_results (
  user_id uuid not null references public.accounts(id) on delete cascade,
  day date not null,
  language text not null check (language in ('de','en')),
  attempts integer not null check (attempts between 1 and 7),
  solved boolean not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id,day,language)
);

create index if not exists wordle_daily_results_day_idx
  on public.wordle_daily_results(day,language,solved,attempts);

alter table public.wordle_daily_results enable row level security;
revoke all on public.wordle_daily_results from public,anon,authenticated;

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
  on conflict(user_id,day,language) do update set
    solved=public.wordle_daily_results.solved or excluded.solved,
    attempts=case
      when public.wordle_daily_results.solved and excluded.solved then least(public.wordle_daily_results.attempts,excluded.attempts)
      when excluded.solved then excluded.attempts
      else public.wordle_daily_results.attempts
    end,
    updated_at=now();
end
$$;

create or replace function public.wordle_daily_friends(
  p_username text,
  p_code text,
  p_day date,
  p_language text
) returns table(display_name text,attempts integer,solved boolean,is_me boolean)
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
  select a.display_name,r.attempts,r.solved,(r.user_id=v_me.id)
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

revoke execute on function public.wordle_daily_submit(text,text,date,text,integer,boolean) from public;
revoke execute on function public.wordle_daily_friends(text,text,date,text) from public;
grant execute on function public.wordle_daily_submit(text,text,date,text,integer,boolean) to anon,authenticated;
grant execute on function public.wordle_daily_friends(text,text,date,text) to anon,authenticated;

create or replace function public.estimation_daily_submit_v2(
  p_player_id text,
  p_player_name text,
  p_guess numeric,
  p_answer numeric,
  p_source_id text,
  p_day date default current_date
) returns void
language plpgsql
security definer
set search_path=''
as $$
declare
  v_difference numeric;
  v_accuracy numeric;
begin
  if p_guess is null or p_answer is null then raise exception 'guess and answer required'; end if;
  if p_source_id is null or p_source_id not like 'wiki:%' then raise exception 'invalid source'; end if;
  v_difference:=abs(p_guess-p_answer);
  v_accuracy:=greatest(0,100-(v_difference/greatest(abs(p_answer),1)*100));
  insert into public.estimation_daily_scores(day,player_id,player_name,guess,answer,difference,accuracy)
  values(p_day,p_player_id,left(coalesce(nullif(trim(p_player_name),''),'Gast'),24),p_guess,p_answer,v_difference,v_accuracy)
  on conflict(day,player_id) do update set
    player_name=excluded.player_name,
    guess=excluded.guess,
    answer=excluded.answer,
    difference=excluded.difference,
    accuracy=excluded.accuracy,
    created_at=now();
end
$$;

revoke execute on function public.estimation_daily_submit_v2(text,text,numeric,numeric,text,date) from public;
grant execute on function public.estimation_daily_submit_v2(text,text,numeric,numeric,text,date) to anon,authenticated;
