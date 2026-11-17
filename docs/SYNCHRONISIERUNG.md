# Geräteübergreifende Speicherung

Stand: 12. November 2026. Geprüft wurden die Speicherzugriffe und ihre Serveranbindung im aktuellen Repository. Die Datenbankfunktionen für Wordle, Schachbot-Siege, vollständige Sudoku-Spielstände und persönliche Spioniro-Daten sind auf dem Raspberry Pi aktiv. Die zugehörigen Website-Dateien sind lokal vorbereitet; eine Veröffentlichung auf Netlify wurde nicht durchgeführt.

## Schachbots: jetzt ergänzt

Im selben Konto werden besiegte Bots und die Anzahl neuer Siege zwischen Geräten abgeglichen. Die Auswahl lädt beim Öffnen, nach Anmeldung, bei Rückkehr zur Seite und regelmäßig im sichtbaren Tab nach. Offline erzielte Siege bleiben lokal und werden bei der nächsten erfolgreichen Verbindung übertragen. Konten haben getrennte Speicherplätze; der Besitzer einer laufenden Bot-Partie bleibt auch bei einem Kontowechsel erhalten. Nicht zugeordnete Gast-Siege werden beim Anmelden einmalig übernommen.

Die alten `chessBotWins`-Zähler enthielten weder Konto- noch Partie-IDs. Sie werden einmalig dem zuerst verwendeten Konto bzw. zunächst dem Gast zugeordnet. Aus mehreren alten Browserständen zählt je Bot der größte vorhandene Zähler. Eine genaue Addition aller historischen Siege ist mangels Partie-IDs nicht möglich, ohne möglicherweise dieselben Siege doppelt zu zählen. Die „besiegt“-Markierungen bleiben erhalten. Neue Siege werden durch eigene, monoton steigende Gerätezähler exakt zusammengeführt; wiederholte Anfragen addieren sie nicht erneut.

Technik: `games/chess/bot-progress.js`, `supabase/schema/70_chess_bot_progress.sql`, Migration `20261112161717_chess_bot_progress.sql`. Tabellenzugriff ist für öffentliche API-Rollen gesperrt; der RPC prüft die vorhandenen Konto-Zugangsdaten. Die Kontolöschung entfernt beide Zählertabellen per Fremdschlüssel-Kaskade.

Geprüft mit `test:chess-progress`, `test:chess-progress-live`, `test:chess-progress-backend` und `test:chess-bots-ui`: echtes Matt, zwei Geräte, Altbestände, Offline-Siege, erneute Anfragen, Konto- und Gastwechsel, Eingabeprüfung, API-Zugriff und Löschung. SQL-Tests laufen mit ROLLBACK; die öffentlichen API-Tests entfernen ihre temporären Konten.

## Sudoku und Spioniro: jetzt ergänzt

Sudoku synchronisiert Daily und Zufallsrätsel einschließlich Vorgaben, Lösung, eingetragener Zahlen, Notizen, Zeit, ausgewähltem Feld, Notizmodus, Abschlussstatus, Schwierigkeit, Fehler-Markierung und bis zu 40 Rückgängig-Schritten. Dieselben Rätsel sind auf anderen Geräten über das Menü fortsetzbar. Neustart und Löschen werden übertragen; ein alter, bereits abgeglichener Stand kann gelöschte Zahlen oder Rätsel nicht wieder einspielen. Die Daily-Freundesliste bleibt auf den abschließenden Ergebnisdialog beschränkt.

Getrennte Feldänderungen werden zusammengeführt. Für Notizen werden hinzugefügte und entfernte Zahlen berücksichtigt. Die Zeit wird beim Zusammenführen nicht doppelt addiert. Widersprüchliche Änderungen am selben Feld verwenden den zuletzt übertragenen Wert; vorherige Stände bleiben über „Gesicherte Stände ansehen“ in den Einstellungen wiederherstellbar. Ein Neustart hat Vorrang vor weiteren Änderungen am vorherigen Rätselstand. Rückgängig-Verläufe, die durch zusammengeführte Änderungen fremde Eingaben überschreiben würden, werden verworfen. Bereits vorhandene Browserstände werden beim ersten Einsatz einmalig einem Konto bzw. zunächst dem Gast zugeordnet.

