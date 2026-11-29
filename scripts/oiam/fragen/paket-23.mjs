// Paket 23 – freier Pool: Getränke, Süßes, Backwaren (29.11.2026)
export default [
  { key: 'f-biermarke-de', cat: 'essen', fam: 'bier', kind: 'name', pool: 'frei', wk: ['Brauerei', 'Bier', 'Biermarke'], wkFirst: true,
    q: 'Nenne eine deutsche Biermarke oder Brauerei',
    a: `Beck’s | Becks
Krombacher
Warsteiner
Bitburger
Paulaner
Erdinger
Radeberger
Jever
Veltins
Franziskaner
Augustiner | Augustiner-Bräu
Löwenbräu
Spaten | Spaten-Bräu
Hofbräu | Hofbräu München | HB
Hacker-Pschorr
Oettinger
Holsten
Astra
Flensburger | Flens
König Pilsener | König
Hasseröder
Wernesgrüner
Köstritzer
Ur-Krostitzer
Sternburg | Sterni
Lübzer
Rostocker
Berliner Kindl
Schultheiss
Diebels
Frankenheim
Früh | Früh Kölsch
Reissdorf
Gaffel
Sion @Sion Kölsch
Mönchshof
Kulmbacher
Tucher
Andechser
Weihenstephan | Weihenstephaner
Ayinger
Schneider Weisse | Schneider @Schneider Weisse
Rothaus | Tannenzäpfle
Fürstenberg
Clausthaler
Störtebeker
Einbecker
Gilde
Herrenhäuser
Kapuziner
Maisel’s | Maisels
Zötler
Distelhäuser
Schlenkerla
Rhaner`,
    oiam: 'Schlenkerla', why: 'Eine Bamberger Brauerei, deren Rauchbier nach Schinken schmeckt – das Malz wird über Buchenholzfeuer gedarrt.',
    src: ['de:Liste der Brauereien in Deutschland'], gf: 'Biersorten zählen nicht (Pils, Weizen, Kölsch); Brauereien und Marken zählen; ausländische Marken nicht (Heineken).',
    sb: '„Pils“ → Sorte' },

  { key: 'f-softdrink', cat: 'essen', fam: 'softdrink', kind: 'name', pool: 'frei', wk: ['Getränk', 'Marke', 'Limonade'], wkFirst: true,
    q: 'Nenne eine Limonaden- oder Softdrink-Marke',
    a: `Coca-Cola | Coca Cola | Cola | Coke @Coca-Cola
Pepsi
Fanta
Sprite
Mezzo Mix
Red Bull
Afri-Cola | Afri Cola
Fritz-Kola | Fritz Kola | fritz @Fritz-Kola
Bionade
Schweppes
Lift
Sinalco
Bluna
Club-Mate | Club Mate | Mate @Club-Mate
Almdudler
Rivella
Dr Pepper | Dr. Pepper
7 Up | Seven Up
Mountain Dew
Capri-Sun | Capri-Sonne | Caprisonne @Capri-Sun
Monster @Monster Energy
Schwip Schwap
Orangina
Spezi | Paulaner Spezi @Spezi
Libella
Vita Cola
Club-Cola | Club Cola
Lipton Ice Tea | Lipton @Lipton
Nestea
Rauch @Rauch Fruchtsäfte
Wostok
Mio Mio
Karamalz
Vio
Apollinaris
Tri Top
Punica
Sunkist
Lemonaid
ChariTea
Thomas Henry
Jarritos
Inca Kola`,
    oiam: 'Inca Kola', why: 'Eine knallgelbe Limonade aus Peru, die nach Kaugummi schmeckt – in Peru ist sie beliebter als Coca-Cola.',
    src: ['de:Liste von Erfrischungsgetränken'], gf: 'Mineralwasser zählt nicht; Säfte nur mit Limonadencharakter (Capri-Sun zählt); Sorten ohne Marke nicht (Bitter Lemon), Spezi zählt (Marke von Paulaner).',
    sb: '„Cola“ = Coca-Cola' },

  { key: 'f-kaffeegetraenk', cat: 'essen', fam: 'kaffee', kind: 'sache', pool: 'frei',
    q: 'Nenne ein Kaffeegetränk',
    a: `Espresso
Cappuccino
Latte macchiato
Milchkaffee | Café au Lait @Milchkaffee
Americano | Caffè Americano @Caffè Americano
Filterkaffee
Flat White
Mokka
Ristretto
Lungo
Espresso macchiato | Macchiato
Café crème | Kaffee crema | Schümli @Caffè crema
Irish Coffee
Eiskaffee
Frappé | Frappe
Cold Brew
Affogato
Melange | Wiener Melange @Wiener Melange
Einspänner
Kleiner Brauner | Großer Brauner | Brauner @Brauner (Kaffee)
Pharisäer @Pharisäer (Getränk)
Türkischer Kaffee
Galão
Cortado
Café Bombón | Bombón
Doppio
Verlängerter
Mocha | Café Mocha | Mochaccino @Caffè Mocha
Pumpkin Spice Latte
Dalgona Coffee | Dalgona
Vietnamesischer Eiskaffee | Cà phê sữa đá @Cà phê sữa đá
Kaisermelange
Franziskaner @Franziskaner (Kaffee)
Fiaker @Fiaker (Kaffee)
Rüdesheimer Kaffee
Carajillo
Caffè corretto | Corretto
Bicerin`,
    oiam: 'Galão', why: 'Der portugiesische Milchkaffee im hohen Glas – mit noch mehr Milch als ein Latte macchiato.',
    src: ['de:Liste von Kaffeespezialitäten'], gf: 'Getränke ohne Kaffee zählen nicht (Kakao, Chai Latte); Kaffeesorten (Arabica) nicht; Mischgetränke mit Alkohol zählen (Irish Coffee).',
    sb: '„Kaffee“ → zu ungenau' },

  { key: 'f-kuchen', cat: 'essen', fam: 'kuchen', kind: 'sache', pool: 'frei',
    q: 'Nenne einen Kuchen oder eine Torte',
    a: `Käsekuchen | Cheesecake | Quarkkuchen
Schwarzwälder Kirschtorte
Apfelkuchen
Marmorkuchen
Bienenstich
Streuselkuchen
Zwetschgenkuchen | Pflaumenkuchen | Zwetschgendatschi @Zwetschgenkuchen
Sachertorte
Frankfurter Kranz
Donauwelle | Donauwellen @Donauwelle
Rüblikuchen | Karottenkuchen | Carrot Cake @Rüblitorte
Butterkuchen
Russischer Zupfkuchen | Zupfkuchen @Russischer Zupfkuchen
Gugelhupf | Napfkuchen @Gugelhupf
Linzer Torte
Prinzregententorte
Baumkuchen
Stollen | Christstollen @Christstollen
Rhabarberkuchen
Eierschecke
Friesentorte
Holländer Kirschtorte
Schokoladenkuchen | Schokokuchen @Schokoladenkuchen
Brownies | Brownie @Brownie
Muffins | Muffin @Muffin
Tarte Tatin
Zitronenkuchen
Nusskuchen
Rührkuchen
Mohnkuchen
Kalter Hund | Kalte Schnauze @Kalter Hund
Esterházy-Torte
Dobos-Torte | Dobostorte
Buttercremetorte
Maulwurfkuchen
Hefezopf
Bananenbrot
Red Velvet Cake | Red Velvet
Victoria Sponge Cake | Victoria Sponge
Pavlova
Malakofftorte | Malakoff-Torte @Malakofftorte
Schneewittchenkuchen
Flockentorte
Kardinalschnitte
Panettone
Pastéis de Nata | Pastel de nata @Pastel de nata`,
    oiam: 'Flockentorte', why: 'Eine Ostfriesen-Torte aus Brandteigböden mit Sahne und Sauerkirschen – oben bedeckt mit zerbröselten „Flocken“.',
    src: ['de:Liste von Kuchen und Torten'], gf: 'Kleingebäck zählt nicht (Kekse, Berliner); Muffins und Brownies zählen; „Kuchen“ allein zu ungenau; Käsekuchen und Cheesecake gelten als eine Antwort.',
    sb: '„Obstkuchen“ → zu ungenau' },

  { key: 'f-suessigkeit-marke', cat: 'essen', fam: 'suess', kind: 'name', pool: 'frei', wk: ['Süßware', 'Marke'], wkFirst: true,
    q: 'Nenne eine Süßigkeitenmarke (Bonbons, Fruchtgummi, Schokolade)',
    a: `Haribo
Milka
Ritter Sport
Kinder Schokolade | Kinderschokolade
Toffifee
Merci
Smarties
M&M’s | M&Ms
Werther’s Original | Werthers
Nimm2
Maoam
Katjes
Trolli
Lindt | Lindor
Ferrero Rocher | Rocher
Raffaello
Mon Chéri | Mon Cheri
Duplo @Duplo (Süßware)
Hanuta
Toblerone
After Eight
Celebrations
Skittles
Mentos
Tic Tac
Fisherman’s Friend | Fishermans Friend
Ricola
Em-eukal | Emeukal
Läkerol
Chupa Chups
Kinder Überraschung | Überraschungsei | Ü-Ei @Kinder Überraschung
Pez @PEZ
Hitschler
Ahoj-Brause | Ahoj Brause
Knoppers
Rolo
Kitkat | KitKat
Twix
Mars @Mars (Schokoriegel)
Bounty @Bounty (Schokoriegel)
Lion @Lion (Schokoriegel)
Mamba @Mamba (Kaubonbon)
Super Dickmann’s | Schokokuss | Dickmann’s @Super Dickmann’s
Sarotti
Hachez
Halloren
Zetti
Dr. Hillers
Rachengold
Yogurette
Schogetten
Moser Roth
Feodora
Schwermer`,
    oiam: 'Dr. Hillers', why: 'Ein Pfefferminzbonbon-Hersteller aus Solingen seit 1897 – die kleinen weißen Pfefferminz-Taler kennt jede Oma.',
    src: ['de:Liste von Süßwarenmarken'], gf: 'Marken und Einzelprodukte zählen (Haribo, Toffifee); reine Konzernnamen nicht (Storck, Mondelez); Eismarken nicht.',
    sb: '„Gummibärchen“ → Produkt, zu ungenau' },

  { key: 'f-rebsorte', cat: 'essen', fam: 'wein', kind: 'sache', pool: 'frei',
    q: 'Nenne eine Rebsorte (Traubensorte für Wein)',
    a: `Riesling
Chardonnay
Merlot
Cabernet Sauvignon
Spätburgunder | Pinot Noir | Blauburgunder @Spätburgunder
Grauburgunder | Pinot Grigio | Pinot Gris @Grauburgunder
Weißburgunder | Pinot Blanc @Weißburgunder
Sauvignon Blanc
Müller-Thurgau | Rivaner @Müller-Thurgau
Silvaner | Sylvaner
Dornfelder
Trollinger
Lemberger | Blaufränkisch @Blaufränkisch
Gewürztraminer | Traminer @Gewürztraminer
Syrah | Shiraz @Syrah
Tempranillo
Sangiovese
Nebbiolo
Grüner Veltliner
Zweigelt
Malbec
Zinfandel | Primitivo @Zinfandel
Grenache | Garnacha @Grenache
Muskateller | Muscat @Muskateller
Kerner
Scheurebe
Portugieser
Regent @Regent (Rebsorte)
Bacchus @Bacchus (Rebsorte)
Elbling
Gutedel | Chasselas @Gutedel
Chenin Blanc
Viognier
Barbera
Montepulciano @Montepulciano (Rebsorte)
Nero d’Avola
Carmenère
Pinotage
Gamay
Albariño | Albarino
Vermentino
Furmint
Mourvèdre | Monastrell @Mourvèdre
Trebbiano
Glera | Prosecco (Rebsorte) @Glera
Cabernet Franc
Petit Verdot
Tannat
Auxerrois
Ortega @Ortega (Rebsorte)
Solaris @Solaris (Rebsorte)
Huxelrebe
Tauberschwarz`,
    oiam: 'Tauberschwarz', why: 'Eine uralte Rotweinsorte aus dem Taubertal, die fast ausgestorben war – nur noch wenige Hektar werden angebaut.',
    src: ['de:Liste der Rebsorten'], gf: 'Weinbaugebiete zählen nicht (Rioja, Chianti); Weinarten nicht (Rosé, Sekt); Synonyme zählen als dieselbe Sorte (Pinot Noir = Spätburgunder).',
    sb: '„Burgunder“ → zu ungenau' },

  { key: 'f-fastfood', cat: 'essen', fam: 'fastfood', kind: 'name', pool: 'frei', wk: ['Unternehmen', 'Restaurantkette'], wkFirst: true,
    q: 'Nenne eine Fast-Food- oder Imbisskette',
    a: `McDonald’s | McDonalds | Mäci @McDonald’s
Burger King
KFC | Kentucky Fried Chicken
Subway @Subway (Restaurantkette)
Pizza Hut
Domino’s | Dominos | Domino’s Pizza @Domino’s Pizza
Nordsee @Nordsee (Unternehmen)
Starbucks
Dunkin’ | Dunkin Donuts | Dunkin @Dunkin’
Wendy’s | Wendys
Taco Bell
Five Guys
Vapiano
L’Osteria | L Osteria @L’Osteria
Kochlöffel
Wienerwald
Burgerme | burgerme
Hans im Glück @Hans im Glück (Restaurantkette)
Peter Pane
Jim Block
Joey’s | Joeys Pizza @Joey’s Pizza
Backwerk | BackWerk
Ditsch
Le Crobag
Kamps
Dean & David
Chipotle
Popeyes
Chick-fil-A
In-N-Out | In-N-Out Burger
Shake Shack
Arby’s
Carl’s Jr.
Tim Hortons
Pret A Manger
Wingstop
Smashburger
Maredo
Block House | Blockhouse
Yormas
Coffee Fellows`,
    oiam: 'Kochlöffel', why: 'Eine Imbisskette aus Wilhelmshaven, die seit den 1970ern Hähnchen, Burger und Pommes verkauft.',
    src: ['de:Liste von Systemgastronomie-Unternehmen'], gf: 'Imbiss- und Bäckereiketten zählen (Ditsch, BackWerk); Steakhausketten zählen (Block House); einzelne Imbisse nicht; Lieferdienste ohne eigene Küche nicht.',
    sb: '„Döner“ → Gericht' },

  { key: 'f-brotsorte', cat: 'essen', fam: 'brot', kind: 'sache', pool: 'frei',
    q: 'Nenne eine Brotsorte',
    a: `Vollkornbrot
Roggenbrot
Weißbrot | Toastbrot | Toast @Weißbrot
Baguette
Mischbrot
Pumpernickel
Ciabatta
Fladenbrot | Pide
Laugenbrot | Brezel @Laugengebäck
Dinkelbrot
Sauerteigbrot
Bauernbrot
Schwarzbrot
Knäckebrot
Zwiebelbrot
Sonnenblumenbrot | Sonnenblumenkernbrot
Kürbiskernbrot
Kartoffelbrot
Krustenbrot
Graubrot
Paderborner Landbrot | Paderborner
Kommissbrot
Früchtebrot | Hutzelbrot | Kletzenbrot @Früchtebrot
Rosinenbrot | Stuten @Rosinenbrot
Zopf | Hefezopf @Hefezopf
Naan
Pita
Focaccia
Brioche
Bagel
Tortilla
Chapati | Roti
Matze | Mazza @Matze
Pane carasau | Carasau
Seelen @Seele (Gebäck)
Vinschgauer
Schüttelbrot
Sodabrot | Soda Bread @Soda Bread
Injera
Simit
Lavash
Grissini
Pain de Campagne`,
    oiam: 'Vinschgauer', why: 'Ein Südtiroler Roggenfladenbrot mit Brotklee und Fenchel, benannt nach dem Vinschgau.',
    src: ['de:Liste der Brotsorten'], gf: 'Brötchen zählen nicht (eigene Kategorie); Kuchenbrote zählen (Früchtebrot, Bananenbrot nicht – Kuchen); Knäckebrot zählt.',
    sb: '„Brot“ → zu ungenau' },
];
