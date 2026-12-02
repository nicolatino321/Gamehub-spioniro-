// Paket 46 – freier Pool: Geografie 4 (29.11.2026)
export default [
  { key: 'f-land-s', cat: 'geo', fam: 'kombi-land', kind: 'name', pool: 'frei',
    q: 'Nenne ein Land, dessen deutscher Name mit S beginnt',
    a: `Spanien
Schweden
Schweiz
Saudi-Arabien
Senegal
Serbien
Seychellen
Sierra Leone
Simbabwe
Singapur
Slowakei
Slowenien
Somalia
Sri Lanka
St. Kitts und Nevis | Sankt Kitts und Nevis | Saint Kitts und Nevis
St. Lucia | Sankt Lucia | Saint Lucia
St. Vincent und die Grenadinen | Sankt Vincent | Saint Vincent
Sudan
Südafrika
Südkorea
Südsudan
Suriname
Syrien
Salomonen
Sambia
Samoa
San Marino
São Tomé und Príncipe | Sao Tome und Principe`,
    oiam: 'Salomonen', why: 'Ein Inselstaat im Pazifik mit fast 1.000 Inseln – im Zweiten Weltkrieg Schauplatz der Schlacht um Guadalcanal.',
    src: ['de:Liste der Staaten der Erde'], gf: 'Nur anerkannte Staaten mit deutschem Namen auf S; Schottland nicht (Landesteil); „St.“ und „Sankt“ sind gleichwertig.',
    sb: '„Korea“ → zu ungenau' },

  { key: 'f-land-ien', cat: 'geo', fam: 'kombi-land', kind: 'name', pool: 'frei',
    q: 'Nenne ein Land, dessen deutscher Name auf „-ien“ endet',
    a: `Italien
Spanien
Belgien
Indien
Brasilien
Australien
Kroatien
Bulgarien
Rumänien
Serbien
Slowenien
Albanien
Algerien
Argentinien
Armenien
Äthiopien
Bolivien
Georgien
Indonesien
Jordanien
Kolumbien
Libyen
Mauretanien
Syrien
Tunesien
Nordmazedonien | Mazedonien
Mikronesien
Großbritannien`,
    oiam: 'Mikronesien', why: 'Ein Inselstaat aus über 600 Inseln im Pazifik – auf der Insel Yap zahlt man traditionell mit riesigen Steinrädern.',
    src: ['de:Liste der Staaten der Erde'], gf: 'Großbritannien zählt (gebräuchlicher Name des Vereinigten Königreichs); Regionen nicht (Kalifornien, Katalonien, Polynesien – keine Staaten); Tansania nicht (endet auf -ia).',
    sb: '„Mazedonien“ = Nordmazedonien' },

  { key: 'f-hauptstadt-b', cat: 'geo', fam: 'kombi-hauptstadt', kind: 'name', pool: 'frei',
    q: 'Nenne eine Hauptstadt, die mit B beginnt',
    a: `Berlin
Bern
Brüssel
Budapest
Bukarest
Belgrad
Bratislava | Pressburg
Bogotá | Bogota
Buenos Aires
Bangkok
Beirut
Bagdad
Baku
Bamako
Bangui
Banjul
Basseterre
Belmopan
Bischkek
Bissau
Bloemfontein
Brasília | Brasilia
Brazzaville
Bridgetown
Bujumbura
Beijing @Peking
Bandar Seri Begawan`,
    oiam: 'Bandar Seri Begawan', why: 'Die Hauptstadt des Sultanats Brunei – mit einem Palast von fast 1.800 Zimmern und einem ganzen Dorf auf Stelzen im Fluss.',
    src: ['de:Liste der Hauptstädte der Erde'], gf: 'Beijing zählt (englischer Name von Peking); frühere Hauptstädte nicht (Bonn); Hauptstädte von Bundesländern nicht (Bremen).',
    sb: '„Bern“ zählt' },

  { key: 'f-stadt-bad', cat: 'geo', fam: 'kombi-stadt-de', kind: 'name', pool: 'frei',
    q: 'Nenne einen deutschen Ort, dessen Name mit „Bad“ beginnt',
    a: `Bad Tölz
Bad Reichenhall
Bad Kissingen
Bad Homburg | Bad Homburg vor der Höhe
Bad Ems
Bad Nauheim
Bad Kreuznach
Bad Dürkheim
Bad Hersfeld
Bad Oeynhausen
Bad Salzuflen
Bad Pyrmont
Bad Segeberg
Bad Oldesloe
Bad Schwartau
Bad Doberan
Bad Harzburg
Bad Wildungen
Bad Mergentheim
Bad Wimpfen
Bad Saulgau
Bad Waldsee
Bad Wörishofen
Bad Kötzting
Bad Füssing
Bad Aibling
Bad Wiessee
Bad Krozingen
Bad Säckingen
Bad Dürrheim
Bad Urach
Bad Lippspringe
Bad Driburg
Bad Berleburg
Bad Laasphe
Bad Honnef
Bad Neuenahr-Ahrweiler | Bad Neuenahr
Bad Bergzabern
Bad Soden | Bad Soden am Taunus
Bad Vilbel
Bad Camberg
Bad Langensalza
Bad Frankenhausen
Bad Liebenwerda
Bad Belzig
Bad Freienwalde
Bad Saarow
Bad Muskau
Bad Schandau
Bad Elster
Bad Düben
Bad Lausick
Bad Kösen
Bad Sulza
Bad Berka
Bad Salzungen
Bad Rodach
Bad Staffelstein
Bad Windsheim
Bad Neustadt an der Saale | Bad Neustadt
Bad Brückenau
Bad Godesberg
Bad Cannstatt
Bad Zwischenahn
Bad Bentheim
Bad Iburg
Bad Sachsa
Bad Lauterberg | Bad Lauterberg im Harz
Bad Gandersheim
Bad Münstereifel`,
    oiam: 'Bad Muskau', why: 'Ein Städtchen an der Neiße mit einem riesigen Landschaftspark von Fürst Pückler – die Hälfte davon liegt in Polen.',
    src: ['de:Liste der Kur- und Erholungsorte in Deutschland'], gf: 'Stadtteile zählen (Bad Godesberg, Bad Cannstatt); Orte in Österreich nicht (Bad Ischl); Baden-Baden nicht (beginnt nicht mit „Bad “).',
    sb: '„Bad“ allein → zu ungenau' },

  { key: 'f-insel-nord-ostsee', cat: 'geo', fam: 'insel-nord', kind: 'name', pool: 'frei', wk: ['Insel'], wkFirst: true,
    q: 'Nenne eine Insel in der Nordsee oder Ostsee',
    a: `Sylt
Rügen
Usedom
Föhr
Amrum
Helgoland
Norderney
Borkum
Juist
Baltrum
Langeoog
Spiekeroog
Wangerooge
Fehmarn
Poel
Hiddensee
Pellworm
Neuwerk
Hooge @Hooge (Hallig)
Langeneß
Nordstrand
Bornholm
Gotland
Öland
Seeland @Seeland (Dänemark)
Fünen
Lolland
Falster
Møn | Mön
Saaremaa | Ösel
Hiiumaa | Dagö
Åland | Aland @Åland
Rømø | Römö
Fanø | Fanö
Texel
Terschelling
Vlieland
Ameland
Schiermonnikoog
Mellum
Minsener Oog
Scharhörn
Trischen
Ummanz
Vilm
Greifswalder Oie
Shetlandinseln | Shetland @Shetlandinseln
Orkney | Orkneyinseln @Orkney
Wollin
Ærø | Aerö`,
    oiam: 'Greifswalder Oie', why: 'Eine winzige Steilküsten-Insel vor Usedom, die nur ein Vogelwart bewohnt – sie gilt als „Helgoland der Ostsee“.',
    src: ['de:Liste deutscher Inseln', 'de:Liste der Ostseeinseln'], gf: 'Halligen zählen (Hooge, Langeneß); Halbinseln nicht (Fischland, Eiderstedt); Inselgruppen nur, wenn allgemein als Insel bezeichnet (Orkney).',
    sb: '„Halligen“ → zu ungenau' },

  { key: 'f-kanal', cat: 'geo', fam: 'kanal', kind: 'name', pool: 'frei', wk: ['Kanal'], wkFirst: true,
    q: 'Nenne einen Kanal (künstliche Wasserstraße)',
    a: `Suezkanal
Panamakanal
Nord-Ostsee-Kanal | Kiel-Kanal | Kaiser-Wilhelm-Kanal
Mittellandkanal
Main-Donau-Kanal
Dortmund-Ems-Kanal
Rhein-Herne-Kanal
Elbe-Lübeck-Kanal
Teltowkanal
Landwehrkanal
Canal Grande
Canal du Midi
Kanal von Korinth | Korinth-Kanal
Göta-Kanal
Eriekanal | Erie-Kanal
Oder-Spree-Kanal
Havelkanal
Elbe-Havel-Kanal
Küstenkanal
Wesel-Datteln-Kanal
Datteln-Hamm-Kanal
Ludwig-Donau-Main-Kanal | Ludwigskanal
Kaiserkanal | Großer Kanal @Kaiserkanal
Weißmeer-Ostsee-Kanal
Moskau-Kanal
Rhein-Marne-Kanal
Canal Saint-Martin
Prinsengracht
Caledonian Canal | Kaledonischer Kanal @Kaledonischer Kanal
Manchester Ship Canal
Welland-Kanal | Welland Canal
Rideau-Kanal | Rideau Canal
Saimaa-Kanal
Wolga-Don-Kanal
Elisabethfehnkanal
Fossa Carolina | Karlsgraben @Fossa Carolina
Ems-Jade-Kanal
Finowkanal`,
    oiam: 'Finowkanal', why: 'Der älteste noch schiffbare Kanal Deutschlands in Brandenburg – mit zwölf historischen Schleusen.',
    src: ['de:Liste von Kanälen'], gf: 'Meerengen zählen nicht (Ärmelkanal, Bosporus); Grachten und Stadtkanäle zählen; Flüsse nicht.',
    sb: '„Kanal“ → zu ungenau' },

  { key: 'f-region-sueden', cat: 'geo', fam: 'region-europa', kind: 'name', pool: 'frei', wk: ['Region'],
    q: 'Nenne eine Region oder Landschaft in Frankreich, Italien oder Spanien',
    a: `Provence
Bretagne
Normandie
Elsass
Burgund
Toskana
Sizilien
Sardinien
Andalusien
Katalonien
Galicien
Baskenland
Lombardei
Venetien
Piemont
Ligurien
Umbrien
Apulien
Kalabrien
Kampanien
Latium
Emilia-Romagna
Südtirol
Aostatal
Abruzzen
Marken @Marken (Italien)
Basilikata
Molise
Friaul | Friaul-Julisch Venetien @Friaul-Julisch Venetien
Trentino
Côte d’Azur | Cote dAzur
Champagne
Auvergne
Loiretal | Loire-Tal @Loiretal
Aquitanien
Languedoc
Dordogne
Korsika
Savoyen
Picardie
Lothringen
Asturien
Kantabrien
Navarra
Aragonien
Extremadura
Kastilien
Murcia
Cinque Terre
Chianti
Costa Brava
Costa del Sol
Camargue
Cevennen
Ardèche
Gascogne
Cilento
Maremma`,
    oiam: 'Maremma', why: 'Ein früheres Sumpfland an der Küste der Toskana, in dem die „Butteri“ – italienische Cowboys – noch heute Rinder hüten.',
    src: ['de:Regionen Frankreichs', 'de:Regionen Italiens', 'de:Autonome Gemeinschaften Spaniens'], gf: 'Inseln zählen, wenn sie Region sind (Sizilien, Korsika); Städte nicht; Küsten mit eigenem Namen zählen (Costa Brava).',
    sb: '„Riviera“ → zu ungenau' },
];
