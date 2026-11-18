# Turbo Rush Evolution

Eigenständige Fun-Racer-Version von Turbo Rush unter `games/turborush-evolution/`. Stand: 18.11.2026.
**Vorerst nur in der DevArena** (`beta-guard.js`, Zurück-Link → `/games/devarena/`), nicht im Hub, nicht in der Sitemap.
Das Original-Turbo-Rush (`games/turborush/`) ist unverändert.

## 1. Ziel und Abgrenzung zum Original

| Bereich | Turbo Rush (Original) | Evolution |
| --- | --- | --- |
| Strecke | flache 2D-Mittellinie, Wände links/rechts | echte 3D-Strecke: Höhenprofil, Überhöhung, Kuppen, Schanzen, Tunnel, Brücken, Achterkurse mit Brückenkreuzung |
| Umgebung | Wiese, Tribünen, Bäume | 4 Landschaften mit passendem Gelände (Dämme, Einschnitte, Täler mit Wasser, Berge über Tunneln), Fernberge, Wolken |
| Physik | 2D-Fahrmodell | Schwerkraft auf der Fahrbahnfläche, Abheben/Flug/Landung, Drift mit Mini-Turbo, Tricks |
| Fahrzeuge | Formel-Rennwagen | 5 Alltagsautos mit eigenen Werten |
| Items | keine | 9 eigene Items, positionsabhängig verteilt |
| Mehrspieler | `race_lobbies`-Tabelle + Realtime | nur Realtime (Presence + Broadcast), getrennte Kanäle `trevo-<CODE>` |

Wiederverwendet (nur lesend importiert): die Sektor-Pipeline des Originals für den 2D-Verlauf
(`games/turborush/src/track/index.js → buildTopology`) und dessen Zufallsgenerator (`src/core/rng.js`).
Evolution ändert keine Original-Datei. Ändert jemand später den Original-Generator, ändern sich auch die
Evolution-Rundkurse – Mehrspieler bleibt trotzdem konsistent, weil alle Clients dieselben Dateien laden und die
Streckensignatur beim Start verglichen wird.

## 2. Aufbau (ES-Module, kein Build)

```
games/turborush-evolution/
  index.html, style.css          Oberfläche (Cartoon-Tokens der Seite), THREE r128 vom CDN
  js/main.js                     Bildschirme, Rennaufbau, Spielschleife, Ereignisse, Mehrspieler-Ablauf
  js/core/util.js                Mathe, Rauschen, Hash; Zufall aus dem Original-rng.js
  js/track/layout.js             2D-Verlauf: Rundkurs (Original-Pipeline, ×1,12) oder Achterkurs (eigener Generator)
  js/track/profile.js            Höhenprofil, Elemente, Breiten, Seitenstreifen, Banking, Boost-Felder, Item-Reihen
  js/track/trackModel.js         fertige 3D-Strecke + Abfrage-API (locate, surface, frameAt, pointAt, Signatur)
  js/track/biomes.js             Landschaften (reine Daten)
  js/track/terrain.js            Gelände-Höhenfeld, Farben, Objektverteilung (rein)
  js/physics/vehicle.js          Fahrphysik (rein, Node-testbar)
  js/physics/cars.js             Fahrzeugtypen und abgeleitete Kennzahlen
  js/physics/ai.js               KI: Ideallinie, Tempoprofil, Pure Pursuit, Drift, Ausweichen
  js/items/items.js              Item-Definitionen und Verteilung
  js/items/itemSystem.js         Kapseln, Geschosse, Fallen, Treffer, Bot-Entscheidungen (rein)
  js/race.js                     Startaufstellung, Countdown/Raketenstart, Simulation, Ränge, Ziel (rein)
  js/render/*.js                 Welt, Autos, Partikel, Kamera, Texturen, Geometrie-Helfer (THREE)
  js/hud.js, input.js, audio.js, net.js
```

Alles unter `track/`, `physics/`, `items/` und `race.js` läuft ohne Browser – darauf bauen die Strecken-Tests auf.

## 3. Strecken-Algorithmus

1. **2D-Verlauf** (`layout.js`): 70 % Rundkurse aus der Original-Pipeline (Typ klassisch/fließend/technisch je Seed,
   schnittfrei, Korridorprüfung, Rerolls), 30 % Achterkurse (gestörte Gerono-Lemniskate, genau eine Kreuzung,
   Kreuzungswinkel ≥ 38°, Mindestradius, Korridorprüfung außerhalb der Kreuzung). Danach centripetal-Catmull-Rom auf
   3 m neu abgetastet; Startpunkt = geradeste Stelle (nicht an der Kreuzung).
2. **Elemente planen** (`profile.js`, Reservierungsliste gegen Überschneidungen): Startbereich, Kreuzungszonen,
   Sprungschanzen (nur auf langen Geraden, Boost-Feld 34 m davor), Steilkurven (lange gleichsinnige Bögen,
   Boost-Feld am Ausgang innen), Kuppen, Buckelpisten, Tunnel, Talbrücken. Häufigkeit je Schwierigkeit, Länge und
   Landschaft (z. B. mehr Tunnel im Gebirge, mehr Brücken an der Küste).
