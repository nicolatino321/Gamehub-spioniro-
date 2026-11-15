# Schach-Partieanalyse – Dev-Testversion

Die Vorschau liegt unter `/games/chess-analysis/`, verlinkt ausschließlich in
der DevArena. Das normale Schachspiel und dessen Bots werden nicht verändert.
Benutzung: mit Dev-/Support-Konto anmelden, PGN einfügen oder Datei/Demo laden,
Analyse starten und anschließend Züge bzw. beste Varianten durchgehen.

## Wahl der Grundlage

`python-chess` ist die passende Serverbibliothek für PGN, Regelprüfung und UCI.
Stockfish übernimmt die eigentliche Stellungsbewertung. Chesskit ist eine
komplette Next.js-/React-Anwendung mit Stockfish und eigener Oberfläche; eine
Übernahme würde den bestehenden Gamehub unnötig umbauen. Es wurde kein
Chesskit-Code kopiert. Quellen und Lizenzen stehen in `NOTICE.md`.

Versionen: python-chess **1.11.2**, Stockfish **19**, offizielles Linux-ARM64-
Universalpaket `sf_19`, SHA-256
`fe26cfd1d9db4c8af3d21e24d9ff34cacb31c1f940085a7583da11796f2bac01`.
Python-Basisimage und Python-Paket sind ebenfalls fest gepinnt bzw. geprüft.

## Analyse und ihre Grenzen

Pro Stellung werden die zwei besten Kandidaten berechnet. Ist der gespielte
Zug nicht darin, wird er zusätzlich als erzwungener Wurzelzug mit demselben
Zeit-/Knoten-/Tiefenlimit untersucht. Beide Bewertungen beziehen sich auf die
Farbe am Zug. Die Oberfläche zeigt Stellungswerte dagegen immer aus Sicht von
Weiß. Matt und tatsächlich eingetretene Remisstellungen überschreiben eine
endliche Suchschätzung. Rochade, En passant, Umwandlung, FEN-Startstellungen und
die gesamte bisherige Zugfolge verarbeitet python-chess auf dem Server.

Die Klassifikation verwendet verlorene erwartete Punkte aus Stockfish-WDL,
ersatzweise python-chess' `sf16`-Modell. Die öffentlich beschriebenen Grenzen
0,02 / 0,05 / 0,10 / 0,20 dienen als Orientierung für Ausgezeichnet / Gut /
Ungenauigkeit / Fehler / Patzer. Bester Zug ist der Engine-Favorit bzw. ein
unmittelbar mattsetzender Zug. Bei nur einem legalen Zug erklärt der Bericht,
dass er erzwungen war.

Brillant benötigt ein in der Engine-Hauptvariante tatsächlich angenommenes
Materialopfer von mindestens zwei Bauerneinheiten nach der unmittelbaren
Gegenantwort, eine weiterhin brauchbare Stellung und praktisch keinen
Chancenverlust. Das erkennt bewusst nicht jedes attraktive Opfer. Großartig
verlangt einen deutlichen Abstand zum zweitbesten Kandidaten. Verpasste Chance
setzt einen vorherigen gegnerischen Fehler und eine nicht genutzte Gewinnchance
voraus. Buchzüge stammen nur aus dem kleinen selbst gepflegten Repertoire und
werden bei schlechtem Enginewert nicht pauschal als gut eingestuft.

Die Genauigkeit ist der Mittelwert von `100 * exp(-4 * Chancenverlust)` für
nicht erzwungene eigene Züge. Für eine Farbe ohne bewertbare eigene Züge wird
keine Prozentzahl erfunden. Die Genauigkeit entspricht **nicht** Chess.coms
proprietärer Formel; auch Brillant und Großartig nutzen eigene Heuristiken.
Gleiche Bezeichnungen garantieren keine
identischen Urteile. Kurze Suchzeiten können Kandidaten übersehen; „Gründlich“
rechnet länger. Eine Empfehlung ist eine Enginevariante, keine neue freie
Analyse jedes beim Durchklicken gezeigten Folgezuges.

## Dienst auf dem Raspberry Pi

- Eigener Ordner: `/home/nico/spioniro-chess-analysis`.
- Eigener Container: `spioniro-chess-analysis`, nur im Docker-Netz
  `supabase_default`; kein zusätzlicher öffentlich gebundener Port.
- Ein Worker / eine Stockfish-Instanz gleichzeitig; bis zu drei wartende Jobs.
  Container: eine CPU, 512 MB RAM, 96 Prozesse, Dateisystem schreibgeschützt.
- Öffentlicher Pfad: `/functions/v1/chess-analysis`, separater Edge-Proxy unter
  `supabase/functions/chess-analysis/`. Die vorhandenen API-Routen und die
  Hauptfunktion müssen dafür nicht neu gestartet werden.
- Neue Jobs und Wiederherstellung prüfen die bestehenden Konto-Zugangsdaten
  über den internen PostgREST-Login und erlauben ausschließlich `dev`/`support`.
  Ein im Client gefälschter Rollenwert wird nicht berücksichtigt.
- Ein aktiver Auftrag pro Konto; PGN maximal 32 KB / 300 Halbzüge. Jede Analyse
  endet spätestens nach 240 Sekunden. Keine beliebigen Enginebefehle, URLs
  oder ausführbaren Programme aus Nutzereingaben.
- Lese-/Abbruchzugriff verwendet einen zufälligen 256-Bit-Auftragsschlüssel.
  Auftragsschlüssel und Zugangsdaten kommen nicht in URLs oder Serverlogs.
- Der zuletzt verfügbare Auftrag kann mit demselben Konto über `/session`
  auch auf einem anderen Gerät geladen werden. Andere Konten erhalten ihn nicht.

Berichte liegen ausschließlich im begrenzten Arbeitsspeicher, maximal 24 Jobs.
Nach 30 Minuten verweigert der Dienst den Zugriff; ein regelmäßiger Aufräumer
entfernt abgelaufene Daten spätestens beim folgenden 30-Sekunden-Takt. Beim
Container-Neustart gehen sie verloren. Der Original-PGN-Text wird nach dem
Auftrag entfernt; im Bericht bleiben Spielerbezeichnungen und Zugdaten bis zur
Ablauffrist. Kontolöschung entfernt diesen unabhängigen, kurzlebigen Cache nicht
vorzeitig; dessen Auftragszugriff läuft spätestens mit derselben Frist ab.

## Aktualisieren und testen

`node scripts/deploy-chess-analysis.mjs` überträgt ausschließlich diesen Dienst
und den neuen Edge-Proxy an den vorhandenen SSH-Host `spioniro-pi`. Der Build
prüft Downloads. Vor dem Dienststart laufen alle Python-/Engine-Tests. Andere
Container werden nicht neu gestartet. Der Frontend-Code wird damit nicht auf
Netlify veröffentlicht.

- `npm run test:chess-analysis-backend`: echte öffentliche API, Rolle, PGN,
  Auftragsschlüssel, Kontotrennung, Wiederherstellung, CORS und Abbruch.
- `npm run test:chess-analysis-ui -- http://127.0.0.1:3108`: echte Serveranalyse,
  Brett/Varianten, Navigation, Mobilansicht und Kontowechsel. Der lokale Server
  muss laufen (`node scripts/serve-local.mjs 3108`).
- Python-/Engine-Tests auf dem Pi: im Dienstordner
  `docker compose run --rm chess-analysis python -m unittest -v`.

API-/UI-Tests legen nur eigene zufällig benannte Testkonten an, vergeben Dev-
oder Support-Rollen ausschließlich an diese und löschen sie anschließend.
