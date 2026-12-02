// Paket 17 – freier Pool: Städte (29.11.2026)
export default [
  { key: 'f-grossstadt-de', cat: 'geo', fam: 'stadt-de', kind: 'name', pool: 'frei',
    q: 'Nenne eine deutsche Großstadt (über 100.000 Einwohner am 31.12.2024)',
    a: `Berlin
Hamburg
München
Köln
Frankfurt am Main | Frankfurt
Stuttgart
Düsseldorf
Leipzig
Dortmund
Essen
Bremen
Dresden
Hannover
Nürnberg
Duisburg
Bochum
Wuppertal
Bielefeld
Bonn
Münster
Mannheim
Karlsruhe
Augsburg
Wiesbaden
Mönchengladbach
Gelsenkirchen
Aachen
Braunschweig
Kiel
Chemnitz
Halle (Saale) | Halle
Magdeburg
Freiburg im Breisgau | Freiburg
Krefeld
Mainz
Lübeck
Erfurt
Oberhausen
Rostock
Kassel
Hagen
Potsdam
Saarbrücken
Hamm
Ludwigshafen am Rhein | Ludwigshafen
Oldenburg | Oldenburg (Oldb) | Oldenburg (Oldenburg) @Oldenburg (Oldb)
Mülheim an der Ruhr | Mülheim
Osnabrück
Leverkusen
Darmstadt
Heidelberg
Solingen
Herne
Regensburg
Neuss
Paderborn
Ingolstadt
Offenbach am Main | Offenbach
Würzburg
Fürth
Ulm
Heilbronn
Pforzheim
Wolfsburg
Göttingen
Bottrop
Reutlingen
Erlangen
Bremerhaven
Koblenz
Bergisch Gladbach
Remscheid
Trier
Recklinghausen
Jena
Moers
Salzgitter
Siegen
Gütersloh
Kaiserslautern`,
    oiam: 'Moers', why: 'Die niederrheinische Stadt hat die 100.000-Einwohner-Marke laut Destatis 2024 knapp überschritten. Im Moerser Schloss sitzt heute ein Museum.',
    src: ['https://www.destatis.de/DE/Themen/Laender-Regionen/Regionales/Gemeindeverzeichnis/Administrativ/05-staedte.html'], gf: 'Amtlicher Stand 31.12.2024, mehr als 100.000 innerhalb der Stadtgrenze. Frankfurt ohne Zusatz = Frankfurt am Main; auch Halle ohne Zusatz und Freiburg ohne Breisgau zählen. Altona ist ein Stadtteil. Hanau, Marl und Worms bleiben am Stichtag unter der Schwelle.',
    sb: '„Halle“, „Oldenburg“ → zählen als die Großstadt' },

  { key: 'f-stadt-italien', cat: 'geo', fam: 'stadt-eu', kind: 'name', pool: 'frei',
    q: 'Nenne eine Stadt in Italien',
    a: `Rom | Roma
Mailand | Milano
Neapel | Napoli
Turin | Torino
Florenz | Firenze
Venedig | Venezia
Bologna
Genua | Genova
Palermo
Pisa
Verona
Siena
Bari
Catania
Triest | Trieste
Padua | Padova
Bergamo
Brescia
Parma
Modena
Perugia
Assisi
Lucca
Rimini
Ravenna
Ferrara
Cagliari
Messina
Syrakus | Siracusa
Taormina
Sorrent | Sorrento
Amalfi
Positano
Capri @Capri (Gemeinde)
Como
Bozen | Bozen-Bolzano | Bolzano
Meran | Merano
Brixen | Bressanone
Trient | Trento
Riva del Garda | Riva
Sirmione
Lazise
Bardolino
Malcesine
Vicenza
Treviso
Udine
Aquileia
Ancona
Pescara
Lecce
Matera
Tarent | Taranto
Salerno
Pompeji | Pompei
Orvieto
San Gimignano
Cortona
Livorno
La Spezia
Portofino
Sanremo | San Remo
Aosta
Mantua | Mantova
Cremona
Pavia
Monza
Agrigent | Agrigento
Cefalù | Cefalu
Alghero
Olbia
L’Aquila | LAquila
Urbino
Reggio Calabria
Tropea`,
    oiam: "Terzo d'Aquileia", why: 'Der Ortsname erinnert an den dritten römischen Meilenstein an einer Straße von Aquileia aus.',
    src: ['de:Liste der Städte in Italien', 'https://www.turismofvg.it/terzo-di-aquileia?LangSetCMS=it'], gf: 'Gemeinden jeder Größe zählen, wenn sie Stadt- oder Ortsnamen sind; Regionen und Inseln nicht (Toskana, Sizilien); Vatikanstadt und San Marino nicht (eigene Staaten).',
    sb: '„Gardasee“ → See' },

  { key: 'f-stadt-frankreich', cat: 'geo', fam: 'stadt-eu', kind: 'name', pool: 'frei',
    q: 'Nenne eine Stadt in Frankreich',
    a: `Paris
Marseille
Lyon
Toulouse
Nizza | Nice
Nantes
Straßburg | Strasbourg
Montpellier
Bordeaux
Lille
Rennes
Reims
Le Havre
Saint-Étienne | Saint-Etienne
Toulon
Grenoble
Dijon
Angers
Nîmes | Nimes
Avignon
Cannes
Saint-Tropez
Metz
Nancy
Colmar
Mülhausen | Mulhouse
Rouen
Caen
Brest @Brest (Finistère)
Le Mans
Tours
Orléans | Orleans
Limoges
Clermont-Ferrand
Perpignan
Biarritz
Arles
Aix-en-Provence
Carcassonne
Chamonix | Chamonix-Mont-Blanc
Annecy
Versailles
Lourdes
Calais
Dünkirchen | Dunkerque
Amiens
Saint-Malo
La Rochelle
Pau
Bayonne
Poitiers
Besançon | Besancon
Chartres
Antibes
Menton
Ajaccio
Bastia
Sedan
Verdun
Cognac
Saumur
Vichy
Épernay | Epernay
Honfleur
Étretat | Etretat
Saint-Nazaire`,
    oiam: 'Lisle-sur-Tarn', why: 'Die mittelalterliche Stadt am Tarn hat ein schachbrettartiges Straßennetz. In seiner Mitte liegt ein Marktplatz mit Arkaden.',
    src: ['de:Liste der Städte in Frankreich', 'https://www.ville-lisle-sur-tarn.fr/tourisme-culture/histoire-et-patrimoine'], gf: 'Monaco zählt nicht (eigener Staat); Regionen nicht (Provence, Elsass); Inselorte auf Korsika zählen.',
    sb: '„Côte d’Azur“ → Region' },

  { key: 'f-stadt-spanien', cat: 'geo', fam: 'stadt-eu', kind: 'name', pool: 'frei',
    q: 'Nenne eine Stadt in Spanien',
    a: `Madrid
Barcelona
Valencia @Valencia
Sevilla
Saragossa | Zaragoza
Málaga | Malaga
Murcia @Murcia
Palma | Palma de Mallorca
Bilbao
Alicante
Córdoba | Cordoba @Córdoba (Spanien)
Valladolid
Vigo
Gijón | Gijon
Granada
A Coruña | La Coruña | La Coruna
Vitoria-Gasteiz | Vitoria
Santa Cruz de Tenerife
Las Palmas | Las Palmas de Gran Canaria
Pamplona
San Sebastián | Donostia | San Sebastian
Santander
Salamanca
Toledo
Segovia
Ávila | Avila
Cádiz | Cadiz
Marbella
Benidorm
Ibiza @Ibiza (Stadt)
Tarragona
Girona | Gerona
Lloret de Mar
Salou
Santiago de Compostela | Santiago
Oviedo
León @León (Spanien)
Burgos
Cuenca @Cuenca (Spanien)
Ronda
Almería | Almeria
Jerez de la Frontera | Jerez
Huelva
Badajoz
Cáceres | Caceres
Mérida @Mérida (Spanien)
Torremolinos
Nerja
Sitges
Figueres
Cartagena @Cartagena (Spanien)
Lugo
Logroño | Logrono
Teruel
Ceuta
Melilla`,
    oiam: 'Teruel', why: '„Teruel existiert!“ hieß eine Bürgerbewegung, weil sich die kleine Provinzhauptstadt in Aragonien vergessen fühlte – heute eine Partei.',
    src: ['de:Liste der Städte in Spanien'], gf: 'Inseln allein zählen nicht (Mallorca), Inselstädte schon (Palma, Ibiza-Stadt); Ceuta und Melilla zählen (spanische Städte in Afrika); Regionen nicht.',
    sb: '„Kanaren“ → Inselgruppe' },

  { key: 'f-stadt-usa', cat: 'geo', fam: 'stadt-usa', kind: 'name', pool: 'frei',
    q: 'Nenne eine Stadt in den USA',
    a: `New York | New York City | NYC @New York City
Los Angeles | LA
Chicago
Houston
Phoenix @Phoenix (Arizona)
Philadelphia
San Antonio
San Diego
Dallas
San Francisco
Seattle
Boston
Miami
Las Vegas
Washington, D.C. | Washington DC @Washington, D.C.
Atlanta
Detroit
Denver
New Orleans
Nashville
Memphis
Austin @Austin (Texas)
Orlando
Portland @Portland (Oregon)
Minneapolis
Baltimore
Pittsburgh
Cleveland
St. Louis | Saint Louis
Kansas City @Kansas City (Missouri)
Salt Lake City
Honolulu
Anchorage
Sacramento
San José @San José (Kalifornien)
Tampa
Charlotte @Charlotte (North Carolina)
Indianapolis
Columbus @Columbus (Ohio)
Milwaukee
Cincinnati
Buffalo @Buffalo (New York)
Albuquerque
Tucson
El Paso
Oklahoma City
Omaha
Santa Fe @Santa Fe (New Mexico)
Savannah @Savannah (Georgia)
Charleston @Charleston (South Carolina)
Key West
Palm Springs
Malibu
Beverly Hills
Aspen @Aspen (Colorado)
Boise
Fargo @Fargo (North Dakota)
Roswell @Roswell (New Mexico)
Frankenmuth`,
    oiam: 'Saco', why: 'Am Saco River in Maine standen einst Sägewerke und Textilfabriken, die die Wasserkraft des Flusses nutzten.',
    src: ['de:Liste der Städte in den Vereinigten Staaten', 'https://www.achp.gov/preserve-america/community/saco-maine'], gf: 'Eigenständige Städte zählen, darunter Washington, D.C. Gleichnamige Stadtteile in New York und Los Angeles fallen außerhalb dieser Regel.',
    sb: '„Washington“, „Brooklyn“ und „Hollywood“ ohne Ortszusatz sind zu ungenau' },

  { key: 'f-stadt-schweiz-oesterreich', cat: 'geo', fam: 'stadt-dach', kind: 'name', pool: 'frei', wk: ['Stadt', 'Gemeinde'],
    q: 'Nenne eine Stadt in Österreich oder der Schweiz',
    a: `Wien
Zürich
Graz
Genf
Salzburg
Basel
Innsbruck
Bern
Linz
Lausanne
Klagenfurt | Klagenfurt am Wörthersee
Luzern
Bregenz
St. Gallen | Sankt Gallen
Villach
Winterthur
Wels
Lugano
St. Pölten | Sankt Pölten
Biel | Biel/Bienne
Dornbirn
Thun
Steyr
Chur
Feldkirch
Schaffhausen
Leoben
Freiburg im Üechtland | Fribourg
Krems | Krems an der Donau
Neuenburg | Neuchâtel
Baden @Baden (Niederösterreich)
Zug @Zug (Stadt)
Wiener Neustadt
Sitten | Sion
Eisenstadt
Aarau
Hallstatt
Montreux
Kitzbühel
Davos
Bad Ischl
Interlaken
Zermatt
Locarno
Kufstein
Solothurn
Melk
Rapperswil | Rapperswil-Jona
Gmunden
Stein am Rhein
Rust @Rust (Burgenland)`,
    oiam: 'Pulkau', why: 'Die Stadt liegt am Übergang vom Waldviertel zum Weinviertel. Zwei Weinkrüge im Wappen erinnern an die lange Winzertradition.',
    src: ['de:Liste der Städte in Österreich', 'de:Liste der Städte in der Schweiz', 'https://www.pulkau.gv.at/Wein_und_Obstgaerten'], gf: 'Orte zählen auch ohne Stadtrecht, wenn sie als Ortschaft bekannt sind (Zermatt, Hallstatt); Kantone und Bundesländer zählen nicht, außer gleichnamige Städte (Salzburg, Zürich).',
    sb: '„Baden“ = Baden bei Wien' },
];
