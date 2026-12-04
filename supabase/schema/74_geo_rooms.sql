-- =============================================================================
-- GEOGUESSR ONLINE – Lobbys gegen andere (game_rooms mit game = 'geo'), serverseitig autoritativ
-- =============================================================================
-- Gleiches System wie Zeichnen & Raten (62_draw_guess.sql): Raumcode, Host, Einstellungen, Countdown,
-- Kick, Host-Übergabe, Wiedereintritt, Zuschauer (ausgeschiedene Spieler). Ablauf je Runde:
--   round  (Countdown bis startAt, dann Tippen bis deadline oder bis alle aktiven Spieler getippt haben)
--   → reveal (Auflösung aller Tipps, nach 7 s geht es automatisch weiter) → nächste Runde … → final.
--
-- Vertraulichkeit/Autorität:
--   • Der Plan (Orte, Panorama, Zielkoordinate) liegt nur in private.geo_room_plan. Im Raumzustand steht nur
--     die Panorama-ID der laufenden Runde; Ort, Land und Koordinate kommen erst mit der Auflösung.
--   • Tipps liegen bis zur Auflösung nur in private.geo_room_guesses – niemand sieht die Tipps der anderen.
--   • Entfernung und Punkte rechnet der Server (private.geo_distance_m / geo_points aus 73_geoguessr.sql).
--   • Zeitgesteuerte Übergänge führt geo_room_sync aus (jeder Client ruft es regelmäßig auf, idempotent).
--   • Ein Trigger sperrt Geo-Räume für die generischen RPCs (game_room_set_state/-join/-create).
--   • Der Host prüft die Street-View-Abdeckung im Browser (Server kennt keinen Google-Zugang) und übergibt
--     den Plan an geo_room_start; die Kandidaten wählt der Server (geo_room_candidates, 12 verschiedene Länder).
--
-- Modi (wie bei GeoGuessr-Duellen):
--   • Punkte: feste Rundenzahl, Summe der Rundenpunkte entscheidet.
--   • Duell (Leben/HP): jede Seite startet mit 3.000/6.000/10.000 Leben. Nach jeder Runde verlieren alle, die nicht
--     den besten Tipp hatten, Leben = (bester Rundenwert − eigener Wert) × Multiplikator. Der Multiplikator steigt
--     alle zwei Runden um 0,5 (Runde 1–2 ×1, 3–4 ×1,5, 5–6 ×2 …). Bei 0 Leben scheidet die Seite aus; es gewinnt die
--     letzte Seite, nach der Maximalzahl Runden die mit den meisten Leben.
--   • Teams (optional, 2 Teams Rot/Blau): Ein Team zählt mit dem besten Tipp seiner Mitglieder und teilt sich die Leben.
--   • Eile-Timer (optional): Nach dem ersten Tipp bleiben den anderen höchstens rushSec Sekunden (5–120).
--   • Einstellungen wie GeoGuessr: Bewegung (move/nomove/nmpz), Leben 1.000–50.000, Rundenzeit, Zeit nach dem ersten Tipp,
--     Schadensmultiplikator (off/slow/fast/rapid), individuelle Multiplikatoren (nur der Rundensieger erhöht seinen eigenen)
--     und Rundenlimit; im Duell 0 = unbegrenzt (bis eine Seite 0 Leben hat, Plan wird per geo_room_extend nachgelegt, max. 50).
--   • Karte: Welt oder Europäische Union (settings.region). Kandidaten meiden, was die Spieler im Raum zuletzt
--     gesehen haben (private.geo_seen) und was im Raum schon geplant war (private.geo_room_used, auch bei Revanchen).
-- Keine Bestenlisten-Wertung (nur Freundesrunden).
--
-- Setzt 62_draw_guess.sql (private.draw_int/draw_bool), 63_room_codes.sql und 73_geoguessr.sql voraus.
-- Idempotent: mehrfach ausführbar.
-- =============================================================================

create schema if not exists private;

alter table public.game_rooms drop constraint if exists game_rooms_game_check;
alter table public.game_rooms add constraint game_rooms_game_check
  check (game in ('connect4','estimation','party-spy','party-fake','spioniro','draw','stille-post','geo'));

-- ── Tabellen (kein Zugriff von außen) ─────────────────────────────────────────
create table if not exists private.geo_room_plan (
  room_id     uuid not null references public.game_rooms(id) on delete cascade,
  round_no    integer not null,
  location_id integer not null,
  pano        text not null,
  tlat        double precision not null,
  tlng        double precision not null,
  primary key (room_id, round_no)
);
create table if not exists private.geo_room_guesses (
  room_id   uuid not null references public.game_rooms(id) on delete cascade,
  round_no  integer not null,
  player_id text not null,
  lat       double precision not null,
  lng       double precision not null,
  at        timestamptz not null default now(),
  primary key (room_id, round_no, player_id)
);
revoke all on private.geo_room_plan, private.geo_room_guesses from public, anon, authenticated;
-- Schon einmal geplante Orte eines Raums (privat: die IDs würden den Ort verraten)
create table if not exists private.geo_room_used (
  room_id     uuid not null references public.game_rooms(id) on delete cascade,
  location_id integer not null,
  primary key (room_id, location_id)
);
revoke all on private.geo_room_used from public, anon, authenticated;

-- ── Schutz-Trigger: Geo-Räume nur über geo_room_*-RPCs ────────────────────────
create or replace function private.geo_guard_room() returns trigger language plpgsql set search_path='' as $$
begin
  if ((tg_op = 'INSERT' and new.game = 'geo') or (tg_op = 'UPDATE' and old.game = 'geo'))
     and coalesce(pg_catalog.current_setting('spioniro.geo_rpc', true), '') <> '1' then
    raise exception 'GeoGuessr-Räume nur über geo_room_*-RPCs';
  end if;
  return new;
