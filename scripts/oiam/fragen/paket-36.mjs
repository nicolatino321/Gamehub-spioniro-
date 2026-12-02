// Paket 36 – freier Pool: Essen und Trinken (29.11.2026)
export default [
  { key: 'f-spirituose', cat: 'essen', fam: 'spirituose-sorte', kind: 'sache', pool: 'frei',
    q: 'Nenne eine Spirituosen- oder Schnapssorte (keine Marke)',
    a: `Wodka
Rum
Gin
Whisky | Whiskey
Tequila
Korn | Kornbrand
Obstler | Obstbrand
Grappa
Ouzo
Raki
Absinth
Cognac
Brandy | Weinbrand
Calvados
Sake
Mezcal
Cachaça | Cachaca
Pisco
Sliwowitz | Pflaumenschnaps
Aquavit
Kirschwasser
Williams | Williams Christ | Birnenschnaps @Williams-Christ-Birne
Himbeergeist
Likör
Eierlikör
Amaretto
Sambuca
Pastis
Limoncello
Kräuterlikör | Kräuterschnaps @Kräuterlikör
Wacholder | Wacholderschnaps @Wacholderschnaps
Enzian | Enzianschnaps @Enzianschnaps
Bärwurz | Bärwurzschnaps @Bärwurz (Spirituose)
Bourbon @Bourbon Whiskey
Scotch | Scotch Whisky @Scotch Whisky
Arrak
Baijiu
Soju
Ţuică | Tuica
Pálinka | Palinka
Rakija
Tresterbrand | Trester @Tresterbrand
Genever
Kümmel @Kümmelschnaps
Bitter | Magenbitter @Magenbitter
Chartreuse
Pacharán | Pacharan`,
    oiam: 'Pacharán', why: 'Ein Schlehenlikör aus Navarra, den die Basken nach dem Essen trinken – die Beeren ziehen monatelang in Anisschnaps.',
    src: ['de:Spirituose', 'de:Liste von Spirituosen'], gf: 'Marken zählen nicht (Jägermeister – eigene Frage); Bier und Wein nicht; Cocktails nicht.',
    sb: '„Schnaps“ → zu ungenau' },

  { key: 'f-biersorte', cat: 'essen', fam: 'bier-sorte', kind: 'sache', pool: 'frei', wk: ['Bier', 'Biersorte'],
    q: 'Nenne eine Biersorte (keine Marke)',
    a: `Pils | Pilsner @Pilsner Bier
Weizenbier | Weißbier | Hefeweizen @Weißbier
Kölsch
Altbier | Alt @Altbier
Helles
Dunkles | Dunkelbier @Dunkles
Bockbier | Bock @Bockbier
Doppelbock
Export @Export (Bier)
Märzen
Lager | Lagerbier @Lagerbier
Stout
Porter @Porter (Bier)
IPA | India Pale Ale
Pale Ale
Radler | Alster | Alsterwasser @Radler (Getränk)
Berliner Weiße | Berliner Weisse
Gose
Rauchbier
Zwickelbier | Zwickel @Zwickelbier
Kellerbier
Schwarzbier
Witbier | Weißbier belgisch @Witbier
Lambic
Trappistenbier | Trappist @Trappistenbier
Dubbel
Tripel @Tripel (Bier)
Malzbier
Leichtbier
Alkoholfreies Bier | Alkoholfrei @Alkoholfreies Bier
Eisbock
Weizenbock
Dinkelbier
Roggenbier
Zoigl
Landbier
Festbier | Wiesnbier @Festbier
Kristallweizen
Craft Beer | Craftbier @Craft Beer
Ale
Bitter @Bitter (Bier)
Kriek
Saison @Saison (Bier)
Steinbier
Broyhan`,
    oiam: 'Broyhan', why: 'Ein obergäriges Weißbier, das im 16. Jahrhundert ein Hannoveraner Brauer erfand – damals das berühmteste Bier Norddeutschlands.',
    src: ['de:Biersorte', 'de:Liste der Biersorten'], gf: 'Marken zählen nicht (Beck’s); Biermischgetränke zählen nur als Radler; „Bier“ allein zu ungenau.',
    sb: '„Weizen“ = Weizenbier' },

  { key: 'f-weinregion', cat: 'essen', fam: 'wein-region', kind: 'name', pool: 'frei', wk: ['Weinbaugebiet', 'Weinregion'], wkFirst: true,
    q: 'Nenne ein Weinanbaugebiet oder eine Weinregion',
    a: `Bordeaux
Burgund
Champagne
Toskana
Chianti
Rioja
Mosel
Rheingau
Pfalz
Franken
Baden
Wachau
Douro
Napa Valley
Barossa Valley
Marlborough
Mendoza
Piemont
Barolo
Elsass
Loire
Rhône | Rhonetal @Rhône (Weinbaugebiet)
Provence
Languedoc
Ribera del Duero
Priorat
Tokaj
Kaiserstuhl
Rheinhessen
Ahr
Nahe
Saale-Unstrut
Sachsen
Württemberg
Mittelrhein
Hessische Bergstraße
Burgenland
Südtirol
Valpolicella
Sizilien
Stellenbosch
Sonoma
Jerez
Montepulciano
Beaujolais
Chablis
Médoc
Saint-Émilion
Kamptal
Steiermark
Lavaux
Remstal
Taubertal`,
    oiam: 'Lavaux', why: 'Steile Weinterrassen über dem Genfersee, angelegt von Mönchen im 11. Jahrhundert – UNESCO-Welterbe mit Blick auf die Alpen.',
    src: ['de:Liste der Weinbaugebiete'], gf: 'Länder zählen nicht (Frankreich); Rebsorten nicht (Riesling); Weinorte zählen, wenn sie ein Gebiet bezeichnen (Chianti, Barolo).',
    sb: '„Frankreich“ → Land' },

  { key: 'f-pizzasorte', cat: 'essen', fam: 'pizza-sorte', kind: 'sache', pool: 'frei', wk: ['Pizza'], wkPat: ['Pizza {}'], wkFirst: true,
    q: 'Nenne eine Pizzasorte',
    a: `Margherita | Pizza Margherita
Salami | Pizza Salami
Funghi | Pizza Funghi
Prosciutto | Schinken
Hawaii | Pizza Hawaii
Tonno | Thunfisch
Quattro Stagioni | Vier Jahreszeiten
Quattro Formaggi | Vier Käse
Diavola | Scharfe Salami
Marinara
Capricciosa
Calzone
Napoli | Napoletana
Frutti di Mare | Meeresfrüchte
Vegetaria | Vegetariana | Gemüse
Spinaci | Spinat
Rucola
Bolognese
Mista
Speciale | Spezial
Regina
Romana
Siciliana
Bianca | Pizza bianca
Parmigiana
Boscaiola
Primavera
Gyros-Pizza | Gyros
Döner-Pizza | Döner
Pepperoni
BBQ Chicken | Barbecue
Chicago Deep Dish | Deep Dish
New York Style
Pizza Tirolese | Tirolese
Pizza Sucuk | Sucuk
Pizza Bresaola | Bresaola
Pizza Carbonara | Carbonara
Mexicana | Pizza Mexicana
Amatriciana
Pizza alla Norma
Pizza Kebab
Detroit Style
Pinsa
Pizza Fritta
Pizza al Taglio`,
    oiam: 'Pizza Fritta', why: 'Frittierte Pizza aus Neapel: Nach dem Krieg buken arme Neapolitaner ohne Holzofen ihre Pizza im heißen Öl.',
    src: ['de:Pizza'], gf: 'Beläge allein zählen als die gleichnamige Pizza (Salami, Funghi); Flammkuchen und Lahmacun nicht (keine Pizza); Kettennamen nicht.',
    sb: '„Käse“ → zu ungenau' },

  { key: 'f-eissorte', cat: 'essen', fam: 'eis', kind: 'sache', pool: 'frei', mess: ['ngram'],
    q: 'Nenne eine Eissorte',
    a: `Vanille | Vanilleeis
Schokolade | Schokoeis | Schoko
Erdbeere | Erdbeereis | Erdbeer
Stracciatella
Zitrone | Zitroneneis
Pistazie | Pistazieneis
Haselnuss | Haselnusseis | Nuss
Joghurt | Joghurteis | Jogurt
Mango | Mangoeis
Himbeere | Himbeereis
Malaga
Cookies | Cookie Dough
Walnuss
Kokos | Kokoseis
Banane | Bananeneis
Karamell | Salted Caramel
Tiramisu
Amarena | Amarenakirsch
Mascarpone
Schlumpfeis | Blue Smurf | Schlumpf
Kirsche | Kirscheis
Mohn
Zimt
Matcha
Lakritz
Kaffee | Mokka | Kaffeeeis
Cheesecake
Rum-Rosine | Rum Rosine
Kiwi
Melone
Pfirsich
Maracuja
Heidelbeere | Blaubeere
Birne
Apfel
Erdnuss
Nougat
Bacio
Fior di Latte
Sahne
Eierlikör
Cassis
Basilikum
Buttermilch-Zitrone | Buttermilch
Grüner Apfel
Holunderblüte
Kürbiskern
Avocado
Pumpernickel`,
    oiam: 'Pumpernickel', why: 'Ein westfälisches Eis mit Pumpernickelbröseln – süß, malzig und in manchen Eisdielen im Münsterland ein Klassiker.',
    src: ['de:Speiseeis'], gf: 'Eisprodukte und Marken zählen nicht (Magnum, Spaghettieis); Sorbets zählen über ihre Frucht; „Frucht“ allein zu ungenau.',
    sb: '„Schoko“ = Schokolade' },

  { key: 'f-sosse', cat: 'essen', fam: 'sosse', kind: 'sache', pool: 'frei',
    q: 'Nenne eine Soße (Sauce)',
    a: `Ketchup | Tomatenketchup @Tomatenketchup
Mayonnaise | Mayo
Senf
Hollandaise | Sauce hollandaise @Sauce hollandaise
Bolognese @Ragù alla bolognese
Béchamel | Bechamel | Béchamelsoße @Sauce béchamel
Pesto
Bratensoße | Bratensauce @Bratensoße
Rahmsoße | Sahnesoße
Jägersoße
Paprikasoße | Zigeunersoße @Zigeunersauce
Currysoße | Currysauce
Sojasoße | Sojasauce @Sojasauce
Worcestershiresauce | Worcester @Worcestershiresauce
Tabasco
Sriracha
Barbecuesoße | BBQ-Soße @Barbecuesauce
Aioli
Tzatziki | Zaziki
Salsa
Chimichurri
Remoulade
Sauce tartare | Tartarsoße @Sauce tartare
Cocktailsoße
Vinaigrette
Senf-Dill-Soße | Dillsoße
Grüne Soße | Frankfurter Grüne Soße @Frankfurter Grüne Soße
Hummersoße | Sauce américaine
Béarnaise | Sauce béarnaise @Sauce béarnaise
Café de Paris | Café-de-Paris-Butter @Café-de-Paris-Butter
Pilzsoße | Champignonsoße
Sweet-Chili-Soße | Sweet Chili
Teriyaki | Teriyakisoße @Teriyaki
Hoisinsoße | Hoisin @Hoisinsauce
Austernsoße @Austernsauce
Fischsoße | Fischsauce @Fischsauce
Ponzu
Harissa
Mole @Mole (Sauce)
Sauce espagnole | Espagnole @Sauce espagnole
Velouté | Veloute @Sauce velouté
Rouille
Beurre blanc
Cumberlandsoße | Cumberland @Cumberlandsauce
Minzsoße
Vanillesoße
Schokoladensoße | Schokosoße
Karamellsoße
Sauce Bordelaise | Bordelaise
Gribiche @Sauce gribiche`,
    oiam: 'Sauce Bordelaise', why: 'Eine französische Rotweinsoße mit Schalotten und Rindermark aus Bordeaux – klassisch zum Entrecôte.',
    src: ['de:Liste von Saucen'], gf: 'Dips zählen (Aioli, Tzatziki); Dressings zählen (Vinaigrette); Brühen und Suppen nicht; Gewürze nicht.',
    sb: '„Tomatensoße“ → zu ungenau' },

  { key: 'f-nuss', cat: 'essen', fam: 'nuss', kind: 'sache', pool: 'frei',
    q: 'Nenne eine Nuss oder einen essbaren Kern',
    a: `Walnuss
Haselnuss
Erdnuss
Cashew | Cashewkern | Cashewnuss @Cashewkern
Mandel
Pistazie
Macadamia | Macadamianuss
Paranuss
Pekannuss
Kokosnuss | Kokos
Esskastanie | Marone | Kastanie @Edelkastanie
Pinienkern | Pinienkerne @Pinienkern
Sonnenblumenkern | Sonnenblumenkerne
Kürbiskern | Kürbiskerne
Sesam
Buchecker | Bucheckern @Buchecker
Erdmandel | Tigernuss @Erdmandel
Kolanuss
Betelnuss
Hickorynuss
Ginkgo-Nuss | Ginkgonuss
Zirbelnuss | Zirbennuss
Leinsamen
Chiasamen | Chia @Chia
Hanfsamen
Mohn @Schlafmohn
Muskatnuss | Muskat
Aprikosenkern
Baumnuss
Butternuss
Bunya-Nuss`,
    oiam: 'Butternuss', why: 'Die Nuss der Grauen Walnuss aus Nordamerika – sehr ölig und buttrig, aber wegen eines Pilzes fast verschwunden.',
    src: ['de:Nuss'], gf: 'Samen und Kerne zählen, wenn man sie wie Nüsse isst (Pinienkern, Sonnenblumenkern); Rosskastanie nicht (giftig); Hülsenfrüchte außer Erdnuss nicht.',
    sb: '„Kastanie“ = Esskastanie' },

  { key: 'f-fischgericht', cat: 'essen', fam: 'fischgericht', kind: 'sache', pool: 'frei',
    q: 'Nenne ein Gericht mit Fisch',
    a: `Fischstäbchen
Backfisch
Fish and Chips
Matjes | Matjesfilet @Matjes
Rollmops
Räucherlachs
Forelle Müllerin | Forelle Müllerinart @Müllerinart
Scholle Finkenwerder Art | Finkenwerder Scholle @Finkenwerder Scholle
Pannfisch | Hamburger Pannfisch
Bouillabaisse
Sushi
Sashimi
Ceviche
Fischsuppe
Bismarckhering
Brathering
Heringssalat
Fischfrikadelle | Fischfrikadellen @Fischfrikadelle
Aal grün
Karpfen blau
Steckerlfisch
Graved Lachs | Gravlax @Graved Lachs
Fischbrötchen
Kibbeling
Bacalhau | Stockfisch @Stockfisch
Brandade
Fisch-Tacos | Fish Tacos
Moqueca
Fischcurry
Kedgeree
Kipper
Surströmming
Lutefisk
Gefilte Fisch
Labskaus
Kaviar
Sardinen | Ölsardinen @Ölsardine
Sprotten | Kieler Sprotten @Kieler Sprotten
Bücklinge | Bückling @Bückling
Fisch in Salzkruste | Salzkrustenfisch @-`,
    oiam: 'Kedgeree', why: 'Ein britisches Frühstück aus Reis, geräuchertem Schellfisch, Ei und Curry – mitgebracht aus der Kolonialzeit in Indien.',
    src: ['de:Fischgericht'], gf: 'Meeresfrüchte allein zählen nicht (Garnelen); Fischsorten allein nicht (Lachs) – nur Zubereitungen (Räucherlachs, Matjes); Labskaus zählt (mit Hering).',
    sb: '„Fisch“ → zu ungenau' },
];
