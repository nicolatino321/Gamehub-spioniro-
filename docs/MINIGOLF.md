# Minigolf (`games/minigolf/`)

3D-Minigolf im Low-Poly-Stil mit prozedural erzeugten, automatisch geprüften Bahnen, Solo und
Online-Versus (alle schlagen gleichzeitig). Erstellt am 20.11.2026. **Vorerst nur in der DevArena**
(`beta-guard.js`, Zurück-Link → `/games/devarena/`), kein Hub-Eintrag. Reines Frontend, keine Datenbank.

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
| `js/net.js`, `js/match.js` | Realtime-Kanal, Host-Wahl, Uhr; autoritativer Match-Ablauf |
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
erlaubt (Spirale). Sackgassen: Füllstrecke wird bis zu 5× neu gewürfelt (Rückverfolgung), sonst nächster Versuch.

**Archetypen** (`ARCHETYPES`): Gerade mit Hindernissen, S-Kurve, Serpentinen, Kreisbahn, Spirale, Terrassen,
Rampen & Wellen, Sprungschanze, Zwei Wege, Tunnel, Brücke, Hindernis-Parcours, Teleporter-Abkürzung. Der Match-Plan
mischt sie ohne direkte Wiederholung; zusätzlich verwirft `similarity()` zu ähnliche Bahnen (Silhouette, Kurven,
Höhenprofil, Elemente).

**Spielelemente** werden in passende Abschnitte („Slots“) gesetzt, nie auf Abschlag/Grün/Schanze/Lücke, mit Abstand
zueinander und mit garantiertem Durchlass (`minGap` je Schwierigkeit): Pfosten, Blöcke, Felsen, Bumper, Trichter
(Engstelle), Schikanen, Insel; beweglich: Windmühle, Drehbalken, Pendel, Schieber, Tor, Kreisel, Fähre;
Zonen: Sand, Eis, Wasser, Beschleuniger, Förderband; Teleporter; offene Kanten (Abgrund ohne Bande).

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
gedämpftem Abprall. Banden/Hindernisse = Kapseln/Kreise mit Höhenbereich (Überführungen, Tor). Bewegliche Teile
geben ihre Geschwindigkeit weiter. Loch: Einfang abhängig von Tempo und Abstand zur Mitte, Lippe lenkt zu schnelle
Bälle ab, langsame Bälle am Rand rollen hinein. Ruhe erst unter Haftschwelle; Notbremse nach 40 s.
Regeln: Wasser/Absturz → +1 Strafschlag, Ball zurück an die letzte Ruheposition; „Ball zurücksetzen“ im Menü (+1).

## 5. Mehrspieler (Simultaneous Versus)

Die Plattform hat keinen eigenen Spielserver (statisch auf Netlify + Supabase). Gewählt: **Host-autoritativ über
Supabase Realtime** (Kanal `golf-<CODE>`, Presence + Broadcast, keine Tabelle) – wie Turbo Rush (neu).

- **Host** (frühester Beitritt) führt `match.js`: verteilt Bahnen nur als Seed + Versuch, wartet auf „geladen“
  (max. 12 s), setzt Countdown/Startzeit, zählt Schläge und Strafschläge (prüft Kraftbereich und Reihenfolge),
  beendet Bahnen bei Einlochen, Schlaglimit (`Limit + 1`), Zeitlimit oder Verbindungsabbruch (> 25 s), wechselt
  für alle gemeinsam. Zustand wird bei jeder Änderung und alle 2 s verteilt.
- **Host-Wechsel:** fällt der Host weg, übernimmt der nächste mit dem zuletzt verteilten Zustand.
- **Uhr:** Ping/Pong zum Host (kleinste Laufzeit) → Countdown und bewegliche Hindernisse laufen bei allen gleich
  (Hindernisse sind reine Funktionen der Spielzeit, `dmath`).
- **Bälle:** jeder simuliert nur den eigenen Ball (lokale Vorhersage), sendet ~10 Hz in Bewegung, 0,4 Hz in Ruhe;
  fremde Bälle werden 140 ms verzögert interpoliert (kurz extrapoliert). Keine Ball-Ball-Kollision.
- **Reconnect:** Spieler-ID je Lobby-Code in `sessionStorage`; nach Neuladen (`?join=CODE`) übernimmt der Host
  Schläge und letzte Ruheposition. Späte Beitritte schauen bis zur Revanche zu.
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

## 8. Freigabe für alle (später)

Hub-Eintrag in `index.html` (`GAMES`), `beta-guard.js` entfernen, Zurück-Link auf `/`, Sitemap, ggf. Hub-Icon.
Bei Änderungen an Generator/Physik, die bestehende Seeds verändern: `GEN_VERSION` erhöhen.
