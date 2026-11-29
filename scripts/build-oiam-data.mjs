#!/usr/bin/env node
// One in a Million – Datenimport: Fragen + gültige Antworten + Aliasse + Bekanntheit → Seed-SQL.
//
//   node scripts/build-oiam-data.mjs            Daten holen (Cache in .cache/oiam), Datensatz + SQL schreiben
//   node scripts/build-oiam-data.mjs --offline  nur aus dem gespeicherten Datensatz neu erzeugen (kein Netz)
//   node scripts/build-oiam-data.mjs --check    prüfen, ob supabase/seed/oiam_questions.sql zum Datensatz passt (CI)
//   … --only key1,key2                          nur diese Fragen neu holen (Rest bleibt aus dem Datensatz)
//
// Quellen (geprüft 27.11.2026): Wikidata SPARQL (CC0), PokéAPI REST (frei, Fair Use, Ergebnisse werden gecacht),
// Wikimedia Pageviews API (Aufrufzahlen de.wikipedia, letzte 12 vollen Monate), MediaWiki-API (Titel/Weiterleitungen).
// Ausgaben:
//   supabase/seed/oiam/dataset.json   kompakter Datensatz (Quelle für --offline/--check)
//   supabase/seed/oiam/ids.json       stabile IDs (Frage-Schlüssel → ID, Antwort-Referenz → ID); nie von Hand ändern
//   supabase/seed/oiam_questions.sql  Seed für 86_one_in_a_million.sql
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { QUESTIONS, CATEGORIES } from './oiam/questions.mjs';
import { OVERRIDES } from './oiam/overrides.mjs';

const require = createRequire(import.meta.url);
const L = require('../games/one-in-a-million/logic.js');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.cache', 'oiam');
const OUT_DIR = join(ROOT, 'supabase', 'seed', 'oiam');
const DATASET = join(OUT_DIR, 'dataset.json');
const IDS = join(OUT_DIR, 'ids.json');
const SQL_OUT = join(ROOT, 'supabase', 'seed', 'oiam_questions.sql');
const UA = 'SpielhubQuizDataBuild/1.0 (educational quiz dataset; contact via repository)';
const args = process.argv.slice(2);
const OFFLINE = args.includes('--offline'), CHECK = args.includes('--check');
// Aufrufzahlen nur auf Wunsch: Wikipedia drosselt nicht angemeldete Clients bei ~30.000 Titeln auf ~1 Anfrage/45 s.
// Mit WIKIMEDIA_TOKEN (persönliches API-Token, höhere Limits) ist der Abruf in Minuten erledigt.
const PAGEVIEWS = args.includes('--pageviews');
const WM_TOKEN = process.env.WIKIMEDIA_TOKEN || '';
const ONLY = (() => { const i = args.indexOf('--only'); return i >= 0 ? new Set(String(args[i + 1] || '').split(',').filter(Boolean)) : null; })();
const MIN_ANSWERS = 10, MAX_ANSWERS = 1500;
// Wikidata-Sonderfälle: Staat als „Königreich …“ geführt → Anzeigename, Wikipedia-Titel, Zusatz-Aliasse
const LABEL_FIX = {
  Q756617: ['Dänemark', 'Dänemark', ['Denmark', 'Daenemark'], 'Q35'],          // 4. Wert: Bekanntheit vom Land selbst
  Q29999: ['Niederlande', 'Niederlande', ['Holland', 'Netherlands'], 'Q55'],
  Q148: ['China', 'China', ['Volksrepublik China', 'VR China', 'PRC']],
  Q30: ['USA', 'Vereinigte Staaten', ['Vereinigte Staaten', 'United States', 'US', 'Amerika', 'Vereinigte Staaten von Amerika']],
  Q145: ['Vereinigtes Königreich', 'Vereinigtes Königreich', ['Großbritannien', 'England', 'UK', 'Britannien', 'United Kingdom']],
};

const sleep = ms => new Promise(r => setTimeout(r, ms));
const readJson = (f, d) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch (_) { return d; } };
const writeJson = (f, v, pretty) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify(v, null, pretty ? 1 : 0) + '\n'); };

