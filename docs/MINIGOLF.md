# Minigolf (`games/minigolf/`)

3D-Minigolf im Low-Poly-Stil mit prozedural erzeugten, automatisch geprüften Bahnen, Solo und
Online-Versus (alle schlagen gleichzeitig). Erstellt am 20.11.2026. **Seit 23.11.2026 für alle freigegeben**
(Hub-Eintrag „Action & Arcade“, keine `beta-guard.js`, Zurück-Link → `/`). Reines Frontend, keine Datenbank.

## 1. Technik und Aufbau

Three.js r128 (CDN, global wie bei Turbo Rush) + ES-Module ohne Build.

| Datei | Aufgabe |
|---|---|
| `js/core/const.js` | Physik-/Generator-Konstanten, Schwierigkeiten (`DIFFS`), Archetypen, Oberflächen, `GEN_VERSION` |
| `js/core/dmath.js` | plattformunabhängiges `dsin/dcos/datan2` (nur + − × ÷) → bitgleiche Bahnen auf allen Geräten |
| `js/core/rng.js` | Mulberry32, benannte Teilströme, `deriveSeed` |
| `js/course/biomes.js` | 6 Themenwelten: Farben, Deko-Gewichte, Element-Vorlieben |
| `js/course/generator.js` | Seed → Bahnbeschreibung (Spec) |
| `js/course/build.js` | Spec → Kollisionswelt (Boden-Dreiecke, Banden, Hindernisse, bewegliche Teile, Raster) |
| `js/course/validate.js` | Geometrie-Prüfung + Löser (Schuss-Simulationen) |
| `js/course/index.js` | `generateHole` (Versuche bis gültig, Par, Signatur), `buildHole`, `planMatch` |
| `js/physics/ball.js` | Ballphysik, `simulate()` für Löser und Zielhilfe |
| `js/render/*` | Gelände, Bahn, Hindernisse, Deko (Instancing), Bälle, Effekte, Kamera |
| `js/net.js`, `js/match.js` | Realtime-Kanal, Host-Wahl (mit Host-Epoche), Uhr, Wiederverbindung; autoritativer Match-Ablauf |
| `js/sync.js` | eigener Fortschritt mit Sequenznummer, Wiederholung bis zur Bestätigung, sessionStorage (Neuladen) |
| `js/gen-worker.js` | Erzeugung + Prüfung im Web Worker (Rückfall: Hauptthread) |
| `js/main.js` | Bildschirme, Spielschleife, Eingabe, HUD |

## 2. Bahngenerierung

**Seed-System:** Match-Seed → `planMatch` → je Bahn `{ seed, diff, biome, arch }`. `generateSpec(seed, attempt, opts)`
ist deterministisch (nur Ganzzahl-RNG + `dmath`). Gleicher Seed + Versuch + `GEN_VERSION` = gleiche Bahn. Die
Signatur (`specSignature`) dient als Gegenprobe beim Nachbau. Seed und Versuchsnummer stehen im Spielmenü
(Fehleranalyse: im Solo den Match-Seed ins Seed-Feld eintragen; `?arch=<name>` erzwingt zum Testen einen Archetyp).

**Mittellinie aus Modulen** („Schildkröte“): Gerade, Bogen, Haarnadel, Spirale (mit Überführung), Stufe (Drop),
Schanze + Lücke, Fähre (bewegliche Plattform über einer Lücke), Brücke, Tunnel, Gabelung (Insel, zwei Spuren),
Grün mit Rundung. Jedes Modul variiert Länge, Radius, Winkel, Breite und Höhe (Steigung begrenzt je Schwierigkeit).
Jede neue Stützstelle wird gegen ältere Bahnteile geprüft; Überschneidungen sind nur bei ≥ 1,3 Einheiten Höhenabstand
erlaubt (Spirale, Überführung). Sackgassen: Füllstrecke wird bis zu 5× neu gewürfelt (Rückverfolgung), sonst nächster Versuch.

**Archetypen** (`ARCHETYPES`): Gerade mit Hindernissen, S-Kurve, Serpentinen, Kreisbahn, Spirale, Terrassen,
Rampen & Wellen, Sprungschanze, Zwei Wege, Tunnel, Brücke, Hindernis-Parcours, Teleporter-Abkürzung, U-Kurve, Steilkurven, Überführung.
**Steilkurve** (`bank` am Bogen, Flag `BANK`): je Stützpunkt Querneigung `bk` (Spec `samples[7]`, linker Rand +bk, rechter −bk,
Außenrand höher, an Modulanfang/-ende weich auf 0); Boden, `pointAt`, Banden, Darstellung und Gelände rechnen sie mit, keine
Hindernisse/Zonen/Abkürzungen darin. **Mulde** (`dip`): Bahn senkt sich und steigt wieder (auch in der Füllstrecke). Der Match-Plan
mischt sie ohne direkte Wiederholung; zusätzlich verwirft `similarity()` zu ähnliche Bahnen (Silhouette, Kurven,
Höhenprofil, Elemente).

**Spielelemente** werden in passende Abschnitte („Slots“) gesetzt, nie auf Abschlag/Grün/Schanze/Lücke, mit Abstand
zueinander und mit garantiertem Durchlass (`minGap` je Schwierigkeit): Pfosten, Blöcke, Felsen, Bumper, Trichter
(Engstelle), Schikanen, Insel, Federbande (schräger Balken, federt kräftig zurück); beweglich: Windmühle, Drehbalken,
Pendel, Schieber, Tor, Kreisel, Fähre; Zonen: Sand, Eis, Wasser, Beschleuniger, Förderband, Drehscheibe (Untergrund dreht
um die Mitte, leicht nach außen – niemand bleibt darauf hängen), Ventilator (Wind quer zur Bahn, wirkt wie ein Gefälle
unter der Haftschwelle); Teleporter; offene Kanten (Abgrund ohne Bande). Zonen werden als Raster in (s,u) gezeichnet.