Spioniro synchronisiert die persönliche Wörter- und Kategorienbibliothek, Kategorieauswahl, lokale Spielerlisten, Spionanzahl, Zeitvorgabe, eigene Spion-/Zeit-Presets sowie Hinweis- und Abstimmungsoptionen. Parallel hinzugefügte Wörter und Spieler werden zusammengeführt; Löschungen und Umbenennungen werden berücksichtigt. Auch bearbeitete Standardkategorien werden beim Spielen tatsächlich verwendet und gelöschte Standardkategorien beim Neuladen nicht wieder eingesetzt. Der Abgleich wird während einer laufenden Offline-/Online-Runde aufgeschoben, damit die aktuelle Rollenverteilung und Runde stabil bleiben; die persönliche Konfiguration wird im Setup abgeglichen. Die aktive Offline-Runde selbst wird damit nicht als geräteübergreifende Partie fortgesetzt. Online-Räume behalten ihren bestehenden Server-Abgleich.

Beide Bereiche verwenden getrennte Speicherplätze pro Konto, eine lokale Warteschlange und serverseitige Versionsprüfung. Noch nicht übertragene Änderungen werden nach der nächsten Verbindung erneut versucht. Sicherungskopien bleiben auf dem Gerät, auf dem ein Konflikt festgestellt wurde. Die Kontolöschung entfernt die neuen Serverdokumente per Fremdschlüssel-Kaskade.

Technik: `games/shared/account-game-sync.js`, `games/sudoku/sync.js`, `games/spioniro/profile-sync.js`, `supabase/schema/71_account_game_state.sql`, Migration `20261112163718_sudoku_spioniro_full_sync.sql`. Geprüft mit `test:personal-sync`, `test:personal-sync-live`, `test:personal-sync-backend` und dem bestehenden Sudoku-Test. Die SQL-Tests werden zurückgerollt; die öffentlichen API-Tests löschen ihre Testkonten.

## Raum auf einem anderen Gerät fortsetzen

Spioniro, Zeichnen & Raten und Bilderpost verwenden jetzt einen kontogebundenen
Wiedereinstieg. Mit demselben Konto den Raumcode oder Einladungslink auf dem
neuen Gerät öffnen: Der vorhandene Spielerplatz erhält einen neuen lokalen
Zugangsschlüssel. Spieler-ID, Hoststatus, Punkte, Rolle und bereits auf dem
Server gespeicherte Rundendaten bleiben erhalten. Auch eine volle Lobby oder
laufende Runde blockiert diesen bestehenden Platz nicht. Neue Spieler bleiben
an Kapazität, Spielphase und gegebenenfalls Host-Freigabe gebunden.

Das alte Gerät beendet seine Raumsitzung bei der nächsten Statusprüfung. Es
übernimmt den Platz nicht automatisch zurück. Eine noch offene Spioniro-Anfrage
kann ebenfalls auf dem neuen Gerät fortgesetzt werden; sie bleibt ohne Freigabe
des Hosts offen. Neuladen und Browser-Zurück stellen eine gespeicherte Sitzung
wieder her. Dafür muss das Konto-Profil im Browser noch nicht fertig geladen
sein: Der Server prüft die gespeicherten Zugangsdaten und die Spieler-ID direkt.
Ein anderes Konto kann den Platz nicht übernehmen.

Raumcodes werden damit nicht automatisch auf alle Geräte verteilt. Noch nicht
abgeschickte Zeichnungen oder Texte bleiben lokale Entwürfe. Die übrigen Spiele
behalten ihre jeweils vorhandenen Beitrittswege.

