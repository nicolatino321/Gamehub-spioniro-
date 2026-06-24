---
id: TODO-001
type: todo
status: open
priority: P3
area: cleanup
effort: 30min
created: 2026-06-24
tags: [todo, P3, cleanup, orphan]
---

# TODO-001 — Verwaiste `update-notify.js` klären

Status: Open
Priorität: P3

## Beschreibung
`update-notify.js` liegt im Root und steht im SW-`PRECACHE`, wird aber in **keiner**
HTML per `<script>` eingebunden (nur Self-Referenz in `sw.js` + Kommentar in
`theme-guard.js`). Entweder totes Feature oder vergessene Einbindung.

## Betroffene Dateien
- `update-notify.js`
- `sw.js` (Precache-Eintrag)

## Ursache
Update-Benachrichtigung wurde vorbereitet, aber nirgends aktiviert.

## Lösungsvorschlag
Entscheiden: einbinden (falls gewollte Update-UX) **oder** Datei + Precache-Eintrag
entfernen. Nicht ungeprüft löschen — erst Absicht klären.

## Aufwand
30 min · Risiko niedrig

→ Verwandt: [[BUG-003]] · [[Project Dashboard]]
