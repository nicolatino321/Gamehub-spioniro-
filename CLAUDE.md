# CLAUDE.md — Projektreferenz für Spioniro Platform

Zentrale Referenz für Claude/CLI-Sessions in diesem Repo.

> **Dokumentation und Aufgaben liegen im Repository bzw. in GitHub-Issues.**
> Einstieg: [PROJEKT_DOKUMENTATION.md](PROJEKT_DOKUMENTATION.md).
> Keine externen persönlichen Notizverzeichnisse lesen oder beschreiben.

## Projektbeschreibung

Statische, **PWA-fähige Multi-Game-Plattform** unter `spioniro.de`. Reines
**Vanilla JS/HTML/CSS ohne Build-Schritt**. Das Frontend spricht direkt mit
**Supabase** (Postgres + RPC + Realtime + RLS); Hosting & Routing über **Netlify**.
Ein Hub (`index.html`) verlinkt eigenständige Spiele unter `games/<name>/`.

## Architektur (Kurz)

- **Hub** `index.html` — Startseite, Theming, Account-Overlay (der Online-Zähler oben links ist entfernt).
- **Spiele** `games/<name>/` — eigenständig, binden geteilte Core-Module bei Bedarf ein.
- **Core-Module (Repo-Root):** `account.js`, `account-ui.js`, `ban-ui.js` (Bann-Bildschirme, wird von `account.js` bei Bedarf nachgeladen), `hub-online.js`,
  `theme-guard.js`, `beta-guard.js`, `update-notify.js`, `feedback.js` (Feedback-Knopf auf der Startseite), `progress.js` (Levelsystem: XP, Streak, kosmetische Belohnungen; Server `88_progression.sql`), `no-zoom.js`, `sw.js`,
  `cartoon.css` + `cartoon.js` (Cartoon-Design-System, `--c-*`-Tokens, `window.SpioniroUI`;
  synchron im `<head>` jeder Seite), `icons.js` (eigene SVG-Icons/-Avatare +
  Emoji-Ersetzer; keine Emojis im UI, statisch `<i data-ic="name">`), `cartoon-legacy.css`
  (Design-Brücke für Seiten ohne `<html data-c-native>`), Schriften in `/fonts`.
- **Hub-Spieleliste:** Konfig-Arrays `CATEGORIES`/`GAMES` im Inline-Script von `index.html`
  (daraus erzeugt `npm run seo:sync` die statische Liste für Besucher ohne JavaScript).
- **Backend:** Supabase-RPCs (`SECURITY DEFINER`) + RLS. Schema-Quelle:
  `supabase/schema/`; daraus generiert: `supabase/SETUP_COMPLETE.sql`
  (siehe `supabase/schema/README.md`).
- **Auth:** Eigenbau — Username + 4-Zeichen-Code (bcrypt serverseitig), kein Mail/Passwort.
- **PWA:** `sw.js` (Service Worker, network-first für HTML, cache-first für Assets)
  + `manifest.webmanifest`.

Architektur und Inhaltsquellen: [PROJEKT_DOKUMENTATION.md](PROJEKT_DOKUMENTATION.md).

## Ordnerstruktur

```
/                       Hub + Core-Module + PWA (index.html, sw.js, account*.js, *-guard.js)
games/<spiel>/          eigenständige Spiele (spioniro, one-in-a-million†, uno, poker, turborush, casino, suika, stille-post, blockboom, 2048, billiard, minesweeper†,
                        memory, chess, quoridor, battleships†, solitaire†, skyward-defense†, turborush-evolution†, turborush-next†, minigolf, rush†, devarena†)
games/casino/<spiel>/   12 Casino-Unterspiele + shared/ (bank, cards, chips, casino-cartoon.css, casino-fx.js …)
games/turborush/src/    ES-Module-Aufbau (Zielmuster für Modularisierung)
supabase/               schema/ als SQL-Quelle; SETUP_COMPLETE.sql daraus generiert
scripts/                Entwicklungs-, CI- und Browserprüfungen
.vscode/                Workspace-Konfig (in .gitignore → lokal)

PROJEKT_DOKUMENTATION.md  Architektur, Inhaltsquellen und Entwicklungsworkflow
```
`*` = im Hub als „in Bearbeitung". `†` = Beta, nur über DevArena hinter `beta-guard.js`.

