# Schach + Partieanalyse – Dev-Kopie

Stand: 14. November 2026. Einstieg: DevArena → Schach + Partieanalyse,
URL `/games/chess-lab/`. Nur Dev-/Support-Konten sehen die Spieloberfläche.

Das vorhandene Spiel aus `games/chess/` wurde als eigene Variante kopiert:
HTML, Spielbedienung, Figuren, Regel-Engine, Bots, Such-Engine und Worker.
`engine.js`, `pieces.js`, `bots.js`, `bot-engine.js` und `bot-worker.js` sind
bytegleich mit dem Original. Das normale Schachspiel wird nicht überschrieben.

Der Testmodus bietet lokale Partien und dieselbe Bot-Auswahl. Produktionsräume
werden weder erzeugt noch betreten; `net.js` ist in dieser Kopie gesperrt.
Online-Partien bleiben im normalen Spiel. Test-Botsiege bleiben ausschließlich
lokal unter `chessLab:botWins:<Konto>`, ohne produktive Fortschritts-RPCs.
Brett-, Figuren-, Zeit- und Darstellungsoptionen werden einmal vom Original
gelesen und dann unter eigenen `lab:`-Schlüsseln gespeichert.

## Nach dem Match

- **Spielende-Popup** im Aufbau von Chess.com: Kopf mit Ergebnis aus deiner Sicht
  (Bot-Partie: „Du hast gewonnen!“ / „Du hast verloren“, zu zweit: „Weiß gewinnt!“,
  sonst „Remis“) und Grund (Schachmatt, Zeit, Patt, 50 Züge, Wiederholung,
  Material); beide Spieler mit Genauigkeit, der Sieger hervorgehoben; darunter
  die **Schnellanalyse** mit Symbolen und Anzahl je Spieler (Brillant, Großartig,
  Bester Zug, Ungenauigkeit, Fehler, Verpasste Chance, Patzer). Aktionen:
  **Analyse**, **Revanche**, **Zur Lobby**. Die Schnellanalyse nutzt das
  Profil `quick` und startet automatisch einmal pro Partie; währenddessen
  zeigt das Popup einen Ladezustand.
- **×**, Esc oder ein Klick neben das Popup zeigen das Brett ohne
  Analyseoberfläche (Brett, Spielerzeilen, normaler Zugverlauf). Darunter stehen
  **Zurück ins Menü** und **Auswertung** (öffnet das Popup wieder).
- **Analyse** startet erst auf Klick die ausführliche Auswertung (Profil
  `standard`). Läuft noch die Kurzauswertung, wird sie abgebrochen – es rechnet
  immer nur eine Engine. Fertige Berichte bleiben pro Konto im Speicher
  (max. 12, beim Abmelden gelöscht) und werden beim erneuten Öffnen ohne neuen
  Auftrag gezeigt. Liegt die ausführliche Analyse vor, ersetzt sie auch die
  Schnellanalyse im Popup.

## Wo gerechnet wird

- **Im Browser:** `local-analysis.js` startet Stockfish 19 Lite (WebAssembly, ein
  Thread, ca. 1,9 MB in `stockfish/`, GPL-3.0 – siehe `stockfish/NOTICE.md`) in
  einem Web Worker. Bewertungsmodell, Texte und Berichtsformat entsprechen
  `server/chess-analysis/analysis.py`. Jede Stellung wird nur einmal durchsucht;
  die Bewertung des gespielten Zugs kommt aus der Folgestellung. Budget pro
  Stellung: schnell 30 000 Knoten (max. 0,1 s), ausführlich 120 000 Knoten
  (max. 0,3 s). Gemessen auf einem Desktop-PC: 80 Halbzüge in ca. 4 s bzw. 17 s.
- **Rückfall:** Kann das Gerät Stockfish nicht starten (kein WebAssembly/Worker,
  Ladefehler), übernimmt der bestehende Analyseserver auf dem Pi.

## Analyseoberfläche

- Brett als Hauptbereich mit Bewertungsbalken links und Spielerzeilen (Name,
  geschlagene Figuren + Materialvorteil der gezeigten Stellung, Genauigkeit).
