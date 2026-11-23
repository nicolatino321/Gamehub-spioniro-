-- Migration 2026-11-21: Spioniro Rush (supabase/schema/82_rush.sql) + Bann-Bereinigung inkl. Rush (77_account_bans.sql)
-- Idempotent. Einspielen: ssh spioniro-pi 'docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < diese Datei

-- =============================================================================
-- Spioniro Rush – 3D-Endlosläufer: gewertete Läufe, Bestenlisten, Konto-Fortschritt
-- =============================================================================
-- Ein Endlosläufer lässt sich nicht Zug um Zug nachrechnen (Echtzeit-3D-Physik). Stattdessen:
--   • rush_start vergibt eine Lauf-ID und merkt sich die SERVERZEIT des Starts.
--   • rush_finish erhält nur Bausteine: Distanz, Münzen, Booster-Punkte, Anzahl Power-ups.
--     Die Punktzahl rechnet der Server selbst (private.rush_score, identisch zu
--     games/rush/js/core/const.js → scoreOf) und vergleicht sie mit der des Clients.
--   • Plausibilität: Die Distanz muss zur verstrichenen Serverzeit passen (Tempo hängt nur von der
--     Distanz ab → Mindestzeit private.rush_min_time), Münzen/Power-ups/Booster sind nach oben
--     gedeckelt (Streckengenerator legt höchstens so viele aus). Jede Lauf-ID zählt genau einmal.
--   • Abgelehnte Läufe werden mit Grund gespeichert (status = 'rejected'), zählen aber nirgends.
--   • Bestenlisten je Modus (easy/normal/hard): Alle, Freunde, Woche; Tagesstrecke (daily): Heute, Freunde.
--   • Fortschritt (Missionen, Erfolge, Figuren …) liegt als JSON am Konto (rein kosmetisch, ≤ 32 KB).
--
-- Tabellen (RLS an, kein Direktzugriff – nur über die RPCs):
--   public.rush_runs     alle Läufe (aktiv / gewertet / abgelehnt / abgebrochen)
--   public.rush_best     Rekord je Konto und Modus (ohne Tagesstrecke)
--   public.rush_players  Konto-Fortschritt (JSON)
--
-- Idempotent: mehrfach ausführbar.
-- =============================================================================

create schema if not exists private;

create table if not exists public.rush_runs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.accounts(id) on delete cascade,
  mode        text not null check (mode in ('easy', 'normal', 'hard', 'daily')),
  day         date not null default ((pg_catalog.now() at time zone 'Europe/Berlin')::date),
  status      text not null default 'active' check (status in ('active', 'done', 'rejected', 'abandoned')),
  started_at  timestamptz not null default pg_catalog.now(),
  ended_at    timestamptz,
  score       integer not null default 0,
  dist        integer not null default 0,
  coins       integer not null default 0,
  boost_pts   integer not null default 0,
  powers      integer not null default 0,
  play_ms     integer not null default 0,
  stats       jsonb,
  reason      text
);
create index if not exists rush_runs_user_idx on public.rush_runs (user_id, started_at desc);
create index if not exists rush_runs_done_idx on public.rush_runs (mode, day, score desc) where status = 'done';
create index if not exists rush_runs_week_idx on public.rush_runs (mode, ended_at, score desc) where status = 'done';

create table if not exists public.rush_best (
  user_id  uuid not null references public.accounts(id) on delete cascade,
  mode     text not null check (mode in ('easy', 'normal', 'hard')),
  score    integer not null default 0,
  dist     integer not null default 0,
  coins    integer not null default 0,
  run_id   uuid,
  at       timestamptz not null default pg_catalog.now(),
  primary key (user_id, mode)
);
create index if not exists rush_best_rank_idx on public.rush_best (mode, score desc);

create table if not exists public.rush_players (
  user_id    uuid primary key references public.accounts(id) on delete cascade,
  progress   jsonb,
  updated_at timestamptz not null default pg_catalog.now()
);

alter table public.rush_runs enable row level security;
alter table public.rush_best enable row level security;
alter table public.rush_players enable row level security;
revoke all on table public.rush_runs from public, anon, authenticated;
revoke all on table public.rush_best from public, anon, authenticated;
revoke all on table public.rush_players from public, anon, authenticated;

