# Turbo Rush (neu) – `games/turborush-next/`

Komplett überarbeitetes Turbo Rush. Stand: 19.11.2026. **Vorerst nur in der DevArena** (`beta-guard.js`,
Zurück-Link → `/games/devarena/`). Das bisherige Turbo Rush (`games/turborush/`) läuft unverändert im Hub weiter,
bis umgestiegen wird (Abschnitt 7).

## 1. Idee

Weiterhin Turbo Rush, also Zeitfahren im Trackmania-Stil – **keine Items, keine Bots, kein Drift-Turbo** –, aber
auf echten 3D-Rennstrecken mit Höhenprofil. Technik aus Turbo Rush Evolution (Streckengenerator, Gelände,
Physik, Low-Poly-Darstellung, Realtime-Netz), umgebaut zur Rennstrecke.

Entscheidungen des Nutzers (19.11.2026): erst DevArena, dann tauschen · Bestenlisten beim Umstieg neu starten ·
Streckenelemente nur Steilkurven + Hügel sowie Brücken & Kreuzungen (keine Sprünge, Tunnel, Talbrücken,
Boost-Felder) · Fahrgefühl „Trackmania-Grip + Rutschen“ · keine Tribünen.

## 2. Aufbau

Eigenständige Kopie der Evolution-Module (kein Import über Spielgrenzen, eigener Zufallsgenerator `core/rng.js`):

```
games/turborush-next/
  index.html, style.css           Oberfläche (Startmenü, Time Trial, Solo, Lobby, HUD, Touch, Ergebnis)
  js/main.js                      Bildschirme, Rennaufbau, Neustart, Geister, Online-Ablauf
  js/race.js                      Zeitfahren: Checkpoints, Zwischenzeiten, Runden, Zurücksetzen (rein)
  js/ghost.js                     Bestzeit-Aufzeichnung/-Wiedergabe, lokale Speicherung
  js/timetrial.js                 Zeiträume 3 Std / täglich / 7 Tage (Europe/Berlin) → Seed
  js/hud.js                       Uhr (Tausendstel), Zwischenzeit ±, Runde, CP, Minimap, Online-Rangliste
  js/track/venues.js              Schauplätze Grand-Prix-Ring, Wüstenring, Herbstring (flaches Gelände)
  js/track/{layout,circuit,profile,trackModel,terrain}.js   wie Evolution (Protokoll trn1, ohne Original-Rückfall)
  js/physics/vehicle.js, cars.js  Rennwagen, Stil „race“ (Grip + Bremsrutschen)
  js/physics/ai.js                nur für Prüfstände/Autopilot
  js/render/*                     Welt mit Rennstrecken-Ausstattung, Low-Poly-Rennwagen, Effekte, Kamera
  js/input.js, audio.js, net.js   Eingabe (CP/Neustart), Ton, Realtime-Kanal trnext-<CODE>
```

## 3. Strecken und Welt

- Grundriss aus `circuit.js` (frei/gestreckt/Stadtkurs, keine Gerade > 170 m), 22 % Achterkurse mit Brückenkreuzung.
- Planer ohne Tunnel, Talbrücken, Schanzen, Buckelpisten; viel Kuppen/Hügel und Steilkurven. Boost-Felder und
  Item-Reihen werden in `trackModel.js` verworfen.
- Gelände: flache, leicht wellige Ebene mit niedrigem Randhügelkranz, gleiche Hüllen/Steigungsgrenzen wie Evolution
  (Dämme und Einschnitte an Hügeln). Bäume erst ab 30 m neben der Strecke (`props.clear`).
- Ausstattung (`world.js`): Kiesbetten außen in Kurven (Seitenstreifenfarbe), Betonmauern mit Werbetafeln
  (Farben je Schauplatz) und Fangzaun, Steilwand rot-weiß außen in Steilkurven, Reifenstapel an schnellen Kurven,
  Leitplanke wo es steil abfällt, Boxengebäude mit Turm an der Startgeraden, Streckenposten, Checkpoint-Tore
  (blau-weißer Querträger), Zieltor mit Startampel. Keine Tribünen.

## 4. Fahren

- Ein Rennwagen (`cars.js`), Farbe frei wählbar. Tempo-Klasse je Schwierigkeit (×0,92 … ×1,12, ≈ 158 km/h auf „Mittel“).
- Stil „race“ (`vehicle.js`): viel Grip, kein Drift-Knopf, kein Hüpfer. **Rutschen**: Bremse + deutliches Einlenken
  bei > 50 km/h → Querführung ×0,3, Gierrate ×1,45, Bremse verzögert nur 20 % → das Heck kommt, Tempo bleibt.
  Bei Vollausschlag über 108 km/h etwas weniger Grip (lebendiges Heck).