// patient: Wikimedia drosselt nicht angemeldete Clients stark – dann lange warten statt abbrechen
async function http(url, opts = {}, tries = 6) {
  if (opts.patient) tries = Math.max(tries, 14);
  const pause = ms => { if (opts.patient) process.stdout.write(`\n    (gedrosselt – warte ${Math.round(ms / 1000)} s)`); return sleep(ms); };
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { ...opts, headers: { 'User-Agent': UA, ...(WM_TOKEN && /wikipedia.org|wikimedia.org/.test(url) ? { Authorization: 'Bearer ' + WM_TOKEN } : {}), ...(opts.headers || {}) }, signal: AbortSignal.timeout(opts.timeout || 90000) });
      if (res.status === 404) return null;
      if (res.status >= 500 && opts.fail5xx && i >= 1) throw new Error(`HTTP ${res.status} (Abfrage zu aufwendig)`);
      if (res.status === 429 || res.status >= 500) {
        const ra = Number(res.headers.get('retry-after')) || 0;
        await pause(Math.min(180000, ra * 1000 || (opts.patient ? 15000 : 4000) * (i + 1)) + Math.random() * 1000); continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url.slice(0, 120)}`);
      const text = await res.text();
      try { return JSON.parse(text); } catch (_) {
        if (/too many requests/i.test(text)) { await pause((opts.patient ? 20000 : 5000) * (i + 1)); continue; }
        throw new Error('Keine JSON-Antwort: ' + text.slice(0, 80));
      }
    } catch (e) {
      // zu aufwendige SPARQL-Abfrage (Zeitüberschreitung): nicht wiederholen – sie verbraucht nur das Zeitbudget bei WDQS
      if (opts.fail5xx && /abort|timeout|aufwendig/i.test(String(e && (e.name + ' ' + e.message)))) throw new Error('Zeitüberschreitung (Abfrage zu aufwendig)');
      if (i === tries - 1) throw e;
      await sleep(1500 * (i + 1));
    }
  }
  return null;
}
async function sparql(query) {
  // GET (cachebar, wird von WDQS zügig beantwortet; POST lief im Test regelmäßig in 504-Timeouts)
  const j = await http('https://query.wikidata.org/sparql?query=' + encodeURIComponent(query.replace(/\s+/g, ' ')), { headers: { Accept: 'application/sparql-results+json' }, timeout: 45000, patient: true, fail5xx: true }, 4);
  await sleep(900);
  if (!j) return null;
  return (j.results && j.results.bindings) || [];
}
const v = (b, k) => (b[k] ? b[k].value : '');
const qid = uri => String(uri).replace(/^.*\//, '');

async function pool(items, n, fn) {
  let i = 0; const out = [];
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}

// ── 1. Entitäten prüfen ─────────────────────────────────────────────────────
async function checkEntities(qs) {
  const ents = {};
  for (const q of qs) for (const [id, label] of Object.entries(q.ents || {})) ents[id] = label;
  const ids = Object.keys(ents);
  if (!ids.length) return new Set();
  const rows = await sparql(`SELECT ?i ?l WHERE { VALUES ?i { ${ids.map(x => 'wd:' + x).join(' ')} } ?i rdfs:label ?l . FILTER(LANG(?l) IN ("de","en","mul")) }`);
  if (!rows) throw new Error('Entitätsprüfung fehlgeschlagen (WDQS nicht erreichbar)');
  const labels = {};
  for (const r of rows) (labels[qid(v(r, 'i'))] ||= []).push(v(r, 'l').toLowerCase());
  const bad = new Set();
  for (const [id, want] of Object.entries(ents)) {
    const w = want.toLowerCase();
    if (!(labels[id] || []).some(l => l.includes(w) || w.includes(l))) { bad.add(id); console.warn(`  ! Entität ${id}: erwartet „${want}“, gefunden ${JSON.stringify(labels[id] || [])}`); }
  }
  return bad;
}

// ── 2. Quellen ──────────────────────────────────────────────────────────────
// SPARQL liefert nur Element, Sitelinks und ggf. wissenschaftlichen Namen; Labels/Aliasse/Wikipedia-Titel
// kommen gebündelt über wbgetentities (fillEntities) – große GROUP-BY-Abfragen laufen bei WDQS in Timeouts.
async function fetchWikidata(q) {
  const file = join(CACHE, 'wd', q.key + '.json');
  if (existsSync(file)) return readJson(file, []);
  // flach formulieren: Unterabfragen ({ SELECT DISTINCT … }) bringen den WDQS-Optimierer in Timeouts
  const query = `SELECT ?item (MAX(?sl_) AS ?sl) (SAMPLE(?s) AS ?sci) WHERE {
  ${q.where}
  ?item wikibase:sitelinks ?sl_ . FILTER(?sl_ >= ${q.min || 0})
  OPTIONAL { ?item wdt:P225 ?s }
} GROUP BY ?item`;
  const rows = await sparql(query);
  if (rows === null) throw new Error('SPARQL fehlgeschlagen');
  const out = rows.map(r => ({ ref: qid(v(r, 'item')), sl: Number(v(r, 'sl')) || 0, sci: v(r, 'sci'), de: '', en: '', mul: '', aliases: [], dewiki: '' }));
  if (out.length) writeJson(file, out);
  return out;
}
async function fillEntities(lists) {
  const file = join(CACHE, 'entities.json');
  const cache = readJson(file, {});
  const ids = [...new Set(lists.flat().map(r => r.ref).filter(x => /^Q\d+$/.test(x)))].filter(x => !(x in cache));
  console.log(`  Wikidata-Einträge: ${ids.length} neu …`);
  // Gebündelt über SPARQL (VALUES, 200 je Abfrage): die Action-API (wbgetentities) drosselt nicht angemeldete
  // Clients bei vielen Anfragen auf eine Anfrage pro ~50 s; Nachschlagen per VALUES ist für WDQS billig.
  const B = 200;
  for (let i = 0; i < ids.length; i += B) {
    const batch = ids.slice(i, i + B);
    const rows = await sparql(`SELECT ?i ?k ?v WHERE { VALUES ?i { ${batch.map(x => 'wd:' + x).join(' ')} }
      { ?i rdfs:label ?v . FILTER(LANG(?v) IN ("de", "en", "mul")) BIND(CONCAT("l", LANG(?v)) AS ?k) }
      UNION { ?i skos:altLabel ?v . FILTER(LANG(?v) IN ("de", "en", "mul")) BIND(CONCAT("a", LANG(?v)) AS ?k) }
      UNION { ?s schema:about ?i ; schema:isPartOf <https://de.wikipedia.org/> ; schema:name ?v . BIND("w" AS ?k) } }`);
    if (!rows) throw new Error('Labels/Aliasse: SPARQL fehlgeschlagen');
    const acc = {};
    for (const id of batch) acc[id] = { de: '', en: '', mul: '', al: { de: [], mul: [], en: [] }, dewiki: '' };
    for (const r of rows) {
      const e = acc[qid(v(r, 'i'))], k = v(r, 'k'), val = v(r, 'v');
      if (!e) continue;
      if (k === 'w') e.dewiki = val;
      else if (k[0] === 'l') e[k.slice(1)] = val;
      else if (e.al[k.slice(1)]) e.al[k.slice(1)].push(val);
    }
    for (const id of batch) { const e = acc[id]; cache[id] = { de: e.de, en: e.en, mul: e.mul, aliases: [...e.al.de, ...e.al.mul, ...e.al.en].slice(0, 16), dewiki: e.dewiki }; }
    writeJson(file, cache);
    process.stdout.write(`\r    … ${Math.min(i + B, ids.length)}/${ids.length}   `);
  }
  writeJson(file, cache);
  for (const list of lists) for (const r of list) {
    const e = cache[r.ref];
    if (e && !r.listTitle && !r.ref.startsWith('poke:')) Object.assign(r, { de: e.de, en: e.en, mul: e.mul, aliases: e.aliases, dewiki: e.dewiki });
  }
}

