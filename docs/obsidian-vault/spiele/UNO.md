# Color Clash (UNO)

**Ordner:** `games/uno/` · **Spieler:** 2–4 · **Status:** Neu.

UNO-ähnliches Kartenspiel mit moderner Tischansicht, Gegner-Kartenanzahl, Local
Play und Online-Lobby.

## Dateien

- `index.html` — das Spiel (standalone, Logik weitgehend inline).

## Backend

- Online-Räume über `uno_rooms` + `uno_room_members`
  ([[Datenbank#Tabellen (aus SETUP_COMPLETE.sql, 14 Stück)]]).
- Aufräumen: `cleanup_old_uno_rooms()`.
- Redirects in `netlify.toml`.

## Verwandt

- [[Komponenten#Spiele (games/)]]
- [[Architektur#Realtime / Presence]]
