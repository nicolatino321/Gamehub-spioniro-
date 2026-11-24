-- =============================================================================
-- 85_sicherheit — Schreibzugriffe auf alte Multiplayer-Tabellen nur noch per RPC
-- =============================================================================
-- SEC-003 (Sicherheitsprüfung 24.11.2026, docs/SEO_UND_SICHERHEIT.md):
-- uno_rooms, uno_room_members, race_lobbies, race_positions, chess_rooms und
-- suika_scores hatten Policies „for all … using (true)“. Mit dem öffentlichen
-- Anon-Key konnte jeder ALLE Räume mit einer einzigen Anfrage ändern oder löschen
-- (z. B. DELETE ohne Filter) oder beliebig große Daten ablegen.
--
-- Jetzt:
--   • Lesen bleibt erlaubt (Polling + Realtime brauchen eine SELECT-Policy;
--     Policies stehen in 00_core.sql bzw. 10_chess.sql).
--   • Schreiben nur über die RPCs unten: immer genau EIN Raum (Code nötig),
--     Form und Größe werden geprüft, Positionen nur für Mitglieder der Lobby.
--   • lobbies, lobby_members, poker_rooms nutzt kein Client mehr → kein Zugriff.
--
-- Bewusstes Restrisiko (siehe Doku): UNO und Turbo Rush bleiben clientseitig
-- autoritativ. Wer einen Raumcode kennt, kann den Zustand dieses einen Raums
-- weiterhin verändern. Die serverseitige Variante (Tokens wie bei Billard/Draw)
-- ist als Folgeaufgabe notiert.
--
-- Idempotent, einzeln ausführbar. Aufrufer: games/uno/index.html,
-- games/turborush/multiplayer.js.
-- =============================================================================

-- ── 1) Alte offene Policies entfernen (Bestands-Datenbanken) ─────────────────
drop policy if exists "lobbies all"          on public.lobbies;
drop policy if exists "lobby_members all"    on public.lobby_members;
drop policy if exists "poker_rooms all"      on public.poker_rooms;
drop policy if exists "uno_rooms all"        on public.uno_rooms;
drop policy if exists "uno_room_members all" on public.uno_room_members;
drop policy if exists "race_lobbies all"     on public.race_lobbies;
drop policy if exists "race_positions all"   on public.race_positions;
drop policy if exists "chess_rooms all"      on public.chess_rooms;
drop policy if exists "suika_scores anon insert" on public.suika_scores;

-- Lese-Policies (falls 00_core/10_chess auf dieser DB noch in alter Fassung liefen)
do $$ begin
  create policy "uno_rooms read" on public.uno_rooms for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "uno_room_members read" on public.uno_room_members for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "race_lobbies read" on public.race_lobbies for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "race_positions read" on public.race_positions for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "chess_rooms read" on public.chess_rooms for select to anon, authenticated using (true);
exception when duplicate_object then null; end $$;

revoke insert, update, delete, truncate on public.suika_scores, public.lobbies, public.lobby_members,
  public.uno_rooms, public.uno_room_members, public.race_lobbies, public.race_positions,
  public.poker_rooms, public.chess_rooms from anon, authenticated;
revoke select on public.lobbies, public.lobby_members, public.poker_rooms from anon, authenticated;

-- ── 2) Gemeinsame Prüfungen ──────────────────────────────────────────────────
create or replace function private.room_code_ok(p_code text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_code ~ '^[A-Z0-9]{4,8}$', false)
$$;

create or replace function private.room_state_ok(p_state jsonb, p_max int) returns boolean
language sql immutable set search_path = '' as $$
  select p_state is not null
     and pg_catalog.jsonb_typeof(p_state) = 'object'
     and pg_catalog.octet_length(p_state::text) <= p_max
$$;

create or replace function private.state_has_player(p_state jsonb, p_player_id text) returns boolean
language sql immutable set search_path = '' as $$
  select pg_catalog.jsonb_typeof(p_state->'players') = 'array'
     and exists (select 1 from pg_catalog.jsonb_array_elements(p_state->'players') e where e->>'id' = p_player_id)
$$;

revoke all on function private.room_code_ok(text) from public;
revoke all on function private.room_state_ok(jsonb, int) from public;
revoke all on function private.state_has_player(jsonb, text) from public;

