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

### Einheitlicher Seitenrahmen und Einstellungen

`page-chrome.js` und `page-chrome.css` werden über `cartoon.js` auf jeder Seite außer dem Hub
geladen. Sie setzen den Zurück-Knopf fest in die linke obere Fensterecke und Freundesliste +
Einstellungen fest in die rechte obere Ecke – unabhängig von der Breite des Spielbereichs.
Die vorhandenen Knöpfe der Spiele werden dazu verschoben (ihre Klick-Logik bleibt), an der alten
Stelle bleibt ein Platzhalter. Blendet ein Spiel seine Kopfzeile aus (z. B. während einer Runde),
verschwinden auch die festen Knöpfe. Zurück- und Einstellungsknöpfe zeigen einheitlich nur ein
Symbol (Beschriftung über `aria-label`). `social.js` dockt den Freunde-Knopf links neben die
Einstellungen. Seiten ohne eigenen Einstellungsknopf bekommen einen, der im gemeinsamen
Einstellungsfenster (`account-ui.js`, `#saSettings`) den Tab **Spiel** öffnet: Spielregeln der
Seite (Element mit `data-sp-rules` oder `SpioniroChrome.setRules()`) sowie Ton, Vibration und
Animationen. Spielregeln und ausführliche Erklärungen gehören dorthin bzw. in die
spieleigenen Einstellungen, nicht in Startmenü oder Lobby. Die durchgehende Kopfleiste (Hintergrund, Linie, Schatten – bei Spielen mit `.c-bar` aus
`cartoon.js` auch das `::before`) ist auf Spielseiten entfernt; es bleiben nur Titel und die festen
Knöpfe. Die sichtbare **Startkarte** (`.sm-card`, bei Turbo Rush und UNO die Karte um „Lobby erstellen“)
wird vertikal im Fenster zentriert (CSS `translate`, sofort beim Einfügen, damit nichts nachträglich
springt). Der Platzhalter reserviert die Breite der später nachgeladenen Freunde-Schaltfläche von Anfang an
(sonst verschiebt sich die Kopfzeile nach dem Laden). Passt die Startkarte ins Fenster, sperrt der Rahmen
das Scrollen (`html.sp-start-fit`), damit nichts wackelt oder wegscrollt; sobald die Karte verschwindet, ist
Scrollen wieder frei. Geschrieben wird nur bei geändertem Wert (sonst Rückkopplung mit dem Beobachter und
Zittern). Knöpfe, die sich beim Hover heben, zittern am Unterrand (Zeiger liegt plötzlich nicht mehr darauf): Start-,
Rahmen- und Freunde-Knöpfe haben dafür eine mitwandernde Trefferfläche (`::before`), `page-chrome.js` ergänzt sie
zur Laufzeit für Casino-/Symbol-Knöpfe und Wordle-Tasten (nicht breiter – die Zusatzfläche vergrößert den
scrollbaren Bereich). Spielnamen oben werden bei Platzmangel bis auf 70 % verkleinert statt abgeschnitten
oder überdeckt; auf Handys ≤ 400 px zeigt die Freunde-Schaltfläche nur das Symbol. Abschalten pro Seite:
`<html data-sp-chrome="off">`. Das gemeinsame Startmenü (`games/shared/start-menu.js`) kennt
dafür `noLocal: true` (nur „Raum erstellen“ + Code).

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
Spieleinstellungen im Tab Spiel. Es gibt keine Änderung der nativen Tastatur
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

Schiffe versenken (`games/battleships/`) liegt im **Beta-Bereich** (Hub-Kachel `gate: true`, `beta-guard.js` mit
verifizierten/Support/Dev-Konten, DevArena-Karte, `noindex`). Design nativ (`data-c-native`, `game-shell.css`, `style.css`).
Startmenü: Lobby erstellen · Gegen Computer · Code. „Gegen Computer“ öffnet die Einrichtung (`#localSetup`,
`games/shared/mp-lobby.js` solo) mit dem Schalter **Items**; online die Standard-Lobby (`#lobby`, mp-lobby: Raumcode, Spieler,
Einladen, Einstellungen rechts) – nur der Host schaltet Items und startet (`battleships_start` → Phase `placing`, beide stellen
gleichzeitig auf). Gegen den Computer gibt es keine Leiste mit Code/„Gegner: Computer“. **Items online** (Migration
`20261129150000_battleships_items.sql`, rein ergänzend, **auf dem Pi eingespielt am 29.11.2026** (Backup `~/backups/spioniro-vor-battleships-items-20261129.dump`)):
`battleships_configure` (Host, Lobby), `battleships_sonar` (zählt serverseitig gegen die geheime Flotte, 2 Punkte, kein Zug;
Punkte = versenkte Schiffe − `spent`). Regeln stehen per `[data-sp-rules]` in Einstellungen → Spiel. Tests: `test:battleships-ui`,
`test:battleships-sql` (PGlite), `test:battleships-online` (echter Server, braucht die Migration).

Bei Schiffe versenken beschreibt `games/battleships/net.js` das öffentliche
Raumformat und den Umgang mit geheimen Schiffsdaten. Die Auswertung erfolgt
serverseitig; der Client erhält die gegnerischen Schiffe erst bei der Auflösung.
Schach und Schiffe versenken speichern jeweils einen Raum als Datenbankzeile.

Mehrspieler-Stabilität (26.11.2026): Ursachenanalyse, Synchronisationsarchitektur (Fortschritt mit Sequenznummer
und Bestätigung, Host-Epoche, Wiederverbindung), Prüfung aller Online-Spiele, Diagnose-Protokoll
(`games/shared/mp-debug.js`) und Tests: [MULTIPLAYER_STABILITY_REPORT.md](MULTIPLAYER_STABILITY_REPORT.md).

## Datenbankschema

Die SQL-Quelldateien liegen in `supabase/schema/`. Das vollständige Setup
`supabase/SETUP_COMPLETE.sql` wird daraus mit `npm run db:build` erzeugt.
`npm run db:check` prüft die Übereinstimmung. Hinweise stehen in der
[Schema-Dokumentation](supabase/schema/README.md).

### Serverlast und Aufräumen (Stand 2026-11-20)

- **Anlass:** Am 20.11.2026 gab es ~850 Fehler 500 (`statement timeout`, `anon` = 3 s) und ~540 Fehler 504 sowie
  `PGRST003` (Pool voll) bei bis zu ~1.100 Anfragen pro Minute. Pi, Internet und Tunnel waren gesund; die Datenbank war
  winzig (32 MB). Ursache: viele Abfragen pro Tab (Social-Refresh, Einladungen, Spiel-Sync) und `*_sync` mit `FOR UPDATE` auf die
  Raumzeile, sodass sich alle Spieler eines Raums hintereinander anstellten.
- **Sync ohne Warteschlange:** `private.room_sync_try` (Schema `81_sync_und_aufraeumen.sql`, Migration
  `20261120120000_sync_und_aufraeumen.sql`, auf dem Pi eingespielt am 20.11.2026, Backup `~/backups/spioniro-sync-entlasten-20261120.dump`)
  prüft ohne Sperre, schreibt `last_seen` höchstens alle 8 s und nimmt die Raumzeile mit `FOR UPDATE SKIP LOCKED`; ist sie belegt,
  schaltet dieser Aufruf nichts fort. `draw_sync`, `tel_sync` und `geo_room_sync` nutzen das, die Spiellogik ist unverändert.
  Clients werten `last_seen` mit 35 s Schwelle aus.
- **PostgREST-Pool:** `PGRST_DB_POOL: 25` (vorher 10) in `~/supabase-project/docker-compose.yml` auf dem Pi (Sicherung
  `~/backups/docker-compose.yml.vor-pool-20261120`).
- **Lobby-Prüfung:** `private.social_lobby_exists(game, lobby)` – „Laufendes Spiel gefunden“, Einladung annehmen und
  „Freund beitreten“ gehen nur noch, wenn der Raum existiert (unbekannte Spiele gelten als vorhanden).
- **Aufräumen:** `private.housekeeping()` löscht Räume, die 6 h weder geschrieben noch von einem Mitglied gesehen wurden, beendet
  Sitzungen ohne Lebenszeichen (10 Min.) und ruft die alten Cleanup-Funktionen. Es gibt kein `pg_cron`; auf dem Pi läuft ein
  Cron-Eintrag (alle 10 Min., Kommentar `spioniro-housekeeping`, Log `~/backups/spioniro-housekeeping.log`).
- **Frontend:** `social.js` fragt Freunde/Benachrichtigungen nur noch alle 30 s und nur bei sichtbarem Tab ab, Einladungen alle
  10 s; „Verlassen“ wird bei einem Fehler einmal wiederholt.
- **Offen:** Der Pi hat wenig Reserve (6,4 von 8 GB RAM, zram-Swap voll, Desktop-Sitzung mit abstürzendem VNC-Dienst, Nextcloud-AIO-Master
  im Neustart-Schleifen wegen Docker-DNS). Das sind fremde Stacks und wurden nicht angefasst.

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
- **Pools:** `normal` für „Gegeneinander“, `daily` exklusiv für Daily (Stand 15.11.2026:
  1.025 Fragen, davon 899 normal und 126 Daily, in 15 Themenbereichen). Die Erweiterung vom
  November 2026 liegt in den Dateien `*-2.mjs` (IDs `fq-XX51` ff.). Ein Trigger verhindert,
  dass verplante Daily-Fragen in den normalen Pool wandern.
- **Quellenangaben:** Recherchierte Ausgangswerte tragen „✓“ mit Quelle und Stichtag
  (z. B. Destatis-Bevölkerung Ende 2024, KBA-Pkw-Bestand 1.1.2025, BLE-Eierverbrauch 2024,
  Fraport 2024, Bundeswaldinventur 2022). Alle übrigen Werte sind als Schätzannahmen bzw.
  „Orientierungswert (nicht gesondert geprüft)“ gekennzeichnet; erfundene Quellen gibt es nicht.
- **Keine kurzfristigen Wiederholungen:** Innerhalb eines Raums kommt keine Frage doppelt.
  Zusätzlich merkt `private.estimation_seen` je Spieler, welche Fragen er in den letzten
  60 Tagen gesehen hat; `estimation_room_advance` wählt bevorzugt Fragen, die kein Mitglied
  kürzlich hatte, und wechselt das Thema gegenüber der Vorrunde (Migration
  `20261115231000_estimation_no_repeats.sql`).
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
- **Wortliste:** `supabase/seed/draw/words_de.mjs` + `words_extra_de.mjs` + `words_more_de.mjs`
  (leicht/mittel/schwer, `Wort|Synonym`), gebaut und geprüft mit `npm run db:draw-words` →
  `supabase/seed/draw_words.sql` (Upsert, nicht mehr gelistete Begriffe werden deaktiviert).
  Stand 15.11.2026: 3.468 Begriffe (leicht 1.297, mittel 1.389, schwer 782). Bei der Überarbeitung
  wurden 563 kaum zeichen- oder ratbare Einträge entfernt (seltene Arten wie Genette oder Saiga,
  Hunderassen-Spezialnamen, Formbegriffe wie Kegelstumpf, Papierkram wie Quittung) und gut
  zeichenbare Themen ergänzt (Tätigkeiten, Orte, Berufe, Feste, Küche, Sport, Redewendungen).
- **Keine Wiederholungen je Raum:** Auch nicht gewählte Vorschläge aus der Wortliste gelten als
  verbraucht (`private.draw_used`), und die Sperre bleibt über „Neues Spiel“ im selben Raum erhalten
  (Migration `20261115230000_draw_no_repeats.sql`). Eigene Wörter bleiben bis zum Zeichnen im Topf.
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

### Hub: Daily-Karten

Beim Anheben (`.daily:hover`) wachsen `margin-top` und `padding-top` gleichzeitig um 3 px; der dickere obere Rand ist ein
Innenschatten. Rahmenbreiten werden nicht animiert (sie rasten auf ganze Pixel ein, Abstände nicht – der Text sprang).
Das Sekunden-Zählwerk `#dailyCountdown` hat eine feste Mindestbreite (sonst ändert sich die Breite jede Sekunde).

### GeoGuessr: für alle offen (Stand 2026-11-17)

GeoGuessr war bis 16.11.2026 nur für Konten mit Rolle `verified`, `support` oder `dev` sichtbar. Seit 17.11.2026 ist es für alle
offen: kein `gate` mehr im `GAMES`-Eintrag (Status `new`), Daily-Karte `#geoDailies` immer sichtbar, kein `beta-guard.js` mehr in
`games/geo/index.html`, Eintrag in `sitemap.xml`. Die generische `gate`-Logik im Hub (`gateSync`) bleibt für künftige Beta-Spiele.

### Abzeichen: Verifiziert nur im Profil (Stand 2026-11-17)

Das grüne Verifiziert-Häkchen erscheint nur noch im Profil (`social.js`, Profilansicht) und im eigenen Konto bzw. in der
Konto-Verwaltung (`SpioniroAccount.badgeHtml`). Überall sonst (Bestenlisten, Lobbys, Freundesliste, Mitteilungen) blendet
`player-identity.js` es aus – außer bei Support- und Admin-Konten, die es weiter überall tragen (Admins zusätzlich „ADMIN“;
bis 03.12.2026 „DEV“. Der Rollenschlüssel bleibt `dev`, die Markierung `developer`).
Dafür gibt es in `user_badges` die unsichtbare Markierung `support` (`supabase/schema/79_support_badge.sql`, Migration
`supabase/migrations/20261117130000_support_badge.sql`, auf dem Pi eingespielt am 17.11.2026). API:
`SpioniroPlayerIdentity.badgesHtml(input, { profile: true })` bzw. `render(user, { profile: true })` für die volle Anzeige.

