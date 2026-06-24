# Suika

**Ordner:** `games/suika/` · **Spieler:** 1 · **Status:** Neu.

Früchte-Merge-Puzzle: Beeren fallen lassen, gleiche Früchte verschmelzen, Ziel ist
die Wassermelone. Mit öffentlichem Leaderboard.

## Dateien

- `game.js` — Physik & Merge-Logik.
- `leaderboard.js` — Highscore-Anzeige/Upload.
- `assets/` — die Frucht-Sprites (`01-grape.svg` … `10-watermelon.svg`).

## Backend / Highscores

- Tabelle `suika_scores` (anon select/insert), Aufräumen via
  `cleanup_old_suika_scores()`.
- Nutzt das **Pending-Records-System** von [[Komponenten#account.js]]:
  `rememberRecord('suika', score)` → automatischer Upload nach Login.
- Eigener Highscore aus Snapshot über `onlineHighscore('suika')`.

## Verwandt

- [[Komponenten#Spiele (games/)]]
- [[Komponenten#account.js]]
