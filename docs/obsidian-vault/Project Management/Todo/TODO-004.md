---
id: TODO-004
type: todo
status: open
priority: P3
area: assets
effort: 30min
created: 2026-06-24
tags: [todo, P3, assets, skyward-defense]
---

# TODO-004 — Asset-Namensklarheit `spike.svg` vs. `spikes.svg`

Status: Open
Priorität: P3

## Beschreibung
In Skyward Defense werden **beide** Dateien `spike.svg` und `spikes.svg` in
`config.js` referenziert → **kein** Duplikat, aber leicht zu verwechseln (zwei
verschiedene Türme/Stufen mit fast gleichem Namen).

## Betroffene Dateien
- `games/skyward-defense/assets/towers/spike.svg`
- `games/skyward-defense/assets/towers/spikes.svg`
- `games/skyward-defense/config.js`

## Ursache
Namensgebung ohne klare Unterscheidung.

## Lösungsvorschlag
Sprechendere Namen erwägen (z.B. `spike-single` / `spike-cluster`) und in
`config.js` nachziehen. Kein Löschen — beide werden gebraucht.

## Aufwand
30 min · Risiko niedrig

→ Verwandt: [[Skyward-Defense]] · [[Project Dashboard]]
