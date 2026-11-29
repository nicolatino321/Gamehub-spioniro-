// One in a Million – kuratierter Fragenkatalog (Quelle für scripts/build-oiam-catalog.mjs).
//
// Jede Frage: stabiler Schlüssel `key` (wird zur Fragen-ID, nie umbenennen), Themenbereich `cat`, Familie `fam`
// (Fragen derselben Familie haben fast gleiche Antwortmengen → höchstens eine je Partie, nicht in zwei Partien
// hintereinander), Fragetyp `kind` und Fragetext `q`. Typen:
//   name  – Eigennamen (Länder, Städte, Personen, Titel)     → Bekanntheit: Wikipedia-Sitelinks (Import-Stufe)
//   sache – Gattungsbegriffe (Obst, Werkzeug, Hunderasse …)  → Bekanntheit: Sitelinks bzw. redaktionelle Reihenfolge
//   kombi – Kategorie + sprachliche Bedingung                → Bekanntheit wie die Grundmenge
//   wort  – Nomen mit sprachlicher Bedingung                 → Bekanntheit: Worthäufigkeit (OpenSubtitles-Korpus)
//
// Quellen je Frage:
//   from: '<key>'          – fertige Antwortmenge aus supabase/seed/oiam/dataset.json (Import: scripts/build-oiam-data.mjs,
//                            Wikidata/PokéAPI/redaktionelle Listen). `drop` entfernt geprüfte Fehleinträge.
//   from: [keys], cond     – Vereinigung mehrerer Grundmengen, gefiltert über `cond` (gilt für jede Schreibweise einzeln:
//                            „Swasiland“ zählt bei „beginnt mit S“, „Eswatini“ nicht).
//   lex: cond              – deutsche Nomen (Wiktionary) mit Bedingung auf der Schreibweise.
// Bedingungen: { start: 'sch' } · { end: 'ling' } · { has: 'aa' } · { len: 4 } · { minLen: 20 } · { compoundEnd: 'baum' }
//              · { compoundStart: 'haus' } – Präfixe/Suffixe kleingeschrieben, ß zählt als eigener Buchstabe.

export const CATEGORIES = [
  ['sprache', 'Wörter'], ['geo', 'Geografie'], ['natur', 'Natur & Tiere'], ['essen', 'Essen & Trinken'],
  ['alltag', 'Alltag'], ['wissen', 'Wissen'], ['kultur', 'Film, Musik & Spiele'], ['sport', 'Sport'],
  ['geschichte', 'Geschichte & Mythen'], ['technik', 'Technik & Marken'],
];

const Q = [];
const add = o => Q.push(o);
const ent = (key, cat, fam, kind, q, drop) => add({ key, cat, fam, kind, q, from: key, drop });

