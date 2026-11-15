/**
 * Zeichnen & Raten – deutsche Wortliste (Quelle der Wahrheit).
 *
 * Format je Eintrag: „Wort“ oder „Wort|Alternative|Alternative“.
 *   • Alternativen = geläufige Synonyme oder Schreibweisen, die ebenfalls als richtig gelten.
 *   • Groß-/Kleinschreibung, Leerzeichen, Bindestriche sowie ä/ae, ö/oe, ü/ue, ß/ss
 *     gleicht der Server ohnehin aus (private.draw_norm) – dafür keine Alternativen nötig.
 *
 * Schwierigkeit: easy = alltäglich und leicht zu zeichnen, medium = zusammengesetzt oder
 * etwas aufwendiger, hard = abstrakt, mehrteilig oder schwer darstellbar.
 *
 * Bauen/prüfen: node scripts/build-draw-words.mjs [--check]  →  supabase/seed/draw_words.sql
 */
import { easy as extraEasy, medium as extraMedium, hard as extraHard } from './words_extra_de.mjs';
import { easy as moreEasy, medium as moreMedium, hard as moreHard } from './words_more_de.mjs';

const list = s => s.split(/[,\n]/).map(x => x.trim()).filter(Boolean);

export const easy = list(`
Hund, Katze, Maus, Pferd, Kuh, Schwein, Schaf, Ziege, Huhn, Ente, Gans, Fisch, Vogel, Hase, Bär, Löwe, Tiger,
Elefant, Giraffe, Affe, Zebra, Schlange, Frosch, Schnecke, Biene, Spinne, Ameise, Käfer, Igel, Fuchs, Wolf, Eule,
Pinguin, Delfin|Delphin, Wal, Hai|Haifisch, Krokodil, Schildkröte, Krebs, Qualle, Seestern, Krake|Oktopus|Tintenfisch, Kamel,
Känguru, Koala, Panda, Nashorn, Nilpferd|Flusspferd, Papagei, Storch, Schmetterling, Marienkäfer, Wurm|Regenwurm,
Hamster, Esel, Hirsch, Eichhörnchen, Fledermaus, Robbe|Seehund, Möwe, Taube, Hahn, Küken, Fliege, Dino|Dinosaurier|Saurier,
Apfel, Banane, Birne, Kirsche, Erdbeere, Traube|Weintraube, Zitrone, Orange|Apfelsine, Ananas, Melone, Kiwi, Pflaume,
Karotte|Möhre|Mohrrübe, Tomate, Gurke, Kartoffel, Zwiebel, Paprika, Mais|Maiskolben, Pilz, Brot, Brötchen|Semmel, Käse,
Butter, Ei, Milch, Pizza, Nudel|Nudeln, Pommes|Pommes frites|Fritten, Burger|Hamburger, Hotdog, Kuchen, Torte, Keks,
Eis|Eiscreme|Speiseeis, Schokolade, Bonbon, Lutscher|Lolli, Popcorn, Suppe, Salat, Wurst, Brezel|Breze, Honig, Kaffee,
Tee, Saft, Donut, Sandwich, Croissant|Hörnchen, Muffin, Waffel, Pfannkuchen|Eierkuchen,
Tisch, Stuhl, Bett, Sofa|Couch, Schrank, Lampe, Tür, Fenster, Treppe, Uhr, Spiegel, Teppich, Kissen, Decke, Vorhang,
Badewanne, Dusche, Toilette|Klo|WC, Waschbecken, Kühlschrank, Herd, Ofen|Backofen, Topf, Pfanne, Teller, Tasse, Glas,
Gabel, Messer, Löffel, Flasche, Schüssel, Kerze, Schlüssel, Besen, Eimer, Schere, Bleistift, Buch, Brief, Kamm,
Zahnbürste, Seife, Handtuch, Regenschirm|Schirm, Koffer, Rucksack, Tasche, Brille, Hut, Mütze, Schal, Handschuh, Schuh,
Stiefel, Socke|Strumpf, Hose, Kleid, Rock, Hemd, Pullover|Pulli, Jacke, Krawatte|Schlips, Gürtel, Ring, Halskette|Kette,
Krone, Fernseher|TV|Fernsehgerät, Telefon, Handy|Smartphone|Mobiltelefon, Computer|PC|Rechner, Laptop|Notebook,
Kamera|Fotoapparat, Radio, Ball, Puppe, Teddybär|Teddy, Luftballon|Ballon, Würfel, Geschenk, Schaukel, Rutsche,
Sonne, Mond, Stern, Wolke, Regen, Schnee, Blitz, Regenbogen, Baum, Blume, Gras, Blatt, Rose, Kaktus, Berg, Fluss,
Meer, Insel, Strand, Welle, Feuer, Stein, Wald, Vulkan, Palme, Tannenbaum|Weihnachtsbaum|Christbaum, Schneemann,
Sonnenblume, Tulpe, Auto|PKW|Wagen, Bus, Zug|Eisenbahn, Fahrrad|Rad|Velo, Flugzeug|Flieger, Schiff, Boot, Rakete,
Hubschrauber|Helikopter, Traktor|Trecker, Lastwagen|LKW|Laster, Motorrad, Roller, Taxi, Feuerwehrauto|Feuerwehrwagen|Löschfahrzeug,
Polizeiauto|Streifenwagen, Krankenwagen|Rettungswagen, U-Boot, Segelboot, Kinderwagen, Skateboard, Ufo,
Auge, Ohr, Nase, Mund, Zahn, Hand, Fuß, Bein, Arm, Kopf, Haar|Haare, Herz, Finger, Daumen, Knochen, Bart, Zunge,
Haus, Schule, Kirche, Turm, Brücke, Burg|Ritterburg, Zelt, Iglu, Leuchtturm, Zaun, Mauer, Pfeil, Dreieck, Kreis,
Gitarre, Trommel, Geige|Violine, Klavier|Piano, Flöte, Trompete, Glocke, Fußball, Tor, Pokal, Medaille, Ski, Schlitten,
Geist|Gespenst, Hexe, Pirat, König, Königin, Prinzessin, Ritter, Clown, Roboter, Engel, Zauberer, Monster, Drache,
Anker, Lupe, Hammer, Säge, Nagel, Schraube, Leiter, Schaufel, Axt, Zange, Pinsel, Laterne, Taschenlampe, Batterie,
Glühbirne|Glühlampe, Magnet, Fahne|Flagge, Paket, Briefmarke, Zeitung, Kalender, Wecker, Sanduhr, Thermometer,
Spritze, Pflaster, Tablette|Pille, Schneeflocke, Wassermelone, Kokosnuss, Erdnuss, Nuss, Kirschbaum, Muschel, Feder,
Nest, Spinnennetz, Kürbis, Limonade|Limo, Strohhalm, Kerzenständer, Bagger, Kran,
Ampel, Brunnen, Bank|Parkbank, Briefkasten, Mülleimer|Mülltonne, Schneeball, Sandburg, Seil, Knopf, Nadel, Faden,
Wolle, Schleife, Kleeblatt, Blumentopf, Gießkanne, Schnuller, Windel, Rassel, Kuscheltier|Stofftier,
Tafel, Kreide, Lineal, Radiergummi, Spitzer, Schulranzen|Ranzen|Schultasche, Heft, Füller|Füllfederhalter, Kleber|Klebstoff,
Piratenhut, Augenklappe, Schatzkiste|Schatztruhe, Papierflieger, Kreisel, Murmel, Jojo, Seifenblase,
Puzzle, Domino, Spielkarte, Schach, Schachfigur, Baustein, Bommelmütze|Pudelmütze,
Apfelbaum, Gartenzwerg, Vogelhaus|Vogelhäuschen, Hundehütte, Katzenklo, Aquarium, Goldfisch, Käfig, Leine|Hundeleine,
Futternapf|Napf, Maulkorb, Sattel, Hufeisen, Kutsche, Hängebrücke, Steg, Ruderboot, Paddel,
Rettungsring, Badeente|Quietscheente, Schwimmring, Taucherbrille, Schnorchel, Sonnenbrille, Sonnenschirm, Liegestuhl,
Sandeimer, Krabbe, Seepferdchen, Wasserball, Surfbrett, Zuckerwatte,
Lebkuchen, Gummibär|Gummibärchen, Kaugummi, Eiswürfel, Milchshake, Spiegelei, Bratwurst, Spaghetti, Lasagne, Sushi,
Taco, Döner|Dönerkebab|Kebab, Ketchup, Senf, Salz, Zucker, Mehl, Brotdose|Brotbox, Isolierkanne, Picknickkorb,
Kochmütze, Nudelholz|Teigrolle, Schneebesen, Kochlöffel, Sieb, Trichter, Korkenzieher, Dosenöffner, Flaschenöffner
`);

