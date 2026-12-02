// One in a Million – kuratierte Fragen gegen ihre Quellen prüfen (Netz, nur für die Redaktion).
//
//   node scripts/oiam/check-sources.mjs f-element  Frage aus dem aktuellen Katalog
//   node scripts/oiam/check-sources.mjs k-planet   Frage aus dem früheren Katalog
//   node scripts/oiam/check-sources.mjs            alle Fragen aus dem früheren Katalog
//   … --strict                                     Exit-Code 1, wenn etwas fehlt (sonst nur Bericht)
//
// Für jede Wikipedia-Quelle ('de:…'/'en:…') wird der Quelltext des Artikels geladen
// (MediaWiki-API, Weiterleitungen werden aufgelöst, 50 Titel je Anfrage, Cache in .cache/oiam/sources/). Dann muss jede
// Antwort – mit Anzeigename oder einer ihrer Schreibweisen – im Text mindestens einer Quelle vorkommen (Vergleich nach
// derselben Normalisierung wie im Spiel). Fehlende Artikel und nicht gefundene Antworten werden gemeldet; sie sind
// von Hand zu prüfen (oft steht die Antwort nur unter anderem Namen oder in einem verlinkten Unterartikel).
// Andere Quellen (https://…) werden nicht automatisch geprüft und im Bericht genannt.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { CURATED, parseList as parseOldList, parseSources } from './kuratiert/index.mjs';
import { FRAGEN, parseList } from './fragen/index.mjs';

const require = createRequire(import.meta.url);
const L = require('../../games/one-in-a-million/logic.js');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CACHE = join(ROOT, '.cache', 'oiam', 'sources');
const args = process.argv.slice(2), STRICT = args.includes('--strict');
const only = new Set(args.filter(a => /^(?:f|k)-/.test(a)));
const UA = 'oiam-quellenpruefung/1.0 (redaktionelle Pruefung eines Quizkatalogs)';
const sleep = ms => new Promise(r => setTimeout(r, ms));

const cacheFile = lang => join(CACHE, lang + '.json');
const cache = {};
const loadCache = lang => (cache[lang] ||= existsSync(cacheFile(lang)) ? JSON.parse(readFileSync(cacheFile(lang), 'utf8')) : {});
const saveCache = lang => { mkdirSync(CACHE, { recursive: true }); writeFileSync(cacheFile(lang), JSON.stringify(cache[lang])); };

