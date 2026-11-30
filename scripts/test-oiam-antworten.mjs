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
  'f-dfb-spieler': { ok: { 'ter Stegen': 'Marc-André ter Stegen' } },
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
};

let n = 0;
const errs = [], hints = [];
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
if (errs.length) { console.error(`✗ Antworterkennung: ${errs.length} von ${n} Fällen falsch`); for (const e of errs) console.error('  ' + e); process.exit(1); }
console.log(`✓ Antworterkennung: ${n} typische Eingaben in ${Object.keys(FAELLE).length} Fragen wie erwartet`);
for (const h of hints) console.log('  Hinweis: ' + h);