### Geo-Suche (Alpha, Stand 2026-11-22)

`games/geo/search/` – eigener GeoGuessr-Modus, nur im Alpha-Bereich (DevArena, `beta-guard.js` → Rolle `dev`/`support`).
Man sucht Begriffe („Gelbes Auto“, „Rollstuhlfahrer“ …) in Street View: Ort auf der großen Karte antippen (blaue
Abdeckungslinien über `map.setCoverage`), in der Straßenansicht **Capture** → Gesuchtes mit dem Finger einkreisen →
Begriff wählen → **Fertig**. Begriffs-Pool in `terms.js` (145 Begriffe, Stufen 1–3) plus eigene Begriffe.

- **Fund statt Screenshot:** Das Panorama darf weder ausgelesen noch gespeichert werden (Canvas gesperrt, Google-Bedingungen).
  Gespeichert werden Panorama-ID, Blick (`h`/`p`/`z`), Seitenverhältnis `ar` und der Kreis als normierte Punkte. Die
  Fund-Ansicht öffnet das Panorama gesperrt im selben Seitenverhältnis, dadurch sitzt der Kreis exakt. Dafür hat `provider.js`
  `panorama.view()`, `show({pov, zoom})`, `map.setCoverage/setMarks/focus` bekommen (abwärtskompatibel).
- **Solo:** komplett lokal, am Ende ehrliche Selbstkontrolle. Bestätigte Funde → „Meine Funde“ (localStorage, max. 60).
- **Duo:** Supabase Realtime **ohne Tabellen** (Kanal `geosearch:<5-stelliger Code>`, Broadcast + Presence). Der Host hält
  den Spielstand und sendet ihn (`state`, plus Herzschlag alle 2,5 s), der Gast schickt Absichten (`msg`) und wiederholt sie bis
  zur Bestätigung. Abstimmung: beide „Passt“ = 1, uneinig = ½, beide „Passt nicht“ = 0. Gleichstand: früherer letzter Fund.
  Für den Live-Gang ist eine serverseitige Variante (RPCs) nötig: Der Gast kann den Spielstand derzeit nicht prüfen.
- Test: `npm run test:geo-search-ui` (Mock-Anbieter; Duo-Teil braucht Realtime, sonst übersprungen;
  `PW_CHANNEL=chrome` nutzt das installierte Chrome).

### Feedback (Stand 2026-11-23)

Oben links auf der Startseite (`#hubFeedbackBtn` in `index.html`, Logik `feedback.js`) kann jeder aufschreiben, was besser werden
soll oder was noch einen Fehler hat (Art: Idee/Fehler/Sonstiges, bis 1000 Zeichen). **Anonym ist der Standard:** `feedback_submit`
speichert ohne Konto und ohne Namen; nur mit eingeschaltetem „Meinen Namen mitsenden“ (und Anmeldung) kommen Anzeigename und
Konto-ID in den Eintrag. Die Spam-Bremse (5 pro Stunde je Gerät, 20 pro Minute gesamt) nutzt einen zufälligen Geräteschlüssel
(`localStorage sp-feedback-client`), von dem der Server nur einen Hash in `private.feedback_rate` hält – ohne Bezug zum Eintrag,
Löschung nach einem Tag. Lesen/Verwalten dürfen nur Developer-Konten: im Hub-Fenster (Reiter „Eingegangen“, Zahl neuer Nachrichten
am Knopf; RPCs `feedback_list/_set_status/_delete` mit Benutzername + Code) und in der Admin-Konsole (Tab „Feedback“,
`admin_console_feedback_*` mit Admin-Sitzung). Backend: `supabase/schema/83_feedback.sql`, Migration
`supabase/migrations/20261123120000_feedback.sql` (auf dem Raspberry Pi eingespielt am 23.11.2026 über `ssh claude-pcnico 'docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < supabase/migrations/20261123120000_feedback.sql`;
Absenden, Fehlerfälle und Admin-Schutz gegen die echte Datenbank geprüft, Testeintrag wieder gelöscht). Tests: `npm run test:feedback-ui` (Browser, Server nachgebaut),
`npm run test:feedback-sql` (PGlite: `npm i --no-save @electric-sql/pglite`). Datenschutzerklärung: Abschnitt „Feedback“.

### Admin-Konsole v2 (Stand 2026-11-29)

Server `supabase/schema/89_admin_konsole.sql` (Migration `20261129130000_admin_konsole.sql`), Oberfläche `admin/` und
Schnellansicht in `account-ui.js`. Gemeinsames Darstellungsmodul `admin/activity.js` (`window.SpioniroAdminActivity`).

- **Aktivität wie bei GitHub:** Tages-Raster der letzten 12 Monate (je Person und gesamt mit Spielerzahl) und Karte
  Wochentag × Uhrzeit (gesamt als „Ø gleichzeitig online“). Grundlage: Online-Sekunden je Konto, Tag und Stunde aus dem
  Heartbeat (Lücken bis 5 Minuten zählen als online). Die alte Phasenliste steht nur noch eingeklappt.
- **Accounts:** „Ansehen“ öffnet ein Fenster statt eines Bereichs oben auf der Seite; darin Aktivität, Rolle, Sperren und
  **Account löschen** (Benutzername eintippen, keine Dev-Konten, Eintrag im Protokoll).
- **Lobbys (ein Tab für alle Spiele):** Trigger auf allen Raum-Tabellen schreiben den Stand (ohne Tokens/Geheimnisse) und
  die Mitglieder ins Archiv (30 Tage). Liste mit offenen Lobbys je Spiel, Archiv-Umschalter, Fenster mit Seed, Spielern,
  Einstellungen und komplettem JSON-Stand. Minigolf (kein Server-Raum) meldet Runden über `minigolf_round_start`
  (nur angemeldete Spieler). Der Tab „Gefahrene Strecken“ ist entfallen; die Kachel zeigt die offenen Lobbys.
- **Secret-Codes:** Vorschau, wie der Spieler die Belohnung sieht. Neue Vorlagen „Minigolf: eigener Ball“ (Farben, Muster,
  optional Bild als Aufdruck, drehende 3D-Vorschau mit dem echten Ball-Code) und „Eigenes Profilbild“ (rund zugeschnitten).
  Bilder liegen in `private.reward_images` und sind über `reward_images_get` für alle abrufbar (Mitspieler sehen Ball und Bild).
  Minigolf: eigene Bälle haben den Schlüssel `x:<id>` statt einer Listennummer; die Definition reist in Präsenz und Match mit.
  Profilbild: „Profilbild ändern“ → „Deine Belohnungen“ (`account_reward_avatar_use` kopiert das Bild ins eigene Profilbild).

### Levelsystem: XP, Streaks, Belohnungen (Stand 2026-11-28)

Spielübergreifend, Server `supabase/schema/88_progression.sql` (Migration `20261128200000_levelsystem.sql`), Browser `progress.js`
(`window.SpioniroProgress`, von `account-ui.js`/`social.js` nachgeladen, in Minigolf, Billard und One in a Million direkt eingebunden).

- **XP nur serverseitig:** Trigger auf den Daily-Ergebnissen (Schätzfragen nach Frage 3, Wordle, Sudoku, GeoGuessr-Daily,
  One-in-a-Million-Daily) geben 40 XP je Spiel und Tag, auch am Wochenende. Neue persönliche Bestleistung auf einer
  öffentlichen, nachgerechneten Bestenliste (`private.prog_boards`: Block Boom, 2048; Solitär/Rush/Minesweeper vorbereitet,
  aber aus) gibt 25 XP, höchstens einmal je Liste und Tag; Konten mit Bestenlisten-Bann bekommen keine. Doppelte Vergabe
  verhindert der Primärschlüssel von `private.prog_events` (Konto, Art, Bezug). Level L → L+1 kostet 100 + 25·(L−1) XP.
- **Streak:** zählt Werktage (Mo–Fr, Europe/Berlin, Feiertage = Werktage) mit mindestens einer Daily. Sie reißt, wenn seit
  der letzten Werktags-Daily mehr als 48 Stunden Werktagszeit vergangen sind; Samstag/Sonntag zählen nicht mit.
- **Belohnungen** (`private.prog_rewards`, freigeschaltet bleibt freigeschaltet): Minigolf-Bälle (die acht einfarbigen hat
  jeder; weitere über Online-Runden 1–100 und Level 2–20, gesperrte werden nirgends angezeigt), Ballspuren (Level 5/15/30),
  Billard-Queues (10/25/50 regulär beendete Online-Partien, ≥ 8 Stöße, nicht durch Verlassen), Profilrahmen (beste Streak
  5/20/50, One-in-a-Million-Partien 10/25/50).
- **Einstellungen → Profil:** Kachel „Level & Belohnungen“ (gleiche Kachelform wie die übrigen Schalter) mit Level und
  fehlenden XP; „Ansehen“ öffnet das Battle-Pass-Fenster (`SpioniroProgress.openPass`): Missionen Level, Streak, Minigolf,
  Billard, One in a Million, je Mission alle Belohnungen der Reihe nach mit Fortschritt, Ausrüsten/Abnehmen über
  `progress_equip` (nur Queues und Rahmen). Ballspuren wählt man seit 05.12.2026 (v370) allein im Minigolf: Stift unten
  rechts am Ball in Solo-Einrichtung und Lobby; die getragene Spur läuft dort in der Anzeige mit
  (`games/minigolf/js/ballstage.js`, Canvas 2D mit den Werten aus `render/balls.js`; Standbild bei „weniger Bewegung“). Den Katalog liefert `progress_me` (`catalog`, Migration `20261128210000_levelsystem_katalog.sql`);
  gesperrte Bälle kommen ohne Namen und erscheinen als „Überraschungsball“. Profilrahmen wählt man am Profilbild im
  Profilkopf (blauer Stift unten links, `data-sa-frame`, `SpioniroProgress.toggleFramePicker`): klappt darunter alle
  freigeschalteten Rahmen und „Kein Rahmen“ auf (`progress_equip` mit Platz `frame`). Der Rahmen liegt um
  `.profile-ava-wrap`, weil `.profile-ava` mit `overflow:hidden` alles außerhalb abschneidet (mit Rahmen wippt das Bild
  nicht). Neu freigeschaltete Rahmen trägt man automatisch, solange man nie gewählt hat; „Kein Rahmen“ speichert
  `equipped.frame = ''` und zählt als Wahl (Migration `20261129120000_levelsystem_rahmen_automatisch.sql` inkl. Nachtrag).
- **Minigolf-Runden** meldet jedes Konto selbst (`minigolf_round_start` bei Bahn 1, `minigolf_round_finish` nach dem
  Ergebnis, nur wenn alle Bahnen gespielt und keine verlassen). Gezählt wird nur mit ≥ 2 Konten in derselben Runde,
  ≥ 15 s je Bahn und höchstens 30 Runden am Tag – der Server rechnet die Schläge nicht nach.
- **Anzeige:** Level/Streak rechts neben Name und Online-Status im geöffneten Profil (eigenes und fremdes, gleiche
  Sichtbarkeit wie das Profil; im eigenen Profil öffnet Antippen das Battle-Pass-Fenster `openPass`),
  Rahmen um das Profilbild; Fortschritt zur nächsten Belohnung im Battle-Pass-Fenster, im Minigolf-Ballwähler,
  nach Online-Billardpartien und im One-in-a-Million-Ergebnis. Neu Freigeschaltetes meldet ein kurzer Hinweis.
- **Profilrahmen überall** (`player-identity.js`, „Profilrahmen überall“): Jedes Profilbild (`svg.c-av`) mit Konto bekommt
  den getragenen Rahmen als Ring (box-shadow, damit `overflow:hidden` der Hülle ihn nicht abschneidet). Zuordnung über
  `data-frame-id` → `data-profile-id` → eigene Zeile mit genau einem Konto und einem Bild. Daten: `progress_frames(uuid[])`
  (bis 100 IDs, ohne Anmeldung, 5 min Cache; Migration `20261128220000_levelsystem_rahmen_listen.sql`). Ausnahmen:
  `[data-no-frame]`, `<html data-sp-frames="off">`, GeoGuessr-Kartenmarker (`.geo-av-face`, Ring = Spielerfarbe).
  `render()` und `decorateLobby()` setzen `data-frame-id` selbst, `social.js` an den Bildern der Freundesliste.
- **Lobbys über `games/shared/mp-lobby.js`** (Minigolf, One in a Million, Billard, Minesweeper, Poker, Turbo Rush
  Evolution, Geo-Suche): Spieler mit `uid` (Konto-ID) bekommen Profil-Link an Bild und Name, „Freund hinzufügen“ und Rahmen.
  Test: `npm run test:player-profiles` (Lobbys aller Raumspiele + mp-lobby; `--games=uno,mp-lobby` für eine Auswahl).
