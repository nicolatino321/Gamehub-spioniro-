# Projektdokumentation

Diese Dokumentation liegt im Git-Repository und benötigt keine externe Notiz-App,
kein privates Dateiverzeichnis und keine Synchronisierung. Einstieg: [readme.md](readme.md).

## Architektur und Inhalte

Die Plattform wird als statisches HTML, CSS und JavaScript ausgeliefert.
`index.html` enthält den Hub mit Spielkategorien und Spielkarten; eigenständige
Spiele liegen unter `games/`. Gemeinsame Oberflächen und Startmenüs liegen in
`games/shared/`; Accounts und soziale Funktionen in `account*.js`, `social.js`
und `platform-features.js`. Das Design liegt unter anderem in `cartoon.css`,
`cartoon.js`, `icons.js` und den lokalen Schriften unter `fonts/`.

Spieltexte, Regeln, Kategorien und andere statische Inhalte sind Bestandteil der
HTML-/JS-/JSON-Dateien im Repository. Dynamische Konten-, Raum- und Spieldaten
verwaltet die bestehende Supabase-Anbindung; lokale Einstellungen und Spielstände
nutzen je nach Spiel den Browserspeicher. Der Datenabruf für das Schätzspiel ist
in `netlify/functions/estimation-data.mjs` implementiert. Keine dieser Quellen
liest externe persönliche Notizdateien.

`netlify.toml` definiert Hosting, Header und Weiterleitungen. `sw.js` verwaltet
den PWA-Cache; `manifest.webmanifest` beschreibt die installierbare Anwendung.
Für lokale Entwicklung: `npm run serve` (Port 3000).

### iPad-Stift- und Tastatur-Hinweis

`pencil-hint.js` und `pencil-hint.css` werden über `cartoon.js` eingebunden und
im Service Worker vorgehalten. Auf iPads (einschließlich Desktop-Browserkennung)
wird ein Stift erst durch `pointerType="pen"` oder den iOS-Touch-Fallback
`touchType="stylus"` erkannt. Die Nutzung wird ausschließlich in der aktuellen
Browser-Sitzung gespeichert. Verbindung, Pencil-Modell und Kritzeln-Einstellung
lassen sich daraus nicht ablesen und werden im Hinweis nicht behauptet.

Nach erkannter Nutzung erscheint in vorhandenen Spielmenüs/Wartelobbys ein
nicht modaler Tastatur-Tipp. Er empfiehlt „Einstellungen → Apple Pencil →
Kritzeln ausschalten“, erklärt den möglichen Einfluss auf die Tastatur und
bietet eine kurze animierte Illustration sowie einen Link zur Apple-Anleitung.
Der Hinweis verhindert keine Eingabe, verschiebt keinen Fokus und verschwindet
bei Spielbeginn. „Verstanden“ oder das Kreuz schließt ihn für die Sitzung.
Reduzierte Animationen aus System und Spioniro werden berücksichtigt.

`SpioniroUI.prefs.pencilHints` nutzt den bestehenden Einstellungsspeicher
`spCartoonPrefs`. Schalter: Hub-Einstellungen → Aussehen; in den gemeinsamen
Spieleinstellungen unter Profil. Es gibt keine Änderung der nativen Tastatur
oder der iPad-Systemeinstellungen. Die Lobby-Erkennung beobachtet nur die
relevanten Screen-Elemente/Eltern und den bestehenden Social-Kontext, nicht
laufende Zeichenaktionen oder einzelne Karten. Browserprüfung:
`npm run test:pencil-hint` (synthetische Stift-Ereignisse, iPad-Profile,
Sitzung/Einstellungen, Bildschirmwechsel, Animationen, Desktop-Ausschluss).

## Online und Offline

Lokale Spielmodi laufen clientseitig. Online-Modi verwenden die vorhandenen
Account-, RPC- und Realtime-Funktionen. Die gemeinsame Raumlogik steht in
`games/shared/room-net.js`; Spiele mit eigener Netzlogik haben entsprechende
Module im jeweiligen Spielordner. `online-gate.js` regelt die Anmeldung vor
Online-Aktionen.

Bei Schiffe versenken beschreibt `games/battleships/net.js` das öffentliche
Raumformat und den Umgang mit geheimen Schiffsdaten. Die Auswertung erfolgt
serverseitig; der Client erhält die gegnerischen Schiffe erst bei der Auflösung.
Schach und Schiffe versenken speichern jeweils einen Raum als Datenbankzeile.

## Datenbankschema

Die SQL-Quelldateien liegen in `supabase/schema/`. Das vollständige Setup
`supabase/SETUP_COMPLETE.sql` wird daraus mit `npm run db:build` erzeugt.
`npm run db:check` prüft die Übereinstimmung. Hinweise stehen in der
[Schema-Dokumentation](supabase/schema/README.md).

### Schätzfragen (ab November 2026)