**Schwierigkeit** (`DIFFS`): Länge 13–21 → 28–40, Breite 2,8–3,3 → 1,6–2,05, Steigung 0,09 → 0,24,
Hindernisse 1–2 → 4–6, bewegliche 0 → 2–3, Engstellen/offene Kanten/Schanzen erst ab Mittel/Schwer,
Zielhilfe-Länge 3,4 → 1,0, Schlaglimit 6/8/10/12.

## 3. Validierung (keine Bahn ohne bestandene Prüfung)

1. **Geometrie** (`validateGeometry`): Abschlag und Loch eben, Loch frei von Banden/Hindernissen/Zonen/beweglichen
   Teilen, Steigungen im Rahmen, höchstens 25 % offene Kanten, **Flutfüllung** im Bahnkoordinaten-Raster mit um den
   Ballradius aufgeblähten Hindernissen (Zusammenhang, keine unpassierbaren Engstellen, Teleporter als Kante).
2. **Physik** (`solveCourse`): Best-First-Suche mit echten Schuss-Simulationen (gleicher Code wie im Spiel):
   Zielpunkte entlang der Bahn, direkt aufs Loch, volle Kraft für Schanzen. Erfolg innerhalb `solveLimit` Schlägen.
   **Par** = Löser-Schläge + 1 (Puffer für Menschen), 2–7.
3. Scheitert ein Versuch, folgt der nächste (bis 36); danach eine schlichte, sicher spielbare Rückfall-Bahn.

Messung (`test:minigolf`, 72 Bahnen): Ø 6–19 ms je Bahn inkl. Prüfung, keine Rückfall-Bahnen.

## 4. Physik

Fester Zeitschritt 1/120 s, Unterschritte so, dass der Ball ≤ 40 % seines Radius pro Schritt zurücklegt
(kontinuierliche Kollisionsprüfung). Boden: Schwerkraft entlang der Ebene, Rollwiderstand + geschwindigkeits-
abhängige Bremsung je Oberfläche (Kunstrasen, Sand, Eis, Holz, Stein), Abheben an Kanten/Kuppen, Landung mit
gedämpftem Abprall. Banden/Hindernisse = Kapseln/Kreise mit Höhenbereich (Überführungen, Tor); je Durchgang wird nur
der tiefste Bandenkontakt aufgelöst (sonst doppelter, verzogener Abprall an Stoßstellen zweier Bandenstücke). Bewegliche Teile
geben ihre Geschwindigkeit weiter. Loch: Einfang abhängig von Tempo und Abstand zur Mitte, Lippe lenkt zu schnelle
Bälle ab, langsame Bälle am Rand rollen hinein. Ruhe erst unter Haftschwelle; Notbremse nach 40 s.
Regeln: Wasser/Absturz → +1 Strafschlag, Ball zurück an die letzte Ruheposition; „Ball zurücksetzen“ im Menü (+1).

## 5. Mehrspieler (Simultaneous Versus)

Die Plattform hat keinen eigenen Spielserver (statisch auf Netlify + Supabase). Gewählt: **Host-autoritativ über
Supabase Realtime** (Kanal `golf-<CODE>`, Presence + Broadcast, keine Tabelle) – wie Turbo Rush (neu).

- **Host** (frühester Beitritt) führt `match.js`: verteilt Bahnen nur als Seed + Versuch, wartet auf „geladen“
  (max. 12 s), setzt Countdown/Startzeit, übernimmt die Fortschritts-Schnappschüsse der Spieler (`sync.js`),
  beendet Bahnen bei Einlochen, Schlaglimit (`Limit + 1`), Zeitlimit oder Verbindungsabbruch (> 45 s; wer vor Bahnende
  zurückkommt, spielt weiter), wechselt für alle gemeinsam. Zustand wird bei Änderungen (gebündelt, höchstens alle 120 ms)
  und alle 2 s verteilt. Im Hintergrund-Tab läuft der Host-Takt über einen Timer weiter.
- **Verbindlicher Fortschritt (26.11.2026):** Jeder Spieler meldet `{k:'prog', m, q, h, n, p, st, ht, ld, sk, sc}` mit
  Sequenznummer `q`; der Host übernimmt nur `q` > bisher (Duplikate/Verspätete wirkungslos) und veröffentlicht `S.P[id].q`
  als Bestätigung. Unbestätigtes wird wiederholt (0,8 s → 3 s), nach Wiederverbindung/Host-Wechsel sofort. Der Schnappschuss
  liegt im `sessionStorage` (`mgProg:<CODE>`) – Neuladen stellt Position, Schläge und „eingelocht“ wieder her.
  Einzelheiten, Ursachenanalyse und Tests: [MULTIPLAYER_STABILITY_REPORT.md](../MULTIPLAYER_STABILITY_REPORT.md).
- **Zwischenwertung (23.11.2026):** 10 s sichtbar (`HOLE_END_DELAY` 2,3 s + `HOLE_END_SHOW` 10 s in `match.js`). Jeder kann „Weiter“
  drücken (Ereignis `skip` → `p.sk = Bahn`); sobald alle verbundenen Spieler weiter wollen, lädt der Host sofort die nächste Bahn.
  Nach der **letzten** Bahn gibt es keine Zwischenwertung: direkt `final`. Menüs werden nur bei echten Änderungen neu aufgebaut
  (`setText`/`setHtml`, Signatur in `renderFinal`), sonst starten Einflug-Animationen bei jeder Host-Meldung neu (Zittern).