## Coding Standards

- **Kein Build, keine Bundler.** Dateien werden direkt ausgeliefert. Keine
  `import`-Toolchain einführen, ohne den No-Build-Charakter bewusst aufzugeben.
- **Modul-Muster:** globale `window.*`-Objekte (z.B. `window.SpioniroAccount`).
  Ausnahme: TurboRush nutzt ES-Module unter `src/`.
- **Absolute Pfade** (`/account.js`) im Hub; relative in Spielen. Beim Verschieben
  von Core-Modulen brechen `<script src>`-Pfade projektweit — vorsichtig.
- **Pfad-Konsistenz pflegen:** Wer ein Spiel/Asset hinzufügt, pflegt es **auch** in
  `sw.js` (`PRECACHE`) und ggf. `netlify.toml` ein (sonst Offline-Lücke → BUG-003).
- **Einheitlicher Dev-Port: 3000** (`npm run serve`, Live Server, launch.json) — TD-006.
- **Sicherheit:** keine geheimen Keys im Frontend; nur Anon-Key (Schutz via RLS).
  Sensible Logik in RPCs, nicht im Client. Nutzer-Strings nicht ungefiltert in
  `innerHTML` (XSS → TD-002). Details und Stand: `docs/SEO_UND_SICHERHEIT.md`.
  - Konto-Codes **nur** über `private.code_matches(code_hash, code)` prüfen
    (Fehlversuch-Bremse SEC-001), nie `code_hash = crypt(...)`.
  - Keine Policies `for all … using (true)`; Clients lesen Tabellen, schreiben über
    `SECURITY DEFINER`-RPCs mit Form-/Größenprüfung (SEC-003).
  - Das ganze Repo wird veröffentlicht: interne Dateien in `netlify.toml` (Abschnitt 1)
    per 404 sperren – `npm run check:public` meldet Lücken (SEC-004).
- **SEO:** Jede HTML-Seite steht in `scripts/seo-pages.mjs` (indexiert oder `noindex`);
  `npm run seo:sync` schreibt Titel, Meta, Open Graph, JSON-LD, H1/noscript, die statische
  Hub-Spieleliste und `sitemap.xml`. Die Blöcke `<!-- seo:… -->` nie von Hand ändern.
- **Sprache:** UI/Doku/Commits auf Deutsch (bestehende Konvention).

## Aktive Features (Live im Hub)

