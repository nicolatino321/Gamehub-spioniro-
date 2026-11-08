# Schach (Chess)

Vollständiges Schachspiel im Spielehub-Design – lokal (2 Spieler an einem Gerät)
und online (Lobby mit Code).

## Dateien
- `engine.js` – reine Regel-Engine (kein DOM). Alle Zugregeln, Schach, Matt,
  Patt, Rochade, En Passant, Umwandlung, 50-Züge-Regel, 3-fache Wiederholung,
  unzureichendes Material. **Verifiziert gegen `chess.js` per Perft bis Tiefe 4**
  (Startstellung, Kiwipete, En-Passant-/Promotions-Positionen – exakte Übereinstimmung).
- `pieces.js` – SVG-Figuren (Cburnett-Stil) + Unicode-Glyphen.
- `net.js` – Supabase-Wrapper (Lobby erstellen/beitreten, State-Sync,
  Heartbeat, Aufräumen). Spiegelt das `battleships`-Muster.
- `game.js` – UI, Rendering (Klick + Drag&Drop), Spielfluss, Online-Steuerung, Bot-Partien.
- `bots.js` – die acht Bots (Namen, Gesichter, Rating, Stärke-Einstellungen).
- `bot-engine.js` – Such-Engine der Bots (Alpha-Beta, Quiescence, TT, einstellbare Schwächung); `bot-worker.js` rechnet sie im Web Worker.
- `index.html` – Markup + CSS (Spy-Game-Design, alle Hub-Themes).

## Online-Modus aktivieren  ⚠️ EINMALIG NÖTIG
Die DB-Tabelle + RPCs müssen einmal in Supabase angelegt werden. Im
**Supabase SQL-Editor** ausführen:

```
supabase/chess_setup.sql
```

Erstellt `chess_rooms` + die Funktionen `chess_create_room`,
`chess_join_room`, `chess_set_state`, `chess_heartbeat`, `chess_leave_room`,
`chess_list_public`, `chess_cleanup_abandoned`. Idempotent (mehrfach ausführbar).

Bis das ausgeführt ist, funktioniert der **lokale** Modus voll; der Online-Modus
zeigt sonst „Lobby nicht gefunden" o. Ä.

## Modell des Online-Spiels
- Host = Weiß (seat 0), Gast = Schwarz (seat 1). Automatische Zuteilung.
- Kompletter Engine-State liegt als `jsonb` in `chess_rooms.state`; beide
  Spieler sehen identischen Stand.
- Schreiben mit optimistic-locking (`version`). Nur der Spieler am Zug schreibt.
- Sync über Realtime `postgres_changes` + 1,2 s-Polling als Fallback.
- Verbindungsabbruch: Heartbeat alle 5 s; bleibt der Gegner > 20 s aus oder
  verlässt er, erscheint eine Meldung. „Neues Online-Spiel" startet eine frische Lobby.