3. **Höhenprofil h(s)**: periodische Fourier-Reihe (geschlossener Kurs!) mit begrenzter Steigung
   (Leicht 8,5 % … Extrem 16 %), Zielspanne 9–24 m. Elemente sind Schichten: Glättung zu einer *geraden Rampe*
   zwischen Kern-Anfang und -Ende (keine künstlichen Stufen) plus Form (Schanze, Gauß-Kuppe, Kosinus-Buckel,
   Brückenbogen). An der Achter-Kreuzung heben/senken Gauß-Glocken die beiden Durchfahrten auf ≥ 9 m Abstand.
   Die Steigung wird geprüft und die Amplitude bei Bedarf schrittweise verkleinert.
4. **Breiten/Seitenstreifen/Banking**: variable Fahrbahnbreite (±10–15 %), Auslaufzonen außen in Kurven bis 12 m,
   schmal in Tunnel/Brücke/Schanze; begrenzt durch den Abstand zu anderen Streckenteilen und den Kurvenradius.
   Überhöhung leicht aus der Krümmung, in Steilkurven bis 23°.
5. **Fahrfläche**: `y(s,d) = h(s) + tan(bank(s))·d`. h(s) ist analytisch (0,5-m-Tabelle mit Catmull-Rom). Physik und
   Darstellung nutzen exakt dieselbe Fläche. Seitlich begrenzt durch immer sichtbare Banden.
6. **Gelände** (`terrain.js`): fBm-Rauschen (+ Grate, Terrassen im Canyon, Küstenabfall), Hügel-Stempel über Tunneln,
   Fluss-Täler unter Talbrücken (Wasser bei y = 0). Nahe der Strecke weich auf Fahrbahnhöhe gezogen (Dämme und
   Einschnitte), unter Brücken tief gehalten, in Tunneln ausgespart, an Schanzen dem tiefsten Punkt gefolgt.
7. **Determinismus**: nur Mulberry32 mit Namensräumen je Zweck; die Signatur (`track.signature`) über Knoten,
   Höhen, Breiten, Banking und Elemente wird im Mehrspieler-Start mitgeschickt und verglichen.

## 4. Fahrphysik (`vehicle.js`)

- Fester Takt 120 Hz, Darstellung interpoliert; `G = 26 m/s²` (Arcade).
- **Am Boden**: Vorwärts-/Seitenrichtung in der Fahrbahnebene; Motor mit Tempo-Kurve, Hangabtrieb `G·Steigung·0,8`,
  Seitenhaftung als exponentielle Dämpfung, Gierrate sinkt mit dem Tempo (enge Kurven brauchen Bremse oder Drift),
  Steilkurven geben bis +55 % Lenkhilfe. Danach exakt auf die Fläche gesetzt, Geschwindigkeit auf die neue Ebene
  gedreht (Betrag bleibt).
- **Abheben**: diskrete Form von `v²·κ > g` – fällt die Fläche in einem Schritt weiter weg als `½·g·dt²`, fliegt das
  Auto. Die Neigung wird dabei *einseitig in Fahrtrichtung* gemessen, damit die Normale kurz vor einer Schanzenkante den
  Abbruch noch nicht „sieht“ (sonst verliert das Auto vor dem Absprung seine Vertikalgeschwindigkeit).
- **Flug/Landung**: ballistisch, leichte Luftsteuerung, Tunneldecke; Landung mit Impulsverlust nach Aufprallwinkel,
  Trick-Boost (Drift-Taste kurz nach dem Absprung).
- **Drift**: Taste → Hüpfer, beim Aufsetzen mit Lenkung Drift; Aufladung in 3 Stufen (blau/orange/violett) → Mini-Turbo.
- **Begrenzung**: Korridor `[-(halfW+shL), halfW+shR]` minus Autobreite, Abprallen mit Tempoverlust, Nase wird von
  der Wand weggedreht. Sicherheitsnetz: nie unter der Fläche, NaN → Zurücksetzen.
- **Zurücksetzen**: Taste R oder automatisch nach 3,2 s Feststecken; nie auf Schanze/Grube.

## 5. Fahrzeuge

Flitzer (Kompakt), Limousine, Coupé, Pickup, Kleinbus – Werte 1–5 für Tempo, Beschleunigung, Handling, Gewicht,
Gelände (`cars.js → deriveSpec`). Rennklasse je Schwierigkeit (×0,9 … ×1,11 Tempo). Modelle aus extrudierten
Seitenprofilen mit Radläufen, je Material zusammengeführt (≈ 10 Zeichenaufrufe pro Auto).

## 6. Items (eigene Namen und Mechaniken)

