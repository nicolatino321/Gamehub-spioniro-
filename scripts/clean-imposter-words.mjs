#!/usr/bin/env node
/**
 * clean-imposter-words.mjs – Wortliste von „Imposter“ (games/spioniro/words.json) bereinigen und prüfen.
 *
 * Regeln für gute Imposter-Wörter: allgemein bekannt, deutsch, eindeutig, gut umschreibbar.
 *   • ENTFERNEN: englische Begriffe mit deutscher Entsprechung, Fachjargon, Abkürzungen, Marken mit
 *     Doppelbedeutung, Fast-Dubletten (weibliche Form neben männlicher, Ethernet- neben LAN-Kabel …)
 *   • ERSETZEN: englisch → deutsch, Schreibfehler
 *   • Ein Wort steht je Kategorie nur in EINER Hinweisgruppe (sonst bekäme der Imposter einen falschen Hinweis).
 *
 * Aufruf:  node scripts/clean-imposter-words.mjs           # bereinigt + schreibt words.json
 *          node scripts/clean-imposter-words.mjs --check   # prüft nur (CI)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FILE = join(ROOT, 'games', 'spioniro', 'words.json');
const check = process.argv.includes('--check');

const REMOVE = new Set(`
Futsal Padel Rasentennis Hallenfußball Softball Sambo Catchen Skeleton Shorttrack Freestyle-Ski Abfahrtslauf Flossfahren Gehen
Mittelstreckenlauf Bergrennen Zeugwart Ersatzspieler Mittelfeldspieler Krav_Maga Jiu-Jitsu Capoeira Bobfahren
Degu Jungbulle Maulesel Baummarder Iltis Bisamratte Wildkaninchen Feldhase Seerobbe Laufkäfer Karibu Mandrill Pute
Spring_Rolls Fried_Rice Dumplings Chicken_Wings Pulled_Pork Fish_and_Chips Cookie Pancake Bao Satay Tom_Yum Pho Ossobuco
Saltimbocca Arrabbiata Kekstorte Stuten Granola Cidre Mate Latte Fanta Sprite Waffeln Wan_Tan
Mac ThinkPad Chromebook Tower Workstation Android-Phone Pixel-Phone Kindle Switch Access_Point Hub Mesh-System Firewall
Glasfaser-Router DSL-Modem Powerline-Adapter WLAN-Stick Ethernet-Kabel Tastatur-Handballenauflage Bildschirmhalterung
Laptop-Ständer Smart-Heizkörper Smart-Rollladen Office-Suite Systemkamera Mini-Beamer Projektor Dampfgarer Desktop-PC Lüfter
Abziehstrahler Trockenwäsche Tampon Diffusor Dekokugel Plaid Kneifzange Nagelzieher Schlagbohrer Wäschesack Figur
Shirt Top Trägertop Kurzarmshirt Muskelshirt Capri Plisseerock Overknees Stewardess-Kostüm Sportuniform Unterkleid Cape
Ärztin Lehrerin Köchin Kellnerin Schauspielerin Sängerin Sekretärin Schülerin Kindergärtnerin Security Service-Kraft
Controller Personaler Vertriebler Produktmanager Datenbankadministrator IT-Admin Consultant Rezeptionist Kfz-Mechaniker
Kfz-Mechatroniker Fleischer Hirte Grenzpolizist Restaurantleiter Analyst Rettungsassistent Ergotherapeut Anästhesist
Robinie Erle Ulme Graupel Raureif Dunst Plateau Flussbett Gips Ton Ebene Halbinsel
Kingdomino Azul Dixit Ticket_to_Ride Watten Mogeln Schnipp_Schnapp Snowglobes Scrapbook Bullet_Journal Handlettering Vlog
Videomontage Songwriting Poesie Retro-Konsolen Minifiguren Walking Elfer_raus Doppelkopf Schafkopf Canasta Bridge
Register Lernzielkontrolle Mündliche_Prüfung Rechtschreibtest Aushang Wandzeitung Elternbeirat Schulsanitäter Bürette
Präparat Mäppchen Geografie Pausenglocke Lernzielkontrolle Overheadprojektor
Smart Mini Seat Hybrid IC RE RB Nahverkehrszug Linienbus Pedelec Chopper Enduro Raupe Kranwagen Tieflader Sattelschlepper
Gyrokopter Linienflieger Ultraleichtflieger Propellermaschine Rangierlok Standseilbahn Bergbahn Intercity Eurostar Schild
Trolleybus Regionalbahn Jet Tram Wäschespinne
`.split(/\s+/).filter(Boolean).map(w => w.replace(/_/g, ' ')));

const RENAME = {
  Dodgeball: 'Völkerball', Lollipop: 'Lutscher', Conditioner: 'Spülung', Mäuschen: 'Maus', Stewardess: 'Flugbegleiter',
  'Creme brulee': 'Crème brûlée', 'Chicken Nuggets': 'Chicken Nuggets', Hallenbad: 'Hallenbad',
};
// Wörter, die in einer bestimmten Gruppe falsch einsortiert sind: [Kategorie, Gruppe, Wort]
const MISPLACED = [['Haushalt', 'Putzgerät', 'Föhn'], ['Essen', 'Kuchen oder Dessert', 'Tiramisu'], ['Natur', 'Himmelskörper', 'Nebel'],
  ['Natur', 'Himmelskörper', 'Sonne'], ['Freizeit', 'Kartenspiel', 'Schwimmen'], ['Tiere', 'Haustier', 'Leguan'], ['Tiere', 'Afrika-Tier', 'Krokodil'],
  ['Tiere', 'Kälte-Tier', 'Pinguin'], ['Berufe', 'Landwirtschaft', 'Gärtner'], ['Berufe', 'Kreativer Beruf', 'Maler'], ['Natur', 'Landschaft', 'Bucht'],
  ['Natur', 'Gewässer', 'Sumpf']];

const data = JSON.parse(readFileSync(FILE, 'utf8'));
const errors = [];
let removed = 0, renamed = 0;
for (const [cat, cd] of Object.entries(data.categories)) {
  const seen = new Set();
  for (const [gid, g] of Object.entries(cd.hintGroups)) {
    const label = g.hint || gid;
    const out = [];
    for (let w of g.words) {
      const orig = w; w = String(w).trim().replace(/\s+/g, ' ');
      if (RENAME[w] && RENAME[w] !== w) { w = RENAME[w]; renamed++; }
      if (REMOVE.has(w) || MISPLACED.some(([c, h, x]) => c === cat && h === label && x === w)) { removed++; continue; }
      const key = w.toLocaleLowerCase('de');
      if (seen.has(key)) { removed++; continue; }   // Dublette innerhalb der Kategorie (auch über Gruppen hinweg)
      seen.add(key); out.push(w);
      void orig;
    }
    g.words = out;
  }
  cd._totalWords = Object.values(cd.hintGroups).reduce((a, g) => a + g.words.length, 0);
}
// Prüfungen
for (const [cat, cd] of Object.entries(data.categories)) {
  const seen = new Map();
  for (const [gid, g] of Object.entries(cd.hintGroups)) {
    if (g.words.length < 6) errors.push(`${cat} / ${g.hint || gid}: nur ${g.words.length} Wörter`);
    for (const w of g.words) {
      const k = w.toLocaleLowerCase('de');
      if (seen.has(k)) errors.push(`${cat}: „${w}“ doppelt (${seen.get(k)} / ${g.hint || gid})`);
      seen.set(k, g.hint || gid);
      if (REMOVE.has(w)) errors.push(`${cat}: „${w}“ steht auf der Entfernen-Liste`);
      if (w.length < 2 || w.length > 28) errors.push(`${cat}: „${w}“ hat eine ungeeignete Länge`);
    }
  }
}
if (errors.length) { console.error('✗ Imposter-Wortliste:\n  ' + errors.join('\n  ')); process.exit(1); }
const total = Object.values(data.categories).reduce((a, c) => a + c._totalWords, 0);
const json = JSON.stringify(data, null, 2) + '\n';
if (check) {
  if (readFileSync(FILE, 'utf8') !== json) { console.error('✗ words.json ist nicht bereinigt – node scripts/clean-imposter-words.mjs ausführen'); process.exit(1); }
  console.log(`✓ Imposter-Wortliste ok: ${total} Wörter, keine Dubletten`);
} else {
  writeFileSync(FILE, json);
  console.log(`✓ words.json bereinigt: ${removed} entfernt, ${renamed} ersetzt → ${total} Wörter`);
}
