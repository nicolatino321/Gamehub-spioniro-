# PROJECT MASTER REPORT — Spioniro Game Platform

> Historischer Bericht vom 24. Juni 2026. Die externe Dokumentationskopplung wurde
> am 7. November 2026 aufgehoben. Aktueller Einstieg: [Projektdokumentation](PROJEKT_DOKUMENTATION.md).
> Frühere Befunde und Kennzahlen unten bleiben als historische Bestandsaufnahme erhalten.

**Stand:** 2026-06-24 · **Branch:** `main` · **Letzter Commit:** `d0e7e78`

Gesamtbericht zur Analyse, Dokumentation und Aufräum-Planung der Plattform.
Dies ist ein **Bericht & Plan** — es wurde **kein Code geändert und nichts gelöscht**.

> Begleitdokumente:
> [`CODE_AUDIT.md`](CODE_AUDIT.md) (Codequalität P0–P3) ·
> [`CLEANUP_PLAN.md`](CLEANUP_PLAN.md) (Aufräum-Maßnahmen) ·
> [Projektdokumentation](PROJEKT_DOKUMENTATION.md) (eigenständiges Markdown).

---

## 1. Aktuelle Situation

### Was ist das?
Eine **statische, PWA-fähige Multi-Game-Plattform** unter `spioniro.de`. Reines
**Vanilla JS/HTML/CSS ohne Build-Schritt**; das Frontend spricht direkt mit
**Supabase** (Postgres + RPC + Realtime + RLS), Hosting & Routing über **Netlify**.

### Kennzahlen
| Größe | Wert |
|-------|------|
| Spiele-Ordner | 11 (`spioniro, uno, turborush, casino, suika, memory, chess, quoridor, battleships, skyward-defense, devarena`) |
| Casino-Unterspiele | 14 Ordner (13 im Casino-Hub verlinkt) |
| JS-Dateien (eigener Code) | 88 |
| HTML-Dateien | 31 |
| SQL-Dateien | 11 (3 sich überlappende Schema-Quellen) |
| Doku (Obsidian-Vault) | 22 Seiten, voll vernetzt |
| Build-System | **keines** (statische Auslieferung) |
| Auth | Eigenbau: Username + 4-Zeichen-Code (bcrypt serverseitig) |

### Reifegrad
- **Stark:** Sicherheitsarchitektur (Anon-Key + RLS + `SECURITY DEFINER`-RPCs),
  saubere PWA-Cache-Strategie pro Ressourcentyp, durchdachtes Theming, bereits
  **vorhandene, hochwertige Doku** im Vault.
- **Schwach:** Kein funktionierendes CI (`ci-check.js` fehlt), Drift zwischen
  Code und Konfiguration (SW-Precache, Redirects, Schema-Dateien), Test-Artefakte
  im Deploy-Pfad.

### Status der Dokumentationsaufgabe (Phasen 1–8)
| Phase | Ergebnis | Status |
|-------|----------|--------|
| 1 Analyse | dieser Bericht + Audit | ✅ |
| 2 Architektur-Doku | [Projektdokumentation](PROJEKT_DOKUMENTATION.md) (ersetzt externen Verweis) | ✅ (vorhanden, verifiziert) |
| 3 Obsidian-Vault | 22 Seiten, Wikilinks, Home-Hub | ✅ (vorhanden, verifiziert) |
| 4 VS-Code-Integration | damalige Editor-Einstellungen (historisch) | ✅ (vorhanden) |
| 5 Obsidian-Plugins | damalige Plugin-Dokumentation (historisch) | ✅ (vorhanden) |
| 6 Cleanup-Plan | [`CLEANUP_PLAN.md`](CLEANUP_PLAN.md) | ✅ (Plan, nichts gelöscht) |
| 7 Code-Audit | [`CODE_AUDIT.md`](CODE_AUDIT.md) | ✅ **(in diesem Lauf erstellt)** |
| 8 Abschlussbericht | dieses Dokument | ✅ **(in diesem Lauf erstellt)** |

> Hinweis: Vault & Cleanup-Plan stammten aus einem früheren Lauf und wurden gegen
> den aktuellen Code **verifiziert**. Die zwei zuvor fehlenden, aber bereits
> referenzierten Berichte (Audit + Master-Report) wurden in diesem Lauf ergänzt.

---

## 2. Gefundene Probleme (verdichtet)

Vollständige Liste mit Prioritäten in [`CODE_AUDIT.md`](CODE_AUDIT.md).

| Prio | Problem | Kern |
|------|---------|------|
| **P0** | `package.json → ci:check` ruft fehlendes `scripts/ci-check.js` | CI tot |
| **P0** | `sw.js` precached fehlende `apple-touch-icon.svg` → `addAll` kann komplett scheitern | Offline-Risiko |
| **P1** | Memory + viele Casino-Spiele **nicht** im SW-Precache, obwohl live verlinkt | Offline-Lücke |
| **P1** | `netlify.toml`: `/*`-Catch-all **vor** spezifischen Redirects → toter Code | Wartungsfalle |
| **P1** | 3 überlappende DB-Schema-Quellen (SETUP_COMPLETE / casino-SQL / setup.sql) | Drift |
| **P1** | `env.js` gitignored → Deploy/Klon ohne Config; Sicherheit hängt 100 % an RLS | Konfig/Sicherheit |
| **P2** | ~230 `innerHTML`, Console-Noise, 163-KB-Monolith `skyward-defense/game.js` | Qualität |
| **P3** | `readme.md` nennt nicht existente `ci.yml`; Asset-Naming `spike/spikes` | Doku/Politur |