Die Fragen liegen im eigenen Backend, eine externe Fragen-API gibt es nicht mehr
(`netlify/functions/estimation-data.mjs` wird vom Spiel nicht mehr genutzt).

- **Quelle:** `supabase/seed/estimation/*.mjs`, eine Datei je Themenbereich. Jede
  Frage ist eine Fermi-Rechnung aus beschrifteten Annahmen. `npm run db:estimation`
  berechnet daraus Antwort, Rechenweg und Annahmen und prüft Anzahl, Pools,
  Duplikate und die Eingabegrenze von 10¹⁵. Das Ergebnis landet als Upsert in
  `supabase/seed/estimation_questions.sql`. Arbeitsweise und Quellenregeln stehen
  in `.claude/skills/fermi-fragen/SKILL.md`: Herkunft kennzeichnen, nur
  recherchierte Quellen mit „✓“.
- **Ergänzen oder korrigieren:** Neue Frage mit freier ID (`fq-NNNN`) anhängen
  oder eine bestehende Frage ändern, dann `npm run db:estimation` und die SQL im
  Backend einspielen. Wiederholte Importe erzeugen keine Duplikate.
- **Pools:** `normal` für „Gegeneinander“, `daily` exklusiv für Daily (zunächst
  450/50). Ein Trigger verhindert, dass verplante Daily-Fragen in den normalen
  Pool wandern.
- **Daily:** Je Tag (Europe/Berlin) genau drei Fragen in fester Reihenfolge,
  ohne Wiederholung vorausgeplant (`estimation_daily_plan`). Fortschritt und
  Lösungen liegen serverseitig. Ist der Vorrat leer, gibt es kein Daily. Normale
  Fragen springen nie ein.
- **Vorrat prüfen:** `select * from public.estimation_daily_supply();` zeigt
  `ok`, `knapp` (höchstens 7 Tage) oder `leer`. Das Nachfüllen funktioniert so:
  neue `d`-Fragen anlegen und den Seed einspielen; er plant sie automatisch ein.
- **Gegeneinander:** Räume über `game_rooms`, Spiellogik nur über
  `estimation_room_*`-RPCs. Schätzungen bleiben in `private.estimation_room_guesses`,
  bis alle abgegeben haben oder die Zeit abläuft. Freies `game_room_set_state` ist
  für diese Räume gesperrt. Wertung: 100 Punkte minus 50 je Zehnerpotenz Abweichung.
- **Antworteinheiten:** Jede Frage hat eine Basiseinheit (`estimation_questions.unit`),
  in der Antwort, gespeicherte Schätzungen und Wertung liegen. Spieler wählen im
  Antwortfeld eine passende Einheit (Meter/Kilometer, Gramm/Kilogramm/Tonnen,
  Milliliter/Liter/Kubikmeter, Sekunden/Minuten/Stunden, Tausend/Millionen/Milliarden
  bei Zähleinheiten). Der Client schickt Zahl und Einheiten-Schlüssel (`p_unit`),
  `private.estimation_unit_options` liefert die erlaubten Einheiten (auch im Payload
  als `units`), `private.estimation_to_base` rechnet exakt über Brüche (`mul/div`)
  um. Es werden nur Einheiten angeboten, die zur Größenordnung passen; sonst bleibt
  die Einheit fest (z. B. „Mal“). Neue Einheiten gehören in
  `private.estimation_unit_options` (und in `supabase/migrations/`).
- **Eingabe & Taschenrechner:** `estimation-input.js` (Zahlen, Einheiten, Rechnen,
  ohne DOM, getestet mit `npm run test:estimation-input`), `calculator.js` (Dialog).
  Deutsche Eingabe: Dezimalkomma, Tausenderpunkte automatisch; ein getippter Punkt
  gilt als Komma, Einfügen akzeptiert nur eindeutige Schreibweisen.
- **Startmenü:** `games/shared/start-menu.js` wie bei Memory/4 Gewinnt. „Daily
  spielen“ und „Gegeneinander spielen“ (Lobby) sind direkt erreichbar, Online nur
  mit Account (`online-gate.js`). Der Hub verlinkt die Kachel „Schätzfragen“.

### Raumcodes (alle Online-Spiele)

Jeder Raum bekommt einen zufälligen 6-stelligen Code aus `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`
(`supabase/schema/63_room_codes.sql`). `private.room_codes` speichert jeden je vergebenen Code und wird nie
geleert – ein Code kommt deshalb nie doppelt vor, auch nicht nach dem Löschen eines Raums. Server-Spiele
nutzen die bisherigen Generatorfunktionen (jetzt registerbasiert), Browser-Spiele (UNO, Memory, Turbo Rush)
holen den Code über `room_code_new`. Eingaben akzeptieren Buchstaben und Ziffern (Groß/klein egal).
UNO legt Räume per `insert` an (früher `upsert` – hätte bei Kollision einen fremden Raum überschrieben).

