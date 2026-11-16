-- GeoGuessr: 20 statt 10 Kandidaten je Partie/Tag (mehr Reserve für Orte ohne Straßenbild am Zufallspunkt).
--   Bereits gespeicherte Tagespläne (geo_daily_plans) bleiben unverändert. Idempotent.

create or replace function private.geo_daily_plan(p_day date)
returns integer[] language plpgsql set search_path = '' as $$
declare v_ids integer[];
begin
  select location_ids into v_ids from public.geo_daily_plans where day = p_day;
  if v_ids is not null then return v_ids; end if;
  v_ids := array(select id from public.geo_locations where active order by pg_catalog.md5(p_day::text || ':' || id::text) limit 20);
  if coalesce(pg_catalog.array_length(v_ids, 1), 0) < 5 then raise exception 'geo: zu wenige Orte im Pool'; end if;
  insert into public.geo_daily_plans(day, location_ids) values (p_day, v_ids) on conflict (day) do nothing;
  select location_ids into v_ids from public.geo_daily_plans where day = p_day;
  return v_ids;
end $$;

create or replace function private.geo_random_plan()
returns integer[] language sql volatile set search_path = '' as $$
  select array(select x.id from (select distinct on (country) id, country, pg_catalog.random() as r from public.geo_locations where active order by country, r) x order by pg_catalog.random() limit 20)
$$;