- **Host-Wechsel:** fällt der Host weg (10 s Gnadenfrist), übernimmt der nächste mit dem zuletzt verteilten Zustand und
  erhöht die Host-Epoche `S.ep`. Clients übernehmen nur Zustände mit (ep, v) ≥ bekanntem Stand; bei zwei Host-Ansprüchen
  in der Presence gewinnt die höhere Epoche. Hing beim alten Host gerade die Bahnerzeugung, erzeugt der neue sie selbst.
- **Uhr:** Ping/Pong zum Host (kleinste Laufzeit) → Countdown und bewegliche Hindernisse laufen bei allen gleich
  (Hindernisse sind reine Funktionen der Spielzeit, `dmath`).
- **Bälle (nur Darstellung, 26.11.2026):** fremde Bälle werden **nachgebildet**: je Schlag eine Nachricht `bs`
  (Startpunkt, Richtung, Tempo, Spielzeit), jeder Client simuliert den Ball selbst (Physik deterministisch, geprüft
  bit-genau). Seltene Korrekturbilder (0,7–4 s je nach Spielerzahl) erkennen Abweichungen, dann Interpolation der
  Bilder (zeitlich einsortiert, Duplikate verworfen, kubisch). Mit Ball-Kollision wird weiter gestreamt (10 Hz bei
  2–3 Spielern bis ≈ 2,9 Hz bei 8). Grund: Ein Positionsstrom sprengte bei 6–8 Spielern das Nachrichtenlimit des
  Realtime-Servers („Too many messages per second“, gegen den echten Server gemessen). Meldet der Host eine Ruheposition oder „eingelocht“, ohne dass ein Ball-Bild
  ankam, wird die Darstellung nachgezogen. Sende-Budget je Client (Token-Bucket): Ball-Bilder fallen bei Engpass weg,
  verbindliche Nachrichten nicht.
- **Reconnect:** Spieler-ID je Lobby-Code in `sessionStorage`; nach Neuladen (`?join=CODE`, 15 s Wartezeit für
  Rückkehrer) gilt der eigene gespeicherte Fortschritt. Kanal-Wiederaufbau nach 1,5/3/6/10/15 s, sofort bei `online`
  und sichtbarem Tab; danach `hello` → Host verteilt den vollen Zustand. Hinweis „Verbindung wird wiederhergestellt …“
  nach 2 s ohne Verbindung. Späte Beitritte schauen bis zur Revanche zu. Diagnose: `?mpdebug=1` bzw.
  `SpioniroMpDebug.dump()` (`games/shared/mp-debug.js`).
- **Lobby:** links Spieler, rechts Einstellungen (Schwierigkeit, Bahnen 3/6/9/18, Themenwelt zufällig/gemischt/fest,
  Schlaglimit, Zeit je Bahn, privat/öffentlich). Öffentliche Lobbys melden sich im Presence-Kanal `golf-public`
  und erscheinen auf der Startseite des Spiels. Einladungen über `SpioniroSocial` (`gameId: 'minigolf'`).
- Grenze: Ein manipulierter Client kann seine eigene Ballposition fälschen (keine Server-Physik). Schlagzahl,
  Fristen und Wertung kontrolliert der Host. Für Bestenlisten wäre eine RPC-Prüfung nötig.

## 6. Steuerung, Kamera, Darstellung

- Touch: im leuchtenden Kreis um den Ball aufsetzen und zurückziehen (Schleuder; Einstellung „Direkt“ = in Schussrichtung ziehen),
  zurück zum Ball = Abbruch; Kamera-Ziehrichtung umschaltbar. Ein stehender Ball ist immun gegen bewegliche Hindernisse
  (`ball.ghost`: nach dem Schlag ignorieren sie ihn, bis er aus ihrem Wirkbereich heraus ist);
  außerhalb drehen; zwei Finger zoomen. Maus wie Touch + rechte Taste/Mausrad. Tastatur: ←/→ zielen, ↑/↓ Kraft,
  Leertaste, Q/E, W/S, C (Übersicht), F (Ball), R, Tab, Esc. Zielhilfe = echte Simulation, Länge je Schwierigkeit.
- Kamera: weiches Folgen, nach Stillstand hinter den Ball Richtung Bahnverlauf (abschaltbar), Übersicht, Gelände-
  Kollision, unter Überführungen/in Tunneln flacher und näher; Hochformat mit mehr Abstand + Hinweis.
- Durchblick (`render/cutaway.js`, 26.11.2026): alle beleuchteten Materialien der Bahn (Bahn, Überführungen, Tunnel,
  Hindernisse inkl. Windmühlen, Deko, Gelände) werden je Pixel ausgeblendet, wenn sie zwischen Kamera und Ball liegen,
  ≥ 0,25 über dem Ball und nicht deutlich unter der Blicklinie (weicher Schlauch, Dither, Ein-/Ausblenden ~0,3 s).
  Nur Darstellung; Schatten, Kollision und Physik unverändert. Kriterium als `cutKeep()` in `test:minigolf-sync` geprüft.
- Gelände: `min(max(natürlich, Tunnelberg, Stütze), Kappe)` – Kappe hält das Gelände unter der Bahn, Stütze lässt
  nichts schweben, niedriges Rauschen verhindert Nadelspitzen. Deko per `InstancedMesh`, nie auf der Bahn.
- Qualität Auto/Niedrig/Mittel/Hoch (Schatten, Pixelrate, Deko-Dichte); adaptive Pixelrate bei < 38 fps.

