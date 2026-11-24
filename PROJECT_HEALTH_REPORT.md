# PROJECT HEALTH REPORT — Spioniro Platform

> Historischer Bericht vom 24. Juni 2026. Die externe Dokumentationskopplung wurde
> am 7. November 2026 aufgehoben. Aktueller Einstieg: [Projektdokumentation](PROJEKT_DOKUMENTATION.md).
> Frühere Befunde und Kennzahlen unten bleiben als historische Bestandsaufnahme erhalten.
>
> **Nachtrag 24.11.2026:** Sicherheits- und SEO-Prüfung (33 Punkte) mit Umsetzung und
> neuen Aufgaben SEC-005/006, OPS-001, SEO-001: [docs/SEO_UND_SICHERHEIT.md](docs/SEO_UND_SICHERHEIT.md).
> Am selben Tag live ausgerollt (Migration Teil 1 → Website v345 → Teil 2) und geprüft.

**Stand:** 2026-06-24 · **Branch:** `main` · **Letzter Commit:** `d0e7e78`

Gesundheitsbericht der Plattform. Jedes hier genannte Problem existiert **zusätzlich
als einzelne Aufgabe** in der damaligen externen Dokumentation. Die Liste unten
bewahrt die Aufgaben unabhängig im Repository. **Es wurde kein Produktivcode
geändert und nichts gelöscht** — nur Doku/Konfiguration (Vault, `.vscode/`,
`CLAUDE.md`, Berichte) wurde angelegt.

> Begleitdokumente: `CODE_AUDIT.md` (P0–P3) · `CLEANUP_PLAN.md` · `CLAUDE.md` ·
> `PROJECT_MASTER_REPORT.md` · [Projektdokumentation](PROJEKT_DOKUMENTATION.md).

---

## 1. Projektstatus

| Bereich | Bewertung | Begründung |
|---------|-----------|-----------|
| Funktion (online) | 🟢 gut | Hub + Spiele live; Supabase-Backend, Realtime-MP |
| Sicherheit | 🟡 mittel | Architektur sauber (Anon-Key+RLS+RPCs), **aber** `env.js` getrackt → Key in Historie; RLS nicht automatisiert verifiziert |
| Offline/PWA | 🟡 mittel | SW solide, aber Precache unvollständig (Memory/Casino) + 404-Eintrag |
| CI/Tests | 🔴 schwach | `ci-check.js` fehlt, kein CI-Workflow, Smoketest verwaist |
| Wartbarkeit | 🟡 mittel | sehr große Monolith-Dateien; 3 Schema-Quellen; Doku jetzt stark |
| Dokumentation | 🟢 gut | vollständiger Obsidian-Vault + Projektverwaltung neu aufgesetzt |

**Gesamteindruck:** Solide, funktionierende Plattform mit guter Architektur und
jetzt exzellenter Doku. Die Risiken liegen in **Betriebssicherheit (Key/RLS)**,
**Offline-Konsistenz** und **fehlender CI** — alles gezielt behebbar.

## 2. Gefundene Probleme (alle als Vault-Tasks angelegt)

| ID | Prio | Titel | Kategorie |
|----|------|-------|-----------|
| BUG-001 | P0 | `ci:check` ruft fehlendes `scripts/ci-check.js` | Bug |
| BUG-002 | P0 | SW precached nicht existente `apple-touch-icon.svg` | Bug |
| BUG-005 | P0 | `env.js` getrackt trotz `.gitignore` (Key in Historie) | Bug |
| BUG-003 | P1 | Memory/Casino fehlen im SW-Precache (Offline-Lücke) | Bug |
| BUG-004 | P1 | Tote Netlify-Redirects (Reihenfolge) – **erledigt 24.11.2026** (Catch-all entfernt, `404.html`) | Bug |
| BUG-006 | P1 | Supabase-Anon-Key in Git-Historie → rotieren | Bug |
| TD-001 | P1 | Drei überlappende DB-Schema-Quellen | Tech Debt |
| TD-005 | P1 | RLS/RPC nur im Backend verifizierbar | Tech Debt |
| TD-002 | P2 | `innerHTML`/XSS-Oberfläche (~230 Stellen) | Tech Debt |
| TD-003 | P2 | Console-Noise in Produktion | Tech Debt |
| TD-004 | P2 | Monolithische Spieldateien (bis 163 KB) | Tech Debt |
| FEAT-001 | P2 | Battleships fertigstellen | Feature |
| FEAT-002 | P2 | Skyward Defense aus Beta überführen | Feature |
| TODO-002 | P2 | TurboRush-Testseiten aus Deploy-Pfad – **teilweise 24.11.2026** (404 per `netlify.toml`) | Todo |
| TD-006 | P3 | Inkonsistente Dev-Ports (3000/5500/3100) | Tech Debt |
| TD-007 | P3 | `readme.md`-Drift (nennt fehlende CI) | Tech Debt |
| TODO-001 | P3 | Verwaiste `update-notify.js` klären | Todo |
| TODO-003 | P3 | Smoketest `_tt.mjs` integrieren – **erledigt 24.11.2026** (`npm run test:smoke`) | Todo |
| TODO-004 | P3 | Asset-Naming `spike`/`spikes` | Todo |
| TODO-005 | P3 | TODO/FIXME-Marker im Code verfolgen | Todo |

