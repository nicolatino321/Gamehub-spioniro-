# Spioniro Rush (`games/rush/`)

3D-Endlosläufer im Low-Poly-Stil mit drei Spuren, fünf Themenwelten, Power-ups, Missionen, Erfolgen,
kosmetischen Freischaltungen und servergeprüften Bestenlisten. Erstellt am 21.11.2026.
**Vorerst nur in der DevArena** (`beta-guard.js`, Zurück-Link → `/games/devarena/`), kein Hub-Eintrag.

## 1. Technik und Aufbau

Three.js r128 (CDN, global) + ES-Module ohne Build – wie das Minigolf. Wiederverwendet aus dem Minigolf:
`js/core/rng.js` (Mulberry32, Teilströme) und `js/render/gb.js` (Low-Poly-Baukasten mit Vertexfarben). Der Look
folgt dem Minigolf: flache Facetten, Vertexfarben, Lambert-Materialien, Farbverlaufs-Himmel, Halbkugel- plus
Sonnenlicht mit weichen Schatten, Instancing für Kulissen.

| Datei | Aufgabe |
|---|---|
| `js/core/const.js` | Spuren, Spielerphysik, Power-ups, Modi, **Tempo- und Punkteformel** (identisch im SQL) |
| `js/core/sim.js` | Spielerphysik (`step`): Spurwechsel, Sprung (exakt integriert), Rutschen, Böden/Dächer/Rampen, Löcher, Kollision (frontal = Unfall, seitlich = Stolpern), Eingabepuffer |
| `js/core/validate.js` | Löser: Tiefensuche über Eingaben mit derselben Physik; `solvable` (alle Startspuren, normal + Super-Sprung), `horizonOK` (begrenzte Vorausschau) |
| `js/core/generator.js` | Muster-Generator, Weltenfolge, Münzspuren, Power-ups, Speicherbereinigung |
| `js/core/run.js` | ein Lauf ohne Grafik: feste Schrittweite 1/60 s, Münzen, Power-ups, Punkte, Statistik, Ereignisse |
| `js/core/bot.js` | Autopilot (Tests, `?bot=1`) |
| `js/render/track.js` | Streckenkacheln (feste GPU-Puffer, `tw.js`), echte Löcher, Gelände, Übergangsbauwerke |
| `js/render/obstacles.js` | Hindernis-/Fahrzeugmodelle je Welt, Pools, Animation (Gegenzüge, Rollen, Schranke, Spurwechsler) |
| `js/render/scenery.js` | Kulissen (InstancedMesh), ferne Silhouetten, belebte Details, Wetterpartikel |
| `js/render/hero.js`, `chars.js` | Figur mit Gelenken, Animations-Zustandsmaschine mit Überblendung; Figuren/Outfits/Spuren |
| `js/render/pickups.js`, `fx.js`, `env.js`, `worlds.js` | Münzen/Power-ups, Partikel/Drohne, Himmel/Licht/Nebel, Farbwelten |
| `js/main.js` | Bildschirme, Schleife, Kamera, HUD, Menüs, Ton, Fortschritt, Server |
| `js/progress.js`, `js/net.js`, `js/audio.js`, `js/input.js` | Missionen/Erfolge/Rang/Sparschwein, RPCs, synthetischer Ton, Tastatur/Wischen |

**Szenenaufbau:** Spieler und Kamera bleiben bei z ≈ 0; die Gruppe `world` wird um die Laufdistanz verschoben
(Objekt bei Distanz d liegt bei z = −d). Himmel, Silhouetten, Licht und Wetter liegen im Szenenraum. Die
Kombination aus Weltgruppe und Objekt wird in JS doppelt genau gerechnet – auch nach Dutzenden Kilometern kein Zittern.

## 2. Spielmechanik

Spuren 2,2 m auseinander, Spurwechsel 0,16 s, Sprung 1,5 m hoch (~0,6 s), Rutschen 0,66 s (unter Hindernissen
verlängert), Rutschen in der Luft = schneller Fall. Eingaben werden 0,2 s gepuffert (z. B. Sprung kurz vor der
Landung). **Tempo** hängt nur von der Distanz ab: `v = min(vmax, v0 + (vmax − v0)·d/dcap)` – Entspannt 9→20 m/s,
Normal 11→26, Turbo 15→31, Tagesstrecke wie Normal mit Tages-Seed.