## 7. Prüfungen

- `npm run test:minigolf` – Node: alle Schwierigkeiten × Biome, Geometrie + Löser, Nachbau-Signatur,
  Determinismus, Schwierigkeit wirkt, Match-Plan, Physik (keine Banden-Durchdringung, Einlochen/Lippe, Ende jeder
  Simulation), bewegliche Hindernisse deterministisch.
- `npm run test:minigolf-ui -- http://127.0.0.1:3100` – Browser (eigener Server auf 3100): Desktop-Runde mit
  Autopilot, Maus- und Tastaturschlag, echtes Touch-Ziehen/Drehen/Pinch per CDP, Hochformat, zwei Browser online
  inkl. Reconnect und gleicher Endwertung (`--no-mp` ohne Online-Teil). Bilder in `test-artifacts/minigolf/`.

## 8. Freigabe für alle (erledigt am 23.11.2026)

Erledigt: Hub-Eintrag in `index.html` (`GAMES`, Kategorie „Action & Arcade“), `beta-guard.js` entfernt, Zurück-Link auf `/`, Sitemap, Karte aus der DevArena genommen.
Bei Änderungen an Generator/Physik, die bestehende Seeds verändern: `GEN_VERSION` erhöhen.

## 9. Nachträge (20.11.2026, später)

- **Kamera:** im Ballmodus fest am Ball (kein Nachziehen), Drehen/Zoomen mit hoher Glättungsrate; nur im Tunnel wird sie flacher.
- **Loch:** liegt immer mittig am Ende (`spec.cup = [last.s, 0]` = Mittelpunkt der Abschlussrundung). Die Spielfläche wird um das Loch
  ausgespart (`feltPoly` in `courseMesh.js`) und durch eine Polarscheibe mit Schacht ersetzt (Wand, Boden, weißer Rand, 0,34 tief).
- **Rampen:** `SURF.*.rest` (Haftschwelle) auf Rampen-tauglich angehoben (Kunstrasen/Holz 3,7), Ruhe nach 0,9 s langsamer Bewegung;
  Notbremse nach 25 s. Der Prüfstand fordert, dass der Ball auf Rampen/Terrassen/Schanzen immer unter 14 s zur Ruhe kommt.
- **Überführungen/Spiralen:** obere Fahrbahn (`F.OVER`) ist ein eigenes Mesh (`setOverAlpha`): 0,2 wenn der Ball darunter ist, 0,5 in der
  Übersicht. Stützen nur dort, wo darunter keine Fahrbahn liegt; unter Überführungen normales Gelände (kein „Teich“).
- **Gelände:** feines Gitter + grober Außenring (bis 230 Einheiten) – Landschaft läuft bis in den Nebel. Kein Strand.
- **Gemischt / Zufallsrunde:** `cfg.mix` → jede Bahn bekommt eine eigene Schwierigkeit (Gewichte 1:2:2:1) und Bahnform ohne direkte
  Wiederholung; der Knopf „Zufallsrunde“ startet 6 Bahnen mit Gemischt + gemischten Themenwelten.

## 10. Nachträge (20.11.2026, Abend)

- **Einlochen:** Der Ball zieht zur Lochmitte, fällt (`dropAnim`) und liegt kurz am Schachtboden; erst ~1 s später kommen Jubel + Meldung,
  Zwischenwertung/Endergebnis erst ~2,3 s nach dem Einlochen (`G.holedT`). Schacht 0,26 tief (flacher als das Gelände unter der Bahn).
- **Lochrand:** `cupCheck` – Kantenzone `CUP_R + 0,85·R`: der Ball wird zum Loch hin „gezogen“, in der Mitte fällt er ein (Tempo-Grenze
  3,3 m/s in der Mitte, kleiner am Rand), zu schnell = Lippe. Der Ball neigt sich über dem Loch (nur Darstellung).
- **Zielhilfe:** nur gerade Richtungslinie (Länge je nach Kraft und Einstellung), keine simulierte Flugbahn.
- **Schanze:** Die senkrechte Stirnfläche am Lückenbeginn (`face`) endet 0,11 unter der Rampenkante. Vorher traf der Ball sie kurz vor der
  Kante (Steigung 0,5) → „Kante“ auf der Rampe (142 von 480 Testschüssen). Der Prüfstand `test:minigolf` bleibt bei 0 solchen Treffern.
- **Entfernt:** Teleporter (`TELEPORTS_ON = false`), Wasser auf der Bahn (`WATER_ON = false`) und die Welt „Tropeninseln“.
  `GEN_VERSION = 2`: gleiche Seeds ergeben jetzt andere Bahnen als in Version 1.
- **Hintergrund:** `buildFar` baut zwei Ringe ferner Berge (Gipfel mit Schnee, Hügel, Tafelberge, schwebende Inseln); Nebel bis `ext + 420`.
- **Tunnel:** Röhre ist ein eigenes Mesh (`setTunnelAlpha`) und blendet aus, wenn der Ball darin ist; kein Berg mehr über dem Tunnel,
  Kamera wird nicht mehr eingequetscht. Statt einer senkrechten Fußwand steht die Röhre in einem flachen Erdwall
  (`tfStrip`/`tfCap`, gleiches Profil `profileAt` wie die Böschung, oben Fels → unten Bodenfarbe); an den Tunnelenden dreht der
  Wall im Bogen in Fahrtrichtung und endet im gezeichneten Boden. Der Wall gehört zum Böschungs-Mesh (blendet nicht mit aus).
