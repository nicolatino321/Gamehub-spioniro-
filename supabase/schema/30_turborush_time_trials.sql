-- =============================================================================
-- Turbo Rush Time Trials: tägliche/wöchentliche Challenge + Bestzeiten
-- =============================================================================

create table if not exists turborush_time_trial_scores (
  id             bigint generated always as identity primary key,
  period_type    text not null check (period_type in ('daily', 'weekly')),
  period_key     date not null,
  seed           bigint not null check (seed between 0 and 4294967295),
  account_id     uuid not null references accounts(id) on delete cascade,
  time_ms        integer not null check (time_ms between 1000 and 3600000),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint turborush_time_trial_scores_period_account_key
    unique (period_type, period_key, account_id)
);

create index if not exists turborush_time_trial_scores_leaderboard_idx
  on turborush_time_trial_scores (period_type, period_key, time_ms, updated_at);

alter table turborush_time_trial_scores enable row level security;
revoke all on table turborush_time_trial_scores from anon, authenticated;

-- UTC-Tagesdatum bzw. Montag der aktuellen UTC-Woche.
create or replace function turborush_time_trial_period_key(p_period_type text)
returns date
language sql stable security invoker set search_path = '' as $$
  select case lower(trim(p_period_type))
    when 'daily' then (now() at time zone 'utc')::date
    when 'weekly' then date_trunc('week', now() at time zone 'utc')::date
    else null
  end;
$$;

-- FNV-1a über einen reinen ASCII-Challenge-Key; entspricht time-trial.js.
-- v2 trennt die neuen Drei-Runden-Zeiten von früheren Ein-Runden-Zeiten.
create or replace function turborush_time_trial_seed(p_period_type text, p_period_key date)
returns bigint
language plpgsql immutable security invoker set search_path = '' as $$
declare
  v_text text := 'turborush:v2:' || lower(trim(p_period_type)) || ':' || p_period_key::text;
  v_hash bigint := 2166136261;
  v_i integer;
begin
  for v_i in 1..length(v_text) loop
    v_hash := ((v_hash # ascii(substr(v_text, v_i, 1))) * 16777619) & 4294967295;
  end loop;
  return v_hash;
end;
$$;

create or replace function turborush_time_trial_submit(
  p_username text,
  p_code text,
  p_period_type text,
  p_time_ms integer
) returns table(saved boolean, best_time_ms integer)
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_account accounts%rowtype;
  v_period text := lower(trim(coalesce(p_period_type, '')));
  v_key date;
  v_seed bigint;
  v_saved boolean := false;
begin
  if v_period not in ('daily', 'weekly') then raise exception 'invalid period type'; end if;
  if p_time_ms is null or p_time_ms < 1000 or p_time_ms > 3600000 then
    raise exception 'invalid time';
  end if;

  select * into v_account from accounts where username = lower(trim(coalesce(p_username, '')));
  if not found then raise exception 'account not found'; end if;
  if coalesce(v_account.locked, false) then raise exception 'account locked'; end if;
  if v_account.locked_until is not null and v_account.locked_until > now() then
    raise exception 'account locked';
  end if;
  if v_account.code_hash is null
     or v_account.code_hash <> crypt(upper(trim(coalesce(p_code, ''))), v_account.code_hash) then
    raise exception 'wrong code';
  end if;

  v_key := turborush_time_trial_period_key(v_period);
  v_seed := turborush_time_trial_seed(v_period, v_key);

  insert into turborush_time_trial_scores (period_type, period_key, seed, account_id, time_ms)
  values (v_period, v_key, v_seed, v_account.id, p_time_ms)
  on conflict (period_type, period_key, account_id) do update
    set time_ms = excluded.time_ms,
        seed = excluded.seed,
        updated_at = now()
    where excluded.seed <> turborush_time_trial_scores.seed
       or excluded.time_ms < turborush_time_trial_scores.time_ms;
  v_saved := found;

  return query
    select v_saved, s.time_ms
    from turborush_time_trial_scores s
    where s.period_type = v_period
      and s.period_key = v_key
      and s.account_id = v_account.id;
end;
$$;

revoke execute on function turborush_time_trial_submit(text, text, text, integer) from public;
grant execute on function turborush_time_trial_submit(text, text, text, integer) to anon, authenticated;

create or replace function turborush_time_trial_leaderboard(
  p_period_type text,
  p_limit integer default 20
) returns table(
  rank bigint,
  period_key date,
  seed bigint,
  user_id uuid,
  username text,
  display_name text,
  avatar text,
  time_ms integer
)
language sql stable security definer set search_path = public, extensions as $$
  with current_challenge as (
    select lower(trim(p_period_type)) as period_type,
           turborush_time_trial_period_key(p_period_type) as period_key,
           turborush_time_trial_seed(
             p_period_type,
             turborush_time_trial_period_key(p_period_type)
           ) as seed
  ), ranked as (
    select row_number() over (order by s.time_ms, s.updated_at, s.id) as rank,
           s.period_key, s.seed, a.id as user_id, a.username, a.display_name,
           coalesce(av.value, nullif(a.avatar, '')) as avatar, s.time_ms
    from turborush_time_trial_scores s
    join accounts a on a.id = s.account_id
    left join avatars av on av.id = a.avatar_id
    join current_challenge c
      on c.period_type = s.period_type and c.period_key = s.period_key and c.seed = s.seed
  )
  select r.rank, r.period_key, r.seed, r.user_id, r.username,
         r.display_name, r.avatar, r.time_ms
  from ranked r
  order by r.rank
  limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;

revoke execute on function turborush_time_trial_leaderboard(text, integer) from public;
grant execute on function turborush_time_trial_leaderboard(text, integer) to anon, authenticated;