- Trigger fangen eigene Fehler ab (Warnung im Log), damit das Levelsystem nie ein Spielergebnis blockiert.
- **Admins besitzen jede Belohnung** (04.12.2026, Migration `20261204130000_admin_belohnungen.sql`, auf dem Pi eingespielt am 05.12.2026): alle aktiven
  Levelsystem-Belohnungen (Sicht `private.prog_owned`) und jedes Extra aus jedem Secret-Code (Sicht
  `private.account_owned_entitlements`; auch neue Codes sofort, ohne Einlösen). Nichts davon wird gespeichert – ohne
  Rolle fällt es wieder weg. Im Browser gelten für Admins außerdem die Minigolf-Geheimbälle und `hasEntitlement`.
  Persönliche Geschenke an einzelne Konten (`account_rewards`) gehören nicht dazu.
  Test: `npm run test:progression-sql` (PGlite).

### One in a Million (Stand 2026-11-29)

**Beta-Bereich seit 29.11.2026 (v366):** Hub-Kachel `gate: true`, `beta-guard.js` (verifiziert/Support/Dev), DevArena-Karte, `noindex`. Daily-Leiste im Hub: Karte `#oiamBanner` neben GeoGuessr, nur bei Rolle verifiziert/Support/Dev (in `gateSync`), Stand aus `oiam_meta` (offen · Frage n von 5 · geschafft mit Tiefe); Link `/games/one-in-a-million/?daily=1` startet direkt die Daily bzw. zeigt die Tagesrangliste.

Quiz der seltenen Antworten, das Wort sinkt durch Erdschichten ins Erdinnere: `games/one-in-a-million/` (Welt `world.js`,
Logik `logic.js`, Netz `net.js`, Ablauf `game.js`; kein Sound), Backend `supabase/schema/86_one_in_a_million.sql`
(Migration `supabase/migrations/20261127120000_one_in_a_million.sql`), Fragen-Seed `supabase/seed/oiam_questions.sql`
in zwei Stufen: Import `scripts/build-oiam-data.mjs` (Wikidata, PokéAPI, Listen; `npm run db:oiam-import`) und Katalog
`scripts/build-oiam-catalog.mjs` (466 aktive Fragen, 25.742 aktive Antworten aus dem Seed; `npm run db:oiam`). Bewertung
nur auf dem Server, ungültige Versuche beenden die Frage nicht, Tippfehler → Vorschlag mit Bestätigung. Seltenheit =
Bekanntheitsdaten aus Wikipedia und Google Books Ngram, eingefroren je Partie (Epochen). Daily (ein Versuch, Rangliste) und
Endlos umfassen je fünf Fragen. 129 Fragen sind für die Daily reserviert. Dazu kommen
Räume 2–12 Spieler (gemeinsames Startmenü `start-menu.js` und Lobby `games/shared/mp-lobby.js`). Vollständige
technische Dokumentation: [ONE_IN_A_MILLION.md](ONE_IN_A_MILLION.md).

Am 29.11.2026 wurden `20261129100000_oiam_neuer_katalog.sql` und der neue Fragen-Seed gemeinsam auf dem Pi eingespielt.
Die Prüfung danach bestätigte 129 aktive Daily-Fragen, 337 aktive freie Fragen und die neue Daily-Rangliste für Gäste.
Die öffentliche Ranglisten-API antwortet. Die Produktivseite liefert Service Worker v364 aus, aber `/env.js`
antwortete beim Rollout mit HTTP 404. Dadurch kann das Spiel im Browser keine Verbindung zur API herstellen.

Tests: `npm run test:oiam-logic`, `test:oiam-data`, `test:oiam-sql`, `test:oiam-sql-full`, `test:oiam-ui`.

### Billard (Stand 2026-11-23)

`games/billiard/` – 8-Ball in der Draufsicht, im Hub unter „Action & Arcade“ (`id:'billiard'`).

- **Dateien:** `engine.js` (Physik, Regeln, Platzieren, Ziellinie – geteilt von Lokal, Online und Tests), `render.js`
  (Canvas-Tisch im Cartoon-Stil; im Hochformat ist der Tisch um 90° gedreht, Anstoßseite unten), `net.js` (RPCs,
  Realtime-Weckruf, Sitzung), `game.js` (Menüs, Steuerung, Animation, Meldungen), `style.css`.
- **Lokal spielen:** ohne Namen („Spieler 1/2“), abwechselnd am selben Gerät; nach dem Laden ohne Server.
- **Einstellungen** (`state.opts`, lokal vor dem Start, online in der Lobby nur vom Gastgeber über `billiard_configure`):
  `guide` = Laufrichtung der getroffenen Kugel zeigen, `firstHit` = eigene Kugel zuerst treffen (aus: kein Foul
  „falsche Kugel zuerst“, auch nicht auf der 8). Beide Standard an; Revanche behält sie. Lokal in
  `localStorage['sp-billiard-opts']`.
- **Anzeige:** ein Banner in der Kopfzeile (`#msg`, `position:fixed` zwischen Zurück- und Freunde-Knopf → verschiebt das Layout nicht, bedeckt den Tisch nicht; Foul rot mit Grund + Tisch blinkt,
  Hinweis gelb, sonst weiß, blendet nach 3–5 s aus); Schilder an den Kästen (Anstoß / Weiße setzen / Jetzt die 8 / Foul);
  die verschiebbare Weiße pulsiert (Ring); Spielerkästen kompakt oben links/rechts mit Gruppen-Schild
  („Volle“/„Halbe“/„offen“) und den restlichen Kugeln; lokal statt Profilbild eine volle bzw. gestreifte Kugel
  (`BilliardRender.groupSvg`). Der Queue liegt auf einer eigenen Ebene über der Seite (`#cueLayer`) und wird nur am
  Bildschirmrand gekürzt. Online echte
  Profilbilder (Konto-Avatar, Klick öffnet das Profil) in Lobby, Leiste und Endstand (`versus-end.js`).
- **Oberfläche:** Startmenü = `games/shared/start-menu.js` (Raum erstellen · Lokal spielen · Code eingeben, wie überall), Lokal-Einstellungen
  und Online-Lobby = `games/shared/mp-lobby.js` (Raumcode, Spielerliste mit Profilbildern, Einladen-Fenster mit Freunden/Link/QR,
  Schalter für `guide`/`firstHit`) – dieselbe Oberfläche wie GeoGuessr/Minigolf.
- **Einladen:** Der Server (`social_invite_send`) erlaubt Einladungen nur, wenn der Absender per Presence als „in dieser Lobby“ gemeldet ist.
  Billard meldet das über `SpioniroSocial.setGameContext({ gameId:'billiard', lobbyId: Raumcode, … })` (`syncSocial` in `game.js`,
  Löschen beim Verlassen) und steht dafür in der `GAMES`-Liste von `social.js`. Ohne diese Meldung scheitert „Einladen“ mit „lobby no longer exists“.
- **Online spielen:** nur mit Konto (`online-gate.js`). „Raum erstellen“ → 6-stelliger Code + Einladungslink
  (`/games/billiard/?join=CODE`), der Gastgeber startet, sobald beide da sind. Wiedereinstieg: Sitzung in
  `localStorage['sp-billiard-session']` (Neuladen) oder mit demselben Konto über Code/Link (auch anderes Gerät).
  „Nicht verbunden“ erscheint nach 12 s ohne Lebenszeichen; Verlassen während der Partie = Aufgeben.
- **Physik:** feste Schrittweite 1/240 s, nur + − × ÷ und `Math.sqrt` → deterministisch auf allen Geräten.
  Tisch 1000 × 500, Kugelradius 15, Taschen als Öffnungen mit Knöcheln.
- **Regeln (8-Ball):** Anstoß hinter der Kopflinie; 8 beim Anstoß = Sieg (mit Weißer = Niederlage); Gruppen nach dem
  ersten sauberen Versenken; Fouls: Weiße versenkt, keine Kugel getroffen, falsche Kugel zuerst (offener Tisch: 8),
  nach dem Treffer keine Bande und nichts versenkt → Gegner hat Ball in der Hand (frei platzieren). 8 erst nach
  abgeräumter Gruppe und zuerst getroffen; zu früh oder mit Foul = Niederlage. Kein Ansagen der Tasche.
- **Server (`supabase/schema/84_billiard.sql`, Migration `supabase/migrations/20261123180000_billiard.sql`,
  **auf dem Pi vorhanden (geprüft 02.12.2026)**):** `billiard_rooms` (öffentlicher Stand, Realtime) + `billiard_members` (Token,
  nicht lesbar). `billiard_shoot` prüft Zug, Stoßnummer (genau ein Stoß je Zug), Richtung, Stärke und den Platz der
  Weißen; `billiard_settle` nimmt das erste gültige Ergebnis (Endlage + Ereignisse) eines Mitglieds an, prüft es auf
  Plausibilität und wertet die Regeln selbst aus (`private.billiard_rules` = `evaluate()` in `engine.js`).
  **Entscheidung:** Die Physik rechnet der Server nicht nach (wäre in PL/pgSQL auf dem Pi zu teuer); die Endlage kommt
  vom Schützen bzw. – wenn der weg ist – nach 3,5 s vom Gegner. Zug, Regeln und Stand sind serverseitig.
- **Tests:** `npm run test:billiard-engine` (auch in `ci:check`), `npm run test:billiard-sql` (PGlite: Regel-Parität
  SQL = JS, Räume, Stoßprüfungen, 5 Bot-Partien, Revanche, Aufgeben), `npm run test:billiard-ui` (Browser gegen
  PGlite-Ersatzserver: lokale Partie mit Maus und Touch, Fouls, Ende, Revanche; Online-Partie in zwei Fenstern mit
  Verbindungsabbruch, Neuladen, Rückkehr von anderem Gerät). Nicht gegen den Live-Server mit Live-Reload laufen lassen
  (Screenshots lösen Neuladen aus) – z. B. `node scripts/serve-local.mjs 3100`.

### Poker (Stand 2026-11-23)

**Freigabe:** Im Hub steht Poker im Bereich „Beta-Spiele“ (`gate: true`) und zusätzlich als Kachel im Casino; beides sehen nur verifizierte, Support- und Dev-Konten (Casino: `data-beta-tile`), das Spiel sperrt per `beta-guard.js` (`data-roles="dev,support,verified"`). Prüfung: `npm run test:beta-access`. Spielbar ist das Bot-Match. Die Online-Tische (Match erstellen/beitreten, Einladungslinks) sind **gebaut und getestet, aber ausgeschaltet** (`ONLINE` in `game.js`): die Knöpfe sind ausgegraut mit „noch nicht fertig“. Zum Testen/Freigeben: `?online=1` bzw. `localStorage['sp-poker-online'] = '1'`; für die Freigabe `ONLINE = true`.

`games/poker/` – Texas Hold'em (No Limit), komplett neu: Bot-Match (1–5 Bots, Stärke Locker/Normal/Stark) und
Online-Tisch per 5-stelligem Code (2–6 Plätze, freie Plätze mit Bots auffüllen). Spielgeld-Chips je Partie, **nicht** das
Casino-Guthaben. Einstellungen: Startchips, Blinds, steigende Blinds, Spielende (bis einer alles hat / nach 20 bzw. 40 Händen),
Zeit pro Zug (online). Cartoon-Tisch wie bei Color Clash.

- `engine.js` – reine Regeln (Node-testbar): Blinds, Heads-up-Sonderregel, Mindesterhöhung, kurze All-ins öffnen die
  Setzrunde nicht neu, Side-Pots aus den Gesamteinsätzen, Aufdecken bei All-in, deutsche Handnamen. `publicView()` lässt Deck
  und fremde Karten weg.
- `bots.js` – Gewinnchance per Monte-Carlo (≈ 20 ms je Entscheidung) gegen Pot-Odds, Bluffs je Stärke.
- `net.js` – Supabase Realtime **ohne Tabelle** (Kanal `poker:<Code>`, Broadcast + Presence). Der Host führt das Spiel und
  sendet den öffentlichen Stand; die eigenen Karten jedes Gastes gehen **verschlüsselt** mit (ECDH P-256 → AES-GCM, Schlüssel
  pro Spieler), Mitlesende im Kanal sehen keine fremden Karten. Der Host selbst kennt das Deck (er ist der Geber) – für Spielgeld
  in Ordnung, für echte Einsätze bräuchte es einen Server. Gäste schicken Absichten mit Zugnummer (`seq`) und wiederholen sie
  bis zur Bestätigung. Verlässt der Host den Tisch, endet das Spiel.
- Die alten RPC-Aufrufe (`poker_create_room` …) gab es nie in der Datenbank; sie sind entfallen.
- **Nur mit Konto:** Bot-Match, Match erstellen, Beitreten und Einladungslinks laufen über `gate()` in `game.js` (öffnet `SpioniroAccountUI.requireAccount`); der Name kommt immer vom Konto, es gibt kein Namensfeld. Bot „Niklas“ ist in jedem Match dabei (`PokerBots.names`).
- Eigenes Spiel (Kartenspiele im Hub), **nicht** unter `games/casino/`. Rahmen wie überall (`page-chrome.js`): Zurück oben links
  (im Spiel öffnet es „Tisch verlassen?“), Freunde + Einstellungen oben rechts; dafür bleibt die Startseiten-Kopfzeile im Spiel
  unsichtbar im Dokument (`body.in-game .mp-app{visibility:hidden}`).