let pokeSpecies = null;
async function pokeData() {
  if (pokeSpecies) return pokeSpecies;
  const file = join(CACHE, 'poke', 'species.json');
  const cached = readJson(file, null);
  if (cached) return (pokeSpecies = cached);
  const list = await http('https://pokeapi.co/api/v2/pokemon-species?limit=2000');
  const ids = list.results.map(r => Number(r.url.match(/\/(\d+)\/?$/)[1])).filter(n => n > 0);
  console.log(`  PokéAPI: ${ids.length} Arten …`);
  const species = {};
  await pool(ids, 4, async id => {
    const s = await http(`https://pokeapi.co/api/v2/pokemon-species/${id}`);
    if (!s) return;
    const nm = l => (s.names.find(n => n.language.name === l) || {}).name || '';
    species[id] = { id, de: nm('de'), en: nm('en') || s.name, gen: Number(String(s.generation.url).match(/\/(\d+)\/?$/)[1]),
      legendary: !!(s.is_legendary || s.is_mythical) };
  });
  const types = {};
  for (const t of ['normal', 'fire', 'water', 'grass', 'electric', 'ice', 'fighting', 'poison', 'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy']) {
    const j = await http(`https://pokeapi.co/api/v2/type/${t}`);
    types[t] = j.pokemon.map(p => Number(p.pokemon.url.match(/\/(\d+)\/?$/)[1])).filter(n => species[n]);
  }
  // Bekanntheit: Sitelinks der Wikidata-Einträge „Pokémon-Spezies“ (Abgleich über den englischen Namen)
  const rows = await sparql('SELECT ?item ?l ?sl WHERE { ?t wdt:P279 wd:Q3966183 . ?item wdt:P31 ?t ; wikibase:sitelinks ?sl ; rdfs:label ?l . FILTER(LANG(?l) IN ("en", "mul")) }');
  const sl = {};
  for (const r of rows || []) { const k = L.norm(v(r, 'l')); sl[k] = Math.max(sl[k] || 0, Number(v(r, 'sl')) || 0); }
  for (const s of Object.values(species)) s.sl = sl[L.norm(s.en)] || 0;
  pokeSpecies = { species, types };
  writeJson(file, pokeSpecies);
  return pokeSpecies;
}
async function fetchPoke(q) {
  const { species, types } = await pokeData();
  let list = Object.values(species);
  if (q.gen) list = list.filter(s => s.gen === q.gen);
  if (q.type) { const set = new Set(types[q.type]); list = list.filter(s => set.has(s.id)); }
  if (q.legendary) list = list.filter(s => s.legendary);
  return list.map(s => ({ ref: 'poke:' + s.id, sl: s.sl, dewiki: s.de, de: s.de, en: s.en, mul: '', sci: '', aliases: [] }));
}

