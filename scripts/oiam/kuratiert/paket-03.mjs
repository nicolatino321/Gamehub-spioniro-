// One in a Million – kuratiertes Paket 03 (25 Fragen, Stand 28.11.2026). Format: siehe index.mjs.
export default [
  { key: 'k-bezirk-berlin', cat: 'geo', fam: 'region', kind: 'name', q: 'Nenne einen der zwölf Berliner Bezirke',
    a: `Mitte
Friedrichshain-Kreuzberg | Kreuzberg | Friedrichshain
Charlottenburg-Wilmersdorf | Charlottenburg | Wilmersdorf
Neukölln
Pankow
Spandau
Tempelhof-Schöneberg | Tempelhof | Schöneberg
Steglitz-Zehlendorf | Steglitz | Zehlendorf
Treptow-Köpenick | Treptow | Köpenick
Lichtenberg
Marzahn-Hellersdorf | Marzahn | Hellersdorf
Reinickendorf`,
    oiam: 'Reinickendorf', why: 'Bezirk im Nordwesten Berlins mit dem Tegeler See und dem früheren Flughafen Tegel.',
    src: ['de:Verwaltungsgliederung Berlins'] },

  { key: 'k-hauptstadt-us', cat: 'geo', fam: 'us-staat', kind: 'name', q: 'Nenne die Hauptstadt eines US-Bundesstaats',
    a: `Sacramento
Austin
Boston
Atlanta
Honolulu
Denver
Phoenix
Nashville
Albany
Salt Lake City
Indianapolis
Columbus
Oklahoma City
Tallahassee
Juneau
Santa Fe
Carson City
Baton Rouge
Richmond
Annapolis
Springfield
Lansing
Madison
Saint Paul | St. Paul
Jackson
Montgomery
Little Rock
Raleigh
Columbia
Charleston
Frankfort
Hartford
Providence
Trenton
Harrisburg
Dover
Augusta
Concord
Olympia
Salem
Boise
Helena
Cheyenne
Bismarck
Lincoln
Topeka
Jefferson City
Des Moines
Montpelier
Pierre`,
    oiam: 'Pierre', why: 'Hauptstadt von South Dakota mit nur rund 14.000 Einwohnern – nach Montpelier die kleinste Hauptstadt eines US-Bundesstaats.',
    src: ['en:List of capitals in the United States'] },

  { key: 'k-land-suedamerika', cat: 'geo', fam: 'land-amerika', kind: 'name', q: 'Nenne ein Land in Südamerika',
    a: `Brasilien
Argentinien
Chile
Peru
Kolumbien
Venezuela
Bolivien
Ecuador
Uruguay
Paraguay
Guyana
Suriname`,
    oiam: 'Suriname', why: 'Ehemalige niederländische Kolonie – das einzige Land Südamerikas mit Niederländisch als Amtssprache.',
    src: ['de:Südamerika'] },

  { key: 'k-nato', cat: 'geo', fam: 'k-buendnis', kind: 'name', q: 'Nenne ein Land der NATO',
    a: `USA | Vereinigte Staaten
Deutschland
Frankreich
Vereinigtes Königreich | Großbritannien | UK | England
Türkei
Italien
Kanada
Polen
Spanien
Niederlande | Holland
Belgien
Norwegen
Dänemark
Griechenland
Portugal
Finnland
Schweden
Tschechien
Ungarn
Rumänien
Bulgarien
Estland
Lettland
Litauen
Slowakei
Slowenien
Kroatien
Albanien
Luxemburg
Montenegro
Nordmazedonien | Mazedonien
Island`,
    oiam: 'Island', why: 'Gründungsmitglied von 1949 – obwohl das Land bis heute keine eigene Armee hat.',
    src: ['de:NATO'] },

  { key: 'k-katzenart', cat: 'natur', fam: 'katze', kind: 'sache', q: 'Nenne eine Wildkatzen-Art (Großkatzen zählen auch)',
    a: `Löwe
Tiger
Leopard
Gepard
Jaguar
Puma | Berglöwe | Silberlöwe
Eurasischer Luchs | Luchs
Schneeleopard
Europäische Wildkatze | Wildkatze
Ozelot
Serval
Karakal | Wüstenluchs
Nebelparder
Rotluchs | Bobcat
Kanadischer Luchs | Kanadaluchs
Pardelluchs | Iberischer Luchs
Jaguarundi
Sandkatze
Schwarzfußkatze
Fischkatze
Manul | Pallaskatze
Bengalkatze | Leopardkatze
Falbkatze | Afrikanische Wildkatze
Rohrkatze | Sumpfluchs
Marmorkatze
Asiatische Goldkatze | Temminck-Katze
Afrikanische Goldkatze
Borneo-Goldkatze | Borneokatze
Rostkatze
Flachkopfkatze
Langschwanzkatze | Margay
Ozelotkatze | Tigerkatze | Oncilla
Kleinfleckkatze | Salzkatze | Geoffroy-Katze
Kodkod | Chilenische Waldkatze
Andenkatze | Bergkatze
Pampaskatze
Sunda-Nebelparder
Graukatze | Chinesische Bergkatze`,
    oiam: 'Manul', why: 'Zentralasiatische Wildkatze mit dichtem Fell, runden Pupillen und mürrischem Blick – auch Pallaskatze genannt.',
    src: ['de:Katzen', 'de:Andenkatze'] },

  { key: 'k-amphibie', off: 'zu speziell (28.11.2026)', cat: 'natur', fam: 'k-herpeto', kind: 'sache', q: 'Nenne eine in Deutschland heimische Amphibienart',
    a: `Grasfrosch
Erdkröte
Laubfrosch | Europäischer Laubfrosch
Feuersalamander
Teichfrosch
Bergmolch
Teichmolch
Kammmolch | Nördlicher Kammmolch
Kreuzkröte
Wechselkröte
Gelbbauchunke
Rotbauchunke
Knoblauchkröte
Moorfrosch
Springfrosch
Seefrosch
Kleiner Wasserfrosch
Fadenmolch
Alpensalamander
Geburtshelferkröte`,
    oiam: 'Geburtshelferkröte', why: 'Bei ihr trägt das Männchen die Eischnüre um die Hinterbeine gewickelt mit sich herum, bis die Kaulquappen schlüpfen.',
    src: ['de:Liste der Amphibien Deutschlands'] },

  { key: 'k-nuss', cat: 'essen', fam: 'obst', kind: 'sache', q: 'Nenne eine Nuss (auch Kerne wie Pinienkerne zählen)',
    a: `Walnuss
Haselnuss
Erdnuss
Mandel
Cashew | Cashewkern | Cashewnuss
Pistazie
Paranuss
Macadamia | Macadamianuss
Pekannuss | Pecannuss
Kokosnuss
Esskastanie | Marone | Maroni | Edelkastanie
Pinienkern
Erdmandel | Tigernuss
Muskatnuss
Buchecker
Kolanuss
Zirbelnuss | Zirbennuss`,
    oiam: 'Buchecker', why: 'Die dreikantigen Früchte der Rotbuche – geröstet essbar, roh in größeren Mengen aber unbekömmlich.',
    src: ['de:Nuss', 'de:Schalenobst', 'de:Zirbelkiefer'] },

  { key: 'k-huelsenfrucht', cat: 'essen', fam: 'k-huelse', kind: 'sache', q: 'Nenne eine Hülsenfrucht',
    a: `Linse | Linsen
Erbse | Erbsen
Kichererbse
Gartenbohne | Bohne | Grüne Bohne | Buschbohne | Stangenbohne
Sojabohne | Soja
Kidneybohne
Erdnuss
Ackerbohne | Dicke Bohne | Saubohne | Puffbohne
Weiße Bohne | Cannellini
Mungbohne | Mungobohne
Lupine | Süßlupine
Schwarze Bohne
Limabohne | Mondbohne
Augenbohne | Schwarzaugenbohne | Kuhbohne
Adzukibohne | Azukibohne
Feuerbohne | Prunkbohne
Pintobohne | Wachtelbohne
Platterbse`,
    oiam: 'Platterbse', why: 'Alte Kulturpflanze, die schon in der Jungsteinzeit angebaut wurde – in großen Mengen roh gegessen allerdings giftig.',
    src: ['de:Hülsenfrüchtler', 'de:Gartenbohne', 'de:Mungbohne', 'de:Feuerbohne'] },

  { key: 'k-tarot', off: 'zu speziell (28.11.2026)', cat: 'alltag', fam: 'k-tarot', kind: 'name', q: 'Nenne eine Karte der Großen Arkana im Tarot',
    a: `Der Tod | Tod
Der Teufel | Teufel
Der Narr | Narr | Der Tor
Die Liebenden | Liebende
Der Magier | Magier | Der Gaukler
Die Sonne | Sonne
Der Mond | Mond
Der Stern | Stern
Der Turm | Turm
Das Rad des Schicksals | Rad des Schicksals | Schicksalsrad
Die Welt | Welt
Der Eremit | Eremit | Der Einsiedler
Die Herrscherin | Herrscherin
Der Herrscher | Herrscher
Die Hohepriesterin | Hohepriesterin
Der Hierophant | Hierophant | Der Hohepriester
Der Wagen | Wagen
Die Kraft | Kraft
Die Gerechtigkeit | Gerechtigkeit
Der Gehängte | Gehängte
Das Gericht | Gericht | Das Jüngste Gericht
Die Mäßigkeit | Mäßigkeit`,
    oiam: 'Die Mäßigkeit', why: 'Karte XIV der Großen Arkana: ein Engel, der Wasser zwischen zwei Gefäßen hin- und hergießt.',
    src: ['de:Tarot'] },

  { key: 'k-fahrrad', cat: 'alltag', fam: 'k-fahrrad', kind: 'sache', q: 'Nenne ein Bauteil eines Fahrrads',
    a: `Sattel
Lenker
Pedal | Pedale
Kette
Reifen
Bremse
Klingel
Rahmen
Speiche
Felge
Schlauch
Ventil
Gabel
Gangschaltung | Schaltung
Licht | Lampe | Scheinwerfer
Rücklicht
Dynamo | Nabendynamo
Schutzblech
Gepäckträger
Ständer | Fahrradständer
Reflektor | Katzenauge | Rückstrahler
Kettenblatt
Ritzel
Kurbel | Tretkurbel
Nabe
Schaltwerk
Umwerfer
Sattelstütze
Vorbau
Tretlager
Kassette | Zahnkranzpaket
Bremshebel
Lenkergriff | Griff
Kettenschutz
Federgabel
Schnellspanner
Bowdenzug | Seilzug
Steuersatz`,
    oiam: 'Steuersatz', why: 'Das Lager im Rahmen, in dem sich die Gabel dreht – ohne ihn ließe sich nicht lenken.',
    src: ['de:Fahrrad', 'de:Steuersatz', 'de:Fahrradschlauch', 'de:Bremshebel', 'de:Schnellspanner'] },

  { key: 'k-si-praefix', off: 'zu speziell (28.11.2026)', cat: 'wissen', fam: 'einheit', kind: 'sache', q: 'Nenne einen SI-Präfix für Vielfache oder Teile einer Einheit (wie Kilo)',
    a: `Kilo
Mega
Giga
Milli
Zenti | Centi
Mikro | Micro
Nano
Tera
Dezi
Hekto | Hecto
Piko | Pico
Peta
Deka | Deca
Femto
Exa
Atto
Zetta
Yotta
Zepto
Yokto | Yocto
Ronna
Ronto
Quekto | Quecto
Quetta`,
    oiam: 'Quetta', why: 'Steht für 10 hoch 30 – wurde erst 2022 zusammen mit Ronna, Ronto und Quekto eingeführt.',
    src: ['de:Vorsätze für Maßeinheiten'] },

  { key: 'k-organell', off: 'zu speziell (28.11.2026)', cat: 'wissen', fam: 'k-zelle', kind: 'sache', q: 'Nenne ein Zellorganell oder einen festen Zellbestandteil',
    a: `Zellkern | Nukleus | Kern
Mitochondrium | Mitochondrien
Ribosom | Ribosomen
Chloroplast | Chloroplasten
Golgi-Apparat
Endoplasmatisches Retikulum | ER
Vakuole
Lysosom | Lysosomen
Zellmembran
Zellwand
Zytoskelett | Cytoskelett
Zentriol | Centriol | Zentriolen
Vesikel
Peroxisom | Peroxisomen
Kernkörperchen | Nucleolus | Nukleolus
Plastide | Plastiden
Zentrosom | Centrosom
Geißel | Flagellum
Zilie | Cilie | Flimmerhärchen
Chromoplast
Leukoplast
Glyoxysom`,
    oiam: 'Peroxisom', why: 'Kleines Bläschen, das unter anderem giftiges Wasserstoffperoxid abbaut – daher der Name.',
    src: ['de:Organell', 'de:Zelle (Biologie)'] },

  { key: 'k-amtssprache-eu', cat: 'wissen', fam: 'sprache', kind: 'name', q: 'Nenne eine Amtssprache der Europäischen Union',
    a: `Deutsch
Englisch
Französisch
Italienisch
Spanisch
Polnisch
Niederländisch
Portugiesisch
Griechisch
Schwedisch
Dänisch
Finnisch
Tschechisch
Ungarisch
Rumänisch
Bulgarisch
Kroatisch
Slowakisch
Slowenisch
Estnisch
Lettisch
Litauisch
Irisch | Gälisch | Irisch-Gälisch
Maltesisch`,
    oiam: 'Irisch', why: 'Seit 2007 EU-Amtssprache, voll gleichgestellt erst seit 2022 – obwohl Irland schon 1973 beigetreten ist.',
    src: ['de:Amtssprachen der Europäischen Union'] },

  { key: 'k-satzzeichen', cat: 'sprache', fam: 'k-satzzeichen', kind: 'sache', q: 'Nenne ein Satzzeichen',
    a: `Punkt
Komma
Fragezeichen
Ausrufezeichen | Ausrufungszeichen
Doppelpunkt
Anführungszeichen | Gänsefüßchen
Semikolon | Strichpunkt
Bindestrich | Ergänzungsstrich
Gedankenstrich
Klammer | Klammern
Apostroph
Schrägstrich | Slash
Auslassungspunkte | drei Punkte`,
    oiam: 'Auslassungspunkte', why: 'Drei Punkte (…), die zeigen, dass etwas weggelassen wurde oder ein Gedanke offenbleibt.',
    src: ['de:Satzzeichen'] },

  { key: 'k-wagner', off: 'zu speziell (28.11.2026)', cat: 'kultur', fam: 'k-oper', kind: 'name', q: 'Nenne eine Oper von Richard Wagner',
    a: `Der Ring des Nibelungen | Ring des Nibelungen | Der Ring
Lohengrin
Tannhäuser
Der fliegende Holländer | Fliegender Holländer
Tristan und Isolde
Parsifal
Die Walküre | Walküre
Die Meistersinger von Nürnberg | Meistersinger
Das Rheingold | Rheingold
Siegfried
Götterdämmerung
Rienzi
Die Feen
Das Liebesverbot | Liebesverbot`,
    oiam: 'Das Liebesverbot', why: 'Frühe komische Oper nach Shakespeares „Maß für Maß“ – nach der verpatzten Uraufführung 1836 in Magdeburg gleich wieder abgesetzt.',
    src: ['de:Richard Wagner'] },

  { key: 'k-tarantino', cat: 'kultur', fam: 'k-regie', kind: 'name', q: 'Nenne einen Film von Quentin Tarantino',
    a: `Pulp Fiction
Kill Bill – Volume 1 | Kill Bill | Kill Bill Vol. 1 | Kill Bill 1
Django Unchained | Django
Inglourious Basterds
Reservoir Dogs
Once Upon a Time in Hollywood
Kill Bill – Volume 2 | Kill Bill Vol. 2 | Kill Bill 2
The Hateful Eight | Hateful Eight | Hateful 8
Jackie Brown
Death Proof | Death Proof – Todsicher`,
    oiam: 'Death Proof', why: 'Tarantinos Hälfte des Doppelprogramms „Grindhouse“ (2007) – mit Kurt Russell als mörderischem Stuntman Mike.',
    src: ['de:Quentin Tarantino'] },

  { key: 'k-eurovision', cat: 'kultur', fam: 'k-eurovision', kind: 'name', q: 'Nenne ein Land, das schon den Eurovision Song Contest gewonnen hat',
    a: `Schweden
Irland
Deutschland
Ukraine
Italien
Norwegen
Frankreich
Vereinigtes Königreich | Großbritannien | UK
Niederlande | Holland
Israel
Österreich
Dänemark
Finnland
Portugal
Schweiz
Luxemburg
Russland
Griechenland
Türkei
Estland
Serbien
Aserbaidschan
Spanien
Belgien
Monaco
Jugoslawien
Lettland`,
    oiam: 'Lettland', why: 'Gewann 2002 mit „I Wanna“ von Marie N – nur zwei Jahre nach der ersten Teilnahme.',
    src: ['de:Eurovision Song Contest', 'de:Eurovision Song Contest 2005'] },

  { key: 'k-queen-album', off: 'zu speziell (28.11.2026)', cat: 'kultur', fam: 'k-album', kind: 'name', q: 'Nenne ein Studioalbum der Band Queen',
    a: `A Night at the Opera
News of the World
The Game
A Kind of Magic
Innuendo
The Works
Jazz
The Miracle
Made in Heaven
Hot Space
Sheer Heart Attack
A Day at the Races
Queen II
Queen (Album) | Queen
Flash Gordon`,
    oiam: 'Flash Gordon', why: 'Soundtrack-Album von 1980 zum gleichnamigen Science-Fiction-Film – mit dem berühmten Ruf „Flash! Ah-ah!“.',
    src: ['de:Queen/Diskografie'] },

  { key: 'k-olympia-winter', cat: 'sport', fam: 'olympia', kind: 'name', q: 'Nenne einen Ort, an dem schon Olympische Winterspiele stattfanden',
    a: `Innsbruck
Lillehammer
Sotschi | Sochi
Vancouver
Salt Lake City
Turin
Nagano
Calgary
Sarajevo
Albertville
Lake Placid
Garmisch-Partenkirchen
St. Moritz | Sankt Moritz
Cortina d’Ampezzo | Cortina d'Ampezzo | Cortina
Oslo
Grenoble
Sapporo
Peking | Beijing
Pyeongchang | Pyeongchang
Mailand | Milano | Milan
Chamonix
Squaw Valley | Palisades Tahoe`,
    oiam: 'Squaw Valley', why: 'Austragungsort der Winterspiele 1960 in Kalifornien – das Skigebiet heißt heute Palisades Tahoe.',
    src: ['de:Olympische Winterspiele'] },

  { key: 'k-schach-wm', off: 'zu speziell (28.11.2026)', cat: 'sport', fam: 'k-schach', kind: 'name', q: 'Nenne einen Schachweltmeister (Männer, bis 2025, auch FIDE-Weltmeister)',
    a: `Magnus Carlsen | Carlsen
Garri Kasparow | Kasparow | Garry Kasparov | Kasparov
Bobby Fischer | Fischer
Anatoli Karpow | Karpow | Karpov
Viswanathan Anand | Anand
Wladimir Kramnik | Kramnik
Michail Tal | Tal
Gukesh Dommaraju | Gukesh
Ding Liren | Ding
Boris Spasski | Spasski | Spassky
Wilhelm Steinitz | Steinitz
Emanuel Lasker | Lasker
José Raúl Capablanca | Capablanca
Alexander Aljechin | Aljechin | Alekhine
Michail Botwinnik | Botwinnik | Botvinnik
Wassili Smyslow | Smyslow | Smyslov
Tigran Petrosjan | Petrosjan | Petrosian
Wesselin Topalow | Topalow | Topalov
Max Euwe | Euwe
Ruslan Ponomarjow | Ponomarjow | Ponomariov
Rustam Kasimdschanow | Kasimdschanow | Kasimdzhanov | Rustam Kasimjanov | Kasimjanov
Alexander Chalifman | Chalifman | Khalifman`,
    oiam: 'Max Euwe', why: 'Niederländischer Mathematiklehrer, der 1935 Aljechin schlug – der einzige Schachweltmeister aus den Niederlanden.',
    src: ['de:Schachweltmeisterschaft', 'de:Rustam Kasimjanov'] },

  { key: 'k-nfl', cat: 'sport', fam: 'k-us-sport', kind: 'name', q: 'Nenne ein Football-Team aus der NFL',
    a: `Kansas City Chiefs | Chiefs
New England Patriots | Patriots
Green Bay Packers | Packers
Dallas Cowboys | Cowboys
San Francisco 49ers | 49ers | Niners
Pittsburgh Steelers | Steelers
Seattle Seahawks | Seahawks
Tampa Bay Buccaneers | Buccaneers | Bucs
Philadelphia Eagles | Eagles
Miami Dolphins | Dolphins
Denver Broncos | Broncos
Las Vegas Raiders | Raiders | Oakland Raiders
New York Giants | Giants
Baltimore Ravens | Ravens
Buffalo Bills | Bills
Chicago Bears | Bears
Los Angeles Rams | Rams
Minnesota Vikings | Vikings
New York Jets | Jets
Detroit Lions | Lions
Indianapolis Colts | Colts
Cincinnati Bengals | Bengals
New Orleans Saints | Saints
Atlanta Falcons | Falcons
Los Angeles Chargers | Chargers
Cleveland Browns | Browns
Houston Texans | Texans
Carolina Panthers | Panthers
Arizona Cardinals | Cardinals
Tennessee Titans | Titans
Washington Commanders | Commanders | Washington Redskins | Washington Football Team
Jacksonville Jaguars | Jaguars`,
    oiam: 'Jacksonville Jaguars', why: 'Das Team aus Florida trägt seit 2013 regelmäßig Heimspiele in London aus.',
    src: ['de:National Football League'] },

  { key: 'k-aegypt-goetter', cat: 'geschichte', fam: 'goetter', kind: 'name', q: 'Nenne einen altägyptischen Gott oder eine Göttin',
    a: `Ra | Re
Osiris
Isis
Horus
Anubis
Seth | Set
Thot | Thoth
Bastet | Bast
Amun
Hathor
Ptah
Sobek
Maat
Nut
Geb
Aton
Sachmet | Sekhmet
Nephthys
Atum
Schu | Shu
Tefnut
Chnum | Khnum
Bes
Neith
Chons | Khonsu
Mut
Hapi
Selket | Serket
Apophis | Apep
Min
Montu
Wadjet | Uto
Nechbet
Taweret | Thoeris`,
    oiam: 'Taweret', why: 'Schutzgöttin der Schwangeren und Gebärenden – dargestellt als Mischwesen aus Nilpferd, Krokodil und Löwe.',
    src: ['de:Liste ägyptischer Götter'] },

  { key: 'k-ddr-bezirk', off: 'zu speziell (28.11.2026)', cat: 'geschichte', fam: 'k-ddr', kind: 'name', q: 'Nenne einen Bezirk der DDR (1952–1990)',
    a: `Berlin | Ost-Berlin | Berlin (Ost)
Dresden
Leipzig
Rostock
Magdeburg
Halle
Erfurt
Potsdam
Karl-Marx-Stadt | Chemnitz
Schwerin
Cottbus
Gera
Frankfurt (Oder) | Frankfurt an der Oder | Frankfurt
Neubrandenburg
Suhl`,
    oiam: 'Suhl', why: 'Der einwohnerärmste DDR-Bezirk im Thüringer Wald – bekannt für Jagdwaffen und die Simson-Mopeds.',
    src: ['de:Bezirk (DDR)'] },

  { key: 'k-flugzeug', cat: 'technik', fam: 'k-flugzeug', kind: 'name', q: 'Nenne ein Flugzeugmodell von Airbus oder Boeing',
    a: `Boeing 747 | 747 | Jumbo | Jumbo-Jet
Airbus A380 | A380
Airbus A320 | A320
Boeing 737 | 737
Boeing 787 | 787 | Dreamliner
Boeing 777 | 777 | Triple Seven
Airbus A350 | A350
Airbus A330 | A330
Airbus A321 | A321
Airbus A319 | A319
Boeing 767 | 767
Boeing 757 | 757
Boeing 727 | 727
Boeing 707 | 707
Airbus A340 | A340
Airbus A300 | A300
Airbus A310 | A310
Airbus A318 | A318
Airbus A220 | A220 | Bombardier CSeries
Boeing 717 | 717 | MD-95
Boeing 720 | 720`,
    oiam: 'Boeing 720', why: 'Etwas kürzere, schnellere Ableitung der 707 aus den 1960er-Jahren – es wurden nur rund 150 Stück gebaut.',
    src: ['de:Airbus', 'de:Boeing Commercial Airplanes', 'de:Boeing 720', 'de:Airbus-A320-Familie', 'de:Airbus A340', 'de:Airbus A310'] },

  { key: 'k-datenmenge', cat: 'technik', fam: 'einheit', kind: 'sache', q: 'Nenne eine Einheit für Datenmengen',
    a: `Byte
Bit
Kilobyte | KB
Megabyte | MB
Gigabyte | GB
Terabyte | TB
Petabyte | PB
Kilobit | kbit
Megabit | Mbit
Gigabit | Gbit
Exabyte | EB
Zettabyte | ZB
Yottabyte | YB
Kibibyte | KiB
Mebibyte | MiB
Gibibyte | GiB
Tebibyte | TiB
Terabit | Tbit
Pebibyte | PiB
Exbibyte | EiB
Zebibyte | ZiB
Yobibyte | YiB
Oktett
Ronnabyte
Quettabyte
Nibble | Halbbyte`,
    oiam: 'Nibble', why: 'Ein halbes Byte, also vier Bit – genau so viel, wie eine Hexadezimalziffer darstellt.',
    src: ['de:Byte', 'de:Bit', 'de:Nibble', 'de:Datenübertragungsrate'] },
];