- Gleiche Fahrbahnphysik wie Evolution (stetige Projektion, kein Flattern in Steilkurven).

## 5. Rennablauf (`race.js`)

- Alle starten am selben Punkt 9 m vor der Linie; Countdown 3 s mit Startampel.
- Checkpoints: `clamp(round(L / 230), 4, 9)` gleichmäßig je Runde; Ziel = Start/Ziel-Linie. Fortschritt über
  `v.dist` (stetig, keine Abkürzung möglich).
- Zwischenzeit an jedem Checkpoint gegen die persönliche Bestzeit (grün/rot), Rundenzeiten, Endzeit in ms.
- Enter/R (Touch „CP“, Gamepad X/LB): stehend an den letzten Checkpoint, Uhr läuft weiter.
  Rücktaste/Entf (Touch ↺, Gamepad Select): Lauf sofort neu (Welt bleibt, nur das Rennobjekt wird neu gebaut).
- Online: andere Fahrer sind Geister ohne Kollision (durchscheinend), Positionen mit 12 Hz, Zieleinlauf auch in
  jedem Positionspaket, Ende wenn alle im Ziel oder 40 s nach dem Ersten.

## 6. Geister und Time Trial

- `ghost.js`: Aufzeichnung 15 Hz (x, y, z, Gierwinkel, Tempo), Wiedergabe linear interpoliert. Je Strecke
  (Seed + Einstellungen) Bestzeit, Zwischenzeiten und Geist in `localStorage`, höchstens 12 Strecken.
- `timetrial.js`: Schlüssel je Zeitraum nach Europe/Berlin (3-Stunden-Slot, Tag, ISO-Woche), Seed =
  `fnv1a("trn-tt:<zeitraum>:<schlüssel>")`. Einstellungen: 3 Std und täglich Schwer/Mittel, 7 Tage Extrem/Lang.
- Bis zum Umstieg **keine Online-Bestenliste** (die Live-Listen des alten Turbo Rush bleiben unberührt).

## 7. Umstieg (noch offen)

1. Backend: Bestenlisten neu starten (Entscheidung des Nutzers). Vorschlag: Migration, die
   `turborush_time_trial_scores` und die Turnier-Tabelle um `game_version smallint not null default 1` erweitert,
   Submit/Leaderboard-RPCs um `p_version` ergänzen (neue Version = 2) und nur Einträge der aktuellen Version
   anzeigen; Seeds der neuen Version clientseitig wie in `timetrial.js` (oder serverseitig gleich berechnen).
   Ghost-Format der neuen Version (`{rate, data, time}`) in die Größenprüfung der RPC aufnehmen.
2. Time-Trial-Bildschirm an die RPCs anbinden (Bestenliste, Geist des Ersten laden), Turniere übernehmen.
3. `games/turborush/` durch den Inhalt von `games/turborush-next/` ersetzen (oder Hub-Eintrag umbiegen), `beta-guard.js`
   entfernen, Zurück-Link auf `/`, `sw.js`-Precache und `netlify.toml` anpassen, Online-Lobbys ggf. weiter über
   Realtime-Kanäle (keine `race_lobbies` mehr nötig).
4. Altes Turbo Rush archivieren (Seed-Lab usw. nur noch für Entwicklung).

## 8. Prüfungen

- `npm run test:turborush-next [anzahl]` – Strecken (keine Sprünge/Tunnel/Boosts, Geraden ≤ 175 m), Gelände,
  KI-Fahrt durch alle Checkpoints ins Ziel inkl. Zurücksetzen, keine Mini-Abheber, Geist-Rundlauf, Time-Trial-Seeds.
  Letzter Lauf mit 40 Strecken: alles bestanden (Ø Runde 35 s).
- `npm run test:turborush-next-ui -- http://127.0.0.1:3100` – Menü, Time Trial, Solo, Fahren, CP-Rücksetzen,
  Autopilot ins Ziel, Bestzeit + Geist, Neustart-Taste, Handy-Touch, Online mit zwei Browsern (23 Prüfungen).
- Lokal: `node scripts/serve-local.mjs 3100`, Beta-Sperre mit `?mock=1`, Schnellstart `?mock=1&autostart=1&seed=123&biome=gp`.
