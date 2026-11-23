# Turbo Rush Evolution

Eigenständige Fun-Racer-Version von Turbo Rush unter `games/turborush-evolution/`. Stand: 19.11.2026
(Low-Poly-Überarbeitung: neuer Grafikstil, neuer Geländegenerator, neues Drift-System, Sonnenküste entfernt;
danach: offene Auslaufzonen + Rückhol-System statt Reifenstapel, Abkürzungen als Testvariante, Bot-Fahrstile,
Kreuzungen in normalen Rundkursen statt eigener Achterkurse, keine sehr langen Strecken, keine Buckelpisten).
**Vorerst nur in der DevArena** (`beta-guard.js`, Zurück-Link → `/games/devarena/`), nicht im Hub, nicht in der Sitemap.
Das Original-Turbo-Rush (`games/turborush/`) ist unverändert.

## 1. Ziel und Abgrenzung zum Original

| Bereich | Turbo Rush (Original) | Evolution |
| --- | --- | --- |
| Strecke | flache 2D-Mittellinie, Wände links/rechts | echte 3D-Strecke: Höhenprofil, Überhöhung, Kuppen, Schanzen, Tunnel, Brücken, Achterkurse mit Brückenkreuzung |
| Umgebung | Wiese, Tribünen, Bäume | 3 Landschaften im Low-Poly-Stil mit passendem Gelände (Dämme, Einschnitte, Flusstäler, Berge über Tunneln), Fernberge, Wolken |
| Physik | 2D-Fahrmodell | Schwerkraft auf der Fahrbahnfläche, Abheben/Flug/Landung, Arcade-Drift mit Mini-Turbo, Tricks |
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
  js/track/layout.js             2D-Verlauf: Rundkurs (circuit.js, Rückfall Original-Pipeline) oder Achterkurs
  js/track/circuit.js            Rundkurse nach echtem Vorbild: Grundriss → ausgerundete Ecken → Schikanen
  js/track/profile.js            Höhenprofil, Elemente, Breiten, Seitenstreifen, Banking, Boost-Felder, Item-Reihen
  js/track/trackModel.js         fertige 3D-Strecke + Abfrage-API (locate, surface, frameAt, pointAt, Signatur)
  js/track/biomes.js             Landschaften (reine Daten: Farben, Geländeform, Objekte, Planer-Vorlieben)
  js/track/terrain.js            Gelände-Höhenfeld mit Steigungsgrenzen, Flächenfarben, Objektverteilung (rein)
  js/physics/vehicle.js          Fahrphysik (rein, Node-testbar)
  js/physics/cars.js             Fahrzeugtypen und abgeleitete Kennzahlen
  js/physics/ai.js               KI: Ideallinie, Tempoprofil, Pure Pursuit, Drift, Ausweichen
  js/items/items.js              Item-Definitionen und Verteilung
  js/items/itemSystem.js         Kapseln, Geschosse, Fallen, Treffer, Bot-Entscheidungen (rein)
  js/race.js                     Startaufstellung, Countdown/Raketenstart, Simulation, Ränge, Ziel (rein)
                                 Raketenstart (23.11.2026): Gas im Fenster ROCKET_WIN = [−1,1; −0,12] s (= während der „1“);
                                 zählt nur echtes Gas (`input.gasManual`), Auto-Gas nicht. Touch: Gas-Knopf im Countdown immer sichtbar.
  js/render/*.js                 Welt, Autos, Partikel, Kamera, Texturen, Geometrie-Helfer (THREE)
  js/hud.js, input.js, audio.js, net.js
```

Alles unter `track/`, `physics/`, `items/` und `race.js` läuft ohne Browser – darauf bauen die Strecken-Tests auf.

## 3. Strecken-Algorithmus

1. **2D-Verlauf** (`layout.js`): Rundkurse aus `circuit.js` (seit 19.11.2026; die alten Kurse aus der
   Original-Pipeline waren verformte Kreise und wirkten gleich). **Kreuzungen** (Wunsch 19.11.2026: der Achterkurs
   war „unnötig“, Strecken sollen einfach ab und zu übereinander fahren): Bei ~45 % der Seeds wird eine Kreuzung
   versucht (20 % davon zwei), indem eine Teilkette des Grundrisses (≈ ½ bzw. ⅓ der Ecken) umgekehrt durchlaufen wird
   (umgekehrter 2-opt-Schritt → genau ein Schnitt der beiden neuen Kanten). Geprüft: Anzahl exakt, Winkel ≥ 40°, keine
   Kurve enger als 45 m im Umkreis von ±36 m, alle Durchfahrten ≥ 240 m auseinander; sonst ohne Kreuzung weiter.
   Ergebnis: ~20 % der Strecken haben eine Kreuzung, zwei kommen praktisch nie zustande (kurze Strecken fast nie).
   `layout=eight` (alter Achterkurs) gibt es nur noch für Prüfstände, nicht mehr im Zufall oder in der Oberfläche.
   **Längen**: Kurz/Mittel/Lang (Faktor 0,8/1,0/1,2); „Sehr lang“ ist entfallen (alte Einstellung → Lang).
   **Mehr Kurven auf schweren Strecken**: längste Gerade je Schwierigkeit 170/140/118/102 m
   (`MAX_STRAIGHT_BY_DIFF`), Kanten werden früher unterteilt (Faktor 1/0,88/0,78/0,7), zusätzliche Grundrissecken
   (+0–2) und Einbuchtungen, Schikanen schon ab 150–220 m Gerade. Grundriss je Archetyp: „frei“ (sternförmiges Polygon
   mit unregelmäßigen Winkelabständen und Einbuchtungen → Haarnadeln), „gestreckt“ (wenige Punkte, Seitenverhältnis
   0,3–0,46 → lange Geraden) oder „Stadtkurs“ (Rand eines zufälligen Polyominos ohne Löcher/Engstellen, ungleiche
   Blockgrößen, Scherung → 90°-Ecken). Jede Ecke wird mit eigenem Radius ausgerundet (flach = schneller Bogen
   110–220 m, Haarnadel nahe Mindestradius 24–44 m je Schwierigkeit), auf langen Geraden optional Schikanen.
   Lange Grundrisskanten (> 190–210 m) werden vorher mit seitlich versetzten Zwischenpunkten unterteilt
   (→ Kurvenfolgen); Kurse mit einer Geraden über `MAX_STRAIGHT` = 170 m (geglättete Krümmung < 1/450) werden
   verworfen. Längste Gerade im Test: Median 102 m, höchstens 168 m (vorher Median 228 m, bis 735 m).
   Prüfung: kein Selbstschnitt, Mindestradius, Korridorabstand; bis 40 Versuche, sonst Original-Pipeline als
   Rückfall (im Test nie nötig). Danach centripetal-Catmull-Rom auf 3 m neu abgetastet; Startpunkt = geradeste
   Stelle (nicht an einer Kreuzung).
2. **Elemente planen** (`profile.js`, Reservierungsliste gegen Überschneidungen): Startbereich, Kreuzungszonen,
   Sprungschanzen (**vorerst abgeschaltet**: `JUMPS_ENABLED = false`, Code bleibt), Steilkurven (lange gleichsinnige Bögen,
   Boost-Feld am Ausgang innen), Kuppen, Buckelpisten, Tunnel, Talbrücken. Häufigkeit je Schwierigkeit, Länge und
   Landschaft (z. B. mehr Tunnel im Gebirge, mehr Schanzen im Canyon).
3. **Höhenprofil h(s)**: periodische Fourier-Reihe (geschlossener Kurs!) mit begrenzter Steigung
   (Leicht 8,5 % … Extrem 16 %), Zielspanne 9–24 m. Elemente sind Schichten: Glättung zu einer *geraden Rampe*
   zwischen Kern-Anfang und -Ende (keine künstlichen Stufen) plus Form (Schanze, Gauß-Kuppe, Kosinus-Buckel,
   Brückenbogen). An jeder Kreuzung heben/senken Gauß-Glocken die beiden Durchfahrten auf ≥ 9 m Abstand.
   Buckelpisten sind seit 19.11.2026 abgeschaltet (`ROLLERS_ENABLED = false`, „die Hubbel nerven“).
   Die Steigung wird geprüft und die Amplitude bei Bedarf schrittweise verkleinert.
4. **Breiten/Seitenstreifen/Banking**: variable Fahrbahnbreite (±10–15 %), Auslaufzonen außen in Kurven bis 12 m,
   schmal in Tunnel/Brücke/Schanze; begrenzt durch den Abstand zu anderen Streckenteilen und den Kurvenradius.
   Überhöhung leicht aus der Krümmung, in Steilkurven bis 23°.
5. **Fahrfläche**: `y(s,d) = h(s) + tan(bank(s))·d`. h(s) ist analytisch (0,5-m-Tabelle mit Catmull-Rom). Physik und
   Darstellung nutzen exakt dieselbe Fläche. Seitlich begrenzt durch immer sichtbare Banden.
6. **Gelände** (`terrain.js`, siehe Abschnitt 3a).
7. **Determinismus**: nur Mulberry32 mit Namensräumen je Zweck; die Signatur (`track.signature`) über Knoten,
   Höhen, Breiten, Banking und Elemente wird im Mehrspieler-Start mitgeschickt und verglichen.

## 3c. Offene Seiten, Rückhol-System, Abkürzungen (19.11.2026)

**Warum**: Die Reifenstapel außen in engen Kurven wirkten wie Fässer. Statt einer anderen Bande gibt es dort jetzt
eine **offene Auslaufzone** (`profile.js → openL/openR`): außen in Kurven mit |κ| ≥ 0,016, Seitenstreifen ≥ 4 m, nicht an
Bauwerken/Start/Steilkurve, mindestens 46 m (`OPEN_CLEAR`) Abstand zu anderen Streckenteilen, Abschnitt ≥ 8 Knoten.
Wo das nicht passt, steht eine niedrige blau-weiße Kurvenmauer (Canyon: Sandsteinmauer).

**Fahren neben der Strecke** (`vehicle.js`): Hinter einer offenen Seite ist das Gelände die Fahrfläche
(`track.setGround(terrain)` in `main.js`; `track.groundSurface` = Höhe + Normale aus `terrain.heightAt`). Ohne Gelände
(Prüfstände ohne Terrain) bleiben offene Seiten geschlossen. Wiese bremst stärker (`GRASS` 0,8 zusätzlich zur
Geländewertung). Der Zustand `v.outside` (Seite) merkt sich, dass das Auto draußen ist: Zurück geht es nur über eine
offene Stelle, eine geschlossene Bande wirkt dann **von außen** (keine Teleports durch die Bande). Das Gelände an
offenen Rändern ist bündig zur Fahrbahnkante (−6 cm statt −30 cm), dort stehen keine Bäume/Felsen (`openNear`).

**Rückhol-System** (`RETURN` in `vehicle.js`): zurück auf die Strecke (Ereignis `respawn`, Grund `offtrack`,
HUD „Zurück auf die Strecke“), wenn das Auto > 16 m hinter der Kante (bzw. > 12 m neben einer Abkürzungsbahn) ist,
> 4,5 m unter die Fahrbahnkante fällt, > 7 s (Abkürzung 12 s) neben der Strecke fährt oder > 2,5 s hinter einer
geschlossenen Bande steckt. Die Kamera darf auf offenen Seiten mit hinaus und bleibt über dem Gelände.

**Abkürzungen (Testvariante, Renneinstellung „Abkürzungen (Test)“, `buildTrack({ shortcuts })`)**: Wichtig zum
Verständnis: Bei Boost-Tempo kann ein Auto in diesem Fahrmodell nicht eng einlenken (Gierrate ∝ 1/(1+v/30)). Die
kürzere Linie innen ist deshalb **kein** enger Schnitt durch den Kurvenscheitel, sondern ein **größerer** Bogen, der
schon auf der Geraden davor abzweigt und danach zurückkommt. `profile.js → planShortcuts` legt je Kurve
(Drehung 40–150°) eine kubische Hermite-Bahn zwischen zwei Mittellinienpunkten (tangential) an und wählt den
Vorlauf so, dass Mindestradius ≥ 50 m, Bahn nie außen, Abstand zum Kurvenmittelpunkt ≥ ¼ R, Weggewinn ≥ 15 m und
Geländeanteil 15–55 m (ein Nitro ≈ 70 m soll ihn abdecken). Kein anderer Streckenteil näher als 34 m. Die Kurve wird
fast eben (≤ 1,2 %), die Querneigung ≤ 0,02; die Innenseite ist im Bahnbereich offen. Das Gelände ist entlang der Bahn
(±7 m + Bankett) exakt eben (`terrain.js → pathNear`, Höhe linear zwischen Ein- und Ausfahrt) – die Knotenbreiten
`cutL/cutR` sind tief in Kurven unscharf zugeordnet und dienen nur als Grobmaß. Auf der Abkürzungsfläche (Flag
`SHORTCUT`) gilt ein Feldweg: halber Seitenstreifen-Verlust, mit Boost **kein** Verlust (Pilz-Prinzip). Kein eigener
Weg im Bild (Nutzerwunsch): nur angedeuteter, abgefahrener Boden (`terrain.wear`, Erdton bis 50–60 %, fleckig), der
nahtlos aus dem Seitenstreifen herausläuft; in Vorschau/Minikarte gestrichelt. Gemessen (KI, gleiche Bedingungen): mit Nitro ≈ 0,5 s schneller,
ohne Nitro ≈ 0,6–0,8 s langsamer. ~⅓ der Strecken bekommt eine (bis zwei) Abkürzung(en); sie werden vor den
Steilkurven geplant. Mutige Bot-Fahrstile heben sich Nitro dafür auf und folgen der Bahn (`ai.js → cutTarget`).

## 3a. Gelände (`terrain.js`)

Die alten Spitzen hatten vier Ursachen (gemessen an 32 Strecken): Aussparungen unter Tunnelhügeln, ein harter
Wechsel des „nächsten Streckenteils“ beim Angleichen an die Fahrbahn (zwei Teile auf verschiedener Höhe → senkrechte
Kante), 5-Oktaven-fBm mit Grat-Rauschen (jede Oktave trägt gleich viel Steigung bei) und harte Brücken-Klemmung.
Steigungen bis 7,5 (82°) und Einzelpunkte bis 27 m über ihren Nachbarn. Der neue Generator behebt die Ursachen:

1. **Natürliche Form**: verzerrtes fBm mit 4 Oktaven und Verstärkung 0,42 (höhere Oktaven tragen kaum Steigung bei),
   breite Bergmassive aus einer sehr tieffrequenten Maske (Potenz 1,35 → breite Füße, Gipfel statt Plateaus), weiche
   Terrassen im Canyon, Randgebirge am Kartenrand, breite Hügel über Tunneln, Flusstäler unter Talbrücken.
2. **Harte Steigungsgrenze**: Inf-Faltung per Chamfer-Distanz (8 Nachbarn, Vorwärts- und Rückwärtslauf) ergibt die
   größte Funktion unter dem Rauschen mit Steigung ≤ `ground.slope` (1,1–1,25). Einzelne zu hohe Punkte werden zu
   Kegeln abgetragen – Nadeln sind danach mathematisch ausgeschlossen.
3. **Strecke als Randbedingung**: Unter der Fahrbahn liegt das Gelände fest knapp darunter (Abstand wächst mit
   Rasterweite und Querneigung, weil Steilkurven über eine Zelle nicht eben sind). Daneben ein Bankett von mindestens
   einer Rasterzelle (auf der tiefen Seite einer Querneigung setzt es die Neigung fort). Von dort wachsen eine obere
   Hülle (Einschnitt, Böschung ≤ 0,85) und eine untere Hülle (Damm, ≤ 0,75). Unter Brücken gilt nur eine Obergrenze
   (Deck − 3,4 m), über Tunneln nur eine Untergrenze (Röhrendach + 8,2 m, Flanke 1,3) – der Berg liegt immer über der
   Röhre, statt sie freizulegen. Alle Hüllen sind stetig, deshalb gibt es keine Kanten mehr, wo zwei Streckenteile
   „um denselben Punkt streiten“. In engen Kurven wächst die Projektionstoleranz mit |d·κ| (sonst Lücken außen).
4. **Glätten** abseits der Fahrbahn (2× Binomial 3×3), danach erneut in die Hüllen geklemmt.
5. **Facetten** (drei Stufen, verschachtelt und rissfrei): ab 16 m neben der Strecke je 6×6 Zellen als zwei große,
   exakt koplanare Dreiecke (24 m bei hoher Qualität), ab Bankett + 1,5 m je 2×2 Zellen (8 m), feine Zellen nur direkt
   an der Fahrbahn. Große Flächen lassen Berge mächtig wirken (kleine wirkten wie Geröll). `heightAt` interpoliert auf
   denselben Dreiecken wie die Darstellung. Prüfstand: Einzelspitze ≤ 0,6 Rasterweiten (Gipfelpunkte großer Facetten).

**Tunnelportale**: Ein Höhenfeld kann keinen Überhang darstellen. Im Portalbauwerk (3 m vor bis 9 m in die Röhre)
liegt das Gelände auf Fahrbahnhöhe; der Übergang zum Tunnelberg dahinter wird nicht gezeichnet (`hidden`). Das
Portalbauwerk (`world.js`: Stirnwand mit Röhrenöffnung + Haube mit Felsflanken und Geländefarbe oben) deckt diesen
Bereich ab (Maße aus `hoodOut`/`hoodBack`, abhängig von der Rasterweite).

**Grenzwerte im Prüfstand**: Steigung zwischen gezeichneten Nachbarpunkten ≤ 1,5, kein Punkt mehr als 0,45 Raster-
weiten über allen Nachbarn, kein Gelände in der Fahrbahn (5 Querpunkte je 2. Knoten, alle Qualitätsstufen).
Letzter Lauf (180 Strecken, alle Landschaften): max. Steigung 1,30, höchste Einzelspitze 0,38 Rasterweiten.

## 3b. Low-Poly-Darstellung (`world.js`, `carModel.js`, `fx.js`)

- **Facetten-Randprüfung** (19.11.2026): Groß-/Mittelzellen nur, wenn ihre Randpunkte höchstens 0,45 Rasterweiten von
  der Kantenlinie abweichen – sonst entstand zum feineren Nachbarn eine Stufe (Steigung 1,94 an einem Flusstal).
- **Gelände**: nicht indizierte Dreiecke mit Flächennormale und einer Farbe je Dreieck (`terrain.faceColor`:
  Höhenbänder, Fels an steilen Flanken, Schnee über `snowLine`, Gesteinsschichten an Canyon-Hängen, Ufer, Bankett,
  ±3,5 % Facettenrauschen). `MeshLambertMaterial` ohne Textur.
- **Wasser**: leicht versetztes Gitter, `flatShading`, 20-Hz-Wellen auf der CPU; nur wenn das Gelände tiefer als
  0,6 m reicht (Flusstäler). Die ferne Bodenebene liegt unter dem Wasserspiegel und wird vom Randgebirge verdeckt.
- **Fernberge**: zwei gestaffelte facettierte Ringe (Licht in die Flächenfarbe eingerechnet, Dunst zum Horizont,
  Schneekappen bzw. Tafelberge), ein Zeichenaufruf. **Wolken**: Ikosaeder-Cluster, eine `InstancedMesh`.
- **Objekte**: Nadel-/Laubbäume, verschneite Tannen, Kakteen, tote Bäume, zwei Felsformen (deterministisch
  verschobene Eckpunkte), Büsche, Eisblöcke, Hütte, Scheune, Schneemann, Tafelberg, Felsbogen – alle flach
  schattiert (`mergeGeos(…, { flat: true })`), je Art eine `InstancedMesh`, weit entfernt ausgedünnt.
- **Fahrbahn**: ruhiger Asphalt mit klaren Linien, flache Seitenstreifen, Pfeiler als Sechskantprismen.
- **Banden**: alle Typen auf derselben Linie (Korridorrand + 0,3 m) und auf Höhe der Korridorkante, Abschnitt i→i+1
  mit dem Typ von Knoten i → lückenlos. Steilwand außen (κ > 0 = Linkskurve → rechts außen; die Seiten waren vorher
  vertauscht). Reifenstapel entfernt (wirkten wie Fässer): offene Auslaufzone oder niedrige blau-weiße Kurvenmauer
  (Abschnitt 3c). Offene Seiten haben keine Bande und keine Kurvenschilder. Canyon: niedrige Sandsteinmauer aus zwei Blocktönen mit heller Abdeckplatte.
  Farben je Abschnitt ohne Verlauf (`stripGeo(…, { flatColors: true })`). Schürzen in Bodenfarbe.
- **Lückenfreiheit (19.11.2026)**: Seitenschürzen reichen bis ins Gelände (bis 18 m), die Brücken-Obergrenze des
  Geländes gilt nicht unter der Zufahrt (vorher Höhle am Brückenkopf), Widerlager an jedem Brückenende. Tunnelröhre:
  Wand direkt an der Fahrbahnkante, unten geschlossen, Querschnitte an den Fahrbahnknoten (vorher Schlitz ins Leere).
- **Tunnelportal**: Haube mit Trapez-Querschnitt (Rücken über der Röhre, Hangflanken bis tief in den Boden, oben in
  Geländefarbe), Stirnseite als Felswand mit Betonring und Warnband; Röhre innen unbeleuchtet mit eingebackener
  Schattierung (kein Farbstich vom Himmelslicht).
- **Zieltor**: Sechskant-Pfeiler mit Akzentringen, flach gedrückter Torusbogen mit Zielflaggen-Karos, Banner, Ampel.
  Keine Tribünen (entfernt 19.11.2026).
- **Alpenpass (Tal-Look, Wunsch 19.11.2026)**: `ground.valley` hebt das Gelände mit dem (geglätteten) Abstand zur
  Strecke um bis zu 38 m an – die Strecke liegt immer im Talgrund. `terrain.valleyRock`: unten an der Strecke
  Felswände (Hangneigung ab 0,16–0,34 im unteren Talbereich bzw. bis ~70 m neben der Fahrbahn), grün erst darüber
  und dahinter, Schnee ab +62 m. Gletscherpass mit schwächerem Tal (24 m).
- **Autos**: Seitenprofile mit einer Fasenstufe, `flatShading`, achteckige Räder, Ikosaeder-Schutzblase.
- **Effekte**: Rauten-Funken (Farbe = Driftstufe), Sechseck-Staub/-Rauch, Reifenspuren als Ringpuffer (1 Aufruf).

## 4. Fahrphysik (`vehicle.js`)

- Fester Takt 120 Hz, Darstellung interpoliert; `G = 26 m/s²` (Arcade).
- **Am Boden**: Vorwärts-/Seitenrichtung in der Fahrbahnebene; Motor mit Tempo-Kurve, Hangabtrieb `G·Steigung·0,8`,
  Seitenhaftung als exponentielle Dämpfung, Gierrate sinkt mit dem Tempo (enge Kurven brauchen Bremse oder Drift),
  Steilkurven geben bis +55 % Lenkhilfe. Danach exakt auf die Fläche gesetzt, Geschwindigkeit auf die neue Ebene
  gedreht (Betrag bleibt).
- **Abheben**: diskrete Form von `v²·κ > g` – fällt die Fläche in einem Schritt weiter weg als `½·g·dt²`, fliegt das
  Auto. Das gilt nur an geplanten Elementen (Kuppe, Buckelpiste, Rampe); auf normaler Fahrbahn erst ab 3,5 cm Spalt
  (Millimeter-Knicke sind kein Abheben). Vorher hob ein Auto fast 2×/s für Sekundenbruchteile ab → Zittern.
- **Stetige Projektion** (`trackModel.locate`): t je Abschnitt so, dass die zwischen den Knotennormalen interpolierte
  Querachse durch den Punkt läuft (quadratisch). Die frühere Lotprojektion sprang innen in Kurven um Meter in s →
  Höhensprünge unter dem Auto. Die Normale enthält jetzt auch `d·tanβ'` und den Wegfaktor `1 + κ·d`
  (geometrische Krümmung der Knotentangenten). Die Neigung wird dabei *einseitig in Fahrtrichtung* gemessen, damit die Normale kurz vor einer Schanzenkante den
  Abbruch noch nicht „sieht“ (sonst verliert das Auto vor dem Absprung seine Vertikalgeschwindigkeit).
- **Flug/Landung**: ballistisch, leichte Luftsteuerung, Tunneldecke; Landung mit Impulsverlust nach Aufprallwinkel.
  Luft-Tricks (Salto mit Boost) sind seit 19.11.2026 entfernt. Die Karosserie kippt erst nach 0,25 s Flug zur Senkrechten.
- **Lenkung**: Tastatur mit kurzer Rampe (10/s ein, 16/s zurück), Stick/Gamepad analog nahezu direkt (24/s),
  Gierrate mit 20/s geglättet.
- **Drift (Arcade, neu am 19.11.2026)**: `v.yaw` ist die Fahrtrichtung, `v.slip` der Karosseriewinkel (nur Optik,
  Funken, Spuren). Einleiten wie bei Fun-Racern (nicht sofort): Drift-Taste → Hüpfer (kaum Richtungsänderung in der
  Luft); beim Aufsetzen mit Lenkung – oder in die während des Hüpfers gelenkte Richtung – beginnt der Drift, danach
  0,15 s Gnadenfrist; später lenken startet keinen Drift (neu hüpfen). Die ersten 0,32 s schwenkt das Heck sichtbar
  aus und es wird noch nicht geladen. Die Richtung bleibt bis zum Loslassen. Die Lenkung verstellt nur
  den Radius: Gegenlenken weit, neutral, Einlenken eng (Band quadratisch). **Neutral folgt der Straßenkrümmung voraus**
  plus sanfter Richtungskorrektur zur Fahrbahn – ein gehaltener Drift trägt durch die Kurve (leicht erlernbar);
  Ein-/Gegenlenken ist das Präzisionswerkzeug. Hohe Querführung (kein Ausbrechen; Schiebewinkel ≤ 0,1 rad), Gierrate
  und Karosseriewinkel zeitlich geglättet (kein Ruck, kein Überdrehen). Ende: Loslassen (Mini-Turbo ab Stufe 1),
  zu langsam (< 6,5 m/s), harter Bandenkontakt oder > 0,22 s Bandenschleifen (dann ohne Turbo). Aufladung in
  3 Stufen (blau/orange/violett), schneller bei engem Drift. Kennzahlen in `DRIFT` (exportiert).
- **Begrenzung**: Korridor `[-(halfW+shL), halfW+shR]` minus Autobreite, Abprallen mit Tempoverlust, Nase wird von
  der Wand weggedreht. Sicherheitsnetz: nie unter der Fläche, NaN → Zurücksetzen.
- **Zurücksetzen**: Taste R oder automatisch nach 3,2 s Feststecken; nie auf Schanze/Grube.

## 5. Fahrzeuge

Flitzer (Kompakt), Limousine, Coupé, Pickup, Kleinbus – Werte 1–5 für Tempo, Beschleunigung, Handling, Gewicht,
Gelände (`cars.js → deriveSpec`). Rennklasse je Schwierigkeit (×0,9 … ×1,11 Tempo). Low-Poly-Modelle aus extrudierten
Seitenprofilen mit Radläufen (eine Fasenstufe, flach schattiert), je Material zusammengeführt (≈ 10 Zeichenaufrufe pro Auto).
Die KI driftet in langen Kurven und hält den Drift auch beim Gegenlenken (Ø ≈ 1,25 s je Drift im Prüfstand).

**Bot-Fahrstile** (`ai.js → makePersonality`, 19.11.2026; vorher fuhren alle Bots dieselbe Linie im selben Tempo):
Vorlagen Profi, Draufgänger, Gleiter, Drifter, Vorsichtig, Chaot – je Bot gestreut. Sie unterscheiden sich in Nutzung der
Ideallinie, bevorzugter Spur, Kurventempo, Bremspunkt, Vorausschau, Lenkstärke, Driftschwelle (Vorsichtige driften nie),
Pendeln auf Geraden, Fehlerquote (zu spät gebremst / weit getragen / kurz vom Gas), Überholfreude und Lieblingsseite,
Raketenstart-Quote, eigenem Tempoprofil und ±1,5 % Höchsttempo. Prüfstand: ≥ 3 Stile im Feld, Spurlage auf Geraden
streut ≥ 1,2 m (gemessen ~3 m), Zielzeiten streuen.

## 6. Items (eigene Namen und Mechaniken)

Nitro, Nitro ×3, Schockpuck (prallt von Banden ab, mit Bremse nach hinten), Suchdrohne (folgt der Strecke zum Auto
davor), Ölfleck, Schutzblase (fängt einen Treffer), Windmagnet (Schub + Zug zum Vordermann, schubst ihn), Sprungfeder
(überspringt Fallen und Geschosse), Orbitalstrahl (trifft nach Warnung den Führenden, nur im hinteren Feld, Abklingzeit).
Verteilung nach Platzierungsanteil (vorn Verteidigung, hinten Aufholhilfe), Modus „Chaos“ und „Aus“.
Item-Auswahl 1,2 s; ein Druck der Item-Taste während der Auswahl stoppt sie sofort (nächster Druck setzt ein).
Einmal-Aktionen (Item, Zurücksetzen) werden in `main.js` gemerkt, bis ein Physikschritt sie verarbeitet – vorher gingen
Tastendrücke bei Bildraten > 120 Hz verloren („E spammen, irgendwann passiert es“). Puck fliegt über offene Seiten hinaus. Item-Reihen
plant der Streckengenerator auf geraden, sicheren Abschnitten (nicht auf Schanzen, in Tunneln, auf Kuppen).

## 7. Mehrspieler (`net.js`)

- Kanal `trevo-<CODE>` (Supabase Realtime), **keine Datenbanktabelle** → keine Berührung mit `race_lobbies` des
  Originals, keine Migration nötig.
- Lobby-Zustand in Presence; Host = wer sich als Host meldet bzw. frühester Beitritt (automatische Übergabe).
- Start: Host schickt Seed, Einstellungen, Startaufstellung (inkl. Bots) und Streckensignatur.
- Positionen 12 Hz als kompakte Zeilen inkl. **Höhe y**, Distanz, Flags (Boden, Boost, Schild, Drift, Dreher, Magnet,
  Respawn, Ziel) und Zielzeit.
- **Gemeinsamer Start (20.11.2026, Protokoll 2):** Der Host sendet im `go`-Paket `at` = Moment von „LOS“ auf seiner Uhr
  (jetzt + `GO_DELAY` 7 s) und wiederholt das Paket nach 0,45 s und 1,3 s (Empfänger ignorieren Duplikate). Gäste gleichen ihre
  Uhr per `cping`/`cpong` mit dem Host ab (8 Messungen im 250-ms-Takt, dann alle 4 s; die Probe mit der kürzesten Laufzeit
  gewinnt) und setzen `race.t` im Countdown aus `hostNow() − at`. Ist die Uhr nicht abgeglichen oder `at` unplausibel
  (± 20 s), zählt das Gerät wie früher lokal. Vorher begann jeder Countdown erst nach dem eigenen Streckenaufbau.
- **Fremde Autos:** Senden mit 15 Hz (im Countdown alle 0,5 s), Pakete tragen den Absender (`from`). Die Paketzeit wird auf die
  eigene Uhr umgerechnet (Absenderzeit + kleinste gesehene Laufzeit, darf mit 20 ms/s mitwandern), der Puffer ist 100 ms plus
  1,5 × gemessene Schwankung (max. 280 ms). Verlauf als kubischer Hermite-Spline mit Fahrtrichtung als Tangente; Sprünge
  (Rückholung) werden nicht überblendet; bei fehlenden Daten wird bis 0,25 s weitergefahren. Prüfstand
  `test:turborush-evolution-sync` (Uhrenversatz, Anzeigefehler gegen den wahren Weg). Gemessen lokal, alter vs. neuer
  Stand: Uhrenversatz bis 764 ms → bis ~100 ms, Anzeigefehler 0,16–1,66 m → 0,12–0,40 m. `turborush-next` nutzt dieselbe Logik
  (Protokoll 102).
- Items: „Opfer entscheidet“ – alle simulieren Geschosse aus denselben Startdaten, Treffer prüft nur der Besitzer des
  getroffenen Autos (beim Host auch für die Bots) und sendet sie.
- Robustheit: automatische Wiederverbindung mit Backoff, Zieleinlauf zusätzlich in jedem Positionspaket, Fahrer ohne
  Daten > 8 s werden ausgeblendet, Rennende nach allen Zieleinläufen oder 40 s nach dem ersten.

## 8. Bedienung

Tastatur (frei belegbar): Pfeile/WASD, Leertaste/Shift Drift, E/J Item (mit Bremse nach hinten), C Rückblick,
R Zurücksetzen, Esc/P Pause. Gamepad: RT/LT, A/RB Drift, X/LB Item. Touch: dynamischer Lenk-Stick (Daumen irgendwo
auf der linken Hälfte aufsetzen, seitlich ziehen; Totzone 8 %, leicht progressiv), rechts Drift, Item, Bremse,
Auto-Gas (abschaltbar, sonst Gas-Taste). Einstellungen: Grafik (Auto/Hoch/Mittel/Niedrig), Kamera, Namensschilder, Lautstärke.
Renneinstellungen (Solo und Lobby, gehen in die Streckensignatur ein): Schwierigkeit, Länge (Kurz/Mittel/Lang),
Abkürzungen (Test) An/Aus, Landschaft, Gegner, Items. „Streckenart“ ist entfallen. URL: `&shortcuts=1`.

## 9. Leistung

Instanzierte Objekte, zusammengeführte Auto-Geometrien, Partikel-Pool ohne Allokation, Schatten nur auf „Hoch“
(Schattenkamera folgt dem Spieler), dynamische Auflösung (Pixelverhältnis 0,6 … Gerätegrenze nach Bildzeit).
Gelände: 28–40 k Dreiecke dank Grobfacetten (vorher ~100 k), Objekte hinter dem Nebel ausgedünnt.
Messwert im UI-Test (8 Autos, Software-Renderer): ~120 Zeichenaufrufe, ~61 k Dreiecke pro Bild, ~25 fps.
Streckenbau ~5 ms, Gelände ~30–100 ms (je Qualität).

## 10. Prüfungen

- `npm run test:turborush-evolution-tracks [anzahl]` – Strecken-Prüfstand ohne Browser, alle Landschaften im Wechsel.
  Prüft u. a. Gelände (Steigung, Spitzen, Durchstöße; jede 2. Strecke, Qualität wechselnd), KI-Fahrt mit Drift
  (2 Runden, keine Festfahrer, keine Dreher, nie unter der Fahrfläche, Schanzen übersprungen) und Rennen mit Items.
  Letzter Lauf mit 180 Seeds: alles bestanden.
- `npm run test:turborush-evolution-offroad [anzahl]` – offene Seiten, Rückhol-System (Auslauf, Bande von außen,
  Absturz), Abkürzungen (Fläche eben, keine Rückholung, mit Boost schneller / ohne langsamer), Item-Auswahl,
  Bot-Fahrstile, Rennen mit Gelände + Abkürzungen; außerdem Streckenregeln (keine sehr langen Strecken, keine
  Buckelpisten, Kreuzungen ≤ 2 mit Höhenabstand, Geraden je Schwierigkeit).
- `npm run test:turborush-evolution-drift` – Drift-Prüfstand auf ebener Fläche für alle fünf Autos: Auslösen
  (< 0,45 s), Hüpfer ohne Lenken startet keinen Drift, späteres Lenken schon, Karosseriewinkel im Band, kein
  Ausbrechen, Tempo bleibt, Radius eng < neutral < weit, Richtung bleibt beim Gegenlenken, Mini-Turbo, Rückkehr
  der Karosserie < 0,9 s, kein Ruck in der Gierrate.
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
- Die Sonnenküste wurde am 19.11.2026 entfernt; alte gespeicherte Einstellungen mit `biome: 'coast'` fallen auf
  „Zufall“ zurück. Streckenprotokoll 5 (Signatur `evo5-…`, seit Kreuzungen/offenen Seiten/Abkürzungen), damit alte und
  neue Clients sich nicht unbemerkt mischen.
- **Brückenkante (20.11.2026, Streckenprotokoll 6, `evo6-…`):** Der Seitenstreifen wurde am ersten Brückenknoten hart von bis zu
  4,7 m auf 1,1 m begrenzt; Bande und Brüstung sprangen dadurch seitlich, und die Brüstung begann als dicker Block. Jetzt verengt er
  sich über 24 Knoten (0,25 m je Knoten, `bridgeDist` in `profile.js`), und die Brüstung läuft über 3 Knoten keilförmig aus (`brK` in
  `world.js`). Bekannt und unabhängig davon: Seed 1632314 meldet im Streckentest „Gelände zu steil (1,55)“.
- Abkürzungen sind eine Testvariante (Standard aus). Offen: ob sie Standard werden; ob Bots ohne eigenes Nitro auch
  Drift-Turbos dafür nutzen sollen; zwei Kreuzungen entstehen praktisch nie (Grundriss-Verdrehung zu selten gültig).
