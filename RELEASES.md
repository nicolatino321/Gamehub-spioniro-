# 📦 Spioniro Game Hub – Releases

## [v1.4.0](https://github.com/nicolatino321/Gamehub-spioniro-/releases/tag/v1.4.0) – Fullscreen-Hardening, HUD-Größe, kleinere UX-Fixes
**Release Date:** 2026-05-16
**Download:** [ZIP](https://github.com/nicolatino321/Gamehub-spioniro-/archive/refs/tags/v1.4.0.zip)

### ✨ Neue Features
- **App-Fullscreen** (immun gegen ESC): eigener Vollbild-Modus über CSS-Klasse `body.app-fullscreen`. Verlassen NUR über großen X-Button oben rechts.
- **Refresh/Reload-Block**: F5 und Ctrl/Cmd+R werden überall blockiert (Hub + alle 3 Spiele). beforeunload-Confirmation wenn man eine Lobby/ein Spiel verlassen würde.

### 🐛 Behobene Fehler
- **Turbo Rush HUD-Pills unten**: Vergrößert auf 72 px Höhe, 36 px Schrift (vorher 60/28). 200×170 px breit — dreistellige KMH + 100 % Boost passen komfortabel.
- **"Farbe"-Beschriftung weg** im UNO Wild-Card-Picker und Turbo Rush Color-Picker (Solo-Setup, Online-Setup, Identity-Sheet).
- **Turbo Rush: Verlassen öffnet manchmal neues Spiel**: Race-Start-Trigger prüft jetzt, ob `screenLobby` sichtbar ist. Beim Verlassen wird `gameMode` sofort auf `'solo'` gesetzt + `_lastLaunchedSeed=null`. Kein versehentliches Re-Spawn ins Race mehr.
- **Turbo Rush Home-Screen mittig**: Wie bei UNO Setup — Buttons zentriert, einheitliches Layout.

### 📊 Technische Details
- `games/uno/index.html`, `games/spioniro/index.html`, `games/turborush/index.html`: `window.AppFullscreen` mit CSS-Klasse statt Browser-Fullscreen-only; floating Exit-X-Button.
- Refresh-Block: keydown-capture + beforeunload.
- `games/turborush/index.html`: HUD `.hud-big-pill` 72×170-200 px, `.hud-big-val` 36 px / min-width 80; Home-Screen `align-items:center;justify-content:center`.
- `games/turborush/game.js`: `leaveCurrentRace()` setzt `gameMode='solo'` zuerst; `onLobbyStateChange` prüft `screenLobby`-Sichtbarkeit vor `launchMulti`.

---

## [v1.3.0](https://github.com/nicolatino321/Gamehub-spioniro-/releases/tag/v1.3.0) – UNO-Politur, Suika, Kick-Funktion, Fullscreen
**Release Date:** 2026-05-16
**Download:** [ZIP](https://github.com/nicolatino321/Gamehub-spioniro-/archive/refs/tags/v1.3.0.zip)

### ✨ Neue Features
- **Suika** im Game-Hub mit Blaubeer-Logo (Platzhalterseite, „In Entwicklung")
- **Fullscreen-Modus** in der Topbar aller drei Spiele (UNO, Spioniero, Turbo Rush)
- **Kick-Funktion (Host)** in allen Online-Lobbys:
  - Turbo Rush: `kickPlayer` im MP-Manager, Kick-Button in der Spielerliste
  - UNO: Kick-Broadcast + DB-Update, gekickter Client sieht „Aus Lobby entfernt"-Meldung
  - Spioniero: erweiterter Kick-Mechanismus (Broadcast + DB-Delete + Confirm)
- **Offline-Anzeige** in der UNO-Lobby: Spieler ohne Heartbeat (>30 s) werden als „offline" markiert
- **Endscreen-Button** „Zurück zur Lobby" (statt „Nochmal" + „Zum Hub")

### 🐛 Behobene Fehler
- **UNO Nachziehstapel**: Einheitliche Rückseite mit Pattern + Stapel-Effekt (kein 🂠-Emoji mehr)
- **UNO Karten-im-Spiel-Anzeige entfernt** (deckPill gestrichen)
- **UNO Karten zentriert + größer**: Stapel 92×130 px, Hand-Karten dynamisch 64-80 px, mittig zentriert
- **Emoji-Sync bei Lobby-Beitritt**: 
  - UNO: Server-Emoji hat Vorrang vor lokalem Cache, kein Überschreiben
  - Spioniero: Host nutzt gespeicherten `spyMyEmoji` aus localStorage statt deterministischen Default
- **Turbo Rush Touch-Lenkruckler auf iOS/iPad**:
  - `setPointerCapture()` hält Pointer-Events am Button (auch wenn Finger rausgleitet)
  - `pointerleave` ENTFERNT (war Hauptquelle des Anfangs-Rucklers)
  - Pointer-IDs werden getrackt → keine doppelten Events
- **Turbo Rush HUD oben links zu klein**: Pills jetzt 118×46 px (statt 88×36), 22 px Schrift, min-width 50 px auf Wert-Span → dreistellige KMH passen rein
- **Map: Eigene Spielerfarbe statt rot**: Marker liest jetzt `playerCar.state.colorIdx` aus `CarFactory.COLORS`
- **Map: Ghost-Spieler-Farben**: Remote-Spieler werden in ihrer echten Farbe gezeichnet
- **Map: Finished-Spieler werden NICHT mehr auf Map gezeichnet** (kein Geister-Bug mehr)
- **Spioniero Voting**: 
  - `dbUpsertMember` direkt beim Voting-Start → eigener Spieler immer als „aktiv" gezählt
  - Tie-Detection: bei Gleichstand → kein Resultat (= Spieler-Sieg statt falschem Leader)
  - Sauberer `resolveVoteLeader`-Helper, der den Algorithmus zentral hält
- **Zombie-Spieler in UNO**: Host-Heartbeat-Tick prüft `last_seen` aller Members, markiert verspätete (>30 s) als `connected:false`

### 📊 Technische Details
- `games/uno/index.html`: pile-card CSS überarbeitet (Pattern statt Emoji), deckPill entfernt, Hand-Sizing dynamisch, Kick-Button + Broadcast-Empfänger, Offline-Detection, Fullscreen-JS
- `games/spioniro/index.html`: Voting `resolveVoteLeader`, Host-Kick mit Confirm + DB-Delete, Fullscreen-JS, Host-Emoji-Fix
- `games/turborush/multiplayer.js`: `kickPlayer`, `getKickList`, `kicked`-Broadcast, `onKicked`-Callback
- `games/turborush/game.js`: Touch-Input rewrite mit Pointer-Capture, Map-Farbe via CarFactory.COLORS, Endscreen-Button-Logik, Kick-Buttons in renderOnlinePlayers, `onIWasKicked`
- `games/turborush/race.js`: Map-Farben aus Spieler-Daten, finished-Spieler nicht gezeichnet
- `games/turborush/index.html`: HUD oben links 118×46, Fullscreen-Button, Endscreen-Button geändert
- `games/suika/index.html`: NEU – Platzhalterseite mit Blaubeer-Logo
- `index.html`: Suika-Karte im Game-Hub

---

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