### Zeichnen & Raten

`games/draw/` (Client `game.js`, Zeichenfläche `board.js`, reine Logik `logic.js`, `style.css`),
Backend `supabase/schema/62_draw_guess.sql`.

- **Ablauf:** Private Räume (Code/Link, 2–20 Spieler) auf `game_rooms` mit `game='draw'`. Je Zug wählt
  der Zeichner aus Vorschlägen (10 s, sonst automatisch), alle anderen raten im Chat, danach 7 s
  Auflösung. Eine Runde = jeder Spieler zeichnet einmal. Neue Spieler treten nur in der Lobby
  (oder nach dem Endstand) bei; wer schon im Raum ist, kommt nach einem Abbruch jederzeit zurück.
- **Server-Autorität:** Wort und Vorschläge liegen nur in `private.draw_turns` (Zeichner liest sie über
  `draw_get_secret`). `draw_guess` normalisiert Antworten (`private.draw_norm`: Groß/klein, Umlaute,
  Leerzeichen/Bindestriche), akzeptiert Synonyme aus der Wortliste und meldet Tippfehler nur dem
  Ratenden („Fast richtig!“, Damerau-Abstand). Reihenfolge = Eingang unter Zeilensperre, doppelte
  Wertung verhindert der Primärschlüssel von `private.draw_guesses`. Zeitgesteuerte Übergänge
  (Auto-Wahl, Hinweise bei 50/75 %, Zeitablauf, Zeichner > 20 s ohne Lebenszeichen) erledigt
  `draw_sync`, das jeder Client alle 4 s und zu jeder Frist aufruft. Ein Trigger sperrt Draw-Räume
  für `game_room_set_state`/`game_room_join`.
- **Punkte:** Raten `round((100 + 400 × Restzeit/Zeichenzeit) × max(0,55; 1 − 0,06 × (Platz − 1)))`,
  Zeichner 50 je Treffer + 100, wenn alle aktiven Rater es haben. Gespiegelt in `logic.js`
  (`guessPoints`) und dort getestet.
- **Zeichnen in Echtzeit:** Der Zeichner schickt Strichsegmente (alle 45 ms) sofort per Realtime-Broadcast
  (Vorschau) und gesammelt über `draw_ops_add` in `public.draw_ops` (maßgeblich, Reconnect). Undo/Redo/
  Leeren/Fülleimer sind ebenfalls Ops; alle Clients rekonstruieren daraus dieselbe Zeichnung
  (feste interne Auflösung 1000 × 750).
- **Wortliste:** `supabase/seed/draw/words_de.mjs` (leicht/mittel/schwer, `Wort|Synonym`), gebaut und
  geprüft mit `npm run db:draw-words` → `supabase/seed/draw_words.sql` (Upsert, im Backend einspielen).
- **Tests:** `npm run test:draw-logic` (auch im CI-Check), `npm run test:draw-backend` (live, ca. 45 s),
  `npm run test:draw-ui` (Playwright, zwei Browser), SQL: `supabase/tests/draw_guess.sql`.

### Bilderpost

`games/stille-post/` (Client `game.js`, Zeichenfläche/Wiedergabe `canvas.js`, reine Logik `logic.js`, `style.css`),
Backend `supabase/schema/64_stille_post.sql` (Migration `supabase/migrations/20261109000000_stille_post.sql`).

- **Ablauf (Zustandsautomat `state.phase`):** `lobby → write → draw → describe → draw → … → reveal → [vote] → finished`.
  Private Räume (Code/Link, 3–20 Spieler) auf `game_rooms` mit `game='stille-post'`. Jeder schreibt einen
  Startsatz und startet damit seine eigene Geschichte; alle Geschichten laufen parallel.
- **Zuordnung (nur serverseitig):** `tel_start` mischt die aktiven Spieler zu `state.order` (N). Geschichte i
  gehört `order[i]`, in Schritt k bearbeitet sie `order[(i + k) mod N]`. Jede Phase ist eine Permutation,
  niemand ist zweimal hintereinander dran, bei höchstens N Schritten trägt jeder je Geschichte höchstens
  einmal bei. Schritte: Standard „Auto“ = N, manuell 2 … N−1.
- **Vertraulichkeit:** Inhalte liegen nur in `private.tel_entries` (Geschichte, Schritt, Autor + Name,
  Text/Bild, Status, Zeitstempel). `tel_get_task` liefert nur den eigenen Auftrag mit dem letzten gültigen
  Beitrag der eigenen Geschichte; `tel_get_story`/`tel_story_heads` erst ab der Auflösung und dort nur bis
  zum vom Host enthüllten Beitrag (`state.reveal.rv`). Nach „Fertig“ kann man mit „Doch noch ändern“
  (`tel_unsubmit`) weitermachen, solange der Schritt läuft, noch nicht alle fertig sind und mehr als 1,5 s übrig sind.
  Der Beitrag wird dann wieder zum Entwurf, Text bzw. Zeichnung bleiben erhalten.
