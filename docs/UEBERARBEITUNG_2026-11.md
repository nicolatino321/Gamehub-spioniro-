# Überarbeitung November 2026 – Lobbys, GeoGuessr, Fehlerbehebung

Stand: 16.11.2026. Analyse und Entscheidungen zur großen Überarbeitung (Lobbys/Startseiten, GeoGuessr,
Turbo Rush, Admin, Registrierung, Schätzfragen, Sudoku, Schach, Melden). Abhaken, sobald erledigt **und getestet**.

## Entscheidungen des Nutzers

| Thema | Entscheidung |
|---|---|
| Lobby-Layout | „Seitlich“ = **Spieler links, Einstellungen rechts** wie Zeichnen & Raten; auf dem Handy untereinander. Kein Seiten-Pager, keine `<details>`-Ausklappmenüs. Gilt für GeoGuessr, Schätzfragen und weitere Lobbys, wo es passt. |
| Hintergrund Startseiten | Hub-Optik (Verlauf, Punktmuster, Deko) **ohne Daueranimation**, eine feste Ebene. |
| GeoGuessr-Wertung | Formel bleibt: `5000 · e^(−km/1500)`, 5000 bis 25 m, 25.000 je Partie (entspricht der GeoGuessr-Weltkarte, ≈ 1492,7 km). |
| GeoGuessr-Orte | Zufallsversatz 2–40 km um Pool-Orte (Seed je Partie/Lobby/Tag), danach Street-View-Suche mit Bewegungsprüfung. |
| Schätzfragen | Nur reine Umrechnungen (Typ A, z. B. „Million Stunden in Jahren“) entfernen und ersetzen; Prüfregel im Build-Skript. Rate × Zeit (Typ B) bleibt. |
| Schach-Schnellanalyse | ca. 300 ms je Stellung, kritische Kandidaten nachrechnen; Erklärungen nur aus Engine-Daten (Matt in N, Materialbilanz der Hauptvariante). |
| Admin-Hintergrundbilder | Bearbeiten/Ersetzen wirkt **für alle Besitzer** des Hintergrunds (Bild hängt am Schlüssel, nicht an der Einlösung). |

## Befunde (Ursachen)

- **GeoGuessr gleiche Orte:** nur 358 feste Stadtkoordinaten (`games/geo/locations.js`), Street View nimmt immer den
  nächsten Panoramapunkt (`provider.js`, `preference: NEAREST`) → gleiche Stadt = gleiche Straße. Server-Zufall selbst
  korrekt (`geo_random_plan` mit `random()`, Daily fest per `md5(Tag)` in `geo_daily_plans`, Lobbys getrennt).
- **GeoGuessr Daily ohne Bewegung:** bewusst `DAILY_MOVE = false` (`games/geo/game.js`).
- **GeoGuessr Solo-Limit:** kein Limit im Code gefunden (weder Frontend noch RPC) – im Browser nachstellen.
- **GeoGuessr Linie:** geodätische Linie, aber `fitBounds` nur über die beiden Endpunkte → Großkreisbogen läuft bei
  großen Entfernungen aus dem Ausschnitt; keine Animation vorhanden.
- **GeoGuessr Lobby:** Einstellungen in `<details>`; Teams (2, Punkte-Modus) existieren bereits.
- **Admin:** 15-s-Auto-Refresh rendert das Secret-Code-Formular neu → gewählte Datei/Eingaben gehen verloren
  (`admin/app.js`); „Filip Hintergrund“ als Wert vorbelegt statt Platzhalter.
- **Registrierung:** „Henry“ nur Platzhalter; Login nachweislich über Benutzername (`account.js` → `account_login`).
- **Turbo Rush:** „Rennen verlassen“ ohne Bestätigung, springt auch im Mehrspieler auf die Startseite statt in die
  Lobby (`games/turborush/game.js` `leaveCurrentRace`). Einstellungsknopf: Ursache noch nicht reproduziert.
- **Sudoku:** Schwierigkeit nur über Anzahl Vorgaben (42/36/31/27). Daily wird aus dem Datum erzeugt → neuer
  Generator erst ab Folgetag (Stichtag), sonst ändert sich das laufende Daily.
- **Reset-Bestätigung:** identische Logik in Sudoku und GeoGuessr kopiert → gemeinsame Komponente.
- **Hintergründe:** Hub `.c-backdrop` (animiert); Spiele `body::before` in `game-shell.css`; UNO, Turbo Rush,
  Spioniro u. a. eigene Hintergründe.
- **Melden:** kein Meldesystem vorhanden; Sperren existieren (`77_account_bans.sql`).
- **Schätzfragen-Ende:** Endstand mit Podium existiert als Bildschirm, nicht als Popup.

## Phasen

### Phase 3 – Fehlerbehebung
- [x] Registrierung: keine Beispielnamen, Hinweis „Mit diesem Benutzernamen kannst du dich später anmelden.“, Anzeigename erklärt
- [x] Admin: Formular übersteht Auto-Refresh (auch ohne Fokus/während des Uploads), Werte werden vor dem Upload gelesen
      (Race Condition: Bild landete sonst unter `background.filip`), keine vorbelegten Beispielwerte. Test: `test-admin-session`
- [x] GeoGuessr: Zufallsversatz 0,5–12 km (`private.geo_offset`, Migration `20261116200000_geo_random_offset.sql`, live),
      Panorama-Cache je Partie (vorher über Partien hinweg → identische Straßen), Daily mit Bewegung
- [x] GeoGuessr: Linie/Ausschnitt folgen dem Großkreis (auch Datumsgrenze), Linie wächst animiert (reduzierte Bewegung: sofort)
- [x] Turbo Rush: Einstellungsknopf im Rennen war von der Freunde-Pille des Seitenrahmens verdeckt (`body.racing #spChromeR`);
      „Rennen verlassen“ mit `SpioniroUI.confirm`, Mehrspieler zurück in die Lobby (DNF an die anderen, kein Neustart desselben Rennens)
