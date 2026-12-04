# supabase/schema/ — modulares DB-Setup

Die Datenbank ist in **eine Datei pro Bereich/Spiel** aufgeteilt. Daraus wird die
komplette `supabase/SETUP_COMPLETE.sql` („zum Umziehen") **automatisch generiert**.

## Dateien (Reihenfolge = Zahl-Prefix)

| Datei | Inhalt |
|-------|--------|
| `00_core.sql` | Basis: Extensions, Helper, Accounts, Casino, Suika, Spioniro-Lobbys, UNO, TurboRush, Poker, system_flags + deren RLS/Triggers/RPCs + Cleanup + Erstkonfiguration. |
| `05_social.sql` | Zentrale Profile, Avatare, Badges, Freunde, Presence, Einladungen, Ende-zu-Ende-verschlüsselter Chat, Notifications, Join/Rejoin und Social-RPCs. |
| `10_chess.sql` | Schach-Online: `chess_rooms` + RPCs (self-contained, idempotent). |
| `20_battleships.sql` | Schiffe versenken v2: `battleships_rooms` (mit verborgener `secret`-Spalte) + serverseitige Trefferlogik; Lobby-Start durch den Host (`battleships_start`), Items-Schalter (`battleships_configure`) und Sonar gegen die geheime Flotte (`battleships_sonar`, Migration `20261129150000_battleships_items.sql`). Test: `npm run test:battleships-sql`. |
| `30_turborush_time_trials.sql` | Turbo Rush Time Trial: tägliche, 3-stündliche und 7-tägige Challenges, persönliche Bestzeiten und Bestenlisten-RPCs. |
| `60_estimation_questions.sql` | Schätzfragen v2: Fragenkatalog (normal/daily), Daily-Vorausplanung nach Europe/Berlin, Daily-Fortschritt, Online-Runden mit verborgenen Schätzungen, wählbare Antworteinheiten (`estimation_unit_options`, Umrechnung in die Basiseinheit). Fragen-Seed: `supabase/seed/estimation_questions.sql` (`npm run db:estimation`). |
| `61_sudoku_daily.sql` | Sudoku-Daily: Lösungszeit je Tag und Account (`sudoku_daily_submit`), Zeiten der Freunde (`sudoku_daily_friends`). |
| `62_draw_guess.sql` | Zeichnen & Raten: Räume `game='draw'` (bis 20 Spieler), geheime Wörter/Züge in `private.draw_*`, Zeichen-Ops (`public.draw_ops`) und Chat (`public.draw_chat`) mit Realtime, autoritative `draw_*`-RPCs (Punkte, Zeiten, Rechte, Reconnect). Wortliste: `supabase/seed/draw_words.sql` (`npm run db:draw-words`). Test: `supabase/tests/draw_guess.sql`. |
| `63_room_codes.sql` | Raumcodes für alle Spiele: 6 Zeichen (A–Z ohne I/O, 2–9), Register `private.room_codes` aller je vergebenen Codes → nie doppelt. Ersetzt `game_room_code`, `chess_gen_code`, `_battleships_gen_code`; `room_code_new(p_game)` für UNO/Memory/Turbo Rush. |
| `64_stille_post.sql` | Bilderpost: Räume `game='stille-post'` (3–20 Spieler), Beiträge in `private.tel_entries`, Stimmen in `private.tel_votes`, serverseitige Zuordnung `order[(i + k) mod N]`, autoritative `tel_*`-RPCs (Zeiten, Entwürfe, Überspringen, Auflösung, Abstimmung). Test: `supabase/tests/stille_post.sql`. |
| `65_blockboom.sql` | Block Boom: Formen (`private.blockboom_shapes`), Engine `private.blockboom_run` (rechnet Züge 1:1 wie `games/blockboom/logic.js` nach), Spieler/Rekord + Seed der nächsten Partie (`blockboom_players`), Partien mit Zugliste (`blockboom_games`), RPCs `blockboom_state/sync/leaderboard/history`. Parität: `npm run test:blockboom-sql`. |
| `66_suika_friends.sql` | Suika-Freundeliste: `suika_friends_top` (eigener Rekord + bestätigte Freunde aus `accounts.highscores`, ohne Blockierte). Test: `npm run test:suika-leaderboard`. |
| `67_admin_account_activity.sql` | Admin-Accountübersicht und Details, private Aktivitätsphasen, Rolle `verified` (Profilbilder zeichnen, kein Alpha-Zugang), Rollenvergabe ausschließlich durch Admins. |
| `68_solitaire.sql` | Solitär: deterministische Klondike-Engine, private Zugprüfung, Konto-Spielstände, getrennte Draw-1/Draw-3-Bestenlisten und persönliche Statistik. SQL/JS-Parität: `npm run test:solitaire-sql`. |
| `73_geoguessr.sql` | GeoGuessr: Ortspool `geo_locations` (Seed `supabase/seed/geo_locations.sql`, `npm run db:geo`), Tagespläne `geo_daily_plans`, Partien `geo_games` (Plan, Runden als JSON, Punkte, Entfernung), RPCs `geo_state/game_start/game_abandon/guess/leaderboard/daily_round` (Daily-Ergebnisse der Freunde je Runde, erst nach dem eigenen Tipp; Bestenliste auch als `daily_friends`). Entfernung und Punkte rechnet der Server (`private.geo_distance_m`, `private.geo_points`). EU-Modus (`geo_games.region`, Lobby `settings.region`), Ortsart (`geo_locations.kind`, `geo_games.kind`, Zufallsstellen aus `games/geo/spots.js`) und Auswahl ohne ständige Wiederholungen (`private.geo_seen`, `private.geo_pick_plan`): Migration `20261204120000_geo_eu_zufall.sql`, Test `npm run test:geo-sql`. Weitere Tests: `npm run test:geo-backend`. |
| `74_geo_rooms.sql` | GeoGuessr-Lobbys (2–8 Spieler) nach dem Muster von `62_draw_guess.sql`: `geo_room_create/join/sync/leave/configure/kick/candidates/start/extend/guess/next/to_lobby`, privater Plan und private Tipps (`private.geo_room_plan`, `private.geo_room_guesses`), Schutz-Trigger gegen die generischen Raum-RPCs, Modi Punkte/Duell (Leben, Schaden × Multiplikator), 2 Teams (`geo_room_team/shuffle`), einstellbare Zeit nach dem ersten Tipp, Bewegungsart (move/nomove/nmpz), Multiplikator-Modi + eigene Multiplikatoren, unbegrenzte Runden im Duell (Plan wird per `geo_room_extend` nachgelegt), Countdown, Host-Übergabe. Wiedereintritt mit Konto über `game_room_enter` (72). Test: `npm run test:geo-room-backend`. |
| `75_more_avatars.sql` | Weitere Profilbilder (62 IDs in `avatars`: Tiere, Figuren, Essen, Natur). Die Zeichnungen liegen in `icons.js`; der Server akzeptiert beim Profil-Update nur IDs aus dieser Tabelle. |
| `76_g2048.sql` | 2048 mit demselben Bestenlisten-System wie Block Boom: Engine `private.g2048_run` (rechnet Züge 1:1 wie `games/2048/logic.js` nach, MINSTD-Zufall), Spieler/Rekord + Seed der nächsten Partie (`g2048_players`), Partien mit Zugliste (`g2048_games`), RPCs `g2048_state/sync/leaderboard/history`, Profil-Highscore `highscores.g2048`. Tests: `npm run test:2048-logic`, `npm run test:2048-sql` (JS ↔ SQL, Rollback). |
| `77_account_bans.sql` | Bann-System: Namensbann (Name → „Player12345“, Account unbenutzbar bis zur Namensänderung), Bestenlisten-Bann (`private.purge_account_records` löscht alle Rekorde, Bestenlisten filtern auf `accounts.ban_leaderboard`), komplette Sperre (`locked`). RPCs `admin_console_set_account_ban` und `account_admin_set_ban`. Die Spalten stehen in `00_core.sql`, die Prüfungen in `account_login/save/change_name` und `_social_require_account`. Tests: `npm run test:account-bans-sql`, `test:account-bans-ui`. |
| `78_minesweeper.sql` | Minesweeper: serverautoritative Engine `private.mines_apply` (Flood-Fill/Chording 1:1 wie `games/minesweeper/logic.js`), Läufe mit geheimen Minen in `private.mines_runs` (Zug-Authentifizierung per Lauf-Token), gewertete Einzelspiele (`mines_solo_start/act/run_state`, Zeit ±500 ms gegen Servermessung), Duelle `mines_matches` (gleiches Feld + Startfeld, Countdown, Ergebnis `private.mines_settle` inkl. Toleranzfenster, Zeitlimit, Disconnect), Matchmaking `mines_queue_join/leave`, private Räume `mines_room_*`, Revanche `mines_rematch`, Statistik `mines_stats`, Bestenlisten `mines_leaderboard`. Felder immer ohne Raten lösbar: `private.mines_generate` legt zufällig (`mines_place`), prüft mit dem Logik-Löser `private.mines_solve` (= `MinesLogic.solve`) und legt bei Bedarf Minen um (Migration `20261128190000_minesweeper_ohne_raten.sql`). Tests: `npm run test:minesweeper-sql`. |
| `79_support_badge.sql` | Abzeichen-Markierung `support` in `user_badges` (Trigger `_social_sync_role_badges` setzt sie für Rolle `support`). Der Client zeigt das Verifiziert-Häkchen außerhalb des Profils nur noch bei `support`/`developer` (`player-identity.js`). |
| `80_online_activity.sql` | Online-Aktivität für das Freunde-Panel: `online_activity_overview()` liefert nur Summen (je Stunde die Spitze gleichzeitig aktiver, angemeldeter Spieler aus `private.account_activity`, 7 Tage, `first_hour`, `online_now`) – keine Namen, nichts vor dem Erfassungsbeginn. Test: `npm run test:online-activity`. |
| `81_sync_und_aufraeumen.sql` | Serverlast (20.11.2026): `private.room_sync_try` (Sync ohne Warteschlange: Prüfung ohne Sperre, `last_seen` höchstens alle 8 s, Raumzeile per `FOR UPDATE SKIP LOCKED`) für `draw_sync`/`tel_sync`/`geo_room_sync`, `private.social_lobby_exists` (Rejoin/Einladungen nur bei existierendem Raum, genutzt in `05_social.sql`), `private.housekeeping()` (verwaiste Räume und Sitzungen; Aufruf per Cron auf dem Pi, kein pg_cron). |
| `82_rush.sql` | Spioniro Rush (Endlosläufer, DevArena): Läufe `rush_runs` (Lauf-ID + Serverstartzeit aus `rush_start`), Rekorde `rush_best` je Modus, Konto-Fortschritt `rush_players` (kosmetisch, ≤ 32 KB). `rush_finish` rechnet die Punkte selbst (`private.rush_score` = `scoreOf` in `games/rush/js/core/const.js`) und prüft Plausibilität (`private.rush_check`: Mindestzeit je Distanz, Deckel für Münzen/Power-ups/Booster); Bestenliste `rush_leaderboard` (Alle/Freunde/Woche, Tagesstrecke: Heute/Freunde). Test: `npm run test:rush`. |
| `83_feedback.sql` | Feedback von der Startseite: `public.feedback` (anonym, Name nur auf Wunsch), Spam-Bremse `private.feedback_rate` (nur Hash, ohne Bezug zum Eintrag), `feedback_submit` (jeder), Lesen/Verwalten nur Dev-Konten (`feedback_list/_set_status/_delete`, Hub) bzw. Admin-Sitzung (`admin_console_feedback_*`). |
| `84_billiard.sql` | Billard (8-Ball) online: `billiard_rooms` (Stand, Realtime) + `billiard_members` (Token, nicht lesbar), RPCs `billiard_create/join/sync/configure/start/shoot/settle/rematch/leave`, Einstellungen `state.opts` (Laufrichtung, eigene Kugel zuerst). Server prüft Zug, genau einen Stoß je Zug und die gemeldete Endlage; Regeln in `private.billiard_rules` (= `evaluate()` in `games/billiard/engine.js`). Test: `npm run test:billiard-sql`. |
| `85_sicherheit.sql` | Sicherheitsprüfung 24.11.2026 (SEC-003): Schreiben in `uno_rooms`, `uno_room_members`, `race_lobbies`, `race_positions` nur noch über RPCs (`uno_room_create/save/seen`, `uno_leave_room`, `race_lobby_create/update/delete_if_empty`, `race_position_upsert/delete`) mit Code-, Form- und Größenprüfung; alte `for all … using (true)`-Policies werden entfernt, Lesen bleibt für Polling/Realtime. Die Fehlversuch-Bremse `private.code_matches` (SEC-001) und die Registrierungs-Bremse (SEC-002) stehen in `00_core.sql`. Tests: `npm run test:security-sql`, `npm run test:security-migration`. Details: `docs/SEO_UND_SICHERHEIT.md`. |
| `86_one_in_a_million.sql` | One in a Million: Fragen (`oiam_questions`, öffentlich ohne Text), geheime Antworten/Aliasse (`private.oiam_answers/aliases`, Seed `supabase/seed/oiam_questions.sql`, `npm run db:oiam`), Normalisierung + Tippfehler-Abgleich (`private.oiam_norm/match` = `logic.js`, fuzzystrmatch mit Rückfall), Seltenheitsmodell mit Epochen (`private.oiam_recalc`, jede Partie behält ihre Epoche), Daily (`oiam_daily`, ein Versuch je Konto, Rangliste `oiam_daily_board`), Solo-Läufe `oiam_run_start/state/answer` (Servertimer, idempotent), Räume 2–12 Spieler `oiam_room_*` (verborgene Antworten, idempotente Übergänge in `oiam_room_sync`), Prüfliste `oiam_review_*` (Dev). Tests: `npm run test:oiam-sql`, `npm run test:oiam-logic`. Doku: `ONE_IN_A_MILLION.md`. |
| `87_chat_typing.sql` | Freunde-Chat: „tippt gerade …“ (`private.chat_typing`, 6 s gültig, nur für den jeweiligen Freund abfragbar) und kombinierte Abfrage `social_chat_poll` (Nachrichten inkl. `read_at` für Lesebestätigungen + Tippstatus, eine Kontoprüfung je Abfrage). `social_messages_get` bleibt unverändert. Test: `npm run test:social-ui`. |
| `88_progression.sql` | Levelsystem für alle Spiele: XP (`private.prog_players`, Vergabe-Protokoll `private.prog_events` mit Primärschlüssel gegen doppelte Vergabe), Daily-XP 40 je Spiel und Tag per Trigger auf den Daily-Ergebnissen (Schätzfragen, Wordle, Sudoku, GeoGuessr, One in a Million), Rekord-XP 25 je öffentlicher, servergeprüfter Bestenliste und Tag (`private.prog_boards`: Block Boom, 2048), Werktags-Streak mit 48-h-Frist ohne Wochenende (`private.prog_weekday_secs/_deadline`), Belohnungskatalog `private.prog_rewards` (Minigolf-Bälle, Ballspuren, Billard-Queues, Profilrahmen) mit Freischaltungen `private.prog_unlocks` über Level, beste Streak, Minigolf-Runden (`minigolf_round_start/finish`: ≥ 2 Konten, 15 s je Bahn, ≤ 30 am Tag), Billard-Partien (Trigger auf `billiard_rooms`, regulär beendet) und One-in-a-Million-Partien. RPCs `progress_me/profile/equip`. Admins (Rolle `dev`) besitzen über die Sicht `private.prog_owned` jede aktive Belohnung, über `private.account_owned_entitlements` (in `45_secret_reward_codes.sql`) jedes Secret-Code-Extra (Migration `20261204130000_admin_belohnungen.sql`). Trigger fangen eigene Fehler ab. Test: `npm run test:progression-sql`. |
| `89_admin_konsole.sql` | Admin-Konsole v2: Aktivität je Konto, Berliner Tag und Stunde (`private.account_activity_daily`, aus dem Heartbeat in `private.track_account_activity`, 400 Tage, Nachtrag aus `account_activity`), Tages-Raster/Wochentag × Uhrzeit (`private.activity_days/_heat`), Lobby-Archiv aller Raum-Tabellen per Trigger (`private.lobby_archive`, ohne Tokens/Geheimnisse, gedrosselt 15 s, 30 Tage; Minigolf über `minigolf_round_start`), Admin-RPCs `admin_console_overview/activity/lobbies/lobby/delete_account/create_reward_code`, Belohnungsbilder `private.reward_images` + `reward_images_get` (öffentlich), `account_reward_avatar_use`, Schnellansicht `account_admin_activity`. Test: `npm run test:admin-konsole-sql`. |

**Code-Prüfungen:** Konto-Codes werden **ausschließlich** über `private.code_matches(code_hash, code)`
verglichen (nie `code_hash = crypt(...)` direkt), sonst greift die Fehlversuch-Bremse nicht.
`npm run test:security-migration` findet direkte Vergleiche.

Jede Datei ist **idempotent** (`create … if not exists`, `create or replace`,
`do $$ … exception when duplicate_object`) und kann **einzeln** im Supabase-SQL-Editor
ausgeführt werden — z.B. nur `20_battleships.sql`, wenn man nur Battleships updaten will.

Beim ersten Einspielen der E2EE-Version von `05_social.sql` bleiben noch vorhandene
Klartext-Chatnachrichten unangetastet, werden aber nicht mehr an den neuen Chat
ausgeliefert. Das bestehende Cleanup entfernt sie spätestens nach 24 Stunden.

## Komplettdatei bauen / aktualisieren

`SETUP_COMPLETE.sql` ist **generiert** — niemals direkt von Hand bearbeiten.
Nach jeder Änderung an einer `schema/*.sql`-Datei neu bauen:

```bash
node scripts/build_setup.mjs        # baut supabase/SETUP_COMPLETE.sql
node scripts/build_setup.mjs --check # prüft nur, ob aktuell (Exit 1 sonst) – für CI
```

oder per npm:

```bash
npm run db:build
npm run db:check
```

## Neues Spiel hinzufügen

1. `schema/NN_<spiel>.sql` anlegen (nächste freie Nummer, z.B. `30_quoridor.sql`),
   self-contained + idempotent — Vorlage: `10_chess.sql` / `20_battleships.sql`.
2. `node scripts/build_setup.mjs` ausführen.
3. In Supabase einspielen (Einzeldatei **oder** die neue `SETUP_COMPLETE.sql`).

Muster/Konventionen: siehe [Projektdokumentation](../../PROJEKT_DOKUMENTATION.md)
und die Kommentare der SQL-Quelldateien in diesem Ordner.

## Workflow „immer aktualisiert"

- **Quelle der Wahrheit** = die Einzeldateien hier. Live-DB-Änderungen immer auch
  hier nachziehen (gegen Drift, früher TD-001).
- `SETUP_COMPLETE.sql` wird aus ihnen generiert → bleibt automatisch konsistent.
- Optional in CI: `npm run db:check` schlägt fehl, wenn jemand eine Einzeldatei
  ändert, aber `SETUP_COMPLETE.sql` nicht neu baut.

## archive/

Frühere verstreute Skripte (`setup.sql`, `chess_setup.sql`, `fix_chess_*.sql`,
`admin_tools_setup.sql`, …) liegen unter `supabase/archive/` — nur als Historie,
**nicht** mehr ausführen. Maßgeblich ist ausschließlich `schema/`.