// ── Geografie ───────────────────────────────────────────────────────────────
ent('land-welt', 'geo', 'land', 'name', 'Nenne ein Land');
ent('land-eu', 'geo', 'land', 'name', 'Nenne ein Land in Europa');
ent('land-af', 'geo', 'land', 'name', 'Nenne ein Land in Afrika');
ent('land-as', 'geo', 'land', 'name', 'Nenne ein Land in Asien');
ent('binnenstaat', 'geo', 'land', 'name', 'Nenne ein Land ohne Meeresküste');   // abgeschaltet: Wikidata-Menge unvollständig → k-binnenstaat
ent('inselstaat', 'geo', 'land', 'name', 'Nenne ein Land, das nur aus Inseln besteht');
ent('hauptstadt-welt', 'geo', 'hauptstadt', 'name', 'Nenne eine Hauptstadt');
ent('hauptstadt-eu', 'geo', 'hauptstadt', 'name', 'Nenne eine europäische Hauptstadt');
ent('grossstadt-Q183', 'geo', 'stadt-de', 'name', 'Nenne eine deutsche Großstadt (über 100.000 Einwohner)');
ent('stadt-Q980', 'geo', 'stadt-de', 'name', 'Nenne eine Stadt in Bayern (ab 20.000 Einwohnern)');
ent('grossstadt-Q30', 'geo', 'stadt-us', 'name', 'Nenne eine Großstadt in den USA');
ent('us-bundesstaat', 'geo', 'us-staat', 'name', 'Nenne einen US-Bundesstaat');
ent('olympia-stadt', 'geo', 'olympia', 'name', 'Nenne eine Stadt, in der schon Olympische Sommerspiele stattfanden');
ent('insel-Q4918', 'geo', 'insel', 'name', 'Nenne eine Insel im Mittelmeer');
ent('insel-griechenland', 'geo', 'insel', 'name', 'Nenne eine griechische Insel');
ent('fluss-de', 'geo', 'fluss', 'name', 'Nenne einen deutschen Fluss (über 100 km lang)', ['Prallhänge und Kiesbänke des Lechs bei Niederwies']);
ent('vulkan', 'geo', 'vulkan', 'name', 'Nenne einen Vulkan');
ent('see-de', 'geo', 'see', 'name', 'Nenne einen See in Deutschland');
ent('meer', 'geo', 'meer', 'name', 'Nenne ein Meer oder einen Ozean');
ent('wueste', 'geo', 'wueste', 'name', 'Nenne eine Wüste', ['Sinai-Halbinsel']);
ent('gebirge', 'geo', 'gebirge', 'name', 'Nenne ein Gebirge');
ent('berg-de', 'geo', 'berg', 'name', 'Nenne einen Berg in Deutschland');
ent('viertausender', 'geo', 'berg', 'name', 'Nenne einen Berg in den Alpen, der über 4.000 Meter hoch ist');
// Kombinationen: Kategorie + Anfangs-/Endbuchstaben
const COUNTRIES = ['land-welt'];
const DE_CITIES = ['grossstadt-Q183', 'stadt-Q980', 'stadt-Q985', 'stadt-Q1198', 'stadt-Q1197', 'stadt-Q1199', 'stadt-Q1202', 'stadt-Q1200',
  'stadt-Q1194', 'stadt-Q1208', 'stadt-Q1205', 'stadt-Q1206', 'stadt-Q1196', 'stadt-Q1201'];
for (const l of ['S', 'M', 'K', 'B']) add({ key: `kombi-land-${l.toLowerCase()}`, cat: 'geo', fam: 'kombi-land', kind: 'kombi', q: `Nenne ein Land, das mit ${l} beginnt`, from: COUNTRIES, cond: { start: l.toLowerCase() } });
add({ key: 'kombi-land-ien', cat: 'geo', fam: 'kombi-land', kind: 'kombi', q: 'Nenne ein Land, das auf „-ien“ endet', from: COUNTRIES, cond: { end: 'ien' } });
for (const l of ['B', 'M', 'S']) add({ key: `kombi-hauptstadt-${l.toLowerCase()}`, cat: 'geo', fam: 'kombi-hauptstadt', kind: 'kombi', q: `Nenne eine Hauptstadt, die mit ${l} beginnt`, from: ['hauptstadt-welt'], cond: { start: l.toLowerCase() } });
for (const l of ['B', 'H', 'W', 'L']) add({ key: `kombi-stadt-de-${l.toLowerCase()}`, cat: 'geo', fam: 'kombi-stadt-de', kind: 'kombi', q: `Nenne eine deutsche Stadt, die mit ${l} beginnt`, from: DE_CITIES, cond: { start: l.toLowerCase() } });
add({ key: 'kombi-hund-b', cat: 'natur', fam: 'hund', kind: 'kombi', q: 'Nenne eine Hunderasse, die mit B beginnt', from: ['hunderasse'], cond: { start: 'b' } });