Technik: `games/shared/room-session.js`, `supabase/schema/72_room_reentry.sql`,
Migration `20261112171234_account_room_reentry.sql`. Die Backend-Funktionen sind
auf dem Pi aktiviert; die Website-Dateien sind weiterhin lokal vorbereitet.
`test:room-reentry-live` prüft Kontorechte, Tokenwechsel, Rollen, volle Räume und
offene Anfragen mit ROLLBACK. `test:room-reentry` prüft echte getrennte Browser,
Neuladen und Browser-Zurück mit temporären Konten. Die bisherigen Draw- und
Bilderpost-Tests verwenden jetzt ebenfalls echte temporäre Konten.

Lobby-Freundschaft: Der zentrale Renderer zeigt ausschließlich die Aktion zum
Hinzufügen an. Bei bestehenden Freundschaften und offenen Anfragen sind weder
Knopf noch Haken oder Uhr sichtbar. Entfernte Freundschaften machen die Aktion
ohne erneuten Lobby-Aufbau wieder verfügbar. `test:player-profiles` prüft dies
in neun Spielen.

## Noch nicht oder nur teilweise synchronisiert

| Bereich | Was lokal bleibt | Was bereits auf dem Server liegt / Einschränkung |
| --- | --- | --- |
| Skyward Defense | Die laufende Mission (Stand nach der letzten abgeschlossenen Welle, `skyward2.mission.<Konto>`) | Seit 17.11.2026 wird der dauerhafte Fortschritt (Kartenmedaillen, Endlos-Bestwerte, Herausforderungen, Erfolge, Statistik, Optionen; das Feld `skins` bleibt seit dem Umbau leer, wird aber für die Server-Prüfung mitgeschickt) als Kontodokument `skyward` über `games/shared/account-game-sync.js` abgeglichen (Schema 71, auf dem Pi aktiv). Quelle: `games/skyward-defense/js/progress.js`. |
| Casino-Verlauf | Die letzten 100 Runden und daraus berechnete lokale Verlaufsstatistiken | Konto-Guthaben und Casino-Highscore werden separat übertragen. Der Verlauf selbst hat keinen Server-Abgleich. Quelle: `games/casino/shared/history.js`, `casinoHistoryV1`. |
| Mines | Karriere-Statistiken und freigeschaltete Mines-Erfolge | Cashout-/Bestenlistenwerte sind davon getrennt. Quelle: `games/casino/mines/minesAchievements.js`, `minesStatsV1`. |
| Aktuelle lokale Spielrunden | Einzelspieler-/Offline-Partien, etwa eine laufende Schachbot-, lokale Schach-, Quoridor- oder Suika-Partie und einzelne Casino-Runden | Manche Runden existieren nur im Arbeitsspeicher und werden nicht einmal vollständig nach einem Neuladen wiederhergestellt. Die Schachbot-Siegmarkierung bzw. ein Suika-Bestwert ist davon getrennt. Ein Online-Raum ist ein anderer Speicherweg. |
| Block Boom | Gastpartien, freie/offline gestartete Partien, lokale Statistik und lokale Sicherungs-/Konfliktkopien | Offizielle Kontopartien und die zugehörigen Serverstatistiken haben bereits einen Abgleich. Ein rein lokaler Ersatzstand ist nicht automatisch eine gewertete Serverpartie. Quellen: `games/blockboom/game.js`, `store.js`, `leaderboard.js`. |
| Solitaire | Gastpartien, freie lokale Partien, lokale Ergebnisse sowie Sicherungs-/Konfliktkopien | Offizielle Kontopartien und Serverergebnisse werden abgeglichen. Die lokale Statistik kann zusätzliche freie Partien enthalten, die auf einem anderen Gerät fehlen. Quellen: `games/solitaire/game.js`, `store.js`, `net.js`. |
| Schiffe versenken | Browserkopie der eigenen Flottenaufstellung und bekannter versenkter Schiffe sowie Platzierungshinweis | Der Online-Raum und die serverseitige Trefferauswertung sind vorhanden. Die Oberfläche lädt diese eigene Brettkopie beim Wiederaufruf jedoch aus `battleShips:<Raum>` / `battleSunk:<Raum>`, was einen Gerätewechsel einschränkt. Quelle: `games/battleships/game.js`. |
| Color Clash / UNO, Memory und Gastnamen | Lokale Spielerlisten, Spielregeln/Vorgaben und zuletzt benutzte Gastnamen/-Emojis | Aktuelle Online-Räume und Kontoprofilnamen sind separat angebunden. Persönliche lokale Vorgaben werden nicht als Konto-Einstellung abgeglichen. Quellen: `games/uno/index.html`, `games/memory/game.js`, `chessName`, `battleName`, `pokerName` usw. |
| Turbo Rush | Autofarbe, FPS-Limit, Tastenzuordnung, Größe/Position der Touchsteuerung, Minimap und HUD | Zeitfahren-/Turnierergebnisse und Multiplayer-Räume haben Serveranbindung. Noch nicht erfolgreich hochgeladene Zeitfahren liegen zunächst nur in der lokalen Warteschlange. Quellen: `games/turborush/game.js`, `index.html`, `time-trial.js`. |
| Allgemeine Darstellung und Bedienung | Farbwelt, Ton, Lautstärke, Animationen, Muster, Haptik, Stifthinweise, Hub-Kategorie und Casino-Layout | Kein Konto-Abgleich dieser Geräteoptionen gefunden. Quellen: `cartoon.js`, `index.html`, `theme-guard.js`, `games/casino/shared/casino-chrome.js`. |
| Spieloptionen | Schach-Brett/Figuren, Uhrvorgaben, Zuglistenanzeige und zuletzt gewählter Bot/Farbe; letzter Blackjack-Einsatz | Wordle ist ausschließlich auf Deutsch verfügbar; der deutsche Tagesstand und die besiegten Schachbots werden unabhängig davon übertragen. Quellen: `games/wordle/game.js`, `games/chess/game.js`, `games/casino/blackjack/game.js`. |
| Freigeschaltete Hintergründe | Welcher Secret-Hintergrund gerade als aktiv ausgewählt ist | Die Berechtigung/Freischaltung liegt am Konto, die Auswahl nur unter `spioniroSecretBackground`. Quelle: `platform-features.js`. |
| Benachrichtigungsanzeige | Stummschaltung, bereits eingeblendete Popups/Belohnungshinweise und lokal ausgeblendete Wiedereinstiegshinweise | Nachrichten, Freunde, Einladungen, Belohnungen und serverseitige Lesemarkierungen sind davon getrennt. Quelle: `social.js`. |