-- ── Formeln (identisch zu games/rush/js/core/const.js) ──────────────────────────
-- Tempo v(d) = min(vmax, v0 + (vmax − v0)·d/dcap) → Mindestzeit = ∫ dd / v(d)
create or replace function private.rush_mode_params(p_mode text, out v0 float8, out vmax float8, out dcap float8)
language sql immutable set search_path = '' as $$
  select case p_mode when 'easy' then 9 when 'hard' then 15 else 11 end::float8,
         case p_mode when 'easy' then 20 when 'hard' then 31 else 26 end::float8,
         case p_mode when 'easy' then 6000 when 'hard' then 5000 else 7000 end::float8
$$;

create or replace function private.rush_min_time(p_mode text, p_dist float8)
returns float8 language plpgsql immutable set search_path = '' as $$
declare v record; a float8;
begin
  select * into v from private.rush_mode_params(p_mode);
  a := (v.vmax - v.v0) / v.dcap;
  if p_dist <= v.dcap then return pg_catalog.ln((v.v0 + a * p_dist) / v.v0) / a; end if;
  return pg_catalog.ln(v.vmax / v.v0) / a + (p_dist - v.dcap) / v.vmax;
end $$;

-- Laufpunkte: Multiplikator 1 + ⌊d/500⌋ (max. 8) je vollem Meter
create or replace function private.rush_dist_points(p_dist integer)
returns bigint language sql immutable set search_path = '' as $$
  select case
    when d < 3500 then 500::bigint * (d / 500) * (d / 500 + 1) / 2 + (d - 500 * (d / 500))::bigint * (d / 500 + 1)
    else 14000::bigint + (d - 3500)::bigint * 8
  end
  from (select greatest(0, coalesce(p_dist, 0)) as d) x
$$;

create or replace function private.rush_score(p_dist integer, p_coins integer, p_boost integer)
returns bigint language sql immutable set search_path = '' as $$
  select private.rush_dist_points(p_dist) + greatest(0, coalesce(p_boost, 0)) + greatest(0, coalesce(p_coins, 0))::bigint * 5
$$;

-- Prüfung eines Laufs → null (in Ordnung) oder Grund. p_boosts = Anzahl eingesammelter ×2-Booster (Teil von p_powers):
-- Booster-Punkte höchstens so viele, wie die teuersten Meter bringen, die in boosts × 12 s beim Endtempo machbar sind.
drop function if exists private.rush_check(text, float8, integer, integer, integer, integer, integer, integer);
create or replace function private.rush_check(p_mode text, p_elapsed float8, p_dist integer, p_coins integer,
  p_boost integer, p_powers integer, p_boosts integer, p_score integer, p_play_ms integer)
returns text language plpgsql immutable set search_path = '' as $$
declare v record; t_min float8; v_end float8; v_bm integer;
begin
  select * into v from private.rush_mode_params(p_mode);
  if p_dist is null or p_dist < 0 or p_dist > 500000 then return 'Distanz ungültig'; end if;
  if p_coins is null or p_coins < 0 or p_coins > pg_catalog.floor(p_dist * 0.75) + 100 then return 'zu viele Münzen'; end if;
  if p_powers is null or p_powers < 0 or p_powers > p_dist / 160 + 3 then return 'zu viele Power-ups'; end if;
  if p_boosts is null or p_boosts < 0 or p_boosts > p_powers then return 'Booster-Anzahl unplausibel'; end if;
  v_end := least(v.vmax, v.v0 + (v.vmax - v.v0) * p_dist / v.dcap);
  v_bm := least(p_dist, pg_catalog.ceil(p_boosts * 12 * v_end)::integer + 2);
  if p_boost is null or p_boost < 0 or p_boost > private.rush_dist_points(p_dist) - private.rush_dist_points(p_dist - v_bm) then return 'Booster-Punkte unplausibel'; end if;
  t_min := private.rush_min_time(p_mode, p_dist);
  if p_elapsed < t_min * 0.96 - 3 then return 'zu schnell für die Strecke'; end if;
  if p_play_ms is null or p_play_ms < (t_min * 960 - 3000) then return 'Spielzeit zu kurz'; end if;
  if p_play_ms > p_elapsed * 1000 + 15000 then return 'Spielzeit länger als der Lauf'; end if;
  if p_score is distinct from private.rush_score(p_dist, p_coins, p_boost)::integer then return 'Punktzahl stimmt nicht'; end if;
  return null;
