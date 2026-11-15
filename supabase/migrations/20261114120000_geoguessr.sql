-- =============================================================================
-- GEOGUESSR – Straßenansicht ansehen, Ort auf der Weltkarte tippen (5 Runden, max. 25.000 Punkte)
-- =============================================================================
-- Ablauf (Details: PROJEKT_DOKUMENTATION.md → „GeoGuessr“):
--   • Ortspool public.geo_locations (Seed: supabase/seed/geo_locations.sql aus games/geo/locations.js).
--   • Jede gewertete Partie (free/daily) legt der Server an und vergibt 10 Kandidaten in fester
--     Reihenfolge (plan). Der Client prüft je Kandidat die Street-View-Abdeckung und spielt die ersten
--     fünf verfügbaren; übersprungene Kandidaten merkt der Server (skipped), die Reihenfolge ist bindend.
--   • Daily: ein Plan je Tag (Europe/Berlin) für alle (geo_daily_plans), genau eine Partie je Account
--     und Tag (Unique-Index). Tipps sind endgültig, Fortschritt liegt serverseitig.
--   • geo_guess rechnet Entfernung (Haversine) und Punkte (5000 · e^(−km/1500), ≤ 25 m = 5000) selbst
--     aus – der Client sendet nur seinen Tipp. Formel identisch zu games/geo/logic.js.
--   • Bestenliste: beste abgeschlossene Partie je Account (global / Freunde) und Daily des Tages.
--     Gleiche Punkte → geringere Gesamtentfernung gewinnt; gleich + gleich → gleicher Rang (rank()).
--
-- Tabellen (RLS an, kein Direktzugriff – nur über die RPCs):
--   public.geo_locations     Ortspool (id, name, country, region, lat, lng, active)
--   public.geo_daily_plans   Kandidatenliste je Tag
--   public.geo_games         Partien (plan, rounds als JSON, Punkte, Entfernung, Status)
--
-- Idempotent: mehrfach ausführbar.
-- =============================================================================

create schema if not exists private;

create table if not exists public.geo_locations (
  id      integer primary key,
  name    text not null,
  country text not null,
  region  text not null,
  lat     double precision not null check (lat between -90 and 90),
  lng     double precision not null check (lng between -180 and 180),
  active  boolean not null default true
);
alter table public.geo_locations enable row level security;
revoke all on public.geo_locations from public, anon, authenticated;

create table if not exists public.geo_daily_plans (
  day          date primary key,
  location_ids integer[] not null,
  created_at   timestamptz not null default now()
);
alter table public.geo_daily_plans enable row level security;
revoke all on public.geo_daily_plans from public, anon, authenticated;

create table if not exists public.geo_games (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.accounts(id) on delete cascade,
  mode        text not null check (mode in ('free', 'daily')),
  day         date,
  plan        integer[] not null,
  rounds      jsonb not null default '[]'::jsonb,
  skipped     integer[] not null default '{}'::integer[],
  score       integer not null default 0 check (score between 0 and 25000),
  distance_m  double precision not null default 0,
  status      text not null default 'active' check (status in ('active', 'finished', 'abandoned')),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  updated_at  timestamptz not null default now(),
  constraint geo_games_daily_day check ((mode = 'daily') = (day is not null))
);
create unique index if not exists geo_games_daily_once on public.geo_games(user_id, day) where mode = 'daily';
create index if not exists geo_games_user_idx on public.geo_games(user_id, status, started_at desc);
create index if not exists geo_games_best_idx on public.geo_games(user_id, score desc, distance_m) where status = 'finished';
create index if not exists geo_games_daily_idx on public.geo_games(day, score desc, distance_m) where mode = 'daily' and status = 'finished';
alter table public.geo_games enable row level security;
revoke all on public.geo_games from public, anon, authenticated;

-- ── Rechnen (identisch zu games/geo/logic.js) ─────────────────────────────────
create or replace function private.geo_distance_m(p_lat1 double precision, p_lng1 double precision, p_lat2 double precision, p_lng2 double precision)
returns double precision language sql immutable set search_path = '' as $$
  select 2 * 6371.0088 * 1000 * pg_catalog.atan2(pg_catalog.sqrt(a), pg_catalog.sqrt(1 - a)) from (
    select pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_lat2 - p_lat1) / 2), 2)
         + pg_catalog.cos(pg_catalog.radians(p_lat1)) * pg_catalog.cos(pg_catalog.radians(p_lat2))
         * pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_lng2 - p_lng1) / 2), 2) as a
  ) x
$$;

create or replace function private.geo_points(p_dist_m double precision)
returns integer language sql immutable set search_path = '' as $$
  select case when p_dist_m <= 25 then 5000
              else least(5000, greatest(0, pg_catalog.round(5000 * pg_catalog.exp(-(p_dist_m / 1000) / 1500))::integer)) end
$$;

create or replace function private.geo_plan_json(p_ids integer[])
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', l.id, 'lat', l.lat, 'lng', l.lng) order by o.ord), '[]'::jsonb)
  from pg_catalog.unnest(p_ids) with ordinality as o(id, ord)
  join public.geo_locations l on l.id = o.id
$$;

create or replace function private.geo_game_json(g public.geo_games)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', g.id, 'mode', g.mode, 'day', g.day, 'plan', private.geo_plan_json(g.plan), 'rounds', g.rounds,
    'skipped', pg_catalog.to_jsonb(g.skipped), 'score', g.score, 'distance_m', pg_catalog.round(g.distance_m::numeric)::integer,
    'status', g.status, 'started_at', g.started_at, 'finished_at', g.finished_at)
$$;

-- Tagesplan: 10 Kandidaten, Reihenfolge aus md5(Tag:Ort) – einmal gespeichert, danach fix.
create or replace function private.geo_daily_plan(p_day date)
returns integer[] language plpgsql set search_path = '' as $$
declare v_ids integer[];
begin
  select location_ids into v_ids from public.geo_daily_plans where day = p_day;
  if v_ids is not null then return v_ids; end if;
  v_ids := array(select id from public.geo_locations where active order by pg_catalog.md5(p_day::text || ':' || id::text) limit 10);
  if coalesce(pg_catalog.array_length(v_ids, 1), 0) < 5 then raise exception 'geo: zu wenige Orte im Pool'; end if;
  insert into public.geo_daily_plans(day, location_ids) values (p_day, v_ids) on conflict (day) do nothing;
  select location_ids into v_ids from public.geo_daily_plans where day = p_day;
  return v_ids;
end $$;

-- Zufallsplan: 10 Orte aus 10 verschiedenen Ländern.
create or replace function private.geo_random_plan()
returns integer[] language sql volatile set search_path = '' as $$
  select array(select x.id from (select distinct on (country) id, country, pg_catalog.random() as r from public.geo_locations where active order by country, r) x order by pg_catalog.random() limit 10)