- Darstellung: Regeln als `[data-sp-rules]` → Zahnrad oben rechts (Einstellungen → Spiel).
  Chip-Türme (`towersHtml`: Einsatz, Pot, Anteil am Tisch am Namen und bei mir), Zähler (`countTo`), Karten vom Stapel (`dealFx`).
  Ergebnis-Banner `#result`, Chips fliegen per Web Animations (`flyChips`), Einsätze werden nach Größe des Namensschilds
  gelegt (`layoutBets`). Hochkant feste Sitzplätze je Spielerzahl (`PORTRAIT` in `game.js`), damit Kartenreihe und Banner frei bleiben.
- Prüfungen: `npm run test:poker` (Regeln, Side-Pots, 300 Zufallsspiele), `npm run test:poker-ui` (Bot-Match Desktop/Handy,
  Online mit zwei Browsern; `PW_CHANNEL=chrome`, `POKER_SHOTS=1` für Bilder).

### GeoGuessr: Kompass und Blick nach unten

- **Kompass:** eigener Kompass (`#compass`, Ring dreht sich gegen die Blickrichtung, N zeigt nach Norden) links
  unten **über „Zum Start“** (Stand 2026-11-16; 88 px, auf dem Handy 72 px); sichtbar nur in der Straßenansicht mit freiem Umschauen (nicht bei NMPZ).
  Der Anbieter meldet die Blickrichtung über `panorama.onPov(cb)` (Google: `pov_changed`).
  Googles eigener Kompass (`panControl`) bleibt aus.
- **Blick nach unten gesperrt:** Street View lief mit Zoom 0 (= 180° Sichtfeld, Fischauge) – dabei war der Boden mit
  Kamerawagen, Dachaufklebern und Logo-Fleck („Nadir“) immer im Bild. Jetzt gilt `MIN_ZOOM = 1` (90°) und
  `NADIR_LIMIT = -60` in `provider.js`: Der Neigungswinkel wird so begrenzt, dass der **untere Bildrand** nie unter −60°
  reicht (`minPitchFor(Breite, Höhe, Zoom)`; hochkant bleibt weniger Spielraum). Zusätzlich prüfen `pov_changed`,
  `zoom_changed`, Größenänderung und ein 250-ms-Wächter. Mit echtem Street View noch nicht getestet (kein
  Abrechnungskonto), die Logik ist gegen eine Google-Maps-Attrappe geprüft.
- **Ortssuche (Stand 2026-11-16):** nur **Außenaufnahmen** (`StreetViewSource.OUTDOOR`, damit gibt es keine Innenräume mit
  Etagenwahl), nur Bilder mit Urheber „Google“ (keine Nutzer-Foto-Kugeln), Suchradien 100 → 500 → 1.500 m (möglichst auf der
  Straße statt am Rand) und nur Bilder mit
  Anschluss an Nachbarbilder (`links.length > 0`); sonst springt das Spiel zum nächsten Ort. Das vermeidet „Spots, an
  denen man sich nicht bewegen kann“. Bewegung fehlt außerdem absichtlich bei den Modi „Ohne Bewegen“ und NMPZ.
- **Branding im Bild** (z. B. „Street View Paraguay / SENATUR“-Aufkleber, Logo-Fleck): gehört zu den Google-Aufnahmen
  und lässt sich nicht entfernen; die Blicksperre blendet nur den Boden aus.
- **Kein Vollbild-Knopf** mehr (entfernt am 15.11.2026).
- **Rundenleiste** (Runde/Punkte/Leben/Zeit) steht ab 700 px Breite mittig oben, nicht mehr unter den festen Knöpfen.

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

`games/solitaire/` – Klondike (1 oder 3 Karten), **am 29.11.2026 komplett neu gebaut (v366)**, im **Beta-Bereich** (Hub-Kachel
`gate: true`, `beta-guard.js` für verifizierte/Support/Dev-Konten, DevArena-Karte, `noindex`). Die frühere Fassung (engine.js/store.js) ist gelöscht.

- **Dateien:** `logic.js` (Regeln ohne DOM, Browser + Node), `net.js` (Server-RPCs per `fetch`, lokaler Speicher, Statistik),
  `game.js` (Darstellung, Eingabe, Menü, Bestenliste), `style.css` (Präfix `so-`, Cartoon-Tokens, Aufbau wie 2048/Block Boom).
- **Oberfläche:** Startmenü (`games/shared/start-menu.js`, Solo): „Weiterspielen“ (nur bei begonnener, nicht gewonnener Partie),
  „1 Karte ziehen“, „3 Karten ziehen“, „Bestenliste & Statistik“. Im Spiel: Punkte + Rekord, Zeit, Züge, Modus, Spieltisch,
  „Zurück“, „Tipp“, „Fertig legen“ (sobald alles offen liegt). Menü oben rechts (`#btnMenu`, vom Seitenrahmen als Einstellungen
  angedockt): Weiterspielen, Neue Partie, Gleiche Karten neu, Zum Startmenü, Spielregeln. Zurück-Knopf: im Spiel → Startmenü.
- **Karten:** eigene SVG-Farben und Figuren (König Krone, Dame Diadem, Bube Mütze), Rückseite mit Spioniro-Stern; Wert + Farbe
  oben links, damit sie im Fächer sichtbar bleiben. Größe aus Breite und Höhe des Fensters (`measure()` in `game.js`), lange
  Spalten werden zusammengeschoben.
- **Bedienung:** Antippen legt eine Karte an den besten Platz (`bestMove`: Zielstapel zuerst, dann besetzte Spalte vor leerer),
  Ziehen mit Maus/Finger (Pointer Capture, gültige Ziele leuchten), ungültiges Ablegen gleitet zurück. Tasten: Leertaste
  ziehen, Z zurück, H Tipp.
- **Server-Prüfung unverändert** (`supabase/schema/68_solitaire.sql`): `logic.js` ist 1:1 kompatibel (MINSTD-Mischen,
  Kartennummern, Zielstapel fest je Farbe, Ereignisformat `draw`/`move`/`undo`, Punkte). Mit Konto beginnt jede Partie beim
  Server (`solitaire_new`), Züge gehen gesammelt an `solitaire_sync`; bei Abweichung (anderes Gerät, Offline-Verzweigung)
  gewinnt der Serverstand. Ohne Konto/offline: lokale Partie, zählt nur in der Statistik auf dem Gerät.
- **Speicher:** `solitaire:v1:<konto|guest>` (gleiches Format wie zuvor) und `…:results` für Statistik/Rekord.
- **Tests:** `test:solitaire` (Regeln, im CI-Check), `test:solitaire-sql` (Parität JS ↔ SQL und Server-Abläufe in PGlite, ohne
  Live-Server), `test:solitaire-ui` (sechs Geräte, Antippen/Maus/Touch, Neuladen → Weiterspielen, Menü, 3 Karten, Fertig legen,
  Sieg), `test:solitaire-account-ui` und `test:solitaire-backend` (echter Server, temporäre Konten), `test:release-games`.

### GeoGuessr

`games/geo/` – Straßenansicht ansehen, Ort auf der Weltkarte tippen; 5 Runden, bis zu 25.000 Punkte, Daily
Challenge und Bestenliste. Backend `supabase/schema/73_geoguessr.sql` (Migration
`supabase/migrations/20261114120000_geoguessr.sql`, Ortspool `supabase/seed/geo_locations.sql`).

- **Module:** `logic.js` (ohne DOM: Haversine-Entfernung, Punkte `5000 · e^(−km/1500)` mit voller Punktzahl bis
  25 m, Kandidatenauswahl ohne Dopplungen, Partie-Datenmodell, Formatierung), `locations.js` (Ortspool, Quelle
  der Wahrheit – `npm run db:geo` baut die SQL), `provider.js` (Anbieter-Anbindung), `net.js` (RPCs per fetch),
  `leaderboard.js` (Bestenliste im Zeilen-Design von Block Boom), `game.js` (Menü, Runden, Dialoge, Speichern).
- **Anbieter:** Google Maps Platform (Maps JavaScript API: Street View + Karte; die Nutzungsbedingungen
  verlangen die Google-Karte neben Street-View-Bildern, Google rendert Logo und Quellenangaben selbst).
  Zugangsdaten in `env.js`: `GOOGLE_MAPS_API_KEY` (Browser-Schlüssel, per HTTP-Referrer auf `spioniro.de`
  beschränken, API „Maps JavaScript API“ aktivieren) und optional `GOOGLE_MAPS_MAP_ID` (Standard
  `DEMO_MAP_ID`, nötig für erweiterte Marker). Ohne Schlüssel zeigt das Spiel beim Start einer Runde eine
  klare Meldung; Menü und Bestenliste funktionieren trotzdem. Für Tests gibt es einen Mock
  (`?mock=1` nur auf localhost oder `ENV.GEO_MOCK`): Panorama ohne Ortshinweise, Plattkarte mit Klick.
- **Einstellungen vor „Spielen“ (Stand 04.12.2026, Migration `20261204120000_geo_eu_zufall.sql`, auf dem Pi eingespielt am 05.12.2026):** Karte
  (`world`/`eu`, 27 Mitgliedstaaten, `Logic.EU_COUNTRIES` = `private.geo_is_eu`), Orte (`town`/`mix`/`random`),
  Runden (3/5/10/endlos), Bewegung (Bewegen / ohne Bewegen / NMPZ), Zeit je Runde (ohne/30/60/120 s; bei Ablauf
  wird im Solo nur das Straßenbild verdeckt – der Pin lässt sich weiter setzen und abgeben, nichts wird
  automatisch gewertet). Die Karte startet in jeder Runde klein. Die Auswahl wird gemerkt; es gibt **eine**
  laufende freie Partie. **Gewertet** werden auf dem Server nur Partien mit 5 Runden, für Rekord und Bestenliste nur die
  Weltkarte; andere Rundenzahlen laufen lokal. Bewegung und Zeitlimit prüft nur der Client. Das Daily ist immer
  weltweit, städtenah, 5 Runden; in der Lobby ist nur die Karte wählbar.
- **Echter Zufall (`spots.js`):** vorab gewürfelte Punkte innerhalb der Landesgrenzen mit geprüftem Straßenbild
  im Umkreis von 1 km (IDs ab 100001, `geo_locations.kind = 'random'`, ohne Zufallsversatz; `mix` ≈ 70 % Zufall).
  Wird erst bei Bedarf geladen. Neu erzeugen/ergänzen: `npm run geo:spots` (siehe Kopf von
  `scripts/generate-geo-spots.mjs`, braucht eine für den Google-Schlüssel freigegebene Adresse; Nutzung und
  Kosten vorher in der Cloud Console prüfen), danach `npm run db:geo` und eine Migration mit dem neuen Seed.
- **Daily mit Freunden:** Rangliste nach Entfernung mit Platzierung, feste Höhe zum Scrollen, eigene Zeile bleibt
  sichtbar. Auf der Karte stehen nur der eigene Tipp und die 5 Besten; eine Zeile antippen zeigt genau diesen Tipp.
- **Auswahl:** Gegen Wiederholungen: je Land ein nicht kürzlich gesehener Ort, Länder gewichtet mit
  √(Anzahl Orte), gerade gespielte seltener; Gedächtnis `private.geo_seen` (Solo und Lobby) bzw.
  `localStorage` `geo:seen:v1`, in Lobbys zusätzlich `private.geo_room_used`. Das Daily meidet die Orte der
  letzten 45 Tage. Ohne Straßenbild am Zufallspunkt sucht das Spiel erst zufällige Punkte nah am Ort
  (`Logic.cityPoints`) und nimmt erst zuletzt die feste Ortsmitte. Test: `npm run test:geo-sql`.
- **Orte und Abdeckung:** Jede Partie bekommt 20 Kandidaten (Server: `private.geo_pick_plan`;
  Gäste: `Logic.pickCandidates`). Vor jeder Runde prüft `findPanorama` (Street View
  Service, 500 m, dann 1,5 km, nur Outdoor) die Abdeckung; ohne Treffer rückt der nächste Kandidat nach, der
  Server merkt sich übersprungene Orte und erzwingt die Planreihenfolge. Keine Koordinaten, Adressen oder
  Straßennamen in der Oberfläche (`addressControl`, `showRoadLabels` aus). Freie Partien erlauben Bewegung,
  das Daily nur Drehen und Zoomen (`DAILY_MOVE` in `game.js`).
- **Wertung:** Gewertete Partien (mit Account) laufen über `geo_guess`: der Server kennt die Zielkoordinate,
  übernimmt die gefundene Panorama-Position nur, wenn sie ≤ 1,5 km vom Ort entfernt ist, und rechnet
  Entfernung und Punkte selbst. Doppeltes Abgeben ist idempotent (gleiche Runde + Ort → gleiches Ergebnis),
  die Rundenzahl muss exakt passen, Daily-Tipps zählen nur für heute/gestern (Berliner Zeit). Gäste und
  offline gestartete Partien rechnen lokal und sind „nicht gewertet“.
