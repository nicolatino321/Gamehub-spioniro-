-- =============================================================================
-- 81_sync_und_aufraeumen.sql — Sync ohne Warteschlange, Raum-Prüfung, Aufräumen
--
-- Hintergrund (20.11.2026): Bei vielen gleichzeitigen Spielern liefen die REST-Aufrufe in
-- Timeouts (500/504, PGRST003). Jeder *_sync-Aufruf sperrte die Raumzeile (FOR UPDATE) und
-- schrieb last_seen; alle Spieler eines Raums standen dadurch hintereinander an, und der
-- kleine Verbindungspool von PostgREST lief voll.
--
--  1) private.room_sync_try: Mitgliedschaft ohne Sperre prüfen, last_seen höchstens alle 8 s
--     schreiben, Raumzeile nur mit FOR UPDATE SKIP LOCKED nehmen. Ist sie gerade belegt,
--     schaltet dieser Aufruf nichts fort (der Halter erledigt es, sonst der nächste Poll).
--     draw_sync, tel_sync und geo_room_sync nutzen das; die Spiellogik bleibt unverändert.
--  2) private.social_lobby_exists: „Laufendes Spiel gefunden“ und Einladungen nur noch, wenn
--     der Raum wirklich noch existiert (05_social.sql ruft das auf).
--  3) private.housekeeping(): löscht verwaiste Räume und beendet verwaiste Sitzungen. Es gibt
--     kein pg_cron; der Aufruf läuft per Cron auf dem Pi (siehe docs, Abschnitt Betrieb).
-- Idempotent.
-- =============================================================================

create or replace function private.room_sync_try(p_game text, p_flag text, p_room uuid, p_player text, p_token uuid)
returns public.game_rooms
language plpgsql security definer set search_path = '' as $$
declare r public.game_rooms; seen timestamptz; ok boolean := false;
begin
  select * into r from public.game_rooms where id = p_room and game = p_game;
  if r.id is null then raise exception 'Raum nicht gefunden.'; end if;
  if p_token is not null then
    select true, m.last_seen into ok, seen from public.game_room_members m
      where m.room_id = p_room and m.player_id = p_player and m.member_token = p_token;
  end if;
  if not coalesce(ok, false) then raise exception 'Kein Zugriff auf diesen Raum.'; end if;
  perform pg_catalog.set_config(p_flag, '1', true);
  if seen is null or seen < pg_catalog.now() - interval '8 seconds' then
    update public.game_room_members set last_seen = pg_catalog.now() where room_id = p_room and player_id = p_player;
  end if;
  -- Fortschalten nur mit freier Raumzeile (r.id ist leer, wenn sie belegt oder gelöscht ist)
  select * into r from public.game_rooms where id = p_room and game = p_game for update skip locked;
  return r;
end $$;
revoke all on function private.room_sync_try(text, text, uuid, text, uuid) from public, anon, authenticated;

create or replace function public.draw_sync(p_room_id uuid, p_player_id text, p_member_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.room_sync_try('draw', 'spioniro.draw_rpc', p_room_id, p_player_id, p_member_token);
  if r.id is not null then
    s := private.draw_advance(p_room_id, r.state);
    if s is distinct from r.state then perform private.draw_write(p_room_id, s); perform private.draw_sync_scores(p_room_id, s); end if;
    perform private.draw_fix_host(p_room_id);
  end if;
  return jsonb_build_object('now', private.draw_ms());
end $$;

create or replace function public.tel_sync(p_room_id uuid, p_player_id text, p_member_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.room_sync_try('stille-post', 'spioniro.tel_rpc', p_room_id, p_player_id, p_member_token);
  if r.id is not null then
    s := private.tel_advance(p_room_id, r.state);
    if s is distinct from r.state then perform private.tel_write(p_room_id, s); end if;
    perform private.tel_fix_host(p_room_id);
  end if;
  return jsonb_build_object('now', private.tel_ms());
end $$;

create or replace function public.geo_room_sync(p_room_id uuid, p_player_id text, p_member_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.game_rooms; s jsonb;
begin
  r := private.room_sync_try('geo', 'spioniro.geo_rpc', p_room_id, p_player_id, p_member_token);
  if r.id is not null then
    s := private.geo_advance(p_room_id, r.state);
    if s is distinct from r.state then perform private.geo_write(p_room_id, s); perform private.geo_sync_scores(p_room_id, s); end if;
    perform private.geo_fix_host(p_room_id);
  end if;
  return jsonb_build_object('now', private.geo_ms());
end $$;

-- Existiert der Raum zu einer Lobby-ID noch? Unbekannte Spiele gelten als vorhanden (kein Fehlalarm).
create or replace function private.social_lobby_exists(p_game text, p_lobby text) returns boolean
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if p_lobby is null or p_game is null then return true; end if;
  if p_game in ('draw', 'estimation', 'geo', 'stille-post', 'connect4') then
    return exists (select 1 from game_rooms r where r.id::text = p_lobby);
  elsif p_game = 'spioniro' then
    return exists (select 1 from game_rooms r where r.game = 'spioniro' and r.code = upper(p_lobby));
  elsif p_game = 'chess' then
    return exists (select 1 from chess_rooms r where r.id::text = p_lobby);
  elsif p_game = 'battleships' then
    return exists (select 1 from battleships_rooms r where r.id::text = p_lobby);
  elsif p_game = 'turborush' then
    return exists (select 1 from race_lobbies r where r.code = upper(p_lobby));
  elsif p_game = 'uno' then
    return exists (select 1 from uno_rooms r where r.code = upper(p_lobby));
  end if;
  return true;
end $$;
revoke all on function private.social_lobby_exists(text, text) from public, anon, authenticated;

-- Aufräumen: verwaiste Räume (länger als 6 h weder geschrieben noch ein Mitglied gesehen),
-- verwaiste Sitzungen (seit 10 Min. kein Lebenszeichen) und die alten Raum-Aufräumer.
create or replace function private.housekeeping() returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_rooms int; v_sessions int; v_presence int; v_old jsonb;
begin
  with d as (
    delete from game_rooms g
    where g.updated_at < now() - interval '6 hours'
      and not exists (select 1 from game_room_members m where m.room_id = g.id and m.last_seen > now() - interval '6 hours')
    returning 1) select count(*)::int into v_rooms from d;
  with u as (
    update active_game_sessions set status = 'FINISHED', updated_at = now()
    where status in ('ACTIVE', 'RECONNECTING', 'DISCONNECTED') and last_seen_at < now() - interval '10 minutes'
    returning 1) select count(*)::int into v_sessions from u;
  with d as (delete from presence_sessions where last_seen_at < now() - interval '1 hour' returning 1)
    select count(*)::int into v_presence from d;
  v_old := cleanup_old_rooms();
  perform chess_cleanup_abandoned();
  perform battleships_cleanup_abandoned();
  return jsonb_build_object('game_rooms', v_rooms, 'sessions', v_sessions, 'presence', v_presence, 'alt', v_old);
end $$;
revoke all on function private.housekeeping() from public, anon, authenticated;
