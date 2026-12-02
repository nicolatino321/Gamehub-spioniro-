// Paket 70 – freier Pool: Geografie (29.11.2026, Auffüllen auf 500)
export default [
  { key: 'f-stadtteil-muenchen', cat: 'geo', fam: 'stadtteil-muenchen', kind: 'name', pool: 'frei', wkPat: ['{} (München)', 'München-{}'],
    q: 'Nenne einen Stadtteil oder Stadtbezirk von München',
    a: `Schwabing
Maxvorstadt
Haidhausen
Bogenhausen
Sendling
Neuhausen | Neuhausen-Nymphenburg @Neuhausen (München)
Nymphenburg
Pasing
Giesing | Obergiesing | Untergiesing @Obergiesing
Au | Au (München) @Au (München)
Lehel
Isarvorstadt
Glockenbachviertel
Ludwigsvorstadt
Westend | Westend (München) @Westend (München)
Schwanthalerhöhe
Milbertshofen
Moosach
Feldmoching
Hasenbergl
Freimann
Trudering
Riem
Berg am Laim
Ramersdorf
Perlach
Neuperlach
Harlaching
Thalkirchen
Obersendling
Solln
Forstenried
Fürstenried
Hadern
Laim
Aubing
Lochhausen
Langwied
Allach
Untermenzing
Obermenzing
Englschalking
Daglfing
Johanneskirchen
Oberföhring
Denning
Zamdorf
Messestadt Riem
Waldtrudering
Fasangarten
Am Hart
Ludwigsfeld
Fröttmaning
Blumenau
Waldperlach
Kieferngarten
Lerchenau
Altstadt | Altstadt-Lehel @Altstadt (München)
Schlachthofviertel
Werksviertel
Arabellapark
Parkstadt Schwabing`,
    oiam: 'Fasangarten', why: 'Ein kleiner Stadtteil im Münchner Südosten, benannt nach einer kurfürstlichen Fasanenzucht des 18. Jahrhunderts.',
    src: ['de:Liste der Stadtbezirke und Stadtteile Münchens'], gf: 'Stadtbezirke, Stadtteile und bekannte Viertel Münchens; Parks und Plätze (Olympiapark, Theresienwiese) zählen nicht; Vororte außerhalb der Stadtgrenze (Unterföhring, Grünwald) zählen nicht.',
    sb: '„Innenstadt“ → zu ungenau' },

  { key: 'f-stadtteil-koeln', cat: 'geo', fam: 'stadtteil-koeln', kind: 'name', pool: 'frei', wkPat: ['Köln-{}', '{} (Köln)'], wkFirst: true,
    q: 'Nenne einen Stadtteil oder ein Viertel von Köln',
    a: `Ehrenfeld
Nippes
Deutz
Lindenthal
Sülz
Kalk
Mülheim | Köln-Mülheim @Köln-Mülheim
Porz
Chorweiler
Rodenkirchen
Altstadt-Nord
Altstadt-Süd
Neustadt-Nord
Neustadt-Süd
Bayenthal
Marienburg | Marienburg (Köln) @Köln-Marienburg
Riehl
Bickendorf
Bocklemünd
Braunsfeld
Müngersdorf
Junkersdorf
Weiden | Weiden (Köln) @Köln-Weiden
Lövenich
Longerich
Niehl
Merheim
Brück
Rath/Heumar | Rath | Heumar @Köln-Rath/Heumar
Höhenhaus
Dellbrück
Holweide
Buchheim
Buchforst
Vingst
Höhenberg
Ostheim
Humboldt/Gremberg | Gremberg @Köln-Humboldt/Gremberg
Poll
Zollstock
Raderthal
Raderberg
Sürth
Weiß | Weiss @Köln-Weiß
Godorf
Rondorf
Hahnwald
Bilderstöckchen
Weidenpesch
Mauenheim
Neuehrenfeld
Vogelsang
Ossendorf
Klettenberg
Belgisches Viertel
Severinsviertel | Vringsveedel @Severinsviertel
Kwartier Latäng | Kwartier Lateng | Studentenviertel @Kwartier Latäng
Agnesviertel
Eigelstein | Eigelsteinviertel @Eigelstein
Martinsviertel @-
Rheinauhafen
Esch | Esch/Auweiler @Köln-Esch/Auweiler
Worringen
Libur
Wahn
Zündorf
Ensen
Westhoven
Finkenberg
Gremberghoven
Eil
Grengel
Urbach
Elsdorf
Lind
Wahnheide
Immendorf
Meschenich
Widdersdorf
Bocklemünd/Mengenich | Mengenich
Merkenich
Fühlingen
Seeberg
Heimersdorf
Lindweiler
Pesch
Volkhoven/Weiler
Blumenberg
Roggendorf/Thenhoven
Langel
Neubrück
Dünnwald
Stammheim
Flittard`,
    oiam: 'Libur', why: 'Der südlichste und kleinste Stadtteil Kölns – ein Dorf mit rund 1.000 Einwohnern zwischen Feldern, weit weg vom Dom.',
    src: ['https://www.stadt-koeln.de/politik-und-verwaltung/statistik/kleinraeumige-statistiken', 'de:Liste der Stadtteile von Köln'], gf: 'Stadtteile, Stadtbezirke und bekannte Veedel Kölns; Sehenswürdigkeiten (Dom) zählen nicht; Nachbarstädte (Leverkusen, Hürth) zählen nicht.',
    sb: '„Altstadt“, „Neustadt“, „Innenstadt“ → zu ungenau' },

  { key: 'f-stadtteil-wien', cat: 'geo', fam: 'stadtteil-wien', kind: 'name', pool: 'frei', wkPat: ['{} (Wien)', 'Wien-{}'],
    q: 'Nenne einen Bezirk oder ein Grätzel (Viertel) von Wien',
    a: `Innere Stadt | 1. Bezirk @Innere Stadt (Wien)
Leopoldstadt | 2. Bezirk @Leopoldstadt
Landstraße | 3. Bezirk @Landstraße (Wien)
Wieden | 4. Bezirk @Wieden (Wien)
Margareten | 5. Bezirk @Margareten
Mariahilf | 6. Bezirk @Mariahilf
Neubau | 7. Bezirk @Neubau (Wien)
Josefstadt | 8. Bezirk @Josefstadt
Alsergrund | 9. Bezirk @Alsergrund
Favoriten | 10. Bezirk @Favoriten
Simmering | 11. Bezirk @Simmering
Meidling | 12. Bezirk @Meidling
Hietzing | 13. Bezirk @Hietzing
Penzing | 14. Bezirk @Penzing (Wien)
Rudolfsheim-Fünfhaus | 15. Bezirk @Rudolfsheim-Fünfhaus
Ottakring | 16. Bezirk @Ottakring
Hernals | 17. Bezirk @Hernals
Währing | 18. Bezirk @Währing
Döbling | 19. Bezirk @Döbling
Brigittenau | 20. Bezirk @Brigittenau
Floridsdorf | 21. Bezirk @Floridsdorf
Donaustadt | 22. Bezirk @Donaustadt
Liesing | 23. Bezirk @Liesing (Wien)
Grinzing
Nußdorf | Nussdorf @Nußdorf (Wien)
Heiligenstadt | Heiligenstadt (Wien) @Heiligenstadt (Wien)
Kagran
Stammersdorf
Neustift am Walde
Sievering
Oberlaa
Kaisermühlen
Aspern
Essling | Eßling @Essling (Wien)
Breitensee
Hütteldorf
Spittelberg
Freihausviertel
Brunnenviertel
Seestadt Aspern | Seestadt @Seestadt Aspern
Erdberg
Gumpendorf
Lainz
Mauer | Mauer (Wien) @Mauer (Wien)
Rodaun
Atzgersdorf
Inzersdorf
Kaiserebersdorf
Stadlau
Hirschstetten
Jedlesee
Strebersdorf
Kahlenbergerdorf
Salmannsdorf
Dornbach
Neuwaldegg
Ober St. Veit
Unter St. Veit
Hacking
Speising
Karmeliterviertel
Nordbahnviertel
Sonnwendviertel
Stuwerviertel
Servitenviertel
Botschaftsviertel @-`,
    oiam: 'Kahlenbergerdorf', why: 'Ein winziger Ortsteil am Fuß des Leopoldsbergs mit nur rund 200 Einwohnern – ein Weinbauerndorf mitten in der Millionenstadt.',
    src: ['de:Wiener Gemeindebezirke', 'de:Liste der Bezirksteile Wiens'], gf: 'Gemeindebezirke (Name oder Nummer), Bezirksteile und bekannte Grätzel Wiens; Sehenswürdigkeiten (Schönbrunn, Prater) zählen nicht; Umlandgemeinden zählen nicht.',
    sb: '„Innenstadt“, „Bezirk“ → zu ungenau' },

  { key: 'f-meerenge', cat: 'geo', fam: 'meerenge', kind: 'name', pool: 'frei',
    q: 'Nenne eine Meerenge (eine schmale Wasserstraße zwischen zwei Landmassen)',
    a: `Straße von Gibraltar | Gibraltar @Straße von Gibraltar
Bosporus
Ärmelkanal | Englischer Kanal @Ärmelkanal
Beringstraße
Straße von Hormus | Hormus @Straße von Hormus
Magellanstraße
Drakestraße | Drake-Passage @Drakestraße
Dardanellen
Straße von Messina
Öresund | Oresund @Øresund
Skagerrak
Kattegat
Fehmarnbelt
Großer Belt
Kleiner Belt
Straße von Malakka | Malakka @Straße von Malakka
Straße von Dover
Bab al-Mandab
Taiwanstraße | Formosastraße @Taiwanstraße
Koreastraße
Tsugaru-Straße
Cookstraße
Bass-Straße
Torres-Straße
Davisstraße
Dänemarkstraße
Hudsonstraße
Floridastraße
Straße von Bonifacio
Straße von Otranto
Straße von Kertsch
Sundastraße
Lombokstraße
Straße von Mosambik | Kanal von Mosambik @Straße von Mosambik
Palkstraße
Straße von Sizilien
Nordkanal | North Channel @Nordkanal (Irland)
The Minch | Minch @The Minch
Solent
Pentland Firth
Juan-de-Fuca-Straße
Belle-Isle-Straße
Cabotstraße
Le-Maire-Straße
Fehmarnsund
Strelasund
Hellespont @-
Straße von Tiran
Nares-Straße
La-Pérouse-Straße
Tatarensund
Makassarstraße
Straße von Singapur
Golden Gate | Golden-Gate-Meerenge @Golden Gate (Meerenge)`,
    oiam: 'Le-Maire-Straße', why: 'Eine Meerenge an der Südspitze Feuerlands, 1616 von Jacob Le Maire entdeckt – auf derselben Reise, auf der Kap Hoorn seinen Namen bekam.',
    src: ['de:Liste von Meerengen'], gf: 'Natürliche Meerengen, Sunde und Kanäle zwischen Landmassen; künstliche Kanäle (Suez, Panama) zählen nicht; Buchten und Golfe zählen nicht; Hellespont zählt als alter Name der Dardanellen.',
    sb: '„Kanal“, „Belt“ → zu ungenau' },

  { key: 'f-halbinsel', cat: 'geo', fam: 'halbinsel', kind: 'name', pool: 'frei',
    q: 'Nenne eine Halbinsel (egal wo auf der Welt)',
    a: `Iberische Halbinsel | Iberien @Iberische Halbinsel
Apenninhalbinsel | Italienische Halbinsel @Apenninhalbinsel
Balkanhalbinsel | Balkan @Balkanhalbinsel
Skandinavische Halbinsel | Skandinavien @Skandinavische Halbinsel
Krim
Jütland
Arabische Halbinsel
Sinai | Sinai-Halbinsel @Sinai-Halbinsel
Koreanische Halbinsel | Korea @Koreanische Halbinsel
Kamtschatka
Florida
Yucatán | Yucatan @Yucatán-Halbinsel
Niederkalifornien | Baja California @Niederkalifornien
Malaiische Halbinsel | Malakka-Halbinsel @Malaiische Halbinsel
Indochina | Hinterindien @Indochina
Peloponnes
Chalkidiki
Istrien
Bretagne
Cotentin
Cornwall
Kola | Halbinsel Kola @Kola (Halbinsel)
Taimyr | Taimyrhalbinsel @Taimyrhalbinsel
Jamal | Jamal-Halbinsel @Jamal (Halbinsel)
Labrador | Labrador-Halbinsel @Labrador-Halbinsel
Gaspésie | Gaspé @Gaspésie
Antarktische Halbinsel
Kap-York-Halbinsel | Cape York @Kap-York-Halbinsel
Eyre-Halbinsel
Fischland-Darß-Zingst | Darß @Fischland-Darß-Zingst
Mönchgut
Eiderstedt
Angeln | Angeln (Halbinsel) @Angeln (Region)
Schwansen
Gallipoli | Gelibolu @Halbinsel Gelibolu
Kleinasien | Anatolien @Kleinasien
Katar
Musandam
Somali-Halbinsel | Horn von Afrika @Horn von Afrika
Kaphalbinsel
Dekkan | Dekkan-Plateau @Dekkan
Shandong-Halbinsel
Liaodong-Halbinsel
Izu-Halbinsel | Izu @Izu-Halbinsel
Valdés | Península Valdés @Península Valdés
Guajira-Halbinsel | La Guajira @Guajira-Halbinsel
Osa-Halbinsel
Nicoya-Halbinsel | Nicoya @Nicoya-Halbinsel
Samaná-Halbinsel
Delmarva-Halbinsel | Delmarva @Delmarva-Halbinsel
Cape Cod
Olympic-Halbinsel | Olympic Peninsula @Olympic-Halbinsel
Kenai-Halbinsel
Seward-Halbinsel
Alaska-Halbinsel
Wittow
Zudar
Halbinsel Höri | Höri @Höri
Bodanrück
Mettnau
Halbinsel Wustrow | Wustrow @Wustrow (Halbinsel)
Sorrentinische Halbinsel | Sorrent @Sorrentinische Halbinsel
Gargano
Salento
Kalabrien
Hela | Halbinsel Hela @Hela (Halbinsel)
Kurische Nehrung`,
    oiam: 'Bodanrück', why: 'Die bewaldete Halbinsel zwischen Überlinger See und Untersee am Bodensee – auf ihrer Spitze liegt die Stadt Konstanz.',
    src: ['de:Liste von Halbinseln'], gf: 'Halbinseln und Landzungen (auch Nehrungen); Länder zählen, wenn sie eine Halbinsel sind (Katar, Florida als Halbinsel); Kontinente zählen nicht.',
    sb: '„Landzunge“, „Kap“ → zu ungenau' },
]