- **Daily:** `geo_state` legt beim Öffnen die Daily-Partie des Tages an (ein Plan je Tag für alle,
  `geo_daily_plans`, Reihenfolge aus `md5(Tag:Ort)`), genau eine Partie je Account und Tag (Unique-Index).
  **Das Daily muss für alle gleich sein:** Die Startblickrichtung kommt aus Tag + Ort (`Logic.viewHeading`),
  die Panorama-Suche läuft streng (`findPanorama(ort, true)`: Google-Störungen werden wiederholt und dann als
  Fehler gemeldet, statt auf einen anderen Punkt oder Ort auszuweichen) und „Anderer Ort“ gibt es dort nicht.
  Tipps sind endgültig; es gibt keinen Neustart. Gäste müssen sich anmelden (`requireAccount`).
  Nach jedem Tipp zeigt die Auswertung, wie bestätigte Freunde diese Runde schon gespielt haben (Liste mit
  Entfernung/Punkten plus ihre Tipps auf der Karte). `geo_daily_round(p_round)` liefert das erst, wenn die eigene
  Partie diese Runde schon enthält (kein Spoiler), nur für Freunde, die sie gespielt haben.
- **Speichern/Fortsetzen:** Nach jeder Runde, nach jedem Marker und nach jeder Panorama-Wahl wird lokal
  gespeichert (`geo:save:v1:<user|guest>`); mit Account ist der Server die Quelle der Wahrheit
  (`geo_state` beim Start und bei Kontowechsel). Lokale Entwürfe (aktuelles Panorama, Marker) bleiben beim
  Neuladen erhalten, abgegebene Tipps kommen vom Server.
- **Bestenliste:** Kein eigener Menüpunkt – sie erscheint im Abschluss einer Partie. Nach einer freien Partie
  „Alle“ (beste abgeschlossene Partie je Spieler) und „Freunde“ (eigene + bestätigte Freunde), nach dem Daily
  dieselben Ansichten für das heutige Daily (`daily`, `daily_friends`). Sortierung Punkte absteigend, dann
  Gesamtentfernung aufsteigend; `rank()` vergibt bei Gleichstand denselben Rang. Eigener Eintrag hervorgehoben
  bzw. unten angeheftet. Breit zweispaltig (Ergebnis links, Bestenliste rechts), Handy untereinander.
- **Oberfläche:** Breit (Desktop/iPad): Straßenansicht füllt die Bühne, Karte unten rechts (S/M/L per Knopf,
  Größe ändert sich nie von selbst – kein Hover-Wachsen, keine Hinweiszeile, die den ersten Tipp stören könnte). Handy: Karte als Blatt von unten („Karte öffnen“), Tipp-Knopf im Blatt. Ergebnis: Karte
  füllt die Bühne mit Tipp, Ziel, gestrichelter Linie, Entfernung, Punkten und „Nächste Runde“. Lade- und
  Fehlerzustände mit „Erneut versuchen“, „Anderen Ort laden“ (nur ohne Tipp) und „Zum Menü“. Einstellungen
  (Zahnrad) wie bei Sudoku: Zum Menü, Neu starten / Aufgeben mit „Wirklich? Nochmal tippen“ (nicht im Daily),
  dazu „So geht's“ und „Hub“. Das Menü hat nur Daily, Spielen, Lobby erstellen und Code eingeben; „Spielen“
  setzt eine laufende freie Partie fort („Weiter spielen“), es gibt keinen eigenen Fortsetzen-Knopf.
- **Online-Lobby (`online.js`, `lobby.css`, Schema `74_geo_rooms.sql`):** Dasselbe Lobbysystem wie Zeichnen & Raten und
  Bilderpost, gleiches Design (Raumcode antippen = kopieren, Spielerliste mit Avatar, Host-/Du-Markierung, Freundes-Knopf,
  Kick mit zwei Tipps, „Einladen“-Fenster mit Freundesliste online/offline, Teilen per Link und QR-Code, Endstand mit Podium
  und Tabellen). 2–8 Spieler auf `game_rooms` mit `game='geo'`; Erstellen/Beitreten nur mit Account (`online-gate.js`),
  Einladungslink `?join=CODE`, Social-Kontext (Freunde können beitreten), Wiedereintritt nach Neuladen über die gespeicherte
  Sitzung (`sp-geo-session`) und mit Konto auch von einem anderen Gerät (`game_room_enter`).
  Server-autoritativ wie Draw: `geo_room_create/join/sync/leave/configure/kick/candidates/start/extend/guess/next/to_lobby/team/shuffle`.
- **Modi (wie GeoGuessr-Duelle):** *Punkte* – feste Rundenzahl, Summe der Rundenpunkte entscheidet. *Duell* – jede Seite
  startet mit einstellbaren **Leben** (Chips 3.000/6.000/10.000/20.000, Server 1.000–50.000). Nach jeder Runde verlieren
  alle, die nicht den besten Tipp hatten, Leben = (bester Rundenwert − eigener Wert) × **Multiplikator**. Bei 0 Leben
  scheidet die Seite aus (Zuschauer); es gewinnt die letzte Seite, nach der Maximalzahl Runden die mit den meisten Leben.
  *Teams* (optional, Rot/Blau, 1–4 je Team): ein Team zählt mit dem besten Tipp seiner Mitglieder und teilt sich die
  Leben; Spieler wechseln selbst, der Host verschiebt andere oder mischt; Start nur mit Spielern in beiden Teams.
- **Standard und Oberfläche (Stand 2026-11-16):** Die Lobby startet im **Duell** mit **∞ Runden** (`rounds: 0`) ohne Rundenzeit;
  die Einstellungen sind eine ausklappbare Zeile (`<details id="settingsPanel">`, eingeklappt mit Kurzfassung). **Teams** und
  **Rundenzeit** gibt es nur im **Punkte-Modus** (Umschalten auf Punkte setzt 5 Runden und 60 s, zurück auf Duell wieder
  ∞/ohne Zeit/ohne Teams; der Server erlaubt weiter Teams im Duell, die Oberfläche bietet sie dort nicht an). Wer zu einem
  Raum eingeladen wird, landet automatisch in dieser Duell-Lobby. Im Spiel zeigen Leben-Leisten oben **links du, rechts der Gegner**
  (neutrale Rahmen, keine Team-Balken) und in der Mitte nur **„Runde N“** (nie „von wie vielen“). Hat ein Gegner getippt und
  du noch nicht, leuchtet der Bildrand rot (`.gg-alert` am `#stage`); der Text „x von y haben getippt“ unter der Karte entfällt.
  Das Rundenergebnis ist im Duell eine **Vollseite** (`#duelHead` + Karte darunter, `data-res="duel"`, Straßenansicht
  verdeckt): links dein Profilbild, rechts das des Gegners, der Schaden fliegt als Zahl vom Gewinner zum Getroffenen
  (Wackeln, rote Hervorhebung, Lebenszahl läuft herunter); bei reduzierter Bewegung ohne Flug. Die Ergebnisliste rechts neben der Karte entfällt im Duell (steht oben im Kopf, dort auch „Weiter in x s“): die Karte nutzt die volle Breite.
  Mehr als zwei Einheiten (Teams) zeigen weiter die Schadensliste. Die Google-Karte meldet jede Größenänderung (`ResizeObserver` in `provider.js`)
  und passt den Ausschnitt (alle Tipps + Ziel) neu ein, sonst blieben Kartenteile leer.
- **Einstellungen (Host, wie bei GeoGuessr):**
  - *Bewegung* (`mm`): **Bewegen** (Laufen, Drehen, Zoomen), **Ohne Bewegen** (nur Drehen und Zoomen), **NMPZ** (alles
    gesperrt: Google-Bedienelemente aus, Straßenansicht per `pointer-events:none` gesperrt, `.gg-pano-lock`). Der alte
    Schalter `move` bleibt als abgeleiteter Wert im Zustand.
  - *Startleben*, *Rundenzeit* (∞ oder 10–600 s, Chips ∞/30/60/90/120/180), *Zeit nach dem ersten Tipp* (`rushSec`, Aus oder
    5–120 s, Chips Aus/5/10/15/30/60; vorher fest 15 s, Anzeige „Letzte Chance“).
  - *Schadensmultiplikator* (`multMode`, nur Duell): **Aus** ×1 fest · **Langsam** (Standard) +0,5 alle 2 Runden · **Schnell**
    +0,5 je Runde · **Sehr schnell** +1 je Runde (`private.geo_mult(runde, modus)` = `logic.js → multiplier`).
  - *Eigene Multiplikatoren* (`indiv`, nur Duell): jede Seite hat einen eigenen Multiplikator (Start ×1, `state.umult`). Er
    steigt nur beim Sieg einer Runde (bei Gleichstand bei allen Besten) um den Zuwachs des Modus (0,5 bzw. 1; Aus = 0);
    der Schaden der Verlierer nutzt den Multiplikator des Rundensiegers (`results[].units[u].um` zeigt den neuen Wert).
  - *Rundenlimit*: 3–10 oder **∞** (nur im Duell; im Punkte-Modus wird daraus 5). Bei ∞ wird gespielt, bis nur noch eine
    Seite Leben hat. Der Host legt den Plan in Etappen nach: Start mit 8 geprüften Orten, danach holt der Host-Browser bei
    höchstens 4 verbleibenden Runden neue Kandidaten (`geo_room_candidates` ohne bereits verplante Orte), prüft die
    Street-View-Abdeckung und sendet sie mit `geo_room_extend` (max. 8 je Aufruf, insgesamt höchstens 50 Runden;
    `state.planned` = Planlänge, `state.total` = 0). Ist der Plan trotzdem leer (Host offline), endet die Partie
    ordentlich im Endstand.
  - Im Spiel steht kein Raumcode und kein „Solo“-Chip mehr in der Kopfzeile; nur die Teamfarbe (bei Teams) bzw. „Daily“.
- **Anzeige:** Punkte je Runde groß mit Einordnung (Volltreffer / Super / Gut / Geht so / Weit weg / Daneben) und Balken von
  0 bis 5.000 (auch im Solo-Spiel und im Daily); die Punkte-Skala steht in „So geht's“. Duell: Leben im HUD (zusammen mit dem
  Schadensmultiplikator), Leben-Balken je Spieler/Team in der Spielerleiste, nach der Runde die **Schadensanzeige**: je Seite
  ein Leben-Balken, dessen verlorener Abschnitt aufblitzt, mit „−Schaden“, „Bester Tipp“ bzw. „KO“; bei Treffer ein roter
  Blitz mit Wackeln, beim besten Tipp ein grüner. Breit steht die Auflösung rechts neben der Karte, schmal scrollt sie darunter.
- **Start:** Der Server wählt 12 Kandidaten aus verschiedenen Ländern, der Host-Browser prüft die Street-View-Abdeckung und
  übergibt den Plan; dann 5-s-Countdown (ab Runde 2 3 s), währenddessen ist das Bild verdeckt und Tippen gesperrt.
  *Vertraulichkeit:* Ort, Land und Zielkoordinate liegen privat in `private.geo_room_plan`, im Raumzustand steht nur die
  Panorama-ID der laufenden Runde. Tipps liegen bis zur Auflösung privat in `private.geo_room_guesses` (endgültig, kein
  Einsehen fremder Tipps); wer schon getippt hat, steht im Zustand (Haken in der Spielerleiste). Der Host kennt die Kandidaten
  und damit die Orte – das ist bei dieser Bauart nicht vermeidbar (Street View braucht Koordinaten im Browser).
  *Auflösung:* sobald alle aktiven Spieler getippt haben oder die Frist abgelaufen ist (`geo_room_sync`, jeder Client ruft es
  alle 4 s und sofort bei Fälligkeit auf); der Server rechnet Entfernung/Punkte mit denselben Formeln wie im Solo-Spiel.
  Danach 7 s Auflösung, dann geht es **automatisch** weiter (Stand 2026-11-16; kein Host-„Weiter“-Knopf mehr, alle sehen „Weiter in x s“; Migration `20261116110000_geo_auto_next.sql`). Rangliste im Duell: Überlebende vor Ausgeschiedenen, dann
  Leben bzw. spätere Niederlage, dann Punkte; im Punkte-Modus Punkte, dann Entfernung. Verlässt der Host den Raum oder ist er
  30 s weg, geht die Hostrolle automatisch weiter. Neue Spieler können nur in Lobby und Endstand beitreten; wer geht oder
  entfernt wird, zählt in laufenden Runden nicht mehr mit. Keine Bestenlisten-Wertung.
- **Tipp-Oberfläche (wie GeoGuessr):** Die Karte sitzt unten rechts, ist zunächst klein und wächst auf Geräten mit Maus beim
  Überfahren (ohne Animation, danach sofort neu vermessen); mit dem Pin-Knopf lässt sie sich groß festhalten, auf Touch
  bleibt sie als mittlere Fläche bzw. Blatt (iPhone). Der Tipp-Knopf ist erst grau „Pin auf der Karte setzen“ und wird nach
  dem Setzen grün „Tipp abgeben“. „Zum Start“ setzt die Straßenansicht auf Ausgangspunkt und -blick zurück (nur mit
  Bewegen). Im Duell 1 gegen 1 (auch Team gegen Team) steht oben mittig die Leben-Leiste: du links, Gegner rechts,
  in der Mitte Runde und Schadensfaktor; dann entfallen Leben/Faktor im HUD und die Spielerleiste. Auf allen Karten
  (Auflösung, Daily-Freunde) zeigen die Marker den Avatar der Spielerin bzw. des Spielers statt des Namenskürzels.