export const medium = list(`
Feuerwehr, Feuerwehrmann|Feuerwehrfrau, Polizist|Polizistin, Astronaut|Astronautin|Raumfahrer, Zahnarzt|Zahnärztin,
Arzt|Ärztin|Doktor, Krankenschwester|Krankenpfleger|Pfleger, Bäcker|Bäckerin, Koch|Köchin, Lehrer|Lehrerin, Bauer|Bäuerin|Landwirt,
Fischer, Maler|Malerin, Friseur|Frisör|Friseurin, Taucher|Taucherin, Cowboy, Ninja, Mumie, Vampir, Zombie, Skelett,
Weihnachtsmann, Osterhase, Meerjungfrau|Nixe, Einhorn, Zwerg, Riese, Fee, Superheld|Superheldin, Pilot|Pilotin,
Bahnhof, Flughafen, Krankenhaus|Klinik|Spital, Bibliothek|Bücherei, Supermarkt, Spielplatz, Schwimmbad|Freibad|Hallenbad,
Zoo|Tierpark, Zirkus, Bauernhof, Kino, Museum, Restaurant, Bäckerei, Friedhof, Hafen, Gefängnis|Knast, Rathaus,
Stadion, Achterbahn, Riesenrad, Karussell, Wasserfall, Höhle, Pyramide, Schloss|Palast, Windmühle, Wolkenkratzer|Hochhaus,
Tankstelle, Baustelle, Campingplatz, Strandkorb, Baumhaus, Zebrastreifen, Autobahn, Tunnel, Wohnwagen|Wohnmobil,
Feuerwerk, Lagerfeuer, Grill, Picknick, Hängematte, Badehose, Bikini, Schatzkarte, Flaschenpost, Piratenschiff,
Fernglas, Teleskop|Fernrohr, Mikroskop, Globus, Landkarte|Karte, Kompass, Zauberstab, Zauberhut, Kristallkugel|Glaskugel,
Hexenbesen, Hexenkessel|Kessel, Osterei, Adventskranz, Geburtstagskuchen|Geburtstagstorte,
Schlittschuh, Snowboard, Eiszapfen, Schneemobil, Skilift|Sessellift,
Tennis, Tennisschläger, Basketball, Volleyball, Golf, Boxhandschuh, Angel|Angelrute, Reiten, Schwimmen, Tauchen,
Klettern, Tanzen, Joggen|Laufen|Rennen, Yoga, Bowling, Dart|Darts, Billard, Tischtennis|Pingpong, Surfen, Trampolin,
 Seilspringen|Springseil, Fallschirm, Heißluftballon, Zeppelin|Luftschiff, Rollschuh, Inliner,
Fahrradhelm, Helm, Rüstung|Ritterrüstung, Schwert, Schild, Pfeil und Bogen|Bogen, Kanone, Katapult,
Staubsauger, Waschmaschine, Mikrowelle, Toaster, Mixer, Bügeleisen, Haartrockner, Wasserkocher,
Kaffeemaschine, Spülmaschine|Geschirrspüler, Ventilator, Heizung, Steckdose, Kabel, Fernbedienung, Kopfhörer, Mikrofon,
Lautsprecher, Tastatur, Bildschirm|Monitor, Drucker, Spielkonsole|Konsole, Joystick, Taschenrechner, Federmäppchen|Mäppchen|Federmappe,
Büroklammer, Tacker|Hefter, Stempel, Briefumschlag|Umschlag, Briefträger|Postbote|Briefträgerin, Babyflasche|Fläschchen,
Wiege, Lätzchen, Bademantel, Schlafanzug|Pyjama, Gummistiefel, Hausschuh|Pantoffel, Regenmantel,
Hosenträger, Schürze, Uniform, Kapuze, Ohrring, Armband, Armbanduhr, Handtasche, Perücke, Schnurrbart|Schnauzbart|Schnauzer,
Zopf, Glatze, Tattoo|Tätowierung, Flamingo, Pfau, Gorilla, Faultier, Gürteltier, Ameisenbär, Erdmännchen, Waschbär,
Stinktier, Biber, Otter, Maulwurf, Dachs, Luchs, Gepard, Leopard, Hyäne, Walross, Eisbär, Hummer, Schwan, Specht,
Kolibri, Adler, Geier, Rabe, Strauß|Vogel Strauß, Pelikan, Tukan, Libelle, Glühwürmchen, Heuschrecke|Grashüpfer, Mücke,
Wespe, Hummel, Raupe, Kakerlake, Skorpion, Chamäleon, Leguan, Mammut, Lama, Alpaka, Elch, Rentier, Büffel, Bison,
Dackel, Pudel, Dalmatiner, Piranha, Rochen, Kugelfisch, Schwertfisch, Seeigel, Rührei, Kartoffelbrei|Kartoffelpüree,
Currywurst, Avocado, Brokkoli|Broccoli, Aubergine, Zucchini, Knoblauch, Chili|Chilischote, Erbse, Bohne, Radieschen,
Spargel, Rosenkohl, Blumenkohl, Salzstreuer, Eistüte|Eiswaffel, Eisbecher, Würstchen, Frikadelle|Bulette|Fleischpflanzerl,
Fischstäbchen, Schaschlik, Obstsalat, Müsli, Cornflakes, Pudding, Wackelpudding, Apfelstrudel,
Vogelscheuche, Heuballen, Mähdrescher, Schubkarre, Rasenmäher, Gartenschlauch, Harke|Rechen, Spaten, Gewächshaus, Teich,
Seerose, Schilf, Pusteblume|Löwenzahn, Gänseblümchen, Maiglöckchen, Kastanie, Eichel, Tannenzapfen, Baumstamm, Ast,
Wurzel, Hecke, Moos, Pfütze, Regentropfen, Gewitterwolke, Sonnenaufgang, Sonnenuntergang, Vollmond, Halbmond, Sternbild,
Komet, Planet, Satellit, Raumschiff, Raumanzug, Mondrakete, Marsmensch|Außerirdischer|Alien, Gabelstapler,
Containerschiff, Fähre, Kanu, Kajak, Floß, Boje, Ankerkette, Steuerrad, Segel, Mast,
Matrose, Kapitän|Kapitänin, Rettungsboot, Eisberg, Hundeschlitten,
Kamin, Schornstein, Dachboden, Keller, Garage, Gartenhaus, Balkon, Terrasse, Wintergarten, Wendeltreppe, Aufzug|Fahrstuhl|Lift,
Rolltreppe, Drehtür, Klingel|Türklingel, Türklinke, Fußmatte, Garderobe, Kleiderbügel, Wäscheleine, Wäscheklammer,
Bügelbrett, Staubwedel, Wischmopp|Mopp, Putzeimer, Gummihandschuh, Klobürste, Duschkopf, Badematte, Zahnpasta, Rasierer,
Lockenwickler, Haarbürste, Lippenstift, Nagellack, Parfüm, Schminke|Make-up, Schmuckkasten, Spardose|Sparschwein,
Geldbeutel|Portemonnaie|Geldbörse, Kreditkarte, Münze, Geldschein, Diamant, Edelstein, Perle,
Schatz, Kristall, Goldbarren, Siegertreppchen|Podest, Startschuss, Zielflagge, Stoppuhr, Pfeife|Trillerpfeife,
Schiedsrichter|Schiri, Torwart|Torhüter, Elfmeter, Fußballschuh, Trikot, Turnschuh|Sneaker, Hantel, Boxsack, Kegel,
Federball|Badminton, Wurfscheibe, Bumerang, Steinschleuder|Zwille, Wasserpistole, Spielzeugauto, Holzpferd|Schaukelpferd,
Puppenhaus, Bauklotz|Bauklötze, Malkasten|Farbkasten, Staffelei, Leinwand, Farbpalette, Buntstift, Wachsmalstift,
Notenblatt|Noten, Mundharmonika, Akkordeon|Ziehharmonika, Harfe, Saxofon|Saxophon, Posaune, Tuba, Xylophon|Xylofon,
Triangel, Schlagzeug, Banjo, Ukulele, Dirigentenstab|Taktstock, Plattenspieler, Kassettenrekorder, Jukebox, Bühne,
Bühnenvorhang, Scheinwerfer, Popcorntüte, Kinokarte|Eintrittskarte|Ticket, Zauberwürfel, Schachbrett,
Würfelbecher, Kartenhaus, Brettspiel, Sandkasten, Wippe, Klettergerüst, Seilbahn, Gondel, Bergsteiger|Bergsteigerin,
Wanderschuh, Wanderer|Wanderin, Zeltlager, Schlafsack, Taschenmesser, Wegweiser,
Stoppschild, Verkehrsschild, Parkplatz, Parkuhr, Kreuzung, Fußgängerzone, Litfaßsäule, Telefonzelle, Bushaltestelle,
Fahrkarte|Fahrschein, Bahnsteig, Schaffner|Schaffnerin, Koffertrolley|Trolley, Gepäckband, Passkontrolle, Reisepass|Pass,
Postkarte|Ansichtskarte, Souvenir|Andenken, Hotel, Zimmerschlüssel, Rezeption, Pool|Swimmingpool, Sprungbrett, Wasserrutsche,
Planschbecken, Grillzange, Holzkohle, Feuerholz, Streichholz|Zündholz, Feuerzeug,
Laternenumzug|Laternenlauf, Kürbislaterne, Hexenhut, Totenkopf, Grabstein, Sarg, Gruselhaus|Spukhaus,
Schatzinsel, Sternschnuppe, Wunschzettel, Rentierschlitten, Lebkuchenhaus|Hexenhaus, Nussknacker, Christbaumkugel,
Nikolausstiefel, Engelsflügel, Heiligenschein, Osternest, Hasenohren, Blumenstrauß,
Brautkleid, Hochzeitstorte, Ehering|Trauring, Babybett, Geburtstagsfeier|Geburtstagsparty, Partyhut,
Luftschlange, Konfetti, Girlande, Wunderkerze, Silvesterrakete, Böller, Sektglas, Sektflasche|Sekt
`);