-- ── 3) UNO (Color Clash) ─────────────────────────────────────────────────────
create or replace function public.uno_room_create(p_code text, p_state jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.room_code_ok(p_code) then raise exception 'Ungültiger Lobby-Code'; end if;
  if not private.room_state_ok(p_state, 262144) then raise exception 'Ungültiger Spielstand'; end if;
  -- insert statt upsert: nie einen bestehenden Raum überschreiben
  insert into public.uno_rooms(code, state, updated_at) values (p_code, p_state, pg_catalog.now());
end $$;

create or replace function public.uno_room_save(p_code text, p_state jsonb)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare v_at timestamptz;
begin
  if not private.room_code_ok(p_code) then raise exception 'Ungültiger Lobby-Code'; end if;
  if not private.room_state_ok(p_state, 262144) then raise exception 'Ungültiger Spielstand'; end if;
  update public.uno_rooms set state = p_state, updated_at = pg_catalog.clock_timestamp()
  where code = p_code returning updated_at into v_at;
  if v_at is null then raise exception 'Lobby nicht gefunden'; end if;
  return v_at;
end $$;

create or replace function public.uno_room_seen(p_code text, p_player_id text, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.room_code_ok(p_code) or coalesce(pg_catalog.length(p_player_id), 0) not between 1 and 80 then return; end if;
  if not exists (select 1 from public.uno_rooms r where r.code = p_code) then return; end if;
  insert into public.uno_room_members(code, player_id, name, last_seen)
  values (p_code, p_player_id, pg_catalog.left(coalesce(p_name, ''), 18), pg_catalog.now())
  on conflict (code, player_id) do update set name = excluded.name, last_seen = excluded.last_seen;
end $$;

-- Ersetzt die alte Archiv-Fassung: Mitglied austragen. Vor dem Start wird der
-- Spieler auch aus der Lobby-Liste entfernt; ein laufendes Spiel bleibt
-- unangetastet (Zugreihenfolge), dort markieren die Clients „getrennt“.
-- Leere Räume werden gelöscht.
create or replace function public.uno_leave_room(p_code text, p_player_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_state jsonb; v_players jsonb;
begin
  if not private.room_code_ok(p_code) then return; end if;
  delete from public.uno_room_members where code = p_code and player_id = p_player_id;
  select state into v_state from public.uno_rooms where code = p_code for update;
  if not found then return; end if;
  if coalesce((v_state->'lobby'->>'started')::boolean, false) then
    if not exists (select 1 from public.uno_room_members m where m.code = p_code) then
      delete from public.uno_rooms where code = p_code;
    end if;
    return;
  end if;
  if pg_catalog.jsonb_typeof(v_state->'players') = 'array' then
    select coalesce(pg_catalog.jsonb_agg(e), '[]'::jsonb) into v_players
    from pg_catalog.jsonb_array_elements(v_state->'players') e where e->>'id' is distinct from p_player_id;
    if pg_catalog.jsonb_array_length(v_players) = 0
       or not exists (select 1 from pg_catalog.jsonb_array_elements(v_players) e where coalesce((e->>'isBot')::boolean, false) = false) then
      delete from public.uno_rooms where code = p_code;
      return;
    end if;
    update public.uno_rooms set state = pg_catalog.jsonb_set(v_state, '{players}', v_players), updated_at = pg_catalog.clock_timestamp()
    where code = p_code;
  end if;
end $$;

-- ── 4) Turbo Rush ────────────────────────────────────────────────────────────
create or replace function public.race_lobby_create(p_code text, p_state jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.room_code_ok(p_code) then raise exception 'Ungültiger Lobby-Code'; end if;
  if not private.room_state_ok(p_state, 65536) then raise exception 'Ungültiger Lobby-Zustand'; end if;
  insert into public.race_lobbies(code, state) values (p_code, p_state);
end $$;

-- Optimistic Concurrency wie bisher im Client: nur schreiben, wenn updated_at
-- noch dem gelesenen Stand entspricht. Keine Zeile zurück = jemand war schneller.
create or replace function public.race_lobby_update(p_code text, p_state jsonb, p_expected timestamptz)
returns table(state jsonb, updated_at timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not private.room_code_ok(p_code) then raise exception 'Ungültiger Lobby-Code'; end if;
  if not private.room_state_ok(p_state, 65536) then raise exception 'Ungültiger Lobby-Zustand'; end if;
  return query
    with u as (
      update public.race_lobbies r set state = p_state, updated_at = pg_catalog.clock_timestamp()
      where r.code = p_code and r.updated_at = p_expected
      returning r.state as s, r.updated_at as t
    )
    select u.s, u.t from u;
end $$;

create or replace function public.race_lobby_delete_if_empty(p_code text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.room_code_ok(p_code) then return; end if;
  delete from public.race_lobbies r
  where r.code = p_code
    and (pg_catalog.jsonb_typeof(r.state->'players') is distinct from 'array'
         or pg_catalog.jsonb_array_length(r.state->'players') = 0);
end $$;

create or replace function public.race_position_upsert(
  p_code text, p_player_id text, p_x double precision, p_z double precision, p_yaw double precision,
  p_speed double precision, p_lap integer, p_finished boolean, p_finish_time double precision
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.room_code_ok(p_code) then return; end if;
  -- nur Mitglieder der Lobby; Zahlen müssen endlich und plausibel sein
  if not exists (select 1 from public.race_lobbies r where r.code = p_code and private.state_has_player(r.state, p_player_id)) then return; end if;
  if p_x is null or p_z is null or pg_catalog.abs(p_x) > 1e6 or pg_catalog.abs(p_z) > 1e6
     or p_x = 'NaN' or p_z = 'NaN' or coalesce(p_lap, 1) not between 0 and 100 then return; end if;
  insert into public.race_positions(lobby_code, player_id, x, z, yaw, speed, lap, finished, finish_time, last_seen)
  values (p_code, p_player_id, p_x, p_z, coalesce(p_yaw, 0), coalesce(p_speed, 0), coalesce(p_lap, 1),
          coalesce(p_finished, false), p_finish_time, pg_catalog.now())
  on conflict (lobby_code, player_id) do update set
    x = excluded.x, z = excluded.z, yaw = excluded.yaw, speed = excluded.speed, lap = excluded.lap,
    finished = excluded.finished, finish_time = excluded.finish_time, last_seen = excluded.last_seen;
end $$;

-- p_player_id null = alle Positionen der Lobby (Host setzt nach dem Rennen zurück)
create or replace function public.race_position_delete(p_code text, p_player_id text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.room_code_ok(p_code) then return; end if;
  delete from public.race_positions
  where lobby_code = p_code and (p_player_id is null or player_id = p_player_id);
end $$;

-- ── 5) Rechte ────────────────────────────────────────────────────────────────
revoke all on function public.uno_room_create(text, jsonb) from public;
revoke all on function public.uno_room_save(text, jsonb) from public;
revoke all on function public.uno_room_seen(text, text, text) from public;
revoke all on function public.uno_leave_room(text, text) from public;
revoke all on function public.race_lobby_create(text, jsonb) from public;
revoke all on function public.race_lobby_update(text, jsonb, timestamptz) from public;
revoke all on function public.race_lobby_delete_if_empty(text) from public;
revoke all on function public.race_position_upsert(text, text, double precision, double precision, double precision, double precision, integer, boolean, double precision) from public;
revoke all on function public.race_position_delete(text, text) from public;

grant execute on function public.uno_room_create(text, jsonb) to anon, authenticated;
grant execute on function public.uno_room_save(text, jsonb) to anon, authenticated;
grant execute on function public.uno_room_seen(text, text, text) to anon, authenticated;
grant execute on function public.uno_leave_room(text, text) to anon, authenticated;
grant execute on function public.race_lobby_create(text, jsonb) to anon, authenticated;
grant execute on function public.race_lobby_update(text, jsonb, timestamptz) to anon, authenticated;
grant execute on function public.race_lobby_delete_if_empty(text) to anon, authenticated;
grant execute on function public.race_position_upsert(text, text, double precision, double precision, double precision, double precision, integer, boolean, double precision) to anon, authenticated;
grant execute on function public.race_position_delete(text, text) to anon, authenticated;
