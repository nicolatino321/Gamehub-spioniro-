# 📦 Spioniro Game Hub – Releases

## [v1.0.0](https://github.com/nicolatino321/Gamehub-spioniro-/releases/tag/v1.0.0) – Turbo Rush Realtime Multiplayer
**Release Date:** 2026-05-16  
**Download:** [ZIP](https://github.com/nicolatino321/Gamehub-spioniro-/archive/refs/tags/v1.0.0.zip)

### ✨ Neue Features
- **Realtime-Multiplayer für Turbo Rush**
  - Supabase Realtime Lobby-System
  - 6-stellige Zahlencodes (einfache Eingabe, Handy-Zahlen-Tastatur)
  - Schnelles Join/Leave mit Heartbeat
  
- **Online-Features**
  - **Ghost-Cars**: Remote-Spieler-Autos werden interpoliert (20 Hz Broadcast + 110 ms Jitter-Delay)
  - **Lobby-Sync**: Host ändert Schwierigkeit/Streckenlänge → alle Clients aktualisieren automatisch
  - **Seed-Sync**: Strecken-Seed persistiert in DB → konsistente Strecke für alle
  - **Position-Snapshots**: 2 Hz DB-Persistung für Late-Joiner und Reconnect
  
- **Robustheit**
  - Automatisches Reconnect bei Disconnect (bis 6 Versuche, 2 s Wartezeit)
  - Presence-System: Online-Status Tracking mit 5 s Heartbeat
  - Tab-Reaktivierung: Auto-Reconnect bei Wiederaktivierung
  - Late-Join-Support: Ghost-Cars werden dynamisch erstellt

### 🐛 Behobene Fehler
- **Wand-Rendering auf Netlify**: Winding-Order korrigiert (inverted walls)
- **Material-Culling**: `DoubleSide` → `FrontSide` für explizites Winding

### 📊 Technische Details
- **Datenbank**: 
  - `race_lobbies` – Lobby-State (players[], seed, difficulty, trackLength)
  - `race_positions` – Position-Snapshots für Reconnect
  - Beide in `supabase_realtime` Publication
  
- **Code**:
  - `multiplayer.js v5` – ~600 Zeilen Realtime-Manager
  - `game.js` – Ghost-Integration + Lobby-Sync
  - `walls.js` + `materials.js` – Winding-Fixes
  
- **Commits**: 2 | Code Lines: +1145 | Größe: ~34 KB (JS)

### 🚀 Installation
1. **Download**: [v1.0.0.zip](https://github.com/nicolatino321/Gamehub-spioniro-/archive/refs/tags/v1.0.0.zip)
2. **Extrahieren** und lokal testen
3. **Supabase-Setup** (falls noch nicht done):
   - `setup.sql` in Supabase SQL-Editor ausführen
   - `env.js` hat bereits die Keys (falls schon konfiguriert)

---

## 📝 Changelog-Format
Zukünftige Releases folgen diesem Format:
```
## [vX.Y.Z] – Release-Title
### ✨ Neu
### 🐛 Behoben
### 📊 Technische Details
### 📥 Installation
```

**Immer beim Release erstellt:**
- Git Tag (`git tag -a vX.Y.Z`)
- GitHub Release (Download-ZIP verfügbar)
- Eintrag in dieser Datei