export const hard = list(`
Schwerkraft|Gravitation, Zeitreise, Fotosynthese|Photosynthese, Evolution, Demokratie, Freiheit, Liebe, Traum,
Albtraum|Alptraum, Erinnerung, Eifersucht, Langeweile, Schluckauf, Gänsehaut, Muskelkater, Sonnenbrand, Heimweh,
Ohrwurm, Lampenfieber, Kopfschmerzen|Kopfweh, Sonnenfinsternis, Mondfinsternis, Polarlicht|Nordlicht, Erdbeben, Tsunami,
Lawine, Tornado|Wirbelsturm, Gewitter, Nebel, Hagel, Dürre, Überschwemmung|Hochwasser, Klimawandel, Recycling, Mülltrennung,
Stromausfall, Internet, Passwort, Virus, Bakterie, Impfung, Röntgenbild|Röntgenaufnahme, Herzschlag, Gehirn|Hirn, DNA|DNS,
Atom, Schwarzes Loch, Urknall, Galaxie, Milchstraße, Raumstation, Mondlandung, Meteorit, Asteroid, Echo, Schatten,
Spiegelbild, Fingerabdruck, Fußabdruck, Unterschrift, Geheimnis, Lüge, Wette, Rätsel, Zufall, Glück, Pech, Hoffnung,
Mut, Angst, Wut, Freude, Trauer, Stille, Lärm, Geschwindigkeit, Zeitlupe, Gleichgewicht, Rückenwind, Schneeballschlacht,
Kissenschlacht, Flohmarkt, Wochenmarkt, Jahrmarkt|Kirmes|Rummel, Karneval|Fasching|Fastnacht, Silvester, Ostern, Weihnachten,
Geburtstag, Hochzeit, Urlaub, Ferien, Hausaufgaben, Zeugnis, Klassenfahrt, Vorstellungsgespräch, Steuererklärung,
Bürokratie, Stau, Umleitung, Einbahnstraße, Kreisverkehr, Strafzettel, Blitzer|Radarfalle, Führerschein, Grenze, Zoll,
Wahlurne, Parlament, Bürgermeister|Bürgermeisterin, Präsident|Präsidentin, Revolution, Frieden, Weltrekord,
Olympische Spiele|Olympia|Olympiade, Marathon, Siegerehrung, Abseits, Fallrückzieher, Handstand, Kopfstand, Purzelbaum|Rolle vorwärts,
Spagat, Liegestütz|Liegestütze, Seiltänzer|Seiltänzerin, Jongleur|Jongleurin, Zaubertrick, Bauchredner, Pantomime, Marionette,
Kasperletheater|Puppentheater, Hypnose, Wahrsagerin|Wahrsager, Horoskop, Sternzeichen, Glückskeks, Vierblättriges Kleeblatt|Glücksklee,
Schornsteinfeger|Schornsteinfegerin, Wunschbrunnen, Flaschengeist, Fliegender Teppich, Zeitmaschine, Teleportation,
Unsichtbarkeit, Doppelgänger, Spiegelkabinett, Geisterbahn, Labyrinth|Irrgarten, Schatzsuche, Schnitzeljagd,
Versteckspiel|Verstecken, Blindekuh, Tauziehen, Sackhüpfen, Eierlauf, Reise nach Jerusalem, Dominoeffekt, Kettenreaktion,
Sackgasse, Gletscher, Vulkanausbruch, Geysir, Oase, Fata Morgana, Treibsand, Dschungel|Urwald|Regenwald, Savanne,
Korallenriff, Tiefsee, Ebbe, Flut, Bermudadreieck, Atlantis, Eiffelturm, Freiheitsstatue, Brandenburger Tor, Kolosseum,
Chinesische Mauer, Schiefer Turm von Pisa, Stonehenge, Sphinx, Archäologe|Archäologin, Detektiv|Detektivin, Dirigent|Dirigentin,
Chirurg|Chirurgin, Imker|Imkerin, Bauarbeiter|Bauarbeiterin, Elektriker|Elektrikerin, Klempner|Installateur|Klempnerin,
Tierarzt|Tierärztin, Gärtner|Gärtnerin, Kellner|Kellnerin, Richter|Richterin, Anwalt|Anwältin, Journalist|Journalistin,
Fotograf|Fotografin, Wissenschaftler|Wissenschaftlerin|Forscher, Erfinder|Erfinderin, Programmierer|Programmiererin,
Influencer|Influencerin, Rennfahrer|Rennfahrerin, Stuntman|Stuntfrau, Leibwächter|Bodyguard, Butler, Hausmeister|Hausmeisterin,
Müllabfuhr|Müllauto, Lokführer|Lokführerin, Fluglotse|Fluglotsin, Flugbegleiter|Stewardess|Flugbegleiterin, Ballerina|Balletttänzerin,
Sänger|Sängerin, Rapper|Rapperin, DJ|Discjockey, Schlagzeuger|Schlagzeugerin|Drummer, Bildhauer|Bildhauerin, Schneider|Schneiderin,
Schuster, Schmied|Schmiedin, Metzger|Fleischer|Schlachter, Förster|Försterin, Jäger|Jägerin, Holzfäller, Schäfer|Hirte|Schäferin,
Spinnrad, Webstuhl, Sonnenuhr, Kuckucksuhr, Metronom, Stimmgabel, Kassette, Diskette, Schreibmaschine, Grammophon,
Fahrkartenautomat, Geldautomat, Strichcode|Barcode, QR-Code, Tresor|Safe, Handschellen, Steckbrief, Lügendetektor,
Rettungsweste, Feuerlöscher, Rauchmelder, Blitzableiter, Windrad|Windkraftanlage, Solarzelle|Solaranlage|Solarpanel,
Staudamm, Atomkraftwerk|Kernkraftwerk|AKW, Bohrinsel|Ölbohrinsel, Fließband|Förderband, Planierraupe, Abrissbirne,
Betonmischer, Presslufthammer, Zahnspange, Zahnfee, Milchzahn, Sommersprossen, Muttermal, Grübchen, Gähnen, Niesen,
Schnarchen, Schlafwandeln|Schlafwandler, Lachanfall, Kitzeln, Umarmung, Kuss, Händedruck|Handschlag, Verbeugung, Winken,
Applaus|Beifall, Ohrfeige, Kopfnicken, Achselzucken, Augenzwinkern|Zwinkern, Gedankenblase, Sprechblase, Fragezeichen,
Ausrufezeichen, Paragraf|Paragraph, Prozentzeichen|Prozent, Unendlichkeit, Wurzelziehen, Bruchrechnen, Einmaleins,
Dreisatz, Satz des Pythagoras, Würfelwurf, Lottozahlen|Lotto, Jackpot, Glücksrad, Roulette, Pokerface, Bluff,
Schachmatt, Elfmeterschießen, Eigentor, Rote Karte, Gelbe Karte, Torjubel, La-Ola-Welle, Fankurve,
Halbzeit, Verlängerung, Nachspielzeit, Siegtreffer, Hattrick, Doping, Fotofinish, Staffellauf, Hürdenlauf, Stabhochsprung,
Weitsprung, Hochsprung, Kugelstoßen, Speerwurf, Synchronschwimmen, Turmspringen, Eiskunstlauf, Bobfahren|Bob,
Skispringen, Biathlon, Curling, Rodeln, Tandem, Einrad, Seifenkiste, Autoscooter, Kettenkarussell, Losbude, Schießbude,
Hau den Lukas, Wahrsagerzelt, Fahrgeschäft, Freizeitpark, Wasserpark, Aussichtsturm, Schlucht,
Canyon, Delta, Halbinsel, Archipel|Inselgruppe, Meerenge, Kontinent, Äquator, Nordpol, Südpol, Zeitzone, Weltkarte,
Höhenangst, Platzangst, Spinnenangst, Seekrankheit, Jetlag, Fernweh, Vorfreude, Schadenfreude, Neugier, Stolz,
Dankbarkeit, Verwirrung, Überraschung, Enttäuschung, Begeisterung, Gewissen, Ehrgeiz, Faulheit, Geduld, Ungeduld,
Bauchgefühl, Geistesblitz, Gedächtnislücke, Déjà-vu|Deja-vu, Sternstunde, Pechsträhne, Glückspilz, Pechvogel, Angsthase,
Bücherwurm, Naschkatze, Schlafmütze, Morgenmuffel, Nachteule, Couchpotato|Stubenhocker, Leseratte, Spaßvogel, Sturkopf,
Dickkopf, Besserwisser, Frechdachs, Zappelphilipp, Pantoffelheld,  Rotkäppchen, Schneewittchen, Aschenputtel,
Dornröschen, Rapunzel, Hänsel und Gretel, Froschkönig, Rumpelstilzchen, Bremer Stadtmusikanten, Gestiefelter Kater,
Frau Holle, Sterntaler, Pinocchio, Robin Hood, Trojanisches Pferd, Medusa, Zyklop, Minotaurus, Phönix, Pegasus,
Yeti, Werwolf, Gargoyle|Wasserspeier
`);

easy.push(...extraEasy);
medium.push(...extraMedium);
hard.push(...extraHard);
easy.push(...moreEasy);
medium.push(...moreMedium);
hard.push(...moreHard);

export default { easy, medium, hard };
