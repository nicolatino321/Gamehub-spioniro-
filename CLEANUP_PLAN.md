# CLEANUP_PLAN.md

> Historischer Bericht vom 24. Juni 2026. Die externe Dokumentationskopplung wurde
> am 7. November 2026 aufgehoben. Aktueller Einstieg: [Projektdokumentation](PROJEKT_DOKUMENTATION.md).
> Frühere Befunde und Kennzahlen unten bleiben als historische Bestandsaufnahme erhalten.

**Stand:** 2026-06-24 · **Status:** Vorschlag — **es wurde nichts gelöscht.**

Dieser Plan listet Kandidaten zum Löschen, Zusammenführen und für
Strukturverbesserungen. Jeder Eintrag nennt **Was**, **Warum**, **Risiko** und
**Betroffene Dateien**. Erst nach ausdrücklicher Freigabe umsetzen.

> Querverweise: Sicherheit/Code-Details in [`CODE_AUDIT.md`](CODE_AUDIT.md),
> Gesamtbild in [`PROJECT_MASTER_REPORT.md`](PROJECT_MASTER_REPORT.md),
> Doku in [PROJEKT_DOKUMENTATION.md](PROJEKT_DOKUMENTATION.md).

---

## A) Löschen (Kandidaten)

### A1 — TurboRush Test-/Dev-Artefakte im Prod-Verzeichnis
- **Was:** `games/turborush/test.html`, `test-geometry.html`, `test-preview.html`,
  `seed-lab.html` sowie `src/seed-test.js`, `src/geometry-test.js`,
  `src/seed-lab.js`, `src/track-preview.js`.
- **Warum:** Reine Entwicklungs-/Debug-Seiten. Nicht im SW-Precache, nicht im
  Hub verlinkt, kein Netlify-Redirect. Werden öffentlich mit ausgeliefert.
- **Risiko:** Niedrig. ⚠️ Sie referenzieren sich teils gegenseitig
  (`seed-lab.html` → `src/seed-lab.js` etc.) — **als Gruppe** behandeln, nicht einzeln.
- **Empfehlung:** **Nicht löschen, sondern verschieben** nach
  `games/turborush/dev/` (aus dem Deploy-Pfad nehmen) — sicherer als Löschen,
  Wissen bleibt erhalten.
- **Betroffen:** 8 Dateien unter `games/turborush/`.
- **Stand 24.11.2026:** Teilweise – `test.html`, `test-geometry.html`, `test-preview.html` liefert
  `netlify.toml` jetzt mit 404 aus (SEC-004), `seed-lab.html` hat `noindex`. Das Verschieben nach
  `dev/` ist weiter offen (die Testskripte `test:turborush-seed-lab` nutzen die Seiten lokal).

### A2 — Verwaister Smoketest `_tt.mjs`
- **Was:** `_tt.mjs` im Repo-Root.
- **Warum:** Playwright-Layout-Smoketest, **nicht** in `package.json` referenziert,
  hartkodierter Port **3100** (≠ `npm run serve` = 3000) → läuft so nie grün.
- **Risiko:** Niedrig. Enthält nützliche Test-Logik.
- **Empfehlung:** **Verschieben** nach `scripts/smoketest.mjs`, Port auf 3000
  angleichen, `package.json`-Script `"test:smoke"` ergänzen. Nicht ersatzlos löschen.
- **Betroffen:** `_tt.mjs`, `package.json`.
- **Erledigt 24.11.2026:** per `git mv` nach `scripts/smoketest.mjs`, Basis-URL als Argument
  (Standard Port 3000), Script `npm run test:smoke`.

### A3 — Playwright-Profilordner (lokaler Müll)
- **Was:** `playwright_chromiumdev_profile-*` (zwei Ordner im Arbeitsbaum).
- **Warum:** Temporäre Browser-Profile; bereits in `.gitignore`.
- **Risiko:** Keins (nicht getrackt).
- **Empfehlung:** Lokal löschen (`rm -rf`); kein Repo-Effekt.
- **Betroffen:** nur Arbeitsverzeichnis.

### A4 — Playwright-Screenshots im Repo-Root — erledigt 24.11.2026
- **Was:** 12 Dateien `playwright-{desktop,phone,small,tablet}-games-casino-{hilo,keno,roulette}-.png` (~2 MB).
- **Warum:** Testausgaben, nirgends referenziert, wurden öffentlich mit ausgeliefert
  (Prüfpunkt „Bilder komprimieren“, docs/SEO_UND_SICHERHEIT.md).
- **Gemacht:** per `git rm` entfernt; `.gitignore` enthält `/playwright-*.png` und `games/*.zip`.

---

## B) Zusammenführen

### B1 — Projektdokumentation unabhängig im Repository führen
- **Was:** `readme.md` (Root), `games/chess/README.md`, `supabase/EXPORT_GUIDE.md`.
- **Warum:** Überlappende und teilweise veraltete Dokumentation.
- **Umsetzung am 7. November 2026:** Zentrale Architektur- und Workflow-Referenz
  ist [PROJEKT_DOKUMENTATION.md](PROJEKT_DOKUMENTATION.md). Der README-Einstieg
  und die spielspezifischen Informationen bleiben erhalten.
- **Betroffen:** README-Einstieg, Entwicklungsreferenz und frühere Berichte.

