# CODE_AUDIT.md

> Historischer Bericht vom 24. Juni 2026. Die externe Dokumentationskopplung wurde
> am 7. November 2026 aufgehoben. Aktueller Einstieg: [Projektdokumentation](PROJEKT_DOKUMENTATION.md).
> Frühere Befunde und Kennzahlen unten bleiben als historische Bestandsaufnahme erhalten.

**Stand:** 2026-06-24 · **Scope:** gesamtes Repo außer `node_modules/` und
damaligen externen Notiz-Plugins (Fremdcode). Befunde sind am realen Code verifiziert
(Stand `main`, Commit `d0e7e78`).

> Querverweise: Aufräum-Maßnahmen in [`CLEANUP_PLAN.md`](CLEANUP_PLAN.md),
> Gesamtbild in [`PROJECT_MASTER_REPORT.md`](PROJECT_MASTER_REPORT.md),
> Architektur/DB in [PROJEKT_DOKUMENTATION.md](PROJEKT_DOKUMENTATION.md).

## Prioritäten-Legende

| Prio | Bedeutung |
|------|-----------|
| **P0** | Kritisch — Funktions-/Sicherheitsbruch, sollte zuerst behoben werden |
| **P1** | Wichtig — spürbarer Defekt oder echtes Risiko |
| **P2** | Sinnvoll — Qualität/Wartbarkeit, kein akuter Schaden |
| **P3** | Optional — Politur, „nice to have" |

---

## P0 — Kritisch

### P0-1 — `package.json` ruft fehlendes Skript `scripts/ci-check.js`
- **Befund:** `"ci:check": "node scripts/ci-check.js"`, aber `scripts/ci-check.js`
  **existiert nicht** (nur `scripts/create_github_repo.ps1`). `npm run ci:check`
  bricht sofort mit „Cannot find module" ab.
- **Wirkung:** Jede CI/Pre-Commit-Absicherung, die darauf baut, läuft ins Leere.
  Das `readme.md` behauptet zudem eine `.github/workflows/ci.yml`, die **fehlt**.
- **Empfehlung:** `scripts/ci-check.js` wiederherstellen (mind. Existenz-Checks für
  SW-Precache-Pfade + HTML-Link-Konsistenz) **oder** das Script aus `package.json`
  entfernen, damit nichts Totes referenziert wird. Siehe Zielstruktur in
  [`CLEANUP_PLAN.md`](CLEANUP_PLAN.md) Abschnitt D.

### P0-2 — Service Worker precached eine nicht existierende Datei
- **Befund:** `sw.js` listet `/apple-touch-icon.svg` im `PRECACHE`, die Datei
  existiert aber nicht (nur `apple-touch-icon.png`).
- **Wirkung:** `cache.addAll()` ist **atomar** — ein einziger 404 lässt die
  **gesamte** `install`-Phase scheitern (`catch` loggt nur). Im schlechtesten Fall
  wird **gar nichts** vorgecacht → Offline-Fähigkeit der PWA teils oder ganz weg.
- **Empfehlung:** Zeile entfernen oder Datei anlegen. Danach P1-1 (Precache-Audit).

---

## P1 — Wichtig

### P1-1 — Live-verlinkte Spiele fehlen im SW-Precache (Offline-Lücke)
- **Befund:** Der Hub (`index.html`) verlinkt **Memory** als „Neu/Live", aber
  weder `/games/memory/` noch `game.js` stehen im `PRECACHE`. Ebenso fehlen viele
  **Casino-Unterspiele**: verlinkt sind 13 (`blackjack, roulette, plinko, mines,
  crash, tower, chicken, hilo, keno, craps, horses, overunder, wheel, poker`),
  vorgecacht nur ein Teil. `battleships` ist im Hub bewusst „in Bearbeitung".
- **Wirkung:** Diese Spiele laden **offline nicht** (PWA-Versprechen verletzt),
  obwohl sie als regulär spielbar präsentiert werden.
- **Empfehlung:** Precache-Liste gegen die real verlinkten Routen abgleichen.
  Idealerweise per `scripts/ci-check.js` (P0-1) automatisiert prüfen, damit das
  nicht erneut driftet.