async function api(lang, params) {
  const url = `https://${lang}.wikipedia.org/w/api.php?` + new URLSearchParams({ format: 'json', formatversion: '2', ...params });
  for (let i = 0; i < 6; i++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
    if (res.status === 429 || res.status >= 500) { await sleep(1000 * (Number(res.headers.get('retry-after')) || 5 * (i + 1))); continue; }
    if (!res.ok) throw new Error(`${lang}.wikipedia.org: HTTP ${res.status}`);
    return res.json();
  }
  throw new Error(`${lang}.wikipedia.org: zu viele Versuche`);
}
// Quelltexte laden: { titel → text | null (fehlt) }
async function fetchTexts(lang, titles) {
  const c = loadCache(lang), need = [...new Set(titles)].filter(t => !(t in c));
  for (let i = 0; i < need.length; i += 50) {
    const batch = need.slice(i, i + 50);
    const j = await api(lang, { action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', redirects: '1', titles: batch.join('|') });
    const q = j.query || {}, map = new Map(batch.map(t => [t, t]));
    for (const n of q.normalized || []) for (const [k, v] of map) if (v === n.from) map.set(k, n.to);
    for (const r of q.redirects || []) for (const [k, v] of map) if (v === r.from) map.set(k, r.to);
    const pages = new Map((q.pages || []).map(p => [p.title, p]));
    for (const [t, final] of map) {
      const p = pages.get(final);
      c[t] = p && !p.missing && p.revisions ? p.revisions[0].slots.main.content : null;
    }
    saveCache(lang);
    await sleep(800);
  }
  return c;
}
// Text in derselben Normalisierung wie die Antworten (logic.js norm, in Stücken wegen der Längengrenze)
function normText(t) {
  const words = String(t).split(/\s+/), out = [];
  let chunk = '';
  for (const w of words) { if (chunk.length + w.length > 100) { out.push(L.norm(chunk)); chunk = ''; } chunk += ' ' + w; }
  out.push(L.norm(chunk));
  return out.join('');
}

const defs = only.size ? [...FRAGEN, ...CURATED].filter(d => only.has(d.key)) : CURATED;
const unknown = [...only].filter(key => !defs.some(d => d.key === key));
if (unknown.length) {
  console.error('Unbekannte oder inaktive Fragen: ' + unknown.join(', '));
  process.exit(1);
}
const answersOf = d => (d.key.startsWith('f-') ? parseList : parseOldList)(d.a);
const want = { de: [], en: [] };
for (const d of defs) for (const s of parseSources(d.src)) if (s.wiki) want[s.wiki].push(s.title);
const texts = {};
for (const lang of Object.keys(want)) if (want[lang].length) texts[lang] = await fetchTexts(lang, want[lang]);

// Zweite Stufe für Antworten, die in keiner Quelle stehen: eigener Artikel (de) zur Antwort – Anzeigename oder eine
// Schreibweise – und darin eines der Stichwörter der Frage (Feld `kw`, z. B. ['legierung']). Belegt, dass es die
// Antwort gibt und sie zur Kategorie gehört; ohne `kw` wird nur das Vorhandensein des Artikels gemeldet.
const candidates = new Map();       // Antwort-Schlüssel → Titel-Kandidaten
async function articleFallback(missingByDef) {
  const titles = [];
  for (const [d, names] of missingByDef) for (const a of answersOf(d).filter(x => names.includes(x.name))) {
    const c = [...new Set([a.name, a.name.replace(/\s*\([^)]*\)\s*/g, ' ').trim(), ...a.aliases])].filter(t => t.length >= 3).slice(0, 4);
    candidates.set(d.key + '|' + a.name, c); titles.push(...c);
  }
  return titles.length ? fetchTexts('de', titles) : {};
}

let problems = 0, checked = 0, other = 0, viaArticle = 0;
const normCache = new Map();
const missingByDef = new Map();
for (const d of defs) {
  const srcs = parseSources(d.src), pages = [];
  const notes = [];
  for (const s of srcs) {
    if (!s.wiki) { other++; notes.push(`nicht automatisch geprüft: ${s.url}`); continue; }
    const t = texts[s.wiki][s.title];
    if (t == null) { notes.push(`Artikel fehlt: ${s.wiki}:${s.title}`); continue; }
    const k = s.wiki + ':' + s.title;
    if (!normCache.has(k)) normCache.set(k, normText(t));
    pages.push(normCache.get(k));
  }
  const missing = [];
  if (pages.length) for (const a of answersOf(d)) {
    checked++;
    const forms = [a.name, a.name.replace(/\s*\([^)]*\)\s*/g, ' '), ...a.aliases].map(f => L.norm(f)).filter(k => k.length >= 2);
    if (!forms.some(f => pages.some(p => p.includes(f)))) missing.push(a.name);
  }
  missingByDef.set(d, { missing, notes, pages: pages.length });
}
const fb = await articleFallback([...missingByDef].map(([d, r]) => [d, r.missing]));
for (const [d, r] of missingByDef) {
  const kws = (d.kw || []).map(k => L.norm(k)).filter(Boolean);
  const still = [], weak = [];
  for (const name of r.missing) {
    const texts = (candidates.get(d.key + '|' + name) || []).map(t => fb[t]).filter(Boolean);
    if (!texts.length) { still.push(name); continue; }
    if (!kws.length) { weak.push(name); continue; }
    if (texts.some(t => { const n = normText(t); return kws.some(k => n.includes(k)); })) viaArticle++;
    else still.push(name + ' (Artikel ohne Stichwort)');
  }
  if (still.length || r.notes.some(n => n.startsWith('Artikel fehlt'))) problems++;
  if (still.length || weak.length || r.notes.length) {
    const head = !r.pages ? 'keine Wikipedia-Quelle geladen – nicht automatisch geprüft'
      : still.length ? 'kein Treffer im geprüften Quelltext: ' + still.join(', ') : 'alle Antwortnamen in den geprüften Texten oder als Artikeltitel gefunden';
    console.log(`${d.key}: ${head}`);
    if (weak.length) console.log(`    nur eigener Artikel vorhanden (kein Stichwort „kw“ angegeben): ${weak.join(', ')}`);
    for (const n of r.notes) console.log('    ' + n);
  }
}
console.log(`\n${defs.length} Fragen, ${checked} Antworten geprüft (${viaArticle} davon über den eigenen Artikel) · ${problems} Fragen mit Auffälligkeiten · ${other} Quellen ohne automatische Prüfung`);
if (STRICT && problems) process.exit(1);
