-- GeoGuessr: Daily-Freunde (Bestenliste 'daily_friends', Rundenergebnisse der Freunde). Idempotent.

create or replace function public.geo_leaderboard(
  p_username text, p_code text, p_scope text default 'global', p_limit integer default 25, p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_me uuid;
  v_scope text := lower(coalesce(p_scope, 'global'));
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := least(greatest(coalesce(p_offset, 0), 0), 100000);
  v_today date := (pg_catalog.now() at time zone 'Europe/Berlin')::date;
  v_rows jsonb; v_mine jsonb; v_total integer;
begin
  if coalesce(p_username, '') <> '' then v_me := (public._social_require_account(p_username, p_code)).id; end if;
  if v_scope not in ('global', 'friends', 'daily', 'daily_friends') then raise exception 'geo: unbekannte Ansicht'; end if;
  if v_scope in ('friends', 'daily_friends') and v_me is null then raise exception 'geo: Anmeldung nötig'; end if;

  with scores as (
    select x.user_id, x.score, x.distance_m, x.at from (
      select distinct on (g.user_id) g.user_id, g.score, g.distance_m, g.finished_at as at
      from public.geo_games g
      where v_scope in ('global', 'friends') and g.status = 'finished'
        and (v_scope = 'global' or g.user_id = v_me
             or (public._social_are_friends(v_me, g.user_id) and not public._social_is_blocked(v_me, g.user_id)))
      order by g.user_id, g.score desc, g.distance_m asc, g.finished_at asc
    ) x
    union all
    select g.user_id, g.score, g.distance_m, g.finished_at
      from public.geo_games g
      where v_scope in ('daily', 'daily_friends') and g.mode = 'daily' and g.day = v_today and g.status = 'finished'
        and (v_scope = 'daily' or g.user_id = v_me
             or (public._social_are_friends(v_me, g.user_id) and not public._social_is_blocked(v_me, g.user_id)))
  ), ranked as (
    select s.user_id, s.score, s.distance_m, s.at,
           rank() over (order by s.score desc, s.distance_m asc) as rnk,
           row_number() over (order by s.score desc, s.distance_m asc, s.at asc, s.user_id) as pos
    from scores s join public.accounts a on a.id = s.user_id
    where not coalesce(a.locked, false)
  )
  select
    (select coalesce(jsonb_agg(private.geo_row_json(r.user_id, r.rnk, r.score, r.distance_m, r.at, v_me) order by r.pos), '[]'::jsonb)
       from ranked r where r.pos > v_offset and r.pos <= v_offset + v_limit),
    (select private.geo_row_json(r.user_id, r.rnk, r.score, r.distance_m, r.at, v_me) from ranked r where r.user_id = v_me),
    (select count(*)::integer from ranked)
  into v_rows, v_mine, v_total;

  return jsonb_build_object('scope', v_scope, 'rows', v_rows, 'me', v_mine, 'total', v_total,
                            'offset', v_offset, 'limit', v_limit, 'day', v_today);
end $$;

revoke execute on function public.geo_leaderboard(text, text, text, integer, integer) from public;
grant execute on function public.geo_leaderboard(text, text, text, integer, integer) to anon, authenticated;

-- ── RPC: Daily – Ergebnisse der Freunde für eine Runde ────────────────────────
-- Erst nach dem eigenen Tipp dieser Runde (kein Spoiler). Liefert bestätigte, nicht blockierte Freunde, die diese
-- Runde des heutigen Dailys schon gespielt haben (Tipp, Entfernung, Punkte), nächste zuerst.
create or replace function public.geo_daily_round(p_username text, p_code text, p_round integer)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_me public.accounts%rowtype;
  v_today date := (pg_catalog.now() at time zone 'Europe/Berlin')::date;
  v_mine public.geo_games%rowtype;
begin
  v_me := public._social_require_account(p_username, p_code);
  if p_round is null or p_round not between 1 and 5 then raise exception 'geo: ungültige Runde'; end if;
  select * into v_mine from public.geo_games where user_id = v_me.id and mode = 'daily' and day = v_today;
  if not found or jsonb_array_length(v_mine.rounds) < p_round then raise exception 'geo: erst nach deinem Tipp'; end if;
  return jsonb_build_object('round', p_round, 'rows', coalesce((
    select jsonb_agg(private.geo_row_json(g.user_id, null, g.score, g.distance_m, g.updated_at, v_me.id)
                     || jsonb_build_object('round', g.rounds -> (p_round - 1))
                     order by (g.rounds -> (p_round - 1) ->> 'dist_m')::integer, g.user_id)
    from public.geo_games g join public.accounts a on a.id = g.user_id
    where g.mode = 'daily' and g.day = v_today and g.user_id <> v_me.id and not coalesce(a.locked, false)
      and jsonb_array_length(g.rounds) >= p_round
      and public._social_are_friends(v_me.id, g.user_id) and not public._social_is_blocked(v_me.id, g.user_id)
  ), '[]'::jsonb));
end $$;

revoke execute on function public.geo_daily_round(text, text, integer) from public;
grant execute on function public.geo_daily_round(text, text, integer) to anon, authenticated;
