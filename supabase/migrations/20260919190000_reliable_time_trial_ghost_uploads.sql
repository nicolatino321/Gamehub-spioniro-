-- A retry with the exact same best time must be able to attach its ghost.
-- This covers interrupted responses and the old four-argument RPC fallback,
-- both of which can leave a valid leaderboard time without replay data.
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

revoke execute on function public.turborush_time_trial_submit(text, text, text, integer, jsonb) from public;
grant execute on function public.turborush_time_trial_submit(text, text, text, integer, jsonb) to anon, authenticated;