### P1-2 — Tote / redundante Netlify-Redirects (Reihenfolge)
- **Befund:** In `netlify.toml` steht die Catch-all-Regel
  `from = "/*" → "/index.html" (200)` **vor** den spezifischen Spiel-Redirects
  (turborush, uno, memory, casino/hilo, casino/keno, devarena). Bei Netlify
  **gewinnt die erste passende Regel** → alle danach definierten Redirects sind
  wirkungslos (toter Code).
- **Wirkung:** Heute kein sichtbarer Schaden (die Spielordner existieren physisch
  und `/*` liefert ohnehin `index.html` als SPA-Fallback). Aber: irreführend,
  wartungsgefährlich, und falls je ein echter Rewrite gebraucht wird, greift er
  nicht.
- **Empfehlung:** Spezifische Regeln **vor** `/*` ziehen, oder die redundanten
  200-Rewrites löschen, wenn der SPA-Fallback genügt. Siehe [[Deployment]].

### P1-3 — Doppelte Quelle für das DB-Schema (Drift-Risiko)
- **Befund:** `supabase/SETUP_COMPLETE.sql` (14 Tabellen, Obermenge) vs.
  `games/casino/shared/SUPABASE_SCHEMA.sql` (696 Z.) +
  `SUPABASE_MIGRATION_CODE_AND_ROLES.sql` (309 Z.) vs. `supabase/setup.sql`
  (459 Z., älter). Drei teils überlappende Schema-Quellen.
- **Wirkung:** Ohne eine „Source of Truth" driften RLS/RPCs auseinander; ein
  Setup über die falsche Datei erzeugt ein inkonsistentes Backend.
- **Empfehlung:** `SETUP_COMPLETE.sql` als alleinige Quelle deklarieren (in
  `supabase/schema/README.md` dokumentiert), Rest nach `supabase/archive/` — **erst nach Diff**.
  Vorgehen in [`CLEANUP_PLAN.md`](CLEANUP_PLAN.md) B2/B3/C2.

### P1-4 — `env.js` enthält ausschließlich Browser-Konfiguration
- **Befund:** `env.js` setzt `window.ENV` mit `SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY`.
  Der Publishable Key ist **öffentlich unkritisch**, solange
  **RLS** lückenlos greift (Datei wird ohnehin statisch an jeden Browser
  ausgeliefert).
- **Wirkung/Risiko:** Der Publishable Key ist im Browser absichtlich sichtbar und
  gewährt allein keine Benutzer- oder Adminrechte. Legacy-JWTs und geheime Keys
  dürfen dagegen nicht in ausgelieferten Dateien stehen.
- **Schutz:** `npm run security:check` prüft alle getrackten Textdateien auf JWTs,
  Supabase Secret Keys und private Schlüssel. Zusätzlich müssen die Supabase
  **Security Advisors** regelmäßig geprüft werden. Siehe P1-5.

### P1-5 — RLS/RPC-Sicherheit nicht im Code verifizierbar (nur im Backend)
- **Befund:** Die gesamte Autorisierung (Login per Username+4-Zeichen-Code,
  Highscore-Save, Admin-Aktionen, Casino-Balance) liegt in Supabase-RPCs
  (`SECURITY DEFINER`) und RLS-Policies. Der Client (`account.js`, `*-online.js`,
  Casino-`bank*.js`) ist nur ein dünner Aufrufer. Das ist die **richtige**
  Architektur — aber sie ist nur so sicher wie die Policies, die im Repo als
  SQL liegen, im Betrieb aber abdriften können.
- **Empfehlung (Pflicht-Check):** In Supabase die **Advisors** laufen lassen
  (`get_advisors security`) und für jede Tabelle aus `supabase/schema/README.md` verifizieren:
  RLS aktiv, Schreib-Policies an `auth`/RPC gebunden, kein `service_role`-Pfad im
  Client. Ergebnis in `PROJEKT_DOKUMENTATION.md` festhalten.

---

## P2 — Sinnvoll

### P2-1 — Hohe `innerHTML`-Dichte (XSS-Oberfläche)
- **Befund:** ~230 `innerHTML`-Zuweisungen über die JS-Dateien. Das meiste sind
  statische UI-Templates (unkritisch), aber überall, wo **Nutzereingaben**
  (Usernames, Chat-/Lobby-Namen, Wörter) eingesetzt werden, ist es eine
  potenzielle DOM-XSS-Stelle.
