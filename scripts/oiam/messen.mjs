// One in a Million – Bekanntheit messen (System Abschnitt 4: docs/OIAM_FRAGEN_SYSTEM.md).
//
//   npm run db:oiam-messen                 alle Fragen aus scripts/oiam/fragen/ messen (fehlende Werte nachladen)
//   npm run db:oiam-messen -- --report     zusätzlich je Frage melden, welche Antworten ohne Wert bleiben
//   npm run db:oiam-messen -- --frage=f-stadt-italien   auf die genannten Fragen einschränken (Option wiederholbar)
//
// Quellen (nur öffentliche Bekanntheitsdaten, keine Spielerantworten):
//   • Wikipedia-Aufrufe, deutsche Wikipedia: Median der Tagesaufrufe der letzten 60 Tage (MediaWiki-API prop=pageviews,
//     Weiterleitungen aufgelöst, Begriffsklärungen erkannt). Der Median dämpft Ausreißer (Nachrichtenspitzen).
//   • Google Books Ngram, Korpus Deutsch (de-2019), ohne Groß-/Kleinschreibung: mittlere Häufigkeit 2010–2019 in
//     Wörtern je Milliarde – nur für Fragen vom Typ „sache“.
// Google Trends hat keine offene Massenabfrage und wird nur für Stichproben von Hand benutzt (Protokoll).
//
// Ergebnis: supabase/seed/oiam/messung.json (versioniert; der Build ist damit ohne Netz wiederholbar).
// Netzantworten liegen zusätzlich in .cache/oiam/messung/ (nicht versioniert). Strikt seriell mit Pausen, bei
// Drosselung (429/„too many requests“) wird gewartet statt abgebrochen.
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { FRAGEN, parseList, wikiCandidates, ngramTerm, sources, measureOf } from './fragen/index.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'supabase', 'seed', 'oiam', 'messung.json');
const CACHE = join(ROOT, '.cache', 'oiam', 'messung');
const UA = 'SpioniroQuizBuilder/1.0 (https://spioniro.de; Seltenheit fuer ein Quiz, seriell mit Pausen)';
const REPORT = process.argv.includes('--report');
const selectedKeys = new Set(process.argv.slice(2).filter(arg => arg.startsWith('--frage=')).map(arg => arg.slice('--frage='.length)));
const selected = selectedKeys.size ? FRAGEN.filter(def => selectedKeys.has(def.key)) : FRAGEN;
if (selectedKeys.size && selected.length !== selectedKeys.size) throw new Error('Unbekannte Frage in --frage');
const sleep = ms => new Promise(r => setTimeout(r, ms));
mkdirSync(CACHE, { recursive: true });