- **Zeit, Ausfälle, Überspringen:** Clients speichern Entwürfe (Text nach 1,2 s Tipp-Pause, Zeichnung alle 5 s)
  und geben 0,9 s vor Ablauf automatisch ab. Sobald alle aktiven Spieler fertig sind, geht es sofort weiter,
  spätestens bei Ablauf (+2,5 s Kulanz). Mit Zeitlimit kann niemand – auch nicht der Host – die Zeit der
  anderen verkürzen; nur ohne Zeitlimit kann der Host eine Frist setzen (`tel_force`: alle anderen haben dann
  noch 30 s). Beim Phasenende wird ein Entwurf übernommen, sonst der Schritt
  übersprungen (`skipped`); ein fehlender Startsatz wird durch einen Zufallssatz ersetzt (`filler`).
  Zeichnen bekommt immer den letzten gültigen Satz, Beschreiben die letzte gültige Zeichnung (fehlt sie,
  wird der letzte Satz neu formuliert). Wer geht/offline ist, behält seinen Platz („freie Zuordnung“):
  seine Schritte werden übersprungen, keine Geschichte geht verloren, Rückkehr per Code jederzeit.
- **Auflösung:** Alle Clients folgen `state.reveal` (alle sehen dasselbe). Standard: läuft automatisch durch
  (serverseitig in `tel_sync`: Sätze 4,5 s, Zeichnungen 7 s, Geschichtsende +2,5 s) und endet von selbst.
  Einstellung „Präsentationsmodus“: Der Host blättert über `tel_reveal` nur weiter/zurück – keine weiteren
  Optionen. Danach (Abstimmung/Endstand) sieht sich jeder alle Geschichten selbst an und kann sie als PNG
  herunterladen. Zeichnungen werden als Malvorgang abgespielt.
  Optional (Standard aus): Abstimmung „Lustigste Geschichte“ (`tel_vote`, nicht die eigene, Ergebnis erst am Ende).
- **Zeichnen:** Oben der Satz, darunter die Zeichenfläche im Breitformat 16:10, darunter die Werkzeugleiste mit „Fertig“
  (PC und Tablet gleich, Tablet kleiner; Handy kompakt mit aufklappbaren Farben/Stärken; Handy quer: rechts). Apple Pencil: Sobald ein Stift benutzt wurde, malen Finger und Handballen 3 Minuten lang nicht mit. Liegt der Handballen schon auf, wird sein Strich verworfen, wenn der Stift aufsetzt. Ein Strich endet nur bei `pointerup`/`pointercancel`, nicht bei `lostpointercapture`, und das Zwischenspeichern unterbricht keinen laufenden Strich. Tippt man mit dem Stift auf ein Textfeld, wird Scribble unterdrückt und das Feld direkt fokussiert, damit die normale Tastatur erscheint. Zeichnungen sind Aktionslisten `{ops:[…]}` (Striche, Fülleimer, Leeren) mit fester Auflösung 1000 × 625;
  Undo/Redo lokal, gespeichert wird die sichtbare Liste (max. 450 KB, `logic.js → pack`).
- **Tests:** `npm run test:stille-post-logic`, `npm run test:stille-post-backend` (live, 3/8/20 Spieler mit
  gleichzeitigen Abgaben, Timer, Abbruch/Wiedereinstieg), `npm run test:stille-post-ui` (Playwright, drei Geräte,
  synchrone Auflösung), SQL: `supabase/tests/stille_post.sql`.

### Sudoku

`games/sudoku/` (Engine `engine.js` mit Seeds und Eindeutigkeitsprüfung, Spiel `game.js`, `style.css`).

- **Startmenü** wie bei den anderen Spielen über `games/shared/start-menu.js`, hier im Solo-Modus
  (`online: false`): Daily, Zufallsrätsel (Leicht bis Experte) und „Fortsetzen“.
- **Daily:** Seed aus dem Berliner Tag (`daily-YYYYMMDD`, Schwierigkeit Mittel), für alle dasselbe Rätsel.
  Mit Account meldet der Client die Zeit an `sudoku_daily_submit` (erste Zeit des Tages zählt, nur heute/gestern,
  mindestens 20 s). `sudoku_daily_friends` liefert die Zeiten der bestätigten Freunde und die eigene Zeit
  (Schema `supabase/schema/61_sudoku_daily.sql`, Test `supabase/tests/sudoku_daily.sql`). Die Zeit kommt vom Client
  und wird nicht gegen die Lösung geprüft.
- **Weiterspielen:** Zwei Speicherplätze (Daily, Zufall) in `localStorage` (`spioniroSudokuStateV2`). Wer
  die Seite verlässt, macht über das Menü genau dort weiter. Ein altes Daily verfällt am nächsten Tag.