function parseList(q) {
  return q.list.split(';').map(x => x.trim()).filter(Boolean).map(entry => {
    const [names, title] = entry.split('@');
    const parts = names.split('|').map(x => x.trim()).filter(Boolean);
    return { ref: 'list:' + L.norm(parts[0]), sl: 0, dewiki: (title || parts[0]).trim(), de: parts[0], en: '', mul: '', sci: '', aliases: parts.slice(1), listTitle: true };
  }).map((r, i) => Object.assign(r, { listIdx: i }));
}

// Wikipedia-Titel auflösen (Weiterleitungen, Begriffsklärungen) + Wikidata-ID für Sitelinks
async function resolveTitles(titles) {
  const file = join(CACHE, 'titles.json');
  const cache = readJson(file, {});
  const todo = [...new Set(titles)].filter(t => t && !(t in cache));
  for (let i = 0; i < todo.length; i += 50) {
    const batch = todo.slice(i, i + 50);
    const url = 'https://de.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1&prop=pageprops&ppprop=disambiguation|wikibase_item&titles=' + encodeURIComponent(batch.join('|'));
    const j = await http(url, { patient: true });
    const norm = {}, redir = {};
    for (const n of (j && j.query && j.query.normalized) || []) norm[n.from] = n.to;
    for (const r of (j && j.query && j.query.redirects) || []) redir[r.from] = r.to;
    const pages = {};
    for (const p of (j && j.query && j.query.pages) || []) pages[p.title] = p;
    for (const t of batch) {
      let x = norm[t] || t; x = redir[x] || x;
      const p = pages[x];
      cache[t] = p && !p.missing && !(p.pageprops && 'disambiguation' in p.pageprops) ? { t: x, q: (p.pageprops && p.pageprops.wikibase_item) || '' } : null;
    }
    if (i % 1000 === 0) writeJson(file, cache);
    await sleep(700);
  }
  writeJson(file, cache);
  return cache;
}
async function sitelinksOf(qids) {
  const file = join(CACHE, 'sitelinks.json');
  const cache = readJson(file, {});
  const todo = [...new Set(qids)].filter(q => q && !(q in cache));
  for (let i = 0; i < todo.length; i += 300) {
    const rows = await sparql(`SELECT ?i ?sl WHERE { VALUES ?i { ${todo.slice(i, i + 300).map(x => 'wd:' + x).join(' ')} } ?i wikibase:sitelinks ?sl }`);
    if (!rows) continue;
    for (const x of todo.slice(i, i + 300)) cache[x] = 0;
    for (const r of rows) cache[qid(v(r, 'i'))] = Number(v(r, 'sl')) || 0;
  }
  writeJson(file, cache);
  return cache;
}
// Aufrufzahlen: Monatsmittel der letzten 12 vollen Monate (Stand: Build-Zeitpunkt)
function pvRange() {
  const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1);
  const end = d.toISOString().slice(0, 7).replace('-', '');
  d.setUTCMonth(d.getUTCMonth() - 11);
  return [d.toISOString().slice(0, 7).replace('-', '') + '01', end + '28'];
}
// Aufrufzahlen über die MediaWiki-API (PageViewInfo: Tageswerte der letzten 60 Tage, 50 Titel je Anfrage).
// Die REST-Einzelabfrage (/metrics/pageviews/per-article) wird bei vielen Titeln sofort gedrosselt (429).
// Wert = Monatsmittel (Summe der 60 Tage / 2).
async function pageviews(titles) {
  const file = join(CACHE, 'pageviews.json');
  const cache = readJson(file, {});
  const todo = [...new Set(titles)].filter(t => t && !(t in cache));
  console.log(`  Aufrufzahlen: ${todo.length} neue Titel (letzte 60 Tage) …`);
  for (let i = 0; i < todo.length; i += 50) {
    const batch = todo.slice(i, i + 50);
    let cont = '', guard = 0;
    const sums = {};
    do {
      const url = 'https://de.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&prop=pageviews&pvipdays=60&titles=' +
        encodeURIComponent(batch.join('|')) + (cont ? '&pvipcontinue=' + encodeURIComponent(cont) : '');
      const j = await http(url, { timeout: 60000, patient: true }, 5);
      for (const p of (j && j.query && j.query.pages) || []) {
        if (!p.pageviews) continue;
        const s = Object.values(p.pageviews).reduce((a, x) => a + (x || 0), 0);
        sums[p.title] = (sums[p.title] || 0) + s;
      }
      cont = j && j.continue && j.continue.pvipcontinue;
      await sleep(800);
    } while (cont && ++guard < 10);
    for (const t of batch) cache[t] = Math.round((sums[t] || 0) / 2);
    if ((i / 50) % 20 === 0) { writeJson(file, cache); process.stdout.write(`\r    … ${Math.min(i + 50, todo.length)}/${todo.length}   `); }
  }
  writeJson(file, cache);
  return cache;
}

