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
