// Paket 01 – Daily-Pool (neu, 29.11.2026)
export default [
  { key: 'f-sehenswuerdigkeit-paris', cat: 'geo', fam: 'sehens-paris', kind: 'name', pool: 'daily',
    q: 'Nenne eine Sehenswürdigkeit in Paris',
    a: `Eiffelturm | Tour Eiffel
Louvre | Musée du Louvre
Notre-Dame | Notre-Dame de Paris | Notre Dame @Notre-Dame de Paris
Arc de Triomphe | Triumphbogen @Arc de Triomphe de l’Étoile
Sacré-Cœur | Sacre Coeur | Sacré Coeur @Sacré-Cœur de Montmartre
Champs-Élysées | Champs Elysees | Avenue des Champs-Élysées @Avenue des Champs-Élysées
Montmartre
Moulin Rouge
Centre Pompidou | Centre Georges-Pompidou @Centre Georges-Pompidou
Panthéon | Pantheon @Panthéon (Paris)
Musée d’Orsay | Musee d'Orsay | Orsay
Place de la Concorde | Concorde
Invalidendom | Hôtel des Invalides | Invaliden @Hôtel des Invalides
Sainte-Chapelle | Sainte Chapelle
Jardin du Luxembourg | Luxembourg-Garten
Tuilerien | Jardin des Tuileries | Tuileriengarten @Jardin des Tuileries
Grand Palais
Petit Palais
Opéra Garnier | Palais Garnier | Oper Garnier @Palais Garnier
Père Lachaise | Friedhof Père-Lachaise | Pere Lachaise @Cimetière du Père Lachaise
Katakomben von Paris | Katakomben @Katakomben von Paris
Conciergerie
Place Vendôme | Place Vendome
Place des Vosges
La Défense | La Defense
Pont Neuf
Pont Alexandre III
Les Halles
Musée Rodin | Rodin-Museum
Musée de l’Orangerie | Orangerie @Musée de l’Orangerie
Saint-Sulpice @Saint-Sulpice (Paris)
Tour Montparnasse | Montparnasse-Turm
Panthéon-Sorbonne | Sorbonne @Sorbonne
Bastille | Place de la Bastille @Place de la Bastille
Opéra Bastille
Quartier Latin | Quartier latin
Marais | Le Marais @Le Marais
Bois de Boulogne
Parc des Buttes-Chaumont | Buttes-Chaumont
Canal Saint-Martin
Cité des Sciences | Cité des sciences et de l’industrie @Cité des sciences et de l’industrie
Musée Picasso @Musée Picasso (Paris)
Saint-Eustache @Saint-Eustache (Paris)
Arènes de Lutèce | Arenes de Lutece
Fondation Louis Vuitton
Moschee von Paris | Grande Mosquée de Paris @Grande Mosquée de Paris
Shakespeare and Company`,
    oiam: 'Arènes de Lutèce', why: 'Ein römisches Amphitheater mitten im Quartier Latin – rund 1.800 Jahre alt und von vielen Paris-Besuchern übersehen.',
    src: ['de:Liste der Sehenswürdigkeiten in Paris'], gf: 'Disneyland Paris zählt nicht (liegt außerhalb in Marne-la-Vallée), ebenso Versailles; Museen und Plätze zählen; „Seine“ zählt nicht (Fluss, keine Sehenswürdigkeit).',
    sb: '„Museum“ → zu ungenau, Nichts gefunden' },

  { key: 'f-sehenswuerdigkeit-rom', cat: 'geo', fam: 'sehens-rom', kind: 'name', pool: 'daily',
    q: 'Nenne eine Sehenswürdigkeit in Rom',
    a: `Kolosseum | Colosseo
Petersdom | Petersbasilika | St. Peter @Petersdom
Trevi-Brunnen | Fontana di Trevi | Trevibrunnen
Pantheon @Pantheon (Rom)
Forum Romanum
Spanische Treppe | Scalinata di Trinità dei Monti
Vatikanische Museen | Vatikanmuseen
Sixtinische Kapelle
Engelsburg | Castel Sant’Angelo | Castel Sant'Angelo
Petersplatz
Piazza Navona
Palatin
Circus Maximus
Kapitol | Kapitolshügel @Kapitol (Rom)
Kapitolinische Museen
Trajansforum | Trajanssäule @Trajanssäule
Konstantinsbogen
Monumento a Vittorio Emanuele II | Vittoriano | Nationaldenkmal @Monumento a Vittorio Emanuele II
Caracalla-Thermen | Caracallathermen
Via Appia | Via Appia Antica
Villa Borghese
Galleria Borghese
Trastevere
Campo de’ Fiori | Campo de Fiori
Piazza del Popolo
Bocca della Verità | Mund der Wahrheit
Lateranbasilika | San Giovanni in Laterano
Santa Maria Maggiore
Engelsbrücke | Ponte Sant’Angelo
Katakomben von Rom | Katakomben @Katakomben von Rom
Cestius-Pyramide | Cestiuspyramide
Mausoleum des Augustus | Augustusmausoleum
Ara Pacis | Ara Pacis Augustae
Marcellustheater
Santa Maria in Trastevere
Gianicolo
Aventin
Quirinalspalast | Quirinal @Quirinalspalast
Domus Aurea
Villa Doria Pamphilj
Largo di Torre Argentina | Torre Argentina
Kapuzinergruft | Santa Maria della Concezione dei Cappuccini
Schlüsselloch des Malteserordens | Buco della Serratura @Villa del Priorato di Malta`,
    oiam: 'Schlüsselloch des Malteserordens', why: 'Durch ein Schlüsselloch auf dem Aventin sieht man den Petersdom perfekt eingerahmt – ein Geheimtipp mit Warteschlange.',
    src: ['de:Rom', 'en:List of tourist attractions in Rome'], gf: 'Vatikan-Sehenswürdigkeiten zählen (Petersdom, Sixtinische Kapelle), obwohl der Vatikan ein eigener Staat ist; „Vatikan“ allein zählt nicht (Staat).',
    sb: '„Brunnen“, „Kirche“ → zu ungenau', mess: ['wiki'] },

  { key: 'f-tier-australien', cat: 'natur', fam: 'tier-australien', kind: 'sache', pool: 'daily',
    q: 'Nenne ein Tier, das in Australien wild lebt',
    a: `Känguru | Kangaroo
Koala | Koalabär
Wombat
Schnabeltier
Dingo
Emu
Tasmanischer Teufel | Beutelteufel @Beutelteufel
Kookaburra | Lachender Hans | Jägerliest @Jägerliest
Wallaby
Ameisenigel | Kurzschnabeligel @Kurzschnabeligel
Salzwasserkrokodil | Leistenkrokodil @Leistenkrokodil
Inlandtaipan
Quokka
Kakadu | Gelbhaubenkakadu @Gelbhaubenkakadu
Wellensittich
Kasuar | Helmkasuar @Helmkasuar
Possum | Fuchskusu @Fuchskusu
Rotrückenspinne
Trichternetzspinne | Sydney-Trichternetzspinne @Sydney-Trichternetzspinne
Kragenechse
Dornteufel
Numbat | Ameisenbeutler @Ameisenbeutler
Bilby | Großer Kaninchennasenbeutler @Großer Kaninchennasenbeutler
Beutelmarder
Kurzkopfgleitbeutler | Sugar Glider
Baumkänguru
Rosakakadu
Regenbogenlori | Allfarblori @Allfarblori
Leierschwanz | Prachtleierschwanz @Prachtleierschwanz
Laubenvogel
Blauzungenskink
Riesenwaran | Perentie @Riesenwaran
Seewespe | Würfelqualle
Australischer Lungenfisch | Lungenfisch @Australischer Lungenfisch
Dugong | Gabelschwanzseekuh @Dugong
Schwarzer Schwan | Trauerschwan @Trauerschwan
Riesenbeutelratte
Kaninchen-Nasenbeutler | Nasenbeutler @Nasenbeutler
Tüpfelbeutelmarder
Zwergpinguin`,
    oiam: 'Dornteufel', why: 'Eine kleine Echse voller Stacheln, die über Rillen in ihrer Haut Wasser bis zum Maul leitet – sie trinkt quasi mit den Füßen.',
    src: ['de:Fauna Australiens'], gf: 'Nur heimische Tiere; eingeschleppte (Kaninchen, Aga-Kröte, Kamel) zählen nicht; Meerestiere nur, wenn typisch an Australiens Küsten (Dugong, Seewespe, Zwergpinguin); „Hai“ ist zu ungenau.',
    sb: '„Spinne“, „Schlange“, „Beuteltier“ → zu ungenau' },

  { key: 'f-tier-savanne', cat: 'natur', fam: 'tier-afrika', kind: 'sache', pool: 'daily',
    q: 'Nenne ein Tier, das in der afrikanischen Savanne lebt',
    a: `Löwe
Elefant | Afrikanischer Elefant @Afrikanischer Elefant
Giraffe
Zebra | Steppenzebra @Steppenzebra
Nashorn | Breitmaulnashorn | Spitzmaulnashorn @Breitmaulnashorn
Nilpferd | Flusspferd @Flusspferd
Gepard
Leopard
Hyäne | Tüpfelhyäne @Tüpfelhyäne
Gnu | Streifengnu @Streifengnu
Strauß | Afrikanischer Strauß @Afrikanischer Strauß
Büffel | Kaffernbüffel @Kaffernbüffel
Warzenschwein
Pavian | Bärenpavian @Bärenpavian
Antilope | Impala @Impala
Gazelle | Thomson-Gazelle @Thomson-Gazelle
Erdmännchen
Schakal | Schabrackenschakal @Schabrackenschakal
Afrikanischer Wildhund | Hyänenhund @Afrikanischer Wildhund
Geier | Weißrückengeier @Weißrückengeier
Marabu
Erdferkel
Schuppentier | Steppenschuppentier @Steppenschuppentier
Oryx | Spießbock @Spießbock
Kudu | Großer Kudu @Großer Kudu
Eland | Elenantilope @Elenantilope
Topi | Leierantilope @Leierantilope
Kuhantilope
Wasserbock
Dikdik | Kirk-Dikdik @Kirk-Dikdik
Serval
Karakal | Wüstenluchs @Karakal
Honigdachs
Ginsterkatze
Sekretär | Sekretärvogel @Sekretär (Vogel)
Hornrabe | Kaffernhornrabe @Südlicher Hornrabe
Perlhuhn | Helmperlhuhn @Helmperlhuhn
Webervogel | Siedelweber @Siedelweber
Termite
Mistkäfer | Pillendreher @Pillendreher
Schwarze Mamba
Puffotter
Nilkrokodil | Krokodil @Nilkrokodil
Kronenkranich | Grauhals-Kronenkranich @Grauhals-Kronenkranich
Klippschliefer
Springhase`,
    oiam: 'Sekretär', why: 'Ein Greifvogel auf langen Beinen, der Schlangen zu Fuß jagt und tottritt – seine Federn am Kopf sehen aus wie Schreibfedern hinterm Ohr.',
    src: ['de:Savanne', 'de:Serengeti'], gf: 'Gorilla und Schimpanse zählen nicht (Regenwald); Flamingo nicht (Seen); Nilpferd und Krokodil zählen (Flüsse in der Savanne).',
    sb: '„Antilope“ → zählt als Impala; „Vogel“, „Schlange“ → zu ungenau' },

  { key: 'f-suppe', cat: 'essen', fam: 'suppe', kind: 'sache', pool: 'daily',
    q: 'Nenne eine Suppe',
    a: `Tomatensuppe
Hühnersuppe | Hühnerbrühe | Hühnernudelsuppe @Hühnersuppe
Kartoffelsuppe
Gulaschsuppe
Erbsensuppe
Linsensuppe
Kürbissuppe
Minestrone
Gazpacho
Zwiebelsuppe | Französische Zwiebelsuppe | Soupe à l’oignon @Zwiebelsuppe
Nudelsuppe
Gemüsesuppe
Leberknödelsuppe
Flädlesuppe | Pfannkuchensuppe | Frittatensuppe @Flädlesuppe
Grießnockerlsuppe | Grießklößchensuppe @Grießnockerlsuppe
Borschtsch
Soljanka
Miso-Suppe | Misosuppe | Miso
Ramen
Pho | Phở
Bouillabaisse
Spargelcremesuppe | Spargelsuppe
Champignoncremesuppe | Pilzsuppe | Champignonsuppe
Brokkolicremesuppe | Brokkolisuppe
Bohnensuppe
Hochzeitssuppe
Ochsenschwanzsuppe
Rindfleischsuppe | Rinderbrühe @Rindfleischsuppe
Fischsuppe
Kokossuppe | Tom Kha Gai @Tom Kha Gai
Tom Yum | Tom Yam | Tom Yum Gung
Wan-Tan-Suppe | Wantansuppe | Wonton-Suppe
Mulligatawny
Chili con Carne | Chili
Kaltschale | Biersuppe @Kaltschale
Brotsuppe
Bärlauchsuppe
Mehlsuppe | Basler Mehlsuppe @Basler Mehlsuppe
Schwarzsauer
Vichyssoise
Clam Chowder | Chowder @Chowder
Harira
Sauerampfersuppe
Rote-Bete-Suppe @-
Mercimek Çorbası | Mercimek | Rote Linsensuppe @Mercimek çorbası
Kalte Gurkensuppe | Gurkensuppe @-
Knoblauchsuppe`,
    oiam: 'Sauerampfersuppe', why: 'Eine säuerliche Frühlingssuppe aus Wiesenkräutern – in Osteuropa ein Klassiker, in Deutschland fast vergessen.',
    src: ['de:Suppe', 'de:Liste von Suppen'], gf: 'Chili con Carne zählt (wird als Eintopf/Suppe gegessen); Eintöpfe mit „-suppe“ im Namen zählen; Soßen und „Brühe“ allein zählen nicht.',
    sb: '„Cremesuppe“, „Brühe“ → zu ungenau' },

  { key: 'f-wurstsorte', cat: 'essen', fam: 'wurst', kind: 'sache', pool: 'daily',
    q: 'Nenne eine Wurstsorte',
    a: `Bratwurst
Currywurst
Weißwurst
Wiener Würstchen | Wiener | Wienerle | Frankfurter Würstchen @Wiener Würstchen
Salami
Leberwurst
Blutwurst
Bockwurst
Mortadella
Fleischwurst | Lyoner @Fleischwurst
Teewurst
Mettwurst
Cervelat | Servela | Cervelas @Cervelat
Nürnberger Rostbratwurst | Nürnberger @Nürnberger Rostbratwurst
Thüringer Rostbratwurst | Thüringer @Thüringer Rostbratwurst
Chorizo
Krakauer
Landjäger
Debrecziner | Debreziner @Debrecziner
Käsekrainer | Käsewurst @Käsekrainer
Leberkäse | Fleischkäse | Leberkas @Leberkäse
Pfälzer Saumagen | Saumagen @Saumagen
Pinkel | Pinkelwurst @Pinkel (Wurst)
Grützwurst
Knackwurst
Bierwurst
Jagdwurst
Gelbwurst | Hirnwurst @Gelbwurst
Bierschinken
Zungenwurst
Presssack
Sülze | Sülzwurst @Sülze
Cabanossi | Kabanos
Merguez
Paprikawurst @-
Pfefferbeißer | Peitschenstecken @Pfefferbeißer
Stracke | Ahle Wurscht @Ahle Wurscht
Pfälzer Leberwurst @-
Nduja | ’Nduja
Bauernwurst
Rindswurst
Knipp
Kochwurst
Plockwurst
Sucuk | Sucuk-Wurst @Sucuk
Wollwurst
Regensburger | Regensburger Wurst @Regensburger Wurst`,
    oiam: 'Wollwurst', why: 'Eine bayerische Wurst ohne Haut, die man nach dem Garen in der Pfanne brät – ihr Name kommt angeblich von der „wolligen“ Oberfläche.',
    src: ['de:Liste von Wurstsorten'], gf: 'Leberkäse und Sülze zählen (laut Deutschem Lebensmittelbuch Wurstwaren); „Hot Dog“ zählt nicht (Gericht); Schinken zählt nicht (keine Wurst), Bierschinken schon.',
    sb: '„Würstchen“ → zu ungenau' },

  { key: 'f-weihnachtslied', cat: 'kultur', fam: 'lied-weihnacht', kind: 'name', pool: 'daily',
    q: 'Nenne ein Weihnachtslied',
    a: `Stille Nacht | Stille Nacht, heilige Nacht @Stille Nacht, heilige Nacht
O Tannenbaum
Last Christmas
Jingle Bells
O du fröhliche
Leise rieselt der Schnee
Alle Jahre wieder
Kling, Glöckchen, klingelingeling | Kling Glöckchen
Morgen kommt der Weihnachtsmann
Morgen, Kinder, wird’s was geben | Morgen Kinder wirds was geben
Ihr Kinderlein, kommet | Ihr Kinderlein kommet
Macht hoch die Tür
Es ist ein Ros entsprungen
Süßer die Glocken nie klingen
Vom Himmel hoch, da komm ich her | Vom Himmel hoch
O komm, o komm, du Morgenstern
Tochter Zion, freue dich | Tochter Zion
Lasst uns froh und munter sein
Schneeflöckchen, Weißröckchen | Schneeflöckchen
In der Weihnachtsbäckerei
White Christmas
All I Want for Christmas Is You | All I Want for Christmas
Feliz Navidad
Rudolph the Red-Nosed Reindeer | Rudolph, das rotnasige Rentier | Rudolph @Rudolph the Red-Nosed Reindeer (Lied)
Let It Snow! Let It Snow! Let It Snow! | Let It Snow
Santa Claus Is Comin’ to Town | Santa Claus Is Coming to Town
Driving Home for Christmas
Do They Know It’s Christmas? | Do They Know Its Christmas
Happy Xmas (War Is Over) | Happy Xmas
Wonderful Christmastime
Rockin’ Around the Christmas Tree | Rockin Around the Christmas Tree
Jingle Bell Rock
Little Drummer Boy | The Little Drummer Boy | Der kleine Trommler @The Little Drummer Boy
Fröhliche Weihnacht überall
Es ist für uns eine Zeit angekommen
Maria durch ein Dornwald ging
Kommet, ihr Hirten
Zu Bethlehem geboren
Es kommt ein Schiff, geladen
Joy to the World
Hark! The Herald Angels Sing | Hark the Herald Angels Sing
Oh Holy Night | O Holy Night | Cantique de Noël @Minuit, chrétiens
Adeste fideles | Herbei, o ihr Gläubigen | O Come, All Ye Faithful @Adeste fideles
Wir sagen euch an den lieben Advent | Wir sagen euch an
Mary’s Boy Child
Merry Xmas Everybody
Stern über Bethlehem
Es wird scho glei dumpa`,
    oiam: 'Wir sagen euch an den lieben Advent', why: 'Das Lied zum Adventskranz: Jede Strophe gehört zu einer Kerze – man singt es vier Sonntage lang, tippt es aber fast nie.',
    src: ['de:Liste von Weihnachtsliedern'], gf: 'Deutsche und englische Lieder zählen; Klassik ohne Text (Nussknacker) zählt nicht; Adventslieder zählen.',
    sb: '„Weihnachtsbäckerei“ = In der Weihnachtsbäckerei' },

  { key: 'f-fabelwesen', cat: 'geschichte', fam: 'fabelwesen', kind: 'sache', pool: 'daily',
    q: 'Nenne ein Fabelwesen (ein Wesen aus Sagen und Märchen, das es nicht gibt)',
    a: `Drache
Einhorn
Meerjungfrau | Nixe @Meerjungfrau
Vampir
Werwolf
Zwerg
Elfe | Elf @Elfen
Troll
Kobold
Fee
Phönix | Phoenix @Phönix (Mythologie)
Greif
Zentaur | Kentaur @Kentaur
Pegasus
Minotaurus
Sphinx
Zyklop
Medusa | Gorgone @Gorgonen
Hydra @Lernäische Schlange
Basilisk
Yeti
Golem
Gnom
Riese
Hexe
Ork | Orks
Kraken
Leviathan
Chimäre
Harpyie
Sirene @Sirene (Mythologie)
Satyr | Faun @Satyr
Banshee
Wolpertinger
Tatzelwurm
Lindwurm
Rübezahl
Nessie | Ungeheuer von Loch Ness @Ungeheuer von Loch Ness
Bigfoot
Chupacabra
Kelpie
Djinn | Dschinn | Flaschengeist @Dschinn
Ghul
Mantikor
Hippogryph | Hippogreif
Kitsune
Wendigo
Poltergeist
Alraune
Doppelgänger @Doppelgänger
Elwetritsch | Elwedritsche`,
    oiam: 'Elwetritsch', why: 'Ein Fabelwesen aus der Pfalz, halb Vogel, halb Huhn mit Geweih – Touristen werden nachts zur „Elwetritsche-Jagd“ geschickt.',
    src: ['de:Liste von Fabelwesen'], gf: 'Geister allgemein zählen nicht (zu ungenau), Poltergeist schon; Götter zählen nicht (eigene Fragen); Hexe und Riese zählen (Märchenwesen).',
    sb: '„Monster“, „Geist“ → zu ungenau' },

  { key: 'f-erfundene-sprache', cat: 'sprache', fam: 'kunstsprache', kind: 'name', pool: 'daily',
    q: 'Nenne eine erfundene Sprache (aus Büchern, Filmen oder für die Verständigung erdacht)',
    a: `Esperanto
Klingonisch | Klingon @Klingonische Sprache
Elbisch | Sindarin | Quenya @Elbische Sprachen
Na’vi | Navi @Na’vi (Sprache)
Dothraki | Dothrakisch @Dothraki-Sprache
Valyrisch | Hochvalyrisch @Valyrische Sprachen
Volapük
Ido @Ido (Sprache)
Interlingua
Lojban
Toki Pona
Neusprech | Newspeak @Neusprech
Schwarze Sprache | Black Speech @Schwarze Sprache
Parsel | Parselmund @-
Minionesisch | Minion-Sprache @-
Simlisch | Simlish @Simlish
Huttisch | Huttese @-
Kryptonisch @-
Atlantisch @-
Solresol
Láadan
Novial
Occidental | Interlingue @Occidental (Sprache)
Slovio
Interslawisch @Interslawisch
Blissymbolik | Bliss @Blissymbolik
Lingua Ignota
Brithenig
Ithkuil
Zwergisch | Khuzdul @Khuzdul
Nadsat
Dovahzul | Drachensprache @-
Ewokisch @-
Goa’uld @-
Vulkanisch @-
Pig Latin | Schweinelatein @-
Löffelsprache | B-Sprache @Löffelsprache
Basic English @Basic English
Glosa @Glosa (Sprache)
Sambahsa`,
    oiam: 'Dovahzul', why: 'Die Drachensprache aus dem Videospiel „Skyrim“ – mit eigenem Alphabet aus Krallenspuren, das Fans wirklich lernen.',
    src: ['de:Plansprache', 'de:Liste von Plansprachen'], gf: 'Geheim- und Spielsprachen (Löffelsprache) zählen; echte, natürlich entstandene Sprachen zählen nicht; Dialekte nicht; Programmiersprachen nicht.',
    sb: '„Elbisch“ deckt Sindarin und Quenya ab' },

  { key: 'f-greifvogel', cat: 'natur', fam: 'greifvogel', kind: 'sache', pool: 'daily',
    q: 'Nenne einen Greifvogel (Adler, Falken, Bussarde und Verwandte)',
    a: `Steinadler
Weißkopfseeadler
Seeadler
Mäusebussard | Bussard @Mäusebussard
Turmfalke
Wanderfalke
Habicht
Sperber
Rotmilan | Milan @Rotmilan
Schwarzmilan
Fischadler
Gänsegeier
Bartgeier
Kondor | Andenkondor @Andenkondor
Mönchsgeier
Schmutzgeier
Wespenbussard
Rohrweihe
Kornweihe
Wiesenweihe
Baumfalke
Merlin @Merlin (Vogel)
Gerfalke
Sakerfalke | Würgfalke @Sakerfalke
Rötelfalke
Rotfußfalke
Lannerfalke
Harpyie @Harpyie (Vogel)
Kaiseradler
Schreiadler
Schelladler
Zwergadler
Schlangenadler
Habichtsadler
Kampfadler
Kronenadler
Raufußbussard
Adlerbussard
Wüstenbussard
Gaukler @Gaukler (Vogel)
Sekretär | Sekretärvogel @Sekretär (Vogel)
Königsgeier
Truthahngeier
Kalifornischer Kondor
Gleitaar
Affenadler | Philippinenadler @Philippinenadler
Weißbauch-Seeadler @-
Riesenseeadler
Schreiseeadler`,
    oiam: 'Gleitaar', why: 'Ein kleiner, hellgrauer Greifvogel mit roten Augen, der wie ein Turmfalke rüttelt – in Europa nur in Spanien und Portugal zu Hause.',
    src: ['de:Greifvögel', 'de:Liste der Vögel Deutschlands'], gf: 'Eulen zählen nicht (eigene Ordnung, keine Greifvögel im engeren Sinn); „Adler“, „Falke“, „Geier“ allein zählen nicht (zu ungenau).',
    sb: '„Adler“, „Falke“, „Geier“, „Bussard“ → Bussard = Mäusebussard, übrige zu ungenau' },

  { key: 'f-kopfbedeckung', cat: 'alltag', fam: 'kopfbedeckung', kind: 'sache', pool: 'daily',
    q: 'Nenne eine Kopfbedeckung',
    a: `Mütze | Wollmütze | Beanie @Mütze
Cap | Baseballcap | Basecap | Baseballkappe @Baseballcap
Hut #-
Helm #-
Kopftuch
Stirnband
Zylinder @Zylinder (Hut)
Cowboyhut
Strohhut
Sombrero
Baskenmütze | Barett @Baskenmütze
Fedora
Melone @Melone (Hut)
Krone #-
Kapuze
Schirmmütze
Turban
Kippa
Fes | Fez @Fes (Kopfbedeckung)
Panamahut
Trilby
Pickelhaube
Tiara
Diadem
Haube
Bommelmütze | Pudelmütze @Pudelmütze
Sturmhaube | Balaclava @Sturmhaube
Schiffermütze | Elbsegler @Elbsegler
Trapperhut | Fellmütze | Uschanka @Uschanka
Tirolerhut | Trachtenhut @Tirolerhut
Bollenhut
Doktorhut | Hut mit Quaste @Doktorhut
Kochmütze
Bischofsmütze | Mitra @Mitra (Kopfbedeckung)
Schute
Glocke | Cloche @Cloche #-
Tropenhelm
Bucket Hat | Fischerhut @Fischerhut
Schiebermütze | Flatcap @Schiebermütze
Ballonmütze
Hidschab | Hijab
Narrenkappe | Schellenkappe @Narrenkappe
Zipfelmütze
Pillbox @Pillbox (Hut)
Kalpak
Dreispitz`,
    oiam: 'Bollenhut', why: 'Der Schwarzwälder Trachtenhut mit 14 roten Wollkugeln – unverheiratete Frauen tragen rote, verheiratete schwarze „Bollen“.',
    src: ['de:Kopfbedeckung'], gf: 'Perücke zählt nicht; Krone, Tiara und Helm zählen (werden auf dem Kopf getragen); Haarband zählt als Stirnband.',
    sb: '„Hut“ zählt (eigener Eintrag)' },

  { key: 'f-freizeitpark-de', cat: 'alltag', fam: 'freizeitpark', kind: 'name', pool: 'daily',
    q: 'Nenne einen Freizeitpark in Deutschland',
    a: `Europa-Park | Europapark
Phantasialand
Heide Park | Heide-Park | Heidepark @Heide Park
Movie Park Germany | Movie Park
Legoland Deutschland | Legoland @Legoland Deutschland
Hansa-Park | Hansapark
Holiday Park | Holidaypark @Holiday Park (Freizeitpark)
Serengeti-Park | Serengeti Park
Freizeitpark Plohn | Plohn
Belantis
Fort Fun Abenteuerland | Fort Fun
Erlebnispark Tripsdrill | Tripsdrill
Skyline Park | Skylinepark
Bayern-Park | Bayernpark @Bayern-Park
Playmobil-FunPark | Playmobil Funpark @Playmobil-FunPark
Ravensburger Spieleland | Spieleland @Ravensburger Spieleland
Erlebnispark Schloss Thurn | Schloss Thurn @Erlebnispark Schloss Thurn
Potts Park
Freizeit-Land Geiselwind | Geiselwind @Freizeit-Land Geiselwind
Eifelpark
Taunus Wunderland
Schwaben Park | Schwabenpark @Schwaben Park
Wild- und Freizeitpark Klotten | Klotten @Wild- und Freizeitpark Klotten
Karls Erlebnis-Dorf | Karls @Karls Erlebnis-Dorf Rövershagen
Filmpark Babelsberg
Ketteler Hof
Freizeitpark Lochmühle | Lochmühle
Rasti-Land
Tolk-Schau | Tolkschau
Dinosaurierpark Münchehagen
Sauerland-Park | Panorama-Park Sauerland @Panorama-Park Sauerland
Freizeitpark Märchenwald Wolfratshausen @-
Erlebnispark Steinau | Steinau
Steinwasen-Park | Steinwasen @Steinwasen-Park
Traumland Bärenhöhle | Traumland @Traumland Bärenhöhle
Schloss Dankern | Ferienzentrum Schloss Dankern @Ferienzentrum Schloss Dankern
Freizeitpark Ruhpolding
Wunderland Kalkar | Kernwasser Wunderland @Wunderland Kalkar
Familypark Sottrum @-
Tier- und Freizeitpark Thüle | Thüle`,
    oiam: 'Steinwasen-Park', why: 'Ein Bergpark im Schwarzwald bei Freiburg mit einer über 200 Meter langen Seil-Hängebrücke – außerhalb Badens kaum bekannt.',
    src: ['de:Liste von Freizeitparks in Deutschland'], gf: 'Disneyland Paris und Efteling zählen nicht (Ausland); Zoos und Tierparks ohne Fahrgeschäfte zählen nicht; Serengeti-Park zählt (Safaripark mit Fahrgeschäften).',
    sb: '„Legoland“ = Legoland Deutschland' },

  { key: 'f-kinderlied', cat: 'kultur', fam: 'kinderlied', kind: 'name', pool: 'daily',
    q: 'Nenne ein deutsches Kinderlied',
    a: `Alle meine Entchen
Hänschen klein
Fuchs, du hast die Gans gestohlen | Fuchs du hast die Gans gestohlen
Alle Vögel sind schon da
Ein Männlein steht im Walde
Hoch soll er leben @-
Weißt du, wie viel Sternlein stehen | Weißt du wieviel Sternlein stehen
Schlaf, Kindlein, schlaf | Schlaf Kindlein schlaf
Guten Abend, gut’ Nacht | Guten Abend gut Nacht | Wiegenlied @Wiegenlied (Brahms)
Kommt ein Vogel geflogen
Der Kuckuck und der Esel
Summ, summ, summ | Bienchen summ herum
Brüderchen, komm tanz mit mir | Brüderchen komm tanz mit mir
Backe, backe Kuchen | Backe backe Kuchen
Hopp, hopp, hopp | Hopp hopp hopp Pferdchen lauf Galopp
Ich geh mit meiner Laterne
Laterne, Laterne
Häschen in der Grube
Ein Vogel wollte Hochzeit machen | Die Vogelhochzeit @Die Vogelhochzeit
Auf der Mauer, auf der Lauer | Auf der Mauer auf der Lauer
Drei Chinesen mit dem Kontrabass
Wer will fleißige Handwerker sehn | Wer will fleißige Handwerker sehen
Grün, grün, grün sind alle meine Kleider | Grün grün grün
Es tanzt ein Bi-Ba-Butzemann | Bi-Ba-Butzemann
Ringel, Ringel, Reihe | Ringel Ringel Reihe
Der Mond ist aufgegangen
Kuckuck, Kuckuck, ruft’s aus dem Wald | Kuckuck Kuckuck
Es klappert die Mühle am rauschenden Bach | Es klappert die Mühle
Ein Hund kam in die Küche
Bruder Jakob
Meine Oma fährt im Hühnerstall Motorrad
Das Lied über mich @-
Alle Kinder lernen lesen
Taschenlampenkonzert @-
Wie schön, dass du geboren bist | Wie schön dass du geboren bist
Die Affen rasen durch den Wald
Ein Loch ist im Eimer | Ein Loch ist im Eimer, Karl-Otto
Old MacDonald had a Farm | Old MacDonald
Zehn kleine Zappelmänner
Da hat das rote Pferd | Das rote Pferd @Das rote Pferd
Hey, Pippi Langstrumpf | Hey Pippi Langstrumpf | Pippi Langstrumpf Lied @-
Ene mene muh @-
Heile, heile Gänschen | Heile heile Gänschen
Morgens früh um sechs | Kommt die kleine Hex @-
Spannenlanger Hansel @-`,
    oiam: 'Spannenlanger Hansel', why: 'Ein altes Volkslied über einen dünnen Hansel und eine dicke Gretel, die beim Birnenschütteln streiten – kaum ein Kind kennt es heute noch.',
    src: ['de:Liste von Kinderliedern'], gf: 'Weihnachtslieder zählen hier nicht (eigene Frage); englische Kinderlieder zählen nicht, außer sie werden in Deutschland auf Deutsch gesungen; Abzählreime zählen.',
    sb: '„Laterne“ = Laterne, Laterne' },
];