- **Kamera:** Ziel klebt am Ball (Höhe weich), Handdrehen schnell, automatisches Ausrichten langsam; Ziehrichtung wieder wie ursprünglich (Schalter in den Einstellungen). Deko-Dichte auf ca. 40 % gesenkt.
- **Abwechslung:** `arch2` (zweite Bahnform angehängt), Breitenwechsel beim Füllen, Sonnenrichtung je Bahn, Welten pro Bahn gewechselt
  („Zufällig“/„Gemischt“), Ähnlichkeitsschwelle 0,72.


## 7. Stand 20.11.2026 (Abend): Menü, Physik, Landschaft

- **Menü/Lobby:** Startseite über `games/shared/start-menu.js`, Solo-Einrichtung und Lobby über `games/shared/mp-lobby.js` /
  `mp-lobby.css` – identischer Aufbau wie GeoGuessr (Raumcode, Spielerliste mit „Einladen“, Einstellungen als Chips/Stepper/Schalter).
  Das Modul wird auch von Turbo Rush Evolution genutzt. Der Zurück-Pfeil verlässt in der Lobby die Lobby.
- **Ball-Kollision:** Lobby-Einstellung `coll` (steht in `S.cfg.coll`). Jeder Client rechnet nur seinen eigenen Ball; fremde Bälle
  kommen als interpolierte Momentaufnahmen. Nähern sich die Bälle, bekommt der eigene Ball einen elastischen Stoß (e ≈ 0,9) und wird
  geweckt; zwei liegende Bälle (Abschlag) stören sich nicht.
- **Schwerkraft:** `js/physics/fall.js` – Absturz (`stepFall`: freier Fall mit G, Abprall am Gelände, Eintauchen/Sinken im Wasser) und
  Loch (`createDrop`/`stepDrop`: Kugel auf Kreisrand wird nach innen gelenkt, fällt in den Schacht, prallt an Wand und Boden ab). Nur
  Darstellung – Wertung und Löser nutzen weiter `ball.js`.
- **Optik:** Böschung (`bank` in `courseMesh.js`) verbindet Bande und Gelände; unter Lücken/Brücken liegt ein Seebett statt eines Lochs;
  Eis (hellblau, glänzend, Glitzer), Förderband (Warnstreifen); Hinweis beim ersten Betreten einer Zone (`mgZoneSeen`); Ball-Silhouette
  durch Wände (`balls.js`, `GreaterDepth`).
- **Prüfung:** `npm run test:minigolf-extras` (Schwerkraft, Loch, Kollision); Sichtprüfung `node scripts/minigolf-shots.mjs`.

## 8. Stand 20.11.2026 (Nacht): Abkürzungen, Hügel, Bälle, Lobby

- **Abkürzungsrampe** (`js/course/shortcut.js`): Eine Holzrampe ragt durch eine Lücke in der Bande aus der Bahn; wer sie trifft,
  fliegt über die Landschaft und landet auf einem späteren Bahnstück (dort ist die Bande auf ca. 1,75 Einheiten offen).
  `findShortcut()` läuft nur beim Host/Solo (nach Geometrie- und Löserprüfung): Kandidaten sind „geradeaus am Kurvenanfang“
  und „seitlich aus der Bahn“; geprüft wird mit echten Schuss-Simulationen (`simulate`), danach erneut Geometrie + Löser.
  Das Ergebnis `sc` steht in `info.sc` und wird von allen Mitspielern über `applyShortcut()` identisch angewendet
  (setzt `OPEN_L/R`-Flags, entfernt Hindernisse/Zonen im Bereich, trägt `spec.ramps` ein; `build.js` baut Boden + niedrige Seitenwände).
  Neue Bahnform `uturn` (U-Kurve mit breitem Abstand der Spuren) liefert die meisten Abkürzungen; bei anderen Formen gibt es sie ab „Mittel“
  gelegentlich. `npm run test:minigolf` prüft Erzeugung, Nachbau (Signatur) und Landung; `node scripts/minigolf-shortcut-stats.mjs`
  zeigt Häufigkeit und Ablehnungsgründe. **GEN_VERSION = 3** (Hügel, größere Eisflächen, neue Bahnform).
- **Hügel:** `C.hill()` im Generator – eine Kuppe (Anstieg und Abfall) auf Geraden, auch in `straight`/`scurve`; ohne Hindernisse.
- **Förderband:** Laufband-Textur mit großen gelben Pfeilen, die in Laufrichtung wandern (`beltTexture`). **Eis** ist 2,8–4,8 lang (vorher 1,4–3,6).
- **Hindernisse:** Holz/Stein statt Bonbonfarben; Pendel schwingt auf einem Kreisbogen (`L ≥ 2`, Seil fester Länge);
  Karussell: Steinkugeln hängen an Seilen unter einem Holzarm.
- **Welten:** „Zaubergärten“ entfernt (5 Welten). Übergang Bahn → Landschaft: stufenloser Bodenverlauf (`groundColor` in `terrain.js`),
  Wiesensaum (`edgeDist`, `vergeColor`), Böschung mit Farbverlauf (`GB.quadV`).