- **Empfehlung:** Stellen mit dynamischem, vom Server/Nutzer stammendem Inhalt
  identifizieren und auf `textContent` bzw. Escaping umstellen. Spez. prüfen:
  Lobby-/Spielernamen-Anzeige in Online-Spielen (`*-online.js`, `net.js`,
  `leaderboard.js`).

### P2-2 — Console-Noise im Produktionscode
- **Befund:** 17 `console.log` (zusätzlich `console.warn` z.B. in `sw.js`/Hub).
- **Empfehlung:** Debug-Logs hinter ein Flag legen oder entfernen. `console.warn`
  für echte Fehlerpfade (SW, Online) ist okay.

### P2-3 — Sehr große monolithische Spieldateien
- **Nachtrag 17.11.2026:** Skyward Defense ist neu und modular aufgebaut
  (`games/skyward-defense/js/`: Simulation, Grafik, Renderer, Klang, UI getrennt).
- **Befund:** `games/skyward-defense/game.js` **163 KB**, `chess/game.js` 62 KB,
  `casino/poker/game.js` 54 KB, `blackjack/game.js` 49 KB, `turborush/game.js`
  48 KB, `suika/game.js` 44 KB. Ein-Datei-Spiele ohne Modul-Split.
- **Wirkung:** Schwer testbar/wartbar; lange Parse-Zeit auf Mobilgeräten.
- **Empfehlung:** Kein Akut-Handeln (No-Build-Setup). Bei nächster großer
  Überarbeitung pro Spiel in Sub-Module aufteilen (TurboRush zeigt mit `src/`
  bereits das Zielmuster).

### P2-4 — Verwaiste/fehlplatzierte Test-Artefakte im Deploy-Pfad
- **Befund:** `games/turborush/test.html`, `test-geometry.html`, `test-preview.html`,
  `seed-lab.html` (+ zugehörige `src/*-test.js`, `src/seed-lab.js`,
  `src/track-preview.js`) und der Root-Smoketest `_tt.mjs` (hartkodierter Port
  3100 ≠ `npm run serve` 3000, nicht in `package.json`).
- **Wirkung:** Dev-/Debug-Seiten werden öffentlich mit ausgeliefert; `_tt.mjs`
  läuft so nie grün.
- **Empfehlung:** Nach `games/turborush/dev/` bzw. `scripts/smoketest.mjs`
  verschieben (nicht löschen). Details: [`CLEANUP_PLAN.md`](CLEANUP_PLAN.md) A1/A2.

---

## P3 — Optional

### P3-1 — Doku-Drift in `readme.md`
- **Befund:** `readme.md` referenziert eine nicht vorhandene `.github/workflows/ci.yml`.
- **Empfehlung:** Auf Kurzfassung + Link zur Projektdokumentation reduzieren ([`CLEANUP_PLAN.md`](CLEANUP_PLAN.md) B1).

### P3-2 — TODO/FIXME-Marker
- **Befund:** 4 TODO/FIXME/HACK-Marker im Code. Gering, aber unverfolgt.
- **Empfehlung:** In [[Offene Aufgaben]] überführen, damit sie sichtbar bleiben.

### P3-3 — Namensklarheit `spike.svg` vs. `spikes.svg` (Skyward) — erledigt durch Neubau 17.11.2026
- **Befund:** Beide werden in `config.js` referenziert → **kein** Duplikat, aber
  verwechslungsanfällig.
- **Empfehlung:** Sprechendere Namen erwägen. Siehe [`CLEANUP_PLAN.md`](CLEANUP_PLAN.md) C1.

---

## Zusammenfassung nach Priorität

| Prio | Anzahl | Kernthemen |
|------|--------|-----------|
| P0 | 2 | fehlendes `ci-check.js`, SW-Precache 404 (`apple-touch-icon.svg`) |
| P1 | 5 | Offline-Lücke Memory/Casino, tote Redirects, Schema-Drift, env-Konfig, RLS-Verifikation |
| P2 | 4 | `innerHTML`/XSS, Console-Noise, Monolith-Dateien, Test-Artefakte |
| P3 | 3 | Readme-Drift, TODOs, Asset-Naming |

**Sofort-Empfehlung:** P0-2 (eine Zeile in `sw.js`) und P0-1 zuerst — beide
betreffen die Grundfunktion (Offline/CI) und sind risikoarm zu beheben.

> Keine dieser Maßnahmen wurde ausgeführt — dies ist ausschließlich das Audit.
