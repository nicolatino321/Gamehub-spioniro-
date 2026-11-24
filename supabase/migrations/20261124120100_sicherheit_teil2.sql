-- =============================================================================
-- Migration 2026-11-24, TEIL 2 von 2: offene Policies schließen (SEC-003)
-- =============================================================================
-- ERST einspielen, wenn die Website mit den neuen RPC-Aufrufen (UNO, Turbo Rush)
-- veröffentlicht ist – sonst schlagen alte Clients mit „permission denied“ fehl.
-- Quelle: supabase/schema/85_sicherheit.sql, Abschnitt 1. Idempotent.
-- Zurück (nur im Notfall): die Policies aus Git-Stand 7389699, 00_core.sql Abschnitt 4.
-- =============================================================================
begin;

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

commit;
