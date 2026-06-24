# Casino

**Ordner:** `games/casino/` · **Spieler:** 1 (Poker: mehrere) · **Status:** Neu.

Ein Sammel-Hub mehrerer Glücksspiele mit **virtuellen Chips**, globalem
Leaderboard und gemeinsamem **Bankpot**.

## Einzelspiele (Unterordner)

`blackjack`, `roulette`, `poker`, `plinko`, `mines`, `crash`, `tower`,
`chicken`, `hilo`, `keno`, `craps`, `horses`, `overunder`.

Jedes hat eine `index.html`, viele zusätzlich eine `game.js`.

## Geteilter Code — `games/casino/shared/`

| Datei | Zweck |
|-------|-------|
| `bank.js` | Chip-Konto / Balance des Spielers |
| `bankpot.js` | Globaler Bankpot (`casino_bankpot`, RPC `increment_bankpot`) |
| `cards.js` | Kartendeck-Logik |
| `chips.js` | Chip-UI |
| `history.js` | Spielverlauf |
| `leaderboard.js` | Casino-Leaderboard (`casino_scores`) |
| `online.js` | Online-/Presence-Anzeige |
| `session-lock.js` | Verhindert parallele Sessions (Anti-Cheat) |
| `casino-chrome.js` | Gemeinsames Casino-Layout/Topbar |
| `anim.js`, `roulette.js`, `ui.css` | Animationen, Roulette-Helper, Styles |
| `SUPABASE_SCHEMA.sql`, `SUPABASE_MIGRATION_CODE_AND_ROLES.sql` | Casino-DB-Setup/Migration |

## Backend

- **Balance**: in `accounts` (Cent), über [[Komponenten#account.js|Account]]
  gespeichert; Dev kann sie via `adminSetBalance` setzen.
- **Leaderboard**: `casino_scores` (public/private), Upload über verifizierten RPC
  `casino_score_submit_verified`. Dev: `adminSetCasino` (public/private/delete).
- **Bankpot**: `casino_bankpot` + `increment_bankpot(delta_cents)`.

## Poker

- Mehrspieler über `poker/net.js` + Tabelle `poker_rooms`
  ([[Datenbank#Tabellen (aus SETUP_COMPLETE.sql, 14 Stück)]]).

## Anti-Cheat / Robustheit

- `session-lock.js` gegen Doppel-Sessions.
- `saveImmediate` / `saveBeacon` beim Setzen/Verlieren von Geld
  ([[Komponenten#account.js]]), damit kein Tab-Close den Stand zurückrollt.

## Verwandt

- [[Komponenten#Spiele (games/)]]
- [[Datenbank]]
