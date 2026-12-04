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
--   public.geo_games         Partien (plan, rounds als JSON, Punkte, Entfernung, Status, Karte world/eu, Ortsart)
--   Ortsart (geo_locations.kind): 'town' = Städtenähe (Zufallsversatz 1–35 km), 'random' = gewürfelte, geprüfte Stelle
--   (games/geo/spots.js, ohne Versatz). Partien: town · random · mix (70 % Zufall). Daily und Lobby: nur 'town'.
--   private.geo_seen         zuletzt gesehene Orte je Spieler (Solo + Lobby) – gegen Wiederholungen
--
-- Auswahl (private.geo_pick_plan): je Land ein Ort, den die Spieler zuletzt nicht gesehen haben; Länder mit
-- vielen Orten häufiger (Gewicht √Anzahl), gerade gespielte seltener. EU-Modus: nur die 27 EU-Staaten,
-- zählt nicht für Rekord und „Alle“-/Freunde-Bestenliste.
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
alter table public.geo_locations add column if not exists kind text not null default 'town';
alter table public.geo_locations drop constraint if exists geo_locations_kind_check;
alter table public.geo_locations add constraint geo_locations_kind_check check (kind in ('town', 'random'));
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
alter table public.geo_games add column if not exists region text not null default 'world';
alter table public.geo_games drop constraint if exists geo_games_region_check;
alter table public.geo_games add constraint geo_games_region_check check (region in ('world', 'eu'));
alter table public.geo_games add column if not exists kind text not null default 'town';
alter table public.geo_games drop constraint if exists geo_games_kind_check;
alter table public.geo_games add constraint geo_games_kind_check check (kind in ('town', 'random', 'mix'));

-- Zuletzt gesehene Orte; player_key wie die Spieler-ID der Lobby ('u:<Account>' bzw. 'g:<Gast>')
create table if not exists private.geo_seen (
  player_key  text not null,
  location_id integer not null,
  at          timestamptz not null default now(),
  primary key (player_key, location_id)
);
create index if not exists geo_seen_recent_idx on private.geo_seen(player_key, at desc);
revoke all on private.geo_seen from public, anon, authenticated;
insert into private.geo_seen(player_key, location_id, at)
  select 'u:' || g.user_id::text, (e.r ->> 'loc')::integer, max(g.updated_at)
  from public.geo_games g cross join lateral pg_catalog.jsonb_array_elements(g.rounds) e(r)
  where g.updated_at > pg_catalog.now() - interval '120 days'
  group by 1, 2
on conflict do nothing;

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

-- Zufallsversatz um einen Pool-Ort (identisch zu GeoLogic.offsetPoint): 1–35 km (Kleinstaaten weniger, private.geo_max_km),
-- flächengleich, Richtung 0–360°. Deterministisch aus p_seed → Daily für alle gleich, jede freie Partie eigene Punkte.
create or replace function private.geo_max_km(p_country text)
returns double precision language sql immutable set search_path = '' as $$
  select (case p_country
    when 'Monaco' then 2
    when 'Macau' then 3
    when 'Andorra' then 5
    when 'Malta' then 8
    when 'Hongkong' then 8
    when 'Singapur' then 8
    when 'Luxemburg' then 10
    when 'Brunei' then 10
    when 'Israel' then 15
    when 'Montenegro' then 15
    when 'Katar' then 20
    when 'Zypern' then 20
    when 'Slowenien' then 20
    when 'Puerto Rico' then 25
    when 'Ruanda' then 25
    when 'Belgien' then 25
    else 35 end)::double precision
$$;

create or replace function private.geo_offset(p_seed text, p_lat double precision, p_lng double precision, p_max_km double precision)
returns double precision[] language plpgsql immutable set search_path = '' as $$
declare
  h text := pg_catalog.md5(p_seed);
  u1 double precision := ('x' || pg_catalog.substr(h, 1, 7))::bit(28)::integer / 268435455.0;
  u2 double precision := ('x' || pg_catalog.substr(h, 8, 7))::bit(28)::integer / 268435455.0;
  hi double precision := least(35, coalesce(p_max_km, 35));
  lo double precision := least(1, hi / 4);
  d double precision := (lo + pg_catalog.sqrt(u1) * (hi - lo)) / 6371.0088;
  b double precision := 2 * pg_catalog.pi() * u2;
  la1 double precision := pg_catalog.radians(p_lat); lo1 double precision := pg_catalog.radians(p_lng);
  la2 double precision; lo2 double precision;
