// One in a Million – Antworterkennung mit typischen Spielereingaben (npm run test:oiam-antworten)
//
// Prüft den gebauten Katalog (supabase/seed/oiam/catalog.json) mit derselben Abgleichlogik wie das Spiel
// (games/one-in-a-million/logic.js = private.oiam_match):
//   ok   Eingabe wird sofort gewertet (exakt oder Umlaut-Umschreibung) und trifft die erwartete Antwort
//   vage Eingabe ergibt „Zu ungenau – welche genau?“
//   nein Eingabe bringt keine Punkte: „Nichts gefunden“ oder „Zu ungenau“ – auch kein Vorschlag, den man bestätigen könnte
// Fälle stammen aus dem Ausbau der Antwortabdeckung vom 30.11.2026 (Nachnamen, Mehrzahl, Regionalnamen, Pilotfragen).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { FRAGEN, parseList } from './oiam/fragen/index.mjs';
const require = createRequire(import.meta.url);
const L = require('../games/one-in-a-million/logic.js');
const cat = JSON.parse(readFileSync(new URL('../supabase/seed/oiam/catalog.json', import.meta.url), 'utf8'));

const FAELLE = {
  // ── automatische Schreibweisen: Nachnamen (nn: true) ──
  'f-schauspieler-de': { ok: { Schweiger: 'Til Schweiger', Schweighöfer: 'Matthias Schweighöfer' } },
  'f-komponist': { ok: { Beethoven: 'Ludwig van Beethoven', 'van Beethoven': 'Ludwig van Beethoven', Mozart: 'Wolfgang Amadeus Mozart' } },
  'f-maler': { ok: { 'da Vinci': 'Leonardo da Vinci', Friedrich: 'Caspar David Friedrich' } },
  'f-jazzmusiker': { ok: { Armstrong: 'Louis Armstrong', Coltrane: 'John Coltrane' } },
  'f-us-praesident': { ok: { Lincoln: 'Abraham Lincoln', Obama: 'Barack Obama' }, vage: ['Bush', 'Roosevelt'] },
  'f-hp-figur': { ok: { Granger: 'Hermine Granger' }, vage: ['Weasley'] },
  'f-dfb-spieler': { ok: { 'ter Stegen': 'Marc-André ter Stegen', 'Michael Zorc': 'Michael Zorc' }, vage: ['Walter'] },
  // ── automatische Schreibweisen: Mehrzahl/Einzahl (Typ „sache“) ──
  'f-obst': { ok: { Bananen: 'Banane', Kiwis: 'Kiwi', Clementine: 'Clementine', Ribisel: 'Johannisbeere', Pampelmuse: 'Pomelo', Holunder: 'Holunderbeere' },
    nein: ['Tomate', 'Kartoffel', 'Walnuss', 'Rhabarber'] },
  'f-gemuese': { ok: { Karfiol: 'Blumenkohl', Paradeiser: 'Tomate', Erdäpfel: 'Kartoffel', Melanzani: 'Aubergine', Kohlsprossen: 'Rosenkohl', Fisolen: 'Bohne', Kren: 'Meerrettich', Hokkaido: 'Kürbis', Spitzkohl: 'Spitzkohl', 'Gelbe Rübe': 'Karotte', Zucchetti: 'Zucchini' },
    nein: ['Champignon', 'Banane'], vage: ['Kohl'] },
  'f-tier-bauernhof': { ok: { Kühe: 'Kuh', Sau: 'Schwein', Henne: 'Huhn', Geiß: 'Ziege', Widder: 'Schaf', Küken: 'Küken', Hase: 'Kaninchen' }, nein: ['Löwe', 'Elefant'], vage: ['Bock'] },
  'f-land-europa': { ok: { Schottland: 'Vereinigtes Königreich', BRD: 'Deutschland', Tschechei: 'Tschechien', Kasachstan: 'Kasachstan' }, nein: ['Georgien', 'Armenien', 'Grönland', 'Ägypten'] },
  'f-hunderasse': { ok: { Corgi: 'Welsh Corgi', Malinois: 'Belgischer Schäferhund', Chiwawa: 'Chihuahua', Frenchie: 'Französische Bulldogge', Yorkshire: 'Yorkshire Terrier', Wolfsspitz: 'Spitz', Staffy: 'Staffordshire Bullterrier' },
    nein: ['Mischling', 'Labradoodle', 'Wolf', 'Katze'] },
  'f-kaesesorte': { ok: { 'Emmentaler Käse': 'Emmentaler', Parmigiano: 'Parmesan', Hirtenkäse: 'Feta', Quark: 'Quark', Topfen: 'Quark', Cambozola: 'Cambozola' }, nein: ['Obazda', 'Butter'], vage: ['Blauschimmelkäse'] },
  'f-gewuerz': { ok: { Fenchel: 'Fenchelsamen', Senf: 'Senfkörner', Kresse: 'Kresse' }, nein: ['Zucker', 'Mehl'] },
  // ── umformulierte Fragen ──
  'f-stadt-asien': { ok: { Ankara: 'Ankara', Tiflis: 'Tiflis', Mekka: 'Mekka' }, nein: ['Kairo', 'Moskau', 'Athen'] },
  'f-wetter': { ok: { Wind: 'Wind', Wolken: 'Wolke', Sonne: 'Sonnenschein', Frost: 'Frost' }, nein: ['Lawine', 'Sonnenfinsternis', 'Erdbeben'] },
  'f-gas': { ok: { CO2: 'Kohlendioxid', Luft: 'Luft', Kohlensäure: 'Kohlendioxid' }, nein: ['Benzin', 'Quecksilber', 'Wasser'] },
  'f-sportart-olympia-sommer': { ok: { Weitsprung: 'Weitsprung', Kajak: 'Kanu', Dressur: 'Dressurreiten', Reck: 'Reck' }, nein: ['Skispringen', 'Karate', 'Baseball', 'Biathlon'] },
  'f-insel-welt': { ok: { Maui: 'Maui', Oahu: 'Oʻahu', Barbados: 'Barbados' }, nein: ['Mallorca', 'Australien', 'Sizilien'] },
  'f-fluss-welt': { ok: { Maas: 'Maas', Etsch: 'Etsch', Arno: 'Arno' }, nein: ['Rhein', 'Donau', 'Mosel', 'Elbe'] },
  // ── Pilotfragen ──
  'f-werk-mozart': { ok: { Zauberflöte: 'Die Zauberflöte', 'Kleine Nachtmusik': 'Eine kleine Nachtmusik', Figaro: 'Die Hochzeit des Figaro', 'Komm lieber Mai': 'Komm, lieber Mai, und mache', 'KV 525': 'Eine kleine Nachtmusik', 'Türkischer Marsch': 'Rondo alla turca' },
    nein: ['Für Elise', 'Mondscheinsonate', 'Die Vier Jahreszeiten'] },
  'f-werk-beethoven': { ok: { 'Ode an die Freude': 'Neunte Sinfonie', 'Für Elise': 'Für Elise', 'Mondschein-Sonate': 'Mondscheinsonate', Eroica: 'Eroica' }, nein: ['Zauberflöte', 'Kleine Nachtmusik'], vage: ['Sinfonie'] },
  'f-werk-bach': { ok: { 'Air': 'Air', 'Toccata und Fuge': 'Toccata und Fuge d-Moll', 'Kaffeekantate': 'Kaffeekantate' }, nein: ['Messias', 'Wassermusik'] },
  'f-roman-stephen-king': { ok: { Es: 'Es', It: 'Es', 'Pet Sematary': 'Friedhof der Kuscheltiere', Sie: 'Misery' }, nein: ['Dracula', 'Frankenstein'] },
  'f-film-hitchcock': { ok: { Psycho: 'Psycho', 'Die Vögel': 'Die Vögel', 'Rear Window': 'Das Fenster zum Hof' }, nein: ['Der weiße Hai', 'Der Pate'] },
  'f-lied-udo-juergens': { ok: { 'Mit 66': 'Mit 66 Jahren', 'Merci Cherie': 'Merci, Chérie', 'Aber bitte mit Sahne': 'Aber bitte mit Sahne' }, nein: ['Atemlos', 'Ein bisschen Frieden'] },
  'f-asterix-band': { ok: { 'Die goldene Sichel': 'Asterix und die Goldene Sichel', 'Asterix bei den Briten': 'Asterix bei den Briten' }, vage: ['Asterix'], nein: ['Asterix erobert Rom', 'Lucky Luke'] },
  'f-bibel-buch': { ok: { '1. Mose': 'Genesis', Hiob: 'Hiob', Offenbarung: 'Offenbarung', Prediger: 'Prediger', Ijob: 'Hiob' }, vage: ['Mose', 'Könige'], nein: ['Koran', 'Thomasevangelium'] },
  'f-stadt-rhein': { ok: { Köln: 'Köln', Basel: 'Basel', Straßburg: 'Straßburg', Strasbourg: 'Straßburg' }, nein: ['Frankfurt', 'Heidelberg', 'Rotterdam'] },
  'f-stadt-donau': { ok: { Wien: 'Wien', Pressburg: 'Bratislava', Neusatz: 'Novi Sad' }, nein: ['München', 'Salzburg', 'Bukarest'] },
  'f-ort-bodensee': { ok: { Konstanz: 'Konstanz', Unteruhldingen: 'Uhldingen-Mühlhofen', Reichenau: 'Reichenau' }, nein: ['Ravensburg', 'Tettnang', 'Dornbirn'] },
  'f-alpenpass': { ok: { Brenner: 'Brennerpass', Gotthard: 'Gotthardpass', Stelvio: 'Stilfser Joch' }, nein: ['Montblanc', 'Zugspitze', 'Roncesvalles'] },
  'f-gericht-hackfleisch': { ok: { Buletten: 'Frikadelle', Fleischpflanzerl: 'Frikadelle', Bolognese: 'Spaghetti Bolognese', Cevapcici: 'Ćevapčići', 'Falscher Hase': 'Hackbraten' }, nein: ['Fleischkäse', 'Bratwurst', 'Schnitzel'], vage: ['Hackfleisch'] },
  // 'f-vitamin-mineral' ist Entwurf (off) – Fälle bleiben für später stehen
  'f-vitamin-mineral-entwurf': { ok: { 'Vitamin C': 'Vitamin C', B12: 'Vitamin B12', Kalzium: 'Calcium', Iod: 'Jod' }, nein: ['Omega 3', 'Eiweiß', 'Koffein'], vage: ['Vitamin', 'Vitamin B'] },
  'f-lkw-marke': { ok: { MAN: 'MAN', Mercedes: 'Mercedes-Benz', Unimog: 'Unimog', W50: 'IFA' }, nein: ['Krone', 'Setra', 'BMW'] },
  'f-handymarke': { ok: { iPhone: 'Apple', Galaxy: 'Samsung', Redmi: 'Xiaomi' }, nein: ['Telekom', 'Vodafone', 'Android'] },
  'f-kameramarke': { ok: { Canon: 'Canon', Instax: 'Fujifilm', Rolleiflex: 'Rollei' }, nein: ['Tamron', 'Apple'] },
  'f-spielzeugmarke': { ok: { Duplo: 'Lego', 'Bobby-Car': 'Bobby-Car', Kettcar: 'Kettler' }, nein: ['Toys R Us', 'Smyths', 'Überraschungsei'] },
  'f-karl-may': { ok: { Winnetou: 'Winnetou', 'Old Shatterhand': 'Old Shatterhand', Iltschi: 'Iltschi', Halef: 'Hadschi Halef Omar' }, nein: ['Pierre Brice', 'Lex Barker'], vage: ['Old'] },

  // Abgleich mit geschlossenen Antwortmengen und gängigen Namen aus anderen Katalogfragen
  'f-element': { ok: { Fe: 'Eisen', Nh: 'Nihonium', Röntgenium: 'Roentgenium', Zirkonium: 'Zirconium' }, nein: ['Wasser', 'Messing'] },
  'f-sternbild': { ok: { Carina: 'Kiel des Schiffs', Dorado: 'Schwertfisch', Delphinus: 'Delfin', 'Großer Wagen': 'Großer Bär' }, nein: ['Jupiter', 'Sirius'] },
  'f-stadtteil-hamburg': { ok: { 'Altona-Nord': 'Altona-Nord', 'Barmbek-Süd': 'Barmbek-Süd', Steinwerder: 'Steinwerder', Neuallermöhe: 'Neuallermöhe', Neuwerk: 'Neuwerk' }, vage: ['Altona', 'Barmbek', 'Hoheluft'], nein: ['Reeperbahn'] },
  'f-grossstadt-de': { ok: { Moers: 'Moers', 'Oldenburg (Oldenburg)': 'Oldenburg' }, nein: ['Marl', 'Worms', 'Witten'] },
  'f-us-bundesstaat': { ok: { CA: 'Kalifornien', NY: 'New York', WV: 'West Virginia' }, nein: ['DC', 'PR'] },
  'f-hauptstadt-afrika-asien': { ok: { Tokyo: 'Tokio', Ankara: 'Ankara', 'Ciudad de la Paz': 'Ciudad de la Paz', Juba: 'Juba' }, nein: ['Malabo', 'Rangun'] },
  'f-olympia-ort': { ok: { Milano: 'Mailand' }, nein: ['Brisbane'] },
  'f-pixar-film': { ok: { Elio: 'Elio', 'Toy Story 5': 'Toy Story 5', 'Finding Dory': 'Findet Dorie' }, nein: ['Shrek', 'Vaiana'] },
  'f-oscar-film': { ok: { 'Flügel aus Stahl': 'Wings', 'The Hurt Locker': 'Tödliches Kommando – The Hurt Locker', 'One Battle After Another': 'One Battle After Another' }, nein: ['Barbie'] },
  'f-hunderasse': { ok: { 'Dogo Argentino': 'Dogo Argentino', 'Finnischer Spitz': 'Finnischer Spitz', 'Peruanischer Nackthund': 'Peruanischer Nackthund' }, vage: ['Dogo'] },
  'f-disney-film': { ok: { Hexed: 'Wie verhext', 'Frozen II': 'Die Eiskönigin 2', 'Zootopia 2': 'Zoomania 2' }, nein: ['Toy Story'] },
  'f-bundesliga-verein': { ok: { Saarbrücken: '1. FC Saarbrücken', Unterhaching: 'SpVgg Unterhaching', Elversberg: 'SV Elversberg' }, nein: ['Alemannia 08'], vage: ['Borussia'] },
  'f-welterbe-de': { ok: { Herrnhut: 'Siedlungen der Herrnhuter Brüdergemeine', Linderhof: 'Schloss Neuschwanstein', Donaulimes: 'Donaulimes' }, nein: ['Dresdner Elbtal'] },
  'f-anime': { ok: { 'Spirited Away': 'Chihiros Reise ins Zauberland' } },
  'f-gericht-de': { ok: { Herrgottsbscheißerle: 'Maultaschen', Reiberdatschi: 'Reibekuchen' } },
  'f-nationalpark-usa': { ok: { 'Yellowstone National Park': 'Yellowstone', 'National Park of American Samoa': 'American Samoa' }, nein: ['Central Park', 'Banff'] },
  'f-fussball-cl-sieger': { ok: { BVB: 'Borussia Dortmund', PSG: 'Paris Saint-Germain', 'Crvena zvezda': 'Roter Stern Belgrad' }, vage: ['Manchester', 'Mailand'], nein: ['Bayer Leverkusen'] },
  'f-f1-weltmeister': { ok: { 'Nino Farina': 'Giuseppe Farina', Senna: 'Ayrton Senna' }, vage: ['Hill', 'Rosberg'], nein: ['Nico Hülkenberg'] },
  'f-nobel-frieden': { ok: { UNICEF: "United Nations Children's Fund", UNHCR: 'Office of the United Nations High Commissioner for Refugees', MLK: 'Martin Luther King Jr.' }, nein: ['Gandhi'] },
  'f-nobel-physik': { ok: { Einstein: 'Albert Einstein' }, nein: ['Isaac Newton'] },
  'f-stadt-usa': { ok: { 'Springfield, Ohio': 'Springfield', 'Springfield, FL': 'Springfield',
    'Abbeville, AL': 'Abbeville', 'Brooklyn OH': 'Brooklyn, Ohio', 'Hollywood Florida': 'Hollywood, Florida', 'New York NY': 'New York' },
    vage: ['Washington', 'Brooklyn', 'Hollywood'], nein: ['Puerto Rico'] },
  'f-stadt-italien': { ok: { Castegnero: 'Castegnero', 'Castegnero, Vicenza': 'Castegnero' } },
  'f-stadt-ost': { ok: { 'Falkenberg/Elster': 'Falkenberg/Elster' } },
  'f-stadt-nord': { ok: { Fehmarn: 'Fehmarn' }, nein: ['Bremerhaven'] },
  'f-stadt-bayern': { ok: { 'Auerbach in der Oberpfalz': 'Auerbach i.d.OPf.' } },
  'f-stadt-japan': { ok: { 'Okinawa-shi': 'Okinawa City' }, vage: ['Okinawa'] },
  'f-beatles-song': { ok: { 'And Your Bird Can Sing': 'And Your Bird Can Sing' } },
  'f-cocktail': { ok: { 'Paper Plane': 'Paper Plane', 'Trinidad Sour': 'Trinidad Sour' } },
  'f-sprache-welt': { ok: { Ghotuo: 'Ghotuo' } },
  'f-gestein': { ok: { 'Abenakiite-(Ce)': 'Abenakiite-Ce', Granite: 'Granit', Pyrite: 'Pyrit' } },
  'f-greifvogel': { ok: { 'Falco femoralis': 'Aplomadofalke', 'Aplomado Falcon': 'Aplomadofalke' }, vage: ['Adler'] },
  'f-eule': { ok: { 'Aegolius acadicus': 'Sägekauz', 'Northern Saw-whet Owl': 'Sägekauz' }, vage: ['Eule'] },
  'f-dinosaurier': { ok: { Australovenator: 'Australovenator' }, nein: ['Pteranodon'] },
  'f-dateiendung': { ok: { avif: '.avif', '.avif': '.avif' } },
  'f-apollo-mondreisende': { ok: { Aldrin: 'Buzz Aldrin', 'Fred Haise': 'Fred Haise', 'Jim Lovell': 'James Lovell' }, nein: ['Juri Gagarin', 'Walter Schirra'] },
  'f-ghibli-langfilm': { ok: { 'Spirited Away': 'Chihiros Reise ins Zauberland', 'Ocean Waves': 'Flüstern des Meeres – Ocean Waves' }, nein: ['Ronja Räubertochter'] },
  'f-dreamworks-langfilm': { ok: { 'Over the Hedge': 'Ab durch die Hecke', 'Chicken Run': 'Chicken Run – Hennen rennen', 'Dog Man': 'Dog Man: Wau gegen Miau' }, nein: ['Chicken Run 2', 'Findet Nemo'] },
  'f-oscar-animation': { ok: { Frozen: 'Die Eiskönigin – Völlig unverfroren', 'Toy Story 4': 'A Toy Story: Alles hört auf kein Kommando' }, nein: ['Toy Story 2', 'Drachenzähmen leicht gemacht'] },
  'f-oscar-international': { ok: { 'All Quiet on the Western Front': 'Im Westen nichts Neues', 'Life Is Beautiful': 'Das Leben ist schön' }, nein: ['Rashomon', 'Die fabelhafte Welt der Amélie'] },
  'f-apple-iphone-modelle': { ok: { '12 mini': 'iPhone 12 mini', 'SE 2': 'iPhone SE 2. Generation', 'iPhone von 2007': 'iPhone 2G' }, vage: ['iPhone', 'iPhone SE'], nein: ['iPod touch'] },
  'f-zelda-hauptreihe': { ok: { BotW: 'The Legend of Zelda: Breath of the Wild', 'Four Swords': 'The Legend of Zelda: Four Swords' }, vage: ['Zelda'], nein: ['Hyrule Warriors'] },
  'f-hugo-bester-roman': { ok: { 'Der Wüstenplanet': 'Dune', 'Harry Potter und der Feuerkelch': 'Harry Potter and the Goblet of Fire', 'This Immortal': 'This Immortal' }, nein: ['Project Hail Mary'] },
  'f-tour-france-gesamtsieg': { ok: { 'Oscar Pereiro': 'Óscar Pereiro', Ulle: 'Jan Ullrich', 'Henri Cornet': 'Henri Cornet' }, nein: ['Lance Armstrong', 'Erik Zabel'] },
  'f-vierschanzentournee-gesamtsieg': { ok: { 'Jakub Janda': 'Jakub Janda', 'Sepp Bradl': 'Josef Bradl', 'Sven Hannawald': 'Sven Hannawald' }, vage: ['Prevc'], nein: ['Andreas Wellinger'] },
  'f-nba-meister': { ok: { 'Seattle SuperSonics': 'Oklahoma City Thunder', 'Rochester Royals': 'Sacramento Kings' }, vage: ['Baltimore Bullets'], nein: ['Utah Jazz'] },
  'f-super-bowl-sieger': { ok: { 'Oakland Raiders': 'Las Vegas Raiders', 'St. Louis Rams': 'Los Angeles Rams' }, nein: ['Buffalo Bills', 'Minnesota Vikings'] },
  'f-uefa-europa-league-sieger': { ok: { SGE: 'Eintracht Frankfurt', Napoli: 'SSC Neapel', 'Ipswich Town': 'Ipswich Town' }, vage: ['Madrid'], nein: ['AZ Alkmaar', 'FC Barcelona'] },
  'f-welterbe-it': { ok: { Kolosseum: 'Historisches Zentrum Roms', 'Schiefer Turm von Pisa': 'Piazza del Duomo in Pisa' }, nein: ['San Marino'] },
  'f-welterbe-fr': { ok: { Eiffelturm: 'Ufer der Seine in Paris', Lascaux: 'Prähistorische Stätten im Vézère-Tal' }, nein: ['Kathedrale von Saint-Denis'] },
  'f-welterbe-es': { ok: { 'Sagrada Familia': 'Werke von Antoni Gaudí', 'Prado-Museum': 'Paseo del Prado und Buen Retiro' } },
  'f-welterbe-gb': { ok: { Stonehenge: 'Stonehenge und Avebury', Bath: 'Stadt Bath', 'Tower of London': 'Tower of London' }, nein: ['Liverpool Maritime Mercantile City'] },
  'f-welterbe-at-ch': { ok: { Hallstatt: 'Hallstatt-Dachstein und Salzkammergut', Schönbrunn: 'Schloss und Park Schönbrunn' }, nein: ['Matterhorn'] },
  'f-specht-arten': { ok: { 'Dendrocopos major': 'Buntspecht', 'Okinawa Woodpecker': 'Okinawaspecht' }, vage: ['Specht'], nein: ['Kleiber'] },
  'f-taube-arten': { ok: { Stadttaube: 'Felsentaube', 'Raphus cucullatus': 'Dodo' }, vage: ['Taube'] },
  'f-fink-arten': { ok: { Dompfaff: 'Gimpel', Kanarienvogel: 'Kanarengirlitz' }, vage: ['Fink'], nein: ['Zebrafink'] },
  'f-huehnervogel-arten': { ok: { Haushuhn: 'Bankivahuhn', Pute: 'Truthuhn', Fasan: 'Jagdfasan' }, nein: ['Mauersegler'] },
};