Spioniro · Schätzfragen (Daily + Gegeneinander) · Zeichnen & Raten (2–20 Spieler) · Bilderpost (3–20 Spieler, Ordner `stille-post`) · Color Clash (UNO) · Poker (Texas Hold’em; Bot-Match live, Online-Tische gebaut aber noch ausgeschaltet – `ONLINE` in `game.js`; nur für verifizierte/Support/Dev-Konten: Hub-Beta-Bereich, Casino-Kachel, `beta-guard.js` im Spiel) · Turbo Rush (3D-Rennen, MP) ·
Casino (12 Spiele, Cartoon-Design über shared/casino-cartoon.css + Effekte über shared/casino-fx.js) · Suika · Memory ·  Sudoku (Daily + Zufall) · Block Boom (Block-Puzzle, servervalidierte Bestenliste) · 2048 (gleiches Bestenlisten-System wie Block Boom) · GeoGuessr (Daily + Online-Lobby; seit v369 Einstellungen vor „Spielen“ (Karte Welt/EU, Orte städtenah/gemischt/echter Zufall aus `spots.js`, Runden, Bewegung, Zeit), EU auch in der Lobby, Auswahl mit Gedächtnis, übersichtliche Daily-Freundesliste; Migration `20261204120000_geo_eu_zufall.sql` auf dem Pi eingespielt am 05.12.2026, Backup `~/backups/spioniro-vor-v369-20261205.dump`; Website v369 seit 05.12.2026) · Minigolf (1–8 Spieler, Online-Versus) · Billard (8-Ball, lokal zu zweit oder online im privaten Raum; Schema `84_billiard.sql`, auf dem Pi vorhanden) · One in a Million (seit 29.11.2026 im Beta-Bereich; Quiz der seltenen Antworten, Daily/Unlimited/Lobbys 2–12; seit 29.11.2026 neuer Katalog nach `docs/OIAM_FRAGEN_SYSTEM.md` – 466 Fragen, 129 im Daily-Pool, Daily und Endlos mit je 5 Fragen, „Zu ungenau“ für Sammelbegriffe, Seltenheit nur aus Bekanntheitsdaten, Tagesrangliste; Migration `20261129100000_oiam_neuer_katalog.sql` und neuer Seed am 29.11.2026 auf dem Pi eingespielt und geprüft. Website mit Service Worker v364 live; Skill `oiam-fragen`; Schema `86_one_in_a_million.sql` + Seed `supabase/seed/oiam_questions.sql`, auf dem Pi eingespielt am 28.11.2026; Erweiterung um 200 kuratierte Fragen + „One in a Million aufdecken“ per Migration `20261128150000_oiam_aufdecken.sql` + Seed eingespielt am 28.11.2026; Aufdecken erst am Ende + One-in-a-Million-Antwort für alle Fragen per `20261128180000_oiam_aufdecken_am_ende.sql` + Seed ebenfalls eingespielt; die anschließende Klarheits-Durchsicht mit 401 aktiven Fragen wurde vom neuen Katalog abgelöst). Multiplayer via Supabase Realtime + DB-Tabellen.
**Beta-Bereich** (Hub-Kategorie `beta`, `gate: true` → nur verifizierte/Support/Dev-Konten; `beta-guard.js` mit `data-roles="dev,support,verified"`; DevArena-Karte; `noindex`, nicht in der Sitemap), Stand 29.11.2026: One in a Million (siehe oben), Solitär (am 29.11.2026 komplett neu gebaut; Klondike 1/3 Karten, servergeprüfte Bestenliste über das unveränderte Schema `68_solitaire.sql`), Minesweeper (Solo + Räume für Freunde, `ENABLED = true`; Felder immer ohne Raten lösbar, Migration `20261128190000_minesweeper_ohne_raten.sql` eingespielt am 28.11.2026), Schiffe versenken (Lobby mit Items-Schalter; Migration `20261129150000_battleships_items.sql` auf dem Pi eingespielt am 29.11.2026, Backup `~/backups/spioniro-vor-battleships-items-20261129.dump`), Poker.

Levelsystem (XP aus Dailies und Rekorden, Werktags-Streak, Minigolf-Bälle/-Spuren, Billard-Queues, Profilrahmen; Schema `88_progression.sql`, Migration `20261128200000_levelsystem.sql` auf dem Pi eingespielt am 28.11.2026 und `20261128210000_levelsystem_katalog.sql` (Battle-Pass-Katalog) ebenfalls, `20261128220000_levelsystem_rahmen_listen.sql` (Rahmen in Listen) eingespielt am 29.11.2026, `20261129120000_levelsystem_rahmen_automatisch.sql` eingespielt am 29.11.2026; Website seit 02.12.2026 live (v368)).

Admin-Konsole v2 (Aktivität wie GitHub, Lobby-Archiv aller Spiele, Konten löschen, Secret-Codes für eigene Minigolf-Bälle/Profilbilder; Schema `89_admin_konsole.sql`, Migration `20261129130000_admin_konsole.sql` eingespielt am 29.11.2026; Fix Belohnungs-Profilbilder > 64 KB per `20261130120000_belohnungs_profilbild_groesse.sql` eingespielt am 30.11.2026; Website seit 02.12.2026 live (v368)).

