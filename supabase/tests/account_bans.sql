-- Bann-System: Namensbann, Bestenlisten-Bann, komplette Sperre (schema/77_account_bans.sql).
-- Läuft in EINER Transaktion mit ROLLBACK, legt Test-Accounts „qban…“ an – die Datenbank bleibt unverändert.
-- Aufruf: node scripts/test-account-bans-sql.mjs [--with-migration]
\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on
begin;
set local client_min_messages = warning;

do $t$
declare
  a uuid; b uuid; d uuid;
  r jsonb; v_err text; v_detail text; v_rows jsonb; n integer; v_day date;
  v_prev text;
begin
  perform account_register('qbana', 'Ban Test A', 'AB12');
  perform account_register('qbanb', 'Ban Test B', 'CD34');
  perform account_register('qband', 'Ban Dev', 'EF56');
  update accounts set role = 'dev' where username = 'qband';
  select id into a from accounts where username = 'qbana';
  select id into b from accounts where username = 'qbanb';
  select id into d from accounts where username = 'qband';
  v_day := public.estimation_berlin_today();

  -- ── Datenbestand: A und B haben Rekorde in allen Bereichen ────────────────
  update accounts set highscores = '{"suika": 500, "casino": 900}'::jsonb where id in (a, b);
  insert into blockboom_players (user_id, best_score, best_at) values (a, 1234, now()), (b, 1000, now());
  insert into g2048_players (user_id, best_score, best_tile, best_at) values (a, 2222, 8, now()), (b, 100, 4, now());
  insert into casino_scores (name, balance_cents, account_verified, account_id, account_username) values ('Ban Test A', 5000, true, a, 'qbana');
  insert into turborush_time_trial_scores (period_type, period_key, seed, account_id, time_ms) values ('daily', '2026-11-15', 1, a, 60000);
  insert into wordle_daily_results (user_id, day, language, attempts, solved) values (a, v_day, 'de', 3, true), (b, v_day, 'de', 4, true);
  insert into sudoku_daily_results (day, user_id, seconds) values (v_day, a, 300), (v_day, b, 400);
  insert into estimation_daily_answers (day, slot, player_key, account_id, player_name, guess, points)
    select v_day, s, 'qbana-' || s, a, 'Ban Test A', 10, 80 from generate_series(1, 3) s;
  insert into estimation_daily_answers (day, slot, player_key, account_id, player_name, guess, points)
    select v_day, s, 'qbanb-' || s, b, 'Ban Test B', 10, 70 from generate_series(1, 3) s;

  -- ── Dev-Accounts sind geschützt (alle Arten) ──────────────────────────────
  foreach v_err in array array['lock', 'name', 'leaderboard'] loop
    begin
      perform private.admin_set_ban('tester', 'qband', v_err, true, null);
      raise exception 'FAIL: Dev-Account wurde gebannt (%)', v_err;
    exception when others then
      if sqlerrm not like '%Dev-Accounts%' then raise; end if;
    end;
  end loop;
  begin
    perform private.admin_set_ban('tester', 'qbana', 'quatsch', true, null);
    raise exception 'FAIL: unbekannte Art akzeptiert';
  exception when others then if sqlerrm not like '%Unbekannte Bann-Art%' then raise; end if; end;
  begin
    perform private.admin_set_ban('tester', 'gibtsnicht', 'lock', true, null);
    raise exception 'FAIL: unbekannter Account akzeptiert';
  exception when others then if sqlerrm not like '%nicht gefunden%' then raise; end if; end;

  -- ── Bestenlisten-Bann: Rekorde weg, aus allen Listen ausgeblendet ─────────
  r := private.admin_set_ban('tester', 'qbana', 'leaderboard', true, 'Cheating');
  if not (r->>'ok')::boolean or not (r->>'ban_leaderboard')::boolean then raise exception 'FAIL: Antwort %', r; end if;
  if (select highscores from accounts where id = a) <> '{}'::jsonb then raise exception 'FAIL: Profil-Rekorde nicht gelöscht'; end if;
  if (select best_score from blockboom_players where user_id = a) <> 0 then raise exception 'FAIL: Block-Boom-Rekord nicht gelöscht'; end if;
  if (select best_score from g2048_players where user_id = a) <> 0 or (select best_tile from g2048_players where user_id = a) <> 0 then raise exception 'FAIL: 2048-Rekord nicht gelöscht'; end if;
  if exists (select 1 from casino_scores where account_id = a) then raise exception 'FAIL: Casino-Eintrag nicht gelöscht'; end if;
  if exists (select 1 from turborush_time_trial_scores where account_id = a) then raise exception 'FAIL: Turbo-Rush-Zeit nicht gelöscht'; end if;
  if exists (select 1 from wordle_daily_results where user_id = a) then raise exception 'FAIL: Wordle-Daily nicht gelöscht'; end if;
  if exists (select 1 from sudoku_daily_results where user_id = a) then raise exception 'FAIL: Sudoku-Daily nicht gelöscht'; end if;
  if exists (select 1 from estimation_daily_answers where account_id = a) then raise exception 'FAIL: Schätzfragen-Daily nicht gelöscht'; end if;
  if (select highscores from accounts where id = b) = '{}'::jsonb then raise exception 'FAIL: Rekorde von B wurden mitgelöscht'; end if;
  if (r->'deleted'->>'blockboom_rekord')::int <> 1 or (r->'deleted'->>'casino')::int <> 1 or (r->'deleted'->>'schaetzfragen_daily')::int <> 3 then
    raise exception 'FAIL: Löschzähler %', r->'deleted';
  end if;
  -- Neue Ergebnisse zählen nicht: Profil-Rekorde bleiben leer, Bestenlisten blenden A aus
  update accounts set highscores = '{"suika": 99999}'::jsonb where id = a;
  if (select highscores from accounts where id = a) <> '{}'::jsonb then raise exception 'FAIL: Profil-Rekord nach Bann wieder gesetzt'; end if;
  update blockboom_players set best_score = 9999, best_at = now() where user_id = a;
  update g2048_players set best_score = 9999, best_tile = 9, best_at = now() where user_id = a;
  v_rows := public.blockboom_leaderboard(null, null, 'global', 100, 0)->'rows';
  if exists (select 1 from jsonb_array_elements(v_rows) x where x->>'username' = 'qbana') then raise exception 'FAIL: A in Block-Boom-Bestenliste'; end if;
  if not exists (select 1 from jsonb_array_elements(v_rows) x where x->>'username' = 'qbanb') then raise exception 'FAIL: B fehlt in Block-Boom-Bestenliste'; end if;
  v_rows := public.g2048_leaderboard(null, null, 'global', 100, 0)->'rows';
  if exists (select 1 from jsonb_array_elements(v_rows) x where x->>'username' = 'qbana') then raise exception 'FAIL: A in 2048-Bestenliste'; end if;
  if not exists (select 1 from jsonb_array_elements(v_rows) x where x->>'username' = 'qbanb') then raise exception 'FAIL: B fehlt in 2048-Bestenliste'; end if;
  if (public.blockboom_state('qbana', 'AB12') #>> '{player,rank}') is not null and (public.blockboom_state('qbana', 'AB12') #>> '{player,rank}')::int < 1 then raise exception 'FAIL: Rang'; end if;
  -- Schätzfragen-Tagesliste (global): nur B
  insert into estimation_daily_answers (day, slot, player_key, account_id, player_name, guess, points)
    select v_day, s, 'qbana-neu-' || s, a, 'Ban Test A', 10, 99 from generate_series(1, 3) s;
  if exists (select 1 from public.estimation_daily_ranking('', null, null) x where x.player_name = 'Ban Test A') then raise exception 'FAIL: A in Schätzfragen-Tagesliste'; end if;
  if not exists (select 1 from public.estimation_daily_ranking('', null, null) x where x.player_name = 'Ban Test B') then raise exception 'FAIL: B fehlt in Schätzfragen-Tagesliste'; end if;
  -- Spielen/Anmelden bleibt möglich
  perform account_login('qbana', 'AB12');
  if not (select ban_leaderboard from account_login('qbana', 'AB12')) then raise exception 'FAIL: Login meldet Bestenlisten-Bann nicht'; end if;
  perform _social_require_account('qbana', 'AB12');
  -- Aufheben: wieder sichtbar (die gelöschten Rekorde bleiben gelöscht)
  r := private.admin_set_ban('tester', 'qbana', 'leaderboard', false, null);
  if (r->>'ban_leaderboard')::boolean then raise exception 'FAIL: Bestenlisten-Bann nicht aufgehoben'; end if;
  if (select ban_reason from accounts where id = a) is not null then raise exception 'FAIL: Grund bleibt nach Aufheben'; end if;
  v_rows := public.blockboom_leaderboard(null, null, 'global', 100, 0)->'rows';
  if not exists (select 1 from jsonb_array_elements(v_rows) x where x->>'username' = 'qbana') then raise exception 'FAIL: A nach Aufheben nicht in der Liste'; end if;

  -- ── Namensbann ────────────────────────────────────────────────────────────
  insert into estimation_daily_answers (day, slot, player_key, account_id, player_name, guess, points)
    values (v_day, 1, 'qbana-name', a, 'Ban Test A', 10, 50) on conflict do nothing;
  insert into casino_scores (name, balance_cents, account_verified, account_id, account_username) values ('Ban Test A', 5000, true, a, 'qbana');
  r := private.admin_set_ban('tester', 'qbana', 'name', true, 'Beleidigender Name');
  if (select display_name from accounts where id = a) !~ '^Player[0-9]{5}$' then raise exception 'FAIL: Zufallsname % ', (select display_name from accounts where id = a); end if;
  if (select ban_name_prev from accounts where id = a) <> 'Ban Test A' then raise exception 'FAIL: alter Name nicht gemerkt'; end if;
  if (select name from casino_scores where account_id = a) !~ '^Player[0-9]{5}$' then raise exception 'FAIL: Casino-Name nicht angepasst'; end if;
  if exists (select 1 from estimation_daily_answers where account_id = a and player_name = 'Ban Test A') then raise exception 'FAIL: Name in Tagesantworten nicht angepasst'; end if;
  -- Doppelt bannen ändert den Zufallsnamen nicht
  v_prev := (select display_name from accounts where id = a);
  perform private.admin_set_ban('tester', 'qbana', 'name', true, 'Neuer Grund');
  if (select display_name from accounts where id = a) <> v_prev then raise exception 'FAIL: Zufallsname beim zweiten Bann geändert'; end if;
  if (select ban_name_prev from accounts where id = a) <> 'Ban Test A' then raise exception 'FAIL: alter Name beim zweiten Bann überschrieben'; end if;
  -- Login klappt, trägt aber die Bann-Infos; alles andere ist gesperrt
  if not (select ban_name from account_login('qbana', 'AB12')) then raise exception 'FAIL: Login ohne ban_name'; end if;
  if (select ban_name_prev from account_login('qbana', 'AB12')) <> 'Ban Test A' then raise exception 'FAIL: Login ohne alten Namen'; end if;
  if (select ban_reason from account_login('qbana', 'AB12')) <> 'Neuer Grund' then raise exception 'FAIL: Login ohne Grund'; end if;
  begin perform _social_require_account('qbana', 'AB12'); raise exception 'FAIL: Namensbann sperrt Account nicht';
  exception when others then if sqlerrm not like 'name ban%' then raise; end if; end;
  begin perform account_save('qbana', 'AB12', '{"highscores":{"suika":5}}'::jsonb); raise exception 'FAIL: account_save trotz Namensbann';
  exception when others then if sqlerrm not like 'name ban%' then raise; end if; end;
  begin perform public.blockboom_state('qbana', 'AB12'); raise exception 'FAIL: Block Boom trotz Namensbann';
  exception when others then if sqlerrm not like 'name ban%' then raise; end if; end;
  -- Namensänderung: unzulässige Namen werden abgelehnt (Name bleibt Player…)
  foreach v_err in array array['Ban Test A', 'ban test a', 'Ban-Test-A 1', 'Player12345', 'player', lower((select display_name from accounts where id = a))] loop
    begin
      perform account_change_name('qbana', 'AB12', v_err);
      raise exception 'FAIL: Name „%“ wurde akzeptiert', v_err;
    exception when others then
      if sqlerrm not like 'Dieser Name ist nicht zulässig%' then raise; end if;
    end;
  end loop;
  if (select display_name from accounts where id = a) <> v_prev then raise exception 'FAIL: Name trotz Ablehnung geändert'; end if;
  -- falscher Code zählt weiterhin
  begin perform account_change_name('qbana', 'ZZZZ', 'Hans Wurst'); raise exception 'FAIL: falscher Code akzeptiert';
  exception when others then if sqlerrm not like 'wrong code%' then raise; end if; end;
  -- gültiger neuer Name: sofort frei, auch trotz 7-Tage-Sperre
  update accounts set last_name_change_at = now() where id = a;
  perform account_change_name('qbana', 'AB12', 'Hans Wurst');
  if (select display_name from accounts where id = a) <> 'Hans Wurst' then raise exception 'FAIL: neuer Name nicht gesetzt'; end if;
  if (select ban_name from accounts where id = a) or (select ban_name_prev from accounts where id = a) is not null or (select ban_reason from accounts where id = a) is not null then
    raise exception 'FAIL: Namensbann nicht aufgehoben';
  end if;
  perform _social_require_account('qbana', 'AB12');
  if not exists (select 1 from account_admin_audit where target_username = 'qbana' and action = 'name_ban:erledigt') then raise exception 'FAIL: Audit fehlt'; end if;
  if (select name from casino_scores where account_id = a) <> 'Hans Wurst' then raise exception 'FAIL: Casino-Name nach Änderung'; end if;
  -- danach gilt die normale 7-Tage-Wartezeit wieder
  begin perform account_change_name('qbana', 'AB12', 'Noch Einer'); raise exception 'FAIL: Wartezeit nach Namensbann ausgehebelt';
  exception when others then if sqlerrm not like '%every 7 days%' then raise; end if; end;
  -- Aufheben durch den Admin: alter Name kommt zurück
  r := private.admin_set_ban('tester', 'qbana', 'name', true, null);
  perform private.admin_set_ban('tester', 'qbana', 'name', false, null);
  if (select display_name from accounts where id = a) <> 'Hans Wurst' or (select ban_name from accounts where id = a) then raise exception 'FAIL: Aufheben stellt Namen nicht her'; end if;
  perform _social_require_account('qbana', 'AB12');

  -- ── Komplette Sperre ──────────────────────────────────────────────────────
  perform private.admin_set_ban('tester', 'qbana', 'lock', true, 'Betrug im Casino');
  begin perform account_login('qbana', 'ZZZZ'); raise exception 'FAIL: falscher Code bei Sperre';
  exception when others then if sqlerrm <> 'Code falsch' then raise; end if; end;   -- Grund nur mit richtigem Code
  begin
    perform account_login('qbana', 'AB12'); raise exception 'FAIL: gesperrter Login';
  exception when others then
    get stacked diagnostics v_detail = pg_exception_detail;
    if sqlerrm <> 'Account gesperrt' or v_detail <> 'Betrug im Casino' then raise exception 'FAIL: Sperr-Meldung % / %', sqlerrm, v_detail; end if;
  end;
  begin perform _social_require_account('qbana', 'AB12'); raise exception 'FAIL: RPC trotz Sperre';
  exception when others then if sqlerrm not like 'account locked%' then raise; end if; end;
  perform private.admin_set_ban('tester', 'qbana', 'lock', false, null);
  perform account_login('qbana', 'AB12');
  if (select ban_reason from accounts where id = a) is not null then raise exception 'FAIL: Grund nach Entsperren'; end if;
  -- Gründe mehrerer Banne bleiben, bis der letzte aufgehoben ist
  perform private.admin_set_ban('tester', 'qbana', 'lock', true, 'Grund eins');
  perform private.admin_set_ban('tester', 'qbana', 'leaderboard', true, null);
  perform private.admin_set_ban('tester', 'qbana', 'lock', false, null);
  if (select ban_reason from accounts where id = a) <> 'Grund eins' then raise exception 'FAIL: Grund ging trotz laufendem Bestenlisten-Bann verloren'; end if;
  perform private.admin_set_ban('tester', 'qbana', 'leaderboard', false, null);
  if (select ban_reason from accounts where id = a) is not null then raise exception 'FAIL: Grund bleibt nach letztem Aufheben'; end if;

  -- ── Admin-RPC mit Account-Code: nur Dev ───────────────────────────────────
  r := public.account_admin_set_ban('qband', 'EF56', 'qbanb', 'leaderboard', true, null);
  if not (r->>'ban_leaderboard')::boolean then raise exception 'FAIL: Admin-RPC wirkungslos'; end if;
  begin perform public.account_admin_set_ban('qbana', 'AB12', 'qbanb', 'leaderboard', false, null); raise exception 'FAIL: Nicht-Dev darf bannen';
  exception when others then if sqlerrm not like '%Keine Berechtigung%' then raise; end if; end;
  if not exists (select 1 from account_admin_audit where target_username = 'qbanb' and action like 'ban:leaderboard%' and admin_username = 'qband') then raise exception 'FAIL: Audit fehlt'; end if;
  -- Admin-Übersicht kennt die Bann-Felder
  n := (select count(*) from jsonb_array_elements(private.admin_account_summaries()) x where (x->>'ban_leaderboard')::boolean and x->>'username' = 'qbanb');
  if n <> 1 then raise exception 'FAIL: Übersicht ohne Bann-Felder'; end if;
  raise notice 'ok';
end
$t$;

select 'ok|account_bans';
rollback;