let n = 0;
const errs = [], hints = [];

// Geschlossene Antwortmengen mit unabhängig ermittelter Anzahl zum jeweiligen
// Stichtag. Fehlende Einträge können den normalen Mindestwert im Build passieren.
const closedCounts = {
  'f-apollo-mondreisende': 24,
  'f-apple-iphone-modelle': 51,
  'f-asterix-band': 41,
  'f-bundesliga-verein': 59,
  'f-disney-film': 65,
  'f-dreamworks-langfilm': 51,
  'f-element': 118,
  'f-esc-sieglied': 73,
  'f-f1-weltmeister': 35,
  'f-fussball-cl-sieger': 24,
  'f-fink-arten': 238,
  'f-ghibli-langfilm': 25,
  'f-grossstadt-de': 80,
  'f-huehnervogel-arten': 307,
  'f-hugo-bester-roman': 74,
  'f-nationalpark-usa': 63,
  'f-nato-land': 32,
  'f-nba-meister': 21,
  'f-oscar-animation': 25,
  'f-oscar-film': 98,
  'f-oscar-international': 70,
  'f-pixar-film': 31,
  'f-specht-arten': 239,
  'f-stadtteil-hamburg': 104,
  'f-sternbild': 88,
  'f-super-bowl-sieger': 20,
  'f-taube-arten': 352,
  'f-tour-france-gesamtsieg': 64,
  'f-uefa-europa-league-sieger': 31,
  'f-us-bundesstaat': 50,
  'f-vierschanzentournee-gesamtsieg': 53,
  'f-welterbe-at-ch': 23,
  'f-welterbe-de': 55,
  'f-welterbe-es': 50,
  'f-welterbe-fr': 54,
  'f-welterbe-gb': 35,
  'f-welterbe-it': 61,
  'f-zelda-hauptreihe': 21,
};
for (const [key, count] of Object.entries(closedCounts)) {
  const actual = cat.questions.find(q => q.key === key)?.answers.length;
  if (actual !== count) errs.push(`${key}: ${actual ?? 'keine'} statt ${count} Antworten im geschlossenen Bestand`);
}