// ── Erweiterung 28.11.2026: weitere Fragen aus vorhandenen Import-Mengen (geprüft, Fehltreffer per drop entfernt) ──
ent('hauptstadt-af', 'geo', 'hauptstadt', 'name', 'Nenne eine Hauptstadt eines afrikanischen Landes', ['Kapstadt']);
ent('hauptstadt-as', 'geo', 'hauptstadt', 'name', 'Nenne eine Hauptstadt eines asiatischen Landes', ['Moskau', 'Tel Aviv-Jaffa', 'Ostjerusalem', 'Aden', 'Nusantara']);
ent('hauptstadt-na', 'geo', 'hauptstadt-amerika', 'name', 'Nenne eine Hauptstadt eines Landes in Nord- oder Mittelamerika');
ent('land-na', 'geo', 'land-amerika', 'name', 'Nenne ein Land in Nord- oder Mittelamerika (inkl. Karibik)');
ent('amtssprache-Q1860', 'geo', 'amtssprache', 'name', 'Nenne ein Land mit der Amtssprache Englisch');
ent('amtssprache-Q150', 'geo', 'amtssprache', 'name', 'Nenne ein Land mit der Amtssprache Französisch');
ent('amtssprache-Q1321', 'geo', 'amtssprache', 'name', 'Nenne ein Land mit der Amtssprache Spanisch', ['USA', 'Antigua und Barbuda']);
ent('amtssprache-Q13955', 'geo', 'amtssprache', 'name', 'Nenne ein Land mit der Amtssprache Arabisch', ['Afghanistan']);
ent('euro-land', 'geo', 'euro', 'name', 'Nenne ein Land, in dem mit dem Euro bezahlt wird', ['Simbabwe']);
ent('grossstadt-Q38', 'geo', 'stadt-eu', 'name', 'Nenne eine italienische Großstadt (über 100.000 Einwohner)');
ent('grossstadt-Q142', 'geo', 'stadt-eu', 'name', 'Nenne eine französische Großstadt (über 100.000 Einwohner)', ['Nouméa', 'Saint-Paul', 'Saint-Denis']);
ent('grossstadt-Q145', 'geo', 'stadt-eu', 'name', 'Nenne eine britische Großstadt (über 100.000 Einwohner)');
ent('grossstadt-Q17', 'geo', 'stadt-asien', 'name', 'Nenne eine japanische Großstadt (über 100.000 Einwohner)');
ent('grossstadt-Q16', 'geo', 'stadt-amerika', 'name', 'Nenne eine kanadische Großstadt (über 100.000 Einwohner)');
ent('grossstadt-Q43', 'geo', 'stadt-asien', 'name', 'Nenne eine türkische Großstadt (über 100.000 Einwohner)');
ent('region-italien', 'geo', 'region', 'name', 'Nenne eine Region Italiens');
ent('insel-Q545', 'geo', 'insel-nord', 'name', 'Nenne eine Insel in der Ostsee');
ent('insel-Q1693', 'geo', 'insel-nord', 'name', 'Nenne eine Insel in der Nordsee', ['Großbritannien']);
ent('insel-Q1247', 'geo', 'insel-karibik', 'name', 'Nenne eine Insel in der Karibik');
for (const l of ['A', 'K', 'T']) add({ key: `kombi-hauptstadt-${l.toLowerCase()}`, cat: 'geo', fam: 'kombi-hauptstadt', kind: 'kombi', q: `Nenne eine Hauptstadt, die mit ${l} beginnt`, from: ['hauptstadt-welt'], cond: { start: l.toLowerCase() } });
add({ key: 'kombi-hauptstadt-a-ende', cat: 'geo', fam: 'kombi-hauptstadt', kind: 'kombi', q: 'Nenne eine Hauptstadt, die auf „a“ endet', from: ['hauptstadt-welt'], cond: { end: 'a' } });
for (const l of ['A', 'G', 'T', 'L']) add({ key: `kombi-land-${l.toLowerCase()}`, cat: 'geo', fam: 'kombi-land', kind: 'kombi', q: `Nenne ein Land, das mit ${l} beginnt`, from: COUNTRIES, cond: { start: l.toLowerCase() } });
add({ key: 'kombi-land-land', cat: 'geo', fam: 'kombi-land', kind: 'kombi', q: 'Nenne ein Land, das auf „-land“ endet', from: COUNTRIES, cond: { end: 'land' } });
for (const l of ['S', 'D', 'F', 'K', 'M']) add({ key: `kombi-stadt-de-${l.toLowerCase()}`, cat: 'geo', fam: 'kombi-stadt-de', kind: 'kombi', q: `Nenne eine deutsche Stadt, die mit ${l} beginnt`, from: DE_CITIES, cond: { start: l.toLowerCase() } });
for (const e of ['burg', 'berg', 'heim', 'hausen', 'dorf'])
  add({ key: 'kombi-stadt-de-' + e, cat: 'geo', fam: 'kombi-stadt-de', kind: 'kombi', q: `Nenne eine deutsche Stadt, die auf „-${e}“ endet`, from: DE_CITIES, cond: { end: e } });
