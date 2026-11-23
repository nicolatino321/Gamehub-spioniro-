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

-- ── Aus 05_social.sql: Raum-Prüfung in Rejoin und Einladungen ───────────────
create or replace function social_join_friend(
  p_username text, p_code text, p_friend_user_id uuid
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_presence jsonb;
begin
  v_me := _social_require_account(p_username, p_code);
  if not _social_are_friends(v_me.id, p_friend_user_id) then raise exception 'not friends'; end if;
  if _social_is_blocked(v_me.id, p_friend_user_id) then raise exception 'interaction blocked'; end if;
  v_presence := _social_presence_json(p_friend_user_id);
  if coalesce(v_presence->>'status', 'OFFLINE') not in ('IN_LOBBY', 'IN_GAME') then raise exception 'friend not in game'; end if;
  if v_presence->>'join_permission' <> 'FRIENDS' then raise exception 'join not allowed'; end if;
  if coalesce((v_presence->>'late_join')::boolean, true) = false and v_presence->>'status' = 'IN_GAME' then
    raise exception 'game already started';
  end if;
  if (v_presence->>'lobby_capacity') is not null and (v_presence->>'lobby_size') is not null
     and (v_presence->>'lobby_size')::integer >= (v_presence->>'lobby_capacity')::integer then
    raise exception 'lobby full';
  end if;
  if nullif(v_presence->>'join_url', '') is null then raise exception 'lobby no longer exists'; end if;
  if not private.social_lobby_exists(v_presence->>'game_id', v_presence->>'lobby_id') then
    raise exception 'lobby no longer exists';
  end if;
  return v_presence;
end $$;

create or replace function social_active_session_get(p_username text, p_code text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me accounts%rowtype;
  v_session active_game_sessions%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  select * into v_session
  from active_game_sessions
  where user_id = v_me.id and status in ('ACTIVE', 'RECONNECTING', 'DISCONNECTED');

  if not found then return 'null'::jsonb; end if;
  if v_session.lobby_id is null
     or not private.social_lobby_exists(v_session.game_id, v_session.lobby_id)   -- Raum gelöscht → kein „Laufendes Spiel“
     or not exists (
    select 1
    from presence_sessions p
    where p.user_id <> v_me.id
      and p.game_id = v_session.game_id
      and p.lobby_id = v_session.lobby_id
      and p.status in ('IN_LOBBY', 'IN_GAME')
      and p.last_seen_at > now() - interval '90 seconds'
  ) then
    update active_game_sessions
    set status = 'FINISHED', updated_at = now()
    where user_id = v_me.id;
    return 'null'::jsonb;
  end if;

  return to_jsonb(v_session);
end $$;

create or replace function social_invite_respond(
  p_username text, p_code text, p_invite_id uuid, p_accept boolean
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_invite game_invites%rowtype; v_session active_game_sessions%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  select * into v_invite from game_invites where id = p_invite_id for update;
  if not found or v_invite.receiver_id <> v_me.id or v_invite.status <> 'pending' then
    raise exception 'invite not found';
  end if;
  if v_invite.expires_at <= now() then
    update game_invites set status = 'expired', updated_at = now() where id = p_invite_id;
    raise exception 'invite expired';
  end if;
  if _social_is_blocked(v_me.id, v_invite.sender_id) then raise exception 'interaction blocked'; end if;
  if p_accept then
    select * into v_session from active_game_sessions s
    where s.user_id = v_invite.sender_id
      and s.status in ('ACTIVE', 'RECONNECTING', 'DISCONNECTED')
      and s.game_id = v_invite.game_id
      and coalesce(s.lobby_id, '') = coalesce(v_invite.lobby_id, '')
      and s.last_seen_at > now() - interval '90 seconds';
    if not found or not private.social_lobby_exists(v_invite.game_id, v_invite.lobby_id) then
      update game_invites set status = 'expired', updated_at = now() where id = p_invite_id;
      raise exception 'invite expired';
    end if;
  end if;
  update game_invites set status = case when p_accept then 'accepted' else 'declined' end,
    updated_at = now() where id = p_invite_id;
  if not p_accept then return null; end if;
  return jsonb_build_object('game_id', v_invite.game_id, 'lobby_id', v_invite.lobby_id,
    'match_id', v_invite.match_id, 'join_url', v_invite.join_url);
end $$;
