// One in a Million – kuratiertes Paket 01 (25 Fragen, Stand 28.11.2026). Format: siehe index.mjs.
export default [
  { key: 'k-bundesland', cat: 'geo', fam: 'k-bundesland', kind: 'name', q: 'Nenne ein deutsches Bundesland',
    a: `Bayern | Freistaat Bayern
Berlin
Hamburg | Freie und Hansestadt Hamburg
Nordrhein-Westfalen | NRW
Baden-Württemberg | BW
Niedersachsen
Hessen
Sachsen | Freistaat Sachsen
Bremen | Freie Hansestadt Bremen
Schleswig-Holstein
Brandenburg
Thüringen | Freistaat Thüringen
Rheinland-Pfalz
Mecklenburg-Vorpommern | MV | Meck-Pomm
Saarland
Sachsen-Anhalt`,
    oiam: 'Sachsen-Anhalt', why: 'Eines der fünf Länder, die 1990 hinzukamen, mit der Hauptstadt Magdeburg – beim Aufzählen wird es leicht vergessen.',
    src: ['de:Land (Deutschland)'] },

  { key: 'k-achttausender', cat: 'geo', fam: 'berg', kind: 'name', q: 'Nenne einen Berg, der höher als 8.000 Meter ist',
    a: `Mount Everest | Everest | Chomolungma | Sagarmatha | Qomolangma
K2 | Chogori
Nanga Parbat
Kangchendzönga | Kangchenjunga | Kanchenjunga | Kangchendzonga
Annapurna | Annapurna I
Lhotse
Makalu
Cho Oyu
Manaslu
Dhaulagiri | Dhaulagiri I
Broad Peak | Faichan Kangri
Gasherbrum I | Hidden Peak | Gasherbrum 1
Gasherbrum II | Gasherbrum 2
Shishapangma | Shisha Pangma | Xixabangma`,
    oiam: 'Shishapangma', why: 'Der niedrigste der 14 Achttausender (8.027 m) und der einzige, der vollständig in China (Tibet) liegt.',
    src: ['de:Achttausender'] },

  { key: 'k-pinguin', cat: 'natur', fam: 'k-pinguin', kind: 'sache', q: 'Nenne eine Pinguinart',
    a: `Kaiserpinguin
Königspinguin
Humboldtpinguin | Humboldt-Pinguin
Brillenpinguin | Afrikanischer Pinguin
Adeliepinguin | Adélie-Pinguin | Adelie-Pinguin
Eselspinguin
Zwergpinguin
Magellanpinguin | Magellan-Pinguin
Galápagos-Pinguin | Galapagospinguin
Südlicher Felsenpinguin | Felsenpinguin
Zügelpinguin | Kehlstreifpinguin
Goldschopfpinguin | Makkaronipinguin
Haubenpinguin
Gelbaugenpinguin | Gelbaugen-Pinguin
Nördlicher Felsenpinguin | Tristanpinguin
Dickschnabelpinguin | Fiordlandpinguin
Kronenpinguin
Snaresinselpinguin | Snares-Pinguin | Snares-Dickschnabelpinguin`,
    oiam: 'Gelbaugenpinguin', why: 'Lebt nur an den Küsten Neuseelands und gilt als eine der seltensten Pinguinarten – erkennbar am gelben Band um die Augen.',
    src: ['de:Pinguine'] },

  { key: 'k-wolke', off: 'zu speziell (28.11.2026)', cat: 'natur', fam: 'k-wolke', kind: 'sache', q: 'Nenne eine der zehn Wolkengattungen',
    a: `Cumulus | Haufenwolke | Quellwolke | Kumulus
Cumulonimbus | Gewitterwolke | Kumulonimbus | Ambosswolke
Stratus | Schichtwolke | Hochnebel
Cirrus | Federwolke | Zirrus
Nimbostratus | Regenwolke | Regenschichtwolke
Altocumulus | Schäfchenwolke | Altokumulus
Cirrostratus | Schleierwolke | Zirrostratus
Stratocumulus | Haufenschichtwolke | Stratokumulus
Altostratus | mittelhohe Schichtwolke
Cirrocumulus | feine Schäfchenwolke | Zirrokumulus`,
    oiam: 'Cirrocumulus', why: 'Hohe, feine „Schäfchenwolke“ aus Eiskristallen – eine der zehn Gattungen der internationalen Wolkenklassifikation.',
    src: ['de:Wolke'] },

  { key: 'k-weinbaugebiet', off: 'zu speziell (28.11.2026)', cat: 'essen', fam: 'wein', kind: 'name', q: 'Nenne eines der 13 deutschen Weinanbaugebiete',
    a: `Mosel | Mosel-Saar-Ruwer
Pfalz
Rheingau
Rheinhessen
Franken
Baden
Württemberg
Nahe
Ahr
Mittelrhein
Sachsen
Saale-Unstrut
Hessische Bergstraße | Bergstraße`,
    oiam: 'Hessische Bergstraße', why: 'Eines der kleinsten deutschen Anbaugebiete – an der Bergstraße zwischen Darmstadt und Heppenheim.',
    src: ['de:Weinbau in Deutschland'] },

  { key: 'k-getreide', cat: 'essen', fam: 'k-getreide', kind: 'sache', q: 'Nenne eine Getreideart',
    a: `Weizen
Roggen
Gerste
Hafer
Mais
Reis
Dinkel
Hirse
Buchweizen
Quinoa
Amaranth | Amarant
Hartweizen | Durum | Durumweizen
Triticale
Emmer
Einkorn
Sorghum | Mohrenhirse
Teff | Zwerghirse
Kamut | Khorasan-Weizen
Fonio`,
    oiam: 'Teff', why: 'Winzige Zwerghirse aus Äthiopien – aus ihrem Mehl wird das säuerliche Fladenbrot Injera gebacken.',
    src: ['de:Getreide', 'de:Pseudogetreide'] },

  { key: 'k-feiertag', cat: 'alltag', fam: 'k-feiertag', kind: 'sache', q: 'Nenne einen gesetzlichen Feiertag in Deutschland',
    a: `Erster Weihnachtstag | 1. Weihnachtstag | Weihnachten | Erster Weihnachtsfeiertag | 25. Dezember
Zweiter Weihnachtstag | 2. Weihnachtstag | Zweiter Weihnachtsfeiertag | 26. Dezember | Stephanstag
Neujahr | Neujahrstag | 1. Januar
Ostermontag
Karfreitag
Tag der Deutschen Einheit | 3. Oktober
Tag der Arbeit | 1. Mai | Maifeiertag
Christi Himmelfahrt | Himmelfahrt | Vatertag
Pfingstmontag
Ostersonntag | Ostern
Pfingstsonntag | Pfingsten
Fronleichnam
Allerheiligen
Reformationstag | 31. Oktober
Heilige Drei Könige | Dreikönigstag | Epiphanias | 6. Januar
Mariä Himmelfahrt | 15. August
Buß- und Bettag
Internationaler Frauentag | Frauentag | Weltfrauentag | 8. März
Weltkindertag | 20. September
Augsburger Hohes Friedensfest | Augsburger Friedensfest | Friedensfest`,
    oiam: 'Augsburger Hohes Friedensfest', why: 'Am 8. August nur im Stadtgebiet Augsburg gesetzlicher Feiertag – erinnert an den Westfälischen Frieden und die Gleichberechtigung der Konfessionen.',
    src: ['de:Gesetzliche Feiertage in Deutschland'] },

  { key: 'k-sternzeichen', cat: 'alltag', fam: 'k-tierkreis', kind: 'sache', q: 'Nenne ein Sternzeichen (Tierkreiszeichen)',
    a: `Löwe | Leo
Skorpion | Scorpio
Widder | Aries
Stier | Taurus
Zwillinge | Zwilling | Gemini
Fische | Pisces
Jungfrau | Virgo
Krebs | Cancer
Waage | Libra
Steinbock | Capricorn
Wassermann | Aquarius
Schütze | Sagittarius`,
    oiam: 'Schütze', why: 'Neuntes Tierkreiszeichen – für alle, die etwa zwischen dem 23. November und dem 21. Dezember Geburtstag haben.',
    src: ['de:Tierkreiszeichen'] },

  { key: 'k-planet', cat: 'wissen', fam: 'k-planet', kind: 'name', q: 'Nenne einen Planeten unseres Sonnensystems (Zwergplaneten wie Pluto zählen auch)',
    a: `Mars
Erde
Jupiter
Saturn
Venus
Merkur | Mercury
Neptun | Neptune
Uranus
Pluto
Ceres
Eris
Makemake
Haumea`,
    oiam: 'Haumea', why: 'Eiförmiger Zwergplanet jenseits von Neptun, seit 2008 offiziell anerkannt – er dreht sich in knapp vier Stunden einmal um sich selbst.',
    src: ['de:Planet', 'de:Zwergplanet'] },

  { key: 'k-element-symbol1', off: 'zu speziell (28.11.2026)', cat: 'wissen', fam: 'element', kind: 'kombi', q: 'Nenne ein chemisches Element, dessen Symbol nur ein einziger Buchstabe ist',
    a: `Sauerstoff | O | Oxygenium
Wasserstoff | H | Hydrogenium
Kohlenstoff | C | Carboneum
Stickstoff | N | Nitrogenium
Kalium | K
Schwefel | S | Sulfur
Uran | U | Uranium
Phosphor | P
Iod | I | Jod
Fluor | F
Bor | B
Wolfram | W
Vanadium | V | Vanadin
Yttrium | Y`,
    oiam: 'Yttrium', why: 'Symbol Y – benannt nach dem schwedischen Dorf Ytterby, nach dem gleich vier chemische Elemente heißen.',
    src: ['de:Liste der chemischen Elemente', 'de:Ytterby'] },

  { key: 'k-vitamin', cat: 'wissen', fam: 'k-biochemie', kind: 'sache', q: 'Nenne ein Vitamin (Buchstabe oder Name)',
    a: `Vitamin C | C | Ascorbinsäure
Vitamin D | D | Calciferol | Cholecalciferol | Vitamin D3
Vitamin A | A | Retinol
Vitamin B12 | B12 | Cobalamin | Cyanocobalamin
Vitamin E | E | Tocopherol
Vitamin K | K | Phyllochinon
Vitamin B1 | B1 | Thiamin
Vitamin B6 | B6 | Pyridoxin
Folsäure | Vitamin B9 | B9 | Folat
Vitamin B2 | B2 | Riboflavin
Biotin | Vitamin B7 | B7 | Vitamin H
Niacin | Vitamin B3 | B3 | Nicotinsäure
Pantothensäure | Vitamin B5 | B5`,
    oiam: 'Pantothensäure', why: 'Vitamin B5 – steckt in fast allen Lebensmitteln; der Name kommt vom griechischen „pantothen“ für „von überall her“.',
    src: ['de:Vitamin'] },

  { key: 'k-griechisch', cat: 'sprache', fam: 'k-alphabet', kind: 'sache', q: 'Nenne einen Buchstaben des griechischen Alphabets',
    a: `Alpha
Beta
Omega
Pi
Gamma
Delta
Sigma
Lambda
Epsilon
Theta
Phi
Psi
Tau
Rho
My | Mü | Mu
Kappa
Chi
Zeta
Omikron | Omicron
Eta
Iota | Jota
Xi | Ksi
Ypsilon | Upsilon
Ny | Nü | Nu`,
    oiam: 'Ny', why: 'Der 13. Buchstabe (Ν, ν), aus dem das lateinische N wurde – der Kleinbuchstabe sieht aus wie ein v.',
    src: ['de:Griechisches Alphabet'] },

  { key: 'k-nato-alphabet', cat: 'sprache', fam: 'k-alphabet', kind: 'sache', q: 'Nenne ein Wort aus dem Funkalphabet (Alfa, Bravo, Charlie …)',
    a: `Alfa | Alpha
Bravo
Charlie
Delta
Echo
Tango
Zulu
Foxtrot
Hotel
Romeo
Sierra
Oscar | Oskar
Golf
Kilo
Lima
Mike
Papa
Victor | Viktor
Yankee
Whiskey | Whisky
X-ray | Xray
November
India
Juliett | Juliet
Uniform
Quebec`,
    oiam: 'Quebec', why: 'Steht für den Buchstaben Q – benannt nach der kanadischen Provinz und Stadt Québec.',
    src: ['de:ICAO-Alphabet'] },

  { key: 'k-beatles-album', off: 'zu speziell (28.11.2026)', cat: 'kultur', fam: 'k-album', kind: 'name', q: 'Nenne ein Studioalbum der Beatles',
    a: `Abbey Road
Sgt. Pepper’s Lonely Hearts Club Band | Sgt. Pepper | Sgt Pepper | Sergeant Pepper | Sgt. Pepper's Lonely Hearts Club Band
Let It Be
The Beatles (White Album) | White Album | Weißes Album | The Beatles
Revolver
Help!
Rubber Soul
A Hard Day’s Night | A Hard Day's Night
Yellow Submarine
Magical Mystery Tour
Please Please Me
Beatles for Sale
With the Beatles`,
    oiam: 'With the Beatles', why: 'Das zweite Album (1963) – es erschien in Großbritannien am 22. November, dem Tag, an dem John F. Kennedy erschossen wurde.',
    src: ['de:The Beatles/Diskografie'] },

  { key: 'k-pixar', cat: 'kultur', fam: 'k-animation', kind: 'name', q: 'Nenne einen Pixar-Film',
    a: `Toy Story
Findet Nemo | Finding Nemo
Die Monster AG | Monster AG | Monsters, Inc.
Cars
Oben | Up
Ratatouille
Die Unglaublichen | The Incredibles | Die Unglaublichen – The Incredibles
Alles steht Kopf | Inside Out
WALL·E | Wall-E | Wall E
Coco | Coco – Lebendiger als das Leben
Toy Story 2
Toy Story 3
Toy Story 4
Findet Dorie | Finding Dory
Merida – Legende der Highlands | Merida | Brave
Die Monster Uni | Monster Uni | Monsters University
Cars 2
Cars 3 | Cars 3: Evolution
Die Unglaublichen 2 | Incredibles 2
Soul
Luca
Alles steht Kopf 2 | Inside Out 2
Das große Krabbeln | A Bug’s Life | A Bug's Life
Onward: Keine halben Sachen | Onward
Rot | Turning Red
Lightyear
Elemental
Elio
Arlo & Spot | Arlo und Spot | The Good Dinosaur`,
    oiam: 'Arlo & Spot', why: 'Pixar-Film von 2015 über einen jungen Dinosaurier und einen Menschenjungen – in einer Welt, in der der Asteroid die Erde verfehlt hat.',
    src: ['de:Pixar', 'en:List of Pixar films'] },

  { key: 'k-star-wars', cat: 'kultur', fam: 'k-filmreihe', kind: 'name', q: 'Nenne einen Star-Wars-Kinofilm',
    a: `Krieg der Sterne | Eine neue Hoffnung | Episode IV | Episode 4 | A New Hope | Star Wars
Das Imperium schlägt zurück | Episode V | Episode 5 | The Empire Strikes Back
Die Rückkehr der Jedi-Ritter | Die Rückkehr der Jediritter | Episode VI | Episode 6 | Return of the Jedi
Die dunkle Bedrohung | Episode I | Episode 1 | The Phantom Menace
Das Erwachen der Macht | Episode VII | Episode 7 | The Force Awakens
Die Rache der Sith | Episode III | Episode 3 | Revenge of the Sith
Angriff der Klonkrieger | Episode II | Episode 2 | Attack of the Clones
Die letzten Jedi | Episode VIII | Episode 8 | The Last Jedi
Der Aufstieg Skywalkers | Episode IX | Episode 9 | The Rise of Skywalker
Rogue One | Rogue One: A Star Wars Story
Solo | Solo: A Star Wars Story
The Clone Wars | Star Wars: The Clone Wars`,
    oiam: 'The Clone Wars', why: 'Animierter Kinofilm von 2008, mit dem die gleichnamige Serie startete – er führte Anakins Padawan Ahsoka Tano ein.',
    src: ['de:Star Wars'] },

  { key: 'k-pokemon-typ', cat: 'kultur', fam: 'k-pokemon', kind: 'sache', q: 'Nenne einen Pokémon-Typ',
    a: `Feuer | Fire
Wasser | Water
Pflanze | Grass
Elektro | Electric
Normal
Psycho | Psychic
Drache | Dragon
Geist | Ghost
Gift | Poison
Kampf | Fighting
Eis | Ice
Flug | Flying
Boden | Ground
Gestein | Rock
Käfer | Bug
Fee | Fairy
Stahl | Steel
Unlicht | Dark`,
    oiam: 'Unlicht', why: 'Der deutsche Name des „Dark“-Typs – kam mit der zweiten Generation (Gold/Silber) ins Spiel, zusammen mit dem Typ Stahl.',
    src: ['https://www.pokewiki.de/Typen', 'en:Gameplay of Pokémon'] },

  { key: 'k-wm-gastgeber', cat: 'sport', fam: 'k-gastgeber', kind: 'name', q: 'Nenne ein Land, in dem schon eine Fußball-WM der Männer stattfand',
    a: `Deutschland | BRD | Westdeutschland
Brasilien
Katar | Qatar
Russland
Südafrika
Frankreich
Italien
USA | Vereinigte Staaten
Mexiko
Spanien
Argentinien
England
Japan
Südkorea | Korea
Kanada
Uruguay
Schweiz
Schweden
Chile`,
    oiam: 'Chile', why: 'Richtete die WM 1962 aus – nur zwei Jahre nach dem schweren Erdbeben von Valdivia.',
    src: ['de:Fußball-Weltmeisterschaft'] },

  { key: 'k-zehnkampf', off: 'zu speziell (28.11.2026)', cat: 'sport', fam: 'k-leichtathletik', kind: 'sache', q: 'Nenne eine Disziplin des Zehnkampfs',
    a: `100-Meter-Lauf | 100 m | 100 Meter | 100-m-Lauf
Weitsprung
Kugelstoßen | Kugel
Hochsprung
Speerwurf | Speer
1500-Meter-Lauf | 1500 m | 1500 Meter | 1.500 m | 1500-m-Lauf
Stabhochsprung
Diskuswurf | Diskus
110-Meter-Hürdenlauf | 110 m Hürden | Hürdenlauf | 110 Meter Hürden | 110-m-Hürden
400-Meter-Lauf | 400 m | 400 Meter | 400-m-Lauf`,
    oiam: '400-Meter-Lauf', why: 'Schließt den ersten Wettkampftag ab – nach Sprint, Weitsprung, Kugel und Hochsprung noch eine volle Stadionrunde.',
    src: ['de:Zehnkampf'] },

  { key: 'k-nba', cat: 'sport', fam: 'k-us-sport', kind: 'name', q: 'Nenne ein Basketball-Team aus der NBA',
    a: `Los Angeles Lakers | Lakers | LA Lakers
Chicago Bulls | Bulls
Boston Celtics | Celtics
Golden State Warriors | Warriors
Miami Heat | Heat
New York Knicks | Knicks
Dallas Mavericks | Mavericks | Mavs
Brooklyn Nets | Nets
San Antonio Spurs | Spurs
Houston Rockets | Rockets
Philadelphia 76ers | 76ers | Sixers
Toronto Raptors | Raptors
Cleveland Cavaliers | Cavaliers | Cavs
Milwaukee Bucks | Bucks
Denver Nuggets | Nuggets
Phoenix Suns | Suns
Los Angeles Clippers | Clippers | LA Clippers
Oklahoma City Thunder | Thunder | OKC
Orlando Magic | Magic
Atlanta Hawks | Hawks
Detroit Pistons | Pistons
Utah Jazz | Jazz
Portland Trail Blazers | Trail Blazers | Blazers
Indiana Pacers | Pacers
Washington Wizards | Wizards
Minnesota Timberwolves | Timberwolves | Wolves
Sacramento Kings | Kings
New Orleans Pelicans | Pelicans
Charlotte Hornets | Hornets
Memphis Grizzlies | Grizzlies`,
    oiam: 'Memphis Grizzlies', why: 'Zogen 2001 aus Vancouver nach Memphis – das einzige NBA-Team aus Tennessee.',
    src: ['de:National Basketball Association'] },

  { key: 'k-apostel', cat: 'geschichte', fam: 'k-bibel', kind: 'name', q: 'Nenne einen der zwölf Apostel Jesu',
    a: `Petrus | Simon Petrus
Judas Iskariot | Judas | Judas Ischariot
Johannes
Matthäus | Levi
Thomas | ungläubiger Thomas
Andreas
Jakobus der Ältere | Jakobus | Jakobus Zebedäus
Philippus
Bartholomäus | Nathanael
Jakobus der Jüngere | Jakobus Alphäus
Thaddäus | Judas Thaddäus | Lebbäus
Simon Zelotes | Simon der Zelot | Simon Kananäus | Simon
Matthias`,
    oiam: 'Matthias', why: 'Wurde nach dem Tod von Judas Iskariot per Los nachgewählt, damit es wieder zwölf Apostel waren (Apostelgeschichte 1).',
    src: ['de:Apostel'] },

  { key: 'k-mondbetreter', off: 'zu speziell (28.11.2026)', cat: 'geschichte', fam: 'raumfahrt', kind: 'name', q: 'Nenne einen der zwölf Menschen, die den Mond betreten haben',
    a: `Neil Armstrong | Armstrong
Buzz Aldrin | Aldrin | Edwin Aldrin
Alan Shepard | Shepard
Pete Conrad | Conrad | Charles Conrad
Eugene Cernan | Cernan | Gene Cernan
Alan Bean | Bean
Edgar Mitchell | Mitchell
David Scott | Scott | Dave Scott
James Irwin | Irwin | Jim Irwin
John Young | Young
Charles Duke | Duke | Charlie Duke
Harrison Schmitt | Schmitt | Jack Schmitt`,
    oiam: 'Harrison Schmitt', why: 'Geologe auf Apollo 17 (1972) – der einzige ausgebildete Wissenschaftler unter den zwölf Menschen auf dem Mond.',
    src: ['de:Apollo-Programm', 'en:List of Apollo astronauts'] },

  { key: 'k-macos', off: 'zu speziell (28.11.2026)', cat: 'technik', fam: 'os', kind: 'name', q: 'Nenne einen Versionsnamen von Mac OS X bzw. macOS',
    a: `Catalina
Big Sur
Mojave
High Sierra
Sierra
El Capitan
Yosemite
Mavericks
Snow Leopard
Leopard
Lion
Mountain Lion
Tiger
Monterey
Ventura
Sonoma
Sequoia
Tahoe
Panther
Jaguar
Puma
Cheetah`,
    oiam: 'Cheetah', why: 'Mac OS X 10.0 von 2001 – der allererste Großkatzen-Name der Reihe.',
    src: ['de:macOS'] },

  { key: 'k-windows', cat: 'technik', fam: 'os', kind: 'name', q: 'Nenne eine Windows-Version',
    a: `Windows 10 | Win 10 | 10
Windows 11 | Win 11 | 11
Windows 7 | Win 7 | 7
Windows XP | XP
Windows 95 | Win 95 | 95
Windows 98 | Win 98 | 98
Windows Vista | Vista
Windows 8 | Win 8 | 8
Windows 8.1
Windows ME | Windows Millennium Edition | Millennium Edition
Windows 2000
Windows 3.1
Windows NT
Windows 3.0
Windows 1 | Windows 1.01
Windows 2.0`,
    oiam: 'Windows 2.0', why: 'Erschien 1987 – erstmals konnten sich Fenster überlappen, statt nur nebeneinander zu liegen.',
    src: ['de:Microsoft Windows', 'de:Microsoft Windows 8'] },

  { key: 'k-nintendo', cat: 'technik', fam: 'k-konsole', kind: 'name', q: 'Nenne eine Spielkonsole von Nintendo',
    a: `Nintendo Switch | Switch
Game Boy | Gameboy
Wii
Nintendo 64 | N64
Super Nintendo | SNES | Super NES | Super Nintendo Entertainment System | Super Famicom
NES | Nintendo Entertainment System | Famicom
Nintendo DS | DS
GameCube | Nintendo GameCube
Nintendo 3DS | 3DS
Game Boy Advance | GBA
Game Boy Color | GBC
Wii U
Nintendo Switch 2 | Switch 2
Nintendo DS Lite | DS Lite
Nintendo DSi | DSi
Nintendo 2DS | 2DS
Nintendo Switch Lite | Switch Lite
New Nintendo 3DS | New 3DS
Game & Watch | Game and Watch
Virtual Boy
Color TV-Game
Pokémon Mini`,
    oiam: 'Virtual Boy', why: '3D-Konsole von 1995 mit rot leuchtender Brillen-Optik – wurde nach nur rund einem Jahr wieder eingestellt.',
    src: ['de:Nintendo'] },
];