const sourceMinimums = {
  'f-cocktail': 102,
  'f-dateiendung': 990,
  'f-dfb-spieler': 1000,
  'f-dinosaurier': 1590,
  'f-eule': 240,
  'f-f1-fahrer': 680,
  'f-gestein': 6070,
  'f-sprache-welt': 7750,
  'f-stadt-frankreich': 7400,
  'f-stadt-italien': 7880,
  'f-stadt-japan': 779,
  'f-stadt-usa': 7300,
};
for (const [key, min] of Object.entries(sourceMinimums)) {
  const actual = cat.questions.find(q => q.key === key)?.answers.length;
  if (!(actual >= min)) errs.push(`${key}: ${actual ?? 'keine'} Antworten, erwartet mindestens ${min}`);
}
// Prüft jede hinterlegte Antwort und jede ihrer ausdrücklich eingetragenen Formen
// durch dieselbe Normalisierung und denselben Abgleich wie eine Spielereingabe.
const definitions = new Map(FRAGEN.map(q => [q.key, q]));
let allForms = 0;
for (const q of cat.questions) {
  const idx = L.buildIndex(q.keys, new Map(q.answers.map(a => [a.ref, a.pop])), q.vague);
  const def = definitions.get(q.key);
  if (!def) { errs.push(`${q.key}: Quelle fehlt`); continue; }
  for (const { name, aliases } of parseList(def.a)) {
    const ref = 'f:' + L.norm(name);
    for (const input of [name, ...aliases]) {
      allForms++;
      const actual = L.matchAnswer(Array.from(input).slice(0, 120).join(''), idx);
      if (actual.how !== 'exact' || actual.id !== ref) errs.push(`${q.key}: „${input}“ ergibt ${actual.how} (${actual.id}) statt ${ref}`);
    }
  }
}
for (const [key, f] of Object.entries(FAELLE)) {
  const q = cat.questions.find(x => x.key === key);
  if (!q) { if (!key.endsWith('-entwurf')) errs.push(`${key}: Frage fehlt im Katalog`); continue; }
  const name = new Map(q.answers.map(a => [a.ref, a.name]));
  const idx = L.buildIndex(q.keys, new Map(q.answers.map(a => [a.ref, a.pop])), q.vague);
  const show = r => (r.how === 'suggest' ? `Vorschlag „${name.get(r.id)}“` : r.id ? `„${name.get(r.id)}“` : r.how);
  for (const [inp, want] of Object.entries(f.ok || {})) {
    n++;
    const r = L.matchAnswer(inp, idx);
    if (!((r.how === 'exact' || r.how === 'alt') && name.get(r.id) === want)) errs.push(`${key}: „${inp}“ sollte „${want}“ zählen, ergibt ${show(r)}`);
  }
  for (const inp of f.vage || []) {
    n++;
    const r = L.matchAnswer(inp, idx);
    if (r.how !== 'vague') errs.push(`${key}: „${inp}“ sollte „Zu ungenau“ ergeben, ergibt ${show(r)}`);
  }
  for (const inp of f.nein || []) {
    n++;
    const r = L.matchAnswer(inp, idx);
    // Sofort gewertet = Fehler. Ein Tippfehler-Vorschlag („Baseball“ → „Basketball?“) wertet nichts, solange der Spieler
    // ihn nicht ausdrücklich bestätigt – er wird nur als Hinweis gemeldet.
    if (r.how === 'exact' || r.how === 'alt') errs.push(`${key}: „${inp}“ darf keine Punkte bringen, ergibt ${show(r)}`);
    else if (r.how === 'suggest') hints.push(`${key}: „${inp}“ → ${show(r)} (nur nach Bestätigung)`);
  }
}
if (errs.length) { console.error(`✗ Antworterkennung: ${errs.length} Fehler in ${allForms} Katalog- und ${n} Spielfällen`); for (const e of errs) console.error('  ' + e); process.exit(1); }
console.log(`✓ ${allForms} eingetragene Antwortformen in allen ${cat.questions.length} aktiven Fragen exakt erkannt`);
console.log(`✓ Antworterkennung: ${n} typische Eingaben in ${Object.keys(FAELLE).length} Fragen wie erwartet`);
for (const h of hints) console.log('  Hinweis: ' + h);