## 3. Kennzahlen

| Kennzahl | Wert |
|----------|------|
| **Aufgaben gesamt** | **20** |
| davon Bugs | 6 |
| davon Technical Debt | 7 |
| davon Features | 2 |
| davon To-Dos | 5 |
| **P0 (kritisch)** | **3** |
| P1 (wichtig) | 5 |
| P2 (sinnvoll) | 6 |
| P3 (optional) | 6 |
| Eigener Code (LOC, ohne node_modules/.obsidian) | ~34.400 |
| JS-Dateien (eigener Code) | 88 |
| Spiele-Ordner | 11 (+ 14 Casino-Unterspiele) |
| Vault-Seiten gesamt | 22 Wissens- + 20 Task-Notizen + Dashboard |

## 4. Kritische Risiken (P0)

1. **`env.js` in Git-Historie (BUG-005/006).** `.gitignore` greift nicht, weil die
   Datei seit Initial Commit getrackt ist → Anon-Key versioniert. Mitigiert durch
   RLS, aber unsauber. **Aktion:** untracken, `env.example.js`, Key rotieren, RLS prüfen.
2. **SW-Precache 404 (BUG-002).** `apple-touch-icon.svg` fehlt → `cache.addAll()`
   ist atomar und kann die gesamte Offline-Installation kippen. **Aktion:** eine Zeile.
3. **CI tot (BUG-001).** `ci-check.js` fehlt → keinerlei automatische Konsistenzwache
   (genau die hätte BUG-002/003 verhindert). **Aktion:** Script wiederherstellen.

## 5. Verbesserungsvorschläge

- **Konsistenz automatisieren:** `scripts/ci-check.js` als Wächter (Precache ↔ Hub-
  Links ↔ Redirects). Verhindert künftige Drift-Bugs strukturell.
- **Eine Schema-Quelle:** `SETUP_COMPLETE.sql` kanonisch, Rest nach `supabase/archive/`
  (mit Diff). RLS per Supabase-Advisors verifizieren und in `PROJEKT_DOKUMENTATION.md` festhalten.
- **PWA vervollständigen:** Precache an reale Routen koppeln (Memory + Casino).
- **Aufräumen ohne Risiko:** Test-Artefakte verschieben (nicht löschen), Ports
  vereinheitlichen, verwaiste Dateien klären.
- **Doku-Disziplin:** Neue Probleme als GitHub-Issues oder Markdown im Repository
  erfassen (Workflow in `CLAUDE.md`).

## 6. Empfohlene Reihenfolge der Abarbeitung

1. **Branch** `chore/health` anlegen.
2. **P0-Sofortblock (klein, hoher Nutzen):**
   BUG-002 (SW-Zeile) → BUG-001 (`ci-check.js` oder Script entfernen) →
   BUG-005 (`git rm --cached env.js` + `env.example.js`).
3. **P1-Sicherheit/Offline:** BUG-006 (Key rotieren nach RLS-Check TD-005) →
   BUG-003 (Precache) → BUG-004 (Redirects).
4. **P1-DB:** TD-001 Schema-Konsolidierung **mit Diff-Beleg**.
5. **P2:** TODO-002 (Testseiten verschieben), TD-002 (XSS in Online-Namen),
   FEAT-001/FEAT-002 nach Bedarf.
6. **P3:** Politur (Ports, Readme, Naming, TODO-Marker, `update-notify.js`).

> Die Aufgaben-IDs und Kurzbeschreibungen stehen in Abschnitt 2 dieses Berichts.
> **Nichts davon wurde ausgeführt — dies ist der Status- und Maßnahmenbericht.**
