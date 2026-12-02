// Paket 69 – freier Pool: Küche und Lebensmittel (29.11.2026, Auffüllen auf 500)
export default [
  { key: 'f-milchprodukt', cat: 'essen', fam: 'milchprodukt', kind: 'sache', pool: 'frei',
    q: 'Nenne ein Milchprodukt (außer Käsesorten)',
    a: `Milch
Joghurt | Jogurt @Joghurt
Quark | Topfen | Speisequark @Quark (Lebensmittel)
Butter
Sahne | Rahm | Schlagsahne @Sahne
Schmand
Crème fraîche | Creme fraiche @Crème fraîche
Buttermilch
Kefir
Ayran
Skyr
Hüttenkäse | Körniger Frischkäse | Cottage Cheese @Hüttenkäse
Frischkäse
Mascarpone
Ricotta
Dickmilch
Sauermilch
Molke
Kondensmilch | Dosenmilch @Kondensmilch
Milchpulver
Ghee
Butterschmalz
Kaymak
Labneh | Labaneh @Labneh
Lassi
Clotted Cream
Dulce de leche
Saure Sahne | Sauerrahm @Saure Sahne
Smetana
Kumys | Kumis | Stutenmilch @Kumys
Kochsahne
Ziegenmilch
Schafmilch
Rohmilch
H-Milch | Haltbare Milch @H-Milch
Vla
Viili
Filmjölk
Matsoni
Qurut
Paneer
Kakao | Kakaomilch | Schokomilch @Kakaogetränk
Milchreis
Pudding
Speiseeis | Eis | Milcheis @Speiseeis
Milchshake
Sauerrahmbutter @-
Süßrahmbutter @-
Kräuterbutter
Fruchtjoghurt @-
Griechischer Joghurt @-
Trinkjoghurt @-
Magermilch
Vollmilch
Laktosefreie Milch @-`,
    oiam: 'Viili', why: 'Ein finnischer Sauermilchjoghurt, der so zäh und fadenziehend ist, dass er beim Umdrehen des Glases nicht herausfällt.',
    src: ['de:Milchprodukt'], gf: 'Lebensmittel, die überwiegend aus Milch bestehen; Käsesorten zählen nicht (eigene Frage), Frischkäse, Quark und Hüttenkäse zählen; Markennamen zählen nicht.',
    sb: '„Käse“ → zählt nicht' },

  { key: 'f-fleischstueck', cat: 'essen', fam: 'fleisch', kind: 'sache', pool: 'frei',
    q: 'Nenne ein Fleischstück oder einen Zuschnitt vom Rind oder Schwein (z. B. Filet)',
    a: `Filet | Lende | Rinderfilet @Filet (Fleisch)
Rumpsteak
Entrecôte | Entrecote @Entrecôte
T-Bone-Steak | T-Bone @T-Bone-Steak
Hüftsteak | Hüfte @-
Roastbeef
Tafelspitz
Brisket | Rinderbrust @Brust (Fleisch)
Flank Steak | Flanke @Flanksteak
Schulter | Schweineschulter @-
Haxe | Schweinshaxe | Eisbein @Eisbein
Kotelett
Nacken | Schweinenacken | Kamm @Nacken (Fleisch)
Schweinebauch | Bauch @Schweinebauch
Spareribs | Rippchen | Schälrippchen @Spare Ribs
Oberschale
Unterschale
Nuss | Kugel @Nuss (Fleisch)
Bürgermeisterstück | Pastorenstück @Bürgermeisterstück
Hochrippe | Prime Rib @Hochrippe
Ochsenschwanz
Bäckchen | Ochsenbäckchen @-
Zunge | Rinderzunge @Zunge (Lebensmittel)
Leber
Niere | Nieren @-
Herz @-
Kalbsbries | Bries @Bries
Tomahawk-Steak | Tomahawk @Tomahawk-Steak
Porterhouse | Porterhouse-Steak @Porterhouse-Steak
Rib-Eye | Ribeye @Rib-Eye-Steak
Picanha @Picanha
Tri-Tip @-
Short Ribs | Querrippe @Querrippe
Hanger Steak | Nierenzapfen @Nierenzapfen
Skirt Steak | Saumfleisch @Saumfleisch
Flat Iron Steak | Schaufelstück @Schaufelstück
Denver Steak @-
Spider Steak @-
Pluma
Secreto
Presa
Bavette
Onglet @-
Chateaubriand
Tournedos
Medaillon | Medaillons @-
Kasseler
Speck | Bacon
Schäufele | Schäuferla
Schweinebacke @-
Wade | Hesse @Hesse (Fleisch)
Beinscheibe
Falsches Filet | Schulterfilet @-
Dicke Rippe @-
Kronfleisch
Lummer @-
Stielkotelett @-`,
    oiam: 'Spider Steak', why: 'Ein kleines Stück aus der Hüftpfanne des Rinds, dessen Fettmaserung an ein Spinnennetz erinnert.',
    src: ['de:Teilstücke vom Rind', 'de:Teilstücke vom Schwein'], gf: 'Teilstücke und Zuschnitte von Rind, Kalb oder Schwein (auch Innereien und Steak-Zuschnitte); Hackfleisch und Wurst zählen nicht; Schnitzel zählt nicht (Zubereitung).',
    sb: '„Steak“, „Braten“ → zu ungenau' },

  { key: 'f-gericht-uk-skandinavien', cat: 'essen', fam: 'kueche-nord', kind: 'sache', pool: 'frei',
    q: 'Nenne ein Gericht aus Großbritannien, Irland oder Skandinavien',
    a: `Fish and Chips
Shepherd’s Pie | Shepherds Pie @Shepherd’s Pie
Haggis
Full English Breakfast | English Breakfast | Englisches Frühstück @Englisches Frühstück
Yorkshire Pudding
Roastbeef | Roast Beef @Roastbeef
Sunday Roast @-
Bangers and Mash
Cornish Pasty
Scones
Black Pudding
Irish Stew
Köttbullar | Schwedische Fleischbällchen | Schwedische Hackbällchen @Köttbullar
Smørrebrød | Smorrebrod @Smørrebrød
Gravlax | Graved Lachs @Graved Lachs
Surströmming
Lutefisk
Kanelbulle | Zimtschnecke @Kanelbulle
Prinsesstårta | Prinzessinnentorte @Prinsesstårta
Rakfisk
Lapskaus | Labskaus @Labskaus
Fårikål
Frikadeller
Rødgrød med fløde | Rote Grütze @Rote Grütze
Stegt flæsk
Æbleskiver | Aebleskiver @Æbleskiver
Karelische Piroggen | Karjalanpiirakka @Karelische Piroggen
Kalakukko
Mämmi
Hákarl | Gammelhai @Hákarl
Skyr
Pytt i panna
Janssons frestelse | Janssons Versuchung @Janssons frestelse
Toad in the Hole
Eton Mess
Trifle
Sticky Toffee Pudding
Welsh Rarebit
Ploughman’s Lunch | Ploughmans Lunch @Ploughman’s Lunch
Scotch Egg | Schottisches Ei | Scotch Eggs @Scotch egg
Cullen Skink
Beans on Toast
Pork Pie
Steak and Kidney Pie
Cottage Pie
Crumpet | Crumpets @Crumpet
Bubble and Squeak
Kedgeree
Coddle | Dublin Coddle @Coddle
Colcannon
Boxty
Soda Bread | Sodabrot @Sodabrot
Laverbread
Cawl
Bara brith
Christmas Pudding | Plumpudding @Christmas Pudding
Mince Pie | Mince Pies @Mince Pie
Shortbread
Flapjack
Kjötsúpa @-
Kroppkakor
Ärtsoppa | Erbsensuppe mit Pfannkuchen @Ärtsoppa
Semla | Semlor @Semla
Smörgåstårta | Sandwichtorte @Smörgåstårta
Brunost | Braunkäse @Brunost
Krumkake @-
Lefse`,
    oiam: 'Laverbread', why: 'Ein walisisches „Brot“, das gar keins ist: gekochter Seetang, zu einem dunklen Brei püriert und mit Speck zum Frühstück gegessen.',
    src: ['de:Britische Küche', 'de:Skandinavische Küche'], gf: 'Gerichte, Gebäck und Süßspeisen aus Großbritannien, Irland, Dänemark, Norwegen, Schweden, Finnland und Island; Getränke zählen nicht; Fleischbällchen zählt als Köttbullar.',
    sb: '„Pie“, „Fisch“ → zu ungenau' },

  { key: 'f-gericht-afrika', cat: 'essen', fam: 'kueche-afrika', kind: 'sache', pool: 'frei',
    q: 'Nenne ein Gericht aus einem Land Afrikas',
    a: `Couscous
Tajine | Tagine @Tajine
Injera
Jollof-Reis | Jollof Rice | Jollof @Jollof-Reis
Fufu
Bobotie
Biltong
Bunny Chow
Shakshuka | Schakschuka @Shakshuka
Ful Medames | Ful | Foul @Ful (Gericht)
Koshari | Kuschari @Koschari
Harira
Pastilla | Bastilla @Pastilla
Mafé | Erdnusseintopf @Mafé
Thieboudienne | Ceebu jën @Thieboudienne
Yassa | Poulet Yassa @Yassa
Chakalaka
Boerewors
Potjiekos
Ugali
Sukuma Wiki
Nyama Choma
Matoke
Pap | Mieliepap @Pap (Speise)
Moambe | Poulet à la moambe @Moambe
Egusi | Egusi-Suppe @Egusi
Suya
Kelewele
Waakye
Brik
Merguez
Doro Wat | Doro Wot @Doro Wat
Tibs
Kitfo
Molokhia | Mulukhiyya @Molokhia
Mandazi
Chapati
Samosa | Sambusa @Samosa
Pilau | Pilau-Reis @-
Piri-Piri-Hähnchen | Peri-Peri | Piri Piri @Piri-Piri
Akara | Akara (Bohnenküchlein) @-
Attiéké | Attieke @Attiéké
Alloco
Malva Pudding
Melktert
Koeksister | Koeksisters @Koeksister
Vetkoek
Mopane-Raupen | Mopanewurm @Mopanewurm
Shiro | Shiro Wat @Shiro wat
Ta’amiya | Ägyptische Falafel @-
Mahshi @-
Kofta @-
Chermoula
Harissa
Msemen
Baghrir
Bissara
Zaalouk
Ndolé
Kapenta @-
Nshima
Sadza
Matapa
Cachupa`,
    oiam: 'Nshima', why: 'Der feste Maisbrei, der in Sambia und Malawi zu fast jeder Mahlzeit gehört – gegessen wird mit der rechten Hand.',
    src: ['de:Afrikanische Küche'], gf: 'Gerichte, Soßen, Beilagen und Süßspeisen aus Ländern Afrikas (auch Nordafrika); Getränke zählen nicht.',
    sb: '„Eintopf“, „Brei“ → zu ungenau' },

  { key: 'f-gericht-schweiz', cat: 'essen', fam: 'kueche-dach', kind: 'sache', pool: 'frei',
    q: 'Nenne ein Gericht oder Gebäck aus der Schweiz',
    a: `Fondue | Käsefondue @Käsefondue
Raclette
Rösti
Zürcher Geschnetzeltes | Züri-Gschnätzlets @Zürcher Geschnetzeltes
Älplermagronen
Birchermüesli | Bircher Müsli | Birchermüsli @Birchermüesli
Basler Läckerli | Läckerli @Basler Läckerli
Zuger Kirschtorte
Bündner Nusstorte | Engadiner Nusstorte @Engadiner Nusstorte
Capuns
Pizokel | Pizzoccheri @Pizokel
Bündnerfleisch
Cholera | Cholera (Gericht) @Cholera (Gericht)
Malakoff | Malakoff (Gericht) @Malakoff (Speise)
Papet vaudois
Saucisson vaudois
Berner Platte
Luzerner Chügelipastete | Chügelipastete @Luzerner Chügelipastete
Polenta
Marroni
Meringue | Meringues mit Rahm @Baiser
Vermicelles
Tirggel
Biber | Appenzeller Biber @Biber (Gebäck)
Magenbrot
Cervelat | Cervelas | Servela @Cervelat
St. Galler Bratwurst | Olma-Bratwurst @St. Galler Bratwurst
Bündner Gerstensuppe | Gerstensuppe @Bündner Gerstensuppe
Fotzelschnitte | Fotzelschnitten @Arme Ritter
Chäschüechli | Käseküchlein @-
Zopf | Butterzopf @Zopf (Gebäck)
Wähe | Wähen @Wähe
Nidelwähe
Rüeblitorte
Spitzbuben | Spitzbube @Spitzbube (Gebäck)
Mailänderli
Chräbeli
Basler Mehlsuppe
Hörnli mit Ghackets | Ghackets mit Hörnli @Ghackets mit Hörnli
Landjäger
Schabziger | Glarner Schabziger
Totebeinli
Gâteau du Vully
Taillaule
Brienzer Krapfen @-
Schaffhauser Bölletünne | Bölletünne @-
Kartoffelstock
Glarner Pastete
Ovomaltine
Toblerone
Fondue chinoise`,
    oiam: 'Cholera', why: 'Ein Walliser Kuchen aus Kartoffeln, Äpfeln, Lauch und Käse – der Name kommt angeblich aus einer Choleraepidemie, als man nur noch aus dem Vorrat kochte.',
    src: ['de:Schweizer Küche'], gf: 'Gerichte, Gebäck und Spezialitäten der Schweiz (auch regionale); Ovomaltine und Toblerone zählen als Schweizer Spezialitäten; Getränke wie Rivella zählen nicht.',
    sb: '„Käse“, „Schokolade“ → zu ungenau' },
]