**Hindernisarten (Logik):** `low` (springen), `high` (Balken: drunter durchrutschen oder obendrauf springen, Oberkante 1,4 m, 0,6 m tief; nur die Bahnschranke `gate` ist bis oben zu), `block`/`wagon`/`train` (Spur wechseln oder
obendrauf – Dächer sind begehbar), `ramp` (Auffahrt), `gap` (Loch). Gegenzüge und rollende Hindernisse sind in
Spielerkoordinaten statisch (`d1 = M + L/(1+k)`); nur die Darstellung bewegt sie (`front = M + k·(M − p)`).
Seitlich anstoßen → stolpern, Sicherheitsdrohne folgt 7 s; zweites Stolpern in der Zeit = gefangen.

**Power-ups:** Magnet (12 s), Schutzschild (22 s, fängt einen Aufprall ab), Jetpack (7,5 s Flug mit Luftmünzen,
danach 1,3 s Landeschutz), Punkte ×2 (12 s), Super-Sprung (12 s, 4,3 m mit Salto). Gleiches Power-up verlängert.

**Punkte:** je vollem Meter der Tempo-Multiplikator (alle 500 m +1, max. ×8), ×2-Booster verdoppelt die Laufpunkte,
jede Münze 5 Punkte. Agentenkoffer füllen nur das Sparschwein (kosmetisch), nicht die Punkte.

## 3. Streckengenerierung und Fairness

Muster (Abstände in **Sekunden** geplant → bei hohem Tempo bleibt die Reaktionszeit gleich): Einzelreihe, Reihen,
Slalom, Hürdenlauf, Wagenhof, Gegenzüge, Lücken, Bahnschranke, Spurwechsler, Dächerweg (alternativer Weg mit vielen
Münzen), Rollende Hindernisse, Schwebeplattformen über einem Abgrund, Goldrausch (selten, nur Münzen).
Freigabe nach Schwierigkeit, Gewichte je Welt, kürzlich benutzte Muster werden selten gewählt.

**Jedes Muster wird vor dem Einbau geprüft** (`solvable`): lösbar von **jeder** Startspur, am Boden **und** fallend
von Dachhöhe, mit normalem Sprung **und** mit Super-Sprung, ohne Stolpern, ohne Schild. Zusätzlich muss es ein
Spieler mit **begrenzter Vorausschau** (≈ 1,8 s, `horizonOK`) schaffen – keine Sackgassen, die man früher hätte
erkennen müssen. Sonst neu würfeln (bis 7 Versuche, zuletzt eine einfache Reihe). Gegenzüge reservieren ihre
Spur für die sichtbare Anfahrt; Übergangszonen bleiben frei. Der Weg des Lösers wird zur Münzspur – Münzen zeigen
immer einen machbaren Weg. Alte Hindernisse/Münzen werden verworfen (Listen bleiben bei < 140 bzw. < 500 Einträgen).

**Welten:** alle 950 m (Stadt zuerst, dann die übrigen vier gemischt, danach weitere gemischte Runden). Übergänge
(±40 m ohne Hindernisse) mit Bauwerk je Zielwelt: Unterführung (Stadt), Brücke übers Meer (Tropen), Tunnel
(Schnee, mit Abdunklung), Portal (Neon), Felsbogen (Wüste); Himmel, Nebel, Licht und Gelände werden gemischt.

## 4. Server (supabase/schema/82_rush.sql)

`rush_start` → Lauf-ID + Serverstartzeit. `rush_finish` bekommt nur Bausteine (Distanz, Münzen, Booster-Punkte,
Anzahl Power-ups/Booster, Spielzeit) und prüft (`private.rush_check`): Punktzahl = `private.rush_score` (exakt),
verstrichene Serverzeit ≥ 96 % der Mindestzeit für die Distanz − 3 s, Münzen ≤ 0,75·d + 100, Power-ups ≤ d/160 + 3,
Booster-Punkte ≤ die teuersten Meter, die in `Booster × 12 s` beim Endtempo machbar sind. Jede Lauf-ID zählt einmal;
abgelehnte Läufe werden mit Grund gespeichert. Bestenlisten `rush_leaderboard` je Modus: Alle, Freunde, Woche;
Tagesstrecke: Heute, Freunde. Profil-Highscore `highscores.rush` = Rekord „Normal“. Bann: `purge_account_records`
löscht auch Rush-Rekorde. Fortschritt (`rush_progress_save`) ist rein kosmetisch und wird ohne Verlust zusammengeführt.

