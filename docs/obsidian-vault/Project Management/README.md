---
title: Project Management — System & Workflow
type: meta
updated: 2026-06-24
tags: [meta, workflow]
---

# Project Management — System & Workflow

Dieses Verzeichnis ist das **Aufgaben-/Fehlerverwaltungssystem** des Projekts.
Zentrale Übersicht: [[Project Dashboard]]. Wissensbasis: [[Home]].

## Struktur

```
Project Management/
├── README.md            ← dieses Dokument (Workflow & Regeln)
├── Bugs/                ← BUG-XXX  (Defekte)
├── Features/            ← FEAT-XXX (neue/unvollständige Features)
├── Technical Debt/      ← TD-XXX   (Wartbarkeit/Architektur/Security)
├── Todo/                ← TODO-XXX (Aufräumen/Sonstiges)
└── _Templates/          ← Templater-Vorlagen (Bug/Feature/TechDebt/Todo)
```

Das übergeordnete [[Project Dashboard]] liegt direkt im Vault-Root und aggregiert
alle Einträge per Dataview.

## Eintrags-Schema (Frontmatter)

Jede Task-Datei trägt YAML-Frontmatter — **so findet Dataview sie automatisch**:

| Feld | Werte | Zweck |
|------|-------|-------|
| `id` | `BUG-001`, `TD-003`, … | eindeutige ID (= Dateiname) |
| `type` | `bug` / `feature` / `tech-debt` / `todo` | Kategorie & Dashboard-Sektion |
| `status` | `open` / `in-progress` / `done` | Fortschritt |
| `priority` | `P0` / `P1` / `P2` / `P3` | Dringlichkeit |
| `area` | `ci`, `pwa`, `security`, `database`, … | Themenfeld |
| `effort` | z.B. `1-3h` | grobe Schätzung |
| `created` | `YYYY-MM-DD` | Anlagedatum |
| `tags` | Liste | Filter/Graph |

Darunter folgt das Klartext-Format (Beschreibung / Betroffene Dateien / Ursache /
Lösungsvorschlag / Aufwand), damit die Datei auch ohne Plugin lesbar bleibt.

## Workflow (automatische Doku-Pflege)

Damit gilt: **Kein Problem nur im Bericht — jedes Problem wird hier zur Aufgabe.**

1. **Neuer Bug/Feature/Schuld entdeckt?**
   → Neue Datei im passenden Unterordner aus der Vorlage in `_Templates/` anlegen
   (Templater: „Insert template"). Nächste freie ID vergeben.
2. **Frontmatter ausfüllen** (mind. `type`, `status`, `priority`).
   → Eintrag erscheint **automatisch** auf [[Project Dashboard]].
3. **Status pflegen:** `open → in-progress → done`. Erledigte rutschen automatisch
   in die „Erledigte Aufgaben"-Sektion des Dashboards.
4. **Verlinken:** Verwandte Tasks und Vault-Seiten als `[[Wikilink]]` setzen
   (z.B. ein Bug → [[Datenbank]] / [[Deployment]]). Backlinks zeigen Abhängigkeiten.
5. **Architekturänderung?** → kurzer Eintrag in [[Entscheidungen]] (ADR) + ggf.
   [[Architektur]] anpassen.

### Für Claude / CLI-Sessions
Beim Finden eines neuen Problems: erst Task-Datei hier anlegen (Schema oben),
dann im Code arbeiten. Siehe Regeln in `CLAUDE.md` (Repo-Root) → Abschnitt
„Entwicklungsregeln".

## ID-Vergabe (aktueller Stand 2026-06-24)

- Bugs: bis `BUG-006`
- Tech Debt: bis `TD-007`
- Features: bis `FEAT-002`
- Todos: bis `TODO-005`

→ Verwandt: [[Project Dashboard]] · [[Home]] · [[Offene Aufgaben]] · [[Roadmap]] · [[Entscheidungen]]
