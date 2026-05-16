# 📦 Spioniro Game Hub – Releases

## [v1.2.0](https://github.com/nicolatino321/Gamehub-spioniro-/releases/tag/v1.2.0) – Sync-Politur, Finish-Flow, Mobile-HUD
**Release Date:** 2026-05-16
**Download:** [ZIP](https://github.com/nicolatino321/Gamehub-spioniro-/archive/refs/tags/v1.2.0.zip)

### ✨ Neue Features
- **Synchroner Race-Start**: Host setzt `startsAt`-Timestamp → alle Clients starten den Countdown zur gleichen Sekunde, mit "Lädt…"-Phase davor
- **Minimap-Ziel-Marker**: weiße Linie quer zur Strecke + weißer Dot zeigt Start/Ziel
- **Minimap-Größen-Slider** in den Einstellungen (72-180 px, persistent)
- **Farben-System überarbeitet**: 12 klar unterschiedliche Farben (Rot/Orange/Gelb/Grün/Cyan/Blau/Violett/Pink/Braun/Weiß/Schwarz/Grau), belegte Farben werden im Picker gesperrt
- **Finish-Geist**: Eigener Spieler wird nach Finish halbtransparent dargestellt (für sich selbst), bleibt aber spielbar; andere Spieler sehen ihn nicht mehr

### 🐛 Behobene Fehler
- **Rubberbanding / Positions-Rücksprung**: 
  - DB-Snapshots werden nur noch als Initial-Sample bei leerem Buffer akzeptiert (keine alten Werte überschreiben aktuelle)
  - Monotoner Render-Kopf pro Spieler: `safeTarget = max(target, lastTarget)` – Frame-Reihenfolge kann nicht rückwärts gehen
  - Buffer-Auto-Cleanup verwirft Samples >250 ms vor dem Render-Kopf
  - Out-of-order-Drop auf Buffer-Eingang
  - Keine Extrapolation mehr (verhindert "weit, dann zurück")
  - Rückwärts-Schritt-Detektion: Punkt entgegen der Bewegungsrichtung wird verworfen
  - Lifecycle vs. Position getrennt: nur EIN Schreibweg auf Ghost-Mesh (Render-Loop)
- **Race endet zu früh**: Endet erst, wenn ALLE Spieler im Ziel sind; 90-s-Safety-Net falls jemand hängt
- **Direkt neue Runde**: Beim Race-Start wird nicht mehr ins Race gesprungen, wenn der Spieler noch auf Results ist
- **Ziel-Erkennung zu früh**: Trigger-Radius für Finish-Übergang von 25 m → 9 m, plus Vorwärts-Bewegungs-Check
- **Auto-Ruckeln beim Lenken**: STEER_LERP_ON 7.0 → 5.5, plus zusätzlicher Steer-Damping bei kleinen Werten (verhindert ersten-Frame-Knick)
- **HUD auf Mobile**: Boost/kmh jetzt ganz unten (statt 172 px über Edge = verdeckte Sicht). Größere Pills (60 px hoch), `width:fixed` + `tabular-nums` = absolut kein Wackeln
- **Minimap**: Oben rechts statt unten rechts, Position fixed (verdeckt Touch-Controls nicht mehr)
- **Uno-Emoji-Sync**: Emoji wird jetzt server-authoritative in `player.emoji` gespeichert (vorher nur lokal → unterschiedliche Emojis je Client)
- **Spioniero-Emoji-Sync**: Initial-Track liest Emoji aus localStorage (`spyMyEmoji`), Emoji-Pick persistiert dort

### 📊 Technische Details
- `multiplayer.js`: Rubberbanding-Schutz (`_lastRenderT`, `_lastOut`, Buffer-Cleanup), `setIdentity`, START_LEAD_MS=4500
- `game.js`: `applyInterpolatedGhost` (einziger Position-Writer), `showStartLoader`, Finish-Geist-Optik
- `race.js`: `FINISH_R=9`, Vorwärts-Check, All-Finished-Bedingung + 90-s-Safety, Minimap-Ziel-Marker
- `car.js`: Steer-Ramp weicher, Steer-Damp bei kleinen Werten, 12 neue Farben
- `index.html`: Mobile-HUD-CSS, Minimap fixed-top, `--mm-size` CSS-Variable, Minimap-Slider in Settings
- `games/uno/index.html`: `assignEmojis` nutzt `p.emoji`, `updateLobbyEmoji` schreibt in DB
- `games/spioniro/index.html`: `spyMyEmoji` localStorage-Persistence

---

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