end $$;

create or replace function private.rush_row_json(p_user uuid, p_rank bigint, p_score integer, p_dist integer, p_at timestamptz, p_me uuid)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'rank', p_rank, 'user_id', a.id, 'username', a.username, 'display_name', a.display_name,
    'avatar', coalesce(av.value, nullif(a.avatar, '')),
    'badges', coalesce((select pg_catalog.jsonb_agg(b.badge_type order by b.badge_type) from public.user_badges b where b.user_id = a.id), '[]'::jsonb),
    'score', p_score, 'dist', p_dist, 'at', p_at, 'me', a.id = p_me)
  from public.accounts a left join public.avatars av on av.id = a.avatar_id
  where a.id = p_user
$$;

revoke execute on function private.rush_mode_params(text) from public, anon, authenticated;
revoke execute on function private.rush_min_time(text, float8) from public, anon, authenticated;
revoke execute on function private.rush_dist_points(integer) from public, anon, authenticated;
revoke execute on function private.rush_score(integer, integer, integer) from public, anon, authenticated;
revoke execute on function private.rush_check(text, float8, integer, integer, integer, integer, integer, integer, integer) from public, anon, authenticated;
revoke execute on function private.rush_row_json(uuid, bigint, integer, integer, timestamptz, uuid) from public, anon, authenticated;

