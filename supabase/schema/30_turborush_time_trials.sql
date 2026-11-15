-- =============================================================================
-- Turbo Rush Time Trials: tägliche/3-stündliche/7-tägige Challenge + Bestzeiten
-- =============================================================================

create table if not exists turborush_time_trial_scores (
  id             bigint generated always as identity primary key,
  period_type    text not null check (period_type in ('daily', 'three_hour', 'weekly')),
  period_key     text not null,
  seed           bigint not null check (seed between 0 and 4294967295),
  account_id     uuid not null references accounts(id) on delete cascade,
  time_ms        integer not null check (time_ms between 1000 and 3600000),
  ghost_data     jsonb,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint turborush_time_trial_scores_period_account_key
    unique (period_type, period_key, account_id)
);

alter table turborush_time_trial_scores add column if not exists ghost_data jsonb;

-- Alte RPCs zuerst entfernen, da sich period_key von date zu text ändert.
drop function if exists turborush_time_trial_leaderboard(text, integer);
drop function if exists turborush_time_trial_submit(text, text, text, integer);
drop function if exists turborush_time_trial_submit(text, text, text, integer, jsonb);
drop function if exists turborush_time_trial_seed(text, date);
drop function if exists turborush_time_trial_seed(text, text);
drop function if exists turborush_time_trial_period_key(text);

alter table turborush_time_trial_scores
  drop constraint if exists turborush_time_trial_scores_period_type_check;
alter table turborush_time_trial_scores
  alter column period_key type text using period_key::text;
alter table turborush_time_trial_scores
  add constraint turborush_time_trial_scores_period_type_check
  check (period_type in ('daily', 'three_hour', 'weekly')) not valid;
alter table turborush_time_trial_scores
  validate constraint turborush_time_trial_scores_period_type_check;

drop index if exists turborush_time_trial_scores_leaderboard_idx;
create index if not exists turborush_time_trial_scores_leaderboard_idx
  on turborush_time_trial_scores (period_type, period_key, seed, time_ms, updated_at, id);
create index if not exists turborush_time_trial_scores_account_period_idx
  on turborush_time_trial_scores (account_id, period_type, period_key);

alter table turborush_time_trial_scores enable row level security;
revoke all on table turborush_time_trial_scores from anon, authenticated;

-- Berliner Tagesdatum, Beginn des lokalen 3-Stunden-Fensters oder Wochen-Montag.
-- Die IANA-Zeitzone berücksichtigt Sommer- und Winterzeit automatisch.
create or replace function turborush_time_trial_period_key(p_period_type text)
returns text
language sql stable security invoker set search_path = '' as $$
  with berlin_clock as (
    select now() at time zone 'Europe/Berlin' as local_now
  )
  select case lower(trim(p_period_type))
    when 'daily' then to_char(local_now::date, 'YYYY-MM-DD')
    when 'three_hour' then to_char(
      date_bin(interval '3 hours', local_now, timestamp '2000-01-01'),
      'YYYY-MM-DD"T"HH24:MI'
    )
    when 'weekly' then to_char(date_trunc('week', local_now)::date, 'YYYY-MM-DD')
    else null
  end
  from berlin_clock;
$$;

-- Absolutes Ende einer Challenge. Alte UTC-3-Stunden-Keys mit Z bleiben
-- auswertbar; neue Perioden folgen der Berliner Wanduhr.
create or replace function turborush_time_trial_period_end(
  p_period_type text,
  p_period_key text
) returns timestamptz
language plpgsql immutable security invoker set search_path = '' as $$
declare
  v_period text := pg_catalog.lower(pg_catalog.btrim(p_period_type));
begin
  if v_period = 'daily' and p_period_key ~ '^\d{4}-\d{2}-\d{2}$' then
    return ((p_period_key::date + 1)::timestamp at time zone 'Europe/Berlin');
  elsif v_period = 'weekly' and p_period_key ~ '^\d{4}-\d{2}-\d{2}$' then
    return ((p_period_key::date + 7)::timestamp at time zone 'Europe/Berlin');
  elsif v_period = 'three_hour'
        and p_period_key ~ '^\d{4}-\d{2}-\d{2}T\d{2}:00Z$' then
    return p_period_key::timestamptz + interval '3 hours';
  elsif v_period = 'three_hour'
        and p_period_key ~ '^\d{4}-\d{2}-\d{2}T\d{2}:00$' then
    return ((p_period_key::timestamp + interval '3 hours') at time zone 'Europe/Berlin');
  end if;
  return null;