const M = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { wiki: {}, ngram: {} };
M.wiki = M.wiki || {}; M.ngram = M.ngram || {};
const save = () => {
  const sorted = o => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  const tmp = `${OUT}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ stand: new Date().toISOString().slice(0, 10), quellen: {
    wiki: 'de.wikipedia.org, Median der Tagesaufrufe der letzten 60 Tage (prop=pageviews)',
    ngram: 'Google Books Ngram, Korpus de-2019, ohne Groß-/Kleinschreibung, Mittel 2010–2019, Wörter je Milliarde' },
  wiki: sorted(M.wiki), ngram: sorted(M.ngram) }, null, 0).replace(/,"/g, ',\n"') + '\n');
  renameSync(tmp, OUT);
};

async function getJson(url, tag) {
  const file = join(CACHE, tag + '-' + createHash('sha1').update(url).digest('hex').slice(0, 20) + '.json');
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  for (let attempt = 0; attempt < 12; attempt++) {
    let res;
    try { res = await fetch(url, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA }, signal: AbortSignal.timeout(30000) }); }
    catch (e) { await sleep(3000 * (attempt + 1)); continue; }
    if (res.status === 429 || res.status >= 500) { const ra = Number(res.headers.get('retry-after')) || 10 * (attempt + 1); console.log(`  … ${tag}: ${res.status}, warte ${ra} s`); await sleep(ra * 1000); continue; }
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch (_) { await sleep(5000); continue; }
    if (data && data.error && /ratelimit|too many/i.test(JSON.stringify(data.error))) { console.log(`  … ${tag}: gedrosselt, warte 30 s`); await sleep(30000); continue; }
    writeFileSync(file, JSON.stringify(data));
    return data;
  }
  throw new Error('Keine Antwort: ' + url);
}

const median = arr => { const s = arr.slice().sort((a, b) => a - b); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };

// Wikipedia: 50 Titel je Anfrage; die Aufrufzahlen kommen in Teilen (pvipcontinue)
async function wikiBatch(titles) {
  const base = 'https://de.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1&prop=pageviews|pageprops&ppprop=disambiguation&pvipdays=60&titles=' + encodeURIComponent(titles.join('|'));
  const pages = new Map(), map = new Map(titles.map(t => [t, t]));
  let cont = '';
  for (let guard = 0; guard < 30; guard++) {
    const d = await getJson(base + cont, 'wiki');
    const q = d.query || {};
    for (const n of q.normalized || []) for (const [k, v] of map) if (v === n.from) map.set(k, n.to);
    for (const r of q.redirects || []) for (const [k, v] of map) if (v === r.from) map.set(k, r.to);
    for (const p of q.pages || []) {
      const had = pages.get(p.title) || { title: p.title, missing: !!p.missing || !!p.invalid, dis: !!(p.pageprops && 'disambiguation' in p.pageprops), pv: null };
      if (p.pageviews) had.pv = Object.assign(had.pv || {}, p.pageviews);
      pages.set(p.title, had);
    }
    if (!d.continue) break;
    cont = '&' + Object.entries(d.continue).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    await sleep(250);
  }
  for (const t of titles) {
    const p = pages.get(map.get(t));
    if (!p || p.missing) { M.wiki[t] = { t: null }; continue; }
    const v = p.pv ? median(Object.values(p.pv).map(x => x || 0)) : 0;
    M.wiki[t] = p.dis ? { t: p.title, d: 1, v } : { t: p.title, v };
  }
}

// Ngram: bis zu 10 Begriffe je Anfrage, Ergebnis „Begriff (All)“ (ohne Groß-/Kleinschreibung)
async function ngramBatch(terms) {
  const url = 'https://books.google.com/ngrams/json?year_start=2010&year_end=2019&corpus=de-2019&smoothing=0&case_insensitive=true&content=' + encodeURIComponent(terms.join(','));
  const d = await getJson(url, 'ngram');
  const got = new Map();
  for (const e of Array.isArray(d) ? d : []) {
    const name = String(e.ngram || '');
    const base = name.replace(/ \(All\)$/, '');
    const val = (e.timeseries || []).reduce((a, b) => a + b, 0) / Math.max(1, (e.timeseries || []).length) * 1e9;
    if (e.type === 'CASE_INSENSITIVE') got.set(base.toLowerCase(), Math.round(val * 100) / 100);
    else if (e.type === 'NGRAM' && !got.has(base.toLowerCase())) got.set(base.toLowerCase(), Math.round(val * 100) / 100);
  }
  for (const t of terms) {
    const k = t.toLowerCase().replace(/ - /g, ' -- ');
    M.ngram[t] = got.has(k) ? got.get(k) : got.has(t.toLowerCase()) ? got.get(t.toLowerCase()) : 0;
  }
}

async function main() {
  const t0 = Date.now();
  // 1. Wikipedia: zuerst die Hauptkandidaten (Name), dann – nur wo nötig – Klammerzusätze und Schreibweisen
  for (let round = 0; round < 6; round++) {
    const need = new Set();
    for (const def of selected) for (const x of parseList(def.a)) {
      const cands = wikiCandidates(x, def);
      for (const c of cands) {                       // Kandidaten der Reihe nach, bis einer trägt
        const w = M.wiki[c];
        if (!w) { need.add(c); break; }
        if (w.t && !w.d) break;
      }
    }
    if (!need.size) break;
    const list = [...need];
    console.log(`Wikipedia, Runde ${round + 1}: ${list.length} Titel`);
    for (let i = 0; i < list.length; i += 50) {
      await wikiBatch(list.slice(i, i + 50));
      if (i % 500 === 450) {
        save();
        console.log(`  ${Math.min(i + 50, list.length)}/${list.length} (${Math.round((Date.now() - t0) / 1000)} s)`);
      }
      await sleep(350);
    }
    save();
  }
  // 2. Ngram für Sachbegriffe
  const terms = new Set();
  for (const def of selected) for (const x of parseList(def.a).filter(y => y.ng)) {
    // Sachfragen: immer; Eigennamen: nur als Rückfall, wenn kein passender Wikipedia-Artikel gemessen wurde
    if (!sources(def).includes('ngram') && measureOf(def, x, M).views != null) continue;
    const t = ngramTerm(x); if (t && M.ngram[t] == null) terms.add(t);
  }
  const tl = [...terms];
  if (tl.length) console.log(`Ngram: ${tl.length} Begriffe`);
  for (let i = 0; i < tl.length; i += 10) {
    await ngramBatch(tl.slice(i, i + 10));
    if ((i / 10) % 20 === 19) { save(); console.log(`  ${Math.min(i + 10, tl.length)}/${tl.length} (${Math.round((Date.now() - t0) / 1000)} s)`); }
    await sleep(700);
  }
  save();
  // 3. Bericht
  let none = 0, total = 0;
  for (const def of selected) {
    const miss = [];
    for (const x of parseList(def.a)) {
      total++;
      const ok = wikiCandidates(x, def).some(c => M.wiki[c] && M.wiki[c].t && !M.wiki[c].d);
      const ng = sources(def).includes('ngram') && M.ngram[ngramTerm(x)] > 0;
      if (!ok && !ng) { none++; miss.push(x.name); }
    }
    if (REPORT && miss.length) console.log(`${def.key}: ohne Wert (${miss.length}): ${miss.join(', ')}`);
  }
  console.log(`✓ Messung: ${total} Antworten, ${none} ohne Wert (zählen als selten) → ${OUT}`);
}
main().catch(e => { save(); console.error(e); process.exit(1); });
