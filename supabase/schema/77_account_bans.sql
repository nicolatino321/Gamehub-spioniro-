-- =============================================================================
-- BANN-SYSTEM – Namensbann, Bestenlisten-Bann, komplette Sperre
-- =============================================================================
-- Drei Arten (accounts.locked / ban_name / ban_leaderboard, Spalten in schema/00_core.sql):
--   • lock         komplett gesperrt: Login und alle RPCs scheitern („Account gesperrt“, Grund im DETAIL).
--   • name         Name unzulässig: display_name wird zu „Player“ + 5 Zufallsziffern, der alte Name steht in
--                  ban_name_prev. Der Spieler kann sich noch anmelden, aber sonst nichts nutzen
--                  (_social_require_account / account_save lehnen ab), bis er über account_change_name einen
--                  anderen Namen wählt (ohne 7-Tage-Wartezeit; nicht der alte, nicht „Player…“, nicht ähnlich).
--                  Hebt der Admin den Bann auf, kommt der alte Name zurück.
--   • leaderboard  Bestenlisten-Bann: alle Rekorde werden gelöscht (private.purge_account_records) und der
--                  Account taucht in keiner Bestenliste mehr auf. accounts.highscores bleibt leer (Trigger).
--                  Spielen bleibt möglich, neue Ergebnisse zählen nicht.
-- Dev-Accounts können nicht gebannt werden. Jede Aktion landet in account_admin_audit.
-- Bedienung: Admin-Konsole (admin_console_set_account_ban) und Admin-Code-Variante (account_admin_set_ban).
--
-- Die Bestenlisten selbst filtern über accounts.ban_leaderboard (Blockboom, 2048, Geo, Schätzfragen, Wordle,
-- Sudoku, Solitär, Turbo Rush, Minesweeper, Spioniro Rush, Turnier-Gewinner); Rekorde im Profil/Casino/Suika laufen über accounts.highscores.
--
-- Idempotent: mehrfach ausführbar.
-- =============================================================================

create schema if not exists private;

-- ── Zufallsname für den Namensbann ─────────────────────────────────────────────
create or replace function private.ban_alias_name()
returns text language sql volatile set search_path = '' as $$
  select 'Player' || (10000 + floor(random() * 90000))::integer::text
$$;

-- ── Bestenlisten-Bann: Profil-Rekorde bleiben leer ────────────────────────────
create or replace function private.accounts_lb_ban_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if coalesce(new.ban_leaderboard, false) and new.highscores is distinct from '{}'::jsonb then
    new.highscores := '{}'::jsonb;
  end if;
  return new;
end $$;
drop trigger if exists accounts_lb_ban_guard on public.accounts;
create trigger accounts_lb_ban_guard before update on public.accounts
  for each row execute function private.accounts_lb_ban_guard();

