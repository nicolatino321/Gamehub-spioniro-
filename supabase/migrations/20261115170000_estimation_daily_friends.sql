-- Schätzfragen: Daily-Bestenliste nur mit Freunden (estimation_daily_friends). Idempotent.
-- Tagesbestenliste nur mit Freunden (und mir): wie die Geo-Daily-Bestenliste. Nur Spieler mit Account, die alle drei Fragen beantwortet haben.
-- Ohne gültige Anmeldung kommt { login: true } zurück (Freunde gibt es nur mit Account).
create or replace function private.estimation_friend_row(p_user uuid, p_rank bigint, p_points int, p_per jsonb, p_at timestamptz, p_me uuid)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'rank', p_rank, 'user_id', a.id, 'username', a.username, 'display_name', a.display_name,
    'avatar', coalesce(av.value, nullif(a.avatar, '')),
    'badges', coalesce((select pg_catalog.jsonb_agg(b.badge_type order by b.badge_type) from public.user_badges b where b.user_id = a.id), '[]'::jsonb),
    'points', p_points, 'per', p_per, 'at', p_at, 'me', a.id = p_me)
  from public.accounts a left join public.avatars av on av.id = a.avatar_id
  where a.id = p_user
$$;

create or replace function public.estimation_daily_friends(p_username text default null, p_code text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_day date := public.estimation_berlin_today(); v_me uuid; v_rows jsonb; v_mine jsonb; v_total int;
begin
  v_me := private.estimation_account(p_username, p_code);
  if v_me is null then
    return pg_catalog.jsonb_build_object('login', true, 'rows', '[]'::jsonb, 'me', null, 'total', 0, 'day', v_day);
  end if;
  with s as (
    select a.account_id as uid, sum(a.points)::int as pts, max(a.created_at) as at, pg_catalog.jsonb_agg(a.points order by a.slot) as per
    from public.estimation_daily_answers a
    where a.day = v_day and a.account_id is not null
      and (a.account_id = v_me or (public._social_are_friends(v_me, a.account_id) and not public._social_is_blocked(v_me, a.account_id)))
    group by a.account_id
    having count(*) = 3
  ), r as (
    select s.*, rank() over (order by s.pts desc) as rnk, row_number() over (order by s.pts desc, s.at, s.uid) as pos
    from s join public.accounts ac on ac.id = s.uid
    where not coalesce(ac.locked, false)
  )
  select
    (select coalesce(pg_catalog.jsonb_agg(private.estimation_friend_row(r.uid, r.rnk, r.pts, r.per, r.at, v_me) order by r.pos), '[]'::jsonb) from r where r.pos <= 50),
    (select private.estimation_friend_row(r.uid, r.rnk, r.pts, r.per, r.at, v_me) from r where r.uid = v_me),
    (select count(*)::int from r)
  into v_rows, v_mine, v_total;
  return pg_catalog.jsonb_build_object('login', false, 'rows', v_rows, 'me', v_mine, 'total', v_total, 'day', v_day);
end $$;

revoke execute on function private.estimation_friend_row(uuid, bigint, int, jsonb, timestamptz, uuid) from public, anon, authenticated;
revoke execute on function public.estimation_daily_friends(text, text) from public;
grant execute on function public.estimation_daily_friends(text, text) to anon, authenticated;

notify pgrst, 'reload schema';