- **Einstellungen** (oben rechts): Zum Menü, Von vorn beginnen, Rätsel aufgeben (je mit Bestätigung), Fehler markieren.
  Im Spiel gibt es kein „Neues Spiel“ mehr.

### Solitär

`games/solitaire/` ist ein Klondike-Spiel in Entwicklung für Maus, Touch und Tastatur.
**In Bearbeitung:** öffentliche, deaktivierte Kachel unter „Karten & Brett“.
Spielbarer Testzugang im internen Alpha-/Beta-Bereich `games/devarena/`,
mit `beta-guard.js` für Dev-/Support-Konten; keine öffentliche Sitemap-URL.
Eigene Kartenillustrationen und ein vorbereitetes SVG-Motiv für die spätere Hub-Kachel.
Es nutzt `cartoon.css`, `SpioniroUI` (Bestätigung, globale Ton-/Bewegungseinstellungen,
Kartensounds, Konfetti), Kontoanmeldung und Social-Navigation der Plattform.

- `engine.js`: DOM-freie Regeln, Fisher-Yates mit reproduzierbarem MINSTD-Seed,
  Draw 1/3, unbegrenzte Vorratsdurchläufe, komplette Folgen, Undo-Replay,
  priorisierte legale Tipps und vorab vollständig simulierter Auto-Finish-Plan.
- `game.js`: Pointer Capture für Maus/Touch ohne Scrollen beim Ziehen,
  Antippen/Enter, Hervorhebung legaler Ziele, FLIP-/Aufdeckanimationen,
  responsive Kartenabstände und native Dialoge mit Fokusführung.
- Punkte: +5 je freigelegter verdeckter Karte, +10 je aktuell auf einem Zielstapel
  liegender Karte, einmalig +500 beim Sieg. Zurücklegen zieht die 10 Punkte ab.
  Undo stellt Zustand und Punkte zurück; Tipps sind kostenlos.
- `store.js`: `solitaire:v1:<username|guest>`; vollständiges Ereignisprotokoll
  einschließlich Undo, Seed, Modus, aktive Zeit und Pause. Nach jedem Zug sofort
  lokal gespeichert, Wiederherstellung durch validiertes Replay. Beschädigte
  Spielstände und bei Konflikten ersetzte Verläufe werden lokal gesichert.
- `net.js`: bestehende PostgREST-/Kontoanbindung. Offizielle Partien erhalten ID
  und Seed vom Server. `solitaire_sync` überträgt nur neue Ereignisse; Sperren je
  Account verhindern paralleles Überschreiben, identische Wiederholungen sind
  idempotent. Offline-Züge derselben Partie werden später nachgeschickt.
  Unterschiedliche Verläufe öffnen einen Konfliktdialog; „Lokal behalten“ setzt
  die lokale Partie ohne Ranglistenwertung fort und bewahrt den Serverstand.
- `supabase/schema/68_solitaire.sql`: private SQL-Engine mit denselben Regeln,
  `solitaire_state/new/sync/leaderboard/stats`. RLS aktiv, Tabellen und interne
  Funktionen ohne Zugriff für `anon`/`authenticated`. Öffentliche RPCs prüfen
  mit `_social_require_account` Eigentümer und Code. Nur gewonnene, vollständig
  serverseitig nachgespielte Partien zählen; pro Modus getrennte Listen für
  Punkte, Zeit und Züge. Je Account steht der beste passende Sieg in der Liste.
- Zeit: pausiert in Dialogen, bei Hintergrundwechsel und expliziter Pause.
  Für Ranglisten wird mindestens die beobachtete Serverzeit und eine Untergrenze
  von 80 ms pro Ereignis berücksichtigt; die Gewinnzeit bleibt anschließend fest.
  Ein unbeobachtetes Intervall wird serverseitig auf 15 s begrenzt. Das verhindert
  frei erfundene Siege/Punktzahlen, ist aber kein Schutz gegen Bots oder vorberechnete
  Lösungen. Zufallsverteilungen werden nicht als garantiert lösbar bezeichnet.
- Persönliche Statistiken verbinden serverseitige und lokale Ergebnisse anhand
  der Partie-ID. Neue Offline-/Gastpartien zählen ausschließlich persönlich.
  Keine neuen Pakete und kein Build erforderlich. Assets sind im Service Worker
  enthalten, Routen in `netlify.toml`.
- Tests: `test:solitaire` (auch CI), `test:solitaire-sql` (JS/SQL mit Rollback),
  `test:solitaire-backend` (temporäre Konten, komplette echte Siegpartie, Rechte,
  Wiederholungen, Manipulation), `test:solitaire-ui` (sechs Layouts, echte Maus/Touch,
  Reload, Pause, Modi, Auto-Finish) und `test:solitaire-account-ui` (Desktop/iPad,
  Offline-Konflikt, Neustart). Alle Browserprüfungen laufen gegen Port 3000.
  Playwright-Geräteprofile ersetzen keine Prüfung auf physischer iPad-/iPhone-Hardware.