// ── 3. Aliasse ──────────────────────────────────────────────────────────────
const stripParen = s => s.replace(/\s*\([^)]*\)\s*$/, '').trim();
function aliasesOf(a, person) {
  const strong = new Set(), weak = new Set();
  const addS = s => { s = String(s || '').trim(); if (s && s.length <= 70 && !/^Q\d+$/.test(s)) { strong.add(s); const p = stripParen(s); if (p && p !== s) strong.add(p); } };
  [a.name, a.de, a.mul, a.en, a.sci].forEach(addS);
  (a.extra || []).forEach(addS);
  a.aliases.slice(0, 12).forEach(addS);
  for (const s of [...strong]) {
    if (s.includes('&')) { strong.add(s.replace(/&/g, 'und')); strong.add(s.replace(/&/g, 'and')); }
    const sub = s.split(/\s[–—-]\s|:\s/);
    if (sub.length > 1 && sub[sub.length - 1].length >= 6) weak.add(sub[sub.length - 1]);
  }
  if (person) for (const s of [a.name, a.de, a.mul, a.en]) {
    const w = stripParen(String(s || '')).split(/\s+/).filter(Boolean);
    if (w.length >= 2 && w[w.length - 1].length >= 4 && !/^(I|II|III|IV|V|VI|VII|VIII|IX|X|der|von|de|van)$/i.test(w[w.length - 1])) weak.add(w[w.length - 1]);
  }
  return { strong: [...strong], weak: [...weak].filter(x => !strong.has(x)) };
}

