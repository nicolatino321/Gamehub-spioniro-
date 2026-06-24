# CLEANUP_PLAN.md

**Stand:** 2026-06-24 · **Status:** Vorschlag — **es wurde nichts gelöscht.**

Dieser Plan listet Kandidaten zum Löschen, Zusammenführen und für
Strukturverbesserungen. Jeder Eintrag nennt **Was**, **Warum**, **Risiko** und
**Betroffene Dateien**. Erst nach ausdrücklicher Freigabe umsetzen.

> Querverweise: Sicherheit/Code-Details in [`CODE_AUDIT.md`](CODE_AUDIT.md),
> Gesamtbild in [`PROJECT_MASTER_REPORT.md`](PROJECT_MASTER_REPORT.md),
> Doku im Vault `docs/obsidian-vault/`.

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

### A2 — Verwaister Smoketest `_tt.mjs`
- **Was:** `_tt.mjs` im Repo-Root.
- **Warum:** Playwright-Layout-Smoketest, **nicht** in `package.json` referenziert,
  hartkodierter Port **3100** (≠ `npm run serve` = 3000) → läuft so nie grün.
- **Risiko:** Niedrig. Enthält nützliche Test-Logik.
- **Empfehlung:** **Verschieben** nach `scripts/smoketest.mjs`, Port auf 3000
  angleichen, `package.json`-Script `"test:smoke"` ergänzen. Nicht ersatzlos löschen.
- **Betroffen:** `_tt.mjs`, `package.json`.

### A3 — Playwright-Profilordner (lokaler Müll)
- **Was:** `playwright_chromiumdev_profile-*` (zwei Ordner im Arbeitsbaum).
- **Warum:** Temporäre Browser-Profile; bereits in `.gitignore`.
- **Risiko:** Keins (nicht getrackt).
- **Empfehlung:** Lokal löschen (`rm -rf`); kein Repo-Effekt.
- **Betroffen:** nur Arbeitsverzeichnis.

---

## B) Zusammenführen

### B1 — Verstreute READMEs in den Vault
- **Was:** `readme.md` (Root), `games/chess/README.md`, `supabase/EXPORT_GUIDE.md`.
- **Warum:** Überlappende/teils veraltete Doku (z.B. behauptet `readme.md`
  `.github/workflows/ci.yml`, das fehlt). Single-Source ist jetzt
  `docs/obsidian-vault/`.
- **Risiko:** Mittel — `readme.md` ist der GitHub-Einstieg. **Nicht löschen**,
  sondern auf den Vault **verweisen** und Inhalte dorthin überführen.
- **Empfehlung:** `readme.md` auf Kurzfassung + Link zu `docs/obsidian-vault/Home.md`
  reduzieren; spielspezifische Infos in die jeweilige `spiele/`-Note übernehmen.
- **Betroffen:** `readme.md`, `games/chess/README.md`, Vault-Seiten.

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
  (bereits in [[Datenbank]] vermerkt).
- **Betroffen:** `supabase/setup.sql`.

---

## C) Zu prüfen (KEINE Löschempfehlung ohne Klärung)

### C1 — `spike.svg` vs. `spikes.svg` (Skyward)
- **Befund:** **Beide** werden in `config.js` referenziert (`spike` 11×,
  `spikes` 2×) → **kein** sicheres Duplikat. Es sind vermutlich zwei verschiedene
  Türme/Stufen.
- **Empfehlung:** **Behalten.** Nur Namensklarheit prüfen (Verwechslungsgefahr).
- **Betroffen:** `games/skyward-defense/assets/towers/spike.svg`, `spikes.svg`.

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
├── docs/
│   ├── .obsidian/                # Obsidian-Config (Git-Plugin vorhanden)
│   └── obsidian-vault/           # zentrale Doku (dieser Vault)
└── readme.md                     # Kurzfassung → verweist auf Vault (B1)
```

> ⚠️ Das Verschieben der Core-Module (`src-core/`) bricht **alle** `<script src>`-
> Pfade in Hub + Spielen. Nur mit projektweitem Such-/Ersetz-Durchlauf und Test.
> **Geringer Nutzen / hohes Risiko** bei einem No-Build-Setup → optional, niedrige Prio.

---

## E) Reihenfolge & Sicherheitsnetz

1. **Vorher:** Branch anlegen (`chore/cleanup`), alles committen.
2. **Zuerst risikolos:** A3 (lokale Profile), A1/A2 (verschieben statt löschen).
3. **Dann Doku:** B1 (READMEs → Vault verweisen).
4. **Dann DB mit Diff-Beleg:** B2, B3, C2 → `supabase/archive/`.
5. **Optional/spät:** D (Strukturumbau) — nur mit grünem Smoketest.
6. **Nie ohne Beleg löschen.** Im Zweifel **archivieren statt entfernen.**

**Nichts an Phase 6 wurde ausgeführt — dies ist ausschließlich der Plan.**