### Block Boom

`games/blockboom/` – Block-Puzzle 8 × 8 für eine Person, mit Account-Speicherstand, Statistik und
servervalidierten Bestenlisten. Backend `supabase/schema/65_blockboom.sql`
(Migration `supabase/migrations/20261110120000_blockboom.sql`).

- **Module:** `logic.js` (Regeln ohne DOM: Formen, Zufall, Platzierung, Linien, Punkte, Combo, Generierung,
  Game Over, Replay), `store.js` (Speicherformat, Abgleich lokal ↔ Server, Synchronisierung),
  `net.js` (RPCs per fetch, keepalive), `input.js` (Ziehen per Pointer Events, Antippen + Zielfeld,
  Tastatur), `fx.js` (WebAudio-Sounds, Vibration, Partikel), `leaderboard.js` (Bestenliste, Statistik),
  `game.js` (Darstellung, Animationen, Dialoge, Layout).
- **Bestenliste:** nicht dauerhaft sichtbar – nur über den Pokal oben und automatisch im Game-Over-Fenster.
  Zwei Ansichten: „Alle“ (Rekorde aller Spieler) und „Freunde“ (eigener Rekord + bestätigte Freunde),
  eigener Rang bleibt sichtbar, weitere Plätze per „Mehr laden“. Die RPC kann zusätzlich `week`/`month`,
  das wird im Spiel aktuell nicht angezeigt. Persönliche Werte stehen im Menü unter „Statistik“.
- **Regeln:** 1 Punkt je gesetztem Quadrat; n Linien gleichzeitig = 10 · n² Punkte × Combo-Stufe.
  Jede Löschung erhöht die Combo (×1 … ×8). Nach 3 Zügen ohne Löschung fällt sie auf 0 zurück.
  Leer geräumtes Feld: +300. Keine Drehung, keine Schwerkraft. Game Over, sobald kein Block der Hand passt.
- **Generierung:** 37 Formen (feste IDs), Gewichte je Größenklasse und Stufe (Punkte ≥ 1500/4000/8000/15000).
  Doppelte Formen werden einmal neu gezogen. In Stufe 0–1 müssen zwei Formen passen, sonst eine. Nach
  16 Versuchen ersetzt eine zufällige passende Form Platz 1, so ist jede neue Gruppe spielbar. Der Zufall
  ist MINSTD (48271, nur Ganzzahlen < 2^53) und läuft in JS und SQL identisch.
- **Fälschungsschutz:** Seed und ID der *nächsten* Partie vergibt der Server vorab
  (`blockboom_players.next_seed/next_game_id`), deshalb startet eine neue Partie sofort und auch offline.
  Der Client sendet nur Züge (`Slot·64 + Zeile·8 + Spalte`), keine Punkte. `private.blockboom_run`
  rechnet sie nach. Nur so entstandene Punktzahlen zählen für Rekord und Bestenlisten. Tabellen haben RLS
  ohne Direktzugriff. Ersetzen per Konfliktauflösung (`p_force`) ist auf 10 pro Tag begrenzt und für
  beendete Partien gesperrt.
- **Speichern:** Nach jedem Zug wird lokal gespeichert (`localStorage` `blockboom:save:v1:<user|guest>`,
  Format `fmt: 1`, vollständige Zugliste + Zustands-Snapshot). Danach folgt im Hintergrund
  `blockboom_sync(base, moves)`. Die Version ist die Zuganzahl. Bereits bekannte Züge sind idempotent,
  parallele Anfragen werden per Zeilensperre serialisiert. Beim Verlassen der Seite wird mit
  `keepalive` gesendet. Offline gespielte Züge werden später nachgeschickt. Weicht der Serverstand ab
  (zweites Gerät), entscheidet `store.reconcile`: übernehmen, wenn lokal nichts verloren geht, sonst
  Konfliktdialog mit beiden Ständen.
- **Gäste/Offline:** Ohne Account läuft alles lokal (nicht gewertet). Eine offline ohne vorab geholten
  Seed gestartete Partie ist als „nicht gewertet“ markiert.
- **Tests:** `npm run test:blockboom-logic` (auch im CI-Check), `npm run test:blockboom-sql` (JS ↔ SQL,
  Transaktion mit Rollback, psql über `BLOCKBOOM_PSQL`), `npm run test:blockboom-backend` (live, legt
  Test-Accounts an und löscht sie), `npm run test:blockboom-ui` (Playwright gegen Port 3100: Touch,
  Maus, Tastatur, Layouts, Reload, zwei Geräte, Konflikt).
