# Skyward Defense – Spielkonzept, Bedienung, Technik und Balancing

Stand: 17. November 2026 (zweiter Umbau, „UI-, Gameplay- und Charakter-Rework“). Das Spiel liegt weiterhin nur in der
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
4. **Skalierung:** Die 1280 × 720 große Welt wird immer vollständig in die tatsächlich verfügbare Fläche (Bildschirm
   minus Shop) eingepasst und zentriert (`render.js` → `view()`); Randstreifen werden mit dem Himmel der Karte gefüllt.
   Zoomen (Mausrad, zwei Finger) ist nur zusätzlich möglich, nie unter die Einpassung.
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

## 4. Verteidiger (13 Einheiten, 195 Upgrades)

Alle Einheiten sind eigene Cartoon-Figuren (Affen mit individueller Kleidung, Ausrüstung und Waffe; das
Sturmelementar ist ein Gewitterwesen, das Dampfgeschütz eine Maschine mit Bediener). Upgrades verändern das Aussehen
(Ausrüstung ab Stufe 3, goldene Meister-Varianten auf Stufe 5, Pfad-Edelsteine am Sockel).

| Kategorie | Einheit | Preis (Normal) | Rolle | Pfade |
|---|---|---|---|---|
| Basis | Speerwerfer „Kiko“ | 150 | günstiger Startverteidiger | Speerspitze · Wurftechnik · Reichweite |
| Basis | Bogenschützin „Lia“ | 225 | schneller Einzelschaden | Feuerpfeile · Schnellschuss · Adlerauge |
| Basis | Schattenaffe „Ren“ | 340 | Tarnungsentdeckung | Klingenkunst · Ablenkung · Mondpfad |
| Militär | Scharfschütze „Oskar“ | 260 | große Reichweite, Wucht | Kaliber · Splitter · Schnellladen |
| Militär | Kanonier „Bruno“ | 375 | Flächenschaden | Sprengkraft · Streuung · Spezialmunition |
| Militär | Dampfgeschütz „Mecki & Ratterbrumm“ | 525 | Dauerfeuer, Endspiel | Lauf-Werk · Raketenturm · Kessel |
| Magie | Wolkenmagier „Merlo“ | 340 | magischer Verteidiger | Arkane Kraft · Feuerzauber · Weisheit |
| Magie | Alchemistin „Ziva“ | 410 | Säure, Verstärkung, Gold | Säure · Elixiere · Goldkunst |
| Magie | Sturmelementar „Volta“ | 675 | Kettenblitz, Kontrolle | Hochspannung · Wirbelwind · Statik |
| Support | Frostaffe „Yuki“ | 340 | Verlangsamung | Kältewelle · Eisfelder · Raureif |
| Support | Ingenieurin „Nell“ | 300 | Geschütze, Fallen, Technik | Geschütze · Nagelfallen · Technik |
| Support | Trommelmajor „Bongo“ | 750 | Buffs, Rabatte | Rhythmus · Leuchtfeuer · Versorgung |
| Support | Handelsposten „Goldie“ | 825 | Ressourcenproduktion | Ernte · Bank · Markt |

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
| Einfach | 200 | 650 | ×0,85 | 40 |
| Normal | 150 | 650 | ×1,00 | 60 |
| Schwer | 100 | 650 | ×1,08 | 80 |
| Extrem | 50 | 650 | ×1,20 (Einkommen ×0,9) | 80 |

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