**Rollen (Anzeige seit 01.12.2026; die Schlüssel in `accounts.role` bleiben unverändert):**
`verified` = **Beta-Tester** (Beta-Spiele, Schach-Analyse, eigene Profilbilder; für andere nie sichtbar, nur in den eigenen Einstellungen),
`support` = **Verifiziert** (blauer Instagram-Haken neben dem Namen + Alpha-Spiele/DevArena), `dev` = **Admin** (ADMIN-Abzeichen + Haken; Anzeige seit 04.12.2026, besitzt automatisch jede Belohnung – Migration `20261204130000_admin_belohnungen.sql`, auf dem Pi eingespielt am 05.12.2026). Am selben Tag nachgeholt: `20261128120000_chat_typing.sql` („tippt gerade …“).
Der Haken wird nur bei der Datenbank-Markierung `support`/`developer` gezeichnet (`player-identity.js`, `visibleBadges`).
Wenn in Doku/Kommentaren „verifizierte Konten“ für die Beta steht, sind Beta-Tester gemeint.

## Frühere Befunde (historischer Stand vom 24. Juni 2026)

Die folgende Liste ist historisch. Aktuelle Prüfungen siehe `package.json`.

- **P0** `npm run ci:check` → fehlendes `scripts/ci-check.js` (**BUG-001**).
- **P0** `sw.js` precached nicht existente `apple-touch-icon.svg` → `addAll` kann
  komplett scheitern (**BUG-002**).
- **P0** `env.js` ist getrackt trotz `.gitignore` → Anon-Key in Git-Historie (**BUG-005/006**).
- **P1** Memory + Casino-Spiele fehlen im SW-Precache → offline kaputt (**BUG-003**).
- **P1** Tote Netlify-Redirects (Catch-all vor spezifischen Regeln) (**BUG-004**) –
  erledigt 24.11.2026: Catch-all entfernt, eigene `404.html`.
- **P1** Drei überlappende DB-Schema-Quellen (**TD-001**); RLS nur im Backend prüfbar (**TD-005**).

## Offene Aufgaben

Aufgaben als GitHub-Issues oder Markdown im Repository führen. Frühere Befunde
mit ihren IDs bleiben in `PROJECT_HEALTH_REPORT.md` und `CODE_AUDIT.md` erhalten.

## Entwicklungsregeln (für Claude in diesem Repo)

1. **Erst analysieren, dann ändern.** Nichts löschen ohne Plan (`CLEANUP_PLAN.md`).
2. **Neue Probleme** als GitHub-Issue oder Markdown-Aufgabe im Repository erfassen.
3. **Bei Spiel-/Asset-Änderung** `sw.js`-Precache (+ Version hochzählen) und
   `netlify.toml` mitpflegen. Jede neue `sw.js`-Version bekommt einen Eintrag in
   `changelog.js` (Einstellungen → Versionsverlauf; `npm run ci:check` prüft das).
   Neue Seiten/Spiele zusätzlich in `scripts/seo-pages.mjs` eintragen + `npm run seo:sync`.
8. **DB-Änderungen, die Clients brechen können** (Rechte entziehen, Policies schließen),
   als zwei Migrationen ausrollen: erst ergänzen → Website veröffentlichen → dann schließen
   (Muster: `supabase/migrations/20261124120000_sicherheit_teil1.sql` / `…_teil2.sql`).
4. **Keine Secrets committen**; `env.js` bleibt lokal (Vorlage: `env.example.js`).
5. **Port 3000** überall; Tests/Smoketests dagegen laufen lassen.
6. **Architekturentscheidungen** in `PROJEKT_DOKUMENTATION.md` oder einem dort verlinkten Repository-Dokument festhalten.
7. **Commits/Doku auf Deutsch**, knapp und mit Bezug zur Task-ID (z.B. „fix(sw): BUG-002 …").

## Begleitberichte (Repo-Root)

- `PROJECT_HEALTH_REPORT.md` — aktueller Gesundheitsstatus & Reihenfolge.
- `CODE_AUDIT.md` — Codequalität/Security mit P0–P3.
- `CLEANUP_PLAN.md` — Aufräum-Maßnahmen (was/warum/Risiko).
- `PROJECT_MASTER_REPORT.md` — Gesamtbericht aus der Erstanalyse.
