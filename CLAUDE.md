# CLAUDE.md — Projektreferenz für Spioniro Platform

Zentrale Referenz für Claude/CLI-Sessions in diesem Repo.

> **📍 Obsidian-Vault liegt in iCloud (Single Source of Truth), NICHT im Repo.**
> **Vault-Root (= dieser Ordner ist der Vault):**
> `C:\Users\Nico\iCloudDrive\iCloud~md~obsidian\Gamehub-Spioniro`
> (= der von der Obsidian-App genutzte iCloud-Ordner → auf PC **und** Handy sichtbar.)
> Einstieg `Home.md`, Taskboard `Project Dashboard.md`, Wichtigste Seiten
> `Funktionsweise.md` + `Design-System.md`, Aufgaben unter `Project Management\`
> (Bugs/Features/Technical Debt/Todo). Die Seiten liegen **direkt im Vault-Root**
> (kein `obsidian-vault\`-Unterordner). Der frühere `docs/`-Ordner im Projekt
> existiert nicht mehr. Wenn du (Claude) die Doku/Aufgaben brauchst, lies/schreibe
> direkt unter diesem iCloud-Pfad. Hinweis: iCloud lagert Dateien manchmal aus
> (dataless) — dann erst Download anstoßen/erneut lesen.
> Bearbeitung durch den User: Obsidian-App (PC + Handy) über iCloud-Sync.

## Projektbeschreibung

Statische, **PWA-fähige Multi-Game-Plattform** unter `spioniro.de`. Reines
**Vanilla JS/HTML/CSS ohne Build-Schritt**. Das Frontend spricht direkt mit
**Supabase** (Postgres + RPC + Realtime + RLS); Hosting & Routing über **Netlify**.
Ein Hub (`index.html`) verlinkt eigenständige Spiele unter `games/<name>/`.

## Architektur (Kurz)

- **Hub** `index.html` — Startseite, Theming, Online-Counter, Account-Overlay.
- **Spiele** `games/<name>/` — eigenständig, binden geteilte Core-Module bei Bedarf ein.
- **Core-Module (Repo-Root):** `account.js`, `account-ui.js`, `hub-online.js`,
  `theme-guard.js`, `beta-guard.js`, `update-notify.js`, `no-zoom.js`, `sw.js`,
  `cartoon.css` + `cartoon.js` (Cartoon-Design-System, `--c-*`-Tokens, `window.SpioniroUI`;
  synchron im `<head>` jeder Seite — siehe ADR-009), `icons.js` (eigene SVG-Icons/-Avatare +
  Emoji-Ersetzer; keine Emojis im UI, statisch `<i data-ic="name">`), `cartoon-legacy.css`
  (Design-Brücke für Seiten ohne `<html data-c-native>`), Schriften in `/fonts` — siehe ADR-010.
- **Hub-Spieleliste:** Konfig-Arrays `CATEGORIES`/`GAMES` im Inline-Script von `index.html`.
- **Backend:** Supabase-RPCs (`SECURITY DEFINER`) + RLS. Schema-Quelle:
  `supabase/SETUP_COMPLETE.sql` (siehe Vault [[Datenbank]]).
- **Auth:** Eigenbau — Username + 4-Zeichen-Code (bcrypt serverseitig), kein Mail/Passwort.
- **PWA:** `sw.js` (Service Worker, network-first für HTML, cache-first für Assets)
  + `manifest.webmanifest`.

Details + Mermaid-Diagramme: `docs/obsidian-vault/Architektur.md`.

## Ordnerstruktur

```
/                       Hub + Core-Module + PWA (index.html, sw.js, account*.js, *-guard.js)
games/<spiel>/          eigenständige Spiele (spioniro, uno, turborush, casino, suika,
                        memory, chess, quoridor, battleships*, skyward-defense†, devarena†)
games/casino/<spiel>/   14 Casino-Unterspiele + shared/ (bank, cards, chips, online …)
games/turborush/src/    ES-Module-Aufbau (Zielmuster für Modularisierung)
supabase/               SQL-Setup/-Migrationen (SETUP_COMPLETE.sql = Source of Truth)
scripts/                Hilfsskripte (create_github_repo.ps1; ci-check.js fehlt – BUG-001)
.vscode/                Workspace-Konfig (in .gitignore → lokal)

# Obsidian-Vault liegt AUSSERHALB des Repos in iCloud (siehe Kasten oben):
# C:\Users\Nico\iCloudDrive\iCloud~md~obsidian\Gamehub-Spioniro\ (Vault-Root: Home.md, Funktionsweise.md, Design-System.md, Project Management/)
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
  `innerHTML` (XSS → TD-002).
- **Sprache:** UI/Doku/Commits auf Deutsch (bestehende Konvention).

## Aktive Features (Live im Hub)

Spioniro · Color Clash (UNO) · Turbo Rush (3D-Rennen, MP) · Casino (13 Spiele) ·
Suika · Memory. Multiplayer via Supabase Realtime + DB-Tabellen.

## Bekannte Probleme (Auszug — vollständig im [[Project Dashboard]])

- **P0** `npm run ci:check` → fehlendes `scripts/ci-check.js` (**BUG-001**).
- **P0** `sw.js` precached nicht existente `apple-touch-icon.svg` → `addAll` kann
  komplett scheitern (**BUG-002**).
- **P0** `env.js` ist getrackt trotz `.gitignore` → Anon-Key in Git-Historie (**BUG-005/006**).
- **P1** Memory + Casino-Spiele fehlen im SW-Precache → offline kaputt (**BUG-003**).
- **P1** Tote Netlify-Redirects (Catch-all vor spezifischen Regeln) (**BUG-004**).
- **P1** Drei überlappende DB-Schema-Quellen (**TD-001**); RLS nur im Backend prüfbar (**TD-005**).

## Offene Aufgaben

Kanonische Quelle: `docs/obsidian-vault/Project Management/` (Einzel-Notizen
`BUG-/TD-/FEAT-/TODO-`), aggregiert auf `Project Dashboard.md`. Schnelle
Checklisten-Sicht: `Offene Aufgaben.md`.

## Entwicklungsregeln (für Claude in diesem Repo)

1. **Erst analysieren, dann ändern.** Nichts löschen ohne Plan (`CLEANUP_PLAN.md`).
2. **Jedes neu gefundene Problem** wird als Task-Datei unter `Project Management/`
   angelegt (Schema in `Project Management/README`), nicht nur im Fließtext erwähnt.
3. **Bei Spiel-/Asset-Änderung** `sw.js`-Precache (+ Version hochzählen) und
   `netlify.toml` mitpflegen.
4. **Keine Secrets committen**; `env.js` bleibt lokal (Vorlage: `env.example.js`).
5. **Port 3000** überall; Tests/Smoketests dagegen laufen lassen.
6. **Architekturentscheidungen** in `docs/obsidian-vault/Entscheidungen.md` (ADR) festhalten.
7. **Commits/Doku auf Deutsch**, knapp und mit Bezug zur Task-ID (z.B. „fix(sw): BUG-002 …").

## Begleitberichte (Repo-Root)

- `PROJECT_HEALTH_REPORT.md` — aktueller Gesundheitsstatus & Reihenfolge.
- `CODE_AUDIT.md` — Codequalität/Security mit P0–P3.
- `CLEANUP_PLAN.md` — Aufräum-Maßnahmen (was/warum/Risiko).
- `PROJECT_MASTER_REPORT.md` — Gesamtbericht aus der Erstanalyse.
