# 📦 Spioniro Game Hub – Releases

## [v1.1.0](https://github.com/nicolatino321/Gamehub-spioniro-/releases/tag/v1.1.0) – Multiplayer-Stabilisierung & UX
**Release Date:** 2026-05-16
**Download:** [ZIP](https://github.com/nicolatino321/Gamehub-spioniro-/archive/refs/tags/v1.1.0.zip)

### ✨ Neue Features
- **Lobby-Inline-Edit**: Name + Autofarbe direkt in der Lobby ändern (Tap auf eigenes Auto). Kein separater Name-Screen mehr.
- **12 Autofarben** (vorher 6)
- **Echtes Ranking**: Live-Position im Rennen basierend auf Runde + Waypoint + Distanz (alle Spieler synchron)
- **Finish-Toasts**: „Du bist im Ziel" + „Spieler X im Ziel" für alle
- **Sichtbarkeit**: Spieler im Ziel werden für andere unsichtbar, fahren aber selbst weiter

### 🐛 Behobene Fehler
- **Sync-Jitter**: Smoothstep-Interpolation + größerer Buffer (150 ms / 12 Samples), Out-of-Order-Sample-Drop → keine Mikro-Teleports mehr
- **Ghost-Lifecycle**: Ghost-Cars werden nicht mehr pro Frame disposed/erstellt
- **Wände auf Netlify**: Zurück zu `DoubleSide` mit `flatShading` (robust gegen Build-Variationen)
- **Race endet zu früh**: Endet jetzt erst, wenn lokaler Spieler fertig ist (vorher: top-3)
- **Geister-Spieler**: Host räumt nach 12 s ohne Presence auf
- **Name-Editing stört**: Re-Render-Debounce während Tippen (Uno + Spioniero) → Tastatur bleibt offen, Fokus erhalten
- **HUD wackelt**: Feste Pill-Breiten + `tabular-nums` → Zahlen ändern Größe nicht mehr

### 📊 Technische Details
- `multiplayer.js`: +setIdentity, +cleanupTicker, +smoothstep, größerer Buffer
- `race.js`: registerCar/unregisterCar für Late-Joiner, Ranking aus Remote-Daten, neue End-Condition
- `game.js`: Identity-Sheet, 12 COLS, Ghost-Lifecycle-Helpers
- Uno + Spioniero: Render-Debounce bei aktiver Name-Eingabe

---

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