- **Startseite und Bestenliste (Stand 2026-11-15):** Auf dem Hub steht GeoGuessr als eigene Karte mittig unter den beiden Daily-Karten (zeigt den lokalen Stand der heutigen Daily-Runde). Die Bestenliste erscheint nur noch nach dem Daily, nur mit dem Tab „Freunde · Daily heute“, nie nach dem freien Spiel.
- **Schätzfragen online (Stand 2026-11-15):** Der Host kann eine Runde nicht mehr vorzeitig auflösen (`estimation_room_reveal` verlangt für alle den Ablauf der Zeit; sind alle fertig, löst `estimation_room_submit` selbst auf; „Jetzt auflösen“ entfällt). Auflösung mit hochzählenden Punkten/Lösung, gestaffelter Rangliste und Konfetti ab 90 Punkten; Endstand mit Podium (Krone, Platz 1–3, gleiche Punkte = gleicher Platz), hochzählenden Punkten, Konfetti für die Top 3, vollständiger Rangliste und „Zur Startseite“. Das Daily-Ergebnis zählt ebenfalls hoch. Test: `npm run test:estimation-final-ui` (Vorschau-Hook `previewFinal`, nur localhost).
- **Schätzfragen: Punkte, × daneben, Freunde-Liste (Stand 2026-11-15):** Die Auflösung zeigt die Punkte groß (zählen hoch) mit Balken und Einordnung (Volltreffer / Super / Gut / Geht so / Weit weg / Daneben) und darunter „3,2× zu hoch“ bzw. „zu niedrig“ / „genau richtig“ samt Wertungshinweis (2× = 85, 10× = 50, 100× = 0). In den Ranglisten jeder Runde und im Daily-Ergebnis steht neben den Punkten ein Chip mit dem ×-Wert. Das Daily-Ergebnis zeigt als Bestenliste nur Du + bestätigte Freunde (`estimation_daily_friends`, Zeilen-Design wie bei GeoGuessr: Medaillen, Du-Marke, Punkte je Frage; ohne Account ein Anmelden-Knopf; erst mit allen 3 Antworten in der Liste). Die alte Gesamtliste `estimation_daily_ranking` bleibt im Backend, wird aber nicht mehr angezeigt. Tests: `npm run test:estimation-friends-backend` (live), `npm run test:estimation-final-ui`.
- **Schätzfragen alleine (Stand 2026-11-15):** Im Startmenü gibt es „Alleine spielen“ (ohne Account, ohne Mitspieler). Technisch ein privater Ein-Personen-Raum (`state.solo`, `estimation_room_start` erlaubt dann einen Spieler; Fragen ohne Wiederholung, Wertung und Lösung weiter vom Server, vorzeitiges Auflösen gesperrt). Lobby ohne Raumcode und Spielerliste (Fragen 8/15/20/Endlos, Zeit pro Frage), Kopfzeile „Frage n von N · Punkte“, nach jeder Frage Auflösung mit Punkten und × daneben, am Ende Gesamtpunkte, Schnitt und jede Frage mit Punkten und ×-Chip, „Nochmal spielen“ und „Zur Startseite“. Der Raum erscheint nicht im Social-Kontext (Freunde können nicht beitreten). Tests: `npm run test:estimation-backend` (Solo-Block), `npm run test:estimation-solo-ui`.
- **Profilbilder (Stand 2026-11-15):** Zusätzlich zu den 26 bisherigen gibt es 62 weitere selbst gezeichnete Avatare (insgesamt 88): Tiere (Kuh, Schwein, Pferd, Huhn, Igel, Giraffe, Elefant, Zebra, Faultier, Waschbär, Hirsch, Papagei, Flamingo, Wal, Krabbe, Marienkäfer, Schmetterling, Schlange, Dino, Delfin, Hai, Schildkröte …), Figuren (Zauberer, Ninja, Astronaut, Vampir, Zombie, Pirat, Ritter, Clown, Meerjungfrau), Essen (Pizza, Burger, Donut, Cupcake, Eis, Wassermelone, Erdbeere, Keks, Avocado, Taco, Kirschen, Pilz) und Natur/Dinge (Sonne, Mond, Wolke, Regenbogen, Feuer, Blitz, Diamant, Krone, Kaktus, Blume, Schneemann, Kürbis). Zeichnungen: `icons.js` (Block „Weitere Avatare“, Bausteine `P/Ci/El/Rc`), Server-IDs: `supabase/schema/75_more_avatars.sql` (nur IDs aus der Tabelle `avatars` werden beim Profil-Update akzeptiert). Jeder Avatar hat ein eigenes Stellvertreter-Emoji; alte Emoji-Avatare (z. B. 🐮) zeigen jetzt den passenden neuen Avatar statt eines zufälligen. Die Auswahl im Profil scrollt für sich, „Speichern“ bleibt sichtbar.
- **Vollbild:** Im Spiel entfällt der Rahmen, die Straßenansicht füllt das Fenster, Kopfzeile und HUD schweben
  darüber; ⤢ nutzt die Fullscreen-API (auf iOS nicht verfügbar, dort PWA/Standalone).
- **Google-Konto:** Der Schlüssel allein reicht nicht – ohne aktivierte Abrechnung im Google-Cloud-Projekt zeigt
  Google „For development purposes only“ und blockiert Klicks auf die Karte. Die Quellenangabe des
  Bildanbieters (z. B. ein Fotografenname) blendet Google selbst ein und ist Pflicht.
- **Tests:** `npm run test:geo-logic` (auch im CI-Check: Formeln, Rundenfolge, Ortspool, Seed aktuell),
  `npm run test:geo-backend` (live, Test-Accounts: Daily einmalig, Idempotenz, Reihenfolge, Manipulation,
  Bestenliste), `npm run test:geo-room-backend` (live, ca. 50 s: Lobby erstellen/beitreten/Kick/Host-Übergabe,
  Einstellungen (Bewegung, Multiplikator-Modi, eigene Multiplikatoren, ∞ Runden mit Plan-Nachlegen), Plan-Prüfung, Countdown, private Tipps, Punkte = JS, Duell mit Schaden/Multiplikator/KO, Teams, einstellbare Zeit nach dem ersten Tipp,
  Zeitablauf, gesperrte generische RPCs), `npm run test:geo-ui` (Playwright mit Mock-Anbieter gegen Port 3100: ganze Partie, Reload,
  Doppelklick, Handy-Blatt, fehlende Abdeckung, Daily-Anmeldung, Account/zweites Gerät, Online-Lobby mit zwei
  Accounts: Einstellungen, Teams, Duell mit Schadensanzeige, Eile-Timer, Rangliste, Wiedereintritt).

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

### 2048

`games/2048/` – Schiebe-Puzzle 4 × 4 für eine Person mit **demselben Bestenlisten-System wie Block Boom**
(Server-Seed, Zugliste, Nachrechnen in SQL, Konfliktabgleich, Rekord + Profil-Highscore `highscores.g2048`).
Backend `supabase/schema/76_g2048.sql` (Migration `supabase/migrations/20261115130000_g2048.sql`).

- **Module:** `logic.js` (Regeln ohne DOM: Schieben, Verschmelzen, neue Kachel, Spielende, Replay),
  `store.js` + `net.js` (von Block Boom übernommen, nur Präfix `g2048`: Speicherformat, `reconcile`,
  Synchronisierung, RPCs), x,
  `game.js` (Kacheln mit Gleit-/Verschmelz-Animation, Wischen + Pfeiltasten/WASD, Dialoge, Speichern).
  Punkte + Rekord-Pille wie Block Boom/Suika. Das Feld skaliert rein per CSS (`--board` = min(Breite, Höhe, 560 px)), ohne Scrollen.
- **Regeln:** Feld = 16 Exponenten (0 leer). Züge 0–3 (hoch, rechts, runter, links); gleiche Nachbarn
  verschmelzen einmal pro Zug, Punkte = Wert der neuen Kachel. Ein Zug ohne Wirkung ist ungültig.
  Neue Kachel: k-tes freies Feld (k = Zufall(freie Felder)), 4 bei Zufall(10) = 0, sonst 2; zu Beginn zwei.
  Zufall MINSTD wie Block Boom. 2048 beendet die Partie nicht (Banner + Konfetti, weiterspielen).
- **Fälschungsschutz/Speichern:** wie Block Boom (`g2048_players.next_seed/next_game_id`, `g2048_sync`
  idempotent, `p_force` max. 10/Tag, Tabellen ohne Direktzugriff, `localStorage` `g2048:save:v1:<user|guest>`).
- **Tests:** `npm run test:2048-logic` (auch im CI-Check), `npm run test:2048-sql` (JS ↔ SQL inkl.
  regelwidriger Züge, Rollback, psql über `G2048_PSQL`), `npm run test:2048-backend` (live, legt
  Test-Accounts an und löscht sie). Bot für Tests: `scripts/g2048-bot.mjs`.

### Minesweeper

`games/minesweeper/` – klassisches Minesweeper (Anfänger 9 × 9/10, Mittel 16 × 16/40, Experte 30 × 16/99, eigene Größe
bis 2.000 Felder) allein oder im Duell. Backend `supabase/schema/78_minesweeper.sql` (Migration
`supabase/migrations/20261117120000_minesweeper.sql`, auf dem Raspberry Pi eingespielt am 17.11.2026).
**Beta-Bereich (Stand 29.11.2026, v366):** Hub-Kachel `gate: true`, `beta-guard.js` (verifiziert/Support/Dev), DevArena-Karte, `noindex`; Zurück-Links auf `/`.

- **Stand 23.11.2026 (Umbau):** Startseite von oben nach unten *Solo · Raum erstellen · Raum beitreten*. Matchmaking, öffentliche
  Gegnersuche, Statistik und Bestenliste sind aus der Oberfläche entfernt (`duel.js`, `leaderboard.js` gelöscht; die Server-
  Funktionen in `78_minesweeper.sql` bleiben unberührt, werden aber nicht mehr aufgerufen). Mehrspieler nur in privaten Räumen.
- **Räume (29.11.2026):** eingeschaltet – **Räume für Freunde** (`ENABLED = true` in `room.js`, vorher nur mit `?rooms=1`). Räume brauchen ein Konto (`online-gate.js`), Solo geht auch als Gast. Einladungslinks `?join=<Code>` führen direkt in den Raum.
- **Dateien:** `logic.js` (Regeln, Generierung, Flood-Fill, Chording, `LocalRun` – Browser + Node), `match.js` (Regeln der
  Räume: Kartenfolge aus Seed + Schwierigkeit + Nummer, Punktevergabe, Ergebnis – Browser + Node), `board.js` (Darstellung +
  Eingabe: Maus, Touch mit Langdruck, Pinch-Zoom/Verschieben, gedrehte Anzeige großer Felder im Hochformat), `net.js` (Solo-
  RPCs per `fetch`, Realtime-Kanal `minesroom:<Code>`), `room.js` (Lobby, Host-Match, Countdown, Spielerleiste, Ergebnis),
  `game.js` (Bildschirme, Solo, gemeinsame Spielfläche; Räume übernehmen die Eingaben per `MinesApp.setController`).
  Wiederverwendet: Startmenü, Lobby (`games/shared/mp-lobby.js`: Code, Spieler, Einladen, Einstellungen rechts bzw. darunter),
  Online-Gate (Räume nur mit Konto, Solo auch als Gast), Social-Einladungen (`gameId: 'minesweeper'`).
- **Solo:** unverändert serverautoritativ (Konto + Verbindung + feste Schwierigkeit: `mines_act`, Runde lässt sich nach dem
  Neuladen fortsetzen) bzw. lokal (Gast/offline/eigene Größe). Das Solo-Menü zeigt eine laufende Runde als eigene Karte mit
  Knopf „Fortsetzen“, darunter mit Abstand „Neues Spiel“.
- **Räume (host-autoritativ, wie Poker, ohne Tabelle):** Der Ersteller hält den verbindlichen Zustand `ST` (Phase, Seed,
  `startAt`, `endAt`, Spieler, Ergebnis). Phasen: `lobby → loading → countdown → play → settling → end`. Alle Clients bauen
  die Karte aus dem Seed, melden `ready`; erst wenn alle bereit sind (max. 20 s, danach „weg“), setzt der Host `startAt` (3,5 s
  Countdown) und `endAt = startAt + Zeitlimit` (1–5 min). **Eine Zeitbasis:** alle Uhren richten sich nach der Host-Uhr
  (Ping/Pong, kleinste Laufzeit gewinnt); Eingaben sind erst ab `startAt` möglich. Jeder Zug trägt Spielernummer `seq`,
  Kartennummer und Zeitstempel in Host-Zeit; der Host nimmt nur `seq = ack + 1` an (doppelt/Lücke → ignoriert, der Absender
  wiederholt bis zur Bestätigung), verwirft Züge außerhalb `[startAt, endAt]` und Züge für eine alte Karte (`stale`). Nach
  `endAt` folgt eine Nachfrist von 2,5 s (`GRACE`) für Züge mit früherem Zeitstempel, danach ändert nichts mehr das Ergebnis.
  Clients rechnen ihre Züge mit denselben Funktionen (`match.js`) sofort selbst; das Ergebnis kommt vom Host.
- **Kartenrennen:** eine Karte für alle, gleicher automatisch aufgedeckter Startbereich (Mitte). Wer zuerst alle sicheren Felder
  aufdeckt, gewinnt sofort; Mine = ausgeschieden; alle ausgeschieden oder Zeit um = kein Sieger. Flaggen sind nur lokale Hilfen.