begin
  la2 := pg_catalog.asin(pg_catalog.sin(la1) * pg_catalog.cos(d) + pg_catalog.cos(la1) * pg_catalog.sin(d) * pg_catalog.cos(b));
  lo2 := lo1 + pg_catalog.atan2(pg_catalog.sin(b) * pg_catalog.sin(d) * pg_catalog.cos(la1), pg_catalog.cos(d) - pg_catalog.sin(la1) * pg_catalog.sin(la2));
  return array[pg_catalog.degrees(la2), ((pg_catalog.degrees(lo2) + 540)::numeric % 360)::double precision - 180];
end $$;

-- Seed einer Partie: Daily = Tag (alle gleich), freie Partie = Partie-ID
create or replace function private.geo_game_seed(p_mode text, p_day date, p_id uuid)
returns text language sql immutable set search_path = '' as $$
  select case when p_mode = 'daily' then 'daily:' || p_day::text else 'game:' || p_id::text end
$$;

-- Plan mit Zufallspunkten. Abwärtskompatibel: lat/lng = Pool-Ort wie früher (ältere Clients suchen dort),
-- olat/olng = Zufallspunkt, alt = zwei Ersatzpunkte (neue Clients, GeoLogic.normalizePlan)
create or replace function private.geo_plan_json_seeded(p_ids integer[], p_seed text)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', l.id, 'lat', l.lat, 'lng', l.lng,
           'olat', case when l.kind = 'random' then l.lat else o2.p[1] end, 'olng', case when l.kind = 'random' then l.lng else o2.p[2] end,
           'alt', case when l.kind = 'random' then '[]'::jsonb else pg_catalog.jsonb_build_array(pg_catalog.to_jsonb(o2.b), pg_catalog.to_jsonb(o2.c)) end) order by o.ord), '[]'::jsonb)
  from pg_catalog.unnest(p_ids) with ordinality as o(id, ord)
  join public.geo_locations l on l.id = o.id
  cross join lateral (select private.geo_offset(p_seed || ':' || l.id::text, l.lat, l.lng, private.geo_max_km(l.country)) as p,
                             private.geo_offset(p_seed || ':' || l.id::text || ':b', l.lat, l.lng, private.geo_max_km(l.country) * 0.6) as b,
                             private.geo_offset(p_seed || ':' || l.id::text || ':c', l.lat, l.lng, private.geo_max_km(l.country) * 0.3) as c) o2
$$;

create or replace function private.geo_game_json(g public.geo_games)
returns jsonb language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', g.id, 'mode', g.mode, 'region', g.region, 'kind', g.kind, 'day', g.day, 'plan', private.geo_plan_json_seeded(g.plan, private.geo_game_seed(g.mode, g.day, g.id)), 'rounds', g.rounds,
    'skipped', pg_catalog.to_jsonb(g.skipped), 'score', g.score, 'distance_m', pg_catalog.round(g.distance_m::numeric)::integer,
    'status', g.status, 'started_at', g.started_at, 'finished_at', g.finished_at)
$$;

-- EU-Modus: die 27 Mitgliedstaaten (= GeoLogic.EU_COUNTRIES)
create or replace function private.geo_is_eu(p_country text)
returns boolean language sql immutable set search_path = '' as $$
  select p_country in ('Belgien', 'Bulgarien', 'Dänemark', 'Deutschland', 'Estland', 'Finnland', 'Frankreich', 'Griechenland', 'Irland', 'Italien', 'Kroatien', 'Lettland', 'Litauen', 'Luxemburg', 'Malta', 'Niederlande', 'Österreich', 'Polen', 'Portugal', 'Rumänien', 'Schweden', 'Slowakei', 'Slowenien', 'Spanien', 'Tschechien', 'Ungarn', 'Zypern')
$$;

-- Tagesplan: 20 Kandidaten aus 20 Ländern, möglichst ohne die Orte der letzten 45 Tage; Reihenfolge aus md5(Tag) –
-- einmal gespeichert, danach fix.
create or replace function private.geo_daily_plan(p_day date)
returns integer[] language plpgsql set search_path = '' as $$
declare v_ids integer[];
begin
  select location_ids into v_ids from public.geo_daily_plans where day = p_day;
  if v_ids is not null then return v_ids; end if;
  v_ids := array(
    with used as (
      select distinct u.id from public.geo_daily_plans d cross join lateral pg_catalog.unnest(d.location_ids) u(id)
      where d.day < p_day and d.day >= p_day - 45
    ), per_country as (
      select distinct on (l.country) l.id, l.country, (u.id is not null) as old,
             pg_catalog.count(*) over (partition by l.country) as total
      from public.geo_locations l left join used u on u.id = l.id
      where l.active and l.kind = 'town'
      order by l.country, (u.id is not null), pg_catalog.md5(p_day::text || ':' || l.id::text)
    )
    select c.id from per_country c
    order by c.old, -pg_catalog.ln((('x' || pg_catalog.substr(pg_catalog.md5(p_day::text || ':' || c.country), 1, 7))::bit(28)::integer + 1) / 268435457.0::double precision)
                    / pg_catalog.sqrt(c.total::double precision)
    limit 20);
  if coalesce(pg_catalog.array_length(v_ids, 1), 0) < 5 then raise exception 'geo: zu wenige Orte im Pool'; end if;
  insert into public.geo_daily_plans(day, location_ids) values (p_day, v_ids) on conflict (day) do nothing;
  select location_ids into v_ids from public.geo_daily_plans where day = p_day;
  return v_ids;