$$;

create or replace function private.geo_row_json(p_user uuid, p_rank bigint, p_score integer, p_distance double precision, p_at timestamptz, p_me uuid)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'rank', p_rank, 'user_id', a.id, 'username', a.username, 'display_name', a.display_name,
    'avatar', coalesce(av.value, nullif(a.avatar, '')),
    'badges', coalesce((select pg_catalog.jsonb_agg(b.badge_type order by b.badge_type) from public.user_badges b where b.user_id = a.id), '[]'::jsonb),
    'score', p_score, 'distance_m', pg_catalog.round(p_distance::numeric)::integer, 'at', p_at, 'me', a.id = p_me)
  from public.accounts a left join public.avatars av on av.id = a.avatar_id
  where a.id = p_user
$$;

revoke execute on function private.geo_distance_m(double precision, double precision, double precision, double precision) from public, anon, authenticated;
revoke execute on function private.geo_points(double precision) from public, anon, authenticated;
revoke execute on function private.geo_plan_json(integer[]) from public, anon, authenticated;
revoke execute on function private.geo_game_json(public.geo_games) from public, anon, authenticated;
revoke execute on function private.geo_daily_plan(date) from public, anon, authenticated;
revoke execute on function private.geo_random_plan() from public, anon, authenticated;
revoke execute on function private.geo_row_json(uuid, bigint, integer, double precision, timestamptz, uuid) from public, anon, authenticated;

