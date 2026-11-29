// One in a Million – kuratiertes Paket 08 (25 Fragen, Stand 28.11.2026). Format: siehe index.mjs.
export default [
  { key: 'k-land-westafrika', cat: 'geo', fam: 'land', kind: 'name', q: 'Nenne ein Land in Westafrika',
    a: `Nigeria
Ghana
Senegal
Elfenbeinküste | Côte d’Ivoire | Cote d'Ivoire
Mali
Burkina Faso
Niger
Guinea
Sierra Leone
Liberia
Togo
Benin
Gambia
Mauretanien
Kap Verde | Cabo Verde
Guinea-Bissau`,
    oiam: 'Guinea-Bissau', why: 'Ehemalige portugiesische Kolonie mit dem Bijagós-Archipel vor der Küste – nicht zu verwechseln mit dem Nachbarn Guinea.',
    src: ['de:Westafrika'], kw: ['westafrika', 'afrika'] },

  { key: 'k-mittelmeer', cat: 'geo', fam: 'k-nachbar', kind: 'name', q: 'Nenne ein Land, das am Mittelmeer liegt',
    a: `Italien
Spanien
Griechenland
Frankreich
Türkei
Kroatien
Ägypten
Tunesien
Marokko
Zypern
Malta
Israel
Libanon
Algerien
Libyen
Syrien
Albanien
Montenegro
Slowenien
Monaco
Palästina | Gazastreifen
Bosnien und Herzegowina | Bosnien`,
    oiam: 'Bosnien und Herzegowina', why: 'Hat nur rund 20 Kilometer Mittelmeerküste – rund um den kleinen Badeort Neum.',
    src: ['de:Mittelmeer', 'de:Neum'] },

  { key: 'k-ein-nachbar', off: 'zu speziell (28.11.2026)', cat: 'geo', fam: 'k-nachbar', kind: 'name', q: 'Nenne einen Staat, der an genau ein anderes Land grenzt (Landgrenze)',
    a: `Portugal
Dänemark | Denmark
Kanada | Canada
Irland | Ireland
Südkorea | South Korea
Monaco
San Marino
Vatikanstadt | Vatikan | Vatican City
Haiti
Dominikanische Republik | Dominican Republic
Lesotho
Gambia
Brunei
Osttimor | Timor-Leste
Papua-Neuguinea | Papua New Guinea
Katar | Qatar`,
    oiam: 'Katar', why: 'Grenzt nur an Saudi-Arabien – sonst ist die Halbinsel ganz vom Persischen Golf umgeben.',
    src: ['en:List of countries and territories by number of land borders'] },

  { key: 'k-mittelgebirge', cat: 'geo', fam: 'gebirge', kind: 'name', q: 'Nenne ein deutsches Mittelgebirge',
    a: `Harz
Schwarzwald
Erzgebirge
Thüringer Wald
Eifel
Taunus
Sauerland
Rhön
Bayerischer Wald
Spessart
Odenwald
Schwäbische Alb
Fichtelgebirge
Hunsrück
Westerwald
Vogelsberg
Teutoburger Wald
Pfälzerwald
Fränkische Alb | Fränkischer Jura
Elbsandsteingebirge
Zittauer Gebirge
Oberpfälzer Wald
Frankenwald
Rothaargebirge
Weserbergland
Solling
Deister
Kyffhäuser
Siebengebirge
Habichtswald
Kaufunger Wald
Steigerwald
Haßberge
Kellerwald
Elm
Knüll`,
    oiam: 'Knüll', why: 'Kleines Mittelgebirge in Nordhessen zwischen Schwalm und Fulda – sein höchster Gipfel ist der Eisenberg mit rund 635 Metern.',
    src: ['de:Liste der Gebirge und Höhenzüge in Deutschland'], kw: ['gebirge', 'höhenzug', 'bergland'] },

  { key: 'k-nationalpark-de', cat: 'geo', fam: 'k-nationalpark', kind: 'name', q: 'Nenne einen Nationalpark in Deutschland',
    a: `Bayerischer Wald
Berchtesgaden
Harz
Sächsische Schweiz
Schwarzwald
Eifel
Müritz | Müritz-Nationalpark
Jasmund
Schleswig-Holsteinisches Wattenmeer | Wattenmeer
Niedersächsisches Wattenmeer
Hainich
Kellerwald-Edersee
Unteres Odertal
Vorpommersche Boddenlandschaft
Hunsrück-Hochwald
Hamburgisches Wattenmeer`,
    oiam: 'Hamburgisches Wattenmeer', why: 'Liegt gut 100 Kilometer vom Hamburger Rathaus entfernt in der Elbmündung – samt der Insel Neuwerk.',
    src: ['de:Liste der Nationalparks in Deutschland'] },

  { key: 'k-monarchie-eu', cat: 'geo', fam: 'land', kind: 'name', q: 'Nenne ein Land in Europa mit König, Königin oder Fürst',
    a: `Vereinigtes Königreich | Großbritannien | UK | England
Spanien
Schweden
Norwegen
Dänemark
Niederlande | Holland
Belgien
Monaco
Liechtenstein
Luxemburg
Vatikanstadt | Vatikan
Andorra`,
    oiam: 'Andorra', why: 'Hat gleich zwei Staatsoberhäupter als Kofürsten: den Bischof von Urgell und den französischen Präsidenten.',
    src: ['de:Monarchie', 'en:Monarchies in Europe'] },

  { key: 'k-us-grenze-kanada', off: 'zu speziell (28.11.2026)', cat: 'geo', fam: 'us-staat', kind: 'name', q: 'Nenne einen US-Bundesstaat, der an Kanada grenzt (auch über Seen)',
    a: `Alaska
Washington
New York
Michigan
Montana
Minnesota
Maine
Vermont
North Dakota | Nord-Dakota
Idaho
New Hampshire
Ohio
Pennsylvania`,
    oiam: 'Pennsylvania', why: 'Berührt Kanada nur über den Eriesee – eine reine Wassergrenze mitten im See.',
    src: ['en:Canada–United States border'] },

  { key: 'k-meerenge', cat: 'geo', fam: 'meer', kind: 'name', q: 'Nenne eine Meerenge',
    a: `Straße von Gibraltar | Gibraltar
Bosporus
Ärmelkanal | Straße von Dover
Beringstraße
Straße von Hormus | Hormus
Dardanellen
Straße von Malakka | Malakkastraße
Magellanstraße
Öresund
Straße von Messina
Fehmarnbelt
Großer Belt
Kleiner Belt
Skagerrak
Kattegat
Drakestraße | Drake-Passage
Taiwanstraße | Formosastraße
Koreastraße
Straße von Kertsch | Kertschstraße
Straße von Bonifacio
Straße von Otranto
Davisstraße
Hudsonstraße
Floridastraße
Cookstraße
Bass-Straße
Palkstraße
Sundastraße
Straße von Mosambik | Kanal von Mosambik
Tsugaru-Straße
Bab al-Mandab`,
    oiam: 'Bab al-Mandab', why: 'Meerenge zwischen Jemen und Dschibuti – das „Tor der Tränen“ verbindet das Rote Meer mit dem Golf von Aden.',
    src: ['de:Meerenge'], kw: ['meerenge', 'straße', 'meer'] },

  { key: 'k-hauptstadt-karibik', off: 'zu speziell (28.11.2026)', cat: 'geo', fam: 'hauptstadt-amerika', kind: 'name', q: 'Nenne die Hauptstadt eines karibischen Inselstaats',
    a: `Havanna | La Habana
Kingston
Santo Domingo
Port-au-Prince
Nassau
Bridgetown
Port of Spain
Castries
St. George’s | St. George's
St. John’s | St. John's | Saint John's
Roseau
Kingstown
Basseterre`,
    oiam: 'Basseterre', why: 'Hauptstadt von St. Kitts und Nevis – der französische Name bedeutet „niedriges Land“.',
    src: ['de:Liste der Hauptstädte der Erde'] },

  { key: 'k-nadelbaum', cat: 'natur', fam: 'baum', kind: 'sache', q: 'Nenne einen Nadelbaum (Gattung oder Art)',
    a: `Fichte | Rotfichte
Tanne | Weißtanne
Kiefer | Waldkiefer | Föhre
Lärche | Europäische Lärche
Eibe
Douglasie
Zeder
Zypresse
Wacholder
Mammutbaum | Riesenmammutbaum
Thuja | Lebensbaum
Nordmanntanne
Blaufichte | Stechfichte
Zirbelkiefer | Zirbe | Arve
Latschenkiefer | Latsche | Bergkiefer
Schwarzkiefer
Pinie
Hemlocktanne | Hemlock
Araukarie | Andentanne | Chilenische Araukarie
Küstenmammutbaum
Urweltmammutbaum | Metasequoia
Sumpfzypresse
Scheinzypresse
Serbische Fichte | Omorika
Weymouthkiefer | Strobe
Sicheltanne | Japanische Zeder
Wollemie | Wollemi-Kiefer`,
    oiam: 'Wollemie', why: 'Erst 1994 in einer Schlucht bei Sydney entdeckt – ein „lebendes Fossil“ aus der Zeit der Dinosaurier.',
    src: ['de:Koniferen'], kw: ['konifer', 'nadelbaum', 'nadelholz', 'kiefern', 'zypressen', 'nadeln'] },

  { key: 'k-rinderrasse', off: 'zu speziell (28.11.2026)', cat: 'natur', fam: 'k-nutztier', kind: 'sache', q: 'Nenne eine Rinderrasse',
    a: `Holstein-Friesian | Holstein | Schwarzbunte
Fleckvieh | Simmentaler
Braunvieh
Angus | Aberdeen Angus
Highland Cattle | Schottisches Hochlandrind | Highland
Hereford
Charolais
Limousin
Galloway
Jersey
Wagyu
Texas Longhorn | Longhorn
Watussi | Ankole-Watusi
Zebu
Rotbunte | Rotbunt
Pinzgauer
Murnau-Werdenfelser
Hinterwälder
Vorderwälder
Gelbvieh | Frankenvieh
Angler
Glanrind
Grauvieh | Tiroler Grauvieh
Dexter
Shorthorn
Guernsey
Aubrac
Salers
Blonde d’Aquitaine | Blonde d'Aquitaine
Weißblaue Belgier | Belgisches Blau
Chianina
Piemonteser
Ungarisches Steppenrind | Steppenrind
Brahman
Rotes Höhenvieh
Limpurger`,
    oiam: 'Limpurger', why: 'Die älteste noch gezüchtete Rinderrasse Württembergs – mit gelbem Fell und heute stark gefährdet.',
    src: ['de:Hausrind', 'de:Liste domestizierter Rinder'], kw: ['rind', 'rasse'] },

  { key: 'k-raubtier-de', cat: 'natur', fam: 'saeugetier', kind: 'sache', q: 'Nenne ein Raubtier, das in Deutschland wild lebt',
    a: `Fuchs | Rotfuchs
Wolf
Luchs | Eurasischer Luchs
Wildkatze | Europäische Wildkatze
Dachs
Waschbär
Fischotter | Otter
Steinmarder | Marder
Baummarder | Edelmarder
Iltis
Hermelin | Großes Wiesel
Mauswiesel | Wiesel
Marderhund
Seehund
Kegelrobbe
Mink | Amerikanischer Nerz
Goldschakal | Schakal`,
    oiam: 'Goldschakal', why: 'Wandert aus Südosteuropa ein – 1997 wurde er erstmals in Deutschland nachgewiesen, inzwischen auch mit Nachwuchs.',
    src: ['de:Liste der Säugetiere Deutschlands'], kw: ['raubtier', 'carnivora', 'marder'] },

  { key: 'k-meeresstroemung', off: 'zu speziell (28.11.2026)', cat: 'natur', fam: 'meer', kind: 'name', q: 'Nenne eine Meeresströmung',
    a: `Golfstrom
Humboldtstrom | Perustrom
Nordatlantikstrom
Kuroshio
Labradorstrom
Benguelastrom
Kanarenstrom
Kalifornienstrom
Antarktischer Zirkumpolarstrom | Zirkumpolarstrom
Agulhasstrom
Brasilstrom
Ostaustralstrom
Oyashio
Somalistrom
Falklandstrom
Westaustralstrom
Nordäquatorialstrom
Südäquatorialstrom
Alaskastrom
Ostgrönlandstrom
Norwegischer Strom | Norwegenstrom
Floridastrom
Guineastrom
Mosambikstrom
Leeuwin-Strom | Leeuwinstrom | Leeuwin Current`,
    oiam: 'Leeuwin-Strom', why: 'Warme Strömung, die ungewöhnlicherweise nach Süden entlang der Küste Westaustraliens fließt.',
    src: ['de:Meeresströmung', 'en:Leeuwin Current'], kw: ['strömung', 'meeresströmung', 'strom'] },

  { key: 'k-sushi', cat: 'essen', fam: 'k-sushi', kind: 'sache', q: 'Nenne eine Form oder Art von Sushi',
    a: `Maki | Makizushi
Nigiri | Nigirizushi
Uramaki | Inside-Out
California Roll
Temaki | Handrolle
Hosomaki
Futomaki
Gunkan | Gunkanmaki
Inari | Inarizushi
Chirashi | Chirashizushi
Oshizushi | Oshi
Temarizushi | Temari
Kakinoha-zushi | Kakinohazushi
Narezushi`,
    oiam: 'Narezushi', why: 'Die Urform des Sushi: Fisch wurde monatelang mit Reis fermentiert – den Reis warf man früher weg.',
    src: ['de:Sushi', 'en:Sushi'], kw: ['sushi'] },

  { key: 'k-beere', cat: 'essen', fam: 'obst', kind: 'sache', q: 'Nenne eine essbare Beere (Beerenobst)',
    a: `Erdbeere
Himbeere
Heidelbeere | Blaubeere
Brombeere
Johannisbeere | Rote Johannisbeere | Schwarze Johannisbeere
Stachelbeere
Preiselbeere
Cranberry | Moosbeere
Holunderbeere | Holunder
Aroniabeere | Aronia | Apfelbeere
Gojibeere | Goji
Sanddorn
Maulbeere
Jostabeere
Physalis | Andenbeere | Kapstachelbeere
Acai | Açaí
Boysenbeere
Loganbeere
Taybeere
Felsenbirne
Vogelbeere | Eberesche
Berberitze | Sauerdorn
Kratzbeere
Moltebeere`,
    oiam: 'Moltebeere', why: 'Bernsteinfarbene Beere aus nordischen Mooren – in Skandinavien eine teure Delikatesse.',
    src: ['de:Beerenobst'], kw: ['beere', 'frucht'] },

  { key: 'k-meeresfruechte', cat: 'essen', fam: 'k-meeresfrucht', kind: 'sache', q: 'Nenne eine Meeresfrucht (Krebstier, Muschel, Schnecke, Tintenfisch …)',
    a: `Garnele | Shrimp | Gamba | Gambas
Hummer
Miesmuschel
Auster
Kalmar | Calamari | Tintenfisch
Oktopus | Krake | Pulpo
Jakobsmuschel
Languste
Kaisergranat | Scampi | Langustine
Nordseekrabbe | Krabbe | Granat
Taschenkrebs
Königskrabbe | Kingcrab
Flusskrebs
Venusmuschel | Vongole
Herzmuschel
Sepia | Sepie
Seeigel
Seegurke
Wellhornschnecke
Abalone | Seeohr
Schwertmuschel | Scheidenmuschel
Schneekrabbe
Bärenkrebs
Entenmuschel | Percebes`,
    oiam: 'Entenmuschel', why: 'Ein an Felsen festgewachsener Krebs, der wie ein Fingernagel aussieht – in Spanien und Portugal als „Percebes“ teuer gehandelt.',
    src: ['de:Meeresfrüchte'], kw: ['muschel', 'krebs', 'meeresfrucht', 'weichtier', 'schnecke', 'tintenfisch', 'stachelhäuter', 'garnele', 'krabbe'] },

  { key: 'k-gewuerzmischung', cat: 'essen', fam: 'gewuerz', kind: 'name', q: 'Nenne eine Gewürzmischung',
    a: `Curry | Currypulver
Garam Masala
Kräuter der Provence | Herbes de Provence
Lebkuchengewürz
Ras el-Hanout | Ras el Hanout
Fünf-Gewürze-Pulver | Five Spice
Za’atar | Zaatar | Za'atar
Chilipulver
Cajun-Gewürz | Cajun
Tandoori Masala | Tandoori
Spekulatiusgewürz
Glühweingewürz
Bouquet garni
Fines herbes
Baharat
Berbere
Chaat Masala
Dukkah
Shichimi Togarashi | Shichimi
Quatre épices
Pumpkin Spice | Pumpkin Pie Spice
Jerk-Gewürz | Jerk
Advieh
Colombo
Old Bay
Panch Phoron`,
    oiam: 'Panch Phoron', why: 'Bengalische Mischung aus fünf ganzen Samen: Bockshornklee, Schwarzkümmel, Kreuzkümmel, Senf und Fenchel.',
    src: ['de:Gewürzmischung', 'de:Spekulatius', 'en:Pumpkin pie spice'], kw: ['gewürz', 'mischung'] },

  { key: 'k-pokemon-gen1', cat: 'kultur', fam: 'k-pokemon', kind: 'name', q: 'Nenne ein Pokémon der ersten Generation (die ersten 151)',
    a: `Pikachu
Glurak | Charizard
Bisasam | Bulbasaur
Schiggy | Squirtle
Glumanda | Charmander
Evoli | Eevee
Mewtu | Mewtwo
Mew
Relaxo | Snorlax
Garados | Gyarados
Karpador | Magikarp
Pummeluff | Jigglypuff
Gengar
Turtok | Blastoise
Bisaflor | Venusaur
Raichu
Enton | Psyduck
Mauzi | Meowth
Lapras
Taubsi | Pidgey
Rattfratz | Rattata
Zubat
Onix
Dragoran | Dragonite
Arktos | Articuno
Zapdos
Lavados | Moltres
Ditto
Abra
Kadabra
Simsala | Alakazam
Machollo | Machop
Machomei | Machamp
Kleinstein | Geodude
Geowaz | Golem
Bisaknosp | Ivysaur
Glutexo | Charmeleon
Schillok | Wartortle
Raupy | Caterpie
Safcon | Metapod
Smettbo | Butterfree
Hornliu | Weedle
Kokuna | Kakuna
Bibor | Beedrill
Tauboga | Pidgeotto
Tauboss | Pidgeot
Rattikarl | Raticate
Habitak | Spearow
Ibitak | Fearow
Rettan | Ekans
Arbok
Sandan | Sandshrew
Sandamer | Sandslash
Nidoran weiblich | Nidoran♀ | Nidoran
Nidorina
Nidoqueen
Nidoran männlich | Nidoran-Männchen
Nidorino
Nidoking
Piepi | Clefairy
Pixi | Clefable
Vulpix
Vulnona | Ninetales
Knuddeluff | Wigglytuff
Golbat
Myrapla | Oddish
Duflor | Gloom
Giflor | Vileplume
Paras
Parasek | Parasect
Bluzuk | Venonat
Omot | Venomoth
Digda | Diglett
Digdri | Dugtrio
Snobilikat | Persian
Entoron | Golduck
Menki | Mankey
Rasaff | Primeape
Fukano | Growlithe
Arkani | Arcanine
Quapsel | Poliwag
Quaputzi | Poliwhirl
Quappo | Poliwrath
Maschock | Machoke
Knofensa | Bellsprout
Ultrigaria | Weepinbell
Sarzenia | Victreebel
Tentacha | Tentacool
Tentoxa | Tentacruel
Georok | Graveler
Ponita | Ponyta
Gallopa | Rapidash
Flegmon | Slowpoke
Lahmus | Slowbro
Magnetilo | Magnemite
Magneton
Dodu | Doduo
Dodri | Dodrio
Jurob | Seel
Jugong | Dewgong
Sleima | Grimer
Sleimok | Muk
Muschas | Shellder
Austos | Cloyster
Nebulak | Gastly
Alpollo | Haunter
Traumato | Drowzee
Hypno
Krabby
Kingler
Voltobal | Voltorb
Lektrobal | Electrode
Owei | Exeggcute
Kokowei | Exeggutor
Tragosso | Cubone
Knogga | Marowak
Kicklee | Hitmonlee
Nockchan | Hitmonchan
Schlurp | Lickitung
Smogon | Koffing
Smogmog | Weezing
Rihorn | Rhyhorn
Rizeros | Rhydon
Chaneira | Chansey
Tangela
Kangama | Kangaskhan
Seeper | Horsea
Seemon | Seadra
Goldini | Goldeen
Golking | Seaking
Sterndu | Staryu
Starmie
Pantimos | Mr. Mime
Sichlor | Scyther
Rossana | Jynx
Elektek | Electabuzz
Magmar
Pinsir
Tauros
Aquana | Vaporeon
Blitza | Jolteon
Flamara | Flareon
Porygon
Amonitas | Omanyte
Amoroso | Omastar
Kabuto
Kabutops
Aerodactyl
Dratini
Dragonir | Dragonair
Porenta | Farfetch’d | Farfetch'd`,
    oiam: 'Porenta', why: 'Die Wildente mit der Lauchstange (im Original „Farfetch’d“) – Nummer 83 im Pokédex.',
    src: ['en:List of generation I Pokémon', 'https://www.pokewiki.de/Liste_der_Pok%C3%A9mon_nach_National-Dex'] },

  { key: 'k-brecht', off: 'zu speziell (28.11.2026)', cat: 'kultur', fam: 'k-drama', kind: 'name', q: 'Nenne ein Theaterstück von Bertolt Brecht',
    a: `Die Dreigroschenoper | Dreigroschenoper
Mutter Courage und ihre Kinder | Mutter Courage
Leben des Galilei | Das Leben des Galilei
Der gute Mensch von Sezuan | Der gute Mensch von Sezuan
Der kaukasische Kreidekreis | Kaukasischer Kreidekreis
Herr Puntila und sein Knecht Matti | Puntila
Der aufhaltsame Aufstieg des Arturo Ui | Arturo Ui
Baal
Trommeln in der Nacht
Aufstieg und Fall der Stadt Mahagonny | Mahagonny
Die heilige Johanna der Schlachthöfe | Heilige Johanna der Schlachthöfe
Furcht und Elend des Dritten Reiches
Mann ist Mann
Im Dickicht der Städte
Die Maßnahme
Der Jasager und der Neinsager | Der Jasager
Die Ausnahme und die Regel
Die Mutter
Die Rundköpfe und die Spitzköpfe
Die Gewehre der Frau Carrar
Schweyk im Zweiten Weltkrieg | Schweyk
Die Gesichte der Simone Machard
Die Tage der Commune
Turandot oder Der Kongreß der Weißwäscher | Turandot oder Der Kongress der Weißwäscher
Das Verhör des Lukullus | Die Verurteilung des Lukullus
Die Kleinbürgerhochzeit`,
    oiam: 'Die Kleinbürgerhochzeit', why: 'Frühe Einakter-Komödie von 1919: Bei einer Hochzeitsfeier brechen nach und nach die selbstgebauten Möbel zusammen.',
    src: ['de:Bertolt Brecht'], kw: ['brecht'] },

  { key: 'k-blechblas', cat: 'kultur', fam: 'instrument', kind: 'sache', q: 'Nenne ein Blechblasinstrument',
    a: `Trompete
Posaune
Tuba
Horn | Waldhorn
Flügelhorn
Tenorhorn
Euphonium
Bariton
Kornett
Sousaphon
Alphorn
Helikon
Jagdhorn
Posthorn
Fanfare | Fanfarentrompete
Piccolotrompete
Basstrompete
Kontrabasstuba
Wagnertuba
Signalhorn
Cimbasso
Mellophon
Zink
Serpent
Ophikleide`,
    oiam: 'Ophikleide', why: 'Klappeninstrument des 19. Jahrhunderts, ein Vorgänger der Tuba – Berlioz setzte es in seiner „Symphonie fantastique“ ein.',
    src: ['de:Blechblasinstrument'], kw: ['blechblas', 'blasinstrument', 'horn', 'trompete'] },

  { key: 'k-tennis-nr1', cat: 'sport', fam: 'k-tennis', kind: 'name', q: 'Nenne einen Tennisspieler, der Weltranglisten-Erster war',
    a: `Roger Federer | Federer
Rafael Nadal | Nadal
Novak Djokovic | Djokovic | Novak Đoković | Đoković
Boris Becker | Becker
Pete Sampras | Sampras
Andre Agassi | Agassi
Björn Borg | Borg
John McEnroe | McEnroe
Ivan Lendl | Lendl
Jimmy Connors | Connors
Carlos Alcaraz | Alcaraz
Jannik Sinner | Sinner
Andy Murray | Murray
Stefan Edberg | Edberg
Thomas Muster | Muster
Lleyton Hewitt | Hewitt
Andy Roddick | Roddick
Daniil Medwedew | Medwedew | Daniil Medvedev | Medvedev
Marat Safin | Safin
Gustavo Kuerten | Kuerten | Guga
Juan Carlos Ferrero | Ferrero
Mats Wilander | Wilander
Jim Courier | Courier
Carlos Moyá | Moyá | Moya
Jewgeni Kafelnikow | Kafelnikow | Yevgeny Kafelnikov | Kafelnikov
Patrick Rafter | Rafter
Ilie Năstase | Năstase | Nastase
John Newcombe | Newcombe
Marcelo Ríos | Ríos | Rios`,
    oiam: 'Marcelo Ríos', why: 'Der Chilene führte 1998 die Weltrangliste sechs Wochen lang an – ohne je ein Grand-Slam-Turnier gewonnen zu haben.',
    src: ['en:List of ATP number 1 ranked singles tennis players'] },

  { key: 'k-tafelrunde', cat: 'geschichte', fam: 'k-sage', kind: 'name', q: 'Nenne einen Ritter der Tafelrunde (auch König Artus selbst)',
    a: `König Artus | Artus | Arthur | König Arthur
Lancelot | Lanzelot
Parzival | Percival | Perceval
Gawain | Gawan
Galahad
Tristan
Mordred
Kay | Keie
Bedivere | Bedwyr
Gareth
Iwein | Ywain | Yvain
Erec | Erek
Gaheris
Agravain
Bors
Lamorak
Pellinore
Ector
Sagramore
Lionel
Palamedes
Dagonet`,
    oiam: 'Dagonet', why: 'König Artus’ Hofnarr, der zum Ritter der Tafelrunde geschlagen wurde.',
    src: ['de:Ritter der Tafelrunde', 'en:Knights of the Round Table'], kw: ['artus', 'tafelrunde', 'ritter', 'arthur'] },

  { key: 'k-eu-kommission', off: 'zu speziell (28.11.2026)', cat: 'geschichte', fam: 'k-regierung', kind: 'name', q: 'Nenne eine Präsidentin oder einen Präsidenten der EU-Kommission (auch EWG)',
    a: `Ursula von der Leyen | von der Leyen
Jean-Claude Juncker | Juncker
José Manuel Barroso | Barroso
Jacques Delors | Delors
Romano Prodi | Prodi
Walter Hallstein | Hallstein
Jacques Santer | Santer
Roy Jenkins | Jenkins
Gaston Thorn | Thorn
Jean Rey | Rey
Manuel Marín | Marín | Marin
Sicco Mansholt | Mansholt
François-Xavier Ortoli | Ortoli
Franco Maria Malfatti | Malfatti`,
    oiam: 'Franco Maria Malfatti', why: 'Der Italiener trat 1972 nach nur zwei Jahren zurück, um in die italienische Politik zurückzukehren.',
    src: ['de:Präsident der Europäischen Kommission'] },

  { key: 'k-schnittstelle', cat: 'technik', fam: 'k-it', kind: 'name', q: 'Nenne einen Anschluss oder eine Schnittstelle am Computer',
    a: `USB
HDMI
Bluetooth
WLAN | Wi-Fi | WiFi
Ethernet | LAN
USB-C
DisplayPort
VGA
Thunderbolt
Klinke | Klinkenstecker | Audioklinke
Lightning
NFC
DVI
SATA
PCI Express | PCIe
SCART
FireWire | IEEE 1394
Serielle Schnittstelle | RS-232
Parallele Schnittstelle | Centronics | Druckerport
PS/2
eSATA
M.2
S-Video
Cinch | RCA
Toslink | S/PDIF
MIDI
Infrarot | IrDA
PCMCIA | PC Card`,
    oiam: 'PCMCIA', why: 'Kartenschacht für Notebooks der 1990er-Jahre – Spötter lasen die Abkürzung als „People Can’t Memorize Computer Industry Acronyms“.',
    src: ['de:Schnittstelle'], kw: ['schnittstelle', 'anschluss', 'stecker', 'bus', 'übertragung'] },

  { key: 'k-raumfahrtagentur', cat: 'technik', fam: 'raumfahrt', kind: 'name', q: 'Nenne eine Raumfahrtagentur (Abkürzung genügt)',
    a: `NASA
ESA
Roskosmos | Roscosmos
DLR | Deutsches Zentrum für Luft- und Raumfahrt
ISRO
JAXA
CNSA
CSA | Kanadische Weltraumagentur
UKSA | UK Space Agency
ASI
CNES
KASA | KARI
ISA | Israelische Weltraumagentur
ASA | Australian Space Agency
AEB
CONAE
SUPARCO`,
    oiam: 'CNES', why: 'Die französische Raumfahrtagentur – sie betreibt den europäischen Weltraumbahnhof Kourou in Französisch-Guayana.',
    src: ['de:Raumfahrtagentur', 'en:List of government space agencies'], kw: ['raumfahrt', 'weltraum', 'space'] },
];