end $$;
drop trigger if exists geo_guard_room on public.game_rooms;
create trigger geo_guard_room before insert or update on public.game_rooms
  for each row execute function private.geo_guard_room();

create or replace function private.geo_guard_member() returns trigger language plpgsql set search_path='' as $$
begin
  if coalesce(pg_catalog.current_setting('spioniro.geo_rpc', true), '') <> '1'
     and exists (select 1 from public.game_rooms r where r.id = new.room_id and r.game = 'geo') then
    raise exception 'Beitritt nur über geo_room_join';
  end if;
  return new;
end $$;
drop trigger if exists geo_guard_member on public.game_room_members;
create trigger geo_guard_member before insert on public.game_room_members
  for each row execute function private.geo_guard_member();

-- ── Hilfsfunktionen ───────────────────────────────────────────────────────────
create or replace function private.geo_ms() returns bigint language sql volatile set search_path='' as $$
  select (extract(epoch from pg_catalog.clock_timestamp()) * 1000)::bigint $$;

create or replace function private.geo_settings(p_in jsonb, p_old jsonb default '{}'::jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare t int; hp int; o jsonb := coalesce(p_old, '{}'::jsonb); i jsonb := coalesce(p_in, '{}'::jsonb);
  m text; tm int; rd int; mm text; rs int; mu text; rg text;
begin
  -- Karte: world oder eu (nur Europäische Union)
  rg := coalesce(nullif(i->>'region', ''), o->>'region', 'world');
  if rg not in ('world', 'eu') then rg := coalesce(nullif(o->>'region', ''), 'world'); end if;
  if rg not in ('world', 'eu') then rg := 'world'; end if;
  -- Standard (ab 15.11.2026): Duell, unbegrenzte Runden, keine Rundenzeit (Eile-Timer nach dem ersten Tipp bleibt)
  m := coalesce(nullif(i->>'mode', ''), o->>'mode', 'duel');
  if m not in ('points', 'duel') then m := coalesce(nullif(o->>'mode', ''), 'duel'); end if;
  if m not in ('points', 'duel') then m := 'duel'; end if;
  t := private.draw_int(i->'time', private.draw_int(o->'time', case when m = 'duel' then 0 else 60 end));
  if t <> 0 and t not between 10 and 600 then t := private.draw_int(o->'time', 60); end if;
  if t <> 0 and t not between 10 and 600 then t := 60; end if;
  hp := private.draw_int(i->'hp', private.draw_int(o->'hp', 6000));
  if hp not between 1000 and 50000 then hp := private.draw_int(o->'hp', 6000); end if;
  if hp not between 1000 and 50000 then hp := 6000; end if;
  tm := private.draw_int(i->'teams', private.draw_int(o->'teams', 0));
  if tm not in (0, 2) then tm := private.draw_int(o->'teams', 0); end if;
  if tm not in (0, 2) then tm := 0; end if;
  -- Runden: 3–10; 0 = unbegrenzt (nur im Duell: gespielt wird, bis eine Seite 0 Leben hat)
  rd := private.draw_int(i->'rounds', private.draw_int(o->'rounds', case when m = 'duel' then 0 else 5 end));
  if rd = 0 and m = 'duel' then rd := 0; else rd := greatest(3, least(10, case when rd = 0 then 5 else rd end)); end if;
  -- Bewegung wie bei GeoGuessr: move (Bewegen, Drehen, Zoomen), nomove (nur Drehen und Zoomen), nmpz (alles gesperrt)
  mm := nullif(i->>'mm', '');
  if mm not in ('move', 'nomove', 'nmpz') then mm := null; end if;
  mm := coalesce(mm,
    case when i ? 'move' then (case when private.draw_bool(i->'move', true) then 'move' else 'nomove' end) end,
    nullif(o->>'mm', ''),
    case when o ? 'move' then (case when private.draw_bool(o->'move', true) then 'move' else 'nomove' end) end, 'move');
  if mm not in ('move', 'nomove', 'nmpz') then mm := 'move'; end if;
  -- Zeit nach dem ersten Tipp in Sekunden (0 = aus)
  rs := case
    when i ? 'rushSec' then private.draw_int(i->'rushSec', 15)
    when i ? 'rush' then (case when private.draw_bool(i->'rush', true) then coalesce(nullif(private.draw_int(o->'rushSec', 15), 0), 15) else 0 end)
    when o ? 'rushSec' then private.draw_int(o->'rushSec', 15)
    when o ? 'rush' then (case when private.draw_bool(o->'rush', true) then 15 else 0 end)
    else 15 end;
  if rs <> 0 and rs not between 5 and 120 then rs := 15; end if;
  -- Schadensmultiplikator: off ×1 fest, slow +0,5 alle 2 Runden, fast +0,5 je Runde, rapid +1 je Runde
  mu := coalesce(nullif(i->>'multMode', ''), o->>'multMode', 'slow');
  if mu not in ('off', 'slow', 'fast', 'rapid') then mu := coalesce(nullif(o->>'multMode', ''), 'slow'); end if;
  if mu not in ('off', 'slow', 'fast', 'rapid') then mu := 'slow'; end if;
  return jsonb_build_object(
    'region', rg, 'rounds', rd, 'time', t,
    'move', mm = 'move', 'mm', mm,
    'mode', m, 'hp', hp, 'teams', tm,
    'rush', rs > 0, 'rushSec', rs,
    'multMode', mu, 'indiv', private.draw_bool(i->'indiv', private.draw_bool(o->'indiv', false)));
end $$;

-- Mitglied prüfen, Raum sperren, Heartbeat. Setzt das RPC-Flag für die Schutz-Trigger.
create or replace function private.geo_member(p_room uuid, p_player text, p_token uuid) returns public.game_rooms
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  select * into r from public.game_rooms where id = p_room and game = 'geo' for update;
  if r.id is null then raise exception 'Raum nicht gefunden.'; end if;
  if p_token is null or not exists (select 1 from public.game_room_members m
      where m.room_id = p_room and m.player_id = p_player and m.member_token = p_token) then
    raise exception 'Kein Zugriff auf diesen Raum.';
  end if;
  perform pg_catalog.set_config('spioniro.geo_rpc', '1', true);
  update public.game_room_members set last_seen = pg_catalog.now() where room_id = p_room and player_id = p_player;
  return r;
end $$;

create or replace function private.geo_write(p_room uuid, p_state jsonb) returns int
language sql security definer set search_path='' as $$
  update public.game_rooms set state = p_state, version = version + 1, updated_at = pg_catalog.now()
  where id = p_room returning version $$;

create or replace function private.geo_is_active(p_room uuid, p_player text, p_secs int default 30) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (select 1 from public.game_room_members m where m.room_id = p_room and m.player_id = p_player
    and m.last_seen > pg_catalog.now() - pg_catalog.make_interval(secs => p_secs)) $$;

create or replace function private.geo_active(p_room uuid, p_secs int default 30) returns text[]
language sql stable security definer set search_path='' as $$
  select coalesce(array_agg(m.player_id order by m.joined_at, m.player_id), '{}') from public.game_room_members m
  where m.room_id = p_room and m.last_seen > pg_catalog.now() - pg_catalog.make_interval(secs => p_secs) $$;

-- Mitspieler der laufenden Partie, die noch nicht ausgeschieden sind (Reihenfolge wie beim Start)
create or replace function private.geo_alive(s jsonb) returns text[]
language sql immutable set search_path='' as $$
  select coalesce(array_agg(t.p #>> '{}' order by t.ord), '{}')
  from jsonb_array_elements(coalesce(s->'players', '[]'::jsonb)) with ordinality as t(p, ord)
  where not (coalesce(s->'out', '{}'::jsonb) ? (t.p #>> '{}')) $$;

-- „Seite“ eines Spielers: bei Teams 'T0'/'T1', sonst die Spieler-ID
create or replace function private.geo_unit(s jsonb, p_player text) returns text
language sql immutable set search_path='' as $$
  select case when coalesce((s#>>'{settings,teams}')::int, 0) = 2 then 'T' || coalesce(s#>>array['teams', p_player], '0') else p_player end $$;

-- Seiten, die noch mindestens einen Spieler im Spiel haben
create or replace function private.geo_alive_units(s jsonb) returns text[]
language sql immutable set search_path='' as $$
  select coalesce(array_agg(distinct private.geo_unit(s, p)), '{}') from unnest(private.geo_alive(s)) p $$;

-- Schadensmultiplikator je Runde (wie GeoGuessr-Duelle): 1, 1, 1,5, 1,5, 2, 2, 2,5 …
drop function if exists private.geo_mult(int);
create or replace function private.geo_mult(p_round int, p_mode text default 'slow') returns numeric
language sql immutable set search_path='' as $$
  select case coalesce(p_mode, 'slow')
    when 'off' then 1::numeric
    when 'fast' then 1 + 0.5 * (greatest(p_round, 1) - 1)
    when 'rapid' then 1 + 1.0 * (greatest(p_round, 1) - 1)
    else 1 + 0.5 * ((greatest(p_round, 1) - 1) / 2) end $$;
-- Zuwachs des eigenen Multiplikators je gewonnener Runde (individuelle Multiplikatoren)
create or replace function private.geo_mult_step(p_mode text) returns numeric
language sql immutable set search_path='' as $$
  select case coalesce(p_mode, 'slow') when 'off' then 0::numeric when 'rapid' then 1::numeric else 0.5 end $$;

-- Teamzuordnung: Mitglieder ohne gültiges Team kommen ins kleinere Team
create or replace function private.geo_fill_teams(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare tm jsonb := coalesce(s->'teams', '{}'::jsonb); v_p text; n0 int := 0; n1 int := 0; tv text;
begin
  for v_p in select m.player_id from public.game_room_members m where m.room_id = p_room order by m.joined_at, m.player_id loop
    tv := tm->>v_p;
    if tv = '0' then n0 := n0 + 1; elsif tv = '1' then n1 := n1 + 1; end if;
  end loop;
  for v_p in select m.player_id from public.game_room_members m where m.room_id = p_room order by m.joined_at, m.player_id loop
    if coalesce(tm->>v_p, '') not in ('0', '1') then
      if n0 <= n1 then tm := tm || jsonb_build_object(v_p, 0); n0 := n0 + 1; else tm := tm || jsonb_build_object(v_p, 1); n1 := n1 + 1; end if;
    end if;
  end loop;
  return jsonb_set(s, '{teams}', tm);
end $$;

create or replace function private.geo_sync_scores(p_room uuid, s jsonb) returns void
language sql security definer set search_path='' as $$
  update public.game_room_members m set score = coalesce((s#>>array['scores', m.player_id])::int, 0)
  where m.room_id = p_room and m.score is distinct from coalesce((s#>>array['scores', m.player_id])::int, 0) $$;

create or replace function private.geo_fix_host(p_room uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; next_host text;
begin
  select * into r from public.game_rooms where id = p_room;
  if r.id is null or private.geo_is_active(p_room, r.host_player_id, 30) then return; end if;
  select m.player_id into next_host from public.game_room_members m where m.room_id = p_room
    order by (m.last_seen > pg_catalog.now() - interval '30 seconds') desc, m.joined_at, m.player_id limit 1;
  if next_host is null or next_host = r.host_player_id then return; end if;
  update public.game_room_members set is_host = (player_id = next_host) where room_id = p_room;
  update public.game_rooms set host_player_id = next_host, version = version + 1, updated_at = pg_catalog.now() where id = p_room;
end $$;

create or replace function private.geo_need_host(r public.game_rooms, p_player text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if r.host_player_id <> p_player then raise exception 'Nur der Host kann das.'; end if;
end $$;

-- Runde n beginnen: Countdown (p_lead_ms), danach Tippzeit. Der Raumzustand enthält nur die Panorama-ID.
create or replace function private.geo_start_round(p_room uuid, s jsonb, p_n int, p_lead_ms int) returns jsonb
language plpgsql security definer set search_path='' as $$
declare pl private.geo_room_plan; now_ms bigint := private.geo_ms(); t int := coalesce((s#>>'{settings,time}')::int, 0); st bigint;
begin
  select * into pl from private.geo_room_plan where room_id = p_room and round_no = p_n;
  if pl.room_id is null then raise exception 'Plan unvollständig.'; end if;
  -- Ort für alle im Raum als gesehen merken
  insert into private.geo_seen(player_key, location_id, at)
    select m.player_id, pl.location_id, pg_catalog.now() from public.game_room_members m where m.room_id = p_room
    on conflict (player_key, location_id) do update set at = excluded.at;
  st := now_ms + p_lead_ms;
  return s || jsonb_build_object('phase', 'round', 'round', p_n, 'pano', pl.pano, 'guessed', '{}'::jsonb, 'rush', false,
    'mult', private.geo_mult(p_n, s#>>'{settings,multMode}'),
    'phaseStart', now_ms, 'startAt', st, 'deadline', case when t > 0 then st + t * 1000 else 0 end);
end $$;

-- Runde auswerten: Entfernungen und Punkte, Leben, Auflösung (ab jetzt sind Ort und Tipps öffentlich)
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

create or replace function private.geo_over(s jsonb) returns boolean
language sql immutable set search_path='' as $$
  select (coalesce((s->>'total')::int, 0) > 0 and (s->>'round')::int >= (s->>'total')::int)
      or (s->>'round')::int >= coalesce((s->>'planned')::int, (s->>'total')::int, (s#>>'{settings,rounds}')::int)
      or coalesce(array_length(private.geo_alive_units(s), 1), 0) <= 1 $$;

-- Nach der Auflösung: Endstand oder nächste Runde (Countdown 3 s)
create or replace function private.geo_after_reveal(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if private.geo_over(s) then return s || jsonb_build_object('phase', 'final', 'deadline', 0); end if;
  return private.geo_start_round(p_room, s, (s->>'round')::int + 1, 3000);
end $$;

-- Plan-Einträge [{id, pano, lat, lng}] als Runden p_first … einfügen (Ort aus dem Pool, kein Ort doppelt;
-- Koordinate vom Host zählt nur, wenn ≤ 42 km vom Pool-Ort entfernt: Zufallspunkt 1–35 km + Suchradius 6 km)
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
    insert into private.geo_room_used(room_id, location_id) values (p_room, loc.id) on conflict do nothing;
  end loop;
  return n;
end $$;

-- Zeitgesteuerte Übergänge (idempotent, unter Zeilensperre aufgerufen)
create or replace function private.geo_advance(p_room uuid, s jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare now_ms bigint; ph text; guard int := 0; pend int; act int; dl bigint;
begin
  loop
    guard := guard + 1; exit when guard > 6;
    ph := s->>'phase'; now_ms := private.geo_ms();
    if ph = 'round' then
      dl := coalesce((s->>'deadline')::bigint, 0);
      if dl > 0 and now_ms >= dl then s := private.geo_resolve(p_room, s); continue; end if;
      if now_ms >= (s->>'startAt')::bigint then
        select count(*) filter (where not (coalesce(s->'guessed', '{}'::jsonb) ? m.player_id)), count(*) into pend, act
          from public.game_room_members m
          where m.room_id = p_room and m.player_id = any(private.geo_alive(s))
            and m.last_seen > pg_catalog.now() - interval '30 seconds';
        if act > 0 and pend = 0 then s := private.geo_resolve(p_room, s); continue; end if;
      end if;
      exit;
    elsif ph = 'reveal' then
      if now_ms >= (s->>'deadline')::bigint then s := private.geo_after_reveal(p_room, s); continue; end if;
      exit;
    else
      exit;
    end if;
  end loop;
  return s;
end $$;

-- ── Öffentliche RPCs ──────────────────────────────────────────────────────────
create or replace function public.geo_room_create(p_player_id text, p_player_name text, p_avatar text, p_member_token uuid, p_settings jsonb default '{}'::jsonb)
returns table(room_id uuid, room_code text)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare rid uuid; v_code text; tries int := 0; v_name text := left(coalesce(nullif(trim(p_player_name), ''), 'Host'), 24);
begin
  if p_member_token is null or char_length(trim(coalesce(p_player_id, ''))) not between 1 and 80 then raise exception 'Ungültige Spielerdaten'; end if;
  perform pg_catalog.set_config('spioniro.geo_rpc', '1', true);
  delete from private.geo_seen where at < pg_catalog.now() - interval '120 days';
  delete from public.game_rooms g where g.game = 'geo' and g.updated_at < pg_catalog.now() - interval '6 hours'
    and not exists (select 1 from public.game_room_members m where m.room_id = g.id and m.last_seen > pg_catalog.now() - interval '10 minutes');
  loop
    tries := tries + 1; v_code := public.game_room_code();
    begin
      insert into public.game_rooms(code, game, host_player_id, max_players, state)
      values (v_code, 'geo', p_player_id, 8, jsonb_build_object('v', 1, 'phase', 'lobby', 'round', 0, 'total', 0,
        'settings', private.geo_settings(p_settings),
        'profiles', jsonb_build_object(p_player_id, jsonb_build_object('n', v_name, 'a', left(coalesce(p_avatar, ''), 80))),
        'scores', '{}'::jsonb, 'dist', '{}'::jsonb, 'uscore', '{}'::jsonb, 'hp', '{}'::jsonb, 'units', '[]'::jsonb, 'teams', '{}'::jsonb, 'mult', 1, 'rush', false,
        'out', '{}'::jsonb, 'guessed', '{}'::jsonb,
        'results', '[]'::jsonb, 'players', '[]'::jsonb, 'spectators', '[]'::jsonb, 'kicked', '[]'::jsonb))
      returning id into rid;
      exit;
    exception when unique_violation then if tries > 12 then raise; end if;
    end;
  end loop;
  insert into public.game_room_members(room_id, player_id, player_name, is_host, member_token)
  values (rid, p_player_id, v_name, true, p_member_token);
  return query select rid, v_code;
end $$;

-- status: 'player' | 'spectator'. Neue Spieler nur in Lobby/Endstand; während der Partie nur Wiedereinstieg.
create or replace function public.geo_room_join(p_code text, p_player_id text, p_player_name text, p_avatar text, p_member_token uuid)
returns table(room_id uuid, room_code text, status text)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare r public.game_rooms; m public.game_room_members; n int; v_name text; s jsonb; ph text;
begin
  if p_member_token is null or char_length(trim(coalesce(p_player_id, ''))) not between 1 and 80 then raise exception 'Ungültige Spielerdaten'; end if;
  v_name := left(coalesce(nullif(trim(p_player_name), ''), 'Gast'), 24);
  select * into r from public.game_rooms where code = upper(trim(p_code)) and game = 'geo' for update;
  if r.id is null then raise exception 'Kein Raum mit diesem Code gefunden.'; end if;
  perform pg_catalog.set_config('spioniro.geo_rpc', '1', true);
  s := r.state; ph := coalesce(s->>'phase', 'lobby');
  if coalesce(s->'kicked', '[]'::jsonb) ? p_player_id then raise exception 'Der Host hat dich aus diesem Raum entfernt.'; end if;
  select * into m from public.game_room_members gm where gm.room_id = r.id and gm.player_id = p_player_id;
  if m.room_id is not null then
    if m.member_token <> p_member_token then
      if p_player_id like 'u:%' or p_player_id like 'account:%' then
        raise exception 'Bitte tritt mit deinem angemeldeten Konto erneut bei.';
      end if;
      if m.last_seen > pg_catalog.now() - interval '30 seconds' then
        raise exception 'Du bist mit diesem Konto schon im Raum (anderes Gerät oder Tab).';
      end if;
      update public.game_room_members gm set member_token = p_member_token where gm.room_id = r.id and gm.player_id = p_player_id;
    end if;
    update public.game_room_members gm set player_name = v_name, last_seen = pg_catalog.now() where gm.room_id = r.id and gm.player_id = p_player_id;
  else
    if ph not in ('lobby', 'final') then raise exception 'Die Partie läuft gerade – beitreten kannst du, sobald sie vorbei ist.'; end if;
    select count(*) into n from public.game_room_members gm where gm.room_id = r.id;
    if n >= r.max_players then raise exception 'Der Raum ist voll (max. 8 Spieler).'; end if;
    insert into public.game_room_members(room_id, player_id, player_name, member_token) values (r.id, p_player_id, v_name, p_member_token);
  end if;
  s := jsonb_set(s, array['profiles', p_player_id], jsonb_build_object('n', v_name, 'a', left(coalesce(p_avatar, ''), 80)), true);
  if ph in ('lobby', 'final') then s := private.geo_fill_teams(r.id, s); end if;
  perform private.geo_write(r.id, s);
  return query select r.id, r.code,
    case when ph in ('lobby', 'final') or coalesce(s->'players', '[]'::jsonb) ? p_player_id then 'player' else 'spectator' end;
end $$;

-- Heartbeat + zeitgesteuerte Übergänge. Liefert die Serverzeit (Uhrenabgleich).
create or replace function public.geo_room_sync(p_room_id uuid, p_player_id text, p_member_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  s := private.geo_advance(p_room_id, r.state);
  if s is distinct from r.state then perform private.geo_write(p_room_id, s); perform private.geo_sync_scores(p_room_id, s); end if;
  perform private.geo_fix_host(p_room_id);
  return jsonb_build_object('now', private.geo_ms());
end $$;

create or replace function public.geo_room_leave(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  delete from public.game_room_members where room_id = p_room_id and player_id = p_player_id;
  if not exists (select 1 from public.game_room_members where room_id = p_room_id) then
    delete from public.game_rooms where id = p_room_id; return;
  end if;
  s := r.state;
  if s->>'phase' in ('lobby', 'final') then
    s := jsonb_set(s, '{players}', coalesce((select jsonb_agg(v) from jsonb_array_elements(coalesce(s->'players', '[]'::jsonb)) v where v #>> '{}' <> p_player_id), '[]'::jsonb));
  elsif coalesce(s->'players', '[]'::jsonb) ? p_player_id then
    s := jsonb_set(s, array['out', p_player_id], 'true'::jsonb, true);        -- wer geht, zählt nicht mehr mit
  end if;
  s := private.geo_advance(p_room_id, s);
  perform private.geo_write(p_room_id, s);
  if r.host_player_id = p_player_id then
    update public.game_room_members set is_host = false where room_id = p_room_id;
    perform private.geo_fix_host(p_room_id);
  end if;
end $$;

create or replace function public.geo_room_configure(p_room_id uuid, p_player_id text, p_member_token uuid, p_settings jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  perform private.geo_need_host(r, p_player_id);
  if r.state->>'phase' not in ('lobby', 'final') then raise exception 'Einstellungen nur vor dem Spiel.'; end if;
  s := jsonb_set(r.state, '{settings}', private.geo_settings(p_settings, r.state->'settings'));
  if (s#>>'{settings,teams}')::int = 2 then s := private.geo_fill_teams(p_room_id, s); end if;
  perform private.geo_write(p_room_id, s);
end $$;

create or replace function public.geo_room_kick(p_room_id uuid, p_player_id text, p_member_token uuid, p_target text) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  perform private.geo_need_host(r, p_player_id);
  if p_target = p_player_id then raise exception 'Du kannst dich nicht selbst entfernen.'; end if;
  delete from public.game_room_members where room_id = p_room_id and player_id = p_target;
  s := jsonb_set(r.state, '{kicked}', coalesce(r.state->'kicked', '[]'::jsonb) || to_jsonb(p_target));
  if s->>'phase' in ('lobby', 'final') then
    s := jsonb_set(s, '{players}', coalesce((select jsonb_agg(v) from jsonb_array_elements(coalesce(s->'players', '[]'::jsonb)) v where v #>> '{}' <> p_target), '[]'::jsonb));
  elsif coalesce(s->'players', '[]'::jsonb) ? p_target then
    s := jsonb_set(s, array['out', p_target], 'true'::jsonb, true);
  end if;
  s := private.geo_advance(p_room_id, s);
  perform private.geo_write(p_room_id, s);
end $$;

-- Kandidaten für den Plan (nur Host, nur vor dem Spiel): 12 Orte aus verschiedenen Ländern der gewählten Karte
-- (private.geo_pick_plan: nichts, was die Spieler zuletzt gesehen haben oder im Raum schon dran war).
-- Der Host prüft im Browser die Street-View-Abdeckung und übergibt die ersten verfügbaren an geo_room_start.
create or replace function public.geo_room_candidates(p_room_id uuid, p_player_id text, p_member_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; running boolean; v_players text[]; v_region text; v_used integer[]; v_ids integer[];
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  perform private.geo_need_host(r, p_player_id);
  running := r.state->>'phase' in ('round', 'reveal');
  if r.state->>'phase' not in ('lobby', 'final') and not (running and coalesce((r.state#>>'{settings,rounds}')::int, 5) = 0) then
    raise exception 'Die Partie läuft bereits.';
  end if;
  v_region := coalesce(r.state#>>'{settings,region}', 'world');
  v_players := array(select m.player_id from public.game_room_members m where m.room_id = p_room_id);
  v_used := array(select u.location_id from private.geo_room_used u where u.room_id = p_room_id
                  union select pl.location_id from private.geo_room_plan pl where pl.room_id = p_room_id);
  v_ids := private.geo_pick_plan(v_players, v_region, v_used, 12);
  -- Sehr lange Räume: alles schon geplant → nur noch die laufende Partie ausschließen
  if coalesce(array_length(v_ids, 1), 0) < 8 then
    v_ids := private.geo_pick_plan(v_players, v_region,
      case when running then array(select pl.location_id from private.geo_room_plan pl where pl.room_id = p_room_id) else '{}'::integer[] end, 12);
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'lat', x.lat, 'lng', x.lng, 'olat', x.p[1], 'olng', x.p[2],
             'alt', jsonb_build_array(to_jsonb(x.b), to_jsonb(x.c))) order by x.ord)
    from (select l.id, l.lat, l.lng, o.ord,
            private.geo_offset(pg_catalog.gen_random_uuid()::text, l.lat, l.lng, private.geo_max_km(l.country)) as p,
            private.geo_offset(pg_catalog.gen_random_uuid()::text, l.lat, l.lng, private.geo_max_km(l.country) * 0.6) as b,
            private.geo_offset(pg_catalog.gen_random_uuid()::text, l.lat, l.lng, private.geo_max_km(l.country) * 0.3) as c
          from unnest(v_ids) with ordinality as o(id, ord)
          join public.geo_locations l on l.id = o.id) x), '[]'::jsonb);
end $$;

-- Host: Plan einer unbegrenzten Partie nachlegen (max. 8 Orte je Aufruf, insgesamt höchstens 50 Runden)
create or replace function public.geo_room_extend(p_room_id uuid, p_player_id text, p_member_token uuid, p_plan jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; n int; planned int;
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  perform private.geo_need_host(r, p_player_id);
  s := r.state;
  if s->>'phase' not in ('round', 'reveal') or coalesce((s#>>'{settings,rounds}')::int, 5) <> 0 then raise exception 'Keine Verlängerung nötig.'; end if;
  if p_plan is null or jsonb_typeof(p_plan) <> 'array' then raise exception 'Ungültiger Plan.'; end if;
  n := jsonb_array_length(p_plan); planned := coalesce((s->>'planned')::int, 0);
  if n < 1 or n > 8 or planned + n > 50 then raise exception 'Ungültiger Plan.'; end if;
  perform private.geo_plan_add(p_room_id, planned + 1, p_plan);
  perform private.geo_write(p_room_id, s || jsonb_build_object('planned', planned + n));
end $$;

-- Partie starten (aus Lobby oder nach dem Endstand). p_plan = [{id, pano, lat, lng}] – id aus dem Ortspool,
-- pano/lat/lng vom Host geprüft (Koordinate zählt nur, wenn ≤ 1,5 km vom Ort entfernt).
create or replace function public.geo_room_start(p_room_id uuid, p_player_id text, p_member_token uuid, p_plan jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; act text[]; n int; rcfg int; rmax int; zero jsonb; hpj jsonb := '{}'::jsonb; umj jsonb;
  teams boolean; duel boolean; tm jsonb := '{}'::jsonb; v_p text; tv text; n0 int := 0; n1 int := 0; units jsonb; zerou jsonb; hp int; u text;
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  perform private.geo_need_host(r, p_player_id);
  if r.state->>'phase' not in ('lobby', 'final') then raise exception 'Die Partie läuft bereits.'; end if;
  act := private.geo_active(p_room_id, 30);
  if coalesce(array_length(act, 1), 0) < 2 then raise exception 'Mindestens 2 Spieler nötig.'; end if;
  teams := (r.state#>>'{settings,teams}')::int = 2; duel := r.state#>>'{settings,mode}' = 'duel';
  rcfg := coalesce((r.state#>>'{settings,rounds}')::int, 5);
  s := r.state;
  if teams then
    s := private.geo_fill_teams(p_room_id, s);
    foreach v_p in array act loop
      tv := s#>>array['teams', v_p];
      tm := tm || jsonb_build_object(v_p, tv::int);
      if tv = '0' then n0 := n0 + 1; else n1 := n1 + 1; end if;
    end loop;
    if n0 < 1 or n1 < 1 then raise exception 'Jedes Team braucht mindestens einen Spieler.'; end if;
  end if;
  if p_plan is null or jsonb_typeof(p_plan) <> 'array' then raise exception 'Ungültiger Plan.'; end if;
  n := jsonb_array_length(p_plan);
  rmax := case when rcfg = 0 then 10 else rcfg end;
  if n < 3 or n > rmax then raise exception 'Ungültiger Plan.'; end if;
  delete from private.geo_room_plan where room_id = p_room_id;
  delete from private.geo_room_guesses where room_id = p_room_id;
  perform private.geo_plan_add(p_room_id, 1, p_plan);
  select coalesce(jsonb_object_agg(x, 0), '{}'::jsonb) into zero from unnest(act) x;
  units := case when teams then '["T0","T1"]'::jsonb else to_jsonb(act) end;
  select coalesce(jsonb_object_agg(x #>> '{}', 0), '{}'::jsonb) into zerou from jsonb_array_elements(units) x;
  select coalesce(jsonb_object_agg(x #>> '{}', 1), '{}'::jsonb) into umj from jsonb_array_elements(units) x;
  if duel then
    hp := (s#>>'{settings,hp}')::int;
    select coalesce(jsonb_object_agg(x #>> '{}', hp), '{}'::jsonb) into hpj from jsonb_array_elements(units) x;
  end if;
  s := (s - 'pano') || jsonb_build_object('players', to_jsonb(act), 'spectators', '[]'::jsonb, 'scores', zero, 'dist', zero,
    'uscore', zerou, 'hp', hpj, 'units', units, 'teams', case when teams then tm else coalesce(s->'teams', '{}'::jsonb) end,
    'out', '{}'::jsonb, 'guessed', '{}'::jsonb, 'results', '[]'::jsonb, 'total', case when rcfg = 0 then 0 else n end, 'planned', n,
    'umult', umj, 'round', 0, 'rush', false, 'mult', 1);
  s := private.geo_start_round(p_room_id, s, 1, 5000);
  perform private.geo_write(p_room_id, s);
  perform private.geo_sync_scores(p_room_id, s);
end $$;

-- Tipp abgeben (endgültig). Erst ab dem Ende des Countdowns, bis zur Frist (+1,5 s Kulanz).
create or replace function public.geo_room_guess(p_room_id uuid, p_player_id text, p_member_token uuid, p_round int, p_lat double precision, p_lng double precision) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb; now_ms bigint; dl bigint; n int; dl2 bigint; rs int;
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  s := r.state; now_ms := private.geo_ms();
  rs := coalesce((s#>>'{settings,rushSec}')::int, case when coalesce((s#>>'{settings,rush}')::boolean, false) then 15 else 0 end);
  if s->>'phase' <> 'round' or (s->>'round')::int is distinct from p_round then raise exception 'Diese Runde ist schon vorbei.'; end if;
  if not (coalesce(s->'players', '[]'::jsonb) ? p_player_id) or (coalesce(s->'out', '{}'::jsonb) ? p_player_id) then raise exception 'Du schaust in dieser Partie zu.'; end if;
  if now_ms < (s->>'startAt')::bigint - 300 then raise exception 'Die Runde hat noch nicht begonnen.'; end if;
  dl := coalesce((s->>'deadline')::bigint, 0);
  if dl > 0 and now_ms > dl + 1500 then raise exception 'Die Zeit ist abgelaufen.'; end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then raise exception 'Ungültiger Tipp.'; end if;
  insert into private.geo_room_guesses(room_id, round_no, player_id, lat, lng) values (p_room_id, p_round, p_player_id, p_lat, p_lng)
    on conflict (room_id, round_no, player_id) do nothing;
  get diagnostics n = row_count;
  if n > 0 then
    s := jsonb_set(s, array['guessed', p_player_id], 'true'::jsonb, true);
    -- Eile-Timer: nach dem ersten Tipp bleiben den anderen höchstens rushSec Sekunden (nur bei mindestens zwei Seiten)
    if rs > 0 and not coalesce((s->>'rush')::boolean, false)
       and coalesce(array_length(private.geo_alive_units(s), 1), 0) >= 2 then
      dl2 := now_ms + rs * 1000;
      if dl = 0 or dl2 < dl then s := s || jsonb_build_object('deadline', dl2); end if;
      s := s || jsonb_build_object('rush', true, 'rushAt', now_ms);
    end if;
  end if;
  s := private.geo_advance(p_room_id, s);
  if s is distinct from r.state then perform private.geo_write(p_room_id, s); perform private.geo_sync_scores(p_room_id, s); end if;
  return jsonb_build_object('status', 'ok', 'repeat', n = 0);
end $$;

-- Host: Auflösung überspringen (nächste Runde bzw. Endstand)
create or replace function public.geo_room_next(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  perform private.geo_need_host(r, p_player_id);
  if r.state->>'phase' <> 'reveal' then return; end if;
  s := private.geo_after_reveal(p_room_id, r.state);
  perform private.geo_write(p_room_id, s);
end $$;

-- Zurück in die Lobby (nach dem Endstand), z. B. um Einstellungen zu ändern
create or replace function public.geo_room_to_lobby(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms;
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  perform private.geo_need_host(r, p_player_id);
  if r.state->>'phase' <> 'final' then return; end if;
  perform private.geo_write(p_room_id, (r.state - 'pano') || jsonb_build_object('phase', 'lobby', 'round', 0, 'guessed', '{}'::jsonb));
end $$;

-- Team wechseln (nur Lobby/Endstand): man selbst, der Host auch andere
create or replace function public.geo_room_team(p_room_id uuid, p_player_id text, p_member_token uuid, p_team int, p_target text default null) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; v_t text := coalesce(nullif(p_target, ''), p_player_id);
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  if r.state->>'phase' not in ('lobby', 'final') then raise exception 'Teams ändern geht nur vor dem Spiel.'; end if;
  if v_t <> p_player_id then perform private.geo_need_host(r, p_player_id); end if;
  if p_team not in (0, 1) then raise exception 'Ungültiges Team.'; end if;
  if not exists (select 1 from public.game_room_members m where m.room_id = p_room_id and m.player_id = v_t) then raise exception 'Spieler nicht im Raum.'; end if;
  perform private.geo_write(p_room_id, jsonb_set(r.state, array['teams', v_t], to_jsonb(p_team), true));
end $$;

-- Host: Teams zufällig und ausgeglichen verteilen
create or replace function public.geo_room_shuffle(p_room_id uuid, p_player_id text, p_member_token uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; tm jsonb := '{}'::jsonb; v_p text; k int := 0; flip int := floor(random() * 2)::int;
begin
  r := private.geo_member(p_room_id, p_player_id, p_member_token);
  perform private.geo_need_host(r, p_player_id);
  if r.state->>'phase' not in ('lobby', 'final') then raise exception 'Teams mischen geht nur vor dem Spiel.'; end if;
  for v_p in select m.player_id from public.game_room_members m where m.room_id = p_room_id order by pg_catalog.random() loop
    tm := tm || jsonb_build_object(v_p, (k + flip) % 2); k := k + 1;
  end loop;
  perform private.geo_write(p_room_id, jsonb_set(r.state, '{teams}', tm));
end $$;

-- ── Rechte ────────────────────────────────────────────────────────────────────
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'private' and p.proname like 'geo_%' loop
    execute 'revoke execute on function ' || f.sig || ' from public, anon, authenticated';
  end loop;
end $$;
revoke all on function public.geo_room_create(text, text, text, uuid, jsonb) from public;
revoke all on function public.geo_room_join(text, text, text, text, uuid) from public;
revoke all on function public.geo_room_sync(uuid, text, uuid) from public;
revoke all on function public.geo_room_leave(uuid, text, uuid) from public;
revoke all on function public.geo_room_configure(uuid, text, uuid, jsonb) from public;
revoke all on function public.geo_room_kick(uuid, text, uuid, text) from public;
revoke all on function public.geo_room_candidates(uuid, text, uuid) from public;
revoke all on function public.geo_room_start(uuid, text, uuid, jsonb) from public;
revoke all on function public.geo_room_extend(uuid, text, uuid, jsonb) from public;
revoke all on function public.geo_room_guess(uuid, text, uuid, int, double precision, double precision) from public;
revoke all on function public.geo_room_next(uuid, text, uuid) from public;
revoke all on function public.geo_room_to_lobby(uuid, text, uuid) from public;
revoke all on function public.geo_room_team(uuid, text, uuid, int, text) from public;
revoke all on function public.geo_room_shuffle(uuid, text, uuid) from public;
grant execute on function public.geo_room_create(text, text, text, uuid, jsonb) to anon, authenticated;
grant execute on function public.geo_room_join(text, text, text, text, uuid) to anon, authenticated;
grant execute on function public.geo_room_sync(uuid, text, uuid) to anon, authenticated;
grant execute on function public.geo_room_leave(uuid, text, uuid) to anon, authenticated;
grant execute on function public.geo_room_configure(uuid, text, uuid, jsonb) to anon, authenticated;
grant execute on function public.geo_room_kick(uuid, text, uuid, text) to anon, authenticated;
grant execute on function public.geo_room_candidates(uuid, text, uuid) to anon, authenticated;
grant execute on function public.geo_room_start(uuid, text, uuid, jsonb) to anon, authenticated;
grant execute on function public.geo_room_extend(uuid, text, uuid, jsonb) to anon, authenticated;
grant execute on function public.geo_room_guess(uuid, text, uuid, int, double precision, double precision) to anon, authenticated;
grant execute on function public.geo_room_next(uuid, text, uuid) to anon, authenticated;
grant execute on function public.geo_room_to_lobby(uuid, text, uuid) to anon, authenticated;
grant execute on function public.geo_room_team(uuid, text, uuid, int, text) to anon, authenticated;
grant execute on function public.geo_room_shuffle(uuid, text, uuid) to anon, authenticated;

notify pgrst, 'reload schema';