Nitro, Nitro ×3, Schockpuck (prallt von Banden ab, mit Bremse nach hinten), Suchdrohne (folgt der Strecke zum Auto
davor), Ölfleck, Schutzblase (fängt einen Treffer), Windmagnet (Schub + Zug zum Vordermann, schubst ihn), Sprungfeder
(überspringt Fallen und Geschosse), Orbitalstrahl (trifft nach Warnung den Führenden, nur im hinteren Feld, Abklingzeit).
Verteilung nach Platzierungsanteil (vorn Verteidigung, hinten Aufholhilfe), Modus „Chaos“ und „Aus“. Item-Reihen
plant der Streckengenerator auf geraden, sicheren Abschnitten (nicht auf Schanzen, in Tunneln, auf Kuppen).

## 7. Mehrspieler (`net.js`)

- Kanal `trevo-<CODE>` (Supabase Realtime), **keine Datenbanktabelle** → keine Berührung mit `race_lobbies` des
  Originals, keine Migration nötig.
- Lobby-Zustand in Presence; Host = wer sich als Host meldet bzw. frühester Beitritt (automatische Übergabe).
- Start: Host schickt Seed, Einstellungen, Startaufstellung (inkl. Bots) und Streckensignatur.
- Positionen 12 Hz als kompakte Zeilen inkl. **Höhe y**, Distanz, Flags (Boden, Boost, Schild, Drift, Dreher, Magnet,
  Respawn, Ziel) und Zielzeit; Empfänger interpolieren mit 110 ms Puffer und kurzer Vorhersage.
- Items: „Opfer entscheidet“ – alle simulieren Geschosse aus denselben Startdaten, Treffer prüft nur der Besitzer des
  getroffenen Autos (beim Host auch für die Bots) und sendet sie.
- Robustheit: automatische Wiederverbindung mit Backoff, Zieleinlauf zusätzlich in jedem Positionspaket, Fahrer ohne
  Daten > 8 s werden ausgeblendet, Rennende nach allen Zieleinläufen oder 40 s nach dem ersten.

## 8. Bedienung

Tastatur (frei belegbar): Pfeile/WASD, Leertaste/Shift Drift, E/J Item (mit Bremse nach hinten), C Rückblick,
R Zurücksetzen, Esc/P Pause. Gamepad: RT/LT, A/RB Drift, X/LB Item. Touch: Lenktasten, Drift, Item, Bremse,
Auto-Gas (abschaltbar). Einstellungen: Grafik (Auto/Hoch/Mittel/Niedrig), Kamera, Namensschilder, Lautstärke.

## 9. Leistung

Instanzierte Objekte, zusammengeführte Auto-Geometrien, Partikel-Pool ohne Allokation, Schatten nur auf „Hoch“
(Schattenkamera folgt dem Spieler), dynamische Auflösung (Pixelverhältnis 0,6 … Gerätegrenze nach Bildzeit).
Messwert im Test (Mittel, 8 Autos): ~110 Zeichenaufrufe, ~155 k Dreiecke. Streckenbau ~9 ms, Gelände ~80–120 ms.

## 10. Prüfungen

- `npm run test:turborush-evolution-tracks [anzahl]` – Strecken-Prüfstand ohne Browser. Letzter Lauf mit 240 Seeds:
  alles bestanden (172/172 Schanzen mit Boost-Tempo übersprungen, 162 Tunnel, 270 Brücken, 103 Achterkurse, keine
  Festfahrer, nie unter der Fahrfläche, alle Bots kommen mit Items ins Ziel).
- `npm run test:turborush-evolution-ui -- http://127.0.0.1:3100` – Menü, Einrichtung, Rennen, Fahren, Zeichenaufrufe,
  Ergebnis, Handy mit Touch (14 Prüfungen).
- `npm run test:turborush-evolution-mp -- http://127.0.0.1:3100` – zwei Browser über den echten Realtime-Server:
  Lobby, Einstellungen, gleiche Strecke, gegenseitige Positionen inkl. Höhe, Bots, Items, Ziel, Host-Übergabe.
- `node scripts/turborush-evolution-shots.mjs http://127.0.0.1:3100` – Bilder aller Streckenelemente je Landschaft.
- Lokaler Testserver: `node scripts/serve-local.mjs 3100` (Port 3000 = Live-Server), Beta-Sperre lokal mit `?mock=1`.
- Schnellstart zum Ausprobieren: `?mock=1&autostart=1&seed=123&bots=7&difficulty=2&layout=eight&biome=snow`.

## 11. Offene Punkte / Ideen

- Keine Bestenlisten/Time-Trial (bewusst; das Original hat sie, Evolution wäre ein eigenes Backend).
- Bots im Mehrspieler laufen beim Host; verlässt der Host das Rennen, bleiben sie stehen (werden ausgeblendet).
- Freigabe für den Hub: Eintrag in `GAMES` (`index.html`), Sitemap, `beta-guard.js` entfernen, Zurück-Link auf `/`.