- **Ziehsteuerung:** dokumentweite Pointer-Capture-Listener als Fallback bei
  fehlgeschlagenem `setPointerCapture`, gemeinsamer Cleanup für Pointer/Frame/
  Abschluss-Timer und Rücksetzen beim Dialog-/Partiewechsel. Regression:
  `npm run test:blockboom-input`; Details: [Freeze-Diagnose](docs/blockboom-freeze-diagnose.md).
- **Bekannte Grenzen:** Weil die Blockfolge offline berechenbar sein muss, kennt der Client sie im Voraus.
  Bots oder Vorausrechnen lassen sich nicht verhindern, gefälschte Punktzahlen schon. `account_save`
  erlaubt Clients weiterhin, beliebige Werte in `accounts.highscores` zu schreiben. Das betrifft nur die
  Profilanzeige, nicht die Block-Boom-Bestenlisten. Vibration gibt es in iOS-Browsern nicht.

### Schach gegen Bots

`games/chess/` (Regeln `engine.js`, Bots `bots.js`, Such-Engine `bot-engine.js`, Worker `bot-worker.js`, Oberfläche `game.js`/`index.html`).

- **Bedienung:** Startmenü → „Gegen Bot spielen“ → Dialog mit acht Bots (Gesicht, Name, ungefähre Spielstärke, Kurzbeschreibung), Farbe Weiß/Schwarz/Zufall,
  „Partie starten“. Bot-Partien laufen ohne Uhr, mit Revanche; besiegte Bots werden mit „✓ besiegt“ markiert (`localStorage` `chessBotWins`).
- **Die acht Bots (Rating = Schätzung wie bei den Bots auf chess.com):** Würfel-Willi 0 (reiner Zufall) · Schlafmütze Sven 200 · Mia Murmel 500 · Opa Otto 800 ·
  Lena Läufer 1100 · Kapitän Kurt 1400 · Professorin Paula 1700 · Rex der Roboter 2000.
- **Engine:** Eigener 0x88-Suchkern (Negamax, Alpha-Beta, Iterative Deepening, Quiescence, Zobrist-Transpositionstabelle, MVV-LVA/Killer/History, Null-Move, LMR),
  Bewertung aus Material, Feld-Tabellen (Mittel-/Endspiel), Läuferpaar, Bauernstruktur, Freibauern, offene Linien. Rechnet im Web Worker (Fallback: Hauptthread).
  Die Regel-Engine `engine.js` bleibt für das Spiel zuständig; der Bot-Kern ist unabhängig und wird per Perft und Zuglisten-Abgleich gegen sie abgesichert.
- **Stärke einstellen:** Tiefe, Knotenlimit, Bewertungs-Rauschen (`noise`), Anteil Zufallszüge (`pRandom`), Quiescence an/aus, Material-only-Bewertung.
  Die Stufen 1100–2000 unterscheiden sich vor allem durch die Suchtiefe (3/3/4/5), darunter wirken Rauschen und Zufallszüge. Das Rauschen wirkt zwischen
  etwa 15 und 25 sehr steil, deshalb nur in kleinen Schritten ändern und danach neu eichen.
- **Eichen:** `npm run calibrate:chess-bots` lässt alle Bots gegeneinander spielen (parallel, nur Knoten-/Tiefenlimit, Eröffnungszüge zufällig, unfertige Partien
  nach Material gewertet) und gibt eine Elo-Kette entlang der Nachbar-Paarungen aus. Letzte Messung (Rex = 2000): Paula 1764, Kurt 1466, Lena 1289, Otto 891,
  Mia 723, Sven 573, Willi 347. Die Abstände sind oben ca. 200–350 Elo, unten enger. **Die Zuordnung zu chess.com-Zahlen ist nicht gemessen**, nur die
  Reihenfolge und die Abstände der Bots untereinander. Auf langsamen Geräten begrenzt `timeMs` die Suche, dann spielen Paula und Rex etwas schwächer.
- **Tests:** `npm run test:chess-bot-engine` (auch im CI-Check), `npm run test:chess-bots-ui` (Playwright: Dialog, Partie als Weiß/Schwarz, Matt-Ende, Revanche, Handy/iPad).

### Suika

`games/suika/` (Spiel `game.js` mit eigener Physik, Bestenliste `leaderboard.js`, Oberfläche und Dialoge in `index.html`).

- **Rekorde:** Account-Rekorde liegen in `accounts.highscores->>'suika'`. Eingetragen wird über `account_save` (behält serverseitig den
  höheren Wert). Am Spielende trägt das Spiel angemeldete Spieler automatisch ein. Die frühere RPC `suika_account_score_submit`
  existiert im Backend nicht und wird nicht mehr benutzt.
