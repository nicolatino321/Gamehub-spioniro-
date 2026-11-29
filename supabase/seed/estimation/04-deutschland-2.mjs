// Schätzfragen · Deutschland & Gesellschaft, Erweiterung 11/2026 (IDs fq-0451 ff.)
// Format siehe scripts/build-estimation-questions.mjs · Arbeitsweise: .claude/skills/fermi-fragen/SKILL.md
export const CATEGORY = 'Deutschland & Gesellschaft';
const DE = 83600000;
const DE_REF = '✓ Destatis: rund 83,6 Mio. Einwohner Ende 2024';
const GEB_REF = '✓ Destatis: 654.241 Lebendgeborene im Jahr 2025 (endgültiges Ergebnis)';
const TIERE_REF = '✓ IVH/ZZF, Heimtiermarkt 2024: rund 15,9 Mio. Katzen und 10,5 Mio. Hunde in deutschen Haushalten';
const WOHN_REF = '✓ Destatis: 43,8 Mio. Wohnungen in Deutschland zum Jahresende 2024';
const SCHUL_REF = '✓ Destatis: rund 9,0 Mio. Schülerinnen und Schüler an rund 32.800 allgemeinbildenden Schulen im Schuljahr 2025/2026';
export const QUESTIONS = [
  ['fq-0451', 'n', 'Wie viele Babys kommen in Deutschland in einer einzigen Stunde zur Welt?', 'Babys', [[DE, 'Einwohner'], [0.5, 'Anteil Frauen'], [1.4, 'Kinder pro Frau'], ['/', 80, 'Jahre, über die sich die Geburten eines Lebens verteilen'], ['/', 365, 'Tage pro Jahr'], ['/', 24, 'Stunden pro Tag']], GEB_REF],
  ['fq-0452', 'd', 'Wie viele Kinderwagen werden in Deutschland in einem Jahr neu gekauft, wenn etwa jedes zweite Neugeborene einen neuen bekommt?', 'Kinderwagen', [[DE, 'Einwohner'], [0.5, 'Anteil Frauen'], [1.4, 'Kinder pro Frau'], ['/', 80, 'Jahre, über die sich die Geburten eines Lebens verteilen'], [0.5, 'Anteil mit neu gekauftem Kinderwagen']], GEB_REF],
  ['fq-0453', 'n', 'Wie viele Windeln werden in Deutschland an einem Tag gewechselt?', 'Windeln', [[DE, 'Einwohner'], [0.5, 'Anteil Frauen'], [1.4, 'Kinder pro Frau'], ['/', 80, 'Jahre, über die sich die Geburten eines Lebens verteilen'], [2.5, 'Jahrgänge im Windelalter'], [5, 'Windeln pro Kind und Tag']], GEB_REF],
  ['fq-0454', 'n', 'Wie viele Katzenklos stehen in deutschen Haushalten?', 'Katzenklos', [[41000000, 'Haushalte'], [0.25, 'Anteil der Haushalte mit Katze (etwa jeder vierte)'], [1.5, 'Katzen pro Katzenhaushalt'], [0.6, 'Anteil der Katzen mit Katzenklo (Rest Freigänger ohne Klo)'], ['/', 1.3, 'Katzen pro Katzenklo im Mittel']], TIERE_REF],
  ['fq-0455', 'n', 'Wie viele Hundespaziergänge gibt es in Deutschland an einem einzigen Tag?', 'Spaziergänge', [[41000000, 'Haushalte'], [0.2, 'Anteil der Haushalte mit Hund (etwa jeder fünfte)'], [1.3, 'Hunde pro Hundehaushalt'], [3, 'Spaziergänge pro Hund und Tag']], TIERE_REF],
  ['fq-0456', 'd', 'Wie viele Tonnen Katzenfutter fressen alle Katzen in Deutschland zusammen an einem Tag?', 'Tonnen', [[41000000, 'Haushalte'], [0.25, 'Anteil der Haushalte mit Katze (etwa jeder vierte)'], [1.5, 'Katzen pro Katzenhaushalt'], [0.2, 'Kilogramm Futter pro Katze und Tag (Nassfutter-Äquivalent)'], ['/', 1000, 'Kilogramm pro Tonne']], TIERE_REF],
  ['fq-0457', 'n', 'Wie viele Haustürschlüssel gibt es in Deutschland, wenn jede Wohnung im Schnitt drei Schlüssel hat?', 'Schlüssel',
    [[43800000, 'Wohnungen (Ende 2024)'], [3, 'Schlüssel pro Wohnungstür']], WOHN_REF],
  ['fq-0458', 'n', 'Wie viele Klingelschilder gibt es in Deutschland?', 'Klingelschilder',
    [[43800000, 'Wohnungen (Ende 2024)'], [0.9, 'Anteil bewohnter Wohnungen mit eigenem Klingelschild']], WOHN_REF],
  ['fq-0459', 'n', 'Wie viele Schulranzen und Rucksäcke werden an einem Schultag in Deutschland zu allgemeinbildenden Schulen getragen?', 'Ranzen',
    [[9000000, 'Schülerinnen und Schüler (2025/26)'], [0.95, 'Anwesenheitsquote']], SCHUL_REF],
  ['fq-0460', 'n', 'Wie viele Schülerinnen und Schüler besuchen im Durchschnitt eine allgemeinbildende Schule in Deutschland?', 'Schüler',
    [[9000000, 'Schülerinnen und Schüler (2025/26)'], ['/', 32800, 'allgemeinbildende Schulen']], SCHUL_REF],
  ['fq-0461', 'n', 'Wie viele Menschen in Deutschland feiern im Laufe eines Jahres einen runden Geburtstag (10, 20, 30 …)?', 'Menschen',
    [[DE, 'Einwohner'], [0.1, 'Anteil mit rundem Geburtstag in einem Jahr']], DE_REF],
  ['fq-0462', 'n', 'Wie viele Menschen in Deutschland sind gerade in diesem Moment beim Zähneputzen, wenn man einen Zeitpunkt um 7 Uhr morgens wählt?', 'Menschen',
    [[DE, 'Einwohner'], [0.08, 'Anteil, der um 7 Uhr gerade Zähne putzt']], DE_REF],
  ['fq-0463', 'n', 'Wie viele Einwohnerinnen und Einwohner hat eine durchschnittliche Gemeinde in Deutschland?', 'Einwohner',
    [[DE, 'Einwohner'], ['/', 10750, 'Gemeinden (Stand Mitte der 2020er-Jahre, gerundet)']], DE_REF],
  ['fq-0464', 'n', 'Wie viele Menschen in Deutschland liegen an einem Wochentag um 3 Uhr nachts wach?', 'Menschen',
    [[DE, 'Einwohner'], [0.05, 'Anteil wach (Nachtschicht, Babys, Schlaflose)']], DE_REF],
  ['fq-0465', 'n', 'Wie viele Postkarten werden in Deutschland aus dem Sommerurlaub verschickt?', 'Postkarten',
    [[DE, 'Einwohner'], [0.5, 'Anteil, der im Sommer verreist'], [0.25, 'Anteil der Reisenden, die Karten schreiben'], [4, 'Karten pro Schreiber']], DE_REF],
  ['fq-0466', 'd', 'Wie viele Kilometer lang wäre eine Schlange aus allen Schulkindern Deutschlands, wenn jedes einen halben Meter Platz braucht?', 'Kilometer',
    [[9000000, 'Schülerinnen und Schüler (2025/26)'], [0.0005, 'Kilometer pro Kind']], SCHUL_REF],
  ['fq-0467', 'n', 'Wie viele Menschen in Deutschland haben in derselben Woche Geburtstag wie du?', 'Menschen',
    [[DE, 'Einwohner'], ['/', 52, 'Wochen pro Jahr']], DE_REF],
  ['fq-0468', 'n', 'Wie viele Kinder in Deutschland verlieren an einem Tag einen Milchzahn?', 'Kinder', [[DE, 'Einwohner'], [0.5, 'Anteil Frauen'], [1.4, 'Kinder pro Frau'], ['/', 80, 'Jahre, über die sich die Geburten eines Lebens verteilen'], [20, 'Milchzähne pro Kind'], ['/', 365, 'Tage pro Jahr']], GEB_REF],
  ['fq-0469', 'n', 'Wie viele Hunde leben in einer Großstadt mit 600.000 Einwohnern?', 'Hunde', [[600000, 'Einwohner'], ['/', 2, 'Personen pro Haushalt'], [0.2, 'Anteil der Haushalte mit Hund'], [1.3, 'Hunde pro Hundehaushalt'], [0.7, 'Abschlag, weil Hunde in Großstädten seltener sind']], TIERE_REF + ' · ' + DE_REF],
  ['fq-0470', 'n', 'Wie viele Tüten Hundekot werden in Deutschland an einem Tag eingesammelt?', 'Tüten', [[41000000, 'Haushalte'], [0.2, 'Anteil der Haushalte mit Hund (etwa jeder fünfte)'], [1.3, 'Hunde pro Hundehaushalt'], [2, 'Häufchen pro Hund und Tag'], [0.7, 'Anteil, der eingesammelt wird']], TIERE_REF],
  ['fq-0471', 'n', 'Wie viele Weihnachtskarten verschickt ein Unternehmen mit 2.000 Kundinnen und Kunden?', 'Karten',
    [[2000, 'Kunden'], [1.2, 'Karten pro Kunde inkl. Partner und Lieferanten']]],
  ['fq-0472', 'n', 'Wie viele Menschen leben in einem typischen Wohnblock mit 40 Wohnungen?', 'Menschen',
    [[40, 'Wohnungen'], [1.9, 'Personen pro Wohnung (Schätzannahme)']]],
  ['fq-0473', 'n', 'Wie viele Menschen in Deutschland sind an einem Montagmorgen um 8 Uhr gerade auf dem Weg zur Arbeit oder Schule?', 'Menschen',
    [[DE, 'Einwohner'], [0.15, 'Anteil, der um 8 Uhr unterwegs ist']], DE_REF],
  ['fq-0474', 'n', 'In wie viele Chöre mit je 30 Stimmen könnte man alle Menschen in Deutschland aufteilen?', 'Chöre',
    [[DE, 'Einwohner'], ['/', 30, 'Personen pro Chor']], DE_REF],
  ['fq-0475', 'n', 'Wie viele Schulstunden finden an einem Schultag an allen allgemeinbildenden Schulen Deutschlands statt?', 'Schulstunden',
    [[9000000, 'Schülerinnen und Schüler (2025/26)'], ['/', 22, 'Kinder pro Lerngruppe im Mittel'], [6, 'Stunden pro Lerngruppe und Tag']], SCHUL_REF],
];
