---
id: TODO-005
type: todo
status: open
priority: P3
area: code-quality
effort: 30min
created: 2026-06-24
tags: [todo, P3, code-quality]
---

# TODO-005 — TODO/FIXME-Marker im Code verfolgen

Status: Open
Priorität: P3

## Beschreibung
4 `TODO`/`FIXME`/`HACK`-Marker im Quellcode, bisher unverfolgt.

## Betroffene Dateien
- Über mehrere `*.js`/`*.html` verteilt (4 Treffer; per
  `grep -rniE "TODO|FIXME|HACK" --include=*.js --include=*.html` auffindbar)

## Ursache
Inline-Marker ohne zentrale Erfassung.

## Lösungsvorschlag
Marker sichten und je in eine eigene Task-Datei unter
`Project Management/` überführen, damit sie auf dem [[Project Dashboard]] erscheinen.

## Aufwand
30 min · Risiko sehr niedrig

→ Verwandt: [[Offene Aufgaben]] · [[Project Dashboard]]
