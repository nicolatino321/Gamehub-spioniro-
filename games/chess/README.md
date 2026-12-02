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
- `review.js` + `review.css` – Spielende-Popup und Partieanalyse (nur Beta-Tester, s. u.).
- `local-analysis.js` + `stockfish/` – Stockfish 19 Lite als WebAssembly im Web Worker (GPL-3.0, `stockfish/NOTICE.md`).

## Partieanalyse (nur Beta-Tester)

Freigeschaltet für angemeldete Konten mit der Rolle **Beta-Tester**, **Verifiziert** oder **Dev**
(`review.js`, `gate()`). Alle anderen sehen keinen Analyseknopf und am Spielende den bisherigen
Ergebnisdialog; Stockfish wird dann gar nicht geladen.

- **Spielende:** Popup wie bei Chess.com – Ergebnis aus deiner Sicht (Bot und online: „Du hast
  gewonnen!“/„Du hast verloren“, lokal zu zweit: „Weiß gewinnt!“) mit Grund, beide Spieler mit
  Genauigkeit und die **Schnellanalyse** mit Symbolen. Aktionen: Analyse, Revanche, Zur Lobby.
  ×/Esc/Klick daneben zeigt das Brett mit „Zurück ins Menü“ und „Auswertung“.
- **Analyse:** startet erst auf Klick; Brett mit Bewertungsbalken, Zugfolge mit Symbolen,
  grüner Pfeil zum besseren Zug, „Nächster“ springt durch die wichtigsten Momente. Während
  einer laufenden Partie gibt es keine Analyse.
- **Rechnen:** im Browser (`local-analysis.js`, Bewertungsmodell wie `server/chess-analysis/analysis.py`).
  Modell „Spioniro Review 2“ (seit 01.12.2026): Gewinnchance aus Centipawns mit der Lichess-Kurve statt
  Stockfishs WDL (das ist für Engine-gegen-Engine kalibriert und erzeugte falsche „Patzer“). Bester und
  gespielter Zug werden immer in derselben Stellung mit demselben Budget bewertet (`searchmoves`), darum
  stimmen Schnell- und ausführliche Analyse bei Fehler/Patzer überein; die ausführliche rechnet nur tiefer.
  Nur Dev-/Support-Konten fallen auf den Pi-Analyseserver zurück, falls der Browser kein
  WebAssembly kann. Berichte bleiben pro Konto im Speicher (max. 12, beim Abmelden gelöscht).
- **Offline:** `review.js`, `review.css` und `local-analysis.js` sind im Service-Worker-Precache;
  die Engine (≈ 1,9 MB) wird erst bei der ersten Analyse geladen und danach zwischengespeichert.
- **Test:** `npm run test:chess-review -- http://127.0.0.1:3100` (verifiziertes und normales
  Testkonto, Desktop/iPad/Handy, Zeitmessung einer Partie mit 80 Halbzügen).

Die Dev-Kopie `games/chess-lab/` (DevArena) enthält denselben Stand und kann entfallen,
sobald die Analyse im echten Spiel bestätigt ist.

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