add({ key: 'kombi-stadt-de-bad', cat: 'geo', fam: 'kombi-stadt-de', kind: 'kombi', q: 'Nenne eine deutsche Stadt, die mit „Bad“ beginnt', from: DE_CITIES, cond: { start: 'bad ' } });

// ── Natur & Tiere ───────────────────────────────────────────────────────────
ent('hunderasse', 'natur', 'hund', 'sache', 'Nenne eine Hunderasse');
ent('katzenrasse', 'natur', 'katze', 'sache', 'Nenne eine Katzenrasse', ['Feline catus']);
ent('pferderasse', 'natur', 'pferd', 'sache', 'Nenne eine Pferderasse');
ent('dinosaurier', 'natur', 'dino', 'sache', 'Nenne einen Dinosaurier');
ent('hai', 'natur', 'hai', 'sache', 'Nenne eine Haiart');
ent('vogel', 'natur', 'vogel', 'sache', 'Nenne einen Vogel');
ent('baum', 'natur', 'baum', 'sache', 'Nenne eine Baumart');
ent('blume', 'natur', 'blume', 'sache', 'Nenne eine Blume');
ent('speisepilz', 'natur', 'pilz', 'sache', 'Nenne einen Speisepilz');
ent('zimmerpflanze', 'natur', 'zimmerpflanze', 'sache', 'Nenne eine Zimmerpflanze');

// ── Essen & Trinken ─────────────────────────────────────────────────────────
ent('kaese', 'essen', 'kaese', 'sache', 'Nenne eine Käsesorte', ['Brined cheese']);
ent('pasta', 'essen', 'pasta', 'sache', 'Nenne eine Nudelsorte');
ent('cocktail', 'essen', 'cocktail', 'sache', 'Nenne einen Cocktail');
ent('bierstil', 'essen', 'bier', 'sache', 'Nenne eine Biersorte');
ent('rebsorte', 'essen', 'wein', 'sache', 'Nenne eine Rebsorte');
ent('obst', 'essen', 'obst', 'sache', 'Nenne eine Obstsorte');
ent('gemuese', 'essen', 'gemuese', 'sache', 'Nenne ein Gemüse');
ent('kraut-gewuerz', 'essen', 'gewuerz', 'sache', 'Nenne ein Küchenkraut oder Gewürz');
ent('kuchen', 'essen', 'kuchen', 'sache', 'Nenne einen Kuchen oder eine Torte');
ent('kaffee', 'essen', 'kaffee', 'sache', 'Nenne eine Kaffeespezialität');
ent('brot', 'essen', 'brot', 'sache', 'Nenne eine Brotsorte');
ent('suessigkeit', 'essen', 'suess', 'sache', 'Nenne eine Süßigkeit');
ent('softdrink', 'essen', 'softdrink', 'name', 'Nenne eine Limonaden- oder Softdrink-Marke');
ent('fastfood', 'essen', 'fastfood', 'name', 'Nenne eine Fast-Food-Kette');

// ── Alltag ──────────────────────────────────────────────────────────────────
ent('farbe', 'alltag', 'farbe', 'sache', 'Nenne eine Farbe');
ent('kleidung', 'alltag', 'kleidung', 'sache', 'Nenne ein Kleidungsstück');
ent('moebel', 'alltag', 'moebel', 'sache', 'Nenne ein Möbelstück');
ent('koerperteil', 'alltag', 'koerper', 'sache', 'Nenne einen Körperteil');
ent('werkzeug', 'alltag', 'werkzeug', 'sache', 'Nenne ein Werkzeug');
ent('beruf', 'alltag', 'beruf', 'sache', 'Nenne einen Beruf');
ent('handwerk', 'alltag', 'beruf', 'sache', 'Nenne einen Handwerksberuf');
ent('brettspiel', 'alltag', 'spiel', 'name', 'Nenne ein Brettspiel');
ent('kartenspiel', 'alltag', 'spiel', 'name', 'Nenne ein Kartenspiel');
ent('tanz', 'alltag', 'tanz', 'sache', 'Nenne einen Tanz');