- **Karte:** Knopf „Karte“ oben rechts (mit Beschriftung), in der Kartenansicht unten „Zurück zum Ball“ (`btnBackBall`).
- **Bälle:** `js/render/ballskins.js` – Katalog (`BALL_SKINS`: 8 Farben, 6 Muster, 11 Designs, 2 Geheimbälle), `ballImage()` zeichnet
  eine beleuchtete Kugel, `golfBaseTexture()` die Textur für das 3D-Modell (equirektangulär 512×256, Vorderseite = Bildmitte).
  Der Index ist die übertragene „Ballfarbe“ – neue Bälle nur hinten anhängen. Geheimbälle (`secret: true`) erscheinen nur, wenn sie
  auf dem Gerät freigeschaltet sind (`mgUnlocked`). Das Eingabefeld „Geheimcode“ in der Ballauswahl wurde am 28.11.2026 entfernt;
  `redeemCode()` mit den SHA-256-Prüfsummen (`SECRET_CODES`) liegt noch in `ballskins.js`, wird aber nirgends mehr aufgerufen.
  `decal: '/games/minigolf/img/…png'` druckt ein Bild vorne (groß) und hinten (klein) auf den Ball; fehlt die Datei, bleibt das Grundmuster.
  Der Geheimball erwartet sein Bild unter `games/minigolf/img/secret-ball.png` (quadratisch, transparent, ≥ 256 px). In der Lobby steht der eigene Ball zwischen Avatar
  und Name (anklickbar → Auswahl). Lobby ab 720 px zweispaltig, „Match starten“ klebt unten (`mp-lobby.css`).
- **Prüfung:** `node scripts/minigolf-lobby-shots.mjs` (Menüs in vier Größen), `node scripts/minigolf-feature-shots.mjs` (Nahaufnahmen der Elemente).

## 9. Gemeinsame Lobby-Regeln (21.11.2026)

- **Kein „Bereit“ mehr** in Minigolf, Turbo Rush, Turbo Rush Evolution und Turbo Rush (neu): Der Host startet jederzeit
  (`mp-lobby.js` hat keinen Bereit-Knopf mehr; die Netzfelder `ready` bleiben unbenutzt bestehen).
- **Start-Knopf klebt unten** (`.lobby-actions { position: sticky; bottom: 0 }`) in allen Lobbys mit Links-rechts-Aufbau
  (mp-lobby.css, geo/lobby.css, draw, stille-post, turborush-next); der Inhalt dahinter bleibt scrollbar.
- **Solo zweispaltig:** `SpioniroMpLobby.create({ solo: true, twoCol: true })` (links Auto-/Ballwahl, rechts Einstellungen).
- **Evolution:** fünf Autos (`hatch`, `coupe`, `monster`, `van`, `racer`) mit eigener Karosserie in `render/carModel.js`; alle Fahrwerte
  stammen aus `CAR_STATS` (= bisheriges Coupé), `npm run test:evolution-cars`. Abkürzungen sind in `trackFor()` abgeschaltet
  (`shortcuts: false`), die Einstellung ist aus dem Menü entfernt.

## 10. Handy, Bälle, Turbofelder (22.11.2026)

- **Handy-Absturz behoben:** `let screen` stand in `main.js` hinter dem ersten `resize()`-Aufruf; auf Touch-Geräten (`isTouch`) las `updatePortraitHint()` es zu früh
  („Cannot access 'screen' before initialization“) und das Modul brach ab. Prüfung: `node scripts/minigolf-phone-shots.mjs` (iPhone-Emulation hoch/quer, meldet Fehler).
  Kleine Bildschirme: Karte-Knopf nur als Symbol, Wertung zunächst eingeklappt.
- **Stufen (Terrassen):** `build.js` setzte `drop` nie auf den Stützpunkten – Stirnflächen und Wandenden an Stufen fehlten (Physik und Darstellung). Jetzt `drop = h − h2`.
- **Bälle:** wieder 14 farbige Bälle (8 einfarbig + 6 Muster) glatt und glänzend, ohne Mulden (`ballskins.js`).
- **Turbofeld:** `boostTexture()` in `courseMesh.js` (rosa Platte, Tuschrand, gelbe Pfeile, Pulsieren). **Tunnel:** Röhre steht in einem Erdwall bis zum Gelände (sw v316).

## 11. Höhen, Überführungen, Weltenstil (28.11.2026, GEN_VERSION = 6)

- **Höhenführung:** Jede Welt hat ein Höhenband (`style.relief` × Faktor je Schwierigkeit, `style.bias` verschiebt es nach unten
  oder oben). `C.dir()` wählt die Richtung der nächsten Steigung **mit Gedächtnis**: Die Bahn steigt über mehrere Stücke, bis sie
  oben im Band ist, und fällt dann wieder ab (statt zufällig zu pendeln). `C.vdh(L, fr)` liefert die Höhenänderung und hält sie im Band.
- **Rampenprofil:** Standard-Höhenverlauf ist jetzt ein Trapez (`trap()`, weich an-/auslaufend, Spitze = 1,28 × Mittel statt 1,5 × bei
  `smooth`) – mehr Höhe bei gleicher Höchststeigung. `slopeDh(L)` = `D.slope · L · 0,78`. Steigungen: Einfach 0,115 … Extrem 0,24.
- **Wellen** (`C.waves`, Modul-Option `waves: { n, amp, s }`): Kuppe und Mulde im Wechsel, jede Welle beginnt und endet waagerecht;
  `hill()`/`dip()` sind Wellen mit fester erster Richtung.
- **Kompakt:** `C.where()` misst den Abstand zur Mitte der bisherigen Bahn; ab `Rc` (`style.compact`, wächst mit Länge/Breite) lenken
  Füllstrecken mit kräftigen Kurven zurück. Bahnlängen etwas kürzer (`DIFFS[].len`).
- **Überführungen:** Neue Bahnform `crossover` – Anlauf, ¾-Kreis mit gleichmäßiger Steigung (oder Gefälle), dann eben über bzw. unter den
  eigenen Anlauf. Radius so gewählt, dass an der Kreuzung ≥ `CLEAR_OVER` + 0,5 Höhenabstand liegt. Spiralen und Serpentinen laufen
  auch bergauf. Im Bergabenteuer (`style.over`) darf jede Füllstrecke frühere Bahnteile über-/unterqueren. Nie über/unter Grün, Tunnel,
  Schanze, Lücke, Landung, Steilkurve, Gabelung oder Brücke (`NO_OVER`). Bahnen mit Überführung bekommen keine Abkürzungsrampe.
