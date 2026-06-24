# Spioniro

**Ordner:** `games/spioniro/` · **Spieler:** 3–10 · **Status:** Live · namensgebend für die Plattform.

## Konzept

Party-Spiel: Alle kennen ein geheimes Wort — **außer dem Spion**. Durch
geschicktes Fragen/Antworten muss die Gruppe den Spion entlarven, bevor er das
Wort errät.

## Dateien

- `index.html` — das komplette Spiel (standalone, viel Inline-Logik).
- `words.json` — die Wortliste (network-first gecached, damit neue Wörter sofort
  live gehen — siehe `sw.js`).

## Backend

- Nutzt **Lobbys**: Tabellen `lobbies` + `lobby_members`
  ([[Datenbank#Tabellen (aus SETUP_COMPLETE.sql, 14 Stück)]]).
- Aufräumen über `cleanup_old_lobbies()` / `cleanup_old_rooms()`.
- Routing/Redirects in `netlify.toml` (`/games/spioniro/lobby/* → index.html`).

## Verwandt

- [[Komponenten#Spiele (games/)]]
- [[Architektur#Realtime / Presence]]