// ── Wissen ──────────────────────────────────────────────────────────────────
ent('element', 'wissen', 'element', 'sache', 'Nenne ein chemisches Element');
ent('sternbild', 'wissen', 'sternbild', 'name', 'Nenne ein Sternbild');
ent('knochen', 'wissen', 'koerper-innen', 'sache', 'Nenne einen Knochen des Menschen');
ent('organ', 'wissen', 'koerper-innen', 'sache', 'Nenne ein Organ des Menschen');
ent('einheit', 'wissen', 'einheit', 'sache', 'Nenne eine Maßeinheit');
ent('form', 'wissen', 'form', 'sache', 'Nenne eine geometrische Form oder einen Körper');
ent('sprache', 'wissen', 'sprache', 'name', 'Nenne eine Sprache');

// ── Film, Musik & Spiele ────────────────────────────────────────────────────
ent('figur-simpsons', 'kultur', 'simpsons', 'name', 'Nenne eine Figur aus „Die Simpsons“', ['Springfield']);
ent('netflix-serie', 'kultur', 'serie', 'name', 'Nenne eine Netflix-Serie');
ent('sitcom', 'kultur', 'serie', 'name', 'Nenne eine Sitcom');
ent('bond-film', 'kultur', 'bond', 'name', 'Nenne einen James-Bond-Film');
ent('grimm-maerchen', 'kultur', 'maerchen', 'name', 'Nenne ein Märchen der Brüder Grimm');
ent('band-de', 'kultur', 'band', 'name', 'Nenne eine deutsche Band', ['NDR Sinfonieorchester']);
ent('musikgenre', 'kultur', 'genre', 'sache', 'Nenne ein Musikgenre');
ent('instrument', 'kultur', 'instrument', 'sache', 'Nenne ein Musikinstrument');
ent('spielereihe', 'kultur', 'videospiel', 'name', 'Nenne eine Videospielreihe');
ent('mario-figur', 'kultur', 'mario', 'name', 'Nenne eine Figur aus den Super-Mario-Spielen');

// ── Sport ───────────────────────────────────────────────────────────────────
ent('sportart', 'sport', 'sportart', 'sache', 'Nenne eine Sportart');
ent('f1-weltmeister', 'sport', 'f1', 'name', 'Nenne einen Formel-1-Weltmeister');
ent('ballon-dor', 'sport', 'fussball', 'name', 'Nenne einen Gewinner des Ballon d’Or');
ent('dfb-spieler', 'sport', 'fussball', 'name', 'Nenne einen deutschen Fußball-Nationalspieler oder eine -spielerin');

// ── Geschichte & Mythen ─────────────────────────────────────────────────────
ent('roemischer-kaiser', 'geschichte', 'kaiser', 'name', 'Nenne einen römischen Kaiser');
ent('us-praesident', 'geschichte', 'praesident', 'name', 'Nenne einen US-Präsidenten', ['President Robert L. Booth']);
ent('griechische-goetter', 'geschichte', 'goetter', 'name', 'Nenne eine Gottheit der griechischen Mythologie');
ent('nordische-goetter', 'geschichte', 'goetter', 'name', 'Nenne eine Gottheit der nordischen Mythologie');

// ── Technik & Marken ────────────────────────────────────────────────────────
ent('autohersteller', 'technik', 'auto', 'name', 'Nenne eine Automarke', ['Renault-Nissan-Mitsubishi', 'Stellantis Europe']);
ent('programmiersprache', 'technik', 'programmieren', 'name', 'Nenne eine Programmiersprache', ['Erweiterte Backus-Naur-Form', 'Cascading Style Sheets']);
ent('browser', 'technik', 'browser', 'name', 'Nenne einen Webbrowser');
ent('social-media', 'technik', 'app', 'name', 'Nenne ein soziales Netzwerk oder eine Messenger-App');
ent('smartphone-hersteller', 'technik', 'smartphone', 'name', 'Nenne einen Smartphone-Hersteller');
ent('dateiendung', 'technik', 'datei', 'name', 'Nenne eine Dateiendung');

