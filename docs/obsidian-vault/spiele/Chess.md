# Schach (Chess)

**Ordner:** `games/chess/` · **Spieler:** 2 · Online-Duell.

## Dateien

- `engine.js` — reine Schach-Regeln/Zustand (Züge, Schach/Matt).
- `pieces.js` — Figuren (Darstellung/Definition).
- `net.js` — Realtime-Anbindung (Partie-Sync zwischen zwei Spielern).
- `game.js` — Spiel-Loop / UI-Verdrahtung.
- `index.html`, `README.md`.

## Backend

- Eigenes Setup `supabase/chess_setup.sql` (Tabellen + RPCs).
- Bekannte Migrationen/Fixes: `fix_chess_cleanup.sql`,
  `fix_chess_create_public.sql`, `fix_chess_ready_phase.sql`.
- Status laut Memory: `chess_setup.sql` ggf. noch vom Nutzer in Supabase
  auszuführen.

## Verwandt

- [[Komponenten#Spiele (games/)]]
- [[Datenbank#Setup-Dateien (supabase/)]]