- **Weltenstil** (`biomes.js → style`): Waldtal = Wellen und runde Kurven; Wüstencanyon = Stufen, Schanzen, kantige Kurven, türkiser Belag;
  Schneegipfel = Abfahrt mit Steilkurven; Bergabenteuer = große Höhen, Überführungen, enge Kehren, felsiges Gelände. `style.arche`
  gewichtet die Bahnformen; `planMatch` wählt je Bahn gewichtet nach Welt (die letzte Form nie, die vorletzten selten).
- **Abstand zwischen Ebenen:** Liegen zwei Bahnstücke auf verschiedener Höhe nebeneinander, wächst ihr nötiger Abstand mit dem
  Höhenunterschied (`SEP_K = 1` je Einheit über 0,5, höchstens `SEP_MAX = 2,6`) – dazwischen entsteht ein Hang statt einer senkrechten
  Wand. Ausnahme: echte Überführung (Höhe ≥ `CLEAR_OVER`, Überführung erlaubt).
- **Gelände:** Der Damm unter hohen Bahnstücken fällt nach 4,2 Einheiten steiler weiter ab, bis er das natürliche Gelände erreicht
  (Hügel statt Klippe am Dammrand). Die Schlucht unter einer Brücke reicht höchstens 2,2 unter die Fahrbahn (hohe Brücke: trockene Schlucht).
- **Prüfung:** `test-minigolf-extras` sucht für den Absturztest eine Stelle ohne Bahn darunter (kompakte Bahnen können 8 Einheiten neben
  dem Abschlag weiterführen); `test-minigolf-edges` zählt Hänge zu einer tiefer liegenden Nachbarbahn (bis 4,4 Einheiten) nicht als Fehler.

## 12. Kamera (28.11.2026, sw v352)

- **Gelände im Sichtstrahl** (`render/camera.js`): Statt die Kamera um `Fehlhöhe / Strahlanteil` anzuheben (direkt neben dem Ball
  wurde daraus ein Sprung von mehreren Einheiten) wird geometrisch gerechnet: nötiger Höhenwinkel über alle Bodenpunkte des Strahls
  (`angleFor`, ab 0,7 vom Ball bzw. in der Karte ab 35 % der Strecke). Ballkamera: erst näher heranrücken (bis 1,6), dann steiler.
  Beides weich nachgeführt (`liftS`, `pullS`: schnell ausweichen, langsam zurück). Die Kamera selbst bleibt immer über dem Boden.
- **Karte:** zielt auf die Oberkante der Bahn (`bounds.maxH`) und hat eigene Neigung/Entfernung; beim Zurückwechseln stellt
  `setMode('ball')` die vorherige Ballkamera wieder her (`ballSave`).
- **Durchblick** (`render/cutaway.js`, sw v353): Kegel statt Schlauch – auf dem Bildschirm ein Kreis um den Ball, Radius 0,45 für
  Dinge knapp vor dem Ball, bis 1,25 für Dinge deutlich davor (vorher Schlauch mit 1,7 am Ball: Steine neben dem Ball wurden hohl).
  Ausgeblendet wird nur, was mehr als 0,6 über dem Ball liegt; niedrige Hindernisse bleiben ganz (der Ball scheint durch).

## 13. Schrägen und Abheben (28.11.2026, GEN_VERSION = 7, sw v354)

- **Hangabtrieb** `SLOPE_K = 0,7` (`const.js`): Schwerkraft entlang der Fläche abgeschwächt (auch in der Ruhe-Prüfung und im Löser).
  Der Ball bleibt auf Kunstrasen bis Steigung ~0,38 liegen (vorher ~0,27) – wer zu schwach bergauf spielt, bleibt liegen, statt den
  Hang zurückzurollen. Bergab beschleunigt er langsamer.
- **Abheben:** `LAUNCH` 0,85 → 1,9; nach einem Bandenstoß im selben Unterschritt nie (`collide()` meldet Kontakt). Ursache des
  „Rausfliegens bergauf“: In ansteigenden Kurven lenkte die Bande nur die waagrechte Bewegung um, die Aufwärtsbewegung blieb.
- **Innenrand:** `C.turn()` begrenzt die Höhenänderung so, dass auch der Innenrand (Radius r − w/2) höchstens ~1,1 × `D.slope`
  steil ist; die Überführung wählt ihren Radius danach. `validateGeometry` prüft die Steigung zusätzlich an beiden Rändern.
- **Eis** nur bei Steigung ≤ 0,04, **offene Kanten** nur ≤ 0,05 (`findSpot(…, maxSlope)`).
- **Messung** (Löser-Schläge mit ±5° / ±15 % nachgespielt, je 64 Bahnen): Abheben Schwer 26 % → 0,8 %, Extrem 37 % → 3 %;
  Aus unter 1,5 %; Zurückrollen ohne Bandenkontakt kommt nicht mehr vor (verbleibende Rückpraller sind Bandenstöße).

## 14. Hindernisse auf Schrägen (28.11.2026, GEN_VERSION = 8, sw v355)

- **Drehkreuz, Karussell** (`build.js → plane()`): Bodenebene am Mittelpunkt (Steigung längs aus `frame(s ± 0,35)`, Querneigung aus `bk`).
  Kollision: Höhenbereich des Arms aus beiden Armenden bzw. je Kugel aus ihrer Position. Darstellung (`obstacles.js → tiltQ()`):
  Arm in einer Gruppe, deren Y-Achse der Flächennormale folgt; Karussellkugeln und Seile je Position auf Bodenhöhe.