// ── Erweiterung 28.11.2026: Natur, Geschichte, Wissen, Sport, Kultur, Technik ──
ent('saeugetier', 'natur', 'saeugetier', 'sache', 'Nenne ein Säugetier');
ent('insekt', 'natur', 'insekt', 'sache', 'Nenne ein Insekt');
ent('ausgestorben', 'natur', 'ausgestorben', 'sache', 'Nenne eine ausgestorbene Tier- oder Pflanzenart');
for (const l of ['A', 'P', 'S', 'M', 'L', 'K', 'C', 'D']) add({ key: `kombi-hund-${l.toLowerCase()}`, cat: 'natur', fam: 'hund', kind: 'kombi', q: `Nenne eine Hunderasse, die mit ${l} beginnt`, from: ['hunderasse'], cond: { start: l.toLowerCase() } });
add({ key: 'kombi-hund-terrier', cat: 'natur', fam: 'hund', kind: 'kombi', q: 'Nenne eine Terrier-Rasse', from: ['hunderasse'], cond: { has: 'terrier' } });
ent('bundeskanzler', 'geschichte', 'politik-de', 'name', 'Nenne einen deutschen Bundeskanzler oder eine Bundeskanzlerin');
ent('bundespraesident', 'geschichte', 'politik-de', 'name', 'Nenne einen deutschen Bundespräsidenten');
ent('papst', 'geschichte', 'papst', 'name', 'Nenne einen Papst');
ent('pharao', 'geschichte', 'pharao', 'name', 'Nenne einen Pharao oder eine Pharaonin', ['Alexander der Große', 'Dareios I.']);
ent('roemische-goetter', 'geschichte', 'goetter', 'name', 'Nenne eine Gottheit der römischen Mythologie');
ent('astronaut', 'wissen', 'raumfahrt', 'name', 'Nenne einen Astronauten oder eine Astronautin (auch Kosmonauten)');
ent('raumsonde', 'wissen', 'raumfahrt', 'name', 'Nenne eine Raumsonde');
ent('nobel-Q38104', 'wissen', 'nobel', 'name', 'Nenne einen Nobelpreisträger für Physik', ['Sheldon Cooper']);
ent('nobel-Q37922', 'wissen', 'nobel', 'name', 'Nenne einen Literaturnobelpreisträger oder eine -preisträgerin');
ent('f1-fahrer', 'sport', 'f1', 'name', 'Nenne einen (ehemaligen) Formel-1-Fahrer');
ent('figur-got', 'kultur', 'got', 'name', 'Nenne eine Figur aus „Game of Thrones“', ['Valyrisch', 'Haus Stark', "Night's Watch", 'Westeros']);
ent('hbo-serie', 'kultur', 'serie', 'name', 'Nenne eine HBO-Serie');
ent('firma-Q94912', 'kultur', 'videospiel', 'name', 'Nenne ein Videospiel von Rockstar Games', ['Gex', 'The Italian Job']);
ent('firma-Q2414469', 'kultur', 'videospiel', 'name', 'Nenne ein Videospiel von FromSoftware');
ent('firma-Q173941', 'kultur', 'videospiel', 'name', 'Nenne ein Videospiel von Electronic Arts (EA)');
ent('autohersteller-Q183', 'technik', 'auto', 'name', 'Nenne einen deutschen Autohersteller (auch ehemalige)');
ent('autohersteller-Q38', 'technik', 'auto', 'name', 'Nenne einen italienischen Autohersteller (auch ehemalige)');
ent('autohersteller-Q145', 'technik', 'auto', 'name', 'Nenne einen britischen Autohersteller (auch ehemalige)');
ent('betriebssystem', 'technik', 'os', 'name', 'Nenne ein Betriebssystem');
ent('kueche-Q47629', 'essen', 'kueche', 'sache', 'Nenne ein typisch deutsches Gericht', ['Hamburger Beefsteak', 'Chrain', 'Salzgurke']);
for (const l of ['S', 'B', 'K']) add({ key: `kombi-sport-${l.toLowerCase()}`, cat: 'sport', fam: 'sportart', kind: 'kombi', q: `Nenne eine Sportart, die mit ${l} beginnt`, from: ['sportart'], cond: { start: l.toLowerCase() } });
add({ key: 'kombi-sport-ball', cat: 'sport', fam: 'sportart', kind: 'kombi', q: 'Nenne eine Sportart mit „ball“ im Namen', from: ['sportart'], cond: { has: 'ball' } });
add({ key: 'kombi-beruf-s', cat: 'alltag', fam: 'beruf', kind: 'kombi', q: 'Nenne einen Beruf, der mit S beginnt', from: ['beruf', 'handwerk'], cond: { start: 's' } });
add({ key: 'kombi-beruf-er', cat: 'alltag', fam: 'beruf', kind: 'kombi', q: 'Nenne einen Beruf, der auf „-er“ endet', from: ['beruf', 'handwerk'], cond: { end: 'er' } });
add({ key: 'kombi-sprache-s', cat: 'wissen', fam: 'sprache', kind: 'kombi', q: 'Nenne eine Sprache, die mit S beginnt', from: ['sprache'], cond: { start: 's' } });
add({ key: 'kombi-sprache-isch', cat: 'wissen', fam: 'sprache', kind: 'kombi', q: 'Nenne eine Sprache, die auf „-isch“ endet', from: ['sprache'], cond: { end: 'isch' } });
add({ key: 'kombi-element-ium', cat: 'wissen', fam: 'element', kind: 'kombi', q: 'Nenne ein chemisches Element, das auf „-ium“ endet', from: ['element'], cond: { end: 'ium' } });

