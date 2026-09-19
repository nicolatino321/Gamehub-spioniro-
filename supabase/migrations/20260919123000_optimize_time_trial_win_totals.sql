create index if not exists turborush_time_trial_scores_account_period_idx
  on public.turborush_time_trial_scores (account_id, period_type, period_key);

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
