# Skyward Defense

**Ordner:** `games/skyward-defense/` · **Spieler:** 1 · **Status:** Alpha (Dev/Support).

Tower-Defense: Türme platzieren, Ballon-Gegner stoppen, mit **Diamanten 💎** als
Währung aufrüsten. Aktuell in aktiver Entwicklung (siehe geänderte Dateien im
Git-Status).

## Dateien

- `game.js` — Spiel-Loop, Türme, Gegner, Effekte.
- `config.js` — **komplettes Balancing**: Preise, Skalierung, Upgrade-Bäume.
  → Zum Tunen **nur diese Datei** anfassen.
- `style.css` — Layout/Design.
- `assets/towers/` — Turm-Sprites als SVG (z.B. `magnet.svg`, `sonic.svg`,
  `thorn.svg`); Boden/Türme als Sprites in `assets/`.
- `index.html`.

## Hinweise (aus Projekt-Memory)

- Alle Turm-Flags/Effekte sind implementiert — **Beschreibung muss zur Wirkung
  passen**.
- Sprites **über HTTP** testen (Trailing-Slash beachten), nicht via `file://`.
- Währung im UI = Diamanten 💎.

## Zugang

- Alpha-Bereich: durch [[Komponenten#beta-guard.js]] gesperrt — nur Accounts mit
  Rolle `dev`/`support`.

## DevArena / Alpha

**Ordner:** `games/devarena/` — interner Alpha-/Test-Bereich (angezeigt als
„Alpha"). Ebenfalls über `beta-guard.js` geschützt. Enthält nur `index.html`.

## Verwandt

- [[Komponenten#Spiele (games/)]]
- [[Komponenten#beta-guard.js]]
