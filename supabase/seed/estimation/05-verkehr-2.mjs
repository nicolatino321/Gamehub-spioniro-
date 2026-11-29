// Schätzfragen · Verkehr & Reisen, Erweiterung 11/2026 (IDs fq-0551 ff.)
// Format siehe scripts/build-estimation-questions.mjs · Arbeitsweise: .claude/skills/fermi-fragen/SKILL.md
export const CATEGORY = 'Verkehr & Reisen';
const PKW = 49300000;
const PKW_REF = '✓ Kraftfahrt-Bundesamt: 49,3 Mio. Pkw am 1. Januar 2025, Durchschnittsalter 10,6 Jahre';
const BEV_REF = '✓ Kraftfahrt-Bundesamt: 1.651.643 batterieelektrische Pkw am 1. Januar 2025';
const FRA_REF = '✓ Fraport: 61,6 Mio. Passagiere und 440.853 Starts und Landungen in Frankfurt im Jahr 2024';
const RAD_REF = '✓ ZIV: rund 89 Mio. Fahrräder und E-Bikes Ende 2024, davon 15,7 Mio. E-Bikes';
const AB_REF = '✓ Bundesverkehrsministerium: rund 13.200 Kilometer Bundesautobahnen';
export const QUESTIONS = [
  ['fq-0551', 'n', 'Wie viele Kilometer lang wäre eine Schlange aus allen in Deutschland zugelassenen Pkw, Stoßstange an Stoßstange?', 'Kilometer',
    [[PKW, 'Pkw (1.1.2025)'], [0.0045, 'Kilometer pro Auto (4,5 m)']], PKW_REF],
  ['fq-0552', 'd', 'Wie oft würde die Autoschlange aus allen deutschen Pkw einmal um die Erde reichen?', 'Mal',
    [[PKW, 'Pkw (1.1.2025)'], [0.0045, 'Kilometer pro Auto (4,5 m)'], ['/', 40075, 'Kilometer Erdumfang am Äquator']], PKW_REF],
  ['fq-0553', 'n', 'Wie viele Pkw werden in Deutschland jedes Jahr verschrottet oder ins Ausland verkauft, wenn der Bestand gleich bleibt?', 'Pkw',
    [[PKW, 'Pkw (1.1.2025)'], ['/', 21, 'Jahre durchschnittliche Gesamtnutzungsdauer (etwa doppeltes Durchschnittsalter)']], PKW_REF],
  ['fq-0554', 'n', 'Wie viele Gigawattstunden Strom fließen, wenn alle Elektroautos in Deutschland an einem Abend zwei Stunden lang mit 11 kW laden?', 'Gigawattstunden',
    [[1651643, 'batterieelektrische Pkw (1.1.2025)'], [11, 'Kilowatt Ladeleistung'], [2, 'Stunden'], ['/', 1000000, 'Kilowattstunden pro Gigawattstunde']], BEV_REF],
  ['fq-0555', 'n', 'Wie viele Passagiere starten oder landen an einem durchschnittlichen Tag am Frankfurter Flughafen?', 'Passagiere', [[17, 'Betriebsstunden pro Tag'], [70, 'Starts und Landungen pro Stunde (gut eine pro Minute)'], [140, 'Passagiere pro Flug (Mischung aus kleinen und großen Jets)']], FRA_REF],
  ['fq-0556', 'd', 'Wie viele Sekunden liegen am Frankfurter Flughafen im Durchschnitt zwischen zwei Starts oder Landungen, wenn der Betrieb 17 Stunden am Tag läuft?', 'Sekunden',
    [[17, 'Betriebsstunden pro Tag'], [3600, 'Sekunden pro Stunde'], [365, 'Tage pro Jahr'], ['/', 440853, 'Starts und Landungen 2024']], FRA_REF],
  ['fq-0557', 'n', 'Wie viele Koffer werden an einem Tag am Frankfurter Flughafen aufgegeben?', 'Koffer', [[17, 'Betriebsstunden pro Tag'], [70, 'Starts und Landungen pro Stunde (gut eine pro Minute)'], [140, 'Passagiere pro Flug'], [0.5, 'Anteil abfliegender Passagiere'], [0.8, 'aufgegebene Koffer pro abfliegendem Passagier']], FRA_REF],
  ['fq-0558', 'n', 'Wie viele Fahrräder und E-Bikes kommen in Deutschland auf 100 Einwohnerinnen und Einwohner?', 'Fahrräder',
    [[89000000, 'Fahrräder und E-Bikes (Ende 2024)'], ['/', 83600000, 'Einwohner (Ende 2024)'], [100, 'Einwohner']], RAD_REF + ' · ✓ Destatis: rund 83,6 Mio. Einwohner Ende 2024'],
  ['fq-0559', 'n', 'Wie viele Kilowattstunden Strom laden alle E-Bikes in Deutschland zusammen in einem Jahr?', 'Kilowattstunden',
    [[15700000, 'E-Bikes (Ende 2024)'], [1500, 'Kilometer pro E-Bike und Jahr'], [0.008, 'Kilowattstunden pro Kilometer']], RAD_REF],
  ['fq-0560', 'n', 'Wie viele Leitplanken-Kilometer gibt es an deutschen Autobahnen, wenn an jeder Fahrtrichtung beidseitig etwa auf der halben Strecke Planken stehen?', 'Kilometer',
    [[13200, 'Kilometer Autobahn'], [4, 'Fahrbahnränder (je Richtung links und rechts)'], [0.5, 'Anteil mit Leitplanke']], AB_REF],
  ['fq-0561', 'n', 'Wie viele Stunden bräuchte man, um alle deutschen Autobahnen einmal mit 120 km/h abzufahren?', 'Stunden',
    [[13200, 'Kilometer Autobahn'], ['/', 120, 'km/h']], AB_REF],
  ['fq-0562', 'd', 'Wie viele Autos stehen gleichzeitig auf deutschen Autobahnen, wenn auf jedem Kilometer im Mittel 25 Fahrzeuge unterwegs sind?', 'Fahrzeuge',
    [[13200, 'Kilometer Autobahn'], [25, 'Fahrzeuge pro Kilometer (beide Richtungen, Tagesmittel)']], AB_REF],
  ['fq-0563', 'n', 'Wie viele Menschen sitzen in diesem Moment über Deutschland in einem Flugzeug?', 'Menschen',
    [[3000, 'Flugzeuge gleichzeitig im deutschen Luftraum tagsüber'], [150, 'Passagiere pro Flugzeug']], '', 'A'],
  ['fq-0564', 'n', 'Wie viele Kilometer legt ein Stadtbus-Fahrer in einem Berufsjahr am Steuer zurück?', 'Kilometer',
    [[220, 'Arbeitstage'], [6.5, 'Stunden Fahrzeit pro Schicht'], [18, 'km/h Durchschnittstempo im Stadtverkehr']]],
  ['fq-0565', 'n', 'Wie viele Male bremst ein Autofahrer auf einer Stadtfahrt von 30 Minuten?', 'Bremsungen',
    [[30, 'Minuten Fahrt'], [3, 'Bremsvorgänge pro Minute im Stadtverkehr']]],
  ['fq-0566', 'n', 'Wie viele Liter Benzin verbraucht ein Benzinrasenmäher in einer Saison für einen 500-m²-Garten?', 'Liter',
    [[25, 'Mähtermine pro Saison'], [0.6, 'Liter pro Mähtermin']]],
  ['fq-0567', 'n', 'Wie viele Fahrgäste befördert eine Straßenbahnlinie in einer Großstadt an einem Werktag?', 'Fahrgäste',
    [[18, 'Betriebsstunden'], [8, 'Fahrten pro Stunde und Richtung'], [2, 'Richtungen'], [120, 'Fahrgäste pro Fahrt (Ein- und Ausstiege über die ganze Linie)']]],
  ['fq-0568', 'n', 'Wie viele Kilometer fährt ein Taxi in einer Großstadt in einem Jahr?', 'Kilometer',
    [[300, 'Einsatztage pro Jahr'], [200, 'Kilometer pro Tag (Mehrschichtbetrieb)']]],
  ['fq-0569', 'n', 'Wie viele Koffer passen in den Gepäckraum eines Reisebusses?', 'Koffer',
    [[10, 'Kubikmeter Gepäckraum'], ['/', 0.1, 'Kubikmeter pro großem Koffer'], [0.8, 'Packdichte']]],
  ['fq-0570', 'n', 'Wie viele Minuten wartet ein Fußgänger in einem Jahr an roten Ampeln, wenn er täglich vier Ampeln überquert?', 'Minuten',
    [[4, 'Ampeln pro Tag'], [0.5, 'Anteil rot bei Ankunft'], [40, 'Sekunden Wartezeit bei Rot'], [365, 'Tage pro Jahr'], ['/', 60, 'Sekunden pro Minute']]],
  ['fq-0571', 'n', 'Wie viele Sitzplätze bieten alle Pkw in Deutschland zusammen?', 'Sitzplätze',
    [[PKW, 'Pkw (1.1.2025)'], [5, 'Sitze pro Pkw']], PKW_REF],
  ['fq-0572', 'n', 'Wie viele Kilometer Fahrradweg legt ein Schulkind in 13 Schuljahren zurück, wenn es fünf Kilometer pro Strecke mit dem Rad fährt?', 'Kilometer',
    [[5, 'Kilometer pro Strecke'], [2, 'Strecken pro Schultag'], [185, 'Schultage pro Jahr'], [0.6, 'Anteil der Tage mit Rad statt Bus'], [13, 'Schuljahre']]],
  ['fq-0573', 'n', 'Wie viele Tonnen wiegen alle Pkw in Deutschland zusammen?', 'Tonnen',
    [[PKW, 'Pkw (1.1.2025)'], [1.5, 'Tonnen pro Pkw']], PKW_REF],
  ['fq-0574', 'n', 'Wie viele Male dreht sich ein Fahrradreifen auf einer 30 Kilometer langen Tour?', 'Umdrehungen',
    [[30000, 'Meter'], ['/', 2.1, 'Meter Abrollumfang eines 28-Zoll-Reifens']]],
  ['fq-0575', 'n', 'Wie viele Stunden sitzt ein Mensch in seinem Leben insgesamt in Flugzeugen, wenn er jedes Jahr einmal hin und zurück in den Urlaub fliegt?', 'Stunden',
    [[2, 'Flüge pro Jahr'], [2.5, 'Stunden pro Flug'], [60, 'Jahre mit Urlaubsflügen']]],
];