Zusätzlich bleiben Geräte-/Gastkennungen, lokale Raumtokens, Login-Zustand, Admin-Sitzung, Bildcaches und andere kurzlebige Hilfsdaten auf dem jeweiligen Gerät. Ein lokal gespeicherter Token oder Cache bedeutet nicht, dass der gesamte zugehörige Online-Spielraum nur lokal gespeichert wäre. Der automatische Wiedereinstieg ist je Spiel gesondert implementiert und kein allgemeiner Konto-Spielstandabgleich.

## Bereits mit Konto bzw. Server angebunden

- Kontoprofil, Anzeigename, Avatar, Freischaltungen, Freunde, Nachrichten und Einladungen.
- Casino-Guthaben und Konto-Highscores für Casino/Suika.
- Turbo-Rush-Zeitfahren und Turnierergebnisse nach erfolgreichem Upload.
- Tagesfortschritt und Antworten der Schätzfragen.
- Deutsche Wordle-Tageswörter, eingegebene Versuche und Endergebnis; der Hub nutzt denselben Stand. Alte englische Daten werden nicht mehr abgerufen.
- Vollständige Sudoku-Daily-/Zufallsrätsel sowie Daily-Endzeiten.
- Persönliche Spioniro-Wörter, Kategorien, Spielerlisten und Spielvorgaben.
- Offizielle Block-Boom- und Solitaire-Partien.
- Schachbot-Siege mit diesem Update.

Diese Liste beschreibt die implementierten Speicherwege. Sie garantiert keine Übertragung, solange das Gerät offline ist, eine Anfrage fehlschlägt oder die aktualisierte Website-Version noch nicht veröffentlicht wurde. Als nächste größere Fortschrittslücke bleiben die Mines-Erfolge; bei Skyward Defense bleibt nur die laufende Mission gerätegebunden.
