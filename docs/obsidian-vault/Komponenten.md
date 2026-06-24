# Komponenten

Alle Bausteine: **Core-Module** (geteilt) und die **Spiele**.

→ Verwandt: [[Architektur]] · [[API]] · [[Datenbank]]

## Core-Module (Repo-Root)

| Datei | `window.*` | Zweck |
|-------|-----------|-------|
| `env.js` | `ENV` | Supabase-URL + **öffentlicher** Anon-Key |
| `account.js` | `SpioniroAccount` | Account-System (Login/Save/Highscores/Admin) |
| `account-ui.js` | `SpioniroAccountUI` | Login/Register/Settings-Modal |
| `hub-online.js` | `HubOnline` | Globaler Online-Counter (Presence) |
| `beta-guard.js` | — | Sperrt Alpha-Spiele für Nicht-Dev/Support |
| `theme-guard.js` | — | Setzt Theme früh (kein Flash) |
| `update-notify.js` | — | Meldet neue Service-Worker-Version |
| `no-zoom.js` | — | Verhindert Pinch-/Doppeltipp-Zoom |
| `sw.js` | — | Service Worker (PWA/Offline), aktuell `spy-platform-v110` |
| `hub-online.css` | — | Styles für die Online-Pille |

### account.js

Login = Username + 4-Zeichen-Code (bcrypt serverseitig). Optimistischer
Auto-Login (Cache zuerst, Server-Refresh mit Retry/Backoff), Beacon-Save beim
Tab-Close, Pending-Records-System (Rekorde auch ausgeloggt merken → Upload nach
Login). Vollständige API: [[API#window.SpioniroAccount account.js]].

### hub-online.js

Presence-Channel `spielehub-online`, sessionStorage-Cache, 5 s-Entprellung bei
Anstieg (Seitenwechsel desselben Spielers zählt nicht doppelt).

### beta-guard.js

Vollbild-Sperre, bis Account Rolle `dev`/`support` hat. Wartet ~5 s wegen
optimistischem Auto-Login. Genutzt von Skyward Defense & DevArena.

### Service Worker (sw.js)

Network-first für HTML (sofortige Updates), cache-first für Bilder. **Achtung:**
Precache-Liste ist unvollständig (7 Casino-Spiele fehlen) — siehe
[[Troubleshooting#Spiel offline nicht verfügbar]] und `CODE_AUDIT.md`.

## Spiele (`games/`)

Jedes Spiel ist weitgehend eigenständig. Muster: `index.html` (+ ggf. `game.js`,
`engine.js`, `net.js`/`multiplayer.js`, `config.js`, `assets/`).

| Spiel | Ordner | Spieler | Multiplayer | Im Hub verlinkt? |
|-------|--------|---------|-------------|------------------|
| Spioniro | `games/spioniro/` | 3–10 | Ja (Lobby) | ✅ |
| Color Clash (UNO) | `games/uno/` | 2–4 | Ja | ✅ |
| Turbo Rush | `games/turborush/` | 1–4 | Ja (Race) | ✅ |
| Casino (Hub) | `games/casino/` | 1 / Poker n | Poker | ✅ |
| Suika | `games/suika/` | 1 | Nein | ✅ |
| Memory | `games/memory/` | 2–6 | Ja | ⚠️ nur teils |
| Schach | `games/chess/` | 2 | Ja | ⚠️ (über Casino/Direktlink) |
| Quoridor | `games/quoridor/` | 1–2 | Bot/lokal | ⚠️ |
| Schiffe versenken | `games/battleships/` | 2 | Ja | ⚠️ (In Bearbeitung) |
| Skyward Defense | `games/skyward-defense/` | 1 | Nein | 🔒 Alpha |
| DevArena/Alpha | `games/devarena/` | — | — | 🔒 Alpha |

### Detailnotizen pro Spiel

[[spiele/Spioniro]] · [[spiele/UNO]] · [[spiele/TurboRush]] · [[spiele/Casino]] ·
[[spiele/Suika]] · [[spiele/Memory]] · [[spiele/Chess]] · [[spiele/Quoridor]] ·
[[spiele/Battleships]] · [[spiele/Skyward-Defense]]

> „Im Hub verlinkt?": Der Haupt-Hub `index.html` verlinkt direkt 6 Spiele.
> Die restlichen sind über Direktlinks/Untermenüs erreichbar — siehe
> `CODE_AUDIT.md` (Architektur) und [[Offene Aufgaben]].

### Casino-Subspiele (`games/casino/`)

`blackjack`, `roulette`, `poker`, `plinko`, `mines`, `crash`, `tower`,
`chicken`, `hilo`, `keno`, `craps`, `horses`, `overunder`, `wheel` (14 Spiele).
Geteilter Code in `games/casino/shared/` (`bank.js`, `bankpot.js`, `cards.js`,
`chips.js`, `history.js`, `leaderboard.js`, `online.js`, `session-lock.js`,
`casino-chrome.js`, `anim.js`, `roulette.js`, `ui.css`).

Einige Subspiele haben **modularisierte Logik** (gutes Muster):
`mines/minesEngine.js` + `minesMath.js` + `minesAchievements.js`,
`plinko/plinkoMath.js` + `plinkoPhysics.js` + `plinkoMultipliers.js`.

### TurboRush — modularer `src/`-Baum

TurboRush ist das technisch anspruchsvollste Spiel: ES-Module unter
`games/turborush/src/` (track-Generierung, Geometrie, RNG). Enthält jedoch
**Test-/Dev-Artefakte** (`test*.html`, `seed-lab.html`, `src/*-test.js`),
die ins Cleanup gehören — siehe `CLEANUP_PLAN.md`.

### Skyward Defense (Alpha)

Balancing komplett in `config.js` (nur diese Datei tunen). Türme/Boden als
SVG-Sprites in `assets/`. Währung = Diamanten 💎. Zugang via [[Komponenten#beta-guard.js]].
