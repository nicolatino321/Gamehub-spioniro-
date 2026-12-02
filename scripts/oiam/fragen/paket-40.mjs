// Paket 40 – freier Pool: Technik 2 (29.11.2026)
export default [
  { key: 'f-fahrzeugtyp', cat: 'technik', fam: 'fahrzeug', kind: 'sache', pool: 'frei',
    q: 'Nenne eine Fahrzeugart für die Straße (keine Marke)',
    a: `Auto | Pkw @Personenkraftwagen
Bus | Omnibus @Omnibus
Lkw | Lastwagen | Laster @Lastkraftwagen
Motorrad
Fahrrad
Motorroller | Roller @Motorroller
Traktor | Trecker @Traktor
Wohnmobil
Wohnwagen
Taxi
Krankenwagen | Rettungswagen @Rettungswagen
Feuerwehrauto | Löschfahrzeug @Löschfahrzeug
Polizeiauto | Streifenwagen @Funkstreifenwagen
Müllauto | Müllwagen @Müllfahrzeug
Bagger
Betonmischer | Fahrmischer @Fahrmischer
Gabelstapler
Mähdrescher
Quad
Trike
Segway
E-Scooter | Elektroroller @E-Scooter
Tandem
Lastenrad | Lastenfahrrad @Lastenfahrrad
Rikscha
Kutsche
Pick-up | Pickup @Pick-up
Cabrio | Cabriolet @Cabriolet
Limousine
Kombi | Kombi-Kraftwagen @Kombinationskraftwagen
SUV
Kleinbus
Reisebus
Doppeldeckerbus
Gelenkbus
Sattelzug | Sattelschlepper @Sattelzug
Tanklaster | Tankwagen @Tankwagen
Abschleppwagen
Streufahrzeug | Streuwagen @Streufahrzeug
Kehrmaschine
Leichenwagen
Monstertruck
Gokart | Go-Kart
Moped
Mofa
Seifenkiste
Planierraupe | Bulldozer @Planierraupe
Radlader
Muldenkipper | Kipper @Muldenkipper
Pistenraupe | Pistenbully @Pistenraupe
Velomobil`,
    oiam: 'Velomobil', why: 'Ein vollverkleidetes Liegerad, das wie ein kleines Raumschiff aussieht – mit Muskelkraft schafft es über 50 km/h.',
    src: ['de:Kraftfahrzeug', 'de:Straßenfahrzeug'], gf: 'Schienenfahrzeuge zählen nicht (Straßenbahn, Zug); Karosserieformen zählen (Cabrio, Kombi, SUV); Marken nicht (Unimog als Marke – abgelehnt).',
    sb: '„Wagen“ → zu ungenau' },

  { key: 'f-schiff-beruehmt', cat: 'geschichte', fam: 'schiff-name', kind: 'name', pool: 'frei', wk: ['Schiff'], wkFirst: true,
    q: 'Nenne ein berühmtes Schiff (echt oder aus Büchern und Filmen)',
    a: `Titanic
Gorch Fock
Mayflower
Santa María | Santa Maria
Bounty
Queen Mary 2
Arche Noah | Arche @Arche Noah
Black Pearl
Nautilus
Bismarck @Bismarck (Schiff, 1940)
Tirpitz
HMS Victory | Victory @HMS Victory
Cutty Sark
Vasa | Wasa @Vasa (Schiff)
Andrea Doria
Lusitania
Wilhelm Gustloff
Costa Concordia
Exxon Valdez
Rainbow Warrior
Kon-Tiki
Endeavour @HMS Endeavour
Beagle @HMS Beagle
Fram
Endurance @Endurance (Schiff)
Pamir
Passat @Passat (Schiff)
Rickmer Rickmers
Cap San Diego
Queen Elizabeth 2 | QE2
Mary Rose
Golden Hind
Batavia @Batavia (Schiff)
Graf Spee | Admiral Graf Spee
Prinz Eugen
Enterprise | USS Enterprise
Yamato
Panzerkreuzer Potemkin | Potemkin @Potjomkin (Schiff)
Aurora @Aurora (Schiff)
USS Arizona
Sea Cloud
Flying Dutchman | Fliegender Holländer @Fliegender Holländer
Pequod
Argo @Argo (Schiff)
Seute Deern
Bremen @Bremen (Schiff, 1929)
Mary Celeste
Hanse-Kogge | Bremer Kogge @Bremer Kogge`,
    oiam: 'Pequod', why: 'Kapitän Ahabs Walfänger in „Moby Dick“ – sein Steuermann Starbuck gab der Kaffeekette den Namen.',
    src: ['de:Liste bekannter Schiffe'], gf: 'Schiffstypen zählen nicht (Fregatte); Raumschiffe nicht (Enterprise als Flugzeugträger zählt); Reedereien nicht (Hapag-Lloyd).',
    sb: '„Enterprise“ zählt als US-Flugzeugträger' },

  { key: 'f-bruecke', cat: 'geo', fam: 'bauwerk-bruecke', kind: 'name', pool: 'frei', wk: ['Brücke'], wkFirst: true,
    q: 'Nenne eine berühmte Brücke',
    a: `Golden Gate Bridge
Tower Bridge
Brooklyn Bridge
Ponte Vecchio
Rialtobrücke | Rialto
Karlsbrücke
Hohenzollernbrücke
Köhlbrandbrücke
Glienicker Brücke
Oberbaumbrücke
Rendsburger Hochbrücke
Fehmarnsundbrücke
Øresundbrücke | Öresundbrücke
Viaduc de Millau | Millau-Viadukt @Viaduc de Millau
Seufzerbrücke
Pont du Gard
Pont Neuf
Sydney Harbour Bridge
Kapellbrücke
Bosporus-Brücke
Akashi-Kaikyō-Brücke | Akashi-Kaikyo-Brücke
Forth Bridge
Göltzschtalbrücke
Müngstener Brücke
Steinerne Brücke | Steinerne Brücke Regensburg @Steinerne Brücke (Regensburg)
Alte Brücke Heidelberg | Karl-Theodor-Brücke @Alte Brücke (Heidelberg)
Krämerbrücke
Rakotzbrücke
Kettenbrücke | Széchenyi-Kettenbrücke @Széchenyi-Kettenbrücke
Stari Most | Brücke von Mostar @Stari most
Engelsbrücke | Ponte Sant’Angelo
Brücke von Remagen | Ludendorff-Brücke @Ludendorff-Brücke
Vasco-da-Gama-Brücke
Ponte 25 de Abril
Große-Belt-Brücke | Storebæltbrücke @Storebæltsbroen
Millennium Bridge @Millennium Bridge (London)
Hamburger Elbbrücken | Elbbrücken @Elbbrücken
Kniebrücke
Pont Alexandre III
Ha’penny Bridge | Hapenny Bridge
Tsing-Ma-Brücke
Hängebrücke Highline 179 | Highline 179
Maximiliansbrücke
Kaiser-Wilhelm-Brücke @Kaiser-Wilhelm-Brücke (Wilhelmshaven)
Sunshine Skyway Bridge
Golden Bridge | Cầu Vàng @Cầu Vàng`,
    oiam: 'Ha’penny Bridge', why: 'Eine gusseiserne Fußgängerbrücke in Dublin – früher kostete das Überqueren einen halben Penny.',
    src: ['de:Liste von Brücken'], gf: 'Viadukte und Aquädukte zählen (Pont du Gard); Fähren nicht; „Hängebrücke“ allein zu ungenau.',
    sb: '„Elbbrücke“ → zählt als Hamburger Elbbrücken' },

  { key: 'f-turm', cat: 'geo', fam: 'bauwerk-turm', kind: 'name', pool: 'frei', wk: ['Turm', 'Fernsehturm'], wkFirst: true,
    q: 'Nenne einen berühmten Turm (Fernsehturm, Glockenturm, Aussichtsturm …)',
    a: `Eiffelturm | Tour Eiffel
Schiefer Turm von Pisa | Turm von Pisa | Schiefer Turm
Big Ben | Elizabeth Tower
CN Tower
Berliner Fernsehturm | Fernsehturm Berlin
Tokyo Skytree | Skytree
Space Needle
Turm zu Babel | Turmbau zu Babel @Turmbau zu Babel
Funkturm Berlin | Funkturm
Olympiaturm
Rheinturm
Heinrich-Hertz-Turm
Florianturm
Stuttgarter Fernsehturm | Fernsehturm Stuttgart
Ostankino-Turm | Ostankino
Oriental Pearl Tower | Fernsehturm Shanghai
Canton Tower
Sky Tower @Sky Tower (Auckland)
Torre de Belém | Turm von Belém
Torre del Oro
Giralda
Galataturm
Zytglogge
Wasserturm Mannheim @Wasserturm (Mannheim)
Einsteinturm
Campanile di San Marco | Markusturm
Asinelli-Turm | Torre degli Asinelli @Torre degli Asinelli
Leuchtturm Roter Sand | Roter Sand @Leuchtturm Roter Sand
Pharos von Alexandria | Leuchtturm von Alexandria @Pharos von Alexandria
Herkulesturm | Torre de Hércules
Tour Montparnasse | Montparnasse-Turm
Fernmeldeturm Nürnberg | Nürnberger Ei @Fernmeldeturm Nürnberg
Europaturm | Ginnheimer Spargel @Europaturm (Frankfurt am Main)
Jahrtausendturm @Jahrtausendturm (Magdeburg)
Kölner Colonius | Colonius
Hamburger Michel | Michel @Hauptkirche Sankt Michaelis (Hamburg)
Ulmer Münster
Lange Anna
Perlach | Perlachturm @Perlachturm
Milad Tower
Kiek in de Kök`,
    oiam: 'Kiek in de Kök', why: 'Ein Wehrturm in Tallinn, dessen Name „Guck in die Küche“ bedeutet – von oben konnten die Wachen in die Küchen der Bürger schauen.',
    src: ['de:Liste der höchsten Türme'], gf: 'Kirchtürme zählen, wenn als Turm berühmt (Ulmer Münster, Michel); Hochhäuser nicht (Burj Khalifa); erfundene Türme nicht.',
    sb: '„Fernsehturm“ = Berliner Fernsehturm' },

  { key: 'f-energiequelle', cat: 'technik', fam: 'energie', kind: 'sache', pool: 'frei',
    q: 'Nenne eine Energiequelle oder Art der Stromerzeugung',
    a: `Sonnenenergie | Solarenergie | Solar | Photovoltaik @Sonnenenergie
Windkraft | Windenergie @Windenergie
Wasserkraft
Kohle | Kohlekraft @Kohlekraftwerk
Atomkraft | Kernenergie | Kernkraft @Kernenergie
Erdgas | Gas @Erdgas
Erdöl | Öl @Erdöl
Biogas
Geothermie | Erdwärme @Geothermie
Biomasse
Gezeitenkraft | Gezeitenkraftwerk @Gezeitenkraftwerk
Wellenkraft | Wellenkraftwerk @Wellenkraftwerk
Holz @Brennholz
Wasserstoff
Kernfusion
Braunkohle
Steinkohle
Torf
Müllverbrennung | Müllheizkraftwerk @Müllverbrennungsanlage
Pumpspeicherkraftwerk | Pumpspeicher @Pumpspeicherkraftwerk
Osmosekraftwerk
Solarthermie
Brennstoffzelle
Muskelkraft
Dynamo
Uran
Aufwindkraftwerk
Meereswärmekraftwerk
Blockheizkraftwerk | BHKW
Pellets | Holzpellets @Holzpellet
Biodiesel
Ethanol | Bioethanol @Bioethanol
Methan
Wärmepumpe`,
    oiam: 'Osmosekraftwerk', why: 'Es gewinnt Strom aus dem Unterschied zwischen Salz- und Süßwasser an Flussmündungen – 2009 ging in Norwegen ein Testkraftwerk ans Netz.',
    src: ['de:Energieträger', 'de:Kraftwerk'], gf: 'Speicher zählen nur als Kraftwerk (Pumpspeicher); Strom selbst nicht; Akkus nicht; Wärmepumpe zählt (nutzt Umweltwärme).',
    sb: '„Erneuerbare Energien“ → zu ungenau' },

  { key: 'f-werkstoff', cat: 'technik', fam: 'material', kind: 'sache', pool: 'frei',
    q: 'Nenne einen Werkstoff oder ein Material (Holz, Metall, Kunststoff …)',
    a: `Holz
Eisen
Stahl
Aluminium
Kupfer
Glas
Kunststoff | Plastik @Kunststoff
Beton
Ziegel | Backstein @Ziegel
Stein | Naturstein @Naturstein
Papier
Pappe
Leder
Gummi
Keramik
Porzellan
Ton @Ton (Bodenart)
Kork
Carbon | Kohlefaser | Kohlefaserverstärkter Kunststoff @Kohlenstofffaserverstärkter Kunststoff
Titan
Messing
Bronze
Silikon
Styropor
Plexiglas | Acrylglas @Polymethylmethacrylat
Teflon
Kevlar
Nylon
PVC | Polyvinylchlorid @Polyvinylchlorid
Gips
Lehm
Bambus
Rattan
Bast
Wachs
Asbest
Graphen
Linoleum
Laminat
Spanplatte
Sperrholz
Gusseisen
Edelstahl
Zinn
Marmor
Granit
Filz
Schaumstoff
Glasfaser
Bakelit
Zellophan | Cellophan @Zellglas
Rigips | Gipskarton @Gipskartonplatte
Corian
Aerogel`,
    oiam: 'Bakelit', why: 'Der erste vollsynthetische Kunststoff (1907) – aus ihm waren alte schwarze Telefone, Radios und Steckdosen.',
    src: ['de:Werkstoff'], gf: 'Chemische Elemente zählen, wenn als Werkstoff genutzt (Kupfer, Titan); Lebensmittel nicht; Stoffe für Kleidung zählen nur allgemein (Leder, Filz).',
    sb: '„Metall“ → zu ungenau' },

  { key: 'f-roboter', cat: 'kultur', fam: 'roboter', kind: 'name', pool: 'frei', mess: ['wiki', 'ngram'],
    q: 'Nenne einen berühmten Roboter (aus Film, Serie, Spiel oder Wirklichkeit)',
    a: `R2-D2 | R2D2
C-3PO | C3PO
WALL·E | Wall-E | WALL-E | Wall E
Terminator
Data @Data (Star Trek)
RoboCop | Robocop
Baymax
Bender @Bender (Futurama)
Optimus Prime
Bumblebee @Bumblebee (Transformers)
Marvin @Marvin (Per Anhalter durch die Galaxis)
Nummer 5 | Johnny 5 @Nummer 5 lebt!
Asimo
Sophia @Sophia (Roboter)
Pepper @Pepper (Roboter)
Atlas @Atlas (Roboter)
Spot @Spot (Roboter)
Aibo
Astro Boy
Doraemon
HAL 9000
Robby der Roboter | Robby
Maria @Maria (Metropolis)
K-2SO
BB-8
T-1000
Daleks | Dalek
Cybermen
Robbi | Robbi, Tobbi und das Fliewatüüt @Robbi, Tobbi und das Fliewatüüt
KITT
Ultron
Vision @Vision (Marvel Comics)
J.A.R.V.I.S. | Jarvis
Mega Man
GLaDOS
Claptrap
Kryten
Mechagodzilla
Der Eiserne Riese | Iron Giant @Der Gigant aus dem All
Chappie
Gort
Elektro @Elektro (Roboter)`,
    oiam: 'Elektro', why: 'Ein 2,10 Meter großer Roboter der Weltausstellung 1939: Er konnte sprechen, Luftballons aufblasen und Zigaretten rauchen.',
    src: ['de:Liste fiktiver Roboter'], gf: 'Computer ohne Körper zählen (HAL 9000, Jarvis – Grenzfall angenommen); Cyborgs zählen (RoboCop); Industrieroboter-Hersteller nicht (Kuka).',
    sb: '„Transformers“ → zu ungenau' },
];