end $$;

-- Zufallsplan: p_n Orte aus verschiedenen Ländern, abgestimmt auf das, was die Spieler zuletzt gesehen haben
drop function if exists private.geo_random_plan();
drop function if exists private.geo_pick_plan(text[], text, integer[], integer);
create or replace function private.geo_pick_plan(p_players text[], p_region text, p_exclude integer[], p_n integer, p_kind text default 'town')
returns integer[] language sql volatile set search_path = '' as $$
  with seen as (
    select s.location_id as id, pg_catalog.max(s.at) as at from private.geo_seen s
    where s.player_key = any(p_players) group by s.location_id
    order by pg_catalog.max(s.at) desc limit 200
  ), recent as (
    select l.country, pg_catalog.count(*) as n from (select id from seen order by at desc limit 10) x
    join public.geo_locations l on l.id = x.id group by l.country
  ), pool as (
    select l.id, l.country, l.kind, s.at, pg_catalog.count(*) over (partition by l.country) as total,
           pg_catalog.count(*) over (partition by l.country, l.kind) as same_kind
    from public.geo_locations l left join seen s on s.id = l.id
    where l.active and (p_region is distinct from 'eu' or private.geo_is_eu(l.country))
      and (p_kind = 'mix' or l.kind = case when p_kind = 'random' then 'random' else 'town' end)
      and not (l.id = any(coalesce(p_exclude, '{}'::integer[])))
  ), per_country as (
    -- gemischt: je Land zu 70 % eine Zufallsstelle, zu 30 % ein Stadtort
    select distinct on (p.country) p.id, p.country, p.at, p.total
    from pool p
    order by p.country, p.at asc nulls first,
      -pg_catalog.ln(1 - pg_catalog.random()) / ((case when p_kind <> 'mix' then 1.0 when p.kind = 'random' then 0.7 else 0.3 end) / p.same_kind)
  )
  select array(
    select c.id from per_country c left join recent r on r.country = c.country
    order by (c.at is not null), -pg_catalog.ln(1 - pg_catalog.random()) / (pg_catalog.sqrt(c.total::double precision) / (1 + coalesce(r.n, 0)))
    limit p_n)
$$;

-- Jede gewertete Runde als gesehen merken
create or replace function private.geo_remember_rounds()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if pg_catalog.jsonb_array_length(new.rounds) > pg_catalog.jsonb_array_length(old.rounds) then
    insert into private.geo_seen(player_key, location_id, at)
    values ('u:' || new.user_id::text, (new.rounds -> (pg_catalog.jsonb_array_length(new.rounds) - 1) ->> 'loc')::integer, pg_catalog.now())
    on conflict (player_key, location_id) do update set at = excluded.at;
  end if;
  return new;
end $$;
drop trigger if exists geo_remember_rounds on public.geo_games;
create trigger geo_remember_rounds after update of rounds on public.geo_games
  for each row execute function private.geo_remember_rounds();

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
revoke execute on function private.geo_offset(text, double precision, double precision, double precision) from public, anon, authenticated;
revoke execute on function private.geo_max_km(text) from public, anon, authenticated;
revoke execute on function private.geo_game_seed(text, date, uuid) from public, anon, authenticated;
revoke execute on function private.geo_plan_json_seeded(integer[], text) from public, anon, authenticated;
revoke execute on function private.geo_game_json(public.geo_games) from public, anon, authenticated;
revoke execute on function private.geo_daily_plan(date) from public, anon, authenticated;
revoke execute on function private.geo_is_eu(text) from public, anon, authenticated;
revoke execute on function private.geo_pick_plan(text[], text, integer[], integer, text) from public, anon, authenticated;
revoke execute on function private.geo_remember_rounds() from public, anon, authenticated;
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
    from public.geo_games g where g.user_id = v_me.id and g.status = 'finished' and g.region = 'world' order by g.score desc, g.distance_m asc, g.finished_at asc limit 1;
  return jsonb_build_object('day', v_today, 'daily', private.geo_game_json(v_daily),
    'free', case when v_free.id is null then null else private.geo_game_json(v_free) end, 'best', v_best);
