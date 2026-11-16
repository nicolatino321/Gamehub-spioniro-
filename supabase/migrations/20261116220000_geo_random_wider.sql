-- GeoGuessr: Zufallspunkte weiter draußen (1–35 km statt 0,5–12 km, Kleinstaaten kleiner via private.geo_max_km),
--   Straßenbildsuche bis 6 km → Toleranz 6,5 km am Zufallspunkt, Lobby-Plan bis 42 km um den Pool-Ort.
--   Ersetzt private.geo_offset(text, float8, float8) aus 20261116200000 durch die Variante mit Radius. Idempotent.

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

create or replace function private.geo_plan_json_seeded(p_ids integer[], p_seed text)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', l.id, 'lat', o2.p[1], 'lng', o2.p[2], 'clat', l.lat, 'clng', l.lng) order by o.ord), '[]'::jsonb)
  from pg_catalog.unnest(p_ids) with ordinality as o(id, ord)
  join public.geo_locations l on l.id = o.id
  cross join lateral (select private.geo_offset(p_seed || ':' || l.id::text, l.lat, l.lng, private.geo_max_km(l.country)) as p) o2
$$;

create or replace function public.geo_guess(
  p_username text, p_code text, p_game_id uuid, p_round integer, p_location_id integer,
  p_lat double precision, p_lng double precision, p_pano_lat double precision default null, p_pano_lng double precision default null
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me public.accounts%rowtype; v_g public.geo_games%rowtype; v_loc public.geo_locations%rowtype;
  v_today date := (pg_catalog.now() at time zone 'Europe/Berlin')::date;
  v_n integer; v_idx integer; v_last integer := 0; v_i integer; v_existing jsonb;
  v_tlat double precision; v_tlng double precision; v_dist double precision; v_points integer; v_round jsonb; v_skip integer[] := '{}';
  v_off double precision[];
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
  v_off := private.geo_offset(private.geo_game_seed(v_g.mode, v_g.day, v_g.id) || ':' || v_loc.id::text, v_loc.lat, v_loc.lng, private.geo_max_km(v_loc.country));
  v_tlat := v_off[1]; v_tlng := v_off[2];
  if p_pano_lat is not null and p_pano_lng is not null and p_pano_lat between -90 and 90 and p_pano_lng between -180 and 180
     and (private.geo_distance_m(v_off[1], v_off[2], p_pano_lat, p_pano_lng) <= 6500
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

create or replace function private.geo_plan_add(p_room uuid, p_first int, p_plan jsonb) returns int
language plpgsql security definer set search_path='' as $$
declare i int; item jsonb; loc public.geo_locations; seen int[]; v_pano text; plat double precision; plng double precision; tl double precision; tg double precision;
  n int := jsonb_array_length(p_plan);
begin
  select coalesce(array_agg(location_id), '{}') into seen from private.geo_room_plan where room_id = p_room;
  for i in 0 .. n - 1 loop
    item := p_plan -> i;
    select * into loc from public.geo_locations where id = private.draw_int(item->'id', -1) and active;
    if loc.id is null then raise exception 'Unbekannter Ort im Plan.'; end if;
    if loc.id = any(seen) then raise exception 'Doppelter Ort im Plan.'; end if;
    seen := seen || loc.id;
    v_pano := item->>'pano';
    if v_pano is null or v_pano !~ '^[A-Za-z0-9_.,:-]{4,255}$' then raise exception 'Ungültiges Panorama im Plan.'; end if;
    plat := case when jsonb_typeof(item->'lat') = 'number' then (item->>'lat')::double precision end;
    plng := case when jsonb_typeof(item->'lng') = 'number' then (item->>'lng')::double precision end;
    tl := loc.lat; tg := loc.lng;
    -- Kandidaten liegen 1–35 km um den Pool-Ort (private.geo_offset) + bis 6 km Suchradius → ≤ 42 km
    if plat between -90 and 90 and plng between -180 and 180 and private.geo_distance_m(loc.lat, loc.lng, plat, plng) <= 42000 then
      tl := plat; tg := plng;
    end if;
    insert into private.geo_room_plan(room_id, round_no, location_id, pano, tlat, tlng) values (p_room, p_first + i, loc.id, v_pano, tl, tg);
  end loop;
  return n;
end $$;

create or replace function public.geo_room_candidates(p_room_id uuid, p_player_id text, p_member_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; running boolean;
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  perform private.geo_need_host(r, p_player_id);
  running := r.state->>'phase' in ('round', 'reveal');
  if r.state->>'phase' not in ('lobby', 'final') and not (running and coalesce((r.state#>>'{settings,rounds}')::int, 5) = 0) then
    raise exception 'Die Partie läuft bereits.';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'lat', x.p[1], 'lng', x.p[2], 'clat', x.lat, 'clng', x.lng) order by x.r2)
    from (select y.id, y.lat, y.lng, private.geo_offset(pg_catalog.gen_random_uuid()::text, y.lat, y.lng, private.geo_max_km(y.country)) as p, pg_catalog.random() as r2 from (
            select distinct on (country) id, lat, lng, country, pg_catalog.random() as r1
            from public.geo_locations
            where active and (not running or id not in (select pl.location_id from private.geo_room_plan pl where pl.room_id = p_room_id))
            order by country, r1) y
          order by r2 limit 12) x), '[]'::jsonb);
end $$;

drop function if exists private.geo_offset(text, double precision, double precision);
revoke execute on function private.geo_offset(text, double precision, double precision, double precision) from public, anon, authenticated;
revoke execute on function private.geo_max_km(text) from public, anon, authenticated;