-- ── RPC: Stand laden (Rekorde + Fortschritt) ────────────────────────────────────
create or replace function public.rush_state(p_username text, p_code text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype; v_day date := (now() at time zone 'Europe/Berlin')::date;
begin
  v_me := public._social_require_account(p_username, p_code);
  return jsonb_build_object(
    'best', coalesce((select jsonb_object_agg(b.mode, jsonb_build_object('score', b.score, 'dist', b.dist, 'coins', b.coins, 'at', b.at)) from public.rush_best b where b.user_id = v_me.id), '{}'::jsonb)
      || coalesce((select jsonb_build_object('daily', jsonb_build_object('score', r.score, 'dist', r.dist, 'coins', r.coins, 'at', r.ended_at, 'day', r.day))
                   from public.rush_runs r where r.user_id = v_me.id and r.mode = 'daily' and r.day = v_day and r.status = 'done'
                   order by r.score desc limit 1), '{}'::jsonb),
    'progress', (select p.progress from public.rush_players p where p.user_id = v_me.id),
    'server_time', now());
end $$;

-- ── RPC: Lauf starten ───────────────────────────────────────────────────────────
create or replace function public.rush_start(p_username text, p_code text, p_mode text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype; v_id uuid; v_recent integer;
begin
  v_me := public._social_require_account(p_username, p_code);
  if p_mode is null or p_mode not in ('easy', 'normal', 'hard', 'daily') then raise exception 'rush: unbekannter Modus'; end if;
  -- Schutz vor Massenanfragen: höchstens 30 Starts in 10 Minuten
  select count(*) into v_recent from public.rush_runs where user_id = v_me.id and started_at > now() - interval '10 minutes';
  if v_recent >= 30 then raise exception 'rush: zu viele Läufe – kurz warten'; end if;
  -- Offene Läufe gelten als abgebrochen (ein Konto, ein aktiver Lauf)
  update public.rush_runs set status = 'abandoned', ended_at = now() where user_id = v_me.id and status = 'active';
  insert into public.rush_runs (user_id, mode) values (v_me.id, p_mode) returning id into v_id;
  return jsonb_build_object('run_id', v_id, 'server_time', now());
end $$;

-- ── RPC: Lauf abschließen ───────────────────────────────────────────────────────
drop function if exists public.rush_finish(text, text, uuid, integer, integer, integer, integer, integer, integer, jsonb);
create or replace function public.rush_finish(
  p_username text, p_code text, p_run_id uuid, p_dist integer, p_coins integer, p_boost_pts integer,
  p_powers integer, p_boosts integer, p_score integer, p_play_ms integer, p_stats jsonb default null
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me public.accounts%rowtype; v_run public.rush_runs%rowtype; v_reason text; v_elapsed float8;
  v_prev integer; v_record boolean := false; v_best integer; v_rank bigint; v_players bigint;
  v_banned boolean;
begin
  v_me := public._social_require_account(p_username, p_code);
  select * into v_run from public.rush_runs where id = p_run_id for update;
  if not found or v_run.user_id <> v_me.id then raise exception 'rush: unbekannter Lauf'; end if;
  if v_run.status <> 'active' then
    return jsonb_build_object('status', case when v_run.status = 'done' then 'ok' else 'rejected' end, 'reason', coalesce(v_run.reason, 'Lauf bereits abgeschlossen'), 'duplicate', true);
  end if;
  v_elapsed := extract(epoch from now() - v_run.started_at);
  if v_elapsed > 8 * 3600 then v_reason := 'Lauf zu alt'; end if;
  if v_reason is null then
    v_reason := private.rush_check(v_run.mode, v_elapsed, p_dist, p_coins, p_boost_pts, p_powers, p_boosts, p_score, p_play_ms);
  end if;
  update public.rush_runs set
    status = case when v_reason is null then 'done' else 'rejected' end, ended_at = now(), reason = v_reason,
    score = least(greatest(coalesce(p_score, 0), 0), 2000000000), dist = greatest(coalesce(p_dist, 0), 0), coins = greatest(coalesce(p_coins, 0), 0),
    boost_pts = greatest(coalesce(p_boost_pts, 0), 0), powers = greatest(coalesce(p_powers, 0), 0), play_ms = greatest(coalesce(p_play_ms, 0), 0),
    stats = case when p_stats is not null and pg_catalog.octet_length(p_stats::text) < 4000 then p_stats end
  where id = v_run.id;
  if v_reason is not null then
    return jsonb_build_object('status', 'rejected', 'reason', v_reason);
  end if;
  v_banned := coalesce(v_me.ban_leaderboard, false);

  if v_run.mode <> 'daily' then
    select score into v_prev from public.rush_best where user_id = v_me.id and mode = v_run.mode for update;
    if not v_banned and (v_prev is null or p_score > v_prev) then
      insert into public.rush_best (user_id, mode, score, dist, coins, run_id, at)
      values (v_me.id, v_run.mode, p_score, p_dist, p_coins, v_run.id, now())
      on conflict (user_id, mode) do update set score = excluded.score, dist = excluded.dist, coins = excluded.coins, run_id = excluded.run_id, at = excluded.at;
      v_record := true;
      if v_run.mode = 'normal' then
        update public.accounts set highscores = coalesce(highscores, '{}'::jsonb) || jsonb_build_object('rush', p_score)
          where id = v_me.id and coalesce((highscores->>'rush')::bigint, 0) < p_score;
      end if;
    end if;
    select b.score into v_best from public.rush_best b where b.user_id = v_me.id and b.mode = v_run.mode;
    select 1 + count(*) into v_rank from public.rush_best b join public.accounts a on a.id = b.user_id
      where b.mode = v_run.mode and b.score > coalesce(v_best, 0) and not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false);
    select count(*) into v_players from public.rush_best b join public.accounts a on a.id = b.user_id
      where b.mode = v_run.mode and b.score > 0 and not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false);
  else
    select max(r.score) into v_prev from public.rush_runs r where r.user_id = v_me.id and r.mode = 'daily' and r.day = v_run.day and r.status = 'done' and r.id <> v_run.id;
    v_record := not v_banned and (v_prev is null or p_score > v_prev);
    v_best := greatest(coalesce(v_prev, 0), p_score);
    with best as (
      select r.user_id, max(r.score) as score from public.rush_runs r join public.accounts a on a.id = r.user_id
      where r.mode = 'daily' and r.day = v_run.day and r.status = 'done' and not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)
      group by r.user_id)
    select 1 + count(*) filter (where score > v_best), count(*) into v_rank, v_players from best;
  end if;
  if v_banned then v_rank := null; end if;
  return jsonb_build_object('status', 'ok', 'record', v_record, 'best', v_best, 'rank', v_rank, 'players', v_players, 'score', p_score);