-- ── RPC: Stand laden (legt die Daily-Partie des Tages an, liefert laufende freie Partie + Rekord) ──
create or replace function public.geo_state(p_username text, p_code text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me public.accounts%rowtype;
  v_today date := (pg_catalog.now() at time zone 'Europe/Berlin')::date;
  v_daily public.geo_games%rowtype; v_free public.geo_games%rowtype; v_best jsonb;
begin
  v_me := public._social_require_account(p_username, p_code);
  insert into public.geo_games(user_id, mode, day, plan) values (v_me.id, 'daily', v_today, private.geo_daily_plan(v_today))
    on conflict (user_id, day) where mode = 'daily' do nothing;
  select * into v_daily from public.geo_games where user_id = v_me.id and mode = 'daily' and day = v_today;
  select * into v_free from public.geo_games where user_id = v_me.id and mode = 'free' and status = 'active' order by started_at desc limit 1;
  select jsonb_build_object('score', g.score, 'distance_m', round(g.distance_m::numeric)::integer, 'at', g.finished_at) into v_best
    from public.geo_games g where g.user_id = v_me.id and g.status = 'finished' order by g.score desc, g.distance_m asc, g.finished_at asc limit 1;
  return jsonb_build_object('day', v_today, 'daily', private.geo_game_json(v_daily),
    'free', case when v_free.id is null then null else private.geo_game_json(v_free) end, 'best', v_best);
end $$;

-- ── RPC: neue freie Partie (bricht eine laufende freie Partie ab) ─────────────
create or replace function public.geo_game_start(p_username text, p_code text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype; v_g public.geo_games%rowtype;
begin
  v_me := public._social_require_account(p_username, p_code);
  update public.geo_games set status = 'abandoned', updated_at = now() where user_id = v_me.id and mode = 'free' and status = 'active';
  insert into public.geo_games(user_id, mode, plan) values (v_me.id, 'free', private.geo_random_plan()) returning * into v_g;
  if coalesce(array_length(v_g.plan, 1), 0) < 5 then raise exception 'geo: zu wenige Orte im Pool'; end if;
  return private.geo_game_json(v_g);
end $$;

-- ── RPC: freie Partie abbrechen (Daily-Partien lassen sich nicht abbrechen) ────
create or replace function public.geo_game_abandon(p_username text, p_code text, p_game_id uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype; v_n integer;
begin
  v_me := public._social_require_account(p_username, p_code);
  update public.geo_games set status = 'abandoned', updated_at = now()
    where id = p_game_id and user_id = v_me.id and mode = 'free' and status = 'active';
  get diagnostics v_n = row_count;
  return jsonb_build_object('status', case when v_n > 0 then 'ok' else 'noop' end);
end $$;

-- ── RPC: Tipp abgeben ─────────────────────────────────────────────────────────
-- p_round = Rundennummer (1–5), p_location_id = gespielter Kandidat, p_lat/p_lng = Tipp,
-- p_pano_lat/p_pano_lng = gefundene Panorama-Position (zählt nur, wenn ≤ 1,5 km vom Ort entfernt).
-- Idempotent: dieselbe Runde mit demselben Ort noch einmal → unverändertes Ergebnis.
create or replace function public.geo_guess(
  p_username text, p_code text, p_game_id uuid, p_round integer, p_location_id integer,
  p_lat double precision, p_lng double precision, p_pano_lat double precision default null, p_pano_lng double precision default null
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me public.accounts%rowtype; v_g public.geo_games%rowtype; v_loc public.geo_locations%rowtype;
  v_today date := (pg_catalog.now() at time zone 'Europe/Berlin')::date;
  v_n integer; v_idx integer; v_last integer := 0; v_i integer; v_existing jsonb;
  v_tlat double precision; v_tlng double precision; v_dist double precision; v_points integer; v_round jsonb; v_skip integer[] := '{}';
begin
  v_me := public._social_require_account(p_username, p_code);
  select * into v_g from public.geo_games where id = p_game_id and user_id = v_me.id for update;
  if not found then raise exception 'geo: Partie nicht gefunden'; end if;
  v_n := jsonb_array_length(v_g.rounds);
  if p_round is null or p_round < 1 or p_round > 5 then raise exception 'geo: ungültige Runde'; end if;
  if p_round <= v_n then
    v_existing := v_g.rounds -> (p_round - 1);
    if (v_existing ->> 'loc')::integer = p_location_id then
      return jsonb_build_object('status', 'ok', 'repeat', true, 'round', v_existing, 'game', private.geo_game_json(v_g));
    end if;
    raise exception 'geo: Runde bereits abgegeben';
  end if;
  if v_g.status <> 'active' then raise exception 'geo: Partie ist beendet'; end if;
  if v_g.mode = 'daily' and v_g.day not in (v_today, v_today - 1) then raise exception 'geo: Daily abgelaufen'; end if;
  if p_round <> v_n + 1 then raise exception 'geo: falsche Runde'; end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then raise exception 'geo: ungültiger Tipp'; end if;
  v_idx := array_position(v_g.plan, p_location_id);
  if v_idx is null then raise exception 'geo: Ort gehört nicht zur Partie'; end if;
  for v_i in 1..coalesce(array_length(v_g.plan, 1), 0) loop
    if v_g.plan[v_i] = any(v_g.skipped) or exists (select 1 from jsonb_array_elements(v_g.rounds) r where (r ->> 'loc')::integer = v_g.plan[v_i]) then v_last := v_i; end if;
  end loop;
  if v_idx <= v_last then raise exception 'geo: Reihenfolge der Orte verletzt'; end if;
  for v_i in (v_last + 1)..(v_idx - 1) loop v_skip := v_skip || v_g.plan[v_i]; end loop;   -- übersprungene Kandidaten (keine Abdeckung)
  select * into v_loc from public.geo_locations where id = p_location_id;
  if not found then raise exception 'geo: Ort unbekannt'; end if;
  v_tlat := v_loc.lat; v_tlng := v_loc.lng;
  if p_pano_lat is not null and p_pano_lng is not null and p_pano_lat between -90 and 90 and p_pano_lng between -180 and 180
     and private.geo_distance_m(v_loc.lat, v_loc.lng, p_pano_lat, p_pano_lng) <= 1500 then
    v_tlat := p_pano_lat; v_tlng := p_pano_lng;
  end if;
  v_dist := private.geo_distance_m(v_tlat, v_tlng, p_lat, p_lng);
  v_points := private.geo_points(v_dist);
  v_round := jsonb_build_object('n', v_n + 1, 'loc', v_loc.id, 'lat', v_tlat, 'lng', v_tlng, 'glat', p_lat, 'glng', p_lng,
    'dist_m', round(v_dist::numeric)::integer, 'points', v_points, 'at', now(), 'name', v_loc.name, 'country', v_loc.country);
  update public.geo_games set
    rounds = rounds || v_round, skipped = skipped || v_skip, score = score + v_points, distance_m = distance_m + round(v_dist::numeric),
    status = case when v_n + 1 >= 5 then 'finished' else 'active' end, finished_at = case when v_n + 1 >= 5 then now() else null end, updated_at = now()
    where id = v_g.id returning * into v_g;
  return jsonb_build_object('status', 'ok', 'repeat', false, 'round', v_round, 'game', private.geo_game_json(v_g));
end $$;

-- ── RPC: Bestenliste (global = beste Partie je Account, friends = eigene + bestätigte Freunde, daily = heute) ──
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
  if v_scope not in ('global', 'friends', 'daily') then raise exception 'geo: unbekannte Ansicht'; end if;
  if v_scope = 'friends' and v_me is null then raise exception 'geo: Anmeldung nötig'; end if;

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
      from public.geo_games g where v_scope = 'daily' and g.mode = 'daily' and g.day = v_today and g.status = 'finished'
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

revoke execute on function public.geo_state(text, text) from public;
revoke execute on function public.geo_game_start(text, text) from public;
revoke execute on function public.geo_game_abandon(text, text, uuid) from public;
revoke execute on function public.geo_guess(text, text, uuid, integer, integer, double precision, double precision, double precision, double precision) from public;
revoke execute on function public.geo_leaderboard(text, text, text, integer, integer) from public;
grant execute on function public.geo_state(text, text) to anon, authenticated;
grant execute on function public.geo_game_start(text, text) to anon, authenticated;
grant execute on function public.geo_game_abandon(text, text, uuid) to anon, authenticated;
grant execute on function public.geo_guess(text, text, uuid, integer, integer, double precision, double precision, double precision, double precision) to anon, authenticated;
grant execute on function public.geo_leaderboard(text, text, text, integer, integer) to anon, authenticated;

-- ── Ortspool (supabase/seed/geo_locations.sql) ──────────────────────────────
-- GENERIERT von scripts/build-geo-locations.mjs – nicht von Hand bearbeiten.
-- Quelle: games/geo/locations.js · 358 Orte in 104 Ländern
-- Setzt 73_geoguessr.sql voraus. Idempotent: Upsert + nicht mehr gelistete Orte werden deaktiviert.
begin;
insert into public.geo_locations(id, name, country, region, lat, lng, active) values
  (1, 'Berlin', 'Deutschland', 'europe', 52.51700, 13.38880, true),
  (2, 'München', 'Deutschland', 'europe', 48.13740, 11.57550, true),
  (3, 'Hamburg', 'Deutschland', 'europe', 53.55360, 9.99300, true),
  (4, 'Köln', 'Deutschland', 'europe', 50.93940, 6.95410, true),
  (5, 'Dresden', 'Deutschland', 'europe', 51.05150, 13.74170, true),
  (6, 'Wien', 'Österreich', 'europe', 48.20850, 16.36980, true),
  (7, 'Salzburg', 'Österreich', 'europe', 47.80000, 13.04400, true),
  (8, 'Zürich', 'Schweiz', 'europe', 47.37220, 8.53900, true),
  (9, 'Bern', 'Schweiz', 'europe', 46.94800, 7.44740, true),
  (10, 'Paris', 'Frankreich', 'europe', 48.86060, 2.33760, true),
  (11, 'Lyon', 'Frankreich', 'europe', 45.75780, 4.83200, true),
  (12, 'Marseille', 'Frankreich', 'europe', 43.29510, 5.37400, true),
  (13, 'Nizza', 'Frankreich', 'europe', 43.69500, 7.26500, true),
  (14, 'Amsterdam', 'Niederlande', 'europe', 52.37600, 4.89600, true),
  (15, 'Rotterdam', 'Niederlande', 'europe', 51.92250, 4.47920, true),
  (16, 'Brüssel', 'Belgien', 'europe', 50.84700, 4.35300, true),
  (17, 'Brügge', 'Belgien', 'europe', 51.20890, 3.22470, true),
  (18, 'Luxemburg', 'Luxemburg', 'europe', 49.61160, 6.13000, true),
  (19, 'London', 'Vereinigtes Königreich', 'europe', 51.50800, -0.12810, true),
  (20, 'Edinburgh', 'Vereinigtes Königreich', 'europe', 55.95020, -3.18840, true),
  (21, 'Manchester', 'Vereinigtes Königreich', 'europe', 53.48100, -2.23700, true),
  (22, 'Dublin', 'Irland', 'europe', 53.34980, -6.26030, true),
  (23, 'Cork', 'Irland', 'europe', 51.89850, -8.47560, true),
  (24, 'Kopenhagen', 'Dänemark', 'europe', 55.67860, 12.57810, true),
  (25, 'Aarhus', 'Dänemark', 'europe', 56.15720, 10.21070, true),
  (26, 'Stockholm', 'Schweden', 'europe', 59.32510, 18.07100, true),
  (27, 'Göteborg', 'Schweden', 'europe', 57.70050, 11.97460, true),
  (28, 'Oslo', 'Norwegen', 'europe', 59.91390, 10.74060, true),
  (29, 'Bergen', 'Norwegen', 'europe', 60.39750, 5.32470, true),
  (30, 'Helsinki', 'Finnland', 'europe', 60.16750, 24.94700, true),
  (31, 'Reykjavík', 'Island', 'europe', 64.14550, -21.92700, true),
  (32, 'Warschau', 'Polen', 'europe', 52.24000, 21.01600, true),
  (33, 'Krakau', 'Polen', 'europe', 50.06170, 19.93730, true),
  (34, 'Prag', 'Tschechien', 'europe', 50.08100, 14.42700, true),
  (35, 'Bratislava', 'Slowakei', 'europe', 48.14140, 17.10670, true),
  (36, 'Budapest', 'Ungarn', 'europe', 47.50500, 19.06500, true),
  (37, 'Ljubljana', 'Slowenien', 'europe', 46.05140, 14.50600, true),
  (38, 'Zagreb', 'Kroatien', 'europe', 45.81310, 15.97720, true),
  (39, 'Dubrovnik', 'Kroatien', 'europe', 42.64120, 18.10830, true),
  (40, 'Split', 'Kroatien', 'europe', 43.50810, 16.43900, true),
  (41, 'Belgrad', 'Serbien', 'europe', 44.81700, 20.45750, true),
  (42, 'Sarajevo', 'Bosnien und Herzegowina', 'europe', 43.85950, 18.43110, true),
  (43, 'Kotor', 'Montenegro', 'europe', 42.42470, 18.77120, true),
  (44, 'Skopje', 'Nordmazedonien', 'europe', 41.99610, 21.43160, true),
  (45, 'Tirana', 'Albanien', 'europe', 41.32750, 19.81870, true),
  (46, 'Bukarest', 'Rumänien', 'europe', 44.43900, 26.09600, true),
  (47, 'Sofia', 'Bulgarien', 'europe', 42.69000, 23.32000, true),
  (48, 'Athen', 'Griechenland', 'europe', 37.97600, 23.72900, true),
  (49, 'Thessaloniki', 'Griechenland', 'europe', 40.63250, 22.94000, true),
  (50, 'Rom', 'Italien', 'europe', 41.90000, 12.48000, true),
  (51, 'Mailand', 'Italien', 'europe', 45.46420, 9.19000, true),
  (52, 'Venedig', 'Italien', 'europe', 45.43400, 12.33900, true),
  (53, 'Florenz', 'Italien', 'europe', 43.76960, 11.25580, true),
  (54, 'Neapel', 'Italien', 'europe', 40.84400, 14.24900, true),
  (55, 'Palermo', 'Italien', 'europe', 38.11570, 13.36150, true),
  (56, 'Madrid', 'Spanien', 'europe', 40.42000, -3.70500, true),
  (57, 'Barcelona', 'Spanien', 'europe', 41.38100, 2.17340, true),
  (58, 'Sevilla', 'Spanien', 'europe', 37.38600, -5.99300, true),
  (59, 'Valencia', 'Spanien', 'europe', 39.46990, -0.37630, true),
  (60, 'Bilbao', 'Spanien', 'europe', 43.26300, -2.93500, true),
  (61, 'Lissabon', 'Portugal', 'europe', 38.71000, -9.13700, true),
  (62, 'Porto', 'Portugal', 'europe', 41.14700, -8.61100, true),
  (63, 'Tallinn', 'Estland', 'europe', 59.43700, 24.74540, true),
  (64, 'Riga', 'Lettland', 'europe', 56.94960, 24.10520, true),
  (65, 'Vilnius', 'Litauen', 'europe', 54.68720, 25.27970, true),
  (66, 'Istanbul', 'Türkei', 'europe', 41.03360, 28.97800, true),
  (67, 'Ankara', 'Türkei', 'asia', 39.92080, 32.85410, true),
  (68, 'Kiew', 'Ukraine', 'europe', 50.44740, 30.52260, true),
  (69, 'Moskau', 'Russland', 'europe', 55.76000, 37.61000, true),
  (70, 'Sankt Petersburg', 'Russland', 'europe', 59.93400, 30.33500, true),
  (71, 'Valletta', 'Malta', 'europe', 35.89890, 14.51460, true),
  (72, 'Nikosia', 'Zypern', 'europe', 35.17200, 33.36200, true),
  (73, 'Andorra la Vella', 'Andorra', 'europe', 42.50630, 1.52180, true),
  (74, 'Monaco', 'Monaco', 'europe', 43.73840, 7.42460, true),
  (75, 'Rothenburg ob der Tauber', 'Deutschland', 'europe', 49.37700, 10.17900, true),
  (76, 'Hallstatt', 'Österreich', 'europe', 47.56220, 13.64930, true),
  (77, 'Siena', 'Italien', 'europe', 43.31880, 11.33080, true),
  (78, 'Mont-Saint-Michel', 'Frankreich', 'europe', 48.63600, -1.51100, true),
  (79, 'Ronda', 'Spanien', 'europe', 36.74200, -5.16700, true),
  (80, 'Giethoorn', 'Niederlande', 'europe', 52.74100, 6.07700, true),
  (81, 'Reine (Lofoten)', 'Norwegen', 'europe', 67.93200, 13.08800, true),
  (82, 'Bled', 'Slowenien', 'europe', 46.36300, 14.11400, true),
  (83, 'Oia (Santorini)', 'Griechenland', 'europe', 36.46200, 25.37500, true),
  (84, 'Göreme (Kappadokien)', 'Türkei', 'asia', 38.64300, 34.82900, true),
  (85, 'Tórshavn', 'Färöer', 'europe', 62.01100, -6.77100, true),
  (86, 'Lwiw', 'Ukraine', 'europe', 49.84200, 24.03100, true),
  (87, 'Danzig', 'Polen', 'europe', 54.34900, 18.65300, true),
  (88, 'Rovaniemi', 'Finnland', 'europe', 66.50300, 25.72900, true),
  (89, 'Kiruna', 'Schweden', 'europe', 67.85600, 20.22500, true),
  (90, 'Tromsø', 'Norwegen', 'europe', 69.64900, 18.95600, true),
  (91, 'Akureyri', 'Island', 'europe', 65.68200, -18.09000, true),
  (92, 'Santa Cruz de Tenerife', 'Spanien', 'europe', 28.46800, -16.25000, true),
  (93, 'Funchal (Madeira)', 'Portugal', 'europe', 32.64900, -16.90800, true),
  (94, 'Ponta Delgada (Azoren)', 'Portugal', 'europe', 37.74000, -25.66800, true),
  (95, 'Bordeaux', 'Frankreich', 'europe', 44.84100, -0.57600, true),
  (96, 'Straßburg', 'Frankreich', 'europe', 48.58300, 7.74600, true),
  (97, 'Heidelberg', 'Deutschland', 'europe', 49.41100, 8.71000, true),
  (98, 'Freiburg', 'Deutschland', 'europe', 47.99500, 7.85200, true),
  (99, 'Lübeck', 'Deutschland', 'europe', 53.86800, 10.68700, true),
  (100, 'Leipzig', 'Deutschland', 'europe', 51.34000, 12.37500, true),
  (101, 'Inverness', 'Vereinigtes Königreich', 'europe', 57.47800, -4.22500, true),
  (102, 'Cardiff', 'Vereinigtes Königreich', 'europe', 51.48100, -3.17900, true),
  (103, 'Belfast', 'Vereinigtes Königreich', 'europe', 54.59700, -5.93000, true),
  (104, 'Bologna', 'Italien', 'europe', 44.49400, 11.34300, true),
  (105, 'Verona', 'Italien', 'europe', 45.44200, 10.99600, true),
  (106, 'Bari', 'Italien', 'europe', 41.12600, 16.86900, true),
  (107, 'Luzern', 'Schweiz', 'europe', 47.05100, 8.30600, true),
  (108, 'Innsbruck', 'Österreich', 'europe', 47.26800, 11.39300, true),
  (109, 'Utrecht', 'Niederlande', 'europe', 52.09200, 5.12100, true),
  (110, 'Antwerpen', 'Belgien', 'europe', 51.22000, 4.40000, true),
  (111, 'Odense', 'Dänemark', 'europe', 55.39600, 10.38800, true),
  (112, 'Breslau', 'Polen', 'europe', 51.11000, 17.03200, true),
  (113, 'Brünn', 'Tschechien', 'europe', 49.19500, 16.60800, true),
  (114, 'Český Krumlov', 'Tschechien', 'europe', 48.81100, 14.31500, true),
  (115, 'Košice', 'Slowakei', 'europe', 48.72000, 21.25800, true),
  (116, 'Brașov', 'Rumänien', 'europe', 45.64200, 25.58900, true),
  (117, 'Cluj-Napoca', 'Rumänien', 'europe', 46.77000, 23.59000, true),
  (118, 'Plovdiv', 'Bulgarien', 'europe', 42.14800, 24.74900, true),
  (119, 'Rhodos', 'Griechenland', 'europe', 36.44400, 28.22600, true),
  (120, 'Chania (Kreta)', 'Griechenland', 'europe', 35.51700, 24.01800, true),
  (121, 'Antalya', 'Türkei', 'asia', 36.88400, 30.70500, true),
  (122, 'Izmir', 'Türkei', 'asia', 38.41900, 27.12800, true),
  (123, 'Kasan', 'Russland', 'europe', 55.79000, 49.11400, true),
  (124, 'Wladiwostok', 'Russland', 'asia', 43.11500, 131.88500, true),
  (125, 'Odessa', 'Ukraine', 'europe', 46.48500, 30.74000, true),
  (126, 'Tartu', 'Estland', 'europe', 58.38000, 26.72200, true),
  (127, 'Jūrmala', 'Lettland', 'europe', 56.96800, 23.77000, true),
  (128, 'Kaunas', 'Litauen', 'europe', 54.89700, 23.89200, true),
  (129, 'Novi Sad', 'Serbien', 'europe', 45.25500, 19.84500, true),
  (130, 'Rovinj', 'Kroatien', 'europe', 45.08100, 13.63800, true),
  (131, 'Budva', 'Montenegro', 'europe', 42.27800, 18.84000, true),
  (132, 'Berat', 'Albanien', 'europe', 40.70500, 19.95200, true),
  (133, 'Ohrid', 'Nordmazedonien', 'europe', 41.11500, 20.80200, true),
  (134, 'Mostar', 'Bosnien und Herzegowina', 'europe', 43.33700, 17.81500, true),
  (135, 'Piran', 'Slowenien', 'europe', 45.52800, 13.56800, true),
  (136, 'Galway', 'Irland', 'europe', 53.27200, -9.05400, true),
  (137, 'Bath', 'Vereinigtes Königreich', 'europe', 51.38100, -2.35900, true),
  (138, 'Liverpool', 'Vereinigtes Königreich', 'europe', 53.40500, -2.99000, true),
  (139, 'York', 'Vereinigtes Königreich', 'europe', 53.95900, -1.08200, true),
  (140, 'Ålesund', 'Norwegen', 'europe', 62.47200, 6.15400, true),
  (141, 'Malmö', 'Schweden', 'europe', 55.60500, 13.00200, true),
  (142, 'Turku', 'Finnland', 'europe', 60.45200, 22.26600, true),
  (143, 'Aalborg', 'Dänemark', 'europe', 57.04800, 9.92000, true),
  (144, 'Douglas (Isle of Man)', 'Isle of Man', 'europe', 54.15000, -4.48200, true),
  (145, 'Gibraltar', 'Gibraltar', 'europe', 36.14000, -5.35300, true),
  (146, 'Saint Helier (Jersey)', 'Jersey', 'europe', 49.18500, -2.10500, true),
  (147, 'Jerusalem', 'Israel', 'asia', 31.78100, 35.21900, true),
  (148, 'Tel Aviv', 'Israel', 'asia', 32.06400, 34.77400, true),
  (149, 'Amman', 'Jordanien', 'asia', 31.95100, 35.92800, true),
  (150, 'Wadi Musa (Petra)', 'Jordanien', 'asia', 30.32200, 35.47900, true),
  (151, 'Dubai', 'Vereinigte Arabische Emirate', 'asia', 25.19500, 55.27400, true),
  (152, 'Abu Dhabi', 'Vereinigte Arabische Emirate', 'asia', 24.48500, 54.35000, true),
  (153, 'Doha', 'Katar', 'asia', 25.28700, 51.53300, true),
  (154, 'Tokio', 'Japan', 'asia', 35.65950, 139.70050, true),
  (155, 'Kyoto', 'Japan', 'asia', 35.00370, 135.77880, true),
  (156, 'Osaka', 'Japan', 'asia', 34.66870, 135.50130, true),
  (157, 'Sapporo', 'Japan', 'asia', 43.06000, 141.35400, true),
  (158, 'Nara', 'Japan', 'asia', 34.68300, 135.83000, true),
  (159, 'Takayama', 'Japan', 'asia', 36.14300, 137.25200, true),
  (160, 'Hiroshima', 'Japan', 'asia', 34.39500, 132.45900, true),
  (161, 'Fukuoka', 'Japan', 'asia', 33.59000, 130.40100, true),
  (162, 'Naha (Okinawa)', 'Japan', 'asia', 26.21400, 127.68800, true),
  (163, 'Seoul', 'Südkorea', 'asia', 37.56360, 126.98500, true),
  (164, 'Busan', 'Südkorea', 'asia', 35.15870, 129.16040, true),
  (165, 'Gyeongju', 'Südkorea', 'asia', 35.84000, 129.21200, true),
  (166, 'Jeju', 'Südkorea', 'asia', 33.49900, 126.53100, true),
  (167, 'Taipeh', 'Taiwan', 'asia', 25.04200, 121.50800, true),
  (168, 'Kaohsiung', 'Taiwan', 'asia', 22.62700, 120.30100, true),
  (169, 'Jiufen', 'Taiwan', 'asia', 25.11000, 121.84400, true),
  (170, 'Hongkong (Kowloon)', 'Hongkong', 'asia', 22.29900, 114.17200, true),
  (171, 'Hongkong (Central)', 'Hongkong', 'asia', 22.28200, 114.15800, true),
  (172, 'Macau', 'Macau', 'asia', 22.19350, 113.54000, true),
  (173, 'Singapur', 'Singapur', 'asia', 1.30400, 103.83200, true),
  (174, 'Kuala Lumpur', 'Malaysia', 'asia', 3.14660, 101.71100, true),
  (175, 'Malakka', 'Malaysia', 'asia', 2.19400, 102.24800, true),
  (176, 'George Town (Penang)', 'Malaysia', 'asia', 5.41700, 100.33800, true),
  (177, 'Bangkok', 'Thailand', 'asia', 13.75880, 100.49730, true),
  (178, 'Chiang Mai', 'Thailand', 'asia', 18.78780, 98.99320, true),
  (179, 'Phuket', 'Thailand', 'asia', 7.88500, 98.38800, true),
  (180, 'Pattaya', 'Thailand', 'asia', 12.92800, 100.87800, true),
  (181, 'Jakarta', 'Indonesien', 'asia', -6.19300, 106.82300, true),
  (182, 'Ubud (Bali)', 'Indonesien', 'asia', -8.50690, 115.26250, true),
  (183, 'Yogyakarta', 'Indonesien', 'asia', -7.79300, 110.36600, true),
  (184, 'Bandung', 'Indonesien', 'asia', -6.92100, 107.60700, true),
  (185, 'Manila', 'Philippinen', 'asia', 14.58960, 120.97400, true),
  (186, 'Cebu City', 'Philippinen', 'asia', 10.29500, 123.90100, true),
  (187, 'Baguio', 'Philippinen', 'asia', 16.41200, 120.59500, true),
  (188, 'Phnom Penh', 'Kambodscha', 'asia', 11.56800, 104.93000, true),
  (189, 'Siem Reap', 'Kambodscha', 'asia', 13.36200, 103.85600, true),
  (190, 'Vientiane', 'Laos', 'asia', 17.96400, 102.61300, true),
  (191, 'Luang Prabang', 'Laos', 'asia', 19.88700, 102.13400, true),
  (192, 'Colombo', 'Sri Lanka', 'asia', 6.92200, 79.84500, true),
  (193, 'Kandy', 'Sri Lanka', 'asia', 7.29300, 80.64000, true),
  (194, 'Galle', 'Sri Lanka', 'asia', 6.02700, 80.21700, true),
  (195, 'Dhaka', 'Bangladesch', 'asia', 23.72700, 90.41000, true),
  (196, 'Chittagong', 'Bangladesch', 'asia', 22.33500, 91.83200, true),
  (197, 'Neu-Delhi', 'Indien', 'asia', 28.63150, 77.21670, true),
  (198, 'Mumbai', 'Indien', 'asia', 18.94400, 72.82300, true),
  (199, 'Jaipur', 'Indien', 'asia', 26.92200, 75.82400, true),
  (200, 'Bengaluru', 'Indien', 'asia', 12.97500, 77.60600, true),
  (201, 'Kolkata', 'Indien', 'asia', 22.55300, 88.35200, true),
  (202, 'Ulaanbaatar', 'Mongolei', 'asia', 47.91880, 106.91760, true),
  (203, 'Almaty', 'Kasachstan', 'asia', 43.23800, 76.94500, true),
  (204, 'Astana', 'Kasachstan', 'asia', 51.12800, 71.43000, true),
  (205, 'Schymkent', 'Kasachstan', 'asia', 42.31500, 69.58700, true),
  (206, 'Bischkek', 'Kirgisistan', 'asia', 42.87600, 74.60400, true),
  (207, 'Osch', 'Kirgisistan', 'asia', 40.51400, 72.81600, true),
  (208, 'Bandar Seri Begawan', 'Brunei', 'asia', 4.89000, 114.94000, true),
  (209, 'Sydney', 'Australien', 'oceania', -33.86100, 151.21100, true),
  (210, 'Melbourne', 'Australien', 'oceania', -37.81830, 144.96710, true),
  (211, 'Brisbane', 'Australien', 'oceania', -27.47000, 153.02500, true),
  (212, 'Perth', 'Australien', 'oceania', -31.95300, 115.85700, true),
  (213, 'Adelaide', 'Australien', 'oceania', -34.92700, 138.60000, true),
  (214, 'Cairns', 'Australien', 'oceania', -16.92000, 145.77600, true),
  (215, 'Hobart', 'Australien', 'oceania', -42.88200, 147.32900, true),
  (216, 'Darwin', 'Australien', 'oceania', -12.46300, 130.84200, true),
  (217, 'Alice Springs', 'Australien', 'oceania', -23.69800, 133.88100, true),
  (218, 'Surfers Paradise', 'Australien', 'oceania', -28.00300, 153.43000, true),
  (219, 'Byron Bay', 'Australien', 'oceania', -28.64300, 153.61200, true),
  (220, 'Auckland', 'Neuseeland', 'oceania', -36.84700, 174.76500, true),
  (221, 'Wellington', 'Neuseeland', 'oceania', -41.28300, 174.77600, true),
  (222, 'Queenstown', 'Neuseeland', 'oceania', -45.03200, 168.66100, true),
  (223, 'Rotorua', 'Neuseeland', 'oceania', -38.13700, 176.25000, true),
  (224, 'Christchurch', 'Neuseeland', 'oceania', -43.53100, 172.63600, true),
  (225, 'Dunedin', 'Neuseeland', 'oceania', -45.87400, 170.50400, true),
  (226, 'Napier', 'Neuseeland', 'oceania', -39.49300, 176.91200, true),
  (227, 'Tumon (Guam)', 'Guam', 'oceania', 13.51300, 144.80500, true),
  (228, 'New York', 'USA', 'north-america', 40.75800, -73.98550, true),
  (229, 'Chicago', 'USA', 'north-america', 41.89200, -87.62400, true),
  (230, 'San Francisco', 'USA', 'north-america', 37.78800, -122.40750, true),
  (231, 'Los Angeles', 'USA', 'north-america', 34.10170, -118.34000, true),
  (232, 'Las Vegas', 'USA', 'north-america', 36.11470, -115.17280, true),
  (233, 'Miami', 'USA', 'north-america', 25.78000, -80.13000, true),
  (234, 'New Orleans', 'USA', 'north-america', 29.95840, -90.06500, true),
  (235, 'Washington', 'USA', 'north-america', 38.89500, -77.02600, true),
  (236, 'Seattle', 'USA', 'north-america', 47.60900, -122.34000, true),
  (237, 'Boston', 'USA', 'north-america', 42.35800, -71.06400, true),
  (238, 'Honolulu', 'USA', 'north-america', 21.27900, -157.82900, true),
  (239, 'Anchorage', 'USA', 'north-america', 61.21800, -149.89000, true),
  (240, 'Jackson (Wyoming)', 'USA', 'north-america', 43.47990, -110.76240, true),
  (241, 'Sedona', 'USA', 'north-america', 34.86970, -111.76100, true),
  (242, 'Key West', 'USA', 'north-america', 24.55510, -81.80000, true),
  (243, 'Fairbanks', 'USA', 'north-america', 64.83780, -147.71640, true),
  (244, 'Hilo (Hawaii)', 'USA', 'north-america', 19.72400, -155.08700, true),
  (245, 'Nashville', 'USA', 'north-america', 36.16100, -86.77800, true),
  (246, 'Austin', 'USA', 'north-america', 30.26700, -97.74000, true),
  (247, 'Denver', 'USA', 'north-america', 39.74700, -104.99300, true),
  (248, 'Portland', 'USA', 'north-america', 45.52000, -122.67600, true),
  (249, 'Savannah', 'USA', 'north-america', 32.08100, -81.09100, true),
  (250, 'Santa Fe', 'USA', 'north-america', 35.68700, -105.93800, true),
  (251, 'Charleston', 'USA', 'north-america', 32.78000, -79.93200, true),
  (252, 'Salt Lake City', 'USA', 'north-america', 40.76000, -111.89100, true),
  (253, 'Minneapolis', 'USA', 'north-america', 44.97800, -93.26500, true),
  (254, 'Philadelphia', 'USA', 'north-america', 39.95000, -75.16500, true),
  (255, 'San Diego', 'USA', 'north-america', 32.71200, -117.16000, true),
  (256, 'Phoenix', 'USA', 'north-america', 33.44800, -112.07400, true),
  (257, 'Atlanta', 'USA', 'north-america', 33.75700, -84.39000, true),
  (258, 'Detroit', 'USA', 'north-america', 42.33100, -83.04600, true),
  (259, 'St. Louis', 'USA', 'north-america', 38.62800, -90.19200, true),
  (260, 'San Juan', 'Puerto Rico', 'north-america', 18.46630, -66.11600, true),
  (261, 'Toronto', 'Kanada', 'north-america', 43.65600, -79.38000, true),
  (262, 'Vancouver', 'Kanada', 'north-america', 49.28300, -123.12000, true),
  (263, 'Montréal', 'Kanada', 'north-america', 45.50400, -73.56900, true),
  (264, 'Québec', 'Kanada', 'north-america', 46.81200, -71.20500, true),
  (265, 'Banff', 'Kanada', 'north-america', 51.17840, -115.57080, true),
  (266, 'Yellowknife', 'Kanada', 'north-america', 62.45400, -114.37200, true),
  (267, 'St. John’s', 'Kanada', 'north-america', 47.56150, -52.71260, true),
  (268, 'Halifax', 'Kanada', 'north-america', 44.64800, -63.57500, true),
  (269, 'Calgary', 'Kanada', 'north-america', 51.04500, -114.06300, true),
  (270, 'Whitehorse', 'Kanada', 'north-america', 60.72000, -135.05600, true),
  (271, 'Ottawa', 'Kanada', 'north-america', 45.42500, -75.69500, true),
  (272, 'Winnipeg', 'Kanada', 'north-america', 49.89500, -97.13800, true),
  (273, 'Victoria', 'Kanada', 'north-america', 48.42500, -123.36800, true),
  (274, 'Nuuk', 'Grönland', 'north-america', 64.17500, -51.73800, true),
  (275, 'Hamilton', 'Bermuda', 'north-america', 32.29490, -64.78300, true),
  (276, 'Mexiko-Stadt', 'Mexiko', 'north-america', 19.43300, -99.13400, true),
  (277, 'Guadalajara', 'Mexiko', 'north-america', 20.67670, -103.34700, true),
  (278, 'Cancún', 'Mexiko', 'north-america', 21.13400, -86.74600, true),
  (279, 'Oaxaca', 'Mexiko', 'north-america', 17.06100, -96.72500, true),
  (280, 'San Miguel de Allende', 'Mexiko', 'north-america', 20.91400, -100.74400, true),
  (281, 'Mérida', 'Mexiko', 'north-america', 20.96700, -89.62400, true),
  (282, 'Puebla', 'Mexiko', 'north-america', 19.04300, -98.19800, true),
  (283, 'Tijuana', 'Mexiko', 'north-america', 32.53300, -117.03800, true),
  (284, 'Antigua Guatemala', 'Guatemala', 'north-america', 14.55860, -90.73400, true),
  (285, 'Guatemala-Stadt', 'Guatemala', 'north-america', 14.63400, -90.51300, true),
  (286, 'San José', 'Costa Rica', 'north-america', 9.93300, -84.07900, true),
  (287, 'Panama-Stadt', 'Panama', 'north-america', 8.95200, -79.53400, true),
  (288, 'Santo Domingo', 'Dominikanische Republik', 'north-america', 18.47300, -69.88500, true),
  (289, 'Willemstad', 'Curaçao', 'north-america', 12.10500, -68.93400, true),
  (290, 'Bogotá', 'Kolumbien', 'south-america', 4.59810, -74.07580, true),
  (291, 'Medellín', 'Kolumbien', 'south-america', 6.20900, -75.56800, true),
  (292, 'Cartagena', 'Kolumbien', 'south-america', 10.42400, -75.55100, true),
  (293, 'Cali', 'Kolumbien', 'south-america', 3.45200, -76.53200, true),
  (294, 'Barranquilla', 'Kolumbien', 'south-america', 10.98800, -74.79000, true),
  (295, 'Quito', 'Ecuador', 'south-america', -0.22000, -78.51200, true),
  (296, 'Cuenca', 'Ecuador', 'south-america', -2.90000, -79.00500, true),
  (297, 'Lima', 'Peru', 'south-america', -12.12100, -77.03000, true),
  (298, 'Cusco', 'Peru', 'south-america', -13.51670, -71.97850, true),
  (299, 'Arequipa', 'Peru', 'south-america', -16.39900, -71.53700, true),
  (300, 'Trujillo', 'Peru', 'south-america', -8.11200, -79.02900, true),
  (301, 'La Paz', 'Bolivien', 'south-america', -16.49600, -68.13400, true),
  (302, 'Sucre', 'Bolivien', 'south-america', -19.04300, -65.25900, true),
  (303, 'Santiago de Chile', 'Chile', 'south-america', -33.43780, -70.65050, true),
  (304, 'Valparaíso', 'Chile', 'south-america', -33.04580, -71.61970, true),
  (305, 'Puerto Varas', 'Chile', 'south-america', -41.31900, -72.98500, true),
  (306, 'Punta Arenas', 'Chile', 'south-america', -53.16300, -70.90800, true),
  (307, 'Antofagasta', 'Chile', 'south-america', -23.65000, -70.40000, true),
  (308, 'Buenos Aires', 'Argentinien', 'south-america', -34.60850, -58.37800, true),
  (309, 'Mendoza', 'Argentinien', 'south-america', -32.88950, -68.84580, true),
  (310, 'Ushuaia', 'Argentinien', 'south-america', -54.80190, -68.30300, true),
  (311, 'Bariloche', 'Argentinien', 'south-america', -41.13400, -71.31000, true),
  (312, 'Córdoba', 'Argentinien', 'south-america', -31.41700, -64.18300, true),
  (313, 'Salta', 'Argentinien', 'south-america', -24.78800, -65.41000, true),
  (314, 'Montevideo', 'Uruguay', 'south-america', -34.90550, -56.19100, true),
  (315, 'Colonia del Sacramento', 'Uruguay', 'south-america', -34.47100, -57.84400, true),
  (316, 'Rio de Janeiro', 'Brasilien', 'south-america', -22.97000, -43.18500, true),
  (317, 'São Paulo', 'Brasilien', 'south-america', -23.56140, -46.65600, true),
  (318, 'Salvador', 'Brasilien', 'south-america', -12.97180, -38.51080, true),
  (319, 'Brasília', 'Brasilien', 'south-america', -15.79400, -47.88200, true),
  (320, 'Curitiba', 'Brasilien', 'south-america', -25.42900, -49.27100, true),
  (321, 'Florianópolis', 'Brasilien', 'south-america', -27.59500, -48.54800, true),
  (322, 'Manaus', 'Brasilien', 'south-america', -3.13000, -60.02300, true),
  (323, 'Recife', 'Brasilien', 'south-america', -8.06300, -34.87100, true),
  (324, 'Belo Horizonte', 'Brasilien', 'south-america', -19.91900, -43.93800, true),
  (325, 'Fortaleza', 'Brasilien', 'south-america', -3.72300, -38.51200, true),
  (326, 'Asunción', 'Paraguay', 'south-america', -25.28200, -57.63500, true),
  (327, 'Kapstadt', 'Südafrika', 'africa', -33.92300, 18.41900, true),
  (328, 'Johannesburg', 'Südafrika', 'africa', -26.20400, 28.06000, true),
  (329, 'Durban', 'Südafrika', 'africa', -29.85800, 31.02900, true),
  (330, 'Stellenbosch', 'Südafrika', 'africa', -33.93600, 18.86000, true),
  (331, 'Gqeberha', 'Südafrika', 'africa', -33.96200, 25.61900, true),
  (332, 'Pretoria', 'Südafrika', 'africa', -25.74600, 28.18800, true),
  (333, 'Gaborone', 'Botsuana', 'africa', -24.65400, 25.90800, true),
  (334, 'Maun', 'Botsuana', 'africa', -19.98800, 23.42200, true),
  (335, 'Nairobi', 'Kenia', 'africa', -1.28600, 36.81900, true),
  (336, 'Mombasa', 'Kenia', 'africa', -4.06200, 39.66800, true),
  (337, 'Nakuru', 'Kenia', 'africa', -0.30300, 36.08000, true),
  (338, 'Kampala', 'Uganda', 'africa', 0.31500, 32.58200, true),
  (339, 'Entebbe', 'Uganda', 'africa', 0.05600, 32.46300, true),
  (340, 'Jinja', 'Uganda', 'africa', 0.43100, 33.20400, true),
  (341, 'Kigali', 'Ruanda', 'africa', -1.94400, 30.06100, true),
  (342, 'Accra', 'Ghana', 'africa', 5.55800, -0.18300, true),
  (343, 'Kumasi', 'Ghana', 'africa', 6.69000, -1.62400, true),
  (344, 'Cape Coast', 'Ghana', 'africa', 5.10500, -1.24700, true),
  (345, 'Lagos', 'Nigeria', 'africa', 6.43000, 3.42000, true),
  (346, 'Abuja', 'Nigeria', 'africa', 9.05700, 7.49000, true),
  (347, 'Dakar', 'Senegal', 'africa', 14.67000, -17.43000, true),
  (348, 'Saint-Louis', 'Senegal', 'africa', 16.02600, -16.48900, true),
  (349, 'Tunis', 'Tunesien', 'africa', 36.80000, 10.18000, true),
  (350, 'Sousse', 'Tunesien', 'africa', 35.82700, 10.64000, true),
  (351, 'Hammamet', 'Tunesien', 'africa', 36.40000, 10.61700, true),
  (352, 'Antananarivo', 'Madagaskar', 'africa', -18.91000, 47.52500, true),
  (353, 'Antsirabe', 'Madagaskar', 'africa', -19.86500, 47.03300, true),
  (354, 'Toamasina', 'Madagaskar', 'africa', -18.14900, 49.40200, true),
  (355, 'Saint-Denis (La Réunion)', 'Réunion', 'africa', -20.87800, 55.44800, true),
  (356, 'Saint-Pierre (La Réunion)', 'Réunion', 'africa', -21.33900, 55.47800, true),
  (357, 'Maseru', 'Lesotho', 'africa', -29.31000, 27.48000, true),
  (358, 'Mbabane', 'Eswatini', 'africa', -26.32000, 31.13500, true)
on conflict (id) do update set name = excluded.name, country = excluded.country, region = excluded.region, lat = excluded.lat, lng = excluded.lng, active = true;
update public.geo_locations set active = false where not (id = any(array[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97,98,99,100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,115,116,117,118,119,120,121,122,123,124,125,126,127,128,129,130,131,132,133,134,135,136,137,138,139,140,141,142,143,144,145,146,147,148,149,150,151,152,153,154,155,156,157,158,159,160,161,162,163,164,165,166,167,168,169,170,171,172,173,174,175,176,177,178,179,180,181,182,183,184,185,186,187,188,189,190,191,192,193,194,195,196,197,198,199,200,201,202,203,204,205,206,207,208,209,210,211,212,213,214,215,216,217,218,219,220,221,222,223,224,225,226,227,228,229,230,231,232,233,234,235,236,237,238,239,240,241,242,243,244,245,246,247,248,249,250,251,252,253,254,255,256,257,258,259,260,261,262,263,264,265,266,267,268,269,270,271,272,273,274,275,276,277,278,279,280,281,282,283,284,285,286,287,288,289,290,291,292,293,294,295,296,297,298,299,300,301,302,303,304,305,306,307,308,309,310,311,312,313,314,315,316,317,318,319,320,321,322,323,324,325,326,327,328,329,330,331,332,333,334,335,336,337,338,339,340,341,342,343,344,345,346,347,348,349,350,351,352,353,354,355,356,357,358]::integer[]));
commit;
