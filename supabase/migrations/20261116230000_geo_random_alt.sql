-- GeoGuessr: zwei Ersatzpunkte je Ort (60 % / 30 % des Radius), bevor auf den Stadtpunkt zurückgefallen wird.
--   Plan trägt alt[[lat,lng],[lat,lng]]; geo_guess akzeptiert Bilder ≤ 6,5 km an allen drei Punkten. Idempotent.

create or replace function private.geo_plan_json_seeded(p_ids integer[], p_seed text)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', l.id, 'lat', o2.p[1], 'lng', o2.p[2], 'clat', l.lat, 'clng', l.lng,
           'alt', pg_catalog.jsonb_build_array(pg_catalog.to_jsonb(o2.b), pg_catalog.to_jsonb(o2.c))) order by o.ord), '[]'::jsonb)
  from pg_catalog.unnest(p_ids) with ordinality as o(id, ord)
  join public.geo_locations l on l.id = o.id
  cross join lateral (select private.geo_offset(p_seed || ':' || l.id::text, l.lat, l.lng, private.geo_max_km(l.country)) as p,
                             private.geo_offset(p_seed || ':' || l.id::text || ':b', l.lat, l.lng, private.geo_max_km(l.country) * 0.6) as b,
                             private.geo_offset(p_seed || ':' || l.id::text || ':c', l.lat, l.lng, private.geo_max_km(l.country) * 0.3) as c) o2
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
    select jsonb_agg(jsonb_build_object('id', x.id, 'lat', x.p[1], 'lng', x.p[2], 'clat', x.lat, 'clng', x.lng,
             'alt', jsonb_build_array(to_jsonb(x.b), to_jsonb(x.c))) order by x.r2)
    from (select y.id, y.lat, y.lng, private.geo_offset(pg_catalog.gen_random_uuid()::text, y.lat, y.lng, private.geo_max_km(y.country)) as p,
            private.geo_offset(pg_catalog.gen_random_uuid()::text, y.lat, y.lng, private.geo_max_km(y.country) * 0.6) as b,
            private.geo_offset(pg_catalog.gen_random_uuid()::text, y.lat, y.lng, private.geo_max_km(y.country) * 0.3) as c,
            pg_catalog.random() as r2 from (
            select distinct on (country) id, lat, lng, country, pg_catalog.random() as r1
            from public.geo_locations
            where active and (not running or id not in (select pl.location_id from private.geo_room_plan pl where pl.room_id = p_room_id))
            order by country, r1) y
          order by r2 limit 12) x), '[]'::jsonb);
end $$;
