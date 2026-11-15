-- GeoGuessr-Lobbys: Die Auflösung dauert 7 s, danach geht es automatisch weiter (kein Host-„Weiter“ mehr nötig)
create or replace function private.geo_resolve(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare rn int := (s->>'round')::int; pl private.geo_room_plan; loc public.geo_locations; alive text[]; v_pid text; v_u text; au text[];
  g private.geo_room_guesses; d double precision; pts int; plr jsonb := '{}'::jsonb; upts jsonb := '{}'::jsonb; unitsj jsonb := '{}'::jsonb;
  duel boolean := coalesce(s#>>'{settings,mode}', 'points') = 'duel'; mult numeric := coalesce((s->>'mult')::numeric, 1);
  indiv boolean := coalesce(s#>>'{settings,mode}', 'points') = 'duel' and coalesce((s#>>'{settings,indiv}')::boolean, false);
  step numeric := private.geo_mult_step(s#>>'{settings,multMode}');
  best int := 0; up int; dmg int; hp_old int; hp_new int; removed jsonb := '[]'::jsonb;
begin
  select * into pl from private.geo_room_plan where room_id = p_room and round_no = rn;
  select * into loc from public.geo_locations where id = pl.location_id;
  alive := private.geo_alive(s);
  au := private.geo_alive_units(s);
  foreach v_pid in array alive loop
    select * into g from private.geo_room_guesses where room_id = p_room and round_no = rn and player_id = v_pid;
    if g.room_id is not null then
      d := pg_catalog.round(private.geo_distance_m(pl.tlat, pl.tlng, g.lat, g.lng));
      pts := private.geo_points(d);
      plr := plr || jsonb_build_object(v_pid, jsonb_build_object('lat', g.lat, 'lng', g.lng, 'dist', d::bigint, 'pts', pts));
    else
      d := 20015000; pts := 0;
      plr := plr || jsonb_build_object(v_pid, jsonb_build_object('lat', null, 'lng', null, 'dist', d::bigint, 'pts', 0));
    end if;
    s := jsonb_set(s, array['scores', v_pid], to_jsonb(coalesce((s#>>array['scores', v_pid])::int, 0) + pts), true);
    s := jsonb_set(s, array['dist', v_pid], to_jsonb(coalesce((s#>>array['dist', v_pid])::bigint, 0) + d::bigint), true);
    v_u := private.geo_unit(s, v_pid);
    upts := jsonb_set(upts, array[v_u], to_jsonb(greatest(coalesce((upts->>v_u)::int, 0), pts)), true);   -- Team zählt mit dem besten Tipp
  end loop;
  foreach v_u in array au loop best := greatest(best, coalesce((upts->>v_u)::int, 0)); end loop;
  -- Individuelle Multiplikatoren: Schaden richtet sich nach dem eigenen Multiplikator des Rundensiegers
  if indiv then
    mult := 1;
    foreach v_u in array au loop
      if best > 0 and coalesce((upts->>v_u)::int, 0) = best then mult := greatest(mult, coalesce((s#>>array['umult', v_u])::numeric, 1)); end if;
    end loop;
  end if;
  foreach v_u in array au loop
    up := coalesce((upts->>v_u)::int, 0);
    s := jsonb_set(s, array['uscore', v_u], to_jsonb(coalesce((s#>>array['uscore', v_u])::int, 0) + up), true);
    if duel then
      dmg := pg_catalog.round((best - up) * mult)::int;
      hp_old := coalesce((s#>>array['hp', v_u])::int, 0);
      hp_new := greatest(0, hp_old - dmg);
      s := jsonb_set(s, array['hp', v_u], to_jsonb(hp_new), true);
      unitsj := unitsj || jsonb_build_object(v_u, jsonb_build_object('pts', up, 'dmg', dmg, 'hp0', hp_old, 'hp', hp_new, 'best', up = best and best > 0));
      if hp_new = 0 then
        foreach v_pid in array alive loop
          if private.geo_unit(s, v_pid) = v_u then s := jsonb_set(s, array['out', v_pid], 'true'::jsonb, true); end if;
        end loop;
        removed := removed || to_jsonb(v_u);
      end if;
    else
      unitsj := unitsj || jsonb_build_object(v_u, jsonb_build_object('pts', up, 'best', up = best and best > 0));
    end if;
  end loop;
  -- Nur der Gewinner der Runde (bei Gleichstand alle Besten) erhöht seinen eigenen Multiplikator
  if indiv and best > 0 then
    foreach v_u in array au loop
      if coalesce((upts->>v_u)::int, 0) = best then
        s := jsonb_set(s, array['umult', v_u], to_jsonb(coalesce((s#>>array['umult', v_u])::numeric, 1) + step), true);
      end if;
    end loop;
  end if;
  if indiv then
    foreach v_u in array au loop
      unitsj := jsonb_set(unitsj, array[v_u, 'um'], to_jsonb(coalesce((s#>>array['umult', v_u])::numeric, 1)), true);
    end loop;
  end if;
  s := jsonb_set(s, '{results}', coalesce(s->'results', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
    'n', rn, 'loc', loc.id, 'name', loc.name, 'country', loc.country, 'lat', pl.tlat, 'lng', pl.tlng, 'players', plr,
    'units', unitsj, 'best', best, 'mult', mult, 'ko', removed)));
  return (s - 'pano') || jsonb_build_object('phase', 'reveal', 'deadline', private.geo_ms() + 7000);
end $$;