- [x] GeoGuessr mehr Zufall (Runde 2, Wunsch „wie GeoGuessr“): Versatz 1–35 km (Kleinstaaten gedeckelt, `private.geo_max_km`),
      Suche bis 6 km, zwei Ersatzpunkte (60 %/30 % Radius) vor dem Stadt-Rückfall; Migrationen `20261116220000_geo_random_wider.sql`,
      `20261116230000_geo_random_alt.sql` (live). Echte Street-View-Probe: 80 % Zufallspunkt, 5 % Stadt-Rückfall, 15 % ohne Abdeckung.
      Anzeige „Nähe <Stadt>“.
- [x] GeoGuessr-Duell: Auflösung in Stufen (Linien → Punkte zählen → Punkte prallen in der Mitte zusammen → Schaden fliegt in den
      Verlierer, erst dann sinken die Leben), Timer als große Anzeige mit fester Breite, feste Breiten für Runde/Punkte,
      eigener 1-gegen-1-Endstand (links Sieger springt mit Krone, rechts Verlierer mit Tränen)
- [x] GeoGuessr-Lobby: Einstellungen immer offen (kein `<details>` mehr)
- [x] GeoGuessr Runde 3: gerade Linie zum Ziel statt Großkreisbogen; Duell-Mitte: Differenz → Multiplikator knallt drauf
      (Zahl zählt auf das Produkt) → wird zum Minus-Schaden; 1-gegen-1-Endstand ohne Tabelle, Punkte unter dem Namen
- [x] Gemeinsamer 1-gegen-1-Endstand `games/shared/versus-end.js/.css` (GeoGuessr-Duell + Vier gewinnt; Schach bewusst nicht)
- [ ] GeoGuessr: Solo-„Limit“ und Daily-Bereich rechts im Solo im Browser nachstellen (im Code kein Limit gefunden)
- [ ] Turbo Rush: „Zur Lobby“ mitten im Mehrspieler-Rennen mit zwei echten Spielern testen

### Phase 4 – Startseiten und Lobbys
- [x] Ruhiger Hub-Hintergrund für alle Seiten mit `game-shell.css` (Verlauf, Lichtschein, Punkte, Deko, keine Animation).
      Ursache „Hintergrund fehlt/flach“: deckender Body-Hintergrund lag über `body::before` (z-index:-1).
      Sudoku/Schätzfragen: 28 px unnötiges Scrollen behoben.
- [ ] Ruhiger Hub-Hintergrund für Seiten ohne `game-shell.css` (UNO, Turbo Rush, Spioniro, Memory, Schach, Suika …) – Schiffe versenken und Solitär nutzen `game-shell.css` seit 29.11.2026
- [ ] Zentrierte Startseiten ohne unnötiges Scrollen (dvh, Safe Areas)
- [ ] GeoGuessr-Lobby: Spieler links, Einstellungen rechts (ohne Ausklappmenü), Host verschiebt Teams, Beta-Hinweis
- [ ] Schätzfragen und weitere Lobbys angleichen
- [ ] Gemeinsame Zweiklick-Bestätigung (Schüttelanimation)

### Phase 5 – Gameplay
- [x] GeoGuessr Solo: Kopfkarte (Runde/Punkte fest), Tipp-Karte mit eigenem Rahmen + Knopf, Auswertung als Vollbildkarte mit
      schwebender Ergebnisleiste (Punkte zählen hoch), Übersicht als Seite (kein Pop-up) mit allen 5 Runden auf der Karte
- [x] GeoGuessr „Keine Straßenansicht mehr verfügbar“: 20 statt 10 Kandidaten (Migration `20261116240000_geo_more_candidates.sql`, live),
      Google-UNKNOWN_ERROR wird einmal wiederholt, übersprungene Orte nach der letzten Runde werden erneut geprüft (vorher hing „Erneut versuchen“)
- [ ] Schätzfragen: Typ-A-Fragen ersetzen + Prüfregel, Leaderboard-Popup
- [ ] Sudoku: lösungsstrategiebasierte Schwierigkeit (ab Stichtag)
- [ ] Schach: Schnellanalyse mit drei Bereichen, nur eigene Züge, belegbare Erklärungen
- [ ] Melden: Tabelle + RPC + Profilknopf + Admin-Übersicht, Spam-Schutz
- [ ] Admin: Bildeditor (Zuschnitt, Zoom, Desktop-/Mobilvorschau), Bild je Schlüssel

### Nachträge 16.11.2026 (spät)
- [x] GeoGuessr live-kompatibel: Plan/Kandidaten liefern `lat/lng` wieder als Pool-Ort (ältere, noch ausgelieferte
      Oberfläche), Zufallspunkt in `olat/olng` + `alt` (Migration `20261116250000_geo_plan_compat.sql`, live)
- [x] Web-App: Band mit Weichzeichner + Kante hinter Kopfzeilen (`.c-bar::before`) entfernt
- [x] Bestenliste/Konto-Knöpfe (2048, Block Boom, Solitär, Suika) per `data-sp-dock` in die rechte Leiste angedockt
- [x] Hub-Muster nur auf der Startseite eines Spiels (`html.sp-home`, page-chrome.js), im Spiel ruhige Fläche
- [x] Spielname überall oben links neben dem Zurück-Knopf, einheitliche Größe (22 px / Handy 18 px)
- [x] Hub: Zeichnen & Raten große Kachel, Imposter normal
- [x] Schach: neue Figurensätze „Comic“ (eigene Formen mit Gesichtern) und „Bonbon“

