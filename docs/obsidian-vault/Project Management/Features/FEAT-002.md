---
id: FEAT-002
type: feature
status: in-progress
priority: P2
area: game
effort: unknown
created: 2026-06-24
tags: [feature, P2, beta, skyward-defense]
---

# FEAT-002 — Skyward Defense aus Beta in den Hub überführen

Status: In Progress (Beta, nur über DevArena hinter `beta-guard.js`)
Priorität: P2

## Beschreibung
Skyward Defense ist das aktiv entwickelte Spiel (größte Datei, 163 KB
`game.js`), aber noch nicht im Hub und nicht im SW-Precache. Es ist nur über die
DevArena (`/games/devarena/`) erreichbar und durch `beta-guard.js` auf Rollen
`dev`/`support` beschränkt. Balancing läuft komplett über `config.js`.

## Betroffene Dateien
- `games/skyward-defense/*` (`game.js`, `config.js`, `style.css`, `assets/`)
- `games/devarena/index.html` (Beta-Einstieg)
- `index.html`, `sw.js` (noch nicht regulär verlinkt/precached)

## Ursache
Spiel bewusst in Beta, bis Inhalt/Balancing stehen.

## Lösungsvorschlag
Wenn freigabereif: Hub-Kachel ergänzen, in `sw.js` precachen, `beta-guard.js`
entfernen. Bis dahin als Beta belassen. Siehe auch [[TD-004]] (Monolith aufteilen).

## Aufwand
unbekannt (Inhalts-/Balancing-Arbeit)

→ Verwandt: [[Skyward-Defense]] · [[TD-004]] · [[Project Dashboard]]