// ── Wörter (deutsche Nomen, Wiktionary + Worthäufigkeit) ────────────────────
const wort = (key, fam, q, lex) => add({ key: 'wort-' + key, cat: 'sprache', fam, kind: 'wort', q, lex });
for (const s of ['Sch', 'Kn', 'Pf', 'Spr', 'Fl', 'Gl', 'Str', 'Kr', 'Z', 'Qu']) wort('anfang-' + s.toLowerCase(), 'wort-anfang', `Nenne ein Nomen, das mit „${s}“ beginnt`, { start: s.toLowerCase() });
for (const s of ['ling', 'schaft', 'nis', 'tum', 'ei', 'ung']) wort('ende-' + s, 'wort-ende', `Nenne ein Nomen, das auf „-${s}“ endet`, { end: s });
for (const [s, q] of [['haus', 'Haus'], ['feuer', 'Feuer'], ['wasser', 'Wasser'], ['schnee', 'Schnee'], ['sonnen', 'Sonnen'], ['hand', 'Hand'], ['kinder', 'Kinder'], ['tier', 'Tier'], ['zucker', 'Zucker']])
  wort('vorne-' + s, 'wort-vorne', `Nenne ein zusammengesetztes Nomen, das mit „${q}“ beginnt`, { compoundStart: s });
for (const [s, q] of [['baum', 'baum'], ['ball', 'ball'], ['zeug', 'zeug'], ['wurst', 'wurst'], ['suppe', 'suppe'], ['mann', 'mann'], ['schrank', 'schrank'], ['vogel', 'vogel'], ['fisch', 'fisch'], ['kopf', 'kopf'], ['stuhl', 'stuhl'], ['brot', 'brot'], ['salat', 'salat']])
  wort('hinten-' + s, 'wort-hinten', `Nenne ein zusammengesetztes Nomen, das auf „-${q}“ endet`, { compoundEnd: s });