// ── 4. Aufbereitung je Frage ────────────────────────────────────────────────
function prepare(q, raw, titleMap, slMap, pv) {
  let answers = raw.map(r => {
    const fix = LABEL_FIX[r.ref];
    const raw0 = fix ? fix[0] : (r.de || r.mul || r.en || '').trim();
    const name = raw0.charAt(0).toLocaleUpperCase('de-DE') + raw0.slice(1);   // Wikidata schreibt Gattungsbegriffe klein
    let title = fix ? fix[1] : r.dewiki;
    let sl = fix && fix[3] && slMap[fix[3]] ? slMap[fix[3]] : r.sl;
    if (r.listTitle || r.ref.startsWith('poke:')) {
      const t = titleMap[title];
      title = t && !(r.ref.startsWith('poke:') && /^(Liste|Pokémon)/.test(t.t)) ? t.t : '';
      if (r.listTitle && t && t.q) sl = slMap[t.q] || 0;
    }
    const views = title ? (pv[title] || 0) : 0;
    const pop = Math.log10(1 + views) + 0.5 * Math.log10(1 + sl);
    return { ref: r.ref, name, de: r.de, en: r.en, mul: r.mul, sci: r.sci, aliases: r.aliases, extra: fix ? fix[2] : [], sl, views, pop, li: r.listIdx };
  }).filter(a => a.name && a.name.length <= 70 && !/^Q\d+$/.test(a.name) && L.norm(a.name));
  // Dubletten (gleicher normalisierter Name) zusammenführen: die bekanntere bleibt, Aliasse werden vereinigt
  const byName = new Map();
  for (const a of answers.sort((x, y) => y.pop - x.pop)) {
    const k = L.norm(a.name);
    const had = byName.get(k);
    if (had) { had.aliases.push(a.de, a.en, a.mul, ...a.aliases); continue; }
    byName.set(k, a);
  }
  answers = [...byName.values()].sort((x, y) => y.pop - x.pop || x.name.localeCompare(y.name, 'de'));
  if (q.src === 'list') {
    // Redaktionelle Listen sind nach geschätzter Geläufigkeit geordnet; Sitelinks allein passen schlecht zu
    // Alltagsbegriffen (z. B. „Polizist“ → Artikel „Polizeivollzugsbeamter“). Mischung: 2/3 Listenrang, 1/3 Sitelink-Rang.
    const m = answers.length, slRank = new Map(answers.map((a, i) => [a, i / m]));
    for (const a of answers) a.pop = -((2 / 3) * (a.li / m) + (1 / 3) * slRank.get(a));
    answers.sort((x, y) => y.pop - x.pop || x.li - y.li);
  }
  if (answers.length > MAX_ANSWERS) answers = answers.slice(0, MAX_ANSWERS);
  const n = answers.length;
  answers.forEach((a, i) => { a.prior = L.priorTier(i, n); });
  const ov = OVERRIDES[q.key] || {};
  for (const a of answers) if (a.name in ov) a.prior = ov[a.name];   // redaktionelle Korrektur (scripts/oiam/overrides.mjs)
  // Alias-Schlüssel: stark (Namen) schlägt schwach (Nachname, Untertitel); stark mehrdeutig → verworfen,
  // schwach mehrdeutig → bekannteste Antwort
  const keyMap = new Map();
  answers.forEach((a, i) => {
    const { strong, weak } = aliasesOf(a, q.person);
    const put = (s, lvl) => {
      for (const key of new Set([L.norm(s)])) {
        if (!key || key.length > 60) continue;
        const e = keyMap.get(key) || { lvl: 0, ids: new Map() };
        if (lvl > e.lvl) { e.lvl = lvl; e.ids = new Map(); }
        if (lvl === e.lvl && !e.ids.has(i)) e.ids.set(i, lvl === 3 ? 3 : lvl);
        keyMap.set(key, e);
      }
    };
    put(a.name, 3);
    strong.forEach(s => put(s, 2));
    weak.forEach(s => put(s, 1));
  });
  const keys = [];
  let dropped = 0;
  for (const [key, e] of [...keyMap.entries()].sort((x, y) => x[0] < y[0] ? -1 : 1)) {
    const ids = [...e.ids.keys()];
    if (ids.length === 1) keys.push([key, ids[0]]);
    else if (e.lvl === 1) keys.push([key, Math.min(...ids)]);          // schwach: bekannteste (Liste ist nach Bekanntheit sortiert)
    else dropped++;
  }
  return { answers, keys, dropped };
}

function difficulty(n) { return n >= 100 ? 1 : n >= 40 ? 2 : 3; }   // 1 leicht · 2 mittel · 3 schwer