end $$;

-- ── RPC: Bestenliste ────────────────────────────────────────────────────────────
-- p_mode: easy | normal | hard | daily · p_scope: global | friends | week (Tagesstrecke: global = heute)
create or replace function public.rush_leaderboard(
  p_username text, p_code text, p_mode text default 'normal', p_scope text default 'global', p_limit integer default 25, p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_me uuid;
  v_mode text := lower(coalesce(p_mode, 'normal'));
  v_scope text := lower(coalesce(p_scope, 'global'));
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := least(greatest(coalesce(p_offset, 0), 0), 100000);
  v_day date := (now() at time zone 'Europe/Berlin')::date;
  v_from timestamptz := date_trunc('week', now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin';
  v_rows jsonb; v_mine jsonb; v_total integer;
begin
  if coalesce(p_username, '') <> '' then v_me := (public._social_require_account(p_username, p_code)).id; end if;
  if v_mode not in ('easy', 'normal', 'hard', 'daily') then raise exception 'rush: unbekannter Modus'; end if;
  if v_scope not in ('global', 'friends', 'week') then raise exception 'rush: unbekannte Ansicht'; end if;
  if v_scope = 'friends' and v_me is null then raise exception 'rush: Anmeldung nötig'; end if;
  if v_mode = 'daily' and v_scope = 'week' then v_scope := 'global'; end if;

  with scores as (
    -- Rekorde (Alle/Freunde, normale Modi)
    select b.user_id, b.score, b.dist, b.at from public.rush_best b
    where v_mode <> 'daily' and v_scope in ('global', 'friends') and b.mode = v_mode and b.score > 0
    union all
    -- Beste Läufe der Woche bzw. des Tages
    select x.user_id, x.score, x.dist, x.at from (
      select distinct on (r.user_id) r.user_id, r.score, r.dist, r.ended_at as at
      from public.rush_runs r
      where r.status = 'done' and r.mode = v_mode and r.score > 0
        and ((v_mode = 'daily' and r.day = v_day) or (v_mode <> 'daily' and v_scope = 'week' and r.ended_at >= v_from))
      order by r.user_id, r.score desc, r.ended_at asc
    ) x
  ), filtered as (
    select s.* from scores s join public.accounts a on a.id = s.user_id
    where not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)
      and (v_scope <> 'friends' or s.user_id = v_me
           or (public._social_are_friends(v_me, s.user_id) and not public._social_is_blocked(v_me, s.user_id)))
  ), ranked as (
    select f.*, rank() over (order by f.score desc) as rnk, row_number() over (order by f.score desc, f.at asc, f.user_id) as pos from filtered f
  )
  select
    (select coalesce(jsonb_agg(private.rush_row_json(r.user_id, r.rnk, r.score, r.dist, r.at, v_me) order by r.pos), '[]'::jsonb) from ranked r where r.pos > v_offset and r.pos <= v_offset + v_limit),
    (select private.rush_row_json(r.user_id, r.rnk, r.score, r.dist, r.at, v_me) from ranked r where r.user_id = v_me),
    (select count(*)::integer from ranked)
  into v_rows, v_mine, v_total;
  return jsonb_build_object('mode', v_mode, 'scope', v_scope, 'rows', v_rows, 'me', v_mine, 'total', v_total, 'offset', v_offset, 'limit', v_limit);
end $$;

-- ── RPC: Fortschritt speichern (kosmetisch, ohne Einfluss auf Bestenlisten) ─────
create or replace function public.rush_progress_save(p_username text, p_code text, p_progress jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_username, p_code);
  if p_progress is null or jsonb_typeof(p_progress) <> 'object' or octet_length(p_progress::text) > 32768 then raise exception 'rush: Fortschritt ungültig'; end if;
  insert into public.rush_players (user_id, progress, updated_at) values (v_me.id, p_progress, now())
  on conflict (user_id) do update set progress = excluded.progress, updated_at = now();
  return jsonb_build_object('ok', true, 'updated_at', now());
end $$;

revoke execute on function public.rush_state(text, text) from public;
revoke execute on function public.rush_start(text, text, text) from public;
revoke execute on function public.rush_finish(text, text, uuid, integer, integer, integer, integer, integer, integer, integer, jsonb) from public;
revoke execute on function public.rush_leaderboard(text, text, text, text, integer, integer) from public;
revoke execute on function public.rush_progress_save(text, text, jsonb) from public;
grant execute on function public.rush_state(text, text) to anon, authenticated;
grant execute on function public.rush_start(text, text, text) to anon, authenticated;
grant execute on function public.rush_finish(text, text, uuid, integer, integer, integer, integer, integer, integer, integer, jsonb) to anon, authenticated;
grant execute on function public.rush_leaderboard(text, text, text, text, integer, integer) to anon, authenticated;
grant execute on function public.rush_progress_save(text, text, jsonb) to anon, authenticated;


-- ── aus 77_account_bans.sql: Bestenlisten-Bann löscht auch Rush-Rekorde ──
create or replace function private.purge_account_records(p_id uuid, p_username text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb := '{}'::jsonb; n bigint;
begin
  update public.accounts set highscores = '{}'::jsonb where id = p_id;
  delete from public.casino_scores where account_verified = true and (account_id = p_id or account_username = p_username);
  get diagnostics n = row_count; r := r || jsonb_build_object('casino', n);
  delete from public.turborush_time_trial_scores where account_id = p_id;
  get diagnostics n = row_count; r := r || jsonb_build_object('turborush_zeiten', n);
  delete from public.turborush_tournament_scores where account_id = p_id;
  get diagnostics n = row_count; r := r || jsonb_build_object('turniere', n);
  update public.blockboom_players set best_score = 0, best_at = null, best_game_id = null, updated_at = now() where user_id = p_id and best_score > 0;
  get diagnostics n = row_count; r := r || jsonb_build_object('blockboom_rekord', n);
  delete from public.blockboom_games where user_id = p_id and status <> 'active';
  get diagnostics n = row_count; r := r || jsonb_build_object('blockboom_partien', n);
  update public.g2048_players set best_score = 0, best_tile = 0, best_at = null, best_game_id = null, updated_at = now() where user_id = p_id and best_score > 0;
  get diagnostics n = row_count; r := r || jsonb_build_object('g2048_rekord', n);
  delete from public.g2048_games where user_id = p_id and status <> 'active';
  get diagnostics n = row_count; r := r || jsonb_build_object('g2048_partien', n);
  delete from public.geo_games where user_id = p_id and status = 'finished';
  get diagnostics n = row_count; r := r || jsonb_build_object('geo', n);
  delete from public.solitaire_games where user_id = p_id and status = 'won';
  get diagnostics n = row_count; r := r || jsonb_build_object('solitaer', n);
  delete from public.estimation_daily_answers where account_id = p_id;
  get diagnostics n = row_count; r := r || jsonb_build_object('schaetzfragen_daily', n);
  delete from public.wordle_daily_results where user_id = p_id;
  get diagnostics n = row_count; r := r || jsonb_build_object('wordle_daily', n);
  delete from public.sudoku_daily_results where user_id = p_id;
  get diagnostics n = row_count; r := r || jsonb_build_object('sudoku_daily', n);
  -- Minesweeper (78_minesweeper.sql): Bestzeiten und Duell-Bilanz. Tabelle wird erst dort angelegt → dynamisch.
  if pg_catalog.to_regclass('public.mines_stats') is not null then
    execute 'delete from public.mines_stats where user_id = $1' using p_id;
    get diagnostics n = row_count; r := r || jsonb_build_object('minesweeper', n);
  end if;
  -- Spioniro Rush (82_rush.sql): Rekorde und gewertete Läufe. Tabellen erst dort → dynamisch.
  if pg_catalog.to_regclass('public.rush_best') is not null then
    execute 'delete from public.rush_best where user_id = $1' using p_id;
    get diagnostics n = row_count; r := r || jsonb_build_object('rush_rekorde', n);
    execute 'delete from public.rush_runs where user_id = $1 and status = ''done''' using p_id;
    get diagnostics n = row_count; r := r || jsonb_build_object('rush_laeufe', n);
  end if;
  return r;
end $$;