---

## 3. Verbesserungsvorschläge

1. **CI reaktivieren (P0):** `scripts/ci-check.js` schreiben, das (a) jede Datei im
   SW-`PRECACHE` auf Existenz prüft, (b) im Hub verlinkte Spiele gegen den Precache
   abgleicht, (c) `netlify.toml`-Redirect-Reihenfolge validiert. Dann optional
   `.github/workflows/ci.yml`, die `npm run ci:check` ausführt.
2. **PWA konsistent machen (P0/P1):** `apple-touch-icon.svg`-Zeile fixen,
   Precache-Liste an reale Routen angleichen (Memory + Casino-Spiele).
3. **Redirects entrümpeln (P1):** Spezifische Regeln vor `/*` ziehen oder die
   redundanten 200-Rewrites entfernen.
4. **DB-Single-Source (P1):** `SETUP_COMPLETE.sql` als Quelle der Wahrheit,
   übrige SQL nach `supabase/archive/` (erst nach Diff). Supabase-Advisors prüfen.
5. **Konfig reproduzierbar (P1):** `env.example.js` committen + Setup-Schritt.
6. **Aufräumen ohne Risiko (P2):** Test-Artefakte aus dem Deploy-Pfad nehmen
   (verschieben, nicht löschen) — Details im Cleanup-Plan.

---

## 4. Neue Zielstruktur

Vollständig in [`CLEANUP_PLAN.md`](CLEANUP_PLAN.md) Abschnitt D. Kurzfassung:

```
Gamehub-spioniro/
├── index.html, sw.js, manifest.webmanifest   # Hub + PWA
├── account*.js, hub-online.*, *-guard.js      # Core-Module (Root, No-Build)
├── env.example.js                             # NEU: committen; env.js bleibt gitignored
├── games/
│   ├── <spiel>/                               # eigenständige Spiele
│   └── turborush/dev/                         # Test-/Debug-Seiten hierher (raus aus Deploy)
├── supabase/
│   ├── SETUP_COMPLETE.sql                     # Source of Truth
│   └── archive/                               # setup.sql, fix_*.sql, casino-SQL
├── scripts/
│   ├── ci-check.js                            # WIEDERHERSTELLEN (P0)
│   └── smoketest.mjs                          # ehem. _tt.mjs, Port 3000
├── .github/workflows/ci.yml                   # optional: npm run ci:check
└── PROJEKT_DOKUMENTATION.md                    # unabhängige Dokumentation
```

> Das Bündeln der Core-Module in einen Unterordner bricht alle `<script src>`-Pfade
> (No-Build) → **niedrige Priorität / hohes Risiko**, nur mit projektweitem
> Such-/Ersetz-Durchlauf + grünem Smoketest.

---

## 5. Nächste Schritte (empfohlene Reihenfolge)

1. Branch `chore/cleanup` anlegen, aktuellen Stand committen.
2. **P0 zuerst:** `apple-touch-icon.svg`-Precache-Zeile fixen; `ci-check.js`
   wiederherstellen **oder** Script aus `package.json` entfernen.
3. **P1:** SW-Precache + Redirects bereinigen; `env.example.js` ergänzen;
   Supabase-Advisors-Lauf, Ergebnis in `PROJEKT_DOKUMENTATION.md`.
4. **DB-Konsolidierung** mit Diff-Beleg → `supabase/archive/`.
5. **Aufräumen (verschieben, nicht löschen)** der Test-Artefakte.
6. Optional: Struktur-Umbau (Core-Module), nur mit grünem Smoketest.

---

## 6. Geschätzter Aufwand

| Block | Aufwand | Risiko |
|-------|---------|--------|
| P0 (SW-Zeile + ci-check oder Script entfernen) | 1–3 h | niedrig |
| P1 Precache + Redirects bereinigen | 2–4 h | niedrig–mittel |
| P1 DB-Konsolidierung (mit Diff) | 3–6 h | **mittel–hoch** (Backend) |
| P1 `env.example.js` + RLS-Advisor-Check | 1–2 h | niedrig |
| P2 Aufräumen (Verschieben Test-Artefakte) | 1–2 h | niedrig |
| P2 `innerHTML`/XSS-Härtung (Online-Namen) | 4–8 h | mittel |
| P3 Doku/Naming-Politur | 1 h | sehr niedrig |
| **Summe Kern (P0+P1)** | **~7–15 h** | gemischt |

**Empfehlung:** Mit dem P0-Block starten (geringer Aufwand, hoher Nutzen,
risikoarm). Die DB-Konsolidierung ist der einzige Block mit echtem Backend-Risiko
— hier zwingend mit Diff-Beleg und Advisor-Lauf arbeiten.

> **Es wurde im Rahmen dieser Analyse kein Code geändert und nichts gelöscht.**
> Alle Maßnahmen sind Vorschläge, die nach Freigabe umgesetzt werden können.