// ── 5. SQL ──────────────────────────────────────────────────────────────────
const sq = s => "'" + String(s).replace(/'/g, "''") + "'";
function toSql(ds) {
  const out = [];
  out.push('-- GENERIERT von scripts/build-oiam-data.mjs – nicht von Hand ändern.');
  out.push(`-- Stand der Daten: ${ds.built} · ${ds.questions.length} Fragen · ${ds.questions.reduce((a, q) => a + q.answers.length, 0)} Antworten.`);
  out.push('-- Setzt supabase/schema/86_one_in_a_million.sql voraus. Idempotent; Spielerstatistiken bleiben erhalten.');
  out.push('begin;');
  out.push('insert into public.oiam_categories(key, name, sort) values');
  out.push(CATEGORIES.map(([k, n], i) => `(${sq(k)}, ${sq(n)}, ${i})`).join(',\n') + '\non conflict (key) do update set name = excluded.name, sort = excluded.sort;');
  out.push('update public.oiam_questions set active = false;');
  for (const q of ds.questions) {
    out.push(`insert into public.oiam_questions(id, key, cat, prompt, difficulty, daily_ok, answer_count, active) values (${q.id}, ${sq(q.key)}, ${sq(q.cat)}, ${sq(q.q)}, ${q.difficulty}, ${q.daily ? 'true' : 'false'}, ${q.answers.length}, true)
on conflict (id) do update set key = excluded.key, cat = excluded.cat, prompt = excluded.prompt, difficulty = excluded.difficulty, daily_ok = excluded.daily_ok, answer_count = excluded.answer_count, active = true;`);
    out.push(`update private.oiam_answers set active = false where question_id = ${q.id} and source = 'seed';`);
    for (let i = 0; i < q.answers.length; i += 400) {
      out.push('insert into private.oiam_answers(id, question_id, ref, name, pop, views, prior_tier, active, source) values');
      out.push(q.answers.slice(i, i + 400).map(a => `(${a.id}, ${q.id}, ${sq(a.ref)}, ${sq(a.name)}, ${a.pop}, ${a.views}, ${a.prior}, true, 'seed')`).join(',\n'));
      out.push('on conflict (id) do update set name = excluded.name, pop = excluded.pop, views = excluded.views, prior_tier = excluded.prior_tier, active = true;');
    }
    out.push(`delete from private.oiam_aliases where question_id = ${q.id} and source = 'seed';`);
    for (let i = 0; i < q.keys.length; i += 800) {
      out.push('insert into private.oiam_aliases(question_id, key, answer_id, source) values');
      out.push(q.keys.slice(i, i + 800).map(([k, aid]) => `(${q.id}, ${sq(k)}, ${aid}, 'seed')`).join(',\n'));
      out.push('on conflict (question_id, key) do nothing;');
    }
  }
  out.push('select private.oiam_seed_tiers();');
  out.push('commit;');
  return out.join('\n') + '\n';
}

// Stabile IDs: Frage-Schlüssel und (Frage, Antwort-Referenz) behalten ihre Nummer über alle Builds,
// damit Spielerstatistiken und laufende Partien gültig bleiben.
function assignIds(ds, ids, create) {
  if (!ids) return false;
  for (const q of ds.questions) {
    if (!ids.q[q.key]) { if (!create) return false; ids.q[q.key] = ids.nextQ++; }
    q.id = ids.q[q.key];
    for (const a of q.answers) {
      const k = q.key + '|' + a.ref;
      if (!ids.a[k]) { if (!create) return false; ids.a[k] = ids.nextA++; }
      a.id = ids.a[k];
    }
    const byRef = new Map(q.answers.map(a => [a.ref, a.id]));
    q.keys = q.keys.map(([key, x]) => [key, typeof x === 'number' ? x : byRef.get(x)]).filter(([, x]) => x);
  }
  return true;
}

// ── Ablauf ──────────────────────────────────────────────────────────────────
async function main() {
  if (CHECK) {
    const ds = readJson(DATASET, null);
    if (!ds) { console.error('Datensatz fehlt: supabase/seed/oiam/dataset.json'); process.exit(1); }
    if (!assignIds(ds, readJson(IDS, null), false)) { console.error('supabase/seed/oiam/ids.json passt nicht zum Datensatz – Build ausführen.'); process.exit(1); }
    const want = toSql(ds), have = existsSync(SQL_OUT) ? readFileSync(SQL_OUT, 'utf8') : '';
    if (want !== have) { console.error('supabase/seed/oiam_questions.sql ist veraltet – node scripts/build-oiam-data.mjs --offline'); process.exit(1); }
    const n = ds.questions.length, a = ds.questions.reduce((s, q) => s + q.answers.length, 0);
    if (n < 250) { console.error(`Zu wenige Fragen im Datensatz: ${n}`); process.exit(1); }
    console.log(`✓ One in a Million: ${n} Fragen, ${a} Antworten, SQL aktuell`);
    return;
  }
  const ids = readJson(IDS, { q: {}, a: {}, nextQ: 1, nextA: 1 });
  let ds;
  if (OFFLINE) {
    ds = readJson(DATASET, null);
    if (!ds) throw new Error('Kein Datensatz vorhanden – erst ohne --offline bauen.');
  } else {
    mkdirSync(CACHE, { recursive: true });
    const old = readJson(DATASET, { questions: [] });
    const keep = new Map(old.questions.map(q => [q.key, q]));
    const todo = QUESTIONS.filter(q => !ONLY || ONLY.has(q.key));
    console.log(`Prüfe Entitäten …`);
    const badEnt = await checkEntities(todo);
    const raw = {};
    let k = 0;
    for (const q of todo) {
      k++;
      if (Object.keys(q.ents || {}).some(id => badEnt.has(id))) { console.warn(`  ✗ ${q.key}: Entität ungültig – übersprungen`); continue; }
      try {
        raw[q.key] = q.src === 'wd' ? await fetchWikidata(q) : q.src === 'poke' ? await fetchPoke(q) : parseList(q);
        process.stdout.write(`\r  ${k}/${todo.length} ${q.key}: ${raw[q.key].length}            `);
      } catch (e) { console.warn(`\n  ✗ ${q.key}: ${e.message}`); }
    }
    await fillEntities(Object.values(raw));
    console.log('\nTitel und Aufrufzahlen …');
    const titles = [];
    for (const [key, list] of Object.entries(raw)) for (const r of list) {
      const fix = LABEL_FIX[r.ref];
      if (r.listTitle || r.ref.startsWith('poke:')) titles.push(r.dewiki); else if (fix) titles.push(fix[1]); else if (r.dewiki) titles.push(r.dewiki);
    }
    const titleMap = await resolveTitles(titles.filter((t, i, a) => t && a.indexOf(t) === i));
    const slMap = await sitelinksOf(Object.values(titleMap).filter(Boolean).map(t => t.q).concat(Object.values(LABEL_FIX).map(x => x[3]).filter(Boolean)));
    const pvTitles = new Set();
    for (const [key, list] of Object.entries(raw)) for (const r of list) {
      const fix = LABEL_FIX[r.ref];
      if (r.listTitle || r.ref.startsWith('poke:')) { const t = titleMap[r.dewiki]; if (t) pvTitles.add(t.t); }
      else if (fix) pvTitles.add(fix[1]); else if (r.dewiki) pvTitles.add(r.dewiki);
    }
    // ohne --pageviews einheitlich nur Sitelinks (innerhalb jeder Frage dasselbe Maß → faire Rangfolge)
    const pv = PAGEVIEWS ? await pageviews([...pvTitles]) : {};
    const questions = [];
    for (const q of QUESTIONS) {
      if (!raw[q.key]) { if (keep.has(q.key)) questions.push(keep.get(q.key)); continue; }
      const { answers, keys, dropped } = prepare(q, raw[q.key], titleMap, slMap, pv);
      if (answers.length < MIN_ANSWERS) { console.warn(`  – ${q.key}: nur ${answers.length} Antworten – nicht aufgenommen`); continue; }
      questions.push({ key: q.key, cat: q.cat, q: q.q, src: q.src, difficulty: difficulty(answers.length), daily: answers.length >= 25,
        dropped, answers: answers.map(a => ({ ref: a.ref, name: a.name, pop: Math.round(a.pop * 1000) / 1000, views: a.views, prior: a.prior })),
        keys: keys.map(([key, i]) => [key, answers[i].ref]) });
    }
    ds = { built: new Date().toISOString().slice(0, 10), popularity: PAGEVIEWS ? 'pageviews-60d+sitelinks' : 'sitelinks', questions };
  }
  assignIds(ds, ids, true);
  writeJson(IDS, ids);
  // Datensatz ohne IDs speichern (IDs stehen in ids.json), Schlüssel mit Antwort-Referenz
  const store = { ...ds, questions: ds.questions.map(q => {
    const refOf = new Map(q.answers.map(a => [a.id, a.ref]));
    return { ...q, id: undefined, answers: q.answers.map(a => ({ ...a, id: undefined })), keys: q.keys.map(([key, x]) => [key, refOf.get(x)]) };
  }) };
  writeJson(DATASET, store);
  writeFileSync(SQL_OUT, toSql(ds));
  const total = ds.questions.reduce((a, q) => a + q.answers.length, 0);
  const byCat = {};
  for (const q of ds.questions) byCat[q.cat] = (byCat[q.cat] || 0) + 1;
  console.log(`✓ ${ds.questions.length} Fragen, ${total} Antworten → ${SQL_OUT}`);
  console.log('  je Kategorie: ' + Object.entries(byCat).map(([c, n]) => `${c} ${n}`).join(', '));
}
main().catch(e => { console.error(e); process.exit(1); });
