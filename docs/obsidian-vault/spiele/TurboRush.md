# Turbo Rush

**Ordner:** `games/turborush/` · **Spieler:** 1–4 · **Status:** Neu.

3D-Arcade-Rennen mit kurvigen Strecken, progressivem Speed-System und
Online-Multiplayer.

## Dateien

- `game.js` — Haupt-Loop.
- `car.js` — Fahrzeug-Physik/Steuerung.
- `track.js` — Streckengenerierung/Geometrie.
- `race.js` — Rennlogik (Runden, Positionen).
- `multiplayer.js` — Online-Sync.
- `config.js` — Balancing/Parameter.
- `src/` — Kern-Module (u.a. `core/rng.js` für deterministische Strecken).
- Test-Seiten: `test.html`, `test-geometry.html`, `test-preview.html`,
  `seed-lab.html`.

## Backend

- Multiplayer über Tabellen `race_lobbies` + `race_positions`
  ([[Datenbank#Tabellen (aus SETUP_COMPLETE.sql, 14 Stück)]]).
- Aufräumen: `cleanup_old_race_lobbies()`.
- Redirects in `netlify.toml`.

## Verwandt

- [[Komponenten#Spiele (games/)]]
- [[Architektur#Realtime / Presence]]