- Rechts (iPad hochkant: darunter, zweispaltig) die vollständige **Zugfolge** –
  sichtbar, sobald die Analyse geöffnet ist, auch während der Berechnung.
  Ein Klick auf einen Zug zeigt die Stellung. Bewertungssymbole erscheinen erst,
  wenn sie tatsächlich berechnet sind.
- Eigene Symbole in Spioniro-Optik, unterscheidbar über Form, Zeichen und Farbe:
  Brillant (Raute „!!“), Großartig („!“), Bester Zug (Stern), Ausgezeichnet,
  Gut, Buchzug, Ungenauigkeit („?!“), Fehler (Dreieck „?“), Patzer (Achteck
  „??“), Verpasste Chance („×“). Sie stehen in der Zugfolge, auf dem Zielfeld und
  im Kommentar zum Zug.
- Unter dem Brett: Pfeile links (Anfang, zurück, vor, Ende, Brett drehen),
  rechts **Nächster**. „Nächster“ springt chronologisch durch die wichtigsten
  Momente (brillant, großartig, Fehler, Patzer, verpasste Chance) und beginnt
  danach wieder beim ersten. Tastatur: ←/→, Pos1, Ende.
- War der gespielte Zug nicht der beste, zeigt ein grüner Pfeil auf dem Brett
  sofort den besseren Zug – ohne zusätzlichen Klick. Eine eigene
  Variantenansicht gibt es nicht mehr.
- Seitenleiste: Genauigkeit, Zugkommentar mit Stellungsbewertung,
  Bewertungsverlauf mit Markierungen der wichtigsten Momente, Zugqualität im
  Überblick.
- Layout: Desktop und iPad quer nebeneinander, iPad hochkant untereinander; auf
  dem iPad passt alles ohne Seiten-Scrollen, nur die Zugfolge scrollt. Auf dem
  Handy darf die Seite scrollen; Brett in voller Breite, Bedienflächen ≥ 44 px.
- Während einer laufenden Partie gibt es keine Analyse; sie ist erst nach dem
  Spielende über das Popup erreichbar. PGN-Import, „Demo mit Analyse“ und
  „Letzte Analyse“ gibt es nicht mehr.

Anordnung und Begriffe orientieren sich an Chess.com. Das Bewertungsmodell ist
eigenständig; identische Urteile werden nicht behauptet. Maximal 300 Halbzüge. Server-Rückfall:
`server/chess-analysis/README.md`.

## Dateien und Prüfungen

`game.js` enthält die kleine `ChessLabGame`-Schnittstelle für Pause, getrennte
Ansichtsstellung, Rückkehr und die Haken `onGameEnd`/`onReset` (Abschlussansicht
statt Ergebnisdialog). `local-analysis.js` rechnet im Browser; `lab-review.js` übernimmt Aufträge, Zwischenspeicher,
Abschlussansicht und Analyse; `lab.css` gestaltet nur die Kopie mit den
Spioniro-Tokens (`--c-*`). `lab-prefs.js` trennt Optionen.

`npm run test:chess-lab -- http://127.0.0.1:3108` prüft mit echten temporären
Konten und Stockfish-Berichten: keine Analyse während der Bot-Partie,
Spielende → Popup mit Schnellanalyse (nur Profil `quick`),
Revanche, Brett ansehen → Zurück ins Menü, lesbare Zahl im Bewertungsbalken, Analyse erst auf Klick mit sofort sichtbarer
Zugfolge, „Nächster“ chronologisch, Pfeil zum besseren Zug ohne Klick, Wiederverwendung ohne neuen
Auftrag, kein Seiten-Scrollen auf iPad (820×1180, 768×1024, 1180×820, 1024×768),
großes Brett und Touch-Ziele auf dem Handy, Analyse im Browser ohne Serveraufruf
(mit Zeitmessung einer 80-Halbzüge-Partie), kein PGN-Import/Demo/Letzte Analyse,
Kontotrennung und Zugriffssperre. Der Test
prüft außerdem, dass keine Produktionsraum-/Botsieg-RPCs aufgerufen werden und
alle Original-Schachdateien unverändert bleiben. Screenshots liegen unter
`test-artifacts/chess-lab/`.

Die Website-Dateien sind lokal vorbereitet; diese Änderung veröffentlicht sie
nicht auf Netlify. Der vorhandene Pi-Analysedienst bleibt unverändert und dient
nur als Rückfall.