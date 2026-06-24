---
id: TODO-003
type: todo
status: open
priority: P3
area: cleanup
effort: 30min
created: 2026-06-24
tags: [todo, P3, cleanup, testing]
---

# TODO-003 — Verwaisten Smoketest `_tt.mjs` integrieren

Status: Open
Priorität: P3

## Beschreibung
`_tt.mjs` (Root) ist ein Playwright-Layout-Smoketest, der **nicht** in
`package.json` referenziert ist und Port **3100** hartkodiert (≠ `serve` 3000) →
läuft so nie grün. Enthält aber nützliche Testlogik.

## Betroffene Dateien
- `_tt.mjs`
- `package.json` (fehlendes `test:smoke`-Script)

## Ursache
Ad-hoc-Test, nie in den Workflow integriert.

## Lösungsvorschlag
Nach `scripts/smoketest.mjs` verschieben, Port auf 3000 angleichen,
`"test:smoke"`-Script in `package.json` ergänzen. Siehe `CLEANUP_PLAN.md` A2 und
[[TD-006]] (Port-Vereinheitlichung).

## Aufwand
30 min · Risiko niedrig

→ Verwandt: [[TD-006]] · [[TODO-002]] · [[Project Dashboard]]