wort('innen-aa', 'wort-innen', 'Nenne ein Nomen mit doppeltem „a“ (aa)', { has: 'aa' });
wort('innen-oo', 'wort-innen', 'Nenne ein Nomen mit doppeltem „o“ (oo)', { has: 'oo' });
wort('innen-ee', 'wort-innen', 'Nenne ein Nomen mit doppeltem „e“ (ee)', { has: 'ee' });
wort('innen-x', 'wort-innen', 'Nenne ein Nomen mit einem „x“', { has: 'x' });
wort('innen-y', 'wort-innen', 'Nenne ein Nomen mit einem „y“', { has: 'y' });
wort('innen-ss', 'wort-innen', 'Nenne ein Nomen mit „ß“', { has: 'ß' });
wort('laenge-20', 'wort-laenge', 'Nenne ein Nomen mit mindestens 20 Buchstaben', { minLen: 20 });

// Erweiterung 28.11.2026: weitere Wortfragen
for (const s of ['Bl', 'Br', 'Schl', 'Schw', 'Sp', 'St', 'Tr', 'Kl', 'Gr', 'Dr', 'Ei'])
  wort('anfang-' + s.toLowerCase(), 'wort-anfang', `Nenne ein Nomen, das mit „${s}“ beginnt`, { start: s.toLowerCase() });
for (const s of ['heit', 'keit', 'chen', 'lein', 'ismus', 'tion', 'ade', 'ette'])
  wort('ende-' + s, 'wort-ende', `Nenne ein Nomen, das auf „-${s}“ endet`, { end: s });
for (const [s, q] of [['auto', 'Auto'], ['winter', 'Winter'], ['sommer', 'Sommer'], ['berg', 'Berg'], ['wald', 'Wald'], ['nacht', 'Nacht'], ['licht', 'Licht'], ['kopf', 'Kopf'], ['garten', 'Garten'], ['stadt', 'Stadt'], ['luft', 'Luft'], ['geld', 'Geld'], ['tisch', 'Tisch']])
  wort('vorne-' + s, 'wort-vorne', `Nenne ein zusammengesetztes Nomen, das mit „${q}“ beginnt`, { compoundStart: s });
for (const s of ['tür', 'buch', 'zimmer', 'garten', 'spiel', 'kuchen', 'haus', 'karte', 'wagen', 'hund', 'licht', 'platz', 'tag', 'stein', 'blume', 'hut', 'schuh', 'zug'])
  wort('hinten-' + s.replace('ü', 'ue'), 'wort-hinten', `Nenne ein zusammengesetztes Nomen, das auf „-${s}“ endet`, { compoundEnd: s });

// Erweiterung 28.11.2026 (Maßstab: krillion.io – kurze Alltagsfragen mit großen Antwortmengen):
// Länder mit Meeresküste = alle Länder ohne die Binnenstaaten (Kaspisches Meer zählt nicht als Meer).
add({ key: 'land-kueste', cat: 'geo', fam: 'land', kind: 'name', q: 'Nenne ein Land mit Meeresküste', from: 'land-welt',
  drop: ['Schweiz', 'Österreich', 'Afghanistan', 'Belarus', 'Ungarn', 'Tschechien', 'Serbien', 'Kasachstan', 'Äthiopien', 'Vatikanstadt', 'Slowakei', 'Luxemburg', 'Moldau', 'Nordmazedonien', 'Nepal', 'Mongolei', 'Kirgisistan', 'Simbabwe', 'Tschad', 'Laos', 'Botswana', 'Bolivien', 'San Marino', 'Mali', 'Uganda', 'Burkina Faso', 'Sambia', 'Tadschikistan', 'Bhutan', 'Burundi', 'Niger', 'Zentralafrikanische Republik', 'Turkmenistan', 'Malawi', 'Eswatini', 'Kosovo', 'Südsudan', 'Lesotho', 'Armenien', 'Aserbaidschan', 'Usbekistan', 'Paraguay', 'Ruanda', 'Andorra', 'Liechtenstein'] });

// Abgeschaltet am 28.11.2026: zu speziell oder unvollständige Antwortmenge. Die Fragen bleiben in der Datenbank (inaktiv,
// Statistik bleibt), ihre IDs in ids.json ebenfalls – wieder einschalten = Schlüssel hier entfernen.
export const CATALOG_OFF = new Set(['kombi-hund-k', 'raumsonde', 'firma-Q2414469', 'binnenstaat']);
export const CATALOG = Q.filter(d => !CATALOG_OFF.has(d.key));