- **Bestenliste:** Pokal-Dialog und Game-Over-Fenster zeigen dieselbe Komponente mit den Reitern „Alle“ (`account_highscores_top`) und
  „Freunde“ (`suika_friends_top`, `supabase/schema/66_suika_friends.sql`). Platz 1–3 sind farbige Medaillen, die eigene Zeile ist markiert.
  Block Boom nutzt dasselbe Zeilen-Design.
- **Oberfläche:** Kopfzeile wie bei Block Boom (Zurück-Knopf, Logo + „Suika“, runde Knöpfe für Bestenliste/Account/Einstellungen), darunter Rekord · Punkte · nächste Frucht, Glas in Maximalgröße ohne Scrollen, Animationen für
  Punkte, Verschmelzen, Combos, große Früchte, Rekord und Game Over (respektiert „Animationen reduzieren“).
- **Menü:** Das Zahnrad öffnet ein Menü wie bei Block Boom: Fortsetzen · Neues Spiel (mit Bestätigung) · Bestenliste, darunter Pillen mit Schalter für
  Sound, Vibration, Weniger Animationen (und „67-Früchte“, falls freigeschaltet; schreiben die globalen Einstellungen von `SpioniroUI`), „So geht's“ zum
  Ausklappen und der Weg zur Spieleübersicht. Solange Menü oder Bestenliste offen sind, ist das Spiel pausiert (`SuikaGame.setPaused`). Ab 700 px Breite steht
  der Titel „Suika“ exakt mittig über dem Glas (3-Spalten-Kopfzeile); auf dem Handy ist neben vier Knöpfen kein Platz dafür.
- **Früchte:** Die zehn SVGs in `games/suika/assets/` entstehen per `node scripts/build-suika-fruits.mjs` im Cartoon-Stil (flache Farben,
  Cel-Schatten, Glanzpunkt, Tinten-Kontur an den Blättern, einheitliches Gesicht; keine Stiele – die Blätter sitzen direkt oben, nur die Erdbeere hat
  einen winzigen Mini-Stiel). Die Geometrie (ViewBox, Körperradius, Mittelpunkt)
  muss zu `FRUITS` in `game.js` passen; die Körper-Kontur zeichnet `game.js` mit konstanter Pixelbreite. Größen, Hitboxen und Punkte
  sind unverändert.
- **Effekte (nur Darstellung, Physik und Punkte bleiben):** Aufprall-Quetschen und Staub, Streckung beim Abwurf, federndes Auftauchen der
  nächsten Frucht (schaukelt mit der Hand), Aufploppen neuer Früchte, Druckwellen, Aufleuchten, Partikel (Punkte/Quadrate/Sterne) je nach
  Fruchtstufe, Banner „Neue Frucht!“ beim ersten Erreichen einer Stufe (mit Puls im „Nächste“-Rad), Combo-Banner, Zoom/Wackeln/Blitz bei großen
  Früchten, Gefahr-Rand am Glas, eigene Töne (Tonhöhe steigt mit Stufe und Combo). Bei Kokosnuss und Wassermelone pausiert die Physik
  kurz (80/150 ms Hitstop). „Animationen reduzieren“ schaltet alle Bewegungseffekte ab.
- **Tests:** `npm run test:suika-leaderboard` (live), `node scripts/test-suika-67.mjs <URL>` (Browser).

## Aufgaben und Entscheidungen

Neue Aufgaben werden als GitHub-Issues oder als Markdown im Repository geführt.
Architekturentscheidungen gehören in diese Datei oder in ein verlinktes Dokument
im Repository. Änderungen an Spielen und Assets müssen ihre bestehenden
Scriptpfade, den Service-Worker-Precache und gegebenenfalls das Routing erhalten.
Keine privaten Schlüssel einchecken; die lokale Laufzeitkonfiguration `env.js`
bleibt ignoriert.

Die Berichte [CODE_AUDIT.md](CODE_AUDIT.md),
[PROJECT_HEALTH_REPORT.md](PROJECT_HEALTH_REPORT.md),
[PROJECT_MASTER_REPORT.md](PROJECT_MASTER_REPORT.md) und
[CLEANUP_PLAN.md](CLEANUP_PLAN.md) bewahren die früheren Befunde und Aufgaben.
Ihre Statusangaben stammen vom jeweils angegebenen Berichtsdatum und sind keine
aktuellen Testergebnisse.

## Prüfungen

- `npm run ci:check`: Pflichtdateien, JSON und JavaScript-Syntax.
- `npm run security:check`: öffentliche Konfiguration und getrackte Texte.
- `npm run db:check`: Konsistenz des generierten SQL-Setups.
- Spielbezogene Browserprüfungen stehen als `test:*`-Skripte in `package.json`.
  Eine lokale Test-URL kann als Argument übergeben werden.

Die Untersuchung und Bereinigung der früheren Dokumentationskopplung ist in
[OBSIDIAN_ENTKOPPLUNG.md](OBSIDIAN_ENTKOPPLUNG.md) dokumentiert.
