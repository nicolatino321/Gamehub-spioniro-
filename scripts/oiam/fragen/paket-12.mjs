// Paket 12 – Daily-Pool (neu, 29.11.2026)
export default [
  { key: 'f-autoteil', cat: 'technik', fam: 'auto-teil', kind: 'sache', pool: 'daily', wk: ['Kraftfahrzeug', 'Fahrzeugtechnik'],
    q: 'Nenne ein Teil eines Autos',
    a: `Lenkrad
Reifen
Motor | Verbrennungsmotor @Verbrennungsmotor
Bremse | Bremsen @Bremse
Kupplung
Getriebe
Scheibenwischer
Auspuff | Auspuffanlage @Abgasanlage
Kofferraum
Motorhaube
Scheinwerfer
Blinker | Fahrtrichtungsanzeiger @Fahrtrichtungsanzeiger
Rückspiegel | Innenspiegel @Rückspiegel
Außenspiegel | Seitenspiegel @Außenspiegel
Sitz | Autositz @Autositz #-
Sicherheitsgurt | Gurt @Sicherheitsgurt
Airbag
Hupe
Tank | Kraftstofftank @Kraftstofftank #-
Batterie | Starterbatterie @Starterbatterie #-
Lichtmaschine
Zündkerze
Kühler | Kühlerrippen @Kühler (Motor) #-
Stoßdämpfer
Stoßstange
Felge
Radkappe
Nummernschild | Kennzeichen @Kfz-Kennzeichen
Tacho | Tachometer @Tachometer
Handbremse | Feststellbremse @Feststellbremse
Gaspedal | Fahrpedal @Fahrpedal
Schaltknüppel | Schalthebel @Schalthebel
Windschutzscheibe | Frontscheibe @Windschutzscheibe
Katalysator | Kat @Fahrzeugkatalysator
Turbolader | Turbo @Turbolader
Vergaser
Keilriemen
Zahnriemen
Anlasser
Kurbelwelle
Nockenwelle
Kolben @Kolben (Technik)
Zylinderkopf
Ölwanne
Differential | Differenzial @Differentialgetriebe
Achse @Achse (Fahrzeug)
Spoiler
Schiebedach
Handschuhfach
Zigarettenanzünder
Kotflügel
Antenne @Autoantenne
Lambdasonde
Rußpartikelfilter | Partikelfilter @Dieselrußpartikelfilter
Querlenker
Spurstange
Sonnenblende
Kopfstütze
Anhängerkupplung
Wasserpumpe
Ölfilter
Luftfilter
Einspritzdüse | Einspritzventil @Einspritzventil
Servolenkung
Bremsscheibe
Bremsbelag
Radlager
Domlager`,
    oiam: 'Domlager', why: 'Das Lager oben am Federbein, auf dem die ganze Federung ruht – wer es nicht kennt, hört es irgendwann knacken.',
    src: ['de:Kraftfahrzeug'], gf: 'Zubehör, das fest eingebaut ist, zählt (Anhängerkupplung, Navi nicht); Flüssigkeiten zählen nicht (Öl, Benzin); Teile anderer Fahrzeuge nicht.',
    sb: '„Rad“ → zu ungenau' },

  { key: 'f-kuechenutensil', cat: 'alltag', fam: 'kueche', kind: 'sache', pool: 'daily',
    q: 'Nenne ein Küchenutensil (kein Elektrogerät)',
    a: `Schneebesen
Kochlöffel
Pfannenwender
Schöpfkelle | Kelle | Suppenkelle @Schöpfkelle
Sieb | Nudelsieb | Küchensieb @Sieb #-
Nudelholz | Teigrolle @Nudelholz
Reibe | Küchenreibe @Reibe
Kartoffelstampfer
Knoblauchpresse
Dosenöffner
Flaschenöffner
Korkenzieher
Schneidebrett | Brettchen | Frühstücksbrett @Schneidebrett
Messbecher
Teigschaber | Teigspachtel @Teigschaber
Küchenschere
Grillzange | Küchenzange @Küchenzange
Spritzbeutel
Ausstechform | Plätzchenform @Ausstecher
Backpinsel | Pinsel @Backpinsel
Eierschneider
Sparschäler | Schäler @Sparschäler
Salatschleuder
Trichter
Mörser
Pfeffermühle
Kuchengitter
Springform
Auflaufform
Topf | Kochtopf @Kochtopf #-
Pfanne | Bratpfanne @Bratpfanne #-
Wok
Schnellkochtopf
Bräter
Nudelzange
Eisportionierer
Apfelausstecher
Spätzlehobel | Spätzlepresse @Spätzlehobel
Fleischklopfer | Plattiereisen @Fleischklopfer
Eieruhr
Zitruspresse | Zitronenpresse @Zitruspresse
Gemüsehobel | Mandoline @Gemüsehobel
Pizzaschneider
Wiegemesser
Tortenheber
Zestenreißer | Zesteur @Zestenreißer
Kochmesser | Messer @Kochmesser #-
Muffinform | Muffinblech
Backblech
Brotmesser
Tortenring
Fondue-Set | Fondue
Schaumlöffel | Schaumkelle
Passiermühle | Flotte Lotte @Passiermühle
Gugelhupfform
Spaghettimaß`,
    oiam: 'Spaghettimaß', why: 'Eine Scheibe mit Löchern, durch die man die Spaghetti für eine bis vier Personen abmisst – fast jede Küche hat eins, niemand weiß wie es heißt.',
    src: ['de:Küchengerät'], gf: 'Elektrogeräte zählen nicht (Mixer, Pürierstab, Toaster); Geschirr und Besteck zum Essen nicht (Teller, Gabel); Töpfe, Pfannen und Backformen zählen.',
    sb: '„Löffel“ → zu ungenau' },

  { key: 'f-stern', cat: 'wissen', fam: 'stern', kind: 'name', pool: 'daily', wk: ['Stern'], wkFirst: true,
    q: 'Nenne einen Stern mit eigenem Namen (außer der Sonne)',
    a: `Sirius
Polarstern | Polaris
Beteigeuze | Betelgeuse
Rigel
Wega | Vega
Arktur | Arcturus
Kapella | Capella
Aldebaran
Antares
Spica
Deneb
Atair | Altair
Alpha Centauri | Rigil Kentaurus | Toliman
Proxima Centauri
Prokyon | Procyon
Pollux
Kastor | Castor
Regulus
Canopus
Achernar
Fomalhaut
Mira
Algol
Bellatrix
Alnitak
Alnilam
Mintaka
Mizar
Alkor
Dubhe
Merak
Alioth
Barnards Pfeilstern | Barnards Stern
Eta Carinae
Tau Ceti
Epsilon Eridani
Saiph
Kochab
Thuban
Denebola
Hadar
Albireo
Rasalhague
Shaula
Alphard
Mirach
Schedar
Algieba
Tabbys Stern | KIC 8462852`,
    oiam: 'Thuban', why: 'Vor rund 4.500 Jahren war er der Polarstern – manche Forscher meinen, die Pyramiden seien auf ihn ausgerichtet worden.',
    src: ['de:Liste der hellsten Sterne', 'de:Liste von Sternnamen'], gf: 'Sternbilder und Sternhaufen zählen nicht (Orion, Plejaden); Planeten nicht (Venus = „Abendstern“ zählt nicht); Sonne nicht.',
    sb: '„Abendstern“, „Morgenstern“ → Venus, kein Stern' },

  { key: 'f-boot-schiff', cat: 'technik', fam: 'schiff', kind: 'sache', pool: 'daily', wk: ['Schiff', 'Boot', 'Schiffstyp'],
    q: 'Nenne eine Art von Boot oder Schiff',
    a: `Segelboot
Ruderboot
Kanu
Kajak
Motorboot
Yacht | Jacht
Katamaran
Fähre | Fährschiff
Containerschiff
Tanker | Öltanker @Tanker
Kreuzfahrtschiff
U-Boot
Flugzeugträger
Fregatte
Zerstörer @Zerstörer (Schiffstyp)
Gondel @Gondel (Boot)
Floß
Schlauchboot
Tretboot
Jetski | Wassermotorrad @Wassermotorrad
Dschunke
Galeere
Wikingerschiff | Langschiff @Wikingerschiff
Karavelle
Kogge
Schoner
Trimaran
Hausboot
Kutter
Trawler
Eisbrecher
Schlepper @Schlepper (Schiff)
Barkasse
Dampfer | Dampfschiff @Dampfschiff
Raddampfer
Luftkissenboot | Hovercraft @Luftkissenfahrzeug
Tragflügelboot
Einbaum
Drachenboot
Sampan
Feluke
Dau | Dhau @Dhau
Jolle
Optimist @Optimist (Bootsklasse)
Ketsch
Brigg
Bark @Bark (Schiffstyp)
Frachter | Frachtschiff @Frachtschiff
Seenotrettungskreuzer
Kanonenboot
Schaluppe
Pinasse
Galeone
Korvette
Kreuzer
Schlachtschiff
Lotsenboot
Paddelboot
Stand-Up-Paddle | SUP-Board @Stand-Up-Paddling
Gig @Gig (Boot)
Punt @Punt (Boot)
Kahn | Spreewaldkahn @Kahn (Boot)
Ewer`,
    oiam: 'Ewer', why: 'Ein flacher Segelfrachter der Elbe und Nordseeküste, der bei Ebbe einfach auf dem Watt sitzen bleiben konnte.',
    src: ['de:Liste von Schiffstypen'], gf: 'Surfbretter zählen nicht, Stand-Up-Paddle-Boards schon (gelten als Wasserfahrzeug); berühmte Einzelschiffe (Titanic) zählen nicht.',
    sb: '„Schiff“, „Boot“ → zu ungenau' },

  { key: 'f-raum-haus', cat: 'alltag', fam: 'raum', kind: 'sache', pool: 'daily',
    q: 'Nenne einen Raum in einem Haus oder einer Wohnung',
    a: `Küche
Wohnzimmer
Schlafzimmer
Badezimmer | Bad @Badezimmer #-
Kinderzimmer
Keller
Dachboden | Speicher @Dachboden
Flur | Diele | Gang @Flur (Raum)
Gästezimmer
Arbeitszimmer | Büro @Arbeitszimmer
Esszimmer
Speisekammer
Abstellkammer | Abstellraum @Abstellraum
Waschküche
Hauswirtschaftsraum
Garage
Wintergarten
Ankleidezimmer | Ankleide @Ankleidezimmer
Gäste-WC | Toilette | WC | Klo @Toilette
Treppenhaus
Veranda
Loggia
Hobbyraum
Partykeller
Sauna
Bibliothek
Musikzimmer
Heizungsraum | Heizraum @Heizungsraum
Weinkeller
Vorratskeller
Spielzimmer
Fitnessraum
Heimkino
Salon
Atelier
Boudoir
Vestibül
Kammer
Windfang
Spitzboden
Souterrain
Bügelzimmer
Werkstatt
Frühstücksraum
Herrenzimmer
Rauchsalon
Kaminzimmer
Mädchenzimmer`,
    oiam: 'Windfang', why: 'Der kleine Vorraum hinter der Haustür, der verhindert, dass kalte Luft direkt ins Haus zieht – den hat fast jedes Altbauhaus.',
    src: ['de:Raum (Architektur)'], gf: 'Balkon und Terrasse zählen nicht (keine Räume), Loggia und Wintergarten schon; Garage zählt; Zimmer in Hotels und Schulen nicht.',
    sb: '„Zimmer“ → zu ungenau' },

  { key: 'f-schuhart', cat: 'alltag', fam: 'schuh', kind: 'sache', pool: 'daily',
    q: 'Nenne eine Schuhart',
    a: `Sneaker | Turnschuh | Turnschuhe @Sneaker
Stiefel
Sandale | Sandalen @Sandale
Pumps
High Heels | Stöckelschuhe @Stöckelschuh
Ballerina @Ballerina (Schuh)
Slipper @Slipper (Schuh)
Loafer
Mokassin | Mokassins @Mokassin
Gummistiefel
Hausschuh | Hausschuhe | Pantoffel | Puschen @Hausschuh
Flip-Flops | Flip-Flop | Zehensandale @Zehensandale
Clogs | Clog @Clog
Espadrilles | Espadrille @Espadrille
Chelsea Boots | Chelsea-Boot @Chelsea Boot
Oxford @Oxford (Schuh)
Derby @Derby (Schuh)
Budapester
Brogue
Wanderschuh | Wanderschuhe @Wanderschuh
Bergschuh | Bergstiefel @Bergschuh
Skischuh | Skistiefel @Skischuh
Fußballschuh | Stollenschuh @Fußballschuh
Spikes @Spikes (Schuh)
Ballettschuh | Spitzenschuh @Spitzenschuh
Steppschuh
Plateauschuh | Plateauschuhe @Plateauschuh
Keilabsatz | Wedges @Keilabsatz
Pantolette | Pantoletten @Pantolette
Mules
Badeschuh | Badelatschen @Badeschuh
Holzschuh | Klompen @Holzschuh
Moon Boots | Moonboots
Cowboystiefel
Overknees | Overknee-Stiefel @Overknee-Stiefel
Stiefelette
Ugg Boots | Uggs | Lammfellstiefel @UGG (Marke)
Mary Janes | Spangenschuh @Spangenschuh
Schnürschuh | Schnürschuhe @Schnürschuh
Sicherheitsschuh | Arbeitsschuh @Sicherheitsschuh
Kletterschuh
Laufschuh | Joggingschuh @Laufschuh
Golfschuh
Bowlingschuh
Tanzschuh
Lackschuh
Haferlschuh
Opanken
Babuschen | Babusche @Babusche
Galoschen | Galosche @Galosche
Zehenschuh | Barfußschuh @Barfußschuh
Sabot @Sabot (Schuh)`,
    oiam: 'Babuschen', why: 'Orientalische Lederpantoffeln ohne Fersenkappe – in manchen Gegenden heißen Hausschuhe bis heute so.',
    src: ['de:Liste von Schuharten'], gf: 'Marken zählen nicht (Nike, Birkenstock), außer der Name ist zur Schuhart geworden (Uggs, Moon Boots); Socken und Strümpfe nicht.',
    sb: '„Schuh“ → zu ungenau' },
];