-- ── Name an den Stellen aktualisieren, die ihn kopiert speichern ───────────────
create or replace function private.ban_sync_display_name(p_id uuid, p_username text, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.casino_scores set name = left(p_name, 14)
    where account_verified = true and (account_id = p_id or account_username = p_username);
  update public.estimation_daily_answers set player_name = left(p_name, 24) where account_id = p_id;
end $$;

-- ── Alle Rekorde eines Accounts löschen ────────────────────────────────────────
-- Laufende Partien bleiben (sonst bricht der Spielstand weg); sie zählen nicht mehr, weil die Bestenlisten
-- Bestenlisten-Gebannte ausblenden. Ergebnis: Anzahl gelöschter Einträge je Bereich.
create or replace function private.purge_account_records(p_id uuid, p_username text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb := '{}'::jsonb; n bigint;
begin
  update public.accounts set highscores = '{}'::jsonb where id = p_id;
  delete from public.casino_scores where account_verified = true and (account_id = p_id or account_username = p_username);
  get diagnostics n = row_count; r := r || jsonb_build_object('casino', n);
  delete from public.turborush_time_trial_scores where account_id = p_id;
  get diagnostics n = row_count; r := r || jsonb_build_object('turborush_zeiten', n);
  delete from public.turborush_tournament_scores where account_id = p_id;
  get diagnostics n = row_count; r := r || jsonb_build_object('turniere', n);
  update public.blockboom_players set best_score = 0, best_at = null, best_game_id = null, updated_at = now() where user_id = p_id and best_score > 0;
  get diagnostics n = row_count; r := r || jsonb_build_object('blockboom_rekord', n);
  delete from public.blockboom_games where user_id = p_id and status <> 'active';
  get diagnostics n = row_count; r := r || jsonb_build_object('blockboom_partien', n);
  update public.g2048_players set best_score = 0, best_tile = 0, best_at = null, best_game_id = null, updated_at = now() where user_id = p_id and best_score > 0;
  get diagnostics n = row_count; r := r || jsonb_build_object('g2048_rekord', n);
  delete from public.g2048_games where user_id = p_id and status <> 'active';
  get diagnostics n = row_count; r := r || jsonb_build_object('g2048_partien', n);
  delete from public.geo_games where user_id = p_id and status = 'finished';
  get diagnostics n = row_count; r := r || jsonb_build_object('geo', n);
  delete from public.solitaire_games where user_id = p_id and status = 'won';
  get diagnostics n = row_count; r := r || jsonb_build_object('solitaer', n);
  delete from public.estimation_daily_answers where account_id = p_id;
  get diagnostics n = row_count; r := r || jsonb_build_object('schaetzfragen_daily', n);
  delete from public.wordle_daily_results where user_id = p_id;
  get diagnostics n = row_count; r := r || jsonb_build_object('wordle_daily', n);
  delete from public.sudoku_daily_results where user_id = p_id;
  get diagnostics n = row_count; r := r || jsonb_build_object('sudoku_daily', n);
  -- Minesweeper (78_minesweeper.sql): Bestzeiten und Duell-Bilanz. Tabelle wird erst dort angelegt → dynamisch.
  if pg_catalog.to_regclass('public.mines_stats') is not null then
    execute 'delete from public.mines_stats where user_id = $1' using p_id;
    get diagnostics n = row_count; r := r || jsonb_build_object('minesweeper', n);
  end if;
  -- Spioniro Rush (82_rush.sql): Rekorde und gewertete Läufe. Tabellen erst dort → dynamisch.
  if pg_catalog.to_regclass('public.rush_best') is not null then
    execute 'delete from public.rush_best where user_id = $1' using p_id;
    get diagnostics n = row_count; r := r || jsonb_build_object('rush_rekorde', n);
    execute 'delete from public.rush_runs where user_id = $1 and status = ''done''' using p_id;
    get diagnostics n = row_count; r := r || jsonb_build_object('rush_laeufe', n);
  end if;
  return r;
end $$;

-- ── Kern: Bann setzen oder aufheben ────────────────────────────────────────────
-- p_kind: lock | name | leaderboard · p_on: true = bannen, false = aufheben · p_reason: optional (max. 200 Zeichen),
-- wird dem Spieler angezeigt. Wird nur von den Admin-RPCs unten aufgerufen.
create or replace function private.admin_set_ban(p_actor text, p_target text, p_kind text, p_on boolean, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_t public.accounts%rowtype;
  v_kind text := lower(btrim(coalesce(p_kind, '')));
  v_on boolean := coalesce(p_on, false);
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 200), '');
  v_alias text;
  v_deleted jsonb := '{}'::jsonb;
  v_name text;
begin
  if v_kind not in ('lock', 'name', 'leaderboard') then raise exception 'Unbekannte Bann-Art'; end if;
  select * into v_t from public.accounts where username = lower(btrim(coalesce(p_target, ''))) for update;
  if not found then raise exception 'Account nicht gefunden'; end if;
  if v_on and v_t.role = 'dev' then raise exception 'Dev-Accounts können nicht gebannt werden'; end if;

  if v_kind = 'lock' then
    update public.accounts set
      locked = v_on,
      ban_reason = case when v_on then coalesce(v_reason, ban_reason)
                        when ban_name or ban_leaderboard then ban_reason else null end,
      banned_at = case when v_on then now() else banned_at end,
      banned_by = case when v_on then p_actor else banned_by end
    where id = v_t.id;

  elsif v_kind = 'name' then
    if v_on and not coalesce(v_t.ban_name, false) then
      v_alias := private.ban_alias_name();
      update public.accounts set
        ban_name = true, ban_name_prev = display_name, display_name = v_alias,
        ban_reason = coalesce(v_reason, ban_reason), banned_at = now(), banned_by = p_actor
      where id = v_t.id;
      perform private.ban_sync_display_name(v_t.id, v_t.username, v_alias);
    elsif v_on then
      update public.accounts set ban_reason = coalesce(v_reason, ban_reason) where id = v_t.id;   -- schon gebannt: nur Grund
    elsif coalesce(v_t.ban_name, false) then
      -- Aufheben: der alte Name kommt zurück
      v_name := coalesce(nullif(v_t.ban_name_prev, ''), v_t.display_name);
      update public.accounts set
        display_name = v_name, ban_name = false, ban_name_prev = null,
        ban_reason = case when locked or ban_leaderboard then ban_reason else null end
      where id = v_t.id;
      perform private.ban_sync_display_name(v_t.id, v_t.username, v_name);
    end if;

  else
    if v_on then
      update public.accounts set
        ban_leaderboard = true, ban_reason = coalesce(v_reason, ban_reason), banned_at = now(), banned_by = p_actor
      where id = v_t.id;
      v_deleted := private.purge_account_records(v_t.id, v_t.username);
    else
      update public.accounts set
        ban_leaderboard = false,
        ban_reason = case when locked or ban_name then ban_reason else null end
      where id = v_t.id;
    end if;
  end if;

  insert into public.account_admin_audit (admin_username, target_username, action)
  values (p_actor, v_t.username,
          (case when v_on then 'ban:' else 'unban:' end) || v_kind || coalesce(' – ' || left(v_reason, 80), ''));

  select * into v_t from public.accounts where id = v_t.id;
  return jsonb_build_object('ok', true, 'kind', v_kind, 'on', v_on, 'deleted', v_deleted,
    'display_name', v_t.display_name, 'locked', coalesce(v_t.locked, false),
    'ban_name', coalesce(v_t.ban_name, false), 'ban_leaderboard', coalesce(v_t.ban_leaderboard, false));
end $$;

-- ── RPC: Admin-Konsole (Sitzungstoken) ─────────────────────────────────────────
create or replace function public.admin_console_set_account_ban(
  p_token text, p_target_username text, p_kind text, p_on boolean, p_reason text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor text;
begin
  v_actor := private.admin_console_actor(p_token);
  return private.admin_set_ban(v_actor, p_target_username, p_kind, p_on, p_reason);
end $$;

-- ── RPC: Dev-Account mit Account-Code (wie account_admin_set_lock) ─────────────
create or replace function public.account_admin_set_ban(
  p_admin_username text, p_admin_code text, p_target_username text, p_kind text, p_on boolean, p_reason text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.accounts%rowtype;
begin
  v_me := public._social_require_account(p_admin_username, p_admin_code);
  if v_me.role is distinct from 'dev' then raise exception 'Keine Berechtigung'; end if;
  return private.admin_set_ban(v_me.username, p_target_username, p_kind, p_on, p_reason);
end $$;

revoke execute on function private.ban_alias_name() from public, anon, authenticated;
revoke execute on function private.accounts_lb_ban_guard() from public, anon, authenticated;
revoke execute on function private.ban_sync_display_name(uuid, text, text) from public, anon, authenticated;
revoke execute on function private.purge_account_records(uuid, text) from public, anon, authenticated;
revoke execute on function private.admin_set_ban(text, text, text, boolean, text) from public, anon, authenticated;
revoke execute on function public.admin_console_set_account_ban(text, text, text, boolean, text) from public;
revoke execute on function public.account_admin_set_ban(text, text, text, text, boolean, text) from public;
grant execute on function public.admin_console_set_account_ban(text, text, text, boolean, text) to anon, authenticated;
grant execute on function public.account_admin_set_ban(text, text, text, text, boolean, text) to anon, authenticated;
