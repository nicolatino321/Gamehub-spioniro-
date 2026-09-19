-- Time Trial periods use Europe/Berlin and profile wins only count after a
-- challenge has ended and its first place can no longer change.

create or replace function public.turborush_time_trial_period_key(p_period_type text)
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

create or replace function public.turborush_time_trial_period_end(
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

revoke execute on function public.turborush_time_trial_period_end(text, text)
  from public, anon, authenticated;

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
        and public.turborush_time_trial_period_end(s.period_type, s.period_key)
              <= pg_catalog.now()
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

revoke execute on function public._social_turborush_time_trial_wins(uuid)
  from public, anon, authenticated;