- **Minen auf Zeit:** fortlaufende Kartenfolge `makeCard(seed, diff, n)`; „Markieren“ bestätigt sofort: Mine = +1 (jede Mine nur
  einmal), sicheres Feld = Fehler, aufgedeckte Mine = Fehler. Fehler: Punkte der Karte verfallen, nächste Karte, Timer läuft
  weiter. Alle Minen bestätigt = Karte gelöst, Punkte fest, nächste Karte. Zeitablauf: laufende Karten-Punkte zählen mit.
  Meiste Punkte gewinnt, Gleichstand = Unentschieden; die Zahl gelöster Karten entscheidet nicht. Per Touch markiert nur der
  Modus-Schalter (kein Langdruck), damit nichts aus Versehen verbindlich wird.
- **Tests:** `npm run test:minesweeper-match` (Kartenfolge, Punktevergabe, Ergebnis – im CI-Check), `npm run test:minesweeper-logic`,
  `npm run test:minesweeper-sql` (Solo-Server), `npm run test:minesweeper-ui` (Solo: Größen, Maus/Touch/Zoom),
  `npm run test:minesweeper-room` (mehrere Browser-Clients: Räume über die Oberfläche, verzögertes Laden, Countdown, beide
  Spielziele, Zeitgrenzen, Doppel-/Spätzüge, Bildschirmgrößen; `PW_CHANNEL=chrome`, `--shots` für Bilder).

### Turbo Rush Evolution

`games/turborush-evolution/` – komplett neue Fun-Racer-Version von Turbo Rush (18.11.2026): prozedural generierte
3D-Strecken nach dem Vorbild echter Rennstrecken (eigener Grundriss-Generator; Höhenprofil, Kuppen, Steilkurven,
Tunnel, Talbrücken, Achterkurse mit Brückenkreuzung; Sprungschanzen vorerst aus), drei Landschaften im Low-Poly-Stil (seit 19.11.2026; Gelände mit harter Steigungsgrenze, ohne
Spitzen), Schwerkraft-Fahrphysik mit Arcade-Drift und Turbo, fünf Alltagsautos, neun eigene Items,
Solo gegen Bots und Mehrspieler über Supabase Realtime (ohne Tabelle, getrennt von `race_lobbies`). Das Original
bleibt unverändert; Evolution importiert nur dessen Streckengenerator lesend. ES-Module ohne Build wie
`games/turborush/src/`. **Vorerst nur in der DevArena** (`beta-guard.js`). Architektur, Algorithmen, Physik, Items,
Netzprotokoll und Prüfungen (`test:turborush-evolution-tracks`, `-drift`, `-ui`, `-mp`): [docs/TURBORUSH_EVOLUTION.md](docs/TURBORUSH_EVOLUTION.md).

### Turbo Rush (neu)

`games/turborush-next/` – komplett überarbeitetes Turbo Rush (19.11.2026): Zeitfahren im Trackmania-Stil auf echten
3D-Rennstrecken (Steilkurven, Kuppen, Brückenkreuzungen; Werbemauern, Kiesbetten, Boxengebäude im Low-Poly-Stil),
Checkpoints mit Zwischenzeiten, Bestzeit-Geist, Time Trial (3 Std / täglich / 7 Tage), Solo und Online-Lobbys mit
Geistern. Technik aus Turbo Rush Evolution, eigenständig kopiert. **Vorerst nur in der DevArena**; soll später das
bisherige Turbo Rush ersetzen (Bestenlisten starten dann neu). Details, Umstiegsplan und Prüfungen
(`test:turborush-next`, `-ui`): [docs/TURBORUSH_NEXT.md](docs/TURBORUSH_NEXT.md).

### Minigolf

`games/minigolf/` – 3D-Minigolf im Low-Poly-Stil (20.11.2026): jede Bahn wird seedbasiert aus Modulen erzeugt
(13 Bahnformen, 6 Themenwelten, 4 Schwierigkeiten) und erst nach Geometrie-Prüfung und Schuss-Simulation (Löser)
gespielt; Par aus dem Löser. Solo und Online-Versus über Supabase Realtime (Host-autoritativer Match-Zustand,
alle schlagen gleichzeitig, Bälle live, gemeinsamer Bahnwechsel, Reconnect), Einladungen über `SpioniroSocial`.
Keine Datenbank. **Vorerst nur in der DevArena** (`beta-guard.js`). Übergang Bahn ↔ Steg: Bande und Geländer laufen über wenige Stützpunkte auf die Höhe der Gegenseite aus (`nodeDist`/`topNode` in `render/courseMesh.js`), nie niedriger als der Ballradius. Anschluss an die Landschaft (20.11.2026): Das Gelände steigt außerhalb der Bande bis 0,06 unter die Spielfläche (`terrain.js`, Damm-Profil und Kappe), sodass die Bande aus dem Boden wächst und keine Böschungsplatte nötig ist; am Spalt ist die Abbruchkante geneigt und in Geländefarben, Bande und Schanzenwange laufen aus (`courseMesh.js`: `nodeDist`/`topNode`, `wallEnd`, `kickAhead`/`cheekD`). Prüfstand `test:minigolf-edges` (Gelände darf nie durch die Spielfläche ragen). Architektur, Algorithmen, Netzprotokoll,

Ränder (21.11.2026): Alles, was an das Gelände anschließt, richtet sich nach der *gezeichneten* Höhe (`buildTerrainMesh().heightAt`, gleiche Dreiecksteilung wie das Gitter; zwischen den Gitterpunkten oft tiefer als `height()`). Die Böschung neben der Bande ist ein Profil (`profileAt` in `courseMesh.js`): gerundete Schulter, aber jeder Punkt höchstens knapp unter dem gezeichneten Boden – sie kann nicht schweben und verschwindet, wo das Gelände höher liegt. Wo sie endet (Stufe, offene Kante, Brücke, Rampe), schließt `skirtCap` bis zum Boden; an Startecken und am Spalt dreht ein Fächer (`skirtFan`) im Bogen weiter, am Spalt stufenlos in die Schluchtwand (gleiche Form wie das Gelände dort: 0,3 unter der Kante, Steigung 1,3). Offene Kanten, Stirnflächen, Pfeiler und Rampenbretter reichen ebenfalls bis zur gezeichneten Höhe. Rampenmündung: Die Bande endet in Physik und Bild genau an den Rampenbrettern (`C.wallPart` aus `build.js`, Daten `side/ka/kb` in `spec.ramps`), ohne Auslaufen. Zonen (Eis, Sand, Wasser) werden als Raster in Bahnkoordinaten gezeichnet (`zoneTris`), nicht als Fächer – sonst zerfallen sie in Kehren. Prüfung: `npm run test:minigolf-edges`; Bildprüfung aller Formate: `node scripts/alpha-ui-formats.mjs`.
Prüfungen (`test:minigolf`, `test:minigolf-ui`, `test:minigolf-sync`, `test:minigolf-mp`) und Freigabeschritte: [docs/MINIGOLF.md](docs/MINIGOLF.md).

### Spioniro Rush

`games/rush/` – 3D-Endlosläufer im Low-Poly-Stil des Minigolfs (21.11.2026): drei Spuren, fünf Themenwelten mit
Übergangsbauwerken, Gegenzüge, Dächerwege, Schwebeplattformen, fünf Power-ups, Tagesmissionen, Erfolge, Agentenrang,
kosmetische Figuren/Outfits/Spuren. Jeder Streckenabschnitt wird vor dem Einbau mit der echten Spielphysik auf
Lösbarkeit geprüft (alle Startspuren, begrenzte Vorausschau). Bestenlisten über `supabase/schema/82_rush.sql`: Lauf-ID
mit Serverstartzeit, Punkte rechnet der Server, Plausibilitätsprüfung. **Vorerst nur in der DevArena** (`beta-guard.js`).
Architektur, Fairness-Regeln, Server-Prüfung und Tests (`test:rush`, `test:rush-sql`, `test:rush-ui`): [docs/RUSH.md](docs/RUSH.md).

### Skyward Defense

`games/skyward-defense/` – Tower Defense über schwebenden Inseln. Am 17.11.2026 neu entwickelt und am selben Tag
auf Nutzerwunsch erneut umgebaut („UI-, Gameplay- und Charakter-Rework“): Spielprinzipien nach dem Vorbild von
Bloons TD 6 (4 Turmkategorien, 3 × 5 Upgrades mit Kreuzpfad-Regel, Schichtgegner, manueller Wellenstart), aber eigene
Figuren, Namen, Grafik und Werte. Konzept, Bedienung, Balancing und Testergebnisse:
[docs/SKYWARD_DEFENSE.md](docs/SKYWARD_DEFENSE.md).
**Vorerst nur in der DevArena** (`beta-guard.js`, Zurück-Link → `/games/devarena/`), nicht im Hub und nicht in der
Sitemap. Für die Freigabe: Eintrag in `GAMES` (`index.html`), Sitemap, Guard-Script entfernen, `#backLink` auf `/`.

- **Aufbau (kein Build, `window.*`-Module, Ladereihenfolge wie in `index.html`):** `js/towers.js` (17 Verteidiger in
  4 Kategorien, 255 Upgrades, 2 Helden mit 10 Leveln, Schadensarten – einzige Datenquelle für Spiel, Shop, Panel, Info und Lexikon),
  `js/enemies.js` (11 Schichtstufen, 5 Zeppeline, Eigenschaften, Schwierigkeiten, 80 Wellen + Endlos),
  `js/maps.js` (6 Karten, ohne Häuser und Höhenrouten), `js/sim.js` (komplette Spiellogik ohne DOM, deterministisch,
  läuft auch in Node), `js/art.js` (prozedurale Figuren/Gegner/Icons, Sprite-Atlas), `js/render.js` (Einpassung des
  spielbaren Bereichs ohne Zoom, Kartenebene, Effekte, Effektsymbole), `js/audio.js` (nur Soundeffekte, keine Musik), `js/progress.js` (Fortschritt, Erfolge,
  Spielstände), `js/app.js` (Vollbild-UI, Shop, Upgrade-Panel, Skill-Tree, Eingabe, Spielschleife).
- **Umbau 3 (18.11.2026):** Minigun mit Dauerfeuer und wachsender Streuung, vier neue Verteidiger, zwei Helden mit
  automatischem Level-Aufstieg, Effektsymbole mit Erklärung, Upgrade-Optik (Bankgebäude, neues Zelt, keine Bodenscheiben),
  Spielfeld ohne Zoom. Entscheidung: `multi` in den Turmdaten bedeutet *zusätzliche* Geschosse (Fehlerkorrektur);
  Preisfaktoren der Schwierigkeiten wurden daraufhin angehoben. Details: [docs/SKYWARD_DEFENSE.md](docs/SKYWARD_DEFENSE.md) Abschnitt 10.
- **Konto:** Fortschritt als Dokument `skyward` in `account_game_states` über `games/shared/account-game-sync.js`
  (Schema `71_account_game_state.sql` um `skyward` + Dokumentprüfung erweitert, Migration
  `supabase/migrations/20261117180000_skyward_progress.sql`, auf dem Raspberry Pi eingespielt am 17.11.2026, Backup
  `~/backups/spioniro-skyward-progress-2026-11-17.dump`). Laufende Missionen werden nach jeder Welle lokal gesichert.
- **Prüfungen:** `npm run test:skyward-ui` (Browser, 231 Prüfungen: die 23 Prüfpunkte des Reworks – u. a. kein automatischer
  Wellenstart, Einpassung ohne Abschneiden, HUD oben rechts, separates Upgrade-Panel, horizontaler Skill-Tree,
  Schichtsystem, Touch, Bildrate unter Last – plus Speichern/Fortsetzen, Fähigkeiten, Sieg/Endlos),
  `npm run test:skyward-sql` (Dokumentprüfung + Sync-RPC, Rollback), `npm run skyward:balance` (KI-Simulationen aller
  Karten × Schwierigkeiten × Strategien; `--metrics` für DPS-/Kosten-Tabellen, `--endless`, `--leaks`, `--verbose`).

### Bann-System

Drei Arten, gesetzt in der Admin-Konsole (Accounts → Details → „Sperren & Bann“, RPC `admin_console_set_account_ban`;
mit Account-Code als Dev: `account_admin_set_ban`). Backend `supabase/schema/77_account_bans.sql`, Spalten in
`accounts` (`schema/00_core.sql`), Migration `supabase/migrations/20261115210000_account_bans.sql`. Optionaler Grund
(max. 200 Zeichen) wird dem Spieler angezeigt. Dev-Accounts sind geschützt. Jede Aktion steht in `account_admin_audit`.

- **Namensbann (`ban_name`):** `display_name` wird zu „Player“ + 5 Zufallsziffern, der alte Name steht in `ban_name_prev`
  (auch in `casino_scores` und den Tagesantworten der Schätzfragen angepasst). Anmelden geht weiter, sonst ist der Account
  unbenutzbar: `_social_require_account` (damit fast alle RPCs) und `account_save` lehnen mit „name ban“ ab. Im Browser
  zeigt `ban-ui.js` ein Vollbild **„Name ändern“** (Seite dahinter `inert`). `account_change_name` hebt den Bann auf, ohne
  7-Tage-Wartezeit, lehnt aber den alten Namen, „Player…“ und denselben Namen mit anderen Ziffern/Zeichen ab. Danach gilt die
  Wartezeit wieder. Hebt der Admin den Bann auf, kommt der alte Name zurück.
