# PROGRESS – One in a Million (Plattform-/DB-Integration)

Stand: 28.11.2026 – **Entwicklung abgeschlossen; DB auf dem Pi eingespielt; Website noch nicht veröffentlicht, nicht committet.**
Git auf diesem Laufwerk: `git -c safe.directory=E:/visual_studio/Gamehub-spioniro …` (Dateisystem ohne Besitzerinfo).

## Erledigt (frühere Sitzung)
- Krillion-Analyse, Spiellogik, Katalog (146 Fragen / 37.608 Antworten, 10 Themen, 4 Typen), Fuzzy-Matching, SQL-Seed.

## Erledigt (28.11.2026)
- Migration `20261127120000_one_in_a_million.sql` = Kopf + aktuelles `schema/86_one_in_a_million.sql` (war veraltet).
- `SETUP_COMPLETE.sql` neu gebaut (`db:check` grün).
- `sw.js` v349: nicht existentes `audio.js` aus PRECACHE entfernt (hätte `addAll` scheitern lassen, vgl. BUG-002).
- `scripts/ci-check.js`: `audio.js` aus Pflichtdateien, Seed-Prüfung über `build-oiam-catalog.mjs --check`.
- `package.json`: `db:oiam` → Katalog-Stufe; neu `db:oiam-import`, `db:oiam-lex` (`scripts/oiam/fetch-lex.mjs`).
- `.gitignore`: `.supabase/`; `netlify.toml`: `PROGRESS.md` gesperrt.
- Changelog v349, SEO-Text, Hub-Kachel: aktuelle Zahlen/Wortlaut (146 Fragen, „Wort sinkt“, Endlos, keine Kategorienwahl).
- Design: Erklärbox im Startmenü überlappte die Karte (page-chrome zentriert die Karte) → wie Billard/Poker `hidden`
  (Regeln in Einstellungen → Spiel), Rekordzeile per `status` in die Karte. HUD zeigte während der Sinkfahrt schon
  die nächste Frage → bleibt bis zum Weiterschalten (Solo + Mehrspieler). HUD-Beschriftung mit dunkler Pille lesbar.
  Rangliste: Name hat Vorrang, Meter brechen nicht um.
- Doku: `ONE_IN_A_MILLION.md` (Stufen, kein Sound, Zwei-Stufen-Pipeline, Welt, Tests, Betrieb), `PROJEKT_DOKUMENTATION.md`, `CLAUDE.md`.
- Pi (lesend): dort liegt die **alte** Fassung (285 Fragen, ohne fam/kind/room_tries). Probelauf Migration + Seed in
  zurückgerollter Transaktion: fehlerfrei, danach unverändert.

## Tests (alle grün)
ci:check · check:public · db:check · seo:check · test:oiam-logic 34/34 · test:oiam-data · test:oiam-sql 46/46 ·
test:oiam-sql-full 63/63 · test:oiam-ui 44/44 (Desktop, Smartphone, Mehrspieler; Bilder `test-artifacts/oiam/`).

## Offen (braucht Freigabe des Nutzers)
1. ~~Migration + Seed auf dem Pi~~ erledigt 28.11.2026 (146 Fragen aktiv, `oiam_meta` liefert 146). Jetzt Website veröffentlichen.
2. Commit (Branch `sicherheit-seo-2026-11-24` enthält auch fremde Änderungen, z. B. `test-artifacts/*`, `social.js`).
3. Nicht automatisiert: echte Realtime mit 8–12 Spielern, echte Mobilgeräte.

## Runde 2 (28.11.2026, Nutzerwunsch)
- [x] Alte Antworten blieben im neuen Match/bei der nächsten Frage stehen → `world.reset()` beim Wechsel Menü→Spiel, Wort der Vorfrage wird bei neuer Frage entfernt, `surface()` räumt Wörter ab. UI-Test prüft das.
- [x] Fragenstreifen unter der Kopfzeile: je Frage ein Feld in Stufenfarbe mit Metern (aktuelle pulsiert, Gold schimmert).
- [x] Animationen: Landering + Partikel in Stufenfarbe, Wackeln ab „Selten“, Goldblitz bei One in a Million, Fragekarte fliegt ein, Tiefenanzeige hüpft.
- [x] OIAM-Katalog 146 → 264 Fragen / 60.044 Antworten (ungenutzte Import-Mengen mit drop-Listen, neue Kombi-/Wortfragen; Builder: `has` für Kombi, Vorderglied muss Nomen-Rest haben, unerreichbare Antworten fliegen raus). Auf dem Pi eingespielt 28.11.2026 (264 aktiv, `oiam_meta` = 264).
- [x] Schätzfragen: 34 Fragen von Jahresstatistik auf Fermi-Ketten umgestellt (Antworten realistisch, SQL neu). Auf dem Pi eingespielt 28.11.2026 (1025 Fragen, z. B. fq-0451 = 84).

## Runde 3 (28.11.2026): Minigolf-Kamera, Chat, OIAM-Unterwasser, Optik Minigolf/Billard
- [x] Minigolf-Kamera: auf Wunsch zurück auf den Commit-Stand 632f096 (26.11., live). Der gedämpfte Versuch (Ball hing hinterher) und sein Messtest wurden verworfen.
- [x] Deko verschwand am Bildrand (three r128 InstancedMesh-Culling) → `frustumCulled = false` in deco.js.
- [x] Tunnel: Röhre innen heller, helles Steinportal mit goldenem Schlussstein, Deckenlampen.
- [x] Chat: Lesebestätigungen (✓/✓✓, „Gelesen hh:mm“) + „tippt gerade …“ (Schema 87_chat_typing.sql, RPC social_chat_poll, Client mit Rückfall). **Migration 20261128120000_chat_typing.sql noch auf dem Pi einspielen** (vor dem Veröffentlichen; Probelauf mit Rollback war fehlerfrei).
- [x] OIAM: Unterwasser-Design (`prefs.theme`, world.setTheme, Meereszonen/-fakten in logic.js), Auswahl in Einstellungen + Startkarte, neues Titelbild je Welt, „So geht’s“-Leiste. UI-Test auch mit `--sea` (46/46).
- [x] Minigolf + Billard: neue Hub-Szenen (Putt ins Loch / Queue-Stoß), Minigolf-Titelbild gerahmt, Beschriftungen vereinheitlicht („Lobby erstellen“, „Lobby-Code“), Billard ohne doppelten Titel auf der Startseite. sw.js v350, Changelog v350, Cache-Versionen erhöht.
- Hinweis: `test:social-ui` scheitert im Schach-Abschnitt („Spielfeld ansehen“) – schon vor diesen Änderungen so (mit HEAD-Stand geprüft).