### B2 — Doppeltes/Teil-Schema im Casino
- **Was:** `games/casino/shared/SUPABASE_SCHEMA.sql` (4 Tabellen) +
  `SUPABASE_MIGRATION_CODE_AND_ROLES.sql` vs. `supabase/SETUP_COMPLETE.sql`
  (14 Tabellen, Obermenge).
- **Warum:** Zwei Quellen fürs DB-Schema → Drift-Gefahr.
- **Risiko:** **Hoch**, wenn falsch gemerged. Die Dateien könnten als
  historische Casino-Migration noch gebraucht werden.
- **Empfehlung:** **Erst diffen** gegen `SETUP_COMPLETE.sql`. Wenn vollständig
  enthalten → Casino-SQL als „archiviert" kennzeichnen (Ordner `supabase/archive/`),
  **nicht** löschen, bis Supabase nachweislich nur aus `SETUP_COMPLETE.sql` gebaut wird.
- **Betroffen:** 2 Dateien in `games/casino/shared/`, `supabase/SETUP_COMPLETE.sql`.

### B3 — Legacy-Setup vs. Vollschema
- **Was:** `supabase/setup.sql` (älter) vs. `supabase/SETUP_COMPLETE.sql`.
- **Warum:** Zwei Setup-Wege, einer maßgeblich.
- **Risiko:** Mittel — evtl. von alten Instanzen referenziert.
- **Empfehlung:** `setup.sql` als **legacy** im Kopf kommentieren oder nach
  `supabase/archive/` verschieben; `SETUP_COMPLETE.sql` als Quelle dokumentieren
  (bereits in `supabase/schema/README.md` vermerkt).
- **Betroffen:** `supabase/setup.sql`.

---

## C) Zu prüfen (KEINE Löschempfehlung ohne Klärung)

### C1 — `spike.svg` vs. `spikes.svg` (Skyward) — erledigt (17.11.2026)
- **Erledigt durch Neubau:** Skyward Defense wurde vollständig neu entwickelt
  (siehe [docs/SKYWARD_DEFENSE.md](docs/SKYWARD_DEFENSE.md)). Entfernt wurden die
  alten Dateien `games/skyward-defense/game.js`, `towers.js`, `config.js` und der
  Ordner `assets/` (22 SVGs). Keine Datei außerhalb des Spielordners referenzierte
  sie; Sitemap, Service Worker und Netlify-Routing enthielten sie nicht. Die alte
  Version bleibt über die Git-Historie wiederherstellbar.

### C2 — `fix_*.sql` Migrationen
- **Befund:** `supabase/fix_admin_list_ambiguous.sql`, `fix_chess_*.sql` sind
  punktuelle Hotfixes. Möglicherweise schon in `SETUP_COMPLETE.sql` enthalten.
- **Empfehlung:** Diffen; falls enthalten → nach `supabase/archive/`. Sonst behalten.

---

## D) Strukturverbesserungen — Zielstruktur

```
Gamehub-spioniro/
├── public/ (optional)            # statische Wurzel klarer trennen …
│   └── … (oder beim Flat-Layout bleiben — Netlify publish=".")
├── src-core/                     # Core-Module bündeln (heute im Root verstreut)
│   ├── account.js, account-ui.js
│   ├── hub-online.js, hub-online.css
│   ├── beta-guard.js, theme-guard.js, update-notify.js, no-zoom.js
│   └── env.js (NICHT committen)
├── games/                        # wie gehabt
│   └── turborush/dev/            # ← Test-/Debug-Seiten hierher (A1)
├── supabase/
│   ├── SETUP_COMPLETE.sql        # Quelle der Wahrheit
│   └── archive/                  # setup.sql, fix_*.sql, casino-SQL (B2/B3/C2)
├── scripts/
│   ├── ci-check.js               # WIEDERHERSTELLEN (s. CODE_AUDIT P1)
│   ├── smoketest.mjs             # ehem. _tt.mjs (A2)
│   └── create_github_repo.ps1
├── .github/workflows/ci.yml      # WIEDERHERSTELLEN (s. CODE_AUDIT P1)
├── PROJEKT_DOKUMENTATION.md      # eigenständige Architektur- und Workflow-Referenz
└── readme.md                     # Einstieg → verweist auf Projektdokumentation (B1)
```

> ⚠️ Das Verschieben der Core-Module (`src-core/`) bricht **alle** `<script src>`-
> Pfade in Hub + Spielen. Nur mit projektweitem Such-/Ersetz-Durchlauf und Test.
> **Geringer Nutzen / hohes Risiko** bei einem No-Build-Setup → optional, niedrige Prio.

---

## E) Reihenfolge & Sicherheitsnetz

1. **Vorher:** Branch anlegen (`chore/cleanup`), alles committen.
2. **Zuerst risikolos:** A3 (lokale Profile), A1/A2 (verschieben statt löschen).
3. **Dann Doku:** B1 (READMEs → Projektdokumentation verweisen).
4. **Dann DB mit Diff-Beleg:** B2, B3, C2 → `supabase/archive/`.
5. **Optional/spät:** D (Strukturumbau) — nur mit grünem Smoketest.
6. **Nie ohne Beleg löschen.** Im Zweifel **archivieren statt entfernen.**

**Nichts an Phase 6 wurde ausgeführt — dies ist ausschließlich der Plan.**
