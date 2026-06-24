---
id: TODO-002
type: todo
status: open
priority: P2
area: cleanup
effort: 1-2h
created: 2026-06-24
tags: [todo, P2, cleanup, turborush]
---

# TODO-002 — TurboRush Test-/Debug-Seiten aus dem Deploy-Pfad nehmen

Status: Open
Priorität: P2

## Beschreibung
Reine Dev-/Debug-Seiten liegen im ausgelieferten Verzeichnis:
`games/turborush/test.html`, `test-geometry.html`, `test-preview.html`,
`seed-lab.html` plus `src/seed-test.js`, `src/geometry-test.js`, `src/seed-lab.js`,
`src/track-preview.js`. Nicht im Precache, nicht verlinkt — werden aber öffentlich
mitgeliefert.

## Betroffene Dateien
- 8 Dateien unter `games/turborush/` (HTML + `src/*`)

## Ursache
Entwicklungs-Artefakte wurden nie aus dem Deploy-Pfad entfernt.

## Lösungsvorschlag
Als Gruppe nach `games/turborush/dev/` **verschieben** (nicht löschen — sie
referenzieren sich gegenseitig). Details in `CLEANUP_PLAN.md` A1.

## Aufwand
1–2 h · Risiko niedrig

→ Verwandt: [[TODO-003]] · [[Project Dashboard]]