exception when others then
  return null;
end;
$$;

revoke execute on function turborush_time_trial_period_end(text, text) from public, anon, authenticated;

-- FNV-1a über einen reinen ASCII-Challenge-Key; entspricht time-trial.js.
-- v2 trennt die neuen Drei-Runden-Zeiten von früheren Ein-Runden-Zeiten.
create or replace function turborush_time_trial_seed(p_period_type text, p_period_key text)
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
  p_time_ms integer,
  p_ghost jsonb default null
) returns table(saved boolean, best_time_ms integer)
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_account accounts%rowtype;
  v_period text := lower(trim(coalesce(p_period_type, '')));
  v_key text;
  v_seed bigint;
  v_saved boolean := false;
begin
  if v_period not in ('daily', 'three_hour', 'weekly') then raise exception 'invalid period type'; end if;
  if p_time_ms is null or p_time_ms < 1000 or p_time_ms > 3600000 then
    raise exception 'invalid time';
  end if;
  if p_ghost is not null and (
       jsonb_typeof(p_ghost) is distinct from 'object'
       or case p_ghost->>'version'
            when '1' then
              jsonb_typeof(p_ghost->'samples') is distinct from 'array'
              or jsonb_array_length(p_ghost->'samples') < 2
              or jsonb_array_length(p_ghost->'samples') > 6000
            when '2' then
              jsonb_typeof(p_ghost->'inputs') is distinct from 'array'
              or jsonb_typeof(p_ghost->'keyframes') is distinct from 'array'
              or jsonb_array_length(p_ghost->'inputs') > 20000
              or jsonb_array_length(p_ghost->'keyframes') < 2
              or jsonb_array_length(p_ghost->'keyframes') > 3000
              or coalesce((p_ghost->>'duration_ms')::integer, 0) < 1000
            else true
          end
       or octet_length(p_ghost::text) > 300000
     ) then
    raise exception 'invalid ghost data';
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

  insert into turborush_time_trial_scores (period_type, period_key, seed, account_id, time_ms, ghost_data)
  values (v_period, v_key, v_seed, v_account.id, p_time_ms, p_ghost)
  on conflict (period_type, period_key, account_id) do update
    set time_ms = excluded.time_ms,
        seed = excluded.seed,
        ghost_data = excluded.ghost_data,
        updated_at = now()
    where excluded.seed <> turborush_time_trial_scores.seed
       or excluded.time_ms < turborush_time_trial_scores.time_ms
       or (
         excluded.time_ms = turborush_time_trial_scores.time_ms
         and turborush_time_trial_scores.ghost_data is null
         and excluded.ghost_data is not null
       );
  v_saved := found;

  return query
    select v_saved, s.time_ms
    from turborush_time_trial_scores s
    where s.period_type = v_period
      and s.period_key = v_key
      and s.account_id = v_account.id;
end;
$$;

revoke execute on function turborush_time_trial_submit(text, text, text, integer, jsonb) from public;
grant execute on function turborush_time_trial_submit(text, text, text, integer, jsonb) to anon, authenticated;

create or replace function turborush_time_trial_leaderboard(
  p_period_type text,
  p_limit integer default 20
) returns table(
  rank bigint,
  period_key text,
  seed bigint,
  user_id uuid,
  username text,
  display_name text,
  avatar text,
  time_ms integer,
  ghost_data jsonb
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
           coalesce(av.value, nullif(a.avatar, '')) as avatar, s.time_ms, s.ghost_data
    from turborush_time_trial_scores s
    join accounts a on a.id = s.account_id and not coalesce(a.ban_leaderboard, false) and not coalesce(a.locked, false)
    left join avatars av on av.id = a.avatar_id
    join current_challenge c
      on c.period_type = s.period_type and c.period_key = s.period_key and c.seed = s.seed
  )
  select r.rank, r.period_key, r.seed, r.user_id, r.username,
         r.display_name, r.avatar, r.time_ms, r.ghost_data
  from ranked r
  order by r.rank
  limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;

revoke execute on function turborush_time_trial_leaderboard(text, integer) from public;
grant execute on function turborush_time_trial_leaderboard(text, integer) to anon, authenticated;
