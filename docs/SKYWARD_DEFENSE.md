# Skyward Defense – Spielkonzept, Bedienung, Technik und Balancing

Stand: 18. November 2026 (dritter Umbau: Minigun-Dauerfeuer, vier neue Verteidiger, zwei Helden, Effektsymbole,
Upgrade-Optik, Spielfeld ohne Zoom; Abschnitt 10). Vorher: 17. November 2026 (zweiter Umbau, „UI-, Gameplay- und Charakter-Rework“). Das Spiel liegt weiterhin nur in der
DevArena (Beta, `beta-guard.js`); Freigabeschritte stehen in
[PROJEKT_DOKUMENTATION.md](../PROJEKT_DOKUMENTATION.md#skyward-defense).

## 1. Ziel des Umbaus

Der Nutzer hat die erste Neufassung (Rußflotte aus Maschinen, 8 Tierfiguren, Höhenrouten) als unübersichtlich und
nicht hochwertig genug bewertet und ausdrücklich verlangt, sich bei **Bedienbarkeit, Turmkategorien, Upgrade-Prinzip
und Gegnermechanik** an *Bloons TD 6* zu orientieren. Umgesetzt wurden deshalb die **Spielprinzipien** des Genres
(vier Turmkategorien, drei Pfade × fünf Stufen mit Kreuzpfad-Regel, Schichtgegner mit Farbstufen und Spezial-
Resistenzen, Tarnung/Nachwachsen/Verstärkt, Zeppelin-Klasse, manueller Wellenstart). **Grafik, Figuren, Namen, Texte,
Karten und Klang sind eigene Arbeit**: keine Original-Assets, keine Original-Turm- oder Gegnernamen (z. B. „Eisen“,
„Sturm“, „Prisma“, „Stein“, „Rußzeppelin“ statt der Originalbegriffe), eigene Figuren (Affen mit Fliegerbrille,
Kapseldrohnen statt Ballons), eigene Upgrade-Bäume und Werte.

## 2. Ablauf und Oberfläche

1. **Kartenwahl** und Missionsaufbau (Schwierigkeit, Kampagne/Endlos, Herausforderungen) sind im Ablauf unverändert.
2. „Karte laden“ öffnet das Spiel im **Vollbild** (keine Kopfzeile, kein Plattform-Rahmen, keine Scrollbalken). Es
   startet **keine Welle**: Der Spieler sieht Karte, Shop, Startgeld und Leben und platziert die ersten Türme.
3. Erst ein Klick auf **„Welle 1 starten“** (oder Leertaste) startet die erste Welle. Der Schalter **Auto-Start**
   startet Wellen automatisch, sobald das Feld frei ist – nie die erste Welle und nie nach dem Fortsetzen eines Spielstands.
   Während einer Welle kann die nächste früh gestartet werden; Tempo 1×/2×/3×.
4. **Skalierung (seit Umbau 3, ohne Zoom):** Der **spielbare Bereich** (`R.play`: alle Inseln, Wege, Portale, Festung,
   Sockel – automatisch aus den Kartendaten berechnet) wird immer vollständig und so groß wie möglich in die verfügbare
   Fläche (Bildschirm minus Shop und Leiste) eingepasst (`render.js` → `view()`). Der **dekorative Hintergrund**
   (Himmel, Wolken, überstehende Inselränder) ist davon getrennt: Er füllt den Rest bei breiten Bildschirmen und wird
   auf kleinen Displays seitlich bzw. oben/unten abgeschnitten. Zoomen (Mausrad, Pinch, Knöpfe) und Verschieben gibt
   es nicht mehr; jeder Bauplatz bleibt in jedem Format sichtbar und mit Maus wie Touch exakt treffbar.
5. **Oben auf dem Spielfeld** (Pillen): Leben ❤, Geld, „Welle x/y“, **Start** (während einer Welle „Nächste“),
   Tempo 1×/2×/3× und Auto-Start. **Rechter Rand:** Kategorien (Alle, Basis, Militär, Magie, Support), Zahnrad für die
   Einstellungen, Turmkarten (komplett in der Kategoriefarbe, Bild, Name, Preis, „i“ – ohne Kategorie-Text) und die
   Vorschau der nächsten Welle.
6. **Upgrade-Fenster:** Antippen eines platzierten Turms öffnet ein eigenes Fenster **direkt neben dem Affen** (rechts
   davon, sonst links; auf schmalen Bildschirmen darüber/darunter). Es zeigt Bild, Name, Zielwahl, die drei Pfade mit
   Icon, Upgrade-Name und Preis-Knopf sowie Fähigkeit und Verkaufswert. Antippen eines Upgrades zeigt darunter, was es
   macht (mit genauer Werteänderung und Preis).
7. **Info-Fenster** („i“ im Shop oder im Upgrade-Fenster) **pausiert das Spiel** und passt auf einen Bildschirm: Bild,
   Beschreibung, Stärken/Schwächen, alle Werte (Angriffstyp, Schaden, Angriffstempo, Reichweite, Durchschlag) und der
   **Skill-Tree horizontal** – drei Reihen mit je fünf Knoten (Icon + Name) von links nach rechts mit Verbindungspfeilen.
   Antippen eines Knotens zeigt darunter Wirkung, genaue Werteänderung und Preis. Die Lexikon-Detailseite nutzt
   dieselbe Darstellung.
8. **Einstellungen** (Zahnrad im Shop, `P`, `Esc`): pausieren das Spiel; Soundeffekte an/aus, Effektlautstärke,
   Grafik (voll/sparsam), Hinweise, Weiterspielen, Neu starten, Spiel verlassen.
9. **Entfernt:** Titel im Spiel, separater Einstellungsknopf, Pause-Dialog (in den Einstellungen aufgegangen),
   Hintergrundmusik, Garderobe/Skins, Häuser und Bauten auf den Karten, Höhenrouten (Flugbahnen) und Wolkenbrücken.
   Wege über offenem Himmel sind jetzt durchgehende Holzbrücken in Wegbreite.

## 3. Regeln

- **Schichtsystem:** Jede Kapsel ist eine Hülle um kleinere Kapseln. Schaden = abgetragene Schichten; überschüssiger
  Schaden geht sofort auf das Innere. Durchbruch kostet so viele Leben, wie Schichten übrig sind.
- **Schadensarten** (`towers.js` → `DTYPES`):

| Art | Prallt ab an | Typische Quellen |
|---|---|---|
| Spitz | Eisen | Speer, Pfeile, Sterne, Nägel |
| Magie | Eisen | arkane Kugeln |
| Explosiv | Schwarz, Sturm | Kanonier, Raketen, Bomben |
| Frost | Weiß, Sturm | Frostaffe |
| Wucht, Feuer, Energie, Säure | – | Scharfschütze, Brandpfeile, Blitze/Laser, Alchemie |

  Upgrades und Auren können Immunitäten aufheben (Panzerbrecher, Glutladung, Bronzeklang, Kälteschmiede …).
- **Tarnung:** nur Türme mit Tarnsicht zielen; Flächenschaden, Frostwellen und Fallen treffen trotzdem.
  **Nachwachsen:** nach 3 s ohne Treffer eine Schicht zurück (bis zur Ursprungsstufe). **Verstärkt:** doppelte
  Trefferpunkte bei Eisen, Stein und Zeppelinen.
- **Upgrades:** 3 Pfade × 5 Stufen; ein Pfad bis 5, ein zweiter bis 2, der dritte gesperrt. Verkaufen erstattet 70 %.
- **Auren** wirken auf Türme in Reichweite; gleiche Auren stapeln nicht (die stärkste zählt).
- **Wirtschaft:** 1 Münze je Schicht (ab Welle 51 halbiert, ab 61 stark reduziert), Wellenbonus `110 + 3·Welle`,
  Zeppelin-Prämien, Einkommens-Upgrades (Handelsposten, Alchemistin, Scharfschütze, Trommelmajor).

## 4. Verteidiger (17 Einheiten, 255 Upgrades, 2 Helden)

Alle Einheiten sind eigene Cartoon-Figuren (Affen mit individueller Kleidung, Ausrüstung und Waffe; das
Sturmelementar ist ein Gewitterwesen). **Es gibt keine Bodenscheibe unter den Figuren mehr.** Upgrades verändern das
Aussehen sichtbar: je Pfad ein Edelstein in der Pfadfarbe auf der Brust (wächst mit der Stufe), ab Stufe 3 ein
Schulterstück, Stufe 5 goldene Funken; dazu die eigenen Ausbauten jeder Einheit (Waffe, Hut, Rucksack, Kleidung).

| Kategorie | Einheit | Preis (Normal) | Rolle | Pfade |
|---|---|---|---|---|
| Basis | Speerwerfer „Kiko“ | 150 | günstiger Startverteidiger | Speerspitze · Wurftechnik · Reichweite |
| Basis | Bogenschützin „Lia“ | 225 | schneller Einzelschaden | Feuerpfeile · Schnellschuss · Adlerauge |
| Basis | **Bumerangwerfer „Kori“** | 280 | trifft auf Hin- und Rückweg | Flugbahn · Schärfe · Wurfkunst |
| Basis | Schattenaffe „Ren“ | 340 | Tarnungsentdeckung | Klingenkunst · Ablenkung · Mondpfad |
| Militär | Scharfschütze „Oskar“ | 260 | große Reichweite, Wucht | Kaliber · Splitter · Schnellladen |
| Militär | Kanonier „Bruno“ | 375 | Flächenschaden | Sprengkraft · Streuung · Spezialmunition |
| Militär | Minigun „Mecki“ | 525 | Dauerfeuer mit wachsender Streuung | Lauf-Werk · Raketenturm · Zielsystem |
| Militär | **Mörserschützin „Pippa“** | 600 | Artillerie über die halbe Karte | Kaliber · Munition · Feuerleitstand |
| Magie | Wolkenmagier „Merlo“ | 340 | magischer Verteidiger | Arkane Kraft · Feuerzauber · Weisheit |
| Magie | **Dornendruidin „Flora“** | 390 | Dornenfächer, Wurzelfallen, Segen | Dornen · Wurzeln · Segen |
| Magie | Alchemistin „Ziva“ | 410 | Säure, Verstärkung, Gold | Säure · Elixiere · Goldkunst |
| Magie | Sturmelementar „Volta“ | 675 | Kettenblitz, Kontrolle | Hochspannung · Wirbelwind · Statik |
| Support | Frostaffe „Yuki“ | 340 | Verlangsamung | Kältewelle · Eisfelder · Raureif |
| Support | **Klebeschleuder „Gummo“** | 285 | Verlangsamung durch Kleber | Klebstoff · Streuung · Chemie |
| Support | Ingenieurin „Nell“ | 300 | Geschütze, Fallen, Technik | Geschütze · Nagelfallen · Technik |
| Support | Affenzelt „Mama Bongo“ | 750 | Buffs, Rabatte | Lagerfeuer · Wachposten · Versorgung |
| Support | Handelsposten „Goldie“ | 825 | Ressourcenproduktion | Ernte · Bank · Markt |

**Gebäude:** Das **Affenzelt** ist ein gestreiftes Rundzelt mit Zackenborte, Mama Bongo im Kopftuch am Eingang,
Lichterkette, Laterne, Amboss, Fahnen, Kisten und Geldsack – jede Stufe fügt sichtbar etwas hinzu. Der **Handelsposten**
wächst mit dem Bank-Pfad: Marktstand → Laden → zweistöckiges Kontor → ab **Großbank (b4)** ein steinernes
**Bankgebäude** mit Säulen, Giebel, „BANK“-Fries, Tresortür und Münzemblem → ab Goldreserve (b5) mit goldener Kuppel.
Der Ernte-Pfad (a) stellt Säcke, Kisten und Wagen daneben, der Markt-Pfad (c) hängt Wimpelketten und Fahnen auf.

Jedes Upgrade hat einen eigenen Namen (keine Dopplungen zwischen Charakteren, vom Test geprüft) und eigene Effekte.
Beispiel Speerwerfer: *Geschärfte Spitze → Doppelklinge → Panzerbrecher → Sturmspieße → Legendärer Himmelsspeer*,
*Schneller Wurf → Geschickte Hände → Wirbelwurf → Speerhagel → Sturm der tausend Klingen*,
*Längerer Speer → Verbesserte Reichweite → Durchdringender Wurf → Kettenangriff → Unaufhaltsamer Speermeister*.
Vollständige Liste: `js/towers.js` bzw. im Spiel unter „Lexikon“. Die im Panel, Info-Fenster und Lexikon angezeigten
Werteänderungen werden über `SkySim.foldStats` aus denselben Mods berechnet, die die Simulation anwendet.

## 5. Gegner

| Stufe | Eigenschaft | Zerfällt in |
|---|---|---|
| Rot, Blau, Grün, Gelb, Rosa | je eine Schicht, zunehmend schneller | jeweils die vorige Farbe |
| Schwarz | klein, immun gegen Explosionen | 2 × Rosa |
| Weiß | immun gegen Frost | 2 × Rosa |
| Eisen | 4 Trefferpunkte, immun gegen Spitz/Magie | 2 × Schwarz |
| Sturm | immun gegen Explosionen und Frost | Schwarz + Weiß |
| Prisma | Mehrfachhülle | 2 × Sturm |
| Stein | 10 Trefferpunkte, schnell | 2 × Prisma |
| Rußzeppelin (200 TP) | Zeppelin-Klasse | 4 × Stein |
| Panzerkreuzer (700 TP) | Zeppelin-Klasse | 4 × Rußzeppelin |
| Schattenjäger (240 TP) | getarnt, immun gegen Explosionen, schnell | 4 × Stein (getarnt) |
| Gewitterkoloss (4.000 TP) | Zeppelin-Klasse | 2 × Kreuzer + 2 × Zeppelin |
| Sturmschmiede (22.000 TP) | Endgegner, ruft bei 66 %/33 % Verstärkung | – |

Darstellung: runde Kapseldrohnen mit Propeller und Visier; die Farbe zeigt die Stufe, Sonderformen (Ruß-Glühen,
Eiszacken, Nieten, Blitzstreifen, Regenbogensegmente, Steinrisse) zeigen die Eigenschaft; Tarnmuster, grünes Plus
(Nachwachsen) und Panzerbänder (Verstärkt) zeigen die Modifikatoren. Neue Gegner und Eigenschaften werden beim ersten
Auftreten mit Karte und Konter-Hinweis angekündigt; die nächste Welle ist im Shop als Vorschau sichtbar.

## 6. Wellen und Schwierigkeit

80 handgeschriebene Wellen (`WAVES` in `js/enemies.js`, Syntax `typ[.crf]*anzahl/abstand@verzögerung`),
danach ein deterministischer Endlos-Generator (Tempo +2 %/Welle, Zeppelin-/Stein-Trefferpunkte steigen).

| Stufe | Leben | Startgeld | Preise | Wellen |
|---|---|---|---|---|
| Einfach | 200 | 650 | ×0,90 | 40 |
| Normal | 150 | 650 | ×1,10 | 60 |
| Schwer | 100 | 650 | ×1,22 | 80 |
| Extrem | 50 | 650 | ×1,35 (Einkommen ×0,9) | 80 |

## 7. Technik

- Kein Build, Module als `window.Sky*`. `js/sim.js` enthält die gesamte Spiellogik **ohne DOM** (deterministisch per
  Seed, fester Zeitschritt). Geschosse fliegen geradlinig (oder zielsuchend) und treffen per Kollision so viele Gegner,
  wie ihr Durchschlag erlaubt; Gegner bewegen sich ausschließlich entlang der Strecke (`routeAt`).
- `js/art.js`: prozedurale Vektorgrafik. Sprites werden **auf ihren sichtbaren Inhalt zugeschnitten** und in
  **Atlasseiten** (1024 × 1024) gesammelt; animierte Teile (Waffen, Trommel, Wolkenwesen …) als kurze Bildfolgen.
  `js/render.js` zeichnet die Karte als eine vorgerenderte Ebene und füllt nur die Randstreifen.
- Messung im Browser-Test ohne Grafikkarte (Software-Rendering, 1920 × 1080): ~58 fps mit 36 aufgerüsteten Türmen,
  ~34 fps mit über 200 gleichzeitigen Gegnern; auf echten Geräten mit GPU entsprechend mehr.
- Speicherung: Fortschritt (Medaillen, Bestwerte, Erfolge, Statistik, Optionen) als Kontodokument `skyward`
  (siehe [Synchronisierung](SYNCHRONISIERUNG.md)). Das Feld `skins` bleibt als leeres Objekt erhalten, weil die
  Server-Prüfung (Schema 71) es verlangt – es wird nicht mehr benutzt. Laufende Missionen werden nach jeder Welle lokal
  gesichert (Format `v: 3`; ältere Spielstände der ersten Neufassung werden nicht mehr angeboten).

## 8. Balancing

Werkzeug: `npm run skyward:balance` (Node). Eine KI spielt jede Karte × Schwierigkeit mit sechs Strategien
(Ausgewogen, Militär, Magie, Nur Basis, Wirtschaft, Unterstützung): Platzierung nach Wegabdeckung, Haupt-/Nebenpfad
wachsen mit der Welle, Tarnsicht ab Welle 21, „Stärkstes“ bei Zeppelinen, Fähigkeiten bei Bedarf.

Wichtige Iterationen dieses Umbaus: Startgeld/Preise (Preise insgesamt −25 %, Wellenbonus angehoben), frühe Türme
(Speer-/Bogentempo), Wellenspitzen (Welle 44 und 49 entschärft), Handelsposten (Säcke und Zinsen begrenzt),
Schattenjäger (weniger Trefferpunkte, langsamer), Dampfgeschütz (billiger, schneller), Nachwachsen 3 s statt 2,5 s
(lange Strecken wie Frostgipfel).

Letzter Lauf (6 Karten × 6 Strategien je Stufe):

| Schwierigkeit | Siege (6 Karten × 6 Strategien) | Ø erreichte Welle |
|---|---|---|
| Einfach (40 Wellen) | 36/36 (100 %) | 40,0 |
| Normal (60 Wellen) | 30/36 (83 %) | 59,1 |
| Schwer (80 Wellen) | 13/36 (36 %) | 63,7 |

Siege je Strategie (über alle drei Stufen, je 18 Partien): Ausgewogen 17, Wirtschaft 17, Unterstützung 15,
Magie 11, Nur Basis 11, Militär 8. Abgetragene Schichten je investierter Münze: Scharfschütze 3,2 · Bogenschützin 2,4
· Wolkenmagier 2,0 · Speerwerfer 1,8 · Schattenaffe 1,8 · Kanonier 1,6 · Dampfgeschütz 1,4 · Ingenieurin 1,4 ·
Sturmelementar 1,0 · Frostaffe 0,7 (Kontrolle) · Alchemistin 0,4 (Wert liegt in Elixieren/Zeppelin-Säure);
Trommelmajor und Handelsposten greifen nicht an. Extrem wurde nicht simuliert.

Einordnung: Die KI spielt solide, aber nicht optimal (feste Turm-Mischung, kein Umsetzen, kein Verkaufen, keine
Reaktion auf die Wellenvorschau). Reine Kategorie-Strategien (nur Basis, nur Militär) sind bewusst schwächer – die
Resistenzen verlangen Kombinationen. Nächste Schritte: Spieltests mit Menschen, Extrem-Stufe feinjustieren.

## 9. Tests

- `npm run test:skyward-ui` – Browser (Gast, lokal, eigener Server z. B. Port 3100): die 23 Prüfpunkte des Reworks
  (Kartenwahl, kein Auto-Start, Start per Knopf, Einpassung ohne Abschneiden in 6 Bildschirmgrößen, HUD oben rechts,
  kein Titel, Einstellungen im Shop, Kategorien, Info-Symbol, separates Panel, horizontaler Skill-Tree, eindeutige
  Upgrade-Namen, Figuren, Schichtsystem, Gegner nur auf der Strecke, keine Häuser/Flugbahnen, keine Musik, keine
  Garderobe, Touch, Upgrades wirken in der Simulation, Bildrate unter Last) sowie Speichern/Fortsetzen, Fähigkeiten,
  Sieg/Endlos und Lexikon.
- `npm run test:skyward-sql` – Dokumentprüfung und Sync-RPC in PostgreSQL (Rollback).
- `npm run test:skyward-live` – zwei Browser mit temporärem Konto gegen die öffentliche API.
- `npm run skyward:balance` – Balancing-Simulationen.


## 10. Umbau 3 (18. November 2026)

### Minigun: Dauerfeuer mit wachsender Streuung
- Feuert **ununterbrochen** in die eingestellte Richtung – auch ohne Gegner und zwischen den Wellen (`fireLane`).
- Die Kugeln haben **unbegrenzte Reichweite** (sie verschwinden erst am Rand der Spielwelt) und treffen alles, auch
  getarnte Gegner. Jede Kugel erhält eine zufällige Richtung innerhalb eines Kegels (`spread`, Dreiecksverteilung);
  dadurch verteilen sich die Kugeln mit der Entfernung auf eine immer größere Fläche (der Test misst: Streuung bei
  ~900 px mehr als doppelt so breit wie bei ~220 px). Der Kegel ist im Spiel sichtbar (gelber Streukegel, Griff am Zielpunkt).
- Upgrades verändern Feuerrate (`rateX`) und Streuung: **Fokuslinse** halbiert den Kegel, die **Strahlkanone** schießt
  einen gebündelten Strahl ohne Streuung. **Zielautomatik** (Pfad „Zielsystem“, Stufe 2): Die Minigun richtet sich
  selbst auf Gegner aus – der Knopf „Schussrichtung einstellen“ **verschwindet**, dafür erscheint die Zielwahl.
- Die Waffenanimation (rotierende Läufe, Rückstoß, Mündungsfeuer) läuft mit dem tatsächlichen Schussverhalten.

### Dynamische Bedienelemente
Das Upgrade-Fenster zeigt nur Elemente mit Funktion: Schussrichtung nur ohne Zielautomatik, Zielwahl nur, wenn der Turm
selbst Ziele wählt (nicht bei Zelt/Handelsposten/Minigun ohne Automatik), gesperrte Pfade ohne Kaufknopf (nur ein kurzer
Hinweis), Fähigkeit nur mit Fähigkeit, Verkaufen nicht beim Helden. Info- und Lexikonfenster zeigen für die Minigun
„Reichweite: unbegrenzt“ und die Streuung, für den Mörser Mindest- und Höchstreichweite.

### Vier neue Verteidiger (orientiert an Prinzipien des Genres, eigene Figuren/Namen/Werte)
- **Bumerangwerfer** (Basis): Ellipsenbahn hinaus und zurück, **jeder halbe Umlauf trifft jeden Gegner neu**; Upgrades:
  mehrere Umläufe pro Wurf (Doppelflug → Dauerkreisel → Sturmwirbel), Sägeblatt/Feuer/Gold-Bumerang, 2–5 Bumerangs.
- **Mörserschützin** (Militär): Granaten im hohen Bogen auf den **vorausberechneten Ankunftsort**, große Reichweite,
  Mindestreichweite; Streu-/Schockgranaten, **Napalm-Einschläge** (Feuerfelder), Sperrfeuer-Fähigkeit.
- **Dornendruidin** (Magie): Dornenfächer (Schrotschuss), **Wurzelfelder** (bremsen, verletzen, ab Stufe 3 halten normale
  Gegner fest), Segen: Münzen, Tempo-Aura, Ernte-Fähigkeit.
- **Klebeschleuder** (Support): Kleber bremst jeden Gegnertyp (auch immune), Klebefelder, Ätzharz/Gift,
  „Spröde“-Debuff, Klebe-Regen (alle Gegner −60 %), später Erstarrung.

### Zwei Helden (Auswahl vor der Partie, genau einer)
- **Pyra, Phönixflüglerin** (Feuer, Brand, Phönix, Glutaura, Feuerregen, Wiedergeburt) und **Tonk, Uhrwerk-Meister**
  (Bremsen, Tarnsicht-/Reichweitenaura, Zeitblase, Kettentreffer, Zeitstopp). Der Held wird im Setup gewählt (wird
  als Einstellung gemerkt), kostet einmalig Geld (850/800), steht im Shop ganz oben, kann nicht verkauft werden und
  nur einmal platziert werden.
- **Erfahrung automatisch:** 0,3 je zerstörter Schicht und 20 + 2·Welle je geschaffter Welle; Level 1–10 bei
  0/150/400/800/1.350/2.050/3.000/4.200/5.700/7.500 Erfahrung (`HERO_XP`). Jedes Level schaltet eine Verbesserung oder
  Fähigkeit frei (Liste im Heldenpanel, Info-Fenster und Lexikon). Intern ist jedes Level eine Stufe des Pfads `a` des
  Helden – dadurch gelten dieselben Werteberechnungen, Anzeigen und Speicherung wie bei Verteidigern.
- **Entwicklung sichtbar:** vier Stufen (Level 1–3, 4–6, 7–9, 10): Pyra bekommt Schwingen, Flammenkamm, Flammen und
  zuletzt goldenes Gefieder mit Heiligenschein; Tonk erhält Zahnräder, Antenne, Rotlicht und einen goldenen
  Chrono-Reif. Level-Anzeige mit Erfahrungsring am Helden, Level-Up-Effekt mit Banner.
- Der Held wird mit dem Spielstand gesichert (`hero: {id, xp, level}` in der Mission, Wahl als Pref `hero`).

### Effektsymbole (ersetzt in Umbau 4, siehe Abschnitt 11)
- Jeder verstärkte Turm zeigte über dem Kopf **das Symbol der verstärkenden Einheit** (Porträt mit Kategoriering), nicht
  die Wirkungsart. Zeitlich begrenzte Effekte (Elixier, Überladung) haben einen gelben Punkt.
- **Antippen/Anklicken** öffnet eine Erklärung: Quelle, Art (Aura/Elixier/Fähigkeit mit Restzeit) und jede Wirkung mit
  Stärke und tatsächlichem Wert (z. B. „Angriffstempo +10 % (1,25 → 1,38 Angriffe pro Sekunde)“). Gleiche Auren
  stapeln nicht – überbotene Werte werden durchgestrichen gekennzeichnet. Die Anzeige liest dieselben Mods wie die
  Simulation (`api.effectsOn`) und aktualisiert sich bei jedem Upgrade und jedem Zeitablauf.

### Weitere Änderungen
- **Fehlerbehebung `multi`:** „Zwei/Drei Geschosse“-Upgrades (Doppelsterne, Wirbelwurf, Gewitterfront …) wirkten nicht,
  weil `multi` als Gesamtzahl statt als Zusatzgeschosse gezählt wurde. Jetzt gilt `multi` = zusätzliche Geschosse,
  passend zu den Beschreibungen.
- **Portale:** Wege beginnen am Portal am Spielfeldrand (Startpunkt auf 22 px Randabstand gekürzt), damit Gegner bei
  jedem Bildschirmformat dort erscheinen, wo das Portal steht.
- **Kartenebene** mit 90 px Randzugabe (Inselränder ragen sauber über die Weltgrenze), Himmel in Weltkoordinaten,
  ziehende Wolken im Dekorbereich.
- Neue Fähigkeiten: `slowAll` (Klebe-Regen), `freezeArea` (Zeitblase), `timestop` (Zeitstopp), `rebirth`
  (Wiedergeburt), `rain` mit Radius/Art (Sperrfeuer, Feuerregen).
- Tests: `npm run test:skyward-ui` prüft zusätzlich Helden (Wahl, Platzieren, Level, Aussehen, Speichern), Effektsymbole
  (Quelle, Erklärung, Aktualisierung), fehlenden Zoom, fünf Bildschirmformate (sichtbare Bauplätze, exakte Treffer),
  Aussehen je Upgrade, Bankgebäude, neue Verteidiger und Minigun (Dauerfeuer, Reichweite, Streuung, Zielautomatik).

### Balancing nach dem Umbau
- Die Korrektur von `multi` und die Helden machten das Spiel deutlich leichter (Normal ~98 %, Schwer ~74 % Siege in der
  KI-Simulation, vorher 83 %/36 %). Gegengesteuert wurde mit **höheren Preisfaktoren** (Einfach ×0,90, Normal ×1,10,
  Schwer ×1,22, Extrem ×1,35), langsamerem Erfahrungsgewinn, höheren Heldenpreisen und abgeschwächten Heldenwerten.
- Ergebnis (`npm run skyward:balance -- --diff normal,hard --strat mix,magic,basis,neu,military`, mit Held, 5 Strategien ×
  6 Karten): Normal 24/30 (80 %), Schwer 10/30 (33 %). Die neue Strategie „Neue Einheiten“ (Bumerang, Mörser, Druidin,
  Kleber, Minigun) gewinnt 5 von 12 Partien; die Helden tragen je nach Lauf 15–25 Schichten pro investierter Münze
  (sie steigen kostenlos auf und stehen früh).
- `npm run skyward:balance` kennt jetzt `--hero alt|none|pyra|tonk` und die Strategie `neu`.

## 11. Umbau 4 (18. November 2026): festes Panel, Mörser-Zielpunkt, Strahlen, Stufe-5-Regel, Nachrichten, Bosse

### Upgrade-Panel (`#upPanel`)
- **Feste Größe** je Bildschirmklasse (CSS: Breite `clamp(290px, 36 %, 410px)`, Höhe = Spielfeld abzüglich Statusleiste, höchstens
  700 px; Handy hoch: volle Breite, 43 % der Höhe). Der Inhalt scrollt in `.sd-pane`, das Panel selbst wächst/schrumpft nie.
  Es dockt links oder rechts (Handy hoch: oben/unten) an – auf der Seite, auf der der gewählte Turm **nicht** steht, und
  beginnt unter der Statusleiste (`placeUpPanel`, Variable `--sd-up-top`).
- **Zwei Tabs:** *Upgrades* (Zielwahl, drei Pfade – je Pfad **nur das nächste Upgrade**, bei vollem Pfad die höchste Stufe; Fortschritt zeigen die Punkte), *Eigene Effekte* (Grundwerte, Eigenschaften, Fähigkeit,
  „Verstärkt andere“, je gekauftem Upgrade die genauen Wertänderungen). Externe Effekte sind **kein Tab**: Die Symbole der Quellen
  stehen oben neben dem Namen; Antippen öffnet eine Detailansicht (mit „Zurück“) mit Porträt, Entfernung, Art – Aura/Elixier/
  Überladung mit Restzeit –, jeder Wirkung samt Wert und Erklärung und „Tatsächliche Werte jetzt“. Tasten `1`/`2` wechseln den Tab.
- **Felder gleich groß:** Alle 15 Felder des gewählten Verteidigers werden einmal unsichtbar in der aktuellen Panelbreite gemessen (`tierHeight`, auch mit Sperr-/Vergeben-Hinweis); die größte Höhe gilt als `min-height` für jedes Feld – keine Rahmenhervorhebung, nichts springt beim Upgraden. Die Felder enthalten nur Name, Beschreibung, Preis/Status (keine Werte-Chips mehr, die stehen im „i“ und im Tab „Eigene Effekte“), damit alle drei Felder ohne Scrollen ins Panel passen (Desktop/Tablet getestet; auf Handys scrollt der Tab bei Bedarf). Wichtig: `.sd-pane` ist `grid-template-columns: minmax(0, 1fr)` und hat `scrollbar-gutter: stable`, sonst ändert sich die Messbreite. Test: Abschnitt „Upgrade-Felder“ in `test-skyward-ui.mjs` (alle Verteidiger × Stufen × 4 Formate).
- **Beschreibung direkt unter dem Upgrade** (`sd-tier`): die nächste Stufe mit Verbesserungen und Kaufknopf (bei belegter Stufe 5
  „Vergeben“). Das **„i“** im Panelkopf öffnet wieder das Info-Fenster mit Skill-Tree.
- Teilbereiche werden nur ersetzt, wenn sich ihr HTML ändert (`setPane`); laufende Zahlen („Es fehlen N Münzen“) werden in
  place aktualisiert. So gehen Klicks nicht verloren und die Scrollposition bleibt.
- Entfernt: Effekt-Symbole über den Türmen (`drawBadges`, `badgeAt`), `#fxPop`, `i`-Knopf-Entfernung (wieder eingebaut). Das Info-Fenster mit
  Skill-Tree bleibt über den Shop und das Lexikon erreichbar.

### Mörser
- Standard: **Reichweite = ganze Karte**, fester Zielpunkt `t.mTarget` (Anfangswert = Wegstelle mit der größten Abdeckung).
  Gesetzt wird er direkt nach dem Platzieren oder über „Zielpunkt festlegen“ (`api.setMortarTarget`, Mindestabstand 80,
  innerhalb der Karte). Der Mörser feuert, solange ein Angriff läuft, **nur auf diesen Punkt** (Streuung `scatter` 30, halbiert
  durch die Richtlafette) und schwenkt nie auf Gegner um. Flugzeit höchstens ~2 s, Bogen entsprechend der Entfernung.
- Zielmarke am Boden (Ring in Explosionsgröße, Fadenkreuz, Flugbahn bei Auswahl), Zielpunkt wird mit dem Spielstand gesichert.
- **Ausnahme-Upgrade:** *Zielradar* (Feuerleitstand, Stufe 2) setzt `autoAim`: der Mörser wählt wieder selbst Ziele in
  Reichweite 520 (Zielwahl erscheint, „Zielpunkt festlegen“ verschwindet). *Langes Rohr* wurde zur *Richtlafette* (Streuung).

### Strahlen
- Betroffen sind Strahlkanone und Sonnenstrahl-Projektor (`line: true`). Der Strahl wird nicht mehr pro Schuss als Partikel
  erzeugt, sondern vom Renderer **durchgehend** gezeichnet (`t.beamFx`, `drawBeam`): feste Breite ohne Zufall, sanftes
  Ein-/Ausblenden, beim Dauerfeuer live der Schussrichtung folgend und bis zum Kartenrand (so weit reicht die Logik).
  Schaden bleibt tickweise (Tempo des Turms), Treffer zeigen Funken. Test-Hook: `renderer.beamsDrawn`.

### Stufe 5 nur einmal je Typ und Pfad
- `api.upgradeInfo` liefert den Zustand `taken` (mit `holder`), wenn ein anderer platzierter Turm desselben Typs auf diesem Pfad
  Stufe 5 besitzt; `upgrade` verweigert den Kauf – die Regel gilt im Spielzustand, nicht nur in der Oberfläche. Verkauf gibt
  die Stufe sofort wieder frei. Die Oberfläche markiert Stufe 5 bei allen anderen Einheiten als „Vergeben“ (mit Hinweis, bei
  welcher Einheit). Helden sind ausgenommen (es gibt nur einen).

### Nachrichten und Bosse
- Alle Meldungen laufen über `notify` in `#msgStack`: oben am Spielfeldrand unter der Statusleiste, höchstens drei, mit
  Ein-/Ausblenden, mausdurchlässig (außer dem Schließen-Kreuz der Gegner-Hinweise). Gleiche Meldungen werden zusammengelegt.
  Auch Erfolgs-Meldungen und Hinweise („Zu wenig Geld“) erscheinen dort.
- `enemies.js`: `trueBoss: true` nur bei **Gewitterkoloss** und **Sturmschmiede**. Rußzeppelin, Panzerkreuzer und
  Schattenjäger sind Spezialgegner (`boss: true`, Lebensleiste am Schiff, aber keine Boss-Anzeige/-Meldung). Die Boss-Anzeige
  `#bossBar` (oben links, rutscht unter die Statusleiste, wenn der Platz fehlt) erscheint nur, solange ein echter Boss lebt;
  Phasenwechsel („ruft Verstärkung!“) stehen in ihr.

### Online-Aktivität (Freunde-Panel)
- `supabase/schema/80_online_activity.sql` (live auf dem Pi, Migration `20261118120000_online_activity.sql`): RPC
  `online_activity_overview()` liefert nur Summen – je Stunde die Spitze gleichzeitig aktiver **angemeldeter** Spieler (5-Minuten-
  Raster über `private.account_activity`, 7 Tage), `first_hour`, `online_now`. Keine neue Erfassung, keine Namen, nichts vor dem
  Erfassungsbeginn erfunden (Gäste senden keinen Heartbeat und fehlen daher).
- `social.js`/`social.css`: unten im Freunde-Panel (nur angemeldet) ein Balkendiagramm „24 Std“ / „Ø Woche“ (Mittel je Uhrzeit),
  Uhrzeit Berlin, aktuelle Stunde hervorgehoben, Antippen eines Balkens zeigt Uhrzeit + Anzahl, schraffierte Balken = noch keine Daten.
- Hinweis: Der anonyme Echtzeit-Zähler (`hub-online.js`) ist plattformweit durch `privacy.js` abgeschaltet; das Diagramm hängt
  davon nicht ab.

### Tests
- `npm run test:skyward-ui` (Abschnitt „Umbau 4“): feste Größe über Tabs/Käufe in fünf Formaten, Beschreibungen, Extern/Eigene,
  Stufe-5-Sperre, Nachrichten oben, Mörser (Zielpunkt, Dauerfeuer ohne Umschwenken, Zielradar), Strahl ohne Lücken, Boss-Anzeige.
  `npm run test:online-activity`: Diagramm gegen die echten Serverwerte (Desktop, Handy hoch/quer).
