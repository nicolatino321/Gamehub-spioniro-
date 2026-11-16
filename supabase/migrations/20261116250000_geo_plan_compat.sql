-- GeoGuessr: Plan/Kandidaten wieder abwärtskompatibel – lat/lng = Pool-Ort (wie vor 2026-11-16, die live
--   ausgelieferte ältere Oberfläche sucht dort), Zufallspunkt in olat/olng + alt (neue Oberfläche). Idempotent.

create or replace function private.geo_plan_json_seeded(p_ids integer[], p_seed text)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', l.id, 'lat', l.lat, 'lng', l.lng, 'olat', o2.p[1], 'olng', o2.p[2],
           'alt', pg_catalog.jsonb_build_array(pg_catalog.to_jsonb(o2.b), pg_catalog.to_jsonb(o2.c))) order by o.ord), '[]'::jsonb)
  from pg_catalog.unnest(p_ids) with ordinality as o(id, ord)
  join public.geo_locations l on l.id = o.id
  cross join lateral (select private.geo_offset(p_seed || ':' || l.id::text, l.lat, l.lng, private.geo_max_km(l.country)) as p,
                             private.geo_offset(p_seed || ':' || l.id::text || ':b', l.lat, l.lng, private.geo_max_km(l.country) * 0.6) as b,
                             private.geo_offset(p_seed || ':' || l.id::text || ':c', l.lat, l.lng, private.geo_max_km(l.country) * 0.3) as c) o2
$$;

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
    select jsonb_agg(jsonb_build_object('id', x.id, 'lat', x.lat, 'lng', x.lng, 'olat', x.p[1], 'olng', x.p[2],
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