- **Bestenlisten-Bann (`ban_leaderboard`):** `private.purge_account_records` löscht alle Rekorde: Profil-Highscores
  (Casino, Suika …), Casino-Eintrag, Turbo-Rush-Zeiten und Turnier-Einträge, Block-Boom-/2048-Rekord und beendete Partien,
  beendete Geo-Partien, gewonnene Solitär-Partien, Minesweeper-Statistik sowie die Daily-Ergebnisse von Schätzfragen, Wordle und Sudoku.
  Laufende Partien bleiben. Danach blenden alle Bestenlisten den Account aus (Filter auf `ban_leaderboard` in
  Block Boom, 2048, Minesweeper, Geo, Schätzfragen, Wordle, Sudoku, Solitär, Turbo Rush; Gebannte können kein Turnier gewinnen).
  `accounts.highscores` bleibt per Trigger leer. Spielen bleibt möglich, der Spieler sieht nur einen wegklickbaren Hinweis.
  Beim Aufheben kommen gelöschte Rekorde nicht zurück.
- **Sperre (`locked`):** kein Login, keine RPCs. `account_login` meldet „Account gesperrt“ mit dem Grund im `DETAIL`,
  aber erst nach richtigem Code. `ban-ui.js` zeigt ein Vollbild mit Grund, „Erneut prüfen“ und „Abmelden“.
- **Browser:** `account.js` hält den Zustand (`SpioniroAccount.getBan()`) und lädt `ban-ui.js` erst bei einem Bann nach.
  Die Sperre erzwingt immer der Server, der Bildschirm erklärt sie nur.
- **Tests:** `npm run test:account-bans-sql` (alle drei Arten, Löschen, Ausschluss aus Listen, Namensregeln, Audit;
  Transaktion mit Rollback, `--with-migration` für den Trockenlauf), `npm run test:account-bans-ui` (Playwright,
  Server simuliert: Bildschirme, Admin-Konsole).

### Schach: Partieanalyse (verifizierte Konten)

Im echten Spiel `games/chess/` erhalten Konten mit der Rolle Verifiziert, Supporter oder Dev nach dem Spielende ein
Popup wie bei Chess.com (Ergebnis, Genauigkeit, Schnellanalyse mit Symbolen, Analyse/Revanche/Zur Lobby) und auf Klick die
ausführliche Analyse. Gerechnet wird mit Stockfish 19 Lite direkt im Browser (`local-analysis.js`, `stockfish/`); andere
Konten sehen den bisherigen Ergebnisdialog ohne Analyse. Details: `games/chess/README.md`, Test `test:chess-review`.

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

## SEO und Sicherheit (Stand 2026-11-24)

Vollständige Prüfung einer 33-Punkte-Liste mit Umsetzung, Rollout-Reihenfolge,
offenen Handgriffen und Folgeaufgaben: **[docs/SEO_UND_SICHERHEIT.md](docs/SEO_UND_SICHERHEIT.md)**.
Die wichtigsten Regeln für die Weiterentwicklung:

- **Konto-Codes** nur über `private.code_matches(code_hash, code)` vergleichen
  (Fehlversuch-Bremse, SEC-001). `ci:check` findet direkte `crypt`-Vergleiche.
- **Raumtabellen** von UNO, Turbo Rush und Schach nur lesen; geschrieben wird über
  RPCs (`85_sicherheit.sql`, SEC-003).
- **Neue Seite/neues Spiel:** in `scripts/seo-pages.mjs` eintragen und `npm run seo:sync`
  ausführen (Titel, Meta, Vorschaubild, JSON-LD, H1, noscript, Hub-Liste, Sitemap).
  Die Blöcke `<!-- seo:… -->` nie von Hand ändern.
- **Interne Dateien** (Doku, SQL, Skripte, Archive) sind per `netlify.toml` gesperrt;
  `npm run check:public` meldet neue, die noch fehlen.
- **404:** `404.html`; es gibt keinen Fallback mehr auf die Startseite.
- **Backups:** `scripts/pi-backup.sh` läuft täglich per Cron auf dem Pi (14 Tages-, 8 Wochenstände).
- **Live:** Migrationen `20261124120000_sicherheit_teil1.sql` und `…_teil2.sql` am 24.11.2026
  auf dem Pi eingespielt, Website v345 veröffentlicht.

## yountis.de: Lernkarten-Startseite (Stand 2026-12-04)

- yountis.de liefert dieselbe Website wie spioniro.de aus, auf eigener Domain (Konten-Anmeldung und
  lokale Spielstände sind daher pro Domain getrennt; Backend bleibt `api.spioniro.de`).
- „/“ zeigt die Lernseite `yountis/index.html` (Lernkarten, Zahnrad oben rechts → „Spioniro“, beim
  ersten Besuch 7 s Anleitung). „/spiele“ ist der Spielehub; `privacy.js` macht daraus in der
  Adresszeile „/“.
- Jeder neue Besuch beginnt auf der Lernseite – auch direkte Spieladressen, Einladungslinks
  (das Ziel öffnet sich nach dem Zahnrad) und Neuladen der Startseite. Spioniro-Seiten sind nur
  mit `sessionStorage` „yt_spiele“ (setzt das Zahnrad) und Referrer von yountis.de offen; Neuladen
  innerhalb eines Spiels bleibt im Spiel. Interne Wege nach „/“ führen wieder in den Hub.
- Titel, Icon, Beschreibung und Farbe im Browser tauscht der erste Block in `privacy.js` – neue
  öffentliche Seiten müssen `privacy.js` im `<head>` laden.
- Domain-Regeln: `netlify.toml`, Abschnitt 0. Kein Service Worker auf yountis.de.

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

- Schach-Spielkopie mit direkt integrierter Auswertung unter `/games/chess-lab/`, verlinkt in der DevArena. Lokale Partien und dieselben Bots wie im Original; Auswertung auf demselben Brett mit Stockfish 19 Lite direkt im Browser (WebAssembly, `local-analysis.js`); der Pi-Dienst dient nur noch als Rückfall. Nach Spielende erscheint ein Popup wie bei Chess.com (Ergebnis aus Spielersicht, Genauigkeit, Schnellanalyse mit Symbolen, Profil „quick“) mit Analyse / Revanche / Zur Lobby; Schließen zeigt das Brett; die ausführliche Analyse („standard“) startet erst auf Klick, Berichte werden pro Konto wiederverwendet. Produktionsräume, Bot-Siege und Spieloptionen sind getrennt. `test:chess-lab` prüft Spielende → Kurzauswertung → Brett ansehen / Analyse, „Nächster“, Desktop-/iPad-/Handy-Layout, Kontotrennung und unveränderte Originaldateien. Details: `games/chess-lab/README.md`.
- Schach-Partieanalyse als DevArena-Test unter `/games/chess-analysis/`: eigene Oberfläche, serverseitig Stockfish 19 mit python-chess 1.11.2 auf dem Pi. Das normale Schachspiel bleibt unverändert. `test:chess-analysis-backend` und `test:chess-analysis-ui` prüfen echte Analysen, Rollen, Varianten, Mobilansicht und Wiederherstellung im selben Konto. Architektur, Bewertungsgrenzen, Lizenzen und Betrieb: `server/chess-analysis/README.md`. Der isolierte Backenddienst ist aktiv; Frontend-Dateien sind lokal vorbereitet.
- Lobby-Freundschaftssymbole und kontogebundener Raum-Wiedereinstieg: `test:player-profiles` prüft ausgeblendete Freundschafts-/Anfragesymbole in neun Spielen. Spioniro, Zeichnen & Raten und Bilderpost übernehmen beim erneuten Beitritt den bestehenden eigenen Platz; das alte Gerät verliert den Raumzugriff. `test:room-reentry` prüft getrennte Browser, Neuladen und Browser-Zurück gegen das Pi-Backend mit temporären Konten; `test:room-reentry-live` prüft die SQL-Rechte und volle/laufende Räume mit ROLLBACK. Schema `72_room_reentry.sql` ist auf dem Pi aktiv; die Website-Dateien sind lokal vorbereitet.
- Geräteübergreifende Speicherung, neu ergänzte Schachbot-Siege und verbleibende lokale Spielstände/Einstellungen: [Synchronisierungsübersicht](docs/SYNCHRONISIERUNG.md).
- Vollständige Sudoku-Bretter mit Zahlen, Notizen, Zeit und Rückgängig sowie persönliche Spioniro-Wortlisten, Spieler und Vorgaben: gemeinsamer Konto-Abgleich in `games/shared/account-game-sync.js`, Schema `71_account_game_state.sql` auf dem Pi aktiv. `test:personal-sync` prüft zwei Browser gegen einen lokalen Server (URL als Argument), `test:personal-sync-live` die SQL-Rechte mit ROLLBACK und `test:personal-sync-backend` die öffentliche API mit temporären Konten.

- Rechtstexte, öffentliche Betreiberkonfiguration und offene rechtliche/technische Punkte: [Rechtliche Freigabeliste](docs/RECHTLICHE_FREIGABE.md). Die Seiten sind bis zum Ergänzen und Prüfen der Angaben ausdrücklich Entwürfe. `npm run legal:render` übernimmt Angaben statisch, `npm run legal:check` prüft den Ausfüllstatus; `npm run test:legal` prüft Darstellung und Navigation lokal auf Port 3000.
- `npm run ci:check`: Pflichtdateien, JSON und JavaScript-Syntax; außerdem `check:public`
  (keine internen Dateien öffentlich), `seo:check` (SEO-Blöcke und Sitemap aktuell),
  `db:check` und „keine Code-Prüfung ohne Fehlversuch-Bremse“.
- `npm run security:check`: öffentliche Konfiguration und getrackte Texte.
- `npm run db:check`: Konsistenz des generierten SQL-Setups.
- `npm run test:security-sql` / `test:security-migration` / `test:turborush-rpc`:
  Fehlversuch- und Registrierungs-Bremse, Raum-RPCs, Migration auf altem DB-Stand,
  Turbo Rush ohne direkte Tabellenzugriffe (Details: [docs/SEO_UND_SICHERHEIT.md](docs/SEO_UND_SICHERHEIT.md)).
- `node scripts/measure-load.mjs [url]`: Ladezeiten (FCP, LCP, load; Desktop und mobil 4G).
- `npm run test:smoke`: Casino-Layout-Smoketest (früher `_tt.mjs`, jetzt `scripts/smoketest.mjs`, Port 3000).
  Meldet derzeit 3 veraltete Erwartungen aus der Zeit vor dem Casino-Umbau (TEST-002 in
  [docs/SEO_UND_SICHERHEIT.md](docs/SEO_UND_SICHERHEIT.md)).
- Spielbezogene Browserprüfungen stehen als `test:*`-Skripte in `package.json`.
  Eine lokale Test-URL kann als Argument übergeben werden.
- Wordle: Tageswechsel und Hub-Countdown verwenden `Europe/Berlin`. `games/wordle/daily.js` gleicht eingegebene Wörter und Endergebnisse im selben Konto geräteübergreifend ab; Wordle ist ausschließlich deutschsprachig. Die lokale, versionierte CC0-Wortliste aus `marekventur/spielwoerter` umfasst seit 15.11.2026 9.774 erlaubte Ratewörter und 1.370 Lösungswörter (Schema 2: Ä/Ö/Ü → AE/OE/UE, ß → SS, Lösungen nur ohne Umlaut; Lösungen zusätzlich nach Hunspell, Wortschatz Leipzig, Häufigkeit und redaktioneller Prüfung). Herkunft, Kriterien und Update-Anleitung stehen in `games/wordle/data/README.md`, die Auswertung doppelter Buchstaben in `games/wordle/score.js`. `words:wordle` aktualisiert den Bestand, `test:wordle-words` prüft Daten und Spiel. `supabase/schema/69_wordle_progress.sql` ist auf dem Raspberry Pi aktiviert. `test:wordle-sync` prüft getrennte Browser, Tageswechsel und Offline-Wiederaufnahme; `test:wordle-sync-live` prüft SQL und Kontolöschung mit ROLLBACK; `test:wordle-backend` prüft die öffentliche API und entfernt seine Testkonten. Die Wordle-Freundesliste im Tagesergebnis verwendet seit 2026-11-16 dieselben Bestenlisten-Zeilen wie Geo, Block Boom, 2048 und Schätzfragen (Medaille für Rang 1–3, Profilbild + Name, „Du“-Marke, Ergebnis rechts; gleiche Versuche = gleicher Rang, Nicht-Gelöste ohne Medaille am Ende); `wordle_daily_friends` liefert dafür zusätzlich `username` und `avatar` (Migration `20261116100000_wordle_daily_avatar.sql`, auf dem Raspberry Pi eingespielt). Sudoku zeigt die Freundesbestenliste ausschließlich im abschließenden, wieder aufrufbaren Ergebnisdialog. Die geänderten Website-Dateien sind seit 02.12.2026 auf Netlify veröffentlicht (v368).

Die Untersuchung und Bereinigung der früheren Dokumentationskopplung ist in
[OBSIDIAN_ENTKOPPLUNG.md](OBSIDIAN_ENTKOPPLUNG.md) dokumentiert.
