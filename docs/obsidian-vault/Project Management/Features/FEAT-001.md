---
id: FEAT-001
type: feature
status: in-progress
priority: P2
area: game
effort: unknown
created: 2026-06-24
tags: [feature, P2, incomplete, battleships]
---

# FEAT-001 — Schiffe versenken (Battleships) fertigstellen

Status: In Progress (im Hub als „in Bearbeitung")
Priorität: P2

## Beschreibung
Battleships ist im Hub bewusst deaktiviert (Kachel grau, Klick zeigt nur einen
Toast „in Bearbeitung"). Code existiert bereits: `games/battleships/engine.js`,
`game.js`, `net.js`, `index.html`, und die DB hat `battleships_rooms`. Das Feature
ist unvollständig/nicht freigeschaltet.

## Betroffene Dateien
- `games/battleships/*`
- `index.html` (deaktivierte Kachel `#battleshipsTile`)
- `supabase/SETUP_COMPLETE.sql` (`battleships_rooms`)
- `sw.js` (noch nicht im Precache)

## Ursache
Online-Spiel noch nicht abgeschlossen / nicht getestet freigegeben.

## Lösungsvorschlag
Multiplayer-Flow (Platzieren → Schießen → Gewinn) verifizieren, in `sw.js`
precachen, Hub-Kachel aktivieren. Bei Online-Namen auf [[TD-002]] (XSS) achten.

## Aufwand
unbekannt (Restarbeit am Online-Flow)

→ Verwandt: [[Battleships]] · [[TD-002]] · [[Project Dashboard]]
