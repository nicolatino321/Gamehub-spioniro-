# Schiffe versenken (Battleships)

**Ordner:** `games/battleships/` · **Spieler:** 2 · **Status:** In Bearbeitung.

Klassisches 10×10-Online-Duell: Schiffe platzieren, abwechselnd schießen, Flotte
zuerst versenken gewinnt.

## Dateien

- `engine.js` — Spielregeln/Zustand (Board, Treffer, Versenken).
- `net.js` — Realtime-Anbindung (Räume, Sync).
- `game.js` — UI/Loop.
- `index.html`.

## Backend

- Tabelle `battleships_rooms` ([[Datenbank#Tabellen (aus SETUP_COMPLETE.sql, 14 Stück)]]).
- Aufräumen über `cleanup_old_rooms()`.

## Verwandt

- [[Komponenten#Spiele (games/)]]
- [[Architektur#Realtime / Presence]]
