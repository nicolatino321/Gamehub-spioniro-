// Paket 45 – freier Pool: Essen 4 (29.11.2026)
export default [
  { key: 'f-getreide', cat: 'essen', fam: 'getreide', kind: 'sache', pool: 'frei',
    q: 'Nenne ein Getreide oder Pseudogetreide (wie Weizen oder Quinoa)',
    a: `Weizen
Roggen
Gerste
Hafer
Mais | Kukuruz
Reis
Hirse
Dinkel
Buchweizen
Quinoa
Amaranth
Emmer
Einkorn
Kamut | Khorasan-Weizen @Khorasan-Weizen
Teff
Sorghum | Mohrenhirse @Sorghum
Triticale
Grünkern
Wildreis
Hartweizen
Chia
Fonio
Waldstaudenroggen
Canihua`,
    oiam: 'Fonio', why: 'Eine winzige Hirse aus Westafrika, die schon vor 5.000 Jahren angebaut wurde – sie wächst auf kargen Böden in nur acht Wochen.',
    src: ['de:Getreide', 'de:Pseudogetreide'], gf: 'Getreideprodukte zählen nicht (Bulgur, Couscous, Grieß); Chia zählt als Pseudogetreide; Wildreis zählt (Gras, kein Reis).',
    sb: '„Korn“ → zu ungenau' },

  { key: 'f-weihnachtsgebaeck', cat: 'essen', fam: 'gebaeck-weihnacht', kind: 'sache', pool: 'frei',
    q: 'Nenne ein Weihnachtsgebäck oder eine Plätzchensorte',
    a: `Vanillekipferl
Zimtsterne
Lebkuchen
Spekulatius
Spritzgebäck
Butterplätzchen | Ausstecherle @Butterplätzchen
Makronen | Kokosmakronen @Makrone
Printen | Aachener Printen @Aachener Printen
Pfeffernüsse
Dominosteine
Bethmännchen
Springerle
Heidesand
Spitzbuben
Engelsaugen
Husarenkrapfen
Linzer Augen
Basler Läckerli | Läckerli
Elisenlebkuchen
Nürnberger Lebkuchen
Stollen | Christstollen | Dresdner Stollen @Christstollen
Früchtebrot | Kletzenbrot | Hutzelbrot @Früchtebrot
Florentiner
Brunsli
Mailänderli
Terrassenplätzchen
Schwarz-Weiß-Gebäck | Schwarz-Weiß-Kekse @Schwarz-Weiß-Gebäck
Lebkuchenmann | Lebkuchenmänner
Pfefferkuchen
Amarettini
Marzipankartoffeln
Anisplätzchen
Cantuccini
Haselnussmakronen
Panettone
Lebkuchenhaus | Hexenhaus @Lebkuchenhaus
Bärentatzen
Hildabrötchen
Bremer Klaben | Klaben @Klaben`,
    oiam: 'Hildabrötchen', why: 'Badische Mürbeteig-Plätzchen mit Johannisbeergelee, benannt nach der letzten Großherzogin von Baden, Hilda.',
    src: ['de:Weihnachtsgebäck'], gf: 'Kuchen zählen, wenn typisch zu Weihnachten (Stollen, Panettone); Schokolade nicht (Schoko-Weihnachtsmann); Gebäck ohne Weihnachtsbezug nicht.',
    sb: '„Plätzchen“, „Kekse“ → zu ungenau' },

  { key: 'f-eis-am-stiel', cat: 'essen', fam: 'eis-marke', kind: 'name', pool: 'frei', mess: ['wiki', 'ngram'], wk: ['Speiseeis', 'Eis', 'Marke'], wkFirst: true,
    q: 'Nenne eine Eismarke oder ein Eis am Stiel aus der Kühltruhe',
    a: `Magnum
Cornetto
Langnese
Schöller
Mövenpick
Ben & Jerry’s | Ben and Jerrys
Häagen-Dazs | Haagen Dazs
Nogger
Flutschfinger
Capri @Capri (Eis)
Calippo
Twister @Twister (Eis)
Ed von Schleck
Dolomiti
Brauner Bär @Brauner Bär (Eis)
Bum Bum @Bum Bum (Eis)
Grünofant
Domino @Domino (Eis)
Viennetta
Solero
Cremissimo
Carte d’Or | Carte dOr
Split @Split (Eis)
Mini Milk
Kaktus @Kaktus (Eis)
Nucki
Paddle Pop`,
    oiam: 'Grünofant', why: 'Ein grünes Wassereis in Elefantenform mit Waldmeistergeschmack, das Langnese seit den 1980ern immer wieder zurückbringt.',
    src: ['de:Liste von Speiseeismarken'], gf: 'Eissorten zählen nicht (Vanille); Eisdielen nicht; Schokoriegel-Eis zählt über die Marke (Mars-Eis zählt nicht).',
    sb: '„Wassereis“ → zu ungenau' },

  { key: 'f-eintopf', cat: 'essen', fam: 'eintopf', kind: 'sache', pool: 'frei',
    q: 'Nenne einen Eintopf oder ein Schmorgericht',
    a: `Gulasch | Gulyás
Chili con Carne | Chili
Linseneintopf
Erbseneintopf
Bohneneintopf | Grüne-Bohnen-Eintopf
Kartoffeleintopf
Pichelsteiner | Pichelsteiner Eintopf
Gaisburger Marsch
Irish Stew
Ratatouille
Ragout
Labskaus
Pot-au-feu
Cassoulet
Feijoada
Borschtsch
Soljanka
Gumbo
Steckrübeneintopf
Schnippelbohnen
Möhreneintopf
Wirsingeintopf
Hühnerfrikassee | Frikassee @Frikassee
Dal
Tajine | Tagine
Stifado
Bigos
Graupensuppe | Graupeneintopf @Graupensuppe
Puchero
Cocido madrileño | Cocido @Cocido madrileño
Olla podrida
Ghormeh Sabzi
Boeuf Bourguignon | Bœuf bourguignon @Bœuf bourguignon
Coq au Vin
Sauerbraten
Rinderschmorbraten | Schmorbraten
Ossobuco
Hotpot | Lancashire Hotpot @Lancashire Hotpot
Hutspot
Tschorba
Scouse`,
    oiam: 'Hutspot', why: 'Ein niederländischer Eintopf aus Kartoffeln, Möhren und Zwiebeln – er soll 1574 bei der Befreiung Leidens von den Spaniern übrig geblieben sein.',
    src: ['de:Eintopf'], gf: 'Suppen zählen nur, wenn als Eintopf gegessen (Graupensuppe); Aufläufe nicht (Moussaka); Braten zählen als Schmorgericht (Sauerbraten).',
    sb: '„Eintopf“ → zu ungenau' },

  { key: 'f-knabberzeug', cat: 'essen', fam: 'snack', kind: 'sache', pool: 'frei',
    q: 'Nenne etwas Salziges zum Knabbern (Snacks)',
    a: `Chips | Kartoffelchips @Kartoffelchips
Erdnussflips | Flips @Erdnussflips
Salzstangen
Popcorn
Erdnüsse | Gesalzene Erdnüsse @Erdnuss
Cracker
Salzbrezeln | Brezeln @Laugengebäck
Nachos | Tortilla-Chips @Tortilla-Chips
Studentenfutter
Reiswaffeln
Cashewkerne @Cashewkern
Pistazien
Mandeln @Mandel
Salzcracker | TUC @Cracker
Grissini
Wasabi-Erbsen | Wasabinüsse
Pringles
Pommes | Pommes frites @Pommes frites
Käsestangen
Oliven
Gemüsechips
Kesselchips
Wurstsnack | Landjäger @Landjäger
Beef Jerky | Jerky @Jerky
Senbei | Japanischer Reiscracker @Senbei
Zwiebelringe`,
    oiam: 'Senbei', why: 'Japanische Reiscracker, die über Holzkohle geröstet und mit Sojasoße glasiert werden – in Japan seit Jahrhunderten Teezeit-Snack.',
    src: ['de:Snack'], gf: 'Süßes zählt nicht (Schokolade, Gummibärchen); Gerichte nicht; Nüsse zählen (gesalzen geknabbert).',
    sb: '„Nüsse“ → zu ungenau' },

  { key: 'f-kartoffelgericht', cat: 'essen', fam: 'kartoffel', kind: 'sache', pool: 'frei',
    q: 'Nenne ein Gericht aus Kartoffeln',
    a: `Pommes frites | Pommes @Pommes frites
Kartoffelsalat | Bayerischer Kartoffelsalat
Bratkartoffeln
Kartoffelpüree | Kartoffelbrei | Stampf @Kartoffelpüree
Kartoffelpuffer | Reibekuchen | Reiberdatschi @Kartoffelpuffer
Rösti
Kroketten | Kartoffelkroketten @Krokette
Kartoffelgratin | Gratin @Gratin dauphinois
Kartoffelsuppe
Kartoffelklöße | Klöße | Knödel @Kloß
Gnocchi
Pellkartoffeln
Salzkartoffeln
Ofenkartoffel | Folienkartoffel @Ofenkartoffel
Kumpir
Wedges | Kartoffelecken
Chips | Kartoffelchips @Kartoffelchips
Tortilla | Tortilla de patatas | Spanische Tortilla | Spanisches Omelett @Tortilla de patatas
Hash Browns
Bauernfrühstück
Himmel und Erde | Himmel un Ääd
Schupfnudeln | Fingernudeln | Bubespitzle
Dibbelabbes
Döppekuchen
Kartoffelauflauf
Shepherd’s Pie | Shepherds Pie
Aloo Gobi
Patatas bravas
Papas arrugadas | Runzelkartoffeln @Papas arrugadas
Hasselback-Kartoffeln | Fächerkartoffeln @Hasselbackpotatis
Herzoginkartoffeln
Tartiflette
Aligot
Poutine
Tiroler Gröstl | Gröstl @Tiroler Gröstl
Kartoffelgulasch
Kartoffelwaffeln
Pommes Anna
Kartoffelbrot
Pyttipanna`,
    oiam: 'Pommes Anna', why: 'Ein französischer Kartoffelkuchen aus hauchdünnen Scheiben, die in viel Butter zu einer goldenen Torte gebacken werden – angeblich für eine Kurtisane erfunden.',
    src: ['de:Liste von Kartoffelgerichten'], gf: 'Gerichte, bei denen Kartoffeln die Hauptzutat sind; Beilagen zählen (Salzkartoffeln); Kartoffelsorten nicht.',
    sb: '„Kartoffeln“ → zu ungenau' },
];