Ohne Anmeldung oder offline: voll spielbar, Rekorde/Fortschritt nur lokal („nicht gewertet“).

## 5. Darstellung, Mobil, Leistung

Qualität Auto/Niedrig/Mittel/Hoch (Schatten, Antialiasing, Pixeldichte, Kulissendichte, Tempo-Linien); die Pixeldichte
sinkt automatisch unter 45 fps. Hochformat: weitere Kamera und größeres Sichtfeld, damit alle drei Spuren sichtbar
sind. Safe Areas, `touch-action: none`, keine Scroll-/Zoomgesten. Wischen löst schon während der Bewegung aus;
im selben Zug sind Folgewische möglich. Ton startet erst nach der ersten Berührung/Taste (iOS/Android).

Speicher: Streckenkacheln schreiben in feste Puffer, Hindernisse/Power-ups kommen aus Pools, Kulissen sind Instanzen,
Partikel ein Ringpuffer; neue Läufe tauschen nur den Generator (`setGen`). Geometrien wachsen nur, bis alle
Modellvarianten (Welt × Art × Länge) einmal gebaut sind.

## 6. Tests

- `npm run test:rush` – Formeln, Löser (konstruierte unmögliche Fälle), Determinismus, Übergänge frei, keine
  Überschneidungen, Gegenzug-Sperrbereiche, Power-up-Abstand, Nachprüfung aller Abschnitte, Autopilot-Läufe (3,5 km je
  Modus/Seed; `--long`: 12 Seeds × 9 km) inkl. Speicher und Server-Deckel.
- `npm run test:rush-sql` – Parität JS ↔ SQL (Formeln) und Serverprüfung echter/manipulierter Läufe (Transaktion mit
  ROLLBACK, Standard: Pi per SSH, `RUSH_PSQL` anpassbar).
- `npm run test:rush-ui -- http://127.0.0.1:3100` – Browser (Desktop/Handy hoch/quer): Laden ohne Fehler, Tastatur
  und Wischen, Pause/Fortsetzen, Unfall → Ergebnis → Neustart, alle Welten, Speicher über lange Läufe, Screenshots
  nach `test-artifacts/rush/`. Eigenen Server nutzen: `node scripts/serve-local.mjs 3100`.

Testzugang im Browser: `window.__rush` (`start(mode, seed)`, `fast(sek)`, `bot(true)`, `info()`); `?bot=1`, `?seed=`,
`?quality=low|medium|high`, `?mock=1` (lokal ohne Konto, umgeht den Beta-Schutz).

## 7. Stand 22.11.2026: Genre-Feinschliff

- **Seitenwände:** `scenery.js` stellt je 6-m-Reihe und Seite ein 6,3 m langes Wandstück (`wcity`, `wtropic`, `wsnow`, `wneon`,
  `wdesert`) bei x = ±9,4 m → geschlossene Wand, kein Blick an den Häusern vorbei. Kein Wandstück in Übergangszonen/über Wasser.
- **Balken:** Kollision (`generator.js`) und Modell (`obstacles.js`) stimmen überein: Unterkante 1,05 m, Oberkante 1,4 m. Auf dem Balken
  zu landen ist erlaubt (Sprunghöhe bleibt 1,5 m); der Löser kennt das, Test `beamLanding`.
- **Spawn:** stehende Wagenreihen oft nebeneinander (`abreast`), meist mit Rampe; Münzspur die Rampe hoch und über das Dach
  (`p.coins` der Muster); Pausen mit Münzreihe (60 %). Pausenlänge `lerp(1.0, 0.62, Schwierigkeit)` Sekunden – kürzer
  nicht, sonst ist man bei Turbo-Tempo noch vom Sprung davor in der Luft. In einer eingeklemmten Spur (zwei Waggons daneben) stehen
  zwei Hindernisse mindestens 1,4 s auseinander.
- **Darstellung:** Welt und Kamera werden zwischen den Physikschritten interpoliert (`run.view`), Kamera folgt Boden/Dach statt jedem Sprung.
- Screenshots typischer Stellen: `node scripts/rush-shots.mjs http://127.0.0.1:3100` → `test-artifacts/rush/shot-*.png`.