- **Windmühle:** Nabe und Flügel richten sich nach der Bodenhöhe vor dem Haus (`fb.h`, dort drehen sie sich), der Sockel reicht bis
  zum tiefsten Bodenpunkt unter dem Haus (`hLow`).
- **Klötze, Steine, Trichter, Inseln** (`courseMesh.js`): Unterkante am tiefsten Eckpunkt, Oberkante je Ecke über dem Boden; Kollision
  über die ganze Höhenspanne (`hRange`). Federbande kippt längs mit dem Boden.

## 15. Aus, Loch, Abkürzungen (28.11.2026, GEN_VERSION = 9, sw v357)

- **Rückholsprung** nur, wenn der Ball beim ersten Geländekontakt waagrecht langsamer als `HOP_VMAX = 1,6` ist (langsam über die
  Kante gerollt). Mit Schwung hinausgeflogen → Aus. Abprall am Gelände `TERR_E` 0,36 → 0,2. Test: `test-minigolf-aus` („mit Schwung“).
- **Bälle der anderen** (`main.js → updateOthers`, ohne Nachsimulation = Ballkollision an): Weiterrechnen nach dem letzten Bild
  gebremst (`DEC = 2,2`, höchstens bis zum Stillstand) und nie in den Lochbereich hinein. Vorher rollte der Ball mit gleichem Tempo
  über das Loch hinaus und wurde auf die echte Ruheposition zurückgezogen („rollt drüber / auf der Stelle“).
- **Abkürzungsrampen** (`shortcut.js`): übersprungene Strecke ≥ max(9, 2,6 × Sprunglänge) und mindestens ~92° Kurve darin
  (`lohnt-nicht`, `keine-kurve`). Ergebnis `minigolf-shortcut-stats.mjs` (180 Bahnen): 32 → 22 Abkürzungen.

## 16. Glatte Bahn, Abheben per Vorausschau, Bandenkante (29.11.2026, GEN_VERSION = 10, sw v364)

- **Problem:** Der Ball holperte und flog in Steilkurven heraus. Ursachen: (1) Die Physik rechnete je 0,25-Abschnitt mit zwei
  Dreiecken über die ganze Breite – die Neigung sprang an jeder Abschnittsgrenze, in Steilkurven zusätzlich an der Diagonale
  (verdrehte Fläche = Knickfalte). (2) Abheben hing an diesen Sprüngen (`vn > 1,9`): Netzkanten lösten aus, weiche Hügel nie.
- **Glatte Fläche** (`build.js → smoothSurf`): Die Dreiecke finden nur noch den Abschnitt. Höhe und Querneigung längs als kubische
  Hermite-Kurve durch die Stützpunkte (Catmull-Rom-Steigungen, einseitig an Stufen/Lücken/Enden), quer linear zwischen den Rändern
  (bilineares Viereck, Newton-Umkehr). Die Längsrichtung für die Neigung wird zwischen Nachbarabschnitten überblendet (die Ränder
  sind Polygonzüge). Darstellung: Spielfläche mit gemittelten Normalen (`GB.build(true)`), Abweichung zur Physik < 1 cm.
  Messung (`scratchpad jerk`, 40 Bahnen, 11 421 Schläge): Ø Beschleunigungssprung je Schritt 5,4 → 0,64; Rucke > 15: 87 ‰ → 5,5 ‰.
- **Abheben** (`ball.js → liftOff`): Zeigt die Geschwindigkeit von der Fläche weg (`vn > LIFT_VN`), wird die Wurfbahn
  `LIFT_T = 0,12 s` vorausgerechnet – mit `LIFT_ADH = 1,5`-facher Schwerkraft. Bleibt sie über dem Boden und am Ende `LIFT_CLEAR`
  darüber, hebt der Ball ab (≈ v²/r > 1,5·g an einer Kuppe mit Radius r) und fliegt mit normaler Schwerkraft. Ohne Boden vor dem
  Ball und auf Plattformen gilt weiter `vn > LAUNCH`. **Steilkurven** (`floorAt().bank`, ganzer geneigter Abschnitt): nie abheben –
  frei gerechnet fliegt der Ball an den Ausläufen der Querneigung (Außenrand-Kuppe) dreimal so oft aus der Bahn.
- **Bandenkante** (`ball.js → edgeHit`): Liegt die Ballmitte im Flug über der Oberkante, stößt er gegen die Kante selbst (Kugel gegen
  Kante, Normale schräg nach oben, Elastizität ≤ 0,4). Er springt schräg hoch ab oder rollt über die Bande, statt wie vorher bis
  0,088 über der Kante flach wie an einer Wand abzuprallen.
- **Messung Abheben** (36 Bahnen Mittel–Extrem, je Startpunkt 6 Richtungen) bei 55 / 70 / 85 / 100 % Schlagkraft: vorher
  0 / 0,7 / 2,9 / 5,1 % (fast nur Steilkurven), jetzt 0,4 / 2,7 / 8,5 / 13,8 % (Steilkurve ≤ 0,8 %, nur flache Ausläufe);
  Aus nach Abheben bei 100 %: 0,4 → 0,6 %.
- **Tests:** `test:minigolf` „Abheben“ (420 kräftige Schläge durch Steilkurven ohne Abheben; voller Schlag fliegt über die meisten
  Wellenkuppen, halber über keine – mit der alten Physik fällt der Test durch), `test:minigolf-aus` „Bandenkante im Flug“.
