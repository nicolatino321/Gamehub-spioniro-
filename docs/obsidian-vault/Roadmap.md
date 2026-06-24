# Roadmap

Ausblick & geplante Arbeit. Stand: 2026-06-24. Status der Spiele aus dem Hub
(`index.html`) und Git-Historie abgeleitet.

→ Verwandt: [[Offene Aufgaben]] · [[Komponenten]] · [[Entscheidungen]]

## Status der Spiele

| Spiel | Status | Nächster Schritt |
|-------|--------|------------------|
| Spioniro | Live ✅ | Stabil halten |
| UNO / Color Clash | Neu | Politur, Edge-Cases Online-Lobby |
| Turbo Rush | Neu | Test-/Dev-Dateien entfernen ([[Offene Aufgaben]]) |
| Casino | Neu | SW-Precache & Redirects vervollständigen |
| Suika | Neu | — |
| Memory | Neu | Hub-Verlinkung prüfen |
| Schach | In Arbeit | `chess_setup.sql` in Supabase ausführen |
| Quoridor | In Arbeit | Online-Modus? |
| Schiffe versenken | In Bearbeitung 🔧 | Fertigstellen |
| Skyward Defense | Alpha 🔒 | Balancing via `config.js` |
| DevArena | Alpha 🔒 | interner Testbereich |

## Plattform-Themen (Vorschläge)

1. **CI wiederherstellen** — `scripts/ci-check.js` + `.github/workflows/ci.yml`
   neu anlegen (Doku verspricht beides). → [[Deployment#CI]], `CODE_AUDIT.md` P1.
2. **Service Worker vollständig** — alle Spiele precachen, Versionsdisziplin.
3. **Secret-Hygiene** — `env.js` aus Git-Tracking lösen + Keys rotieren.
   → `CODE_AUDIT.md` P0.
4. **Redirect-Vollständigkeit** — `netlify.toml` für alle Spiele.
5. **Doku-Single-Source** — diesen Vault als zentrale Doku etablieren, alte
   verstreute READMEs zusammenführen. → `CLEANUP_PLAN.md`.
6. **Casino-SQL konsolidieren** — `casino/shared/*.sql` ggf. in `supabase/`
   vereinheitlichen.

> Diese Roadmap ist abgeleitet, nicht vom Maintainer bestätigt — bitte priorisieren.

## Board-Idee

Mit dem **Kanban**-Plugin ([[Obsidian-Plugins#Kanban]]) als Board führen:
Backlog → In Arbeit → Review → Done.
