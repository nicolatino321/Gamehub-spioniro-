/**
 * changelog.js – Versionsverlauf der Plattform (Einstellungen → „Versionsverlauf“).
 *
 * Die Versionsnummer ist die Cache-Version des Service Workers (sw.js: 'spy-platform-vNNN'); sie wird bei jedem
 * Ausliefern hochgezählt. Wer sw.js hochzählt, ergänzt hier einen Eintrag (scripts/check-changelog.mjs prüft das in `npm run ci:check`).
 *
 * Eintrag: { v: höchste Version, from?: niedrigste Version (bei zusammengefassten Updates), date: 'JJJJ-MM-TT', title, items: [[Art, Text], …] }
 *   Art: 'neu' = neues Spiel/Feature · 'update' = Verbesserung · 'fix' = Fehlerbehebung · 'beta' = nur in der DevArena
 * Neueste zuerst. Texte für Spieler: kurz, ohne Technik.
 */
(function () {
  'use strict';
  var ENTRIES = [
    { v: 370, date: '2026-12-05', title: 'Minigolf: Ballspur direkt am Ball wählen', items: [
      ['neu', 'Minigolf: Der Stift unten rechts am Ball öffnet die Auswahl deiner Ballspur – in der Solo-Einrichtung und in der Lobby.'],
      ['neu', 'Minigolf: Die gewählte Spur strömt in der Ball-Anzeige durchgehend aus dem Ball.'],
      ['update', 'Ballspuren wählst du nur noch im Minigolf, nicht mehr unter „Level & Belohnungen“.'],
      ['fix', 'Minigolf: Der grüne Streifen oben in der Ball-Anzeige ist weg.'],
    ] },
    { v: 369, date: '2026-12-05', title: 'GeoGuessr mit Einstellungen und echtem Zufall, Minigolf-Mix, Admin', items: [
      ['neu', 'GeoGuessr: Unter „Spielen“ wählst du Karte (Welt oder Europäische Union), Orte, 3, 5, 10 oder endlos viele Runden, Bewegung (auch ohne Bewegen oder NMPZ) und ein Zeitlimit. Für die Bestenliste zählen 5 Runden auf der Weltkarte.'],
      ['neu', 'GeoGuessr: „Echter Zufall“ – über 3.000 zufällig gewürfelte Stellen, auch weit weg von jeder Stadt. „Gemischt“ kombiniert sie mit stadtnahen Orten.'],
      ['neu', 'GeoGuessr: Die Europäische Union gibt es auch in der Lobby unter „Karte“.'],
      ['update', 'GeoGuessr: Im Daily ist die Freundesliste übersichtlich – mit Platzierung zum Scrollen, deine Zeile bleibt sichtbar. Die Karte zeigt dich und die 5 Besten; tippe jemanden an, um genau diesen Tipp zu sehen.'],
      ['fix', 'GeoGuessr: Dieselben Stellen kommen nicht mehr ständig wieder. Das Spiel merkt sich, was du zuletzt gesehen hast.'],
      ['fix', 'GeoGuessr: Ohne Account wird die Entfernung jetzt zur gezeigten Stelle gemessen (vorher oft zur Stadtmitte).'],
      ['update', 'GeoGuessr: Über 200 neue Orte in der EU.'],
      ['update', 'GeoGuessr: Ist im Solo die Zeit um, wird nur das Straßenbild verdeckt – deinen Pin kannst du trotzdem noch setzen und abgeben.'],
      ['fix', 'GeoGuessr: Die Karte startet jede Runde klein, auch auf dem Handy.'],
      ['fix', 'GeoGuessr: Das Daily zeigt allen dieselben Orte mit derselben Startblickrichtung. Ist Street View kurz gestört, kannst du es erneut versuchen, statt einen anderen Ort zu bekommen.'],
      ['update', 'Minigolf: Bei „Gemischt“ wählst du direkt in derselben Reihe, welche Schwierigkeiten oder Themenwelten dabei sind – sie leuchten grün. Ein eigenes Auswahlfeld gibt es nicht mehr.'],
      ['update', 'Minigolf: Bei der Themenwelt ersetzt „Gemischt“ das bisherige „Zufällig“. Die Erklärtexte unter Schwierigkeit und Themenwelt sind weg, das Fenster springt nicht mehr.'],
      ['update', 'Die Rolle „Developer“ heißt jetzt überall „Admin“, auch auf dem Profil.'],
      ['neu', 'Admins haben automatisch jede Belohnung: alle Bälle, Spuren, Queues, Rahmen und Extras aus Secret-Codes.'],
    ] },
    { v: 368, date: '2026-12-01', title: 'Minigolf-Mix nach Wahl, genauere Schachanalyse, neue Rollen', items: [
      ['update', 'Rollen neu benannt: „Beta-Tester“ (bisher „Verifiziert“) hat kein sichtbares Abzeichen – nur du selbst siehst es in deinen Einstellungen. „Verifiziert“ (bisher „Supporter“) bekommt den blauen Haken neben dem Namen, wie bei Instagram.'],
      ['update', 'Chat: Nachrichten lassen sich markieren und kopieren – am PC mit der Maus, auf dem Handy durch langes Drücken.'],
      ['fix', 'Profilrahmen blitzen nicht mehr kurz auf oder verschwinden, wenn sich eine Liste oder Lobby neu zeichnet. Ein kurzer Verbindungsfehler lässt bekannte Rahmen nicht mehr verschwinden.'],
      ['update', 'Minigolf: Die Bahnen sind abwechslungsreicher – jede Bahn bekommt einen anderen Mix aus Hindernissen, Elemente der letzten zwei Bahnen kommen seltener vor, Bahnformen wiederholen sich in einer Runde weniger, und Steilkurven sind seltener (nie mehr zwei Gruppen in einer Bahn).'],
      ['update', 'Minigolf: „Max. Schläge“ gibt es nicht mehr zur Auswahl – das Schlaglimit stellt sich immer automatisch nach der Schwierigkeit ein.'],
      ['update', 'Minigolf: Bei „Gemischt“ wählst du jetzt selbst, welche Schwierigkeiten und welche Themenwelten im Mix vorkommen.'],
      ['fix', 'Schach-Analyse: Keine falschen „Patzer“ mehr bei normalen Zügen. Schnell- und ausführliche Analyse bewerten jetzt gleich – die ausführliche rechnet nur tiefer.'],
      ['beta', 'One in a Million: Das Tagesergebnis nach der Daily ist aufgeräumt – große Tiefe oben, deine Antworten als Liste, darunter die Rangliste.'],
      ['beta', 'Minesweeper: Minen, Smiley und Uhr sitzen im Spiel oben in der Kopfzeile – das Feld wird dadurch größer.'],
    ] },
    { v: 367, date: '2026-12-01', title: 'One in a Million: mehr gültige Antworten', items: [
      ['fix', 'Lange Antworten und Filmtitel werden vollständig übernommen.'],
      ['update', 'Erweiterte Antwortlisten erkennen mehr Schreibweisen und Originaltitel.'],
    ] },
    { v: 366, from: 365, date: '2026-11-29', title: 'Neues Solitär, Minesweeper-Räume – im Beta-Bereich', items: [
      ['beta', 'Solitär ist komplett neu: Karten im Spioniro-Look, Antippen legt eine Karte automatisch an den besten Platz, Ziehen und Ablegen, Tipps, „Fertig legen“ und Rückgängig. 1 oder 3 Karten, Bestenliste und Statistik.'],
      ['beta', 'Minesweeper: Räume mit Freunden sind da – Kartenrennen oder Minen auf Zeit, per Code oder Einladung.'],
      ['beta', 'Schiffe versenken: Lobby wie bei den anderen Spielen, Items (Sonar) lassen sich an- und ausschalten – auch online. Gegen den Computer ohne Leiste oben.'],
      ['update', 'One in a Million, Solitär, Minesweeper und Schiffe versenken liegen jetzt im Beta-Bereich (für verifizierte Konten).'],
      ['beta', 'Startseite: Für verifizierte Konten steht One in a Million jetzt oben bei den Dailies – neben GeoGuessr, mit Stand der heutigen Daily.'],
    ] },
    { v: 364, date: '2026-11-29', title: 'Minigolf: glatte Bahn und echte Sprünge', items: [
      ['update', 'Minigolf: Die Bahn ist jetzt glatt – der Ball rollt ruhig durch Steilkurven und über Hügel, statt über kleine Kanten zu holpern. Die Fläche sieht auch so aus.'],
      ['update', 'Minigolf: Mit einem kräftigen Schlag hebt der Ball über Hügel und Wellen ab, wie ein echter Ball. Streift er im Flug die Oberkante einer Bande, springt er hoch oder fliegt drüber – auch aus der Bahn. Normale Schläge bleiben am Boden.'],
      ['fix', 'Minigolf: In Steilkurven fliegt der Ball an den Übergängen zur Geraden nicht mehr einfach aus der Bahn.'],
    ] },
    { v: 363, date: '2026-11-29', title: 'One in a Million: neue Fragen und Tagesrangliste', items: [
      ['neu', 'One in a Million: alle Fragen neu – verständlich formuliert, mit vielen seltenen Antworten. Wie selten eine Antwort ist, richtet sich jetzt danach, wie bekannt sie ist (Wikipedia-Aufrufe und Bücher), nicht mehr nach anderen Spielern.'],
      ['neu', 'Daily und Endlos: jetzt 5 Fragen pro Runde statt 7.'],
      ['neu', 'Daily: eigene Fragen nur für die Daily – jede kommt genau einmal dran und war vorher nirgends zu sehen.'],
      ['neu', 'Tagesrangliste: Nach der Daily siehst du, wie tief alle getaucht sind und welche Antworten sie gegeben haben. „Meine Antworten“ führt zur ausführlichen Ansicht.'],
      ['neu', 'Zu ungenau: Passt eine Antwort zu mehreren richtigen Antworten (z. B. „Borussia“ oder „Spider-Man“), steht dort „Zu ungenau“ – du kannst sofort genauer werden. Falsche Antworten bleiben „Nichts gefunden“.'],
      ['fix', 'Daily: Wer schon gespielt hat, sieht beim Antippen sofort die Rangliste statt einer langen Ladezeit.'],
    ] },
    { v: 362, date: '2026-11-29', title: 'Eigene Minigolfbälle und Profilbilder als Belohnung', items: [
      ['neu', 'Secret-Codes können jetzt eigene Minigolfbälle freischalten – mit eigenen Farben, Muster und Bild. Mitspieler sehen deinen Ball auch, wenn sie ihn selbst nicht haben.'],
      ['neu', 'Secret-Codes können eigene Profilbilder freischalten. Du findest sie danach unter „Profilbild ändern“ bei „Deine Belohnungen“.'],
    ] },
    { v: 361, date: '2026-11-28', title: 'Level, Streaks und Belohnungen', items: [
      ['neu', 'Level für alle Spiele: Jede abgeschlossene Daily bringt einmal am Tag XP – auch am Wochenende. Neue persönliche Rekorde in Block Boom und 2048 geben zusätzlich XP. Level und Streak siehst du, wenn du ein Profil öffnest – dein eigenes oder das eines Freundes.'],
      ['neu', 'Daily-Streak: Es zählen nur Werktage. Wer am Wochenende aussetzt, behält seine Streak; reißen tut sie erst, wenn nach deiner letzten Daily 48 Werktagsstunden ohne neue vergangen sind.'],
      ['neu', 'Belohnungen: Profilrahmen für lange Streaks und für One-in-a-Million-Partien, Ballspuren für Minigolf ab bestimmten Levels und neue Billard-Queues nach 10, 25 und 50 Online-Partien. Unter Einstellungen → Profil öffnet „Ansehen“ eine Übersicht wie ein Battle Pass: Je Mission siehst du alle Belohnungen der Reihe nach, wie weit du bist und was als Nächstes kommt – und kannst sie dort tragen.'],
      ['neu', 'Profilrahmen: Unter Einstellungen → Profil sitzt am Profilbild ein blauer Stift. Damit wählst du, welcher deiner freigeschalteten Rahmen um dein Profilbild zu sehen ist – oder gar keiner. Deinen ersten Rahmen trägst du automatisch, bis du selbst etwas wählst.'],
      ['neu', 'Profilrahmen überall: Dein Rahmen ist jetzt auch in der Freundesliste, in Bestenlisten und in den Lobbys um dein Profilbild zu sehen.'],
      ['update', 'Lobbys: In Minigolf, One in a Million und Billard kannst du Mitspieler jetzt antippen, um ihr Profil zu öffnen, und sie direkt als Freund hinzufügen. 4 Gewinnt und Imposter zeigen in der Lobby die Profilbilder.'],
      ['update', 'Einstellungen: Der Schalter für den Apple-Pencil-Hinweis steht in den Spielen jetzt im Tab „Spiel“.'],
      ['update', 'Profil: Die Turbo-Rush-Siegerplätze stehen nicht mehr im Profil. Dafür steht dort das Level, sobald du ein Profil öffnest. In deinem eigenen Profil öffnet ein Tipp aufs Level direkt die Übersicht „Level & Belohnungen“.'],
      ['update', 'Minigolf: Zu Beginn gibt es die acht einfarbigen Bälle. Weitere kommen mit Online-Runden und mit dem Level dazu – welcher als Nächstes kommt, bleibt eine Überraschung.'],
    ] },
    { v: 360, date: '2026-11-28', title: 'One in a Million: nur noch ein Zurück-Knopf', items: [
      ['fix', 'One in a Million: Im Spiel stehen oben links nicht mehr zwei Zurück-Knöpfe übereinander.'],
    ] },
    { v: 359, date: '2026-11-28', title: 'Minesweeper: nie mehr raten', items: [
      ['beta', 'Minesweeper: Jedes Feld lässt sich jetzt vom ersten Klick an mit reiner Logik lösen – keine 50/50-Stellen mehr, an denen nur Raten hilft. Das gilt auch für gewertete Spiele. Nur bei sehr dichten eigenen Feldern klappt das nicht immer.'],
    ] },
    { v: 358, date: '2026-11-28', title: 'One in a Million: klarere Fragen und der Jackpot zum Aufdecken', items: [
      ['neu', 'One in a Million: 140 neue Fragen – von „Nenne eine Eissorte“ über Superhelden und Disney-Filme bis zu Bergen über 8.000 Metern. Jede hat eine fest umrissene Antwortliste, die gegen Nachschlagewerke geprüft wurde.'],
      ['update', 'One in a Million: Fragen, die nur Fachleute beantworten können, sind raus, und viele Fragen sind einfacher formuliert – „Nenne einen Berg, der höher als 8.000 Meter ist“ statt „Nenne einen Achttausender“.'],
      ['neu', 'One in a Million: Jede Frage hat jetzt eine „One in a Million“-Antwort – selten, aber gut zu erraten. Ist die Partie vorbei, kannst du sie im Ergebnis bei jeder Frage aufdecken, mit einer kurzen Erklärung und dem Hinweis, wer sie gefunden hat.'],
      ['update', 'One in a Million: Aufgeräumte Startseite und neue Kachel im Hub. Erdinneres oder Unterwasser stellst du jetzt in den Einstellungen oben rechts ein.'],
      ['fix', 'One in a Million: Der Zurück-Knopf oben links überlappt nicht mehr mit der Tiefenanzeige.'],
      ['update', 'Minigolf: Das Feld „Geheimcode“ in der Ballauswahl gibt es nicht mehr.'],
    ] },
    { v: 357, date: '2026-11-28', title: 'Minigolf: Aus, Loch und Abkürzungen', items: [
      ['fix', 'Minigolf: Wer mit Schwung von der Bahn fliegt, springt nicht mehr von selbst zurück, sondern ist im Aus. Nur ein Ball, der langsam über die Kante rollt, hüpft noch einmal zurück. Neben der Bahn prallt der Ball kaum noch ab.'],
      ['fix', 'Minigolf online: Der Ball der anderen rollt am Loch nicht mehr scheinbar darüber hinweg oder hin und her, wenn eine Positionsmeldung ausbleibt.'],
      ['update', 'Minigolf: Abkürzungsrampen gibt es nur noch, wenn sie sich lohnen – sie schneiden eine Kurve ab und sparen deutlich mehr Weg, als der Sprung lang ist.'],
    ] },
    { v: 356, date: '2026-11-28', title: 'Minigolf: Zielbereich repariert', items: [
      ['fix', 'Minigolf: Rund um das Loch ragt kein Stück Rasen mehr seitlich über die Bande hinaus.'],
    ] },
    { v: 355, date: '2026-11-28', title: 'Minigolf: Hindernisse auf Schrägen', items: [
      ['fix', 'Minigolf: Drehkreuze und Karussells drehen sich auf Schrägen parallel zum Boden, statt auf einer Seite im Boden zu stecken. Windmühlenflügel, Klötze, Steine, Trichter und Federbanden folgen ebenfalls der Neigung.'],
    ] },
    { v: 354, date: '2026-11-28', title: 'Minigolf: Schrägen fair, kein Rausfliegen bergauf', items: [
      ['fix', 'Minigolf: Der Ball bleibt jetzt auf jeder Schräge liegen, statt den ganzen Hang zurückzurollen, und wird bergab nicht mehr unkontrollierbar schnell.'],
      ['fix', 'Minigolf: Bergauf in Kurven fliegt der Ball nicht mehr über die Bande. Auch an Kuppen und Wellen bleibt er am Boden.'],
      ['fix', 'Minigolf: Enge Kurven sind am Innenrand nicht mehr viel steiler als in der Mitte. Eis und Kanten ohne Bande liegen nur noch auf ebenen Stücken.'],
    ] },
    { v: 353, date: '2026-11-28', title: 'Minigolf: Hindernisse verschwinden nicht mehr', items: [
      ['fix', 'Minigolf: Steine, Klötze und Pfosten neben dem Ball werden nicht mehr ausgeblendet oder hohl dargestellt. Durchsichtig wird nur noch, was wirklich vor dem Ball liegt und ihn verdeckt – Brücken, Dächer, Mühlen und Bäume.'],
    ] },
    { v: 352, date: '2026-11-28', title: 'Minigolf: Kamera repariert', items: [
      ['fix', 'Minigolf: Die Kamera springt auf hügeligen Bahnen nicht mehr hoch. Steht ein Hügel im Weg, rückt sie näher an den Ball, statt plötzlich von oben zu schauen.'],
      ['fix', 'Minigolf: Die Karte lässt sich jetzt ganz flach kippen, ohne zu zucken. Zurück beim Ball ist die Kamera wieder so wie vorher.'],
    ] },
    { v: 351, date: '2026-11-28', title: 'Minigolf: Bahnen mit Höhen, Tiefen und Überführungen', items: [
      ['update', 'Minigolf: Die Bahnen sind kompakter und gehen deutlich bergauf und bergab – mit längeren Anstiegen, Abfahrten und Wellen, die abwechselnd nach oben und nach unten führen.'],
      ['neu', 'Minigolf: Neue Bahnform „Überführung“ – die Bahn führt auf einer Brücke über sich selbst hinweg oder unten hindurch. Spiralen und Serpentinen winden sich jetzt auch nach oben.'],
      ['update', 'Minigolf: Jede Welt spielt sich anders. Waldtal: sanfte Wellen. Wüstencanyon: Stufen, Schanzen und türkiser Belag. Schneegipfel: Abfahrten mit Steilkurven. Bergabenteuer: große Höhenunterschiede, Überführungen und felsiges Gelände.'],
    ] },
    { v: 350, date: '2026-11-28', title: 'Chat, Minigolf-Kamera und Unterwasser-Welt', items: [
      ['neu', 'Nachrichten: Lesebestätigungen (✓ gesendet, ✓✓ gelesen) und eine Anzeige, wenn dein Freund gerade tippt.'],
      ['neu', 'One in a Million: Unterwasser-Design mit Fischen, Quallen und Anglerfischen – in den Einstellungen oder auf der Startseite wählbar. Neues Titelbild und eine aufgeräumte Startseite.'],
      ['fix', 'Minigolf: Bäume und Steine verschwinden nicht mehr am Bildrand. Tunnel sind heller, haben Lampen und ein gut sichtbares Portal.'],
      ['update', 'Minigolf und Billard: neue Startseiten-Bilder und Kacheln auf der Startseite, gleiche Beschriftungen wie in den anderen Spielen.'],
    ] },
    { v: 349, date: '2026-11-28', title: 'Neues Spiel: One in a Million', items: [
      ['neu', 'One in a Million: Nenne richtige Antworten, auf die sonst kaum jemand kommt – je seltener die Antwort, desto tiefer sinkt dein Wort ins Erdinnere. 264 Fragen mit zusammen über 60.000 gültigen Antworten aus 10 Themen, von Geografie über Sport bis zu Wortfragen.'],
      ['neu', 'Vertippt oder falsch? Die Frage läuft weiter, du kannst es bis zum Ablauf der Zeit erneut versuchen. Bei Tippfehlern schlägt das Spiel die richtige Schreibweise vor.'],
      ['neu', 'Daily Challenge: jeden Tag dieselben 7 Fragen für alle, ein gewerteter Versuch, Tagesrangliste (auch nur mit Freunden) und teilbares Ergebnis. Dazu der Endlos-Modus mit persönlichen Rekorden.'],
      ['neu', 'Lobbys für 2 bis 12 Spieler: Alle beantworten dieselbe Frage, die Antworten werden gemeinsam aufgedeckt. Fragenanzahl und Antwortzeit stellt der Host ein, mit Revanche.'],
      ['neu', 'Oben siehst du jederzeit, wie tief du bei jeder einzelnen Frage gekommen bist – in der Farbe der Stufe. Seltene Antworten landen mit Partikeln, Wackeln und bei One in a Million mit Goldblitz.'],
      ['update', 'Schätzfragen: 34 Fragen, die nur mit einer Spezialstatistik lösbar waren, lassen sich jetzt aus Alltagswissen herleiten (Einwohner, Haushalte, Gewohnheiten).'],
    ] },
    { v: 348, date: '2026-11-26', title: 'Beta-Spiele für verifizierte Accounts', items: [
      ['beta', 'Minesweeper ist jetzt für alle verifizierten Accounts spielbar – wie die anderen Spiele im Bereich „Beta-Spiele“.'],
      ['beta', 'Poker gehört jetzt fest zu den Beta-Spielen: spielbar für verifizierte Accounts, auch über die Casino-Kachel.'],
      ['update', 'Billard steht nicht mehr doppelt im Beta-Bereich – es ist längst für alle freigegeben und unter „Action“ zu finden.'],
    ] },
    { v: 347, date: '2026-11-26', title: 'Mehrspieler: stabiler und ohne Fortschrittsverlust', items: [
      ['fix', 'Minigolf online: Niemand bleibt mehr für die anderen stehen. Schläge, Ruheposition und Einlochen werden so lange erneut gesendet, bis der Host sie bestätigt – auch bei schlechtem Netz und mit 6 bis 8 Spielern.'],
      ['fix', 'Minigolf online: Neu laden behält deine Schläge, deine Ballposition und „eingelocht“. Du wirst nicht mehr auf eine alte Position zurückgesetzt.'],
      ['fix', 'Minigolf online: Nach dem Neuladen landest du nicht mehr in der Lobby, während die anderen weiterspielen.'],
      ['fix', 'Minigolf online: Bricht die Verbindung unbemerkt ab, wird sie jetzt von selbst wieder aufgebaut. Vorher konntest du dauerhaft „weg“ sein, obwohl du weitergespielt hast.'],
      ['fix', 'Minigolf online: Nach einem kurzen Verbindungsabbruch spielst du einfach weiter. Erst nach 45 Sekunden ohne Verbindung wird die Bahn als „Verbindung weg“ gewertet, und wer zurückkommt, bevor sie endet, spielt weiter.'],
      ['fix', 'Minigolf online: Das Match läuft weiter, wenn der Host den Browser minimiert oder das Handy wegsteckt.'],
      ['update', 'Minigolf online: Die Bälle der anderen rollen jetzt flüssig und genau so, wie sie wirklich gespielt wurden – auch mit 8 Spielern, ohne die Verbindung zu überlasten.'],
      ['update', 'Minigolf: Windmühlen, Brücken, Gebäude, Bäume und höhere Bahnen werden durchsichtig, sobald sie die Sicht auf deinen Ball verdecken, mit weichem Übergang.'],
      ['update', 'Minigolf online: Bei Verbindungsproblemen erscheint der Hinweis „Verbindung wird wiederhergestellt …“, die Verbindung baut sich schneller wieder auf.'],
      ['fix', 'Memory online: Nach einem Verbindungsabbruch des Hosts wird automatisch wieder ein Host bestimmt.'],
      ['fix', 'Poker, Minesweeper und GeoGuessr-Suche online: Nach einem kurzen Verbindungsabbruch wirst du nicht mehr dauerhaft als offline angezeigt.'],
      ['beta', 'Turbo Rush (neu/Evolution): Die Verbindung baut sich nach einem Abbruch schneller wieder auf.'],
    ] },
    { v: 346, date: '2026-11-25', title: 'Minigolf: fairer Rand und festes Gelände', items: [
      ['update', 'Minigolf: Das Gelände neben der Bahn ist jetzt fest – der Ball fliegt nicht mehr durch Hügel und prallt am Boden ab.'],
      ['update', 'Minigolf: Rutscht oder springt der Ball knapp über den Rand, hüpft er einmal zurück auf die Bahn. Ins Aus geht es erst, wenn er wirklich draußen liegt.'],
      ['update', 'Minigolf: Springst du knapp unter eine höhere Kante, landet der Ball jetzt auf der Kante statt wieder unten.'],
      ['fix', 'Minigolf: Der Ball kann nicht mehr von der Seite unter die Bahn rollen – er hüpft stattdessen zurück auf die Fläche. Die Kamera taucht auch nicht mehr unter Gelände oder Wasser.'],
      ['fix', 'Minigolf: Bewegliche Hindernisse drücken den Ball nicht mehr durch die Bande. Wird er eingeklemmt, geht er ohne Strafschlag zurück auf die Bahn und startet nie mehr mitten im Hindernis.'],
    ] },
    { v: 345, date: '2026-11-24', title: 'Sicherheit und bessere Auffindbarkeit', items: [
      ['update', 'Mehr Schutz für dein Konto: Nach zu vielen falschen Codes wird das Konto für 15 Minuten gesperrt. So lässt sich dein Code nicht durch Ausprobieren erraten.'],
      ['update', 'Beim Anmelden heißt es jetzt nur noch „Benutzername oder Code falsch“ – niemand kann so herausfinden, welche Namen es gibt.'],
      ['update', 'UNO, Turbo Rush und Schach online: Räume lassen sich nicht mehr von außen löschen oder überschreiben.'],
      ['update', 'Jede Spieleseite hat jetzt einen eigenen Titel, eine Beschreibung und ein Vorschaubild, wenn du einen Link teilst.'],
      ['neu', 'Eigene Fehlerseite: Ein falscher Link führt jetzt auf „Diese Seite gibt es nicht“ mit Wegen zurück zu den Spielen.'],
      ['update', 'Impressum, Datenschutz und Kontakt haben kurze Adressen, z. B. spioniro.de/impressum.'],
    ] },
    { v: 344, date: '2026-11-24', title: 'Billard: Einladen funktioniert', items: [
      ['fix', 'Billard: Freunde einladen funktioniert jetzt. Vorher meldete das Spiel die Lobby nicht, deshalb wurde jede Einladung abgelehnt. Die Einladung enthält den Raumcode und öffnet Billard direkt in deinem Raum.'],
    ] },
    { v: 343, date: '2026-11-24', title: 'Billard: Startknöpfe', items: [
      ['update', 'Billard: „Lokal spielen“ steht jetzt oben, „Raum erstellen“ darunter – beide Knöpfe sind gleich groß.'],
    ] },
    { v: 342, date: '2026-11-24', title: 'Billard: Menü und Lobby wie bei den anderen Spielen', items: [
      ['update', 'Billard: Das Startmenü ist jetzt wie bei den anderen Spielen – „Raum erstellen“, „Lokal spielen“ und „Code eingeben“ auf einer Karte.'],
      ['update', 'Billard: Die Online-Lobby hat dasselbe Design wie GeoGuessr und Minigolf – Raumcode, Spielerliste mit Profilbildern, „Einladen“ für Freunde (auch per Link/QR) und die Einstellungen als Schalter.'],
    ] },
    { v: 341, date: '2026-11-24', title: 'Billard auch im Beta-Bereich', items: [
      ['beta', 'Billard steht jetzt zusätzlich im Beta-Bereich der Startseite (für freigeschaltete Konten) – neben der normalen Kachel unter „Action & Arcade“.'],
    ] },
    { v: 340, date: '2026-11-24', title: 'Billard: Banner in der Kopfzeile', items: [
      ['update', 'Billard: Das Meldungs-Banner (Foul, Hinweise) sitzt jetzt ganz oben in der Kopfzeile und bedeckt Tisch und Spielerkästen nicht mehr. Die Pfeile um die verschiebbare Weiße sind weg, der pulsierende Ring bleibt.'],
    ] },
    { v: 339, date: '2026-11-24', title: 'Billard: Foul und Weiße klarer', items: [
      ['update', 'Billard: Die Meldung liegt jetzt über dem Tisch und schiebt nichts mehr nach unten.'],
      ['update', 'Billard: Ein Foul zeigt ein rotes Banner mit Grund, der Tisch blinkt kurz rot, und der Kasten des Spielers trägt das Schild „Foul“.'],
      ['update', 'Billard: Wer die Weiße setzen darf, hat das grüne Schild „Weiße setzen“ (beim Anstoß „Anstoß“); die Weiße pulsiert mit Pfeilen. Wer nur noch die 8 treffen muss, bekommt „Jetzt die 8“.'],
    ] },
    { v: 338, date: '2026-11-24', title: 'Online-Zähler entfernt', items: [
      ['update', 'Der Online-Zähler oben links auf der Startseite ist weg – dort bleibt nur noch der Feedback-Knopf.'],
    ] },
    { v: 337, date: '2026-11-24', title: 'Billard: kompakteres Menü', items: [
      ['update', 'Billard online: „Raum erstellen“ und direkt darunter „Code eingeben / Beitreten“, darunter klein „Zurück“ und „Regeln“. Weniger leerer Platz im Menü.'],
    ] },
    { v: 336, date: '2026-11-24', title: 'Billard: Spieler und Queue', items: [
      ['update', 'Billard: Die Spieler stehen jetzt kompakt oben links und oben rechts. Im Kasten steht deutlich „Volle“ oder „Halbe“, darunter größer die Kugeln, die noch liegen.'],
      ['update', 'Billard lokal: Statt Profilbild zeigt jeder Kasten eine Kugel der eigenen Gruppe – voll oder gestreift. Online bleibt das Profilbild.'],
      ['fix', 'Billard: Der Queue wird nicht mehr am Tischrand abgeschnitten.'],
    ] },
    { v: 335, date: '2026-11-24', title: 'Billard: aufgeräumt, eigene Regeln', items: [
      ['update', 'Billard: Die Spielansicht ist aufgeräumter – oben steht nur noch eine kurze Zeile, was passiert ist. Die Drehknöpfe sind weg (zielen per Maus oder Finger, am Computer fein mit ← →).'],
      ['update', 'Billard: Lokal geht es ohne Namen direkt los. Vor dem Start (online in der Lobby) lässt sich einstellen, ob die Laufrichtung der getroffenen Kugel angezeigt wird und ob man die eigene Kugel zuerst treffen muss.'],
      ['update', 'Billard online: In Lobby, Spielerleiste und Endstand siehst du die echten Profilbilder – der Sieger springt mit Krone, der Verlierer weint.'],
    ] },
    { v: 334, date: '2026-11-23', title: 'Neu: Billard', items: [
      ['neu', 'Billard (8-Ball) ist da – unter „Action & Arcade“. Spielt zu zweit abwechselnd an einem Gerät („Lokal spielen“) oder online: Raum erstellen, Code oder Einladungslink teilen, los geht’s.'],
      ['neu', 'Billard: Zielen mit Maus oder Finger, Ziellinie mit Laufrichtung der getroffenen Kugel, Stoßstärke am Regler. Nach einem Foul legst du die Weiße frei hin. Die Regeln stehen im Spiel unter „?“.'],
      ['neu', 'Billard online: Wer die Verbindung verliert, kommt über Neuladen, den Code oder den Link zurück in die laufende Partie. Nach dem Spiel gibt es eine Revanche, wenn beide wollen.'],
    ] },
    { v: 333, date: '2026-11-23', title: 'Minigolf: Windmühle repariert', items: [
      ['fix', 'Minigolf: In der Durchfahrt der Windmühle flackerte die Textur an den Innenwänden. Das ist behoben.'],
    ] },
    { v: 332, date: '2026-11-23', title: 'Feedback, Minigolf für alle, Minesweeper und Poker in der Beta', items: [
      ['beta', 'Minesweeper steht jetzt im Beta-Bereich der Startseite (für freigeschaltete Konten). Aufgeräumt: Startseite mit Solo, Raum erstellen und Raum beitreten; Gegnersuche, Statistik und Bestenliste sind entfernt.'],
      ['beta', 'Minesweeper: Im Solo-Menü steht „Fortsetzen“ als eigene Aktion, „Neues Spiel“ mit Abstand darunter.'],
      ['beta', 'Minesweeper: Private Räume (Kartenrennen, Minen auf Zeit) sind fertig gebaut, aber noch nicht freigegeben – „Raum erstellen“ und „Raum beitreten“ sind ausgegraut mit dem Hinweis „noch nicht fertig“.'],
      ['neu', 'Feedback: Oben links auf der Startseite gibt es jetzt einen Feedback-Knopf. Schreib einfach, was besser werden soll oder was noch einen Fehler hat. Das Feedback ist automatisch anonym – nur wenn du „Meinen Namen mitsenden“ einschaltest, sehen die Admins deinen Namen.'],
      ['neu', 'Minigolf ist jetzt für alle da: 3D-Minigolf mit zufälligen Bahnen, allein oder bis zu 8 Spieler online. Du findest es unter „Action & Arcade“.'],
      ['beta', 'Poker steht jetzt im Beta-Bereich der Startseite (für freigeschaltete Konten) und zusätzlich im Casino. Spielbar ist das Bot-Match; „Match erstellen“ und „Beitreten“ sind ausgegraut („noch nicht fertig“), bis die Online-Tische freigegeben werden.'],
    ] },
    { v: 329, date: '2026-11-23', title: 'Poker: eigenes Spiel, Chip-Türme, ruhiger', items: [
      ['update', 'Poker ist jetzt ein eigenes Spiel (Kartenspiele im Hub) und nicht mehr im Casino.'],
      ['update', 'Poker: Oben links kommst du raus (im Spiel fragt es kurz nach), oben rechts sind Freunde und Einstellungen mit den Regeln – wie in allen anderen Spielen, auch mitten in der Runde.'],
      ['update', 'Poker: Chips als Türme – vor jedem Spieler siehst du den Einsatz, in der Mitte den Pot, am Namen und unten bei dir, wie viel jeder hat. Die Zahlen zählen hoch und runter, Chips fliegen zum Einsatz, in den Pot und zum Gewinner (mit +Betrag).'],
      ['update', 'Poker: Karten kommen sichtbar vom Stapel in der Mitte, die Runde (Flop, Turn, River) steht klein unter den Tischkarten, und wer überlegt, zeigt „Überlegt …“.'],
      ['update', 'Poker: Deutlich ruhiger – weniger Hüpfen, Pop-ups und doppelte Töne.'],
      ['update', 'Poker gibt es nur noch mit Account: Der Name kommt von deinem Konto, ein Namensfeld gibt es nicht mehr. Ohne Anmeldung zeigt jeder Einstieg „Anmelden / Registrieren“.'],
      ['neu', 'Poker: Bot Niklas sitzt immer mit am Tisch.'],
    ] },
    { v: 328, date: '2026-11-23', title: 'Poker: übersichtlicher, mehr Animationen', items: [
      ['update', 'Poker: Nach jeder Hand zeigt ein Banner, wer mit welcher Hand wie viel gewinnt. Der Gewinner bekommt eine Krone und leuchtet, bei den anderen steht ihre Hand.'],
      ['update', 'Poker: Chips fliegen in den Pot und zum Gewinner, Karten werden sichtbar ausgeteilt und beim Showdown umgedreht, „Du bist dran!“ und ein Countdown bis zur nächsten Hand.'],
      ['update', 'Poker: Die Regeln stehen jetzt im Zahnrad oben rechts (Einstellungen → Spiel), auch während des Spiels.'],
      ['fix', 'Poker: Am Handy überdecken Einsätze, Geber-Knopf und Ergebnis keine Namen oder Karten mehr; Namen werden nicht mehr abgeschnitten.'],
    ] },
    { v: 327, date: '2026-11-23', title: 'Poker neu, Minigolf-Bälle, Turbostart', items: [
      ['neu', 'Poker (Texas Hold’em) ist fertig: Bot-Match gegen 1–5 Bots in drei Stärken oder „Match erstellen“ und Freunde per 5-stelligem Code an den Tisch holen (2–6 Plätze, freie Plätze mit Bots auffüllen). Neuer Cartoon-Tisch, Erhöhen mit Regler und Vorgaben, steigende Blinds und wählbares Spielende.'],
      ['beta', 'Minigolf: 13 neue Ball-Designs (z. B. Billard 8, Tennisball, Wassermelone, Galaxie, Lava, Discokugel) und geheime Bälle, die man mit einem Code freischaltet.'],
      ['beta', 'Minigolf: Die Zwischenwertung bleibt 10 Sekunden, jeder kann „Weiter“ drücken – wollen alle weiter, geht es sofort los. Nach der letzten Bahn kommt direkt das Ergebnis ohne Countdown.'],
      ['fix', 'Minigolf: Zwischenwertung, Rangliste und Ergebnis zittern nicht mehr (wurden bei jeder Meldung neu aufgebaut).'],
      ['fix', 'Turbo Rush Evolution: Der Raketenstart klappt jetzt auch am Handy (Auto-Gas zählte vorher als Frühstart). Gas während der „1“ geben; bei Frühstart gibt es einen Hinweis.'],
      ['fix', 'Turbo Rush Evolution: Am Handy erscheint beim Fahren keine Lupe mehr und es wird nicht mehr gezoomt.'],
    ] },
    { v: 326, date: '2026-11-22', title: 'Geo-Suche (Alpha)', items: [
      ['beta', 'Neuer GeoGuessr-Modus „Geo-Suche“ im Alpha-Bereich: Begriffe in der Straßenansicht finden, auf der großen Karte den Ort wählen, Fund mit „Capture“ einkreisen und abschicken. Solo mit Selbstkontrolle oder Duo mit gemeinsamer Abstimmung am Ende; eigene Begriffe möglich, bestätigte Funde landen unter „Meine Funde“.'],
    ] },
    { v: 325, date: '2026-11-22', title: 'Beta-Hinweis gekürzt', items: [
      ['update', 'Startseite: Der Beta-Hinweis nennt nicht mehr, wer das Spiel sehen kann.'],
    ] },
    { v: 324, date: '2026-11-22', title: 'Beta-Hinweis bei jedem Start', items: [
      ['update', 'Startseite: Der Hinweis „Dieses Spiel ist noch nicht fertig“ erscheint bei jedem Öffnen eines Beta-Spiels.'],
    ] },
    { v: 323, date: '2026-11-22', title: 'Neue Kategorie: Beta-Spiele', items: [
      ['beta', 'Startseite: Turbo Rush Evolution und Minigolf stehen jetzt ganz unten in der Kategorie „Beta-Spiele“ – sichtbar und spielbar für verifizierte Accounts. Beim ersten Öffnen erscheint ein Beta-Hinweis.'],
    ] },
    { v: 322, date: '2026-11-22', title: 'Minigolf: keine öffentlichen Lobbys', items: [
      ['update', 'Minigolf: Die Auswahl „Privat/Öffentlich“ und die Liste offener Lobbys sind entfernt – man tritt per Code oder Einladung bei.'],
    ] },
    { v: 321, date: '2026-11-22', title: 'Minigolf: Texte, Kollision, Steilkurven, Rampen, Zwischenwertung', items: [
      ['fix', 'Minigolf: Umlaute und Sonderzeichen in Menüs und Hilfetexten wurden falsch angezeigt (z. B. „Ã¼“ statt „ü“) – behoben.'],
      ['fix', 'Minigolf: Ball-Kollision ist am Abschlag aus und gilt erst, wenn beide Spieler geschlagen haben. Getroffene Bälle werden jetzt immer weggestoßen.'],
      ['fix', 'Minigolf: Steilkurven – der Ball rollt weich hinunter statt zu ruckeln.'],
      ['fix', 'Minigolf: Hinter und unter Abkürzungsrampen ist keine Lücke mehr; Brücken haben nur noch eine dünne Stirnwand statt eines großen Blocks.'],
      ['fix', 'Minigolf: Das Windrad der neuen Mühle flackert in der Mitte nicht mehr.'],
      ['update', 'Minigolf: Die Zwischenwertung läuft für alle 5 Sekunden und geht dann automatisch weiter (kein Überspringen durch den Host). Nach dem Spiel geht jeder einzeln in die Lobby.'],
    ] },
    { v: 320, date: '2026-11-22', title: 'Minigolf: neue Windmühle, Tunnel aus einem Guss, mehr Schonfrist', items: [
      ['update', 'Minigolf: Die Windmühle hat ein neues Haus – Steinsockel, Fachwerk, Walmdach mit Firstbalken, Fenster und eine Achse zum Windrad.'],
      ['update', 'Minigolf: Tunneleinfahrten bestehen aus Fels wie die Röhre – keine dünne Holzplatte mehr an den Enden.'],
      ['fix', 'Minigolf: Springt der Ball über Bande oder Rampe hinaus, hat er jetzt eine Schonfrist und kann noch zurück auf die Bahn fallen, statt sofort als „draußen“ zu gelten.'],
    ] },
    { v: 319, date: '2026-11-22', title: 'Minigolf: Brücken mit Widerlager', items: [
      ['fix', 'Minigolf: Unter Anfang und Ende einer Brücke ist jetzt bis zum Boden gefüllt – man sieht dort nicht mehr durch die Bahn hindurch.'],
    ] },
    { v: 318, date: '2026-11-22', title: 'Minigolf: Tunnel sitzen am Boden', items: [
      ['fix', 'Minigolf: Tunnelröhren reichen jetzt an beiden Seiten und an den Einfahrten bis in den Boden und schweben nicht mehr darüber.'],
    ] },
    { v: 317, date: '2026-11-22', title: 'Minigolf: Turbofeld im Low-Poly-Look', items: [
      ['update', 'Minigolf: Das Turbofeld passt sich jetzt der Themenwelt an (Akzentfarben) und ist kantig im Low-Poly-Stil statt rosa Cartoon-Platte.'],
      ['update', 'Minigolf: Die Drehscheibe kommt auf neuen Bahnen nicht mehr vor.'],
    ] },
    { v: 316, date: '2026-11-21', title: 'Minigolf: Tunnel stehen im Gelände', items: [
      ['fix', 'Minigolf: Tunnelröhren schweben nicht mehr auf einer dunklen Fußwand – sie stehen in einem flachen Erdwall, der seitlich und an den Enden in den Boden übergeht.'],
    ] },
    { v: 315, date: '2026-11-21', title: 'Minigolf: neue Teile und bessere Kamera am Handy', items: [
      ['neu', 'Minigolf: Steilkurven – die Bahn neigt sich in der Kurve, der Ball läuft außen hoch. Dazu Mulden, aus denen er mit Schwung wieder heraus muss.'],
      ['neu', 'Minigolf: Drehscheibe (lenkt den Ball im Bogen ab), Ventilator (Wind schiebt quer über die Bahn) und Federbande (wirft den Ball kräftig zurück).'],
      ['update', 'Minigolf: Kamera am Handy dreht jetzt wie mit der Maus, gleich empfindlich auf jedem Gerät, mit Schwung nach einem schnellen Wisch; Doppeltippen setzt sie hinter den Ball.'],
      ['fix', 'Minigolf: Trifft der Ball die Bande genau an einer Stoßstelle, prallt er jetzt sauber ab statt schwach und verzogen.'],
    ] },
    { v: 314, date: '2026-11-21', title: 'Minigolf und Turbo Rush Evolution: sauberere Ränder, besser auf dem Handy', items: [
      ['fix', 'Minigolf: Neben der Bahn liegt jetzt ein Hang, der sich an das Gelände anschmiegt – keine schwebenden Platten, keine Spalten mehr, durch die man unter die Bahn sieht (auch an Stufen und am Start).'],
      ['fix', 'Minigolf: An der Mündung einer Abkürzungsrampe endet die Bande genau an der Rampe; die Rampe steht als geschlossener Holzkeil im Gelände.'],
      ['fix', 'Minigolf: Am Spalt geht die Kante als Felswand in die Schlucht über, die Seiten der Schanze laufen im Bogen hinein.'],
      ['fix', 'Minigolf: Eisfelder in engen Kurven werden wieder als saubere Fläche gezeichnet (vorher zerfetzt mit grünen Löchern).'],
      ['fix', 'Minigolf: Im Querformat passen Startmenü, Spielmenü und Einstellungen ohne Suchen auf den Bildschirm; allein gespielt erscheint nach dem Einlochen kein „Warte auf die anderen“ mehr.'],
      ['beta', 'Turbo Rush Evolution: startet wieder auf Handys und Tablets (Absturz beim Laden behoben).'],
      ['beta', 'Turbo Rush Evolution: Im Hochformat überdecken sich Rundenanzeige und Item-Feld nicht mehr; Ergebnis und Einstellungen passen ins Querformat; Tastatur-Einstellungen nur am Rechner, Auto-Gas nur auf Touch-Geräten.'],
    ] },
    { v: 313, date: '2026-11-21', title: 'Minigolf: Ränder, Spalte und Wandenden natürlicher', items: [
      ['fix', 'Minigolf: Am Spalt gibt es keine schräge Platte mehr, die frei in der Schlucht steht – das Gelände selbst bricht dort ab und die Bahn sitzt sauber auf dem Fels.'],
      ['fix', 'Minigolf: Wo eine Bande in eine offene Kante übergeht, läuft sie niedrig aus; kein dunkles Brett mehr, das unten herausragt.'],
      ['fix', 'Minigolf: Die Böschung neben der Bahn läuft weich aus, statt als helle Platte mit freier Kante zu enden. Die hinteren Ecken von Start und Ende sind geschlossen (kein Absatz mehr am Wandfuß).'],
      ['fix', 'Minigolf: Die Abbruchkante am Spalt fällt geneigt wie ein Fels ab und hat die Farbe des Geländes; die Bande läuft dort länger und sanfter aus.']
    ] },
    { v: 312, date: '2026-11-22', title: 'Rush: Wände mit Tiefe, kein Sturz mehr nach Sprung + Rutschen', items: [
      ['fix', 'Spioniro Rush: Wer in der Luft nach unten wischt (schneller Fall), stirbt nicht mehr auf freiem Boden – die Landung wurde dabei fälschlich als Sturz in ein Loch gewertet.'],
      ['beta', 'Spioniro Rush: Die Seitenwände haben jetzt Tiefe: Balkone, Erker, Vordächer und Dachaufbauten in der Stadt, Felsvorsprünge in Tropen/Schnee/Wüste, Stufen und Neonschilder in der Neon-Stadt – dahinter eine zweite, höhere Reihe.']
    ] },
    { v: 311, date: '2026-11-22', title: 'Rush: geschlossene Seitenwände, begehbare Balken, dichtere Strecke', items: [
      ['fix', 'Spioniro Rush: Links und rechts der Gleise stehen jetzt durchgehende Wände (Häuserfronten, Felswände, Neon-Fassaden) – kein Durchblick mehr zwischen den Häusern.'],
      ['beta', 'Spioniro Rush: Auf Balken (Schranken, Tafeln) kann man mit gutem Timing obendrauf springen; drunter durchrutschen geht weiter. Rampen führen mit einer Münzspur aufs Waggondach, Waggons stehen oft nebeneinander.'],
      ['beta', 'Spioniro Rush: Dichtere Strecke mit mehr Münzreihen, besonders auf Dächern und in den Pausen; die Prüfung sorgt weiter dafür, dass jeder Abschnitt schaffbar ist.']
    ] },
    { v: 310, date: '2026-11-22', title: 'Rush: flüssigere Kamera, geschlossene Waggonreihen', items: [
      ['fix', 'Spioniro Rush: Kamera und Welt laufen jetzt weich zwischen den Physikschritten – kein Ruckeln mehr, auch bei 120/144 Hz. Die Kamera hebt und senkt sich bei Sprüngen deutlich weniger.'],
      ['fix', 'Spioniro Rush: Zwischen stehenden Waggons gibt es keine Lücken mehr, in die man hineinlaufen konnte. Häuser im Hintergrund flimmern nicht mehr und tauchen erst im Nebel auf.']
    ] },
    { v: 309, date: '2026-11-22', title: 'Neu in der DevArena: Spioniro Rush', items: [
      ['beta', 'Spioniro Rush: 3D-Endlosläufer im Low-Poly-Stil. Wische oder nutze die Pfeiltasten, um Zügen, Schranken, Lücken und Baustellen auszuweichen – durch Stadt, Tropeninsel, Schneeberge, Neon-Stadt und Wüstencanyon mit Tunneln, Brücken und Portalen dazwischen.'],
      ['beta', 'Fünf Power-ups (Magnet, Schutzschild, Jetpack, Punkte ×2, Super-Sprung), Agentenkoffer, Tagesmissionen, Erfolge, Agentenrang, sechs Agenten mit Outfits und Spuren – alles rein kosmetisch.'],
      ['beta', 'Jeder Streckenabschnitt wird vorab mit echter Spielphysik geprüft – es gibt immer einen fairen Weg. Bestenlisten je Modus und eine Tagesstrecke; der Server rechnet die Punkte selbst nach.']
    ] },
    { v: 308, date: '2026-11-22', title: 'Minigolf: Bahn und Landschaft gehen überall sauber ineinander über', items: [
      ['fix', 'Minigolf: Die Banden stehen nicht mehr wie eine Kiste auf dem Boden – das Gelände wächst bis knapp unter die Spielfläche an die Bande heran, die helle Böschungsplatte mit den harten Nähten (z. B. hinter dem Startfeld) entfällt.'],
      ['fix', 'Minigolf: An Spalten und Schanzen hängen keine langen Bretter mehr frei in der Luft. Die Bande läuft zum Spalt hin aus, die Schanzenwange läuft zur Spitze keilförmig aus, und die Abbruchkante am Spalt ist geneigt und in Landschaftsfarben statt einer schwarzen Platte.']
    ] },
    { v: 307, date: '2026-11-22', title: 'Online-Rennen: gemeinsamer Start und ruhige Fremdautos · Minigolf-Stege', items: [
      ['beta', 'Turbo Rush Evolution und Turbo Rush neu (online): Alle Spieler starten jetzt zur selben Zeit – der Host legt „LOS“ fest, jedes Gerät baut die Strecke bis dahin auf und zählt gegen dieselbe Uhr. Vorher begann der Countdown erst, wenn die eigene Strecke fertig war.'],
      ['beta', 'Fremde Autos laufen deutlich ruhiger: Positionen werden 15-mal pro Sekunde gesendet und mit Kurvenverlauf geglättet, die Anzeigeverzögerung passt sich dem Netz an, und bei einem Funkloch fahren sie kurz weiter statt zu zucken.'],
      ['fix', 'Minigolf: Am Übergang von der Bahn zum Steg läuft die Bande jetzt sanft auf die Höhe der Brückenkante aus – keine dicke Kante mit senkrechter Stirnfläche mehr.']
    ] },
    { v: 306, date: '2026-11-22', title: 'Weniger Verbindungsfehler · Lobbys räumen sich auf · Brücken in Turbo Rush Evolution', items: [
      ['fix', 'Viele Spieler gleichzeitig führten zu „Gerade nicht erreichbar“-Meldungen. Zeichnen & Raten, Bilderpost und GeoGuessr stauen sich nicht mehr an einer Raumzeile, und Freunde-Panel und Einladungen fragen seltener nach (nur noch bei sichtbarem Tab).'],
      ['fix', '„Laufendes Spiel gefunden“ und Einladungen erscheinen nur noch, wenn die Lobby wirklich noch existiert. Verwaiste Lobbys und Sitzungen werden regelmäßig aufgeräumt; „Verlassen“ wird bei einem Fehler noch einmal versucht.'],
      ['beta', 'Turbo Rush Evolution: Am Brückenanfang springt der Seitenstreifen nicht mehr in einem Schritt, und die Brüstung läuft an Anfang und Ende keilförmig aus – keine dicke Kante mehr.']
    ] },
    { v: 305, date: '2026-11-22', title: 'Zeichnen & Raten: größere Farben und Werkzeuge · Schach: Figuren springen nicht mehr zurück', items: [
      ['update', 'Zeichnen & Raten und Bilderpost: Werkzeuge (46 statt 38–42 px) und Farbfelder (am Handy 38 px, am PC 27 px) sind deutlich größer. In Bilderpost teilen sich die Werkzeuge am schmalen Handy die Breite der Leiste, nichts wird mehr abgeschnitten.'],
      ['fix', 'Schach online: Ein veralteter Spielstand vom Server setzte den eigenen Zug kurz zurück (die Figur sprang zum Startfeld und dann wieder vor). Solange der eigene Zug unterwegs ist, werden solche Stände jetzt ignoriert.'],
      ['update', 'Schach: Das Brett zeichnet nur noch Felder neu, auf denen sich etwas geändert hat (vorher alle 32 Figuren bei jedem Zug) – am Handy läuft es flüssiger.']
    ] },
    { v: 304, date: '2026-11-22', title: 'Bilderpost und Zeichnen & Raten: Kopfzeile im Spiel nicht mehr überdeckt', items: [
      ['fix', 'Bilderpost und Zeichnen & Raten: Im Spiel überdeckten die festen Knöpfe oben rechts (Freunde, Einstellungen) die Zeit und den Fortschritt, sodass sich oben alles überlagerte. Im Spiel wird die feste Leiste jetzt ausgeblendet; die Kopfzeile des Spiels bleibt voll nutzbar.']
    ] },
    { v: 303, date: '2026-11-22', title: 'Lobbys: Verbindungs- und Host-Meldungen nur nach 10 Sekunden', items: [
      ['fix', 'Minigolf, Turbo Rush Evolution und Turbo Rush neu: „Verbindung unterbrochen“, „Wieder verbunden“ und „Du bist jetzt Host“ erscheinen nur noch, wenn die Verbindung bzw. der Host wirklich etwa 10 Sekunden weg war. Kurze Aussetzer heilt der Client selbst, ein eigenes Neu-Verbinden startet erst danach.'],
      ['fix', 'Die Lobby sendet unveränderte Angaben (Name, Auto, Ball …) nicht mehr erneut – das war eine Quelle für ständiges Neuzeichnen und Zittern.']
    ] },
    { v: 302, date: '2026-11-22', title: 'Minigolf: Zoomen und Wischen fühlen sich besser an', items: [
      ['beta', 'Minigolf: Beim Zoomen mit zwei Fingern dreht sich die Kamera nicht mehr unabsichtlich seitlich mit – Drehen macht ein Finger, zwei Finger zoomen und kippen. Das Kippen ist etwas empfindlicher.']
    ] },
    { v: 301, date: '2026-11-22', title: 'Lobbys: kein ständiges „Du bist Host“, weniger Ruckeln', items: [
      ['fix', 'Minigolf, Turbo Rush Evolution und Turbo Rush neu: Die Host-Rolle springt bei kurzen Verbindungsaussetzern (z. B. Handy im Hintergrund) nicht mehr hin und her – ein Wechsel passiert erst, wenn der Host mehr als 3,5 Sekunden fehlt. „Du bist jetzt Host“ erscheint höchstens alle 30 Sekunden.'],
      ['fix', 'Minigolf und Evolution: Die Lobby zeichnet sich nur noch neu, wenn sich wirklich etwas geändert hat (vorher bei jeder Verbindungsmeldung, in Evolution inklusive neu gebauter Streckenvorschau) – das Ruckeln ist weg.']
    ] },
    { v: 300, date: '2026-11-22', title: 'Minigolf am Handy: Menüs bündig, Kamera folgt dem Finger', items: [
      ['fix', 'Minigolf/Turbo Rush Evolution am Handy: Der Start-Knopf in Lobby und Einrichtung schließt unten bündig ab – kein breiter Rand mehr darunter, durch den der Inhalt scheint.'],
      ['fix', 'Minigolf am Handy: Einstellungen und andere Fenster werden nicht mehr von den Zurück- und Konto-Knöpfen oben überdeckt.'],
      ['fix', 'Minigolf am Handy: Die Kamera folgt jetzt dem Finger (nach rechts wischen dreht die Bahn nach rechts). Das Schlagen mit Zurückziehen war schon richtig. Mit der Maus bleibt alles wie bisher; „Kamera ziehen: Umgekehrt“ dreht beides um.']
    ] },
    { v: 299, date: '2026-11-22', title: 'Minigolf: Abschlag auf Überführungen blendet mit aus', items: [
      ['beta', 'Minigolf: Liegt der Abschlag auf einer Überführung, werden Abschlagmatte und die beiden Markierungen jetzt zusammen mit der Fahrbahn durchsichtig, wenn du darunter bist.']
    ] },
    { v: 298, date: '2026-11-22', title: 'Minigolf: Zielpunkte blinken nicht mehr', items: [
      ['fix', 'Minigolf: Die Punkte der Zielhilfe blinkten ständig, weil eine Rundungs-Ungenauigkeit entschied, welche Punkte erscheinen. Jetzt stehen sie in festen Abständen und bleiben ruhig.']
    ] },
    { v: 297, date: '2026-11-22', title: 'Minigolf: normale Kamera unter Brücken', items: [
      ['beta', 'Minigolf: Unter einer Überführung bleibt die Kamera in normaler Höhe – sie wird nicht mehr über die Brücke geschoben (keine Vogelperspektive). Die Brücke dazwischen ist durchsichtig, auch direkt an der Kamera.']
    ] },
    { v: 296, date: '2026-11-22', title: 'Minigolf: Brückenanfang ohne Kante, ruhige Zielhilfe', items: [
      ['beta', 'Minigolf: Am Anfang und Ende von Brücken und Lücken senkt sich die Landschaft jetzt sanft zum Wasser ab, statt wie abgeschnitten zu enden.'],
      ['beta', 'Minigolf: Die Zielhilfe zittert nicht mehr – Richtung und Kraft werden geglättet, die Pfeilspitze sitzt stufenlos am Ende der Punktlinie und springt nicht mehr mit den Punkten.']
    ] },
    { v: 295, date: '2026-11-22', title: 'Minigolf: Zielhilfe ohne Kreis, Pfeil vorn, ruhigere Lücken', items: [
      ['beta', 'Minigolf: Beim Ziehen gibt es keinen Kreis um den Ball mehr, und der Pfeil sitzt vor den Punkten am Ende der Zielhilfe.'],
      ['beta', 'Minigolf: Lücken unter Sprungschanzen sind schmaler, mit nur einer kleinen Pfütze statt eines großen Wasserkreises; die Felswände enden am Boden der Schlucht und sind heller.']
    ] },
    { v: 294, date: '2026-11-22', title: 'Minigolf: Durchblick nur noch bei Brücken und Tunneln', items: [
      ['beta', 'Minigolf: Der Durchblick gilt nur noch für Überführungen, Spiralen und Tunnelröhren. Steine, Hindernisse, Bäume und Bälle bleiben immer voll sichtbar.']
    ] },
    { v: 293, date: '2026-11-22', title: 'Minigolf: Rampe aufgeräumt, offene Kanten weicher, Geländespitzen gekappt', items: [
      ['beta', 'Minigolf: Das gelbe Hinweisschild neben der Rampe ist weg.'],
      ['beta', 'Minigolf: Offene Kanten und die Rampenmündung zeigen keinen dunklen Felsabbruch mehr, sondern eine sanfte Erdkante bis zum Gelände; daneben liegt keine Mulde mehr.'],
      ['beta', 'Minigolf: Schmale, steile Gelände-Spitzen (zum Beispiel unter Überführungen) werden abgeflacht.']
    ] },
    { v: 292, date: '2026-11-22', title: 'Minigolf: normale Kamera mit echtem Durchblick', items: [
      ['beta', 'Minigolf: Überführungen, Tunnel, Hindernisse und Bäume werden nur dort durchsichtig, wo sie dem Blick auf deinen Ball im Weg sind – sofort und ohne Ruckeln. Die ganze obere Fahrbahn wird nicht mehr ausgeblendet, die Kamera bleibt normal, in der Kartenansicht ist alles sichtbar.']
    ] },
    { v: 291, date: '2026-11-22', title: 'Minigolf: Bälle wieder glatt ohne Mulden', items: [
      ['beta', 'Minigolf: Die farbigen Bälle (einfarbig und mit Muster) sind wieder glatt und glänzend – ohne Golfball-Mulden, im Spiel und in der Lobby.']
    ] },
    { v: 290, date: '2026-11-22', title: 'Minigolf: läuft jetzt auf dem Handy, Turbofelder, Stufen und Tunnel', items: [
      ['fix', 'Minigolf: Auf dem Handy brach das Spiel beim Laden ab (Fehler „before initialization“) – behoben. Auf kleinen Bildschirmen ist der Karte-Knopf ein reines Symbol und die Live-Wertung zunächst eingeklappt.'],
      ['beta', 'Minigolf: Zurück zu den farbigen Bällen (einfarbig und mit Muster), jetzt mit feinen, unauffälligen Golfball-Mulden.'],
      ['beta', 'Minigolf: Turbofelder im Design der Plattform – rosa Platte mit dunklem Rand und gelben Pfeilen, pulsiert leicht.'],
      ['fix', 'Minigolf: An den Stufen der Terrassen-Bahnen fehlten Wand und Fläche (man sah durch die Bahn hindurch) – jetzt geschlossen. Tunnelröhren reichen bis zum Boden, ohne Spalt darunter.']
    ] },
    { v: 289, date: '2026-11-21', title: 'Minigolf: einheitlicher Golfball, glatteres Gelände, Rampe ohne Krater', items: [
      ['beta', 'Minigolf: Alle Bälle sind jetzt weiße Golfbälle mit feinen Mulden. Die gewählte Farbe ist die Markierung des Spielers (Ring am Boden, Namensschild, Rand in der Lobby).'],
      ['beta', 'Minigolf: Das ferne Gelände ist glatt statt gezackt (weit weg nur noch die weiche Grundform). Unter der Abkürzungsrampe und an offenen Kanten liegt nur noch eine flache Mulde statt eines tiefen Kraters mit Wasser.'],
      ['beta', 'Minigolf: Bahn-Anzeige und Wertung oben links haben jetzt dasselbe helle Cartoon-Design wie die Knöpfe daneben. Der Abprall an Banden und Bumpern ist per Test abgesichert (Einfallswinkel = Ausfallswinkel).']
    ] },
    { v: 288, date: '2026-11-21', title: 'Minigolf: Ecken, längere Bahnen, Bälle wegschieben, bessere Zielhilfe', items: [
      ['beta', 'Minigolf: Die Ecken hinter dem Abschlag sind geschlossen (kein Keil mehr, durch den man unter die Bahn sah), und auch an Tunneln läuft die Bahn mit einer Böschung in die Landschaft.'],
      ['beta', 'Minigolf: Die Bahnen sind deutlich länger und haben mehr Hindernisse (Einfach ca. 26, Mittel 36, Schwer 42, Extrem 48 Einheiten).'],
      ['beta', 'Minigolf: Bewegliche Hindernisse (Drehbalken, Pendel, Schieber, Mühlenflügel, Karussell) schieben jetzt auch liegende Bälle weg.'],
      ['beta', 'Minigolf: Die Zielhilfe zeigt ein Gummiband der Schleuder, ist flüssiger und ruckelt nicht mehr. Die Lautstärke-Leiste in den Einstellungen füllt sich jetzt passend zum Regler.'],
      ['beta', 'Minigolf: Unter Brücken und Überführungen wird alles durchsichtig, was dem Blick auf den Ball im Weg ist – von oben (Karte) bleibt dagegen alles sichtbar. Das Gelände hat jetzt drei Detailstufen ohne harten Schnitt, die Anzeige oben links passt zum Rest.']
    ] },
    { v: 287, date: '2026-11-21', title: 'Minigolf: Bahn sitzt besser in der Landschaft, schönerer Ball, schlankere Menüs', items: [
      ['beta', 'Minigolf: Die Bahn geht fließend in die Landschaft über – das Gelände steigt sanft bis zur Bande an, und die Außenseite der Bande läuft in die Farbe des Bodens aus (kein dunkler Sockel, der die Bahn wie eine Kiste in der Luft aussehen lässt).'],
      ['beta', 'Minigolf: Der Ball ist eine glatte, glänzende Kugel mit Golfball-Grübchen – im Spiel und in der Lobby gleich.'],
      ['beta', 'Minigolf: Namensfeld und Seed-Eingabe sind aus den Menüs entfernt (der Name kommt aus deinem Account).']
    ] },
    { v: 286, date: '2026-11-21', title: 'Turbo Rush Evolution: fünf verschiedene Autos, kein „Bereit“ mehr, Start immer im Blick', items: [
      ['beta', 'Turbo Rush Evolution: Es gibt fünf sehr unterschiedlich aussehende Autos (Flitzer, Coupé, Monster, Kleinbus, Rennwagen). Alle fahren exakt wie das bisherige Coupé – Tempo, Beschleunigung, Handling, Gewicht und Gelände sind für alle gleich und die Wertebalken sind weg. Das Namensfeld im Auto-Menü entfällt.'],
      ['beta', 'Turbo Rush Evolution: Solo-Rennen und Lobby sind zweispaltig (links Auto bzw. Spieler, rechts Einstellungen und Streckenkarte) und passen auf einen Bildschirm. Abkürzungen sind vorerst abgeschaltet.'],
      ['update', 'Kein „Bereit“ mehr bei Turbo Rush, Turbo Rush Evolution, dem neuen Turbo Rush und Minigolf – der Host startet jederzeit.'],
      ['update', 'In allen Lobbys mit Links-rechts-Aufbau (Minigolf, Turbo Rush Evolution, Turbo Rush neu, GeoGuessr, Zeichnen & Raten, Bilderpost, Minesweeper) bleibt der Start-Knopf unten im Blickfeld, du kannst trotzdem weiter scrollen.']
    ] },
    { v: 285, date: '2026-11-20', title: 'Minigolf: Abkürzungsrampen, Hügel, echte Bälle und klarere Bahnen', items: [
      ['beta', 'Minigolf: Neue Abkürzungen – eine Holzrampe ragt seitlich aus der Bahn. Wer sie trifft, fliegt über die Landschaft und landet auf einem späteren Bahnstück. Jede Abkürzung wird vor dem Spiel mit echten Schlägen geprüft. Neue Bahnform „U-Kurve mit Rampe“.'],
      ['beta', 'Minigolf: Bahnen haben jetzt Hügel – die Bahn steigt an und fällt wieder ab.'],
      ['beta', 'Minigolf: Förderbänder zeigen mit großen gelben Pfeilen, die in Laufrichtung wandern, wohin sie den Ball tragen. Eisflächen sind deutlich größer.'],
      ['beta', 'Minigolf: Hindernisse sehen jetzt nach Holz und Stein aus und passen zur Welt. Das Pendel schwingt auf einem Kreisbogen an einem Seil fester Länge, die Kugeln des Karussells hängen an Seilen über dem Boden.'],
      ['beta', 'Minigolf: Weicher Übergang von der Bahn in die Landschaft (Wiesensaum, Böschung mit Farbverlauf, Gelände ohne Farbsprünge). Die Zaubergärten sind entfernt, die Schneewelt ist weniger grell.'],
      ['beta', 'Minigolf: Oben rechts steht ein größerer Knopf „Karte“; in der Kartenansicht erscheint unten „Zurück zum Ball“.'],
      ['beta', 'Minigolf: Die Lobby ist jetzt auch auf iPad zweispaltig (links Code und Spieler, rechts Einstellungen), „Match starten“ bleibt sichtbar. Dein Ball steht als echte Kugel zwischen Profilbild und Name – antippen, um ihn zu ändern. Neue Bälle mit Mustern.']
    ] },
    { v: 284, date: '2026-11-20', title: 'Minigolf und Turbo Rush Evolution mit GeoGuessr-Menü, Minigolf-Physik, Block Boom sofort', items: [
      ['beta', 'Minigolf und Turbo Rush Evolution: Startseite und Lobby sind jetzt genauso aufgebaut wie bei GeoGuessr – Startkarte mittig auf dem Hintergrund, Lobby mit Raumcode, Spielerliste, „Einladen“ und Einstellungen als Auswahlknöpfe.'],
      ['beta', 'Minigolf: Neue Lobby-Einstellung „Ball-Kollision“ – an: Bälle prallen aufeinander ab und schieben sich an; aus: sie fliegen durcheinander hindurch.'],
      ['beta', 'Minigolf: Echte Schwerkraft beim Absturz und im Loch – der Ball fällt weiter, prallt am Gelände ab oder taucht ins Wasser ein, und rollt am Lochrand hinein, statt nur eine Animation abzuspielen.'],
      ['beta', 'Minigolf: Hinter Wänden und Hindernissen scheint der Ball als farbige Silhouette durch.'],
      ['beta', 'Minigolf: Bahnen sitzen mit einer Böschung in der Landschaft statt auf einer Platte; unter Lücken und Brücken liegt ein Flussbett statt einem Loch. Eis ist deutlich hellblau und glänzend, Förderbänder haben Warnstreifen, und beim ersten Betreten einer Fläche erscheint ein kurzer Hinweis.'],
      ['update', 'Block Boom: Beim Antippen eines Blocks unten wird er sofort ausgewählt und hängt am Finger – ohne Verzögerung.']
    ] },
    { v: 283, date: '2026-11-20', title: 'Minigolf: Loch, Kamera, Berge, Tunnel und mehr Abwechslung', items: [
      ['beta', 'Minigolf: Beim Einlochen fällt der Ball erst sichtbar ins Loch und bleibt kurz am Boden liegen – danach kommen Jubel, Meldung und die Wertung. Am Lochrand sinkt der Ball jetzt zum Loch hin ab; zu schnelle Bälle springen über die Lippe.'],
      ['beta', 'Minigolf: Die Zielhilfe zeigt nur noch die Schussrichtung als gerade Linie, nicht mehr den Weg des Balls.'],
      ['beta', 'Minigolf: Kamera sanfter – Höhe wippt nicht mehr bei Sprüngen und das Ausrichten nach einem Schlag ist langsam. Die Ziehrichtung ist wie früher (umschaltbar in den Einstellungen). Es wird deutlich weniger Dekoration auf der Karte platziert.'],
      ['fix', 'Minigolf: An der Sprungschanze stieß der Ball kurz vor der Kante gegen eine unsichtbare Wand – behoben, man rollt jetzt sauber hoch und ab.'],
      ['beta', 'Minigolf: Berge im Hintergrund, die Landschaft läuft bis zum Horizont. Im Tunnel und unter anderen Bahnen sieht man jetzt durch (Röhre und obere Fahrbahn blenden aus). Das Ziel hat eine einheitliche Farbe statt komischer Dreiecke, am Start von Brücken-Bahnen steht keine hohe Holzwand mehr.'],
      ['beta', 'Minigolf: Die Strandwelt „Tropeninseln“, die Teleporter-Portale und das Wasser auf der Bahn sind entfernt.'],
      ['beta', 'Minigolf: Mehr Abwechslung – manche Bahnen kombinieren zwei Bahnformen, die Breite wechselt, jede Bahn hat ihre eigene Sonnenrichtung, und „Zufällig“ wechselt die Themenwelt von Bahn zu Bahn. Zu ähnliche Bahnen im selben Match werden aussortiert.']
    ] },
    { v: 282, date: '2026-11-20', title: 'Minigolf: Kamera, Loch, Spiralen und Landschaft überarbeitet', items: [
      ['beta', 'Minigolf: Die Kamera klebt jetzt am Ball und folgt ohne Verzögerung; Drehen und Zoomen reagieren schneller.'],
      ['beta', 'Minigolf: Das Loch liegt mittig am Ende der Bahn und ist ein echtes Loch – man sieht in den Schacht, der Ball fällt hinein.'],
      ['beta', 'Minigolf: Auf Rampen bleibt der Ball jetzt liegen, statt ewig zurückzurollen – man kann sofort wieder schlagen.'],
      ['beta', 'Minigolf: Bei Spiralen und Überführungen blendet die obere Fahrbahn durch, sobald man darunter ist oder die Übersicht nutzt. Die Kamera wird dort nicht mehr eingequetscht, und keine Stützpfeiler stehen mehr auf der unteren Bahn. Unter der oberen Fahrbahn liegt normales Gelände statt eines blauen Teichs.'],
      ['beta', 'Minigolf: Die Landschaft läuft bis zum Horizont – in der Übersicht ist kein Rand mehr zu sehen. Der eckige Sandstrand am Wasser ist weg.'],
      ['beta', 'Minigolf: Neue Schwierigkeit „Gemischt“ und neuer Knopf „Zufallsrunde“ – Bahnform, Schwierigkeit und Themenwelt werden automatisch ausgewürfelt.'],
      ['beta', 'Turbo Rush Evolution: Der Tunnel-Torbogen ist ein Steinbogen aus Blöcken mit Schlussstein und passt jetzt farblich zum Berg. Der Sandstreifen am Wasser ist entfernt.']
    ] },
    { v: 281, date: '2026-11-20', title: 'Minigolf überarbeitet, Tunnel in Turbo Rush Evolution dicht', items: [
      ['fix', 'Turbo Rush Evolution: Am Tunnel und an den Tunnelportalen konnte man seitlich durch die Wand fahren – jetzt ist die Wand überall dicht.'],
      ['beta', 'Minigolf: Ein stehender Ball wird nie von Drehbalken, Pendeln, Schiebern oder Toren getroffen; auch direkt nach dem Schlag aus dem Hindernis heraus passiert nichts.'],
      ['beta', 'Minigolf: In den Einstellungen lässt sich die Schlagrichtung (Schleuder oder Direkt) und die Kamera-Ziehrichtung umschalten. Die Häuschen als Dekoration sind entfernt.'],
      ['beta', 'Minigolf: Kakteen, Baumstämme, Pilze, Säulen und Pfosten waren von innen nach außen gedreht (man sah ihre Innenseite) – jetzt sehen sie richtig aus.'],
      ['beta', 'Minigolf: Die Bande um die Bahn hatte Lücken (fehlende Eckstücke hinter dem Abschlag, offene Enden an Stufen, Schanzenlücken und Brücken) – alles ist jetzt geschlossen.']
    ] },
    { v: 280, date: '2026-11-20', title: 'Neu in der DevArena: Minigolf', items: [
      ['beta', 'Minigolf: 3D-Minigolf in einer Low-Poly-Miniaturwelt. Jede Bahn wird neu erzeugt – Kurven, Serpentinen, Spiralen mit Brücke, Terrassen, Rampen, Schanzen, Tunnel, Gabelungen und Teleporter-Abkürzungen – und vor dem Spielen automatisch auf Spielbarkeit geprüft.'],
      ['beta', 'Sechs Themenwelten (Waldtal, Wüstencanyon, Schneegipfel, Tropeninseln, Bergabenteuer, Zaubergärten) und vier Schwierigkeiten von Einfach bis Extrem. Windmühlen, Drehbalken, Pendel, Schieber, Tore, bewegliche Plattformen, Sand, Eis, Wasser, Beschleuniger und Förderbänder.'],
      ['beta', 'Steuerung: im Kreis um den Ball aufsetzen und zurückziehen – Richtung und Kraft wie bei einer Schleuder, mit Zielhilfe. Kamera mit einem Finger drehen, mit zwei Fingern zoomen; am PC Maus, Mausrad und Tastatur.'],
      ['beta', 'Online-Lobby für bis zu 8 Spieler: Alle schlagen gleichzeitig auf derselben Bahn, die Bälle der anderen sind live zu sehen, Live-Wertung, gemeinsamer Bahnwechsel, Ergebnis mit Scorekarte und Revanche. Öffentliche Lobbys erscheinen auf der Startseite des Spiels.']
    ] },
    { v: 279, date: '2026-11-19', title: 'Turbo Rush Evolution: Brücken und Tunnel ohne Lücken', items: [
      ['fix', 'Turbo Rush Evolution: An Brückenköpfen klaffte unter der Zufahrt eine Lücke im Boden – jetzt reicht das Gelände bis an die Brücke, mit Widerlager als Abschluss.'],
      ['fix', 'Turbo Rush Evolution: Im Tunnel konnte man am Fahrbahnrand ins Leere schauen; die Wand schließt jetzt direkt an die Straße an.'],
      ['beta', 'Abkürzungen (Test): statt eines eigenen Feldwegs nur noch ein angedeuteter, abgefahrener Boden, der nahtlos aus dem Straßenrand herausläuft.']
    ] },
    { v: 278, date: '2026-11-19', title: 'Turbo Rush Evolution: Auslaufzonen, Abkürzungen und lebendigere Gegner', items: [
      ['beta', 'Turbo Rush Evolution: Die Reifenstapel in den Kurven sind weg. Außen in engen Kurven gibt es jetzt offene Auslaufzonen, sonst eine niedrige Kurvenmauer.'],
      ['beta', 'Wer zu weit von der Strecke abkommt, irgendwo herunterfällt oder hinter einer Bande landet, wird automatisch zurück auf die Strecke gesetzt.'],
      ['beta', 'Neu zum Ausprobieren: „Abkürzungen (Test)“ in den Renneinstellungen. Manche Kurven haben dann innen keine Bande und einen Feldweg durchs Gras – mit Boost (Nitro) ist man dort schneller, ohne Boost langsamer.'],
      ['beta', 'Die Computergegner fahren jetzt mit eigenem Stil: Draufgänger, Vorsichtige, Drift-Fans und Chaoten wählen andere Linien, bremsen unterschiedlich spät, überholen auf verschiedenen Seiten und machen ab und zu Fehler.'],
      ['beta', 'Strecken: Die sehr langen Strecken sind entfernt, schwere Strecken haben mehr Kurven und kürzere Geraden. Statt eigener Achterkurse können normale Strecken jetzt ab und zu eine Brückenkreuzung haben. Die Buckelpisten sind weg.'],
      ['fix', 'Turbo Rush Evolution: Die Item-Taste reagiert sofort. Ein Druck während der Item-Auswahl stoppt sie, der nächste setzt das Item ein; bei hoher Bildrate gingen Tastendrücke verloren.']
    ] },
    { v: 277, date: '2026-11-19', title: 'Neu in der DevArena: das überarbeitete Turbo Rush', items: [
      ['beta', 'Turbo Rush (neu): Zeitfahren auf echten 3D-Rennstrecken mit Steilkurven, Kuppen und Brückenkreuzungen – Werbemauern, Fangzäune, Kiesbetten und Boxengebäude im Low-Poly-Stil. Keine Items: Es zählt nur deine Zeit.'],
      ['beta', 'Checkpoints mit Zwischenzeiten gegen deine Bestzeit, der Geist deiner Bestzeit fährt mit. Enter/R setzt dich an den letzten Checkpoint, die Rücktaste startet den Lauf sofort neu.'],
      ['beta', 'Time Trial (3 Stunden, täglich, 7 Tage), Solo mit freien Einstellungen und Online-Lobbys, in denen die anderen als Geister mitfahren. Fahrgefühl mit viel Grip; Bremsen und Einlenken lässt das Heck rutschen.'],
      ['beta', 'Turbo Rush Evolution: Berge aus größeren Flächen (wirken mächtiger statt wie Geröll), Tribünen entfernt.']
    ] },
    { v: 276, date: '2026-11-19', title: 'Turbo Rush Evolution: neuer Low-Poly-Look und neues Driften', items: [
      ['beta', 'Turbo Rush Evolution sieht komplett neu aus: Gelände, Berge, Bäume, Felsen, Wasser, Wolken und Autos im einheitlichen Low-Poly-Stil mit klaren Facetten.'],
      ['beta', 'Berge und Hügel haben jetzt breite, natürliche Formen. Die extremen Spitzen und Zacken im Gelände sind verschwunden; Straße und Gelände gehen mit sauberen Böschungen ineinander über, Tunnel bekommen richtige Portale.'],
      ['beta', 'Neues Driften wie bei Fun-Racern: Drift-Taste drücken – das Auto hüpft kurz, beim Aufsetzen mit Lenkung schwenkt das Heck aus und der Drift trägt durch die Kurve. Einlenken macht ihn enger, Gegenlenken weiter, kein Ausbrechen oder Drehen mehr. Dazu Reifenspuren, Funken und Rauch im neuen Stil.'],
      ['beta', 'Neue Rundkurse nach dem Vorbild echter Rennstrecken: Haarnadeln, Schikanen, Kurvenfolgen und verwinkelte Stadtkurse – jede Strecke sieht anders aus, lange Geraden gibt es nicht mehr.'],
      ['beta', 'Handy: Gelenkt wird jetzt mit einem stufenlosen Stick (Daumen links irgendwo aufsetzen und seitlich ziehen), Gas gibt es automatisch.'],
      ['beta', 'Alpenpass: Man fährt durch ein Tal zwischen Felswänden, grüne Almen und Wälder liegen darüber und dahinter, ganz oben Schnee. Canyon mit Sandsteinmauer am Fahrbahnrand, Tunnelportale im Hang, neues Zieltor im Low-Poly-Stil.'],
      ['beta', 'Sprungschanzen und Luft-Tricks sind vorerst entfernt. Die Lenkung reagiert direkter.'],
      ['beta', 'Die Sonnenküste ist entfernt; es gibt jetzt Alpenpass, Rotfels-Canyon und Gletscherpass.'],
      ['fix', 'Turbo Rush Evolution: Autos zittern nicht mehr und liegen in Steilkurven sauber auf der Fahrbahn.'],
      ['fix', 'Turbo Rush Evolution: Leitplanken sind lückenlos verbunden, die rot-weiße Steilwand steht außen statt innen in der Kurve, Banden schweben nicht mehr über dem Boden.'],
      ['fix', 'Turbo Rush Evolution: An Achterkursen standen Brückenpfeiler mitten auf der unteren Fahrbahn.']
    ] },
    { v: 275, date: '2026-11-18', title: 'Neu in der DevArena: Turbo Rush Evolution', items: [
      ['beta', 'Turbo Rush Evolution: eine komplett neue Fun-Racer-Version von Turbo Rush, vorerst nur in der DevArena. Jede Strecke wird aus einem Seed neu gebaut – jetzt in echtem 3D mit Bergauf- und Bergabpassagen, Kuppen, Sprungschanzen über Kiesgruben, Buckelpisten, Steilkurven, Tunneln durch Berge, Talbrücken über Flüsse und Achterkursen, die sich auf einer Brücke selbst überqueren.'],
      ['beta', 'Vier Landschaften (Alpenpass, Rotfels-Canyon, Sonnenküste, Gletscherpass), Gelände passend zur Strecke, Boost-Felder, Item-Kapseln und Startportal mit Ampel.'],
      ['beta', 'Neue Fahrphysik mit Schwerkraft: Autos werden bergauf langsamer, fliegen über Kuppen und Schanzen und landen sauber. Drift mit drei Turbo-Stufen, Tricks in der Luft, Raketenstart beim Countdown.'],
      ['beta', 'Fünf Alltagsautos (Flitzer, Limousine, Coupé, Pickup, Kleinbus) und neun eigene Items wie Schockpuck, Suchdrohne, Ölfleck, Schutzblase, Windmagnet und Orbitalstrahl. Solo gegen bis zu 11 Computergegner oder online per Lobby-Code, auf Wunsch mit Bots.'],
      ['update', 'Das bisherige Turbo Rush bleibt unverändert; Evolution nutzt nur dessen Streckengenerator als Grundlage.']
    ] },
    { v: 274, date: '2026-11-18', title: 'Skyward Defense: ruhigere Upgrade-Felder', items: [
      ['beta', 'Upgrade-Panel: Alle drei nächsten Upgrades sind gleichzeitig sichtbar, ohne Scrollen (Desktop und Tablet). Die Felder haben immer dieselbe Größe und fassen jedes Upgrade samt Beschreibung; beim Upgraden springt nichts. Der gelbe Rahmen ist weg. Die genauen Zahlen stehen im „i“ und unter „Eigene Effekte“.']
    ] },
    { v: 273, date: '2026-11-18', title: 'Skyward Defense: festes Upgrade-Panel, Mörser-Zielpunkt, Aktivitätsdiagramm', items: [
      ['beta', 'Neues Upgrade-Panel mit fester Größe: Die Beschreibung steht direkt unter jedem Upgrade, gekaufte Stufen sind markiert. Je Pfad steht nur das nächste Upgrade, gekaufte Stufen stehen im Tab „Eigene Effekte“. Verstärkende Einheiten erscheinen als kleine Symbole neben dem Namen (Antippen zeigt Herkunft und Werte). Das „i“ öffnet wie gewohnt den Skill-Tree. Auf dem Spielfeld gibt es keine Effektsymbole mehr.'],
      ['beta', 'Mörser: Reichweite über die ganze Karte, dazu ein fester Zielpunkt, den Pippa dauerhaft beschießt. Das Zielradar (Feuerleitstand, Stufe 2) schaltet die automatische Zielwahl wieder frei.'],
      ['beta', 'Strahlkanone und Sonnenstrahl-Projektor zeigen einen durchgehenden, ruhigen Strahl statt einzelner Blitze.'],
      ['beta', 'Stufe 5 gibt es pro Verteidiger-Typ und Upgrade-Pfad nur bei einer Einheit. Wird sie verkauft, ist die Stufe wieder frei.'],
      ['beta', 'Meldungen erscheinen oben am Bildschirmrand (höchstens drei, mit sanftem Ein- und Ausblenden). Die Boss-Anzeige oben links gibt es nur noch bei echten Bossen (Gewitterkoloss, Sturmschmiede).'],
      ['update', 'Freunde-Panel: Unten zeigt ein Diagramm, zu welchen Uhrzeiten wie viele angemeldete Spieler gleichzeitig online waren (letzte 24 Stunden oder Durchschnitt je Uhrzeit). Es zählt nur, was tatsächlich erfasst wurde.']
    ] },
    { v: 272, date: '2026-11-18', title: 'Skyward Defense: Helden, neue Verteidiger, Minigun-Dauerfeuer', items: [
      ['beta', 'Minigun: Mecki feuert jetzt dauerhaft in die eingestellte Richtung – auch ohne Gegner. Die Kugeln fliegen unbegrenzt weit und streuen dabei immer breiter. Mit der Zielautomatik richtet sich die Minigun selbst aus, der Knopf für die Richtung verschwindet.'],
      ['beta', 'Vier neue Verteidiger: Bumerangwerfer Kori, Mörserschützin Pippa, Dornendruidin Flora und Klebeschleuder Gummo – jeweils mit drei eigenen Upgrade-Pfaden.'],
      ['beta', 'Zwei Helden zur Auswahl vor der Partie: Pyra (Feuer) und Tonk (Zeit). Der gewählte Held sammelt automatisch Erfahrung, steigt bis Level 10 auf und verändert dabei sichtbar sein Aussehen.'],
      ['beta', 'Effektsymbole: Verstärkte Türme zeigen das Symbol der unterstützenden Einheit. Antippen erklärt, was der Effekt bewirkt und wie stark er ist.'],
      ['beta', 'Spielfeld ohne Zoom: Der spielbare Bereich wird in jedem Format so groß wie möglich eingepasst, der Hintergrund füllt den Rest.'],
      ['beta', 'Neue Optik: keine Bodenscheiben mehr, ein neues Affenzelt, Figuren verändern sich mit den Upgrades und der Handelsposten wird mit „Großbank“ zum Bankgebäude.'],
      ['fix', 'Skyward Defense: Upgrades wie „Doppelsterne“ oder „Wirbelwurf“ feuern jetzt tatsächlich mehrere Geschosse.']
    ] },
    { v: 271, date: '2026-11-18', title: 'GeoGuessr wieder offen, Memory aufgeräumt', items: [
      ['fix', 'GeoGuessr: Das Spiel war versehentlich nur für verifizierte Accounts offen und ist wieder für alle spielbar.'],
      ['update', 'Memory: Die Häkchen auf gefundenen Paaren und die Zeile „… ist dran“ sind weg. Wer dran ist, ist oben im Spielerfeld deutlich umkreist, und online erscheint unten „Du bist dran“, sobald dein Zug beginnt.'],
    ] },
    { v: 270, date: '2026-11-17', title: 'Skyward Defense: Bedienung wie im Original-Genre', items: [
      ['beta', 'Skyward Defense: Start, Tempo und Auto-Start sowie Leben, Geld und Welle stehen jetzt oben als Pillen. Die Turmkarten sind komplett in der Kategoriefarbe eingefärbt.'],
      ['beta', 'Das Upgrade-Fenster öffnet sich direkt neben dem Affen und zeigt nur Icon, Name und Preis – antippen zeigt, was das Upgrade macht. Alle Werte stehen im „i“, das das Spiel pausiert und auf einen Bildschirm passt.'],
    ] },
    { v: 269, date: '2026-11-17', title: 'Skyward Defense: großer Umbau (Beta)', items: [
      ['beta', 'Skyward Defense komplett überarbeitet: Nach der Kartenwahl lädt die Karte im Vollbild, die erste Welle startest du selbst – optional mit Auto-Start ab Welle 2.'],
      ['beta', '13 neue Affen- und Maschinen-Verteidiger in vier Kategorien (Basis, Militär, Magie, Support) mit je drei eigenen Upgrade-Pfaden; Info-Symbol und Lexikon zeigen den vollständigen Skill-Tree.'],
      ['beta', 'Neue Gegner mit Schichtsystem (Farbstufen, Eisen, Schwarz, Weiß, Sturm, Prisma, Stein, Zeppeline), Tarnung, Nachwachsen und Verstärkung.'],
      ['beta', 'Separates Upgrade-Panel, Einstellungen im Turmshop, aufgeräumte Karten ohne Häuser und Flugbahnen. Keine Hintergrundmusik und keine Garderobe mehr.'],
    ] },
    { v: 268, date: '2026-11-17', title: 'GeoGuessr: Freunde-Tipps in der Daily-Übersicht', items: [
      ['update', 'GeoGuessr Daily: Nach „Daily geschafft“ siehst du die Karte mit deinen Tipps wieder. Tippst du auf eine Runde (Liste oder Pin), erscheinen die Tipps deiner Freunde dazu mit Profilbild, Entfernung und Punkten.'],
      ['update', 'GeoGuessr: „Lokale Spielstände löschen“ aus den Einstellungen entfernt.'],
      ['fix', 'GeoGuessr Daily: Öffnest du ein fertiges Daily direkt nach dem Seitenaufruf, wird die Karte jetzt geladen und nicht mehr leer angezeigt.'],
    ] },
    { v: 267, date: '2026-11-17', title: 'Versionsverlauf und GeoGuessr-Übersicht', items: [
      ['update', 'GeoGuessr (Solo und Daily): Die Übersichtskarte zeigt die fünf richtigen Orte als Pins mit den Zahlen 1–5 und deine Tipps mit deinem Profilbild – verbunden durch eine Linie.'],
      ['update', 'Pin antippen zeigt Runde, Entfernung und Punkte; die Rundenliste daneben ist anklickbar und zoomt auf die Runde. Liegen Tipp und Ort dicht beieinander, werden beide Pins auseinandergeschoben.'],
      ['neu', 'Einstellungen: neuer Bereich „Versionsverlauf“ mit allen Änderungen seit Mai 2026.'],
    ] },
    { v: 265, from: 263, date: '2026-11-17', title: 'Neue Beta-Spiele in der DevArena', items: [
      ['beta', 'Minesweeper (Einzelspieler und Duell) und das neu aufgebaute Skyward Defense sind in der DevArena testbar.'],
      ['update', 'Support-Häkchen: Support-Mitglieder werden im Profil gekennzeichnet.'],
    ] },
    { v: 262, date: '2026-11-16', title: 'Schach: gleitende Figuren', items: [
      ['update', 'Schach: Figuren gleiten nach jedem Zug (auch Rochade) vom Start- zum Zielfeld, ebenso beim Zurücknehmen und Zurückblättern. Bei „Bewegung reduzieren“ aus.'],
    ] },
    { v: 261, date: '2026-11-16', title: 'GeoGuessr-Überarbeitung und gemeinsamer Endstand', items: [
      ['update', 'GeoGuessr: Zufallsorte 1–35 km neben den bekannten Städten (wie im Original), Daily mit Bewegung, gerade Linie zum Ziel.'],
      ['update', 'GeoGuessr-Duell: Punkte prallen zusammen, dann fliegt der Schaden in den Verlierer; 1-gegen-1-Endstand mit Krone und Tränen. Solo: Ergebnisleiste über der Vollbildkarte, Übersicht als eigene Seite.'],
      ['update', 'Gemeinsamer 1-gegen-1-Endstand, jetzt auch bei 4 Gewinnt.'],
      ['update', 'Schach: neue Figurensätze „Comic“ und „Bonbon“. Block Boom: Feld mittig.'],
      ['fix', 'Turbo Rush: Einstellungsknopf im Rennen war verdeckt; „Rennen verlassen“ fragt nach und führt zurück in die Lobby.'],
      ['fix', 'Freundesliste: Fehler bei der Titelsuche behoben. Registrierung ohne Beispielnamen, mit Hinweis zum Benutzernamen.'],
      ['update', 'Hub: Hintergrund nur auf den Startseiten der Spiele, im Spiel eine ruhige Fläche; Spielname einheitlich oben links.'],
    ] },
    { v: 251, from: 226, date: '2026-11-16', title: 'Oberflächen, Wortlisten, Spielabläufe', items: [
      ['update', 'Spieloberflächen, Kopfzeilen und Einstellungsfenster überarbeitet; Wordle mit neuen Wortlisten.'],
      ['update', 'Zeichnen & Raten und Schätzfragen wiederholen keine Begriffe/Fragen mehr.'],
      ['update', 'GeoGuessr-Duell startet standardmäßig mit ∞ Runden und geht automatisch zur nächsten Runde weiter. Wordle-Daily zeigt Profilbilder.'],
    ] },
    { v: 225, from: 198, date: '2026-11-15', title: 'GeoGuessr, 2048, Schach-Labor und Kontosynchronisierung', items: [
      ['neu', 'GeoGuessr: Daily, Solo und Online-Lobby mit Duell-Modus (Leben, Schadens-Multiplikator, Teams, Eile-Timer).'],
      ['neu', '2048 mit Bestenliste (wie Block Boom, vom Server geprüft).'],
      ['neu', 'Schach-Labor und Schach-Analyse zum Ausprobieren und Auswerten von Partien.'],
      ['update', 'Konto-Synchronisierung: Wordle-Daily, Sudoku und Schach-Bot-Fortschritt wandern mit dem Konto auf jedes Gerät; Online-Räume lassen sich nach einem Neuladen wieder betreten.'],
      ['update', '62 neue Profilbilder (88 insgesamt).'],
      ['update', 'Schätzfragen: „Alleine spielen“, Daily-Ergebnisse der Freunde, kein Überspringen durch den Host mehr.'],
      ['neu', 'Verwaltung: Konten können gesperrt werden (Bann-Bildschirm). Impressum, Datenschutz, Nutzungsbedingungen und Kontakt & Melden als eigene Seiten.'],
    ] },
    { v: 197, from: 192, date: '2026-11-09', title: 'Pencil-Hinweis, Solitär, Zeichenchat', items: [
      ['neu', 'Animierter Apple-Pencil-Hinweis in den Lobbys (abschaltbar unter Aussehen bzw. Profil).'],
      ['neu', 'Solitär ist im Hub als „in Bearbeitung“ eingetragen.'],
      ['update', 'Zeichnen & Raten: Chat verbessert; Admin-Profile erweitert.'],
      ['fix', 'Block Boom: Ziehen bleibt auch bei unterbrochenen Animationen bedienbar.'],
    ] },
    { v: 191, from: 188, date: '2026-11-08', title: 'Casino-Design, Suika und Schach-Bots', items: [
      ['update', 'Casino: einheitliches Cartoon-Design und Effekte in allen 12 Spielen.'],
      ['update', 'Block Boom: neue Effekte.'],
      ['update', 'Suika: neues Design und Animationen. Schach: Bots aktualisiert.'],
    ] },
    { v: 181, from: 175, date: '2026-11-08', title: 'Block Boom, Bilderpost, neue Icons', items: [
      ['neu', 'Block Boom: Block-Puzzle mit Bestenliste.'],
      ['neu', 'Bilderpost (Stille Post) für 3–20 Spieler.'],
      ['update', 'Neues App- und Browser-Icon „Spioniro-S“.'],
      ['fix', 'Profilbilder erscheinen in Freundesliste und Bestenlisten; Profileinstellungen, mobile Spielansichten und Benachrichtigungen verbessert.'],
    ] },
    { v: 162, from: 151, date: '2026-11-08', title: '4 Gewinnt, Zeichnen & Raten, Sudoku Daily', items: [
      ['neu', '4 Gewinnt ist freigegeben.'],
      ['neu', 'Zeichnen & Raten (2–20 Spieler) mit Lobby und großer Wortliste.'],
      ['neu', 'Sudoku Daily (jeden Tag ein neues Rätsel) plus Zufallsrätsel.'],
      ['update', 'Schätzfragen: überarbeiteter Fragenkatalog mit Einheiten. Imposter: sichere Online-Räume. Kurze Raumcodes für alle Spiele.'],
    ] },
    { v: 150, from: 149, date: '2026-11-07', title: 'Einheitliche Startmenüs und Cartoon-Looks', items: [
      ['update', 'Alle Spiele bekommen dasselbe Startmenü; Online-Einladungen an Freunde.'],
      ['update', 'Cartoon-Look für Sudoku, 4 Gewinnt (mit Fallanimation), Schiffe versenken, Memory und Schach; Schach ist nicht mehr Beta.'],
      ['update', 'Bestenlisten zeigen nur noch Spieler mit Konto. Kopfleisten laufen über die volle Breite.'],
      ['update', 'Turbo Rush: Formel-Rennwagen. Dumpfere, angenehmere Soundeffekte, sanfter Übergang vom Hub ins Spiel.'],
    ] },
    { v: 148, from: 146, date: '2026-11-06', title: 'Cartoon-Redesign', items: [
      ['update', 'Komplett neues Design für Hub, UNO, Wordle, Imposter, Freunde und Einstellungen; eigene Icons und Profilbilder statt Emojis.'],
      ['neu', 'Einstellungen mit Tabs für Profil, Konto und Extras. Eigenes Profilbild malen (mit Konto).'],
      ['update', 'Online-Modi nur noch mit Konto. Bessere Lesbarkeit (Kontrast) und Kopfzeilen in allen fertigen Spielen. Das schwarze Theme entfällt.'],
      ['fix', 'Wordle: Eingabe ohne Sperre, schnelle Taps gehen nicht mehr verloren.'],
    ] },
    { v: 145, from: 137, date: '2026-09-27', title: 'Partyspiele und Räume', items: [
      ['neu', 'Wordle (Daily mit Freunden), Schätzfragen, 4 Gewinnt und Partyspiele-Bereich.'],
      ['update', 'Gemeinsames Raum-System für Online-Spiele; geheime Hintergründe sind jetzt serverseitig geschützt.'],
    ] },
    { v: 136, from: 120, date: '2026-09-20', title: 'Freunde, Turniere und Belohnungen', items: [
      ['neu', 'Sudoku (Einzelspieler).'],
      ['neu', 'Social-System: Freunde, Profile und Benachrichtigungen.'],
      ['neu', 'Turbo Rush: Time-Trials mit Tagessieger. Geplante Turniere und persönliche Belohnungen, geheime Belohnungscodes.'],
      ['update', 'UNO: bessere Zuganzeige und Spielbeschreibungen.'],
    ] },
    { v: 112, from: 103, date: '2026-06-16', title: 'Quoridor, Schach, Skyward Defense', items: [
      ['neu', 'Quoridor (Juni), Schach (9. Juni) und Skyward Defense (Beta, 16. Juni).'],
    ] },
    { v: 97, from: 93, date: '2026-05-28', title: 'Casino, Schiffe versenken, Memory', items: [
      ['neu', 'Casino (ab 19. Mai) mit mehreren Spielen, Schiffe versenken und Memory (24. Mai).'],
      ['neu', 'DevArena: Bereich für Beta-Spiele (28. Mai).'],
    ] },
    { v: 75, from: 75, date: '2026-05-16', title: 'Start der Plattform', items: [
      ['neu', 'Spioniro (Imposter), UNO (Color Clash), Turbo Rush und Suika im gemeinsamen Hub.'],
    ] },
  ];

  var LABEL = { neu: 'Neu', update: 'Update', fix: 'Fix', beta: 'Beta' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmtDate(d) { var p = String(d).split('-'); return p.length === 3 ? p[2] + '.' + p[1] + '.' + p[0] : esc(d); }
  function vLabel(e) { return e.from && e.from !== e.v ? 'Version ' + e.from + '–' + e.v : 'Version ' + e.v; }
  var SHOWN = 5;

  function entryHtml(e) {
    return '<article class="cl-entry"><header class="cl-head"><b class="cl-ver">' + esc(vLabel(e)) + '</b><time class="cl-date" datetime="' + esc(e.date) + '">' + fmtDate(e.date) + '</time></header>' +
      '<h4 class="cl-title">' + esc(e.title) + '</h4><ul class="cl-list">' +
      e.items.map(function (it) { return '<li><span class="cl-tag cl-' + esc(it[0]) + '">' + esc(LABEL[it[0]] || it[0]) + '</span><span class="cl-txt">' + esc(it[1]) + '</span></li>'; }).join('') +
      '</ul></article>';
  }

  /** Versionsverlauf in einen Container schreiben (mehrfaches Aufrufen ist ungefährlich). */
  function render(host) {
    if (!host) return;
    var top = ENTRIES[0], expanded = host.dataset.clAll === '1';
    var list = expanded ? ENTRIES : ENTRIES.slice(0, SHOWN);
    host.classList.add('cl-wrap');
    host.innerHTML = '<div class="cl-now"><span class="cl-now-k">Aktuelle Version</span><b class="cl-now-v">' + top.v + '</b><span class="cl-now-d">vom ' + fmtDate(top.date) + '</span></div>' +
      list.map(entryHtml).join('') +
      (ENTRIES.length > SHOWN ? '<button class="c-btn c-btn--ghost cl-more" type="button">' + (expanded ? 'Weniger anzeigen' : 'Ältere Versionen anzeigen') + '</button>' : '');
    var more = host.querySelector('.cl-more');
    if (more) more.addEventListener('click', function () { host.dataset.clAll = expanded ? '0' : '1'; render(host); });
  }

  window.SpioniroChangelog = { entries: ENTRIES, version: ENTRIES[0].v, render: render };
})();
