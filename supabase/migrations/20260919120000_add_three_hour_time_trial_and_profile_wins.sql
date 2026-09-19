-- Add a deterministic three-hour Turbo Rush challenge and expose separated
-- Daily / 3-hour / 7-day first-place totals on social profiles.

alter table public.turborush_time_trial_scores
  add column if not exists ghost_data jsonb;

drop function if exists public.turborush_time_trial_leaderboard(text, integer);
drop function if exists public.turborush_time_trial_submit(text, text, text, integer);
drop function if exists public.turborush_time_trial_submit(text, text, text, integer, jsonb);
drop function if exists public.turborush_time_trial_seed(text, date);
drop function if exists public.turborush_time_trial_seed(text, text);
drop function if exists public.turborush_time_trial_period_key(text);

alter table public.turborush_time_trial_scores
  drop constraint if exists turborush_time_trial_scores_period_type_check;
alter table public.turborush_time_trial_scores
  alter column period_key type text using period_key::text;
alter table public.turborush_time_trial_scores
  add constraint turborush_time_trial_scores_period_type_check
  check (period_type in ('daily', 'three_hour', 'weekly')) not valid;
alter table public.turborush_time_trial_scores
  validate constraint turborush_time_trial_scores_period_type_check;

drop index if exists public.turborush_time_trial_scores_leaderboard_idx;
create index turborush_time_trial_scores_leaderboard_idx
  on public.turborush_time_trial_scores
  (period_type, period_key, seed, time_ms, updated_at, id);
create index if not exists turborush_time_trial_scores_account_period_idx
  on public.turborush_time_trial_scores (account_id, period_type, period_key);

create or replace function public.turborush_time_trial_period_key(p_period_type text)
returns text
language sql stable security invoker set search_path = '' as $$
  select case lower(trim(p_period_type))
    when 'daily' then to_char((now() at time zone 'utc')::date, 'YYYY-MM-DD')
    when 'three_hour' then to_char(
      date_bin(interval '3 hours', now() at time zone 'utc', timestamp '2000-01-01'),
      'YYYY-MM-DD"T"HH24:MI"Z"'
    )
    when 'weekly' then to_char(date_trunc('week', now() at time zone 'utc')::date, 'YYYY-MM-DD')
    else null
  end;
$$;

create or replace function public.turborush_time_trial_seed(p_period_type text, p_period_key text)
returns bigint
language plpgsql immutable security invoker set search_path = '' as $$
declare
  v_text text := 'turborush:v2:' || lower(trim(p_period_type)) || ':' || p_period_key;
  v_hash bigint := 2166136261;
  v_i integer;
begin
  for v_i in 1..length(v_text) loop
    v_hash := ((v_hash # ascii(substr(v_text, v_i, 1))) * 16777619) & 4294967295;
  end loop;
  return v_hash;
end;
$$;

create or replace function public.turborush_time_trial_submit(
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

revoke execute on function public.turborush_time_trial_submit(text, text, text, integer, jsonb) from public;
grant execute on function public.turborush_time_trial_submit(text, text, text, integer, jsonb) to anon, authenticated;

create or replace function public.turborush_time_trial_leaderboard(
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
    join accounts a on a.id = s.account_id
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

revoke execute on function public.turborush_time_trial_leaderboard(text, integer) from public;
grant execute on function public.turborush_time_trial_leaderboard(text, integer) to anon, authenticated;

create or replace function public._social_turborush_time_trial_wins(p_account_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_default constant jsonb := jsonb_build_object('daily', 0, 'three_hour', 0, 'weekly', 0);
  v_wins jsonb;
begin
  if pg_catalog.to_regclass('public.turborush_time_trial_scores') is null then
    return v_default;
  end if;

  execute $wins$
    with totals as (
      select s.period_type, count(*)::integer as wins
      from public.turborush_time_trial_scores s
      where s.account_id = $1
        and not exists (
          select 1
          from public.turborush_time_trial_scores better
          where better.period_type = s.period_type
            and better.period_key = s.period_key
            and better.seed = s.seed
            and (better.time_ms, better.updated_at, better.id)
              < (s.time_ms, s.updated_at, s.id)
        )
      group by s.period_type
    )
    select pg_catalog.jsonb_build_object(
      'daily', coalesce(max(t.wins) filter (where t.period_type = 'daily'), 0),
      'three_hour', coalesce(max(t.wins) filter (where t.period_type = 'three_hour'), 0),
      'weekly', coalesce(max(t.wins) filter (where t.period_type = 'weekly'), 0)
    )
    from totals t
  $wins$ into v_wins using p_account_id;

  return coalesce(v_wins, v_default);
end;
$$;

revoke execute on function public._social_turborush_time_trial_wins(uuid) from public, anon, authenticated;

create or replace function public.social_profile_get(
  p_username text, p_code text, p_target_user_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me accounts%rowtype;
  v_target accounts%rowtype;
  v_friend boolean;
  v_presence jsonb;
begin
  v_me := _social_require_account(p_username, p_code);
  select * into v_target from accounts where id = coalesce(p_target_user_id, v_me.id);
  if not found then raise exception 'profile not found'; end if;
  v_friend := _social_are_friends(v_me.id, v_target.id);

  if v_target.id <> v_me.id
     and (v_target.show_profile = 'NOBODY'
       or (v_target.show_profile = 'FRIENDS' and not v_friend)) then
    raise exception 'profile is private';
  end if;

  v_presence := _social_presence_json(v_target.id);
  if v_target.id <> v_me.id
     and (v_target.show_online_status = 'NOBODY'
       or (v_target.show_online_status = 'FRIENDS' and not v_friend)) then
    v_presence := jsonb_build_object('status', 'OFFLINE');
  elsif v_target.id <> v_me.id
     and (v_target.show_current_game = 'NOBODY'
       or (v_target.show_current_game = 'FRIENDS' and not v_friend)) then
    v_presence := v_presence - 'game_id' - 'lobby_id' - 'match_id' - 'join_url'
      - 'join_permission' - 'late_join' - 'lobby_capacity' - 'lobby_size';
  end if;

  return jsonb_build_object(
    'user_id', v_target.id,
    'username', v_target.username,
    'display_name', v_target.display_name,
    'avatar_id', v_target.avatar_id,
    'avatar', coalesce((select value from avatars where id = v_target.avatar_id), nullif(v_target.avatar, '')),
    'bio', v_target.bio,
    'status_text', v_target.status_text,
    'created_at', v_target.created_at,
    'highscores', coalesce(v_target.highscores, '{}'::jsonb),
    'turborush_time_trial_wins', _social_turborush_time_trial_wins(v_target.id),
    'badges', coalesce((select jsonb_agg(ub.badge_type order by ub.badge_type)
                         from user_badges ub where ub.user_id = v_target.id), '[]'::jsonb),
    'presence', v_presence,
    'is_self', v_target.id = v_me.id,
    'is_friend', v_friend,
    'settings', case when v_target.id = v_me.id then jsonb_build_object(
      'default_join_permission', v_target.default_join_permission,
      'show_online_status', v_target.show_online_status,
      'show_current_game', v_target.show_current_game,
      'show_profile', v_target.show_profile
    ) else null end
  );
end;
$$;