end $$;

-- ── RPC: neue freie Partie (bricht eine laufende freie Partie ab) ─────────────
drop function if exists public.geo_game_start(text, text);
drop function if exists public.geo_game_start(text, text, text);
create or replace function public.geo_game_start(p_username text, p_code text, p_region text default 'world', p_kind text default 'town')
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_me public.accounts%rowtype; v_g public.geo_games%rowtype; v_region text := case when p_region = 'eu' then 'eu' else 'world' end;
  v_kind text := case when p_kind in ('random', 'mix') then p_kind else 'town' end;
begin
  v_me := public._social_require_account(p_username, p_code);
  update public.geo_games set status = 'abandoned', updated_at = now() where user_id = v_me.id and mode = 'free' and status = 'active';
  insert into public.geo_games(user_id, mode, region, kind, plan)
    values (v_me.id, 'free', v_region, v_kind, private.geo_pick_plan(array['u:' || v_me.id::text], v_region, '{}'::integer[], 20, v_kind)) returning * into v_g;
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
  v_off double precision[]; v_alt_b double precision[]; v_alt_c double precision[]; v_seed text;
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
  -- Ziel = gefundenes Panorama, wenn es ≤ 6,5 km am Zufallspunkt dieser Partie (Suchradius 6 km) oder ≤ 1,5 km am Pool-Ort (Rückfall) liegt
  v_seed := private.geo_game_seed(v_g.mode, v_g.day, v_g.id) || ':' || v_loc.id::text;
  v_off := private.geo_offset(v_seed, v_loc.lat, v_loc.lng, private.geo_max_km(v_loc.country));
  v_alt_b := private.geo_offset(v_seed || ':b', v_loc.lat, v_loc.lng, private.geo_max_km(v_loc.country) * 0.6);
  v_alt_c := private.geo_offset(v_seed || ':c', v_loc.lat, v_loc.lng, private.geo_max_km(v_loc.country) * 0.3);
  if v_loc.kind = 'random' then v_off := array[v_loc.lat, v_loc.lng]; v_alt_b := v_off; v_alt_c := v_off; end if;
  v_tlat := v_off[1]; v_tlng := v_off[2];
  if p_pano_lat is not null and p_pano_lng is not null and p_pano_lat between -90 and 90 and p_pano_lng between -180 and 180
     and (private.geo_distance_m(v_off[1], v_off[2], p_pano_lat, p_pano_lng) <= 6500
          or private.geo_distance_m(v_alt_b[1], v_alt_b[2], p_pano_lat, p_pano_lng) <= 6500
          or private.geo_distance_m(v_alt_c[1], v_alt_c[2], p_pano_lat, p_pano_lng) <= 6500
          or private.geo_distance_m(v_loc.lat, v_loc.lng, p_pano_lat, p_pano_lng) <= 1500) then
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

-- ── RPC: Bestenliste (global = beste Partie je Account, friends = eigene + bestätigte Freunde,
--    daily = Daily heute, daily_friends = Daily heute nur Freunde + ich) ──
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
      where v_scope in ('global', 'friends') and g.status = 'finished' and g.region = 'world'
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
    where not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)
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
revoke execute on function public.geo_game_start(text, text, text, text) from public;
revoke execute on function public.geo_game_abandon(text, text, uuid) from public;
revoke execute on function public.geo_guess(text, text, uuid, integer, integer, double precision, double precision, double precision, double precision) from public;
revoke execute on function public.geo_leaderboard(text, text, text, integer, integer) from public;
grant execute on function public.geo_state(text, text) to anon, authenticated;
grant execute on function public.geo_game_start(text, text, text, text) to anon, authenticated;
grant execute on function public.geo_game_abandon(text, text, uuid) to anon, authenticated;
grant execute on function public.geo_guess(text, text, uuid, integer, integer, double precision, double precision, double precision, double precision) to anon, authenticated;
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
    where g.mode = 'daily' and g.day = v_today and g.user_id <> v_me.id and not coalesce(a.locked, false) and not coalesce(a.ban_leaderboard, false)
      and jsonb_array_length(g.rounds) >= p_round
      and public._social_are_friends(v_me.id, g.user_id) and not public._social_is_blocked(v_me.id, g.user_id)
  ), '[]'::jsonb));
end $$;

revoke execute on function public.geo_daily_round(text, text, integer) from public;
grant execute on function public.geo_daily_round(text, text, integer) to anon, authenticated;
