---
title: Project Dashboard
type: dashboard
updated: 2026-06-24
tags: [dashboard]
cssclasses: [dashboard]
---

# 📊 Project Dashboard — Spioniro Platform

Zentrales Taskboard. Alle Einträge unter `Project Management/` erscheinen hier
**automatisch** über [[Obsidian-Plugins|Dataview]]-Queries (Frontmatter-Felder
`type`, `status`, `priority`, `effort`). Neue Task-Dateien tauchen ohne manuelles
Nachtragen auf.

> Voraussetzung: Community-Plugin **Dataview** aktiviert (siehe [[Obsidian-Plugins]]).
> Ohne Dataview siehst du statt der Tabellen nur den Codeblock-Quelltext.

Navigation: [[Home]] · [[Architektur]] · [[Roadmap]] · [[Offene Aufgaben]] · [[Entscheidungen]]

---

## 🔴 Kritische Probleme (P0)

```dataview
TABLE WITHOUT ID
  file.link AS "Task",
  type AS "Typ",
  area AS "Bereich",
  effort AS "Aufwand"
FROM "Project Management"
WHERE priority = "P0" AND status != "done"
SORT file.name ASC
```

## 🐞 Offene Bugs

```dataview
TABLE WITHOUT ID
  file.link AS "Bug",
  priority AS "Prio",
  area AS "Bereich",
  effort AS "Aufwand"
FROM "Project Management/Bugs"
WHERE status != "done"
SORT priority ASC, file.name ASC
```

## ✨ Offene Features

```dataview
TABLE WITHOUT ID
  file.link AS "Feature",
  status AS "Status",
  priority AS "Prio",
  effort AS "Aufwand"
FROM "Project Management/Features"
WHERE status != "done"
SORT priority ASC, file.name ASC
```

## 🏗️ Technische Schulden

```dataview
TABLE WITHOUT ID
  file.link AS "Schuld",
  priority AS "Prio",
  area AS "Bereich",
  effort AS "Aufwand"
FROM "Project Management/Technical Debt"
WHERE status != "done"
SORT priority ASC, file.name ASC
```

## 📋 Offene To-Dos

```dataview
TABLE WITHOUT ID
  file.link AS "To-Do",
  priority AS "Prio",
  area AS "Bereich",
  effort AS "Aufwand"
FROM "Project Management/Todo"
WHERE status != "done"
SORT priority ASC, file.name ASC
```

## ✅ Erledigte Aufgaben

```dataview
TABLE WITHOUT ID
  file.link AS "Aufgabe",
  type AS "Typ",
  priority AS "Prio"
FROM "Project Management"
WHERE status = "done"
SORT file.mtime DESC
```

---

## 📈 Kennzahlen (Live)

```dataview
TABLE WITHOUT ID
  rows.file.link AS "Einträge",
  length(rows) AS "Anzahl"
FROM "Project Management"
WHERE type
GROUP BY type AS "Typ"
SORT length(rows) DESC
```

```dataview
TABLE WITHOUT ID
  length(rows) AS "Offen"
FROM "Project Management"
WHERE status != "done" AND priority
GROUP BY priority AS "Priorität"
SORT priority ASC
```

---

## 🗂️ Fallback-Index (ohne Dataview)

Falls Dataview nicht aktiv ist, hier die manuell gepflegte Liste:

**P0 — kritisch**
- [[BUG-001]] — `ci:check` ruft fehlendes `scripts/ci-check.js`
- [[BUG-002]] — SW precached nicht existente `apple-touch-icon.svg`
- [[BUG-005]] — `env.js` getrackt trotz `.gitignore` (Key in Historie)

**P1 — wichtig**
- [[BUG-003]] — Memory/Casino fehlen im SW-Precache (Offline-Lücke)
- [[BUG-004]] — Tote Netlify-Redirects (Reihenfolge)
- [[BUG-006]] — Supabase-Anon-Key in Git-Historie → rotieren
- [[TD-001]] — 3 überlappende DB-Schema-Quellen
- [[TD-005]] — RLS/RPC nur im Backend verifizierbar

**P2 — sinnvoll**
- [[TD-002]] — `innerHTML`/XSS-Oberfläche
- [[TD-003]] — Console-Noise
- [[TD-004]] — Monolithische Spieldateien
- [[FEAT-001]] — Battleships fertigstellen
- [[FEAT-002]] — Skyward Defense aus Beta
- [[TODO-002]] — TurboRush-Testseiten aus Deploy-Pfad

**P3 — optional**
- [[TD-006]] — Inkonsistente Dev-Ports
- [[TD-007]] — `readme.md`-Drift
- [[TODO-001]] — verwaiste `update-notify.js`
- [[TODO-003]] — Smoketest `_tt.mjs` integrieren
- [[TODO-004]] — Asset-Naming `spike`/`spikes`
- [[TODO-005]] — TODO/FIXME-Marker verfolgen
