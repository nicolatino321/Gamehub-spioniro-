// One in a Million – Fragenkatalog nach docs/OIAM_FRAGEN_SYSTEM.md (ab 29.11.2026).
// Ersetzt die früheren Quellen ../catalog.mjs (Wikidata/Wortfragen), ../kuratiert/ und ../jackpots.mjs – diese bleiben
// nur als Archiv liegen; ihre Fragen sind in der Datenbank inaktiv (IDs und Statistik bleiben erhalten).
//
// Aufbau einer Frage (paket-NN.mjs):
//   key   stabiler Schlüssel „f-…“ (wird zur Fragen-ID, nie umbenennen)
//   cat   Themenbereich (CATEGORIES) · fam Familie (fast gleiche Antwortmengen → höchstens eine je Partie)
//   kind  name (Eigennamen: Seltenheit aus Wikipedia-Aufrufen) | sache (Gattungsbegriffe: Wikipedia + Google Books Ngram)
//   pool  'daily' (nur für die Daily, jede Frage genau einmal, vorher nirgends gespielt) | 'frei' (Endlos und Räume)
//   q     Fragetext („Nenne …“, schwierige Begriffe in Klammern erklärt – Regel 3a/K8)
//   a     Antworten, eine je Zeile: „Anzeigename | Schreibweise | …“, optional „@Wikipedia-Titel“ am Zeilenende
//         (wird zuerst probiert, danach Name, Klammerzusätze, Schreibweisen; „@-“ = bewusst kein Artikel).
//         „#-“ ganz am Ende: Wort ist mehrdeutig, kein Ngram (gilt automatisch bei „@Titel (Zusatz)“).
//         Die Reihenfolge ist egal – die Seltenheit kommt allein aus den Messwerten (scripts/oiam/messen.mjs).
//   oiam  die One-in-a-Million-Antwort (muss in `a` stehen und laut Messung selten sein) · why Begründung (20–200 Zeichen)
//   src   Quellen der Antwortliste ('de:Artikel' / 'en:Artikel' / 'https://…')
//   gf    Grenzfälle mit Entscheidung (Pflicht, System Abschnitt 6 Schritt 4) · sb Sammelbegriffe (optional)
//   mess  Messquellen (optional): Standard name → ['wiki'], sache → ['wiki', 'ngram']
//   wk    Klammerzusätze für Wikipedia-Titel bei Begriffsklärungen, z. B. ['Film'] → „Thor (Film)“ (optional);
//         wkFirst: true probiert die Klammerzusätze vor dem reinen Namen (Lieder, Filme, Marken);
//         wkPat: ['Hamburg-{}'] weitere Titelmuster ({} = Name), gelten wie Klammerzusätze
//   nn    true: Nachnamen als Schreibweise (Personenfragen) · fem true: weibliche Berufsform · auto false: keine
//         automatischen Schreibweisen (System Regel 5b, autoForms unten)
import { readFileSync, readdirSync } from 'node:fs';
import ANTWORTLISTEN from './antwortlisten.mjs';

export const CATEGORIES = [
  ['sprache', 'Wörter'], ['geo', 'Geografie'], ['natur', 'Natur & Tiere'], ['essen', 'Essen & Trinken'],
  ['alltag', 'Alltag'], ['wissen', 'Wissen'], ['kultur', 'Film, Musik & Spiele'], ['sport', 'Sport'],
  ['geschichte', 'Geschichte & Mythen'], ['technik', 'Technik & Marken'],
];
// Alle Dateien paket-NN.mjs dieses Ordners, nach Namen sortiert
const DIR = new URL('./', import.meta.url);
export const PAKETE = await Promise.all(readdirSync(DIR).filter(f => /^paket-\d+\.mjs$/.test(f)).sort()
  .map(f => import(new URL(f, DIR).href).then(m => m.default)));
const paketFragen = PAKETE.flat();
const paketSchluessel = new Set(paketFragen.map(({ key }) => key));
for (const key of Object.keys(ANTWORTLISTEN)) {
  if (!paketSchluessel.has(key)) throw new Error(`Antwortliste ohne Frage: ${key}`);
}
export const FRAGEN_ALL = paketFragen.map(def => {
  const extra = ANTWORTLISTEN[def.key];
  if (!extra) return def;
  const base = extra.aliases ? parseList(def.a).map(({ name, aliases, wiki, ng }) => {
    const names = [name, ...aliases, ...(Object.hasOwn(extra.aliases, name) ? extra.aliases[name] : [])];
    return names.join(' | ') + (wiki == null ? '' : ` @${wiki || '-'}`) + (ng ? '' : ' #-');
  }).join('\n') : def.a;
  return {
    ...def,
    a: base + '\n' + extra.a,
    src: [...new Set([...def.src, ...extra.src])],
    gf: def.gf + ' ' + extra.gf,
    rankMeasuredOnly: true,
    ignoreVague: extra.ignoreVague,
    autoAnswerCount: extra.auto === false ? parseList(def.a).length : undefined,
  };
});
export const FRAGEN = FRAGEN_ALL.filter(d => !d.off);
export const MIN_ANSWERS = 20, MIN_QUESTIONS = 460, DAILY_POOL = 100;   // Stand 29.11.2026: 466 Fragen, 129 im Daily-Pool (Daily: 5 Fragen je Tag)
const KINDS = new Set(['name', 'sache']), POOLS = new Set(['daily', 'frei']);

// ── Antwortliste ────────────────────────────────────────────────────────────
export function parseList(text) {
  return String(text || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    let wiki = null, ng = true;
    if (/ #-$/.test(l)) { ng = false; l = l.slice(0, -3).trim(); }
    const at = l.lastIndexOf(' @');
    if (at > 0) { wiki = l.slice(at + 2).trim(); l = l.slice(0, at).trim(); }
    const parts = l.split('|').map(s => s.trim()).filter(Boolean);
    // Ngram nur für eindeutige Wörter: „#-“ am Zeilenende oder ein Wikipedia-Titel mit Klammerzusatz („Sekretär (Vogel)“)
    if (wiki && /\(/.test(wiki)) ng = false;
    return { name: parts[0], aliases: parts.slice(1), wiki: wiki === '-' ? '' : wiki, ng };
  });
}
export function parseSources(src) {
  return (src || []).map(s => {
    const m = /^(de|en):(.+)$/.exec(s);
    if (m) return { label: `Wikipedia (${m[1]}): ${m[2]}`, url: `https://${m[1]}.wikipedia.org/wiki/${encodeURIComponent(m[2].replace(/ /g, '_')).replace(/%2F/g, '/').replace(/%3A/g, ':').replace(/%2C/g, ',').replace(/%28/g, '(').replace(/%29/g, ')')}` };
    if (/^https:\/\//.test(s)) return { label: new URL(s).hostname, url: s };
    return { label: s, url: null };
  });
}
const noParen = s => String(s).replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();

// Wikipedia-Titel, die für eine Antwort nacheinander probiert werden (scripts/oiam/messen.mjs misst alle, der Build nimmt
// den ersten, der ein Artikel und keine Begriffsklärung ist). Mit „@Titel“ zählt nur dieser Titel.
export function wikiCandidates(x, def) {
  if (x.wiki === '') return [];
  const base = [x.name, noParen(x.name)];
  const ctx = [...(def.wkPat || []).map(p => p.replace('{}', noParen(x.name))), ...(def.wk || []).map(c => `${noParen(x.name)} (${c})`)];
  const al = x.aliases.filter(a => /[A-Za-zÄÖÜäöüß]{3}/.test(a) && a.length <= 80);
  // wkFirst: der Name allein ist oft etwas anderes (Lied „Thriller“, Film „Thor“) → Klammerzusatz zuerst
  const out = [...(x.wiki ? [x.wiki] : []), ...(def.wkFirst ? [...ctx, ...base, ...al] : [...base, ...ctx, ...al])];
  return [...new Set(out.filter(Boolean))];
}
// Google-Books-Ngram-Suchbegriff (nur Fragetyp „sache“): Name ohne Klammerzusatz, höchstens 5 Wörter, Bindestrich als
// eigenes Zeichen (so zählt Ngram ihn), Sonderzeichen der Ngram-Syntax entfernt.
export function ngramTerm(x) {
  const t = noParen(x.name).replace(/[+*/:,()\[\]{}"„“!?.;&]/g, ' ').replace(/-/g, ' - ').replace(/\s+/g, ' ').trim();
  if (!t || t.split(' ').length > 5) return null;
  return t;
}

// ── Seltenheit aus Messwerten (System Abschnitt 4) ──────────────────────────
// Rangplatz → Stufe: bekannteste 15 % Naheliegend, bis 40 % Solide, bis 70 % Selten, Rest Tiefgang; die
// One-in-a-Million-Antwort bekommt als einzige Stufe 5. Kein Wert = zählt als selten (Rang ganz hinten).
export const DATA_CUTS = [0.15, 0.40, 0.70];
export const JACKPOT_MIN_POS = 0.5;            // K7: Die Jackpot-Antwort muss laut Daten in der hinteren Hälfte liegen
const tierAt = p => (p < DATA_CUTS[0] ? 0 : p < DATA_CUTS[1] ? 2 : p < DATA_CUTS[2] ? 3 : 4);
function pct(values) {                         // Prozentrang je Eintrag (0 = bekanntester, 1 = unbekanntester/kein Wert)
  const n = values.length, idx = values.map((v, i) => i).filter(i => values[i] != null && values[i] > 0)
    .sort((a, b) => values[b] - values[a] || a - b);
  const out = new Array(n).fill(1);
  idx.forEach((i, r) => { out[i] = n > 1 ? r / (n - 1) : 0; });
  return out;
}
// Messquellen je Frage: name → Wikipedia, sache → Wikipedia + Ngram; mess: ['wiki', 'ngram'] erzwingt beide
// (Eigennamen, die auch in Büchern eindeutig sind, z. B. Comicfiguren ohne eigenen Wikipedia-Artikel).
export const sources = def => def.mess || (def.kind === 'sache' ? ['wiki', 'ngram'] : ['wiki']);
// Ein Artikel misst die Antwort nur, wenn sein Titel ein Wort mit dem Namen oder einer Schreibweise teilt. Sonst ist es
// eine Weiterleitung auf etwas Größeres (Figur → Serie, Sorte → Liste) und zählt als „kein Wert“.
const words = s => String(s).split(/[^A-Za-zÄÖÜäöüßÀ-ÿ0-9]+/).map(w => w.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss')).filter(w => w.length >= 4);
export function related(title, x) {
  const tw = words(title);
  if (!tw.length) return true;
  const fw = [x.name, ...x.aliases].flatMap(words);
  if (!fw.length) return true;
  return tw.some(a => fw.some(b => a === b || (a.length >= 5 && b.length >= 5 && (a.startsWith(b.slice(0, 5)) || b.startsWith(a.slice(0, 5))))));
}
export function measureOf(def, x, M) {
  let title = null, views = null;
  for (const c of wikiCandidates(x, def)) {
    const w = M.wiki[c];
    if (w && w.t && !w.d) { if (c === x.wiki || related(w.t, x)) { title = w.t; views = w.v; } break; }
  }
  let ngram = null, ngramFb = null;
  if (sources(def).includes('ngram') && x.ng) { const t = ngramTerm(x); if (t && M.ngram[t] != null) ngram = M.ngram[t]; }
  // Rückfall für Eigennamen ohne passenden Wikipedia-Artikel: Google Books Ngram (zweite erlaubte Quelle)
  else if (views == null && x.ng) { const t = ngramTerm(x); if (t && M.ngram[t] > 0) ngramFb = M.ngram[t]; }
  return { title, views, ngram, ngramFb, ngOff: !x.ng };
}

// Sammelbegriffe („Zu ungenau“, System Regel 5a): automatisch die Wörter, die zu mindestens zwei Antworten passen
// (L.vagueKeys), dazu jeder in sb/gf als „zu ungenau“ genannte Begriff („Hai“ ist zu ungenau; „Spinne“ → zu ungenau)
// und optional vage: ['…']. Eigene Schreibweisen einer Antwort sind nie Sammelbegriffe – sie zählen immer.
// KEIN_SAMMELBEGRIFF: automatisch gefundene Wörter, die für sich genommen eine falsche Antwort sind (ein Fluss statt einer
// Stadt, ein Land statt eines Nationalparks) – dort soll „Nichts gefunden“ stehen, nicht „Zu ungenau“.
export const KEIN_SAMMELBEGRIFF = {
  'f-stadt-ost': ['oder'], 'f-grossstadt-de': ['main'], 'f-stadt-suedwest': ['main', 'rhein'], 'f-kanal': ['elbe', 'rhein'],
  'f-bibel-figur': ['nazareth'], 'f-stadt-bayern': ['oberpfalz'], 'f-insel-welt': ['island'], 'f-nationalpark-welt': ['afrika', 'kanada'],
  'f-landschaft-de': ['schweiz'], 'f-tier-ausgestorben': ['wolf', 'tiger'], 'f-film-horror': ['welt'], 'f-film-scifi': ['welt'], 'f-motorsport-serie': ['paris', 'deutsche'], 'f-sehenswuerdigkeit-prag-budapest': ['budapest', 'prager'],
};
function vagueOf(def, forms, keys, L) {
  const out = new Set(L.vagueKeys(forms, new Set(keys.keys())));
  for (const k of KEIN_SAMMELBEGRIFF[def.key] || []) out.delete(k);
  for (const k of def.ignoreVague || []) out.delete(L.norm(k));
  const named = [...(def.vage || [])];
  for (const seg of `${def.sb || ''}; ${def.gf || ''}`.split(/;|\.\s/)) {
    if (!/zu ungenau/.test(seg)) continue;
    const head = seg.includes('→') ? seg.slice(0, seg.indexOf('→')) : seg;
    for (const m of head.matchAll(/„([^“]+)“/g)) named.push(m[1]);
  }
  for (const t of named) { const k = L.norm(t); if (k.length >= 2 && k.length <= 60 && !keys.has(k)) out.add(k); }
  return [...out].sort();
}

// Automatische Schreibweisen (Antwortabdeckung, 30.11.2026). Spieler tippen oft nur den Nachnamen, die Mehrzahl oder den
// Untertitel. Eine solche Form wird nur aufgenommen, wenn sie genau zu einer Antwort passt – nie, wenn sie schon eine
// Schreibweise ist, zu zwei Antworten passt oder als Sammelbegriff („Zu ungenau“) gilt.
//   nn: true  (Personenfragen) Nachname („Goethe“), mit Namenszusatz („van Gogh“, „da Vinci“)
//   kind sache                Mehrzahl/Einzahl einwortiger Antworten („Banane“ ↔ „Bananen“, „Kiwi“ → „Kiwis“, „Bohnen“ → „Bohne“)
//   alle                      Untertitel nach „: “ („Das Imperium schlägt zurück“)
//   auto: false               schaltet alles ab (Frage, bei der Kurzformen falsche Antworten wären)
const PARTIKEL = new Set(['von', 'van', 'de', 'da', 'di', 'del', 'della', 'der', 'den', 'du', 'la', 'le', 'ten', 'zu', 'vom', 'mc', 'al', 'el', 'bin', 'ibn', 'ter', 'te', 'do', 'dos', 'das', 'af']);
export function pluralForms(word) {
  const w = String(word);
  if (!/^[A-Za-zÄÖÜäöüß]{3,}$/.test(w)) return [];
  const l = w.toLowerCase(), out = [];
  if (l.length === 3) return /[b-df-hj-np-tv-z]$/.test(l) && !/[sxz]$/.test(l) ? [w + 'e', w + 'en'] : [];   // „Kuh“ → „Kühe“, „Bär“ → „Bären“
  if (/(chen|lein|le|li)$/.test(l)) return out;                                    // Verkleinerung: Einzahl = Mehrzahl
  if (/(e|el|er)$/.test(l)) out.push(w + 'n');
  else if (/[aiouy]$/.test(l)) out.push(w + 's');
  else if (/(en|ln)$/.test(l) && l.length >= 6) out.push(w.slice(0, -1));        // „Bohnen“ → „Bohne“, „Kartoffeln“ → „Kartoffel“
  else if (/[b-df-hj-np-tv-z]$/.test(l) && !/(ing|um|us|is|os|as|ss|s|x|z)$/.test(l)) out.push(w + 'e', w + 'en', w + 'er');
  return out;
}
export function autoForms(def, x) {
  if (def.auto === false) return [];
  const name = noParen(x.name), out = [];
  if (def.nn) {
    const w = name.split(/\s+/).filter(Boolean);
    if (w.length >= 2 && !/\d/.test(name)) {
      const last = w[w.length - 1].replace(/[.,]$/, '');
      if (last.length >= 3 && /^[A-ZÄÖÜÉ]/.test(last)) out.push(last);
      if (w.length >= 3 && PARTIKEL.has(w[w.length - 2].toLowerCase())) out.push(`${w[w.length - 2]} ${last}`);
    }
  }
  if (def.kind === 'sache' && !/\s/.test(name)) out.push(...pluralForms(name));
  // fem: true (Berufe) – weibliche Form: „Bäcker“ → „Bäckerin“, „Psychologe“ → „Psychologin“, „Kaufmann“ → „Kauffrau“
  if (def.fem && !/\s/.test(name)) {
    if (/mann$/i.test(name)) out.push(name.replace(/mann$/i, 'frau'));
    else if (/e$/.test(name)) out.push(name.slice(0, -1) + 'in');
    else if (!/(in|frau|e|schwester)$/i.test(name)) out.push(name + 'in');
  }
  const sub = /^[^:]{3,}:\s+(.{5,})$/.exec(name);
  if (sub) out.push(sub[1]);
  return out;
}

// Antworten, Schreibweisen, Stufen, Jackpot. Fehler werden gesammelt (Build bricht ab).
export function buildFrage(def, L, M) {
  const errors = [], list = parseList(def.a);
  const answers = [], refs = new Set(), keys = new Map(), forms = [];
  list.forEach((x, i) => {
    const ref = 'f:' + L.norm(x.name);
    if (!L.norm(x.name)) { errors.push(`leerer Name in Zeile ${i + 1}`); return; }
    if (refs.has(ref)) { errors.push(`doppelte Antwort „${x.name}“`); return; }
    refs.add(ref);
    const m = M ? measureOf(def, x, M) : { title: null, views: null, ngram: null };
    answers.push({ ref, name: x.name, ...m });
    for (const f of [x.name, noParen(x.name), ...x.aliases]) {
      forms.push([f, ref]);
      const k = L.norm(f);
      if (!k) continue;
      if (k.length > 60) { errors.push(`Schreibweise zu lang: „${f}“`); continue; }
      const had = keys.get(k);
      if (had && had !== ref) errors.push(`Schreibweise „${f}“ gehört zu „${answers.find(a => a.ref === had).name}“ und „${x.name}“`);
      else keys.set(k, ref);
    }
  });
  // Mehrere Antworten auf demselben Artikel: der Wert misst keine davon (außer der, deren Name der Titel ist)
  const byTitle = new Map();
  for (const a of answers) if (a.title) byTitle.set(a.title, (byTitle.get(a.title) || 0) + 1);
  for (const a of answers) if (a.title && byTitle.get(a.title) > 1 && L.norm(noParen(a.title)) !== L.norm(noParen(a.name))) { a.title = null; a.views = null; }
  // Rangplatz: Durchschnitt der Prozentränge der Messquellen der Frage
  const src = sources(def), pw = pct(answers.map(a => a.views)), pn = pct(answers.map(a => a.ngram)), pf = pct(answers.map(a => a.ngramFb));
  // Antworten mit ausgeschlossenem Ngram (mehrdeutiges Wort) werden nur nach Wikipedia eingeordnet
  const score = answers.map((a, i) => (src.length > 1 && !a.ngOff ? (pw[i] + pn[i]) / 2 : src[0] === 'ngram' && src.length === 1 ? pn[i]
    // Ohne eigenen Wikipedia-Artikel höchstens „Selten“ (Rang ≥ 40 %), innerhalb davon nach Ngram geordnet
    : a.views == null && a.ngramFb != null ? DATA_CUTS[1] + (1 - DATA_CUTS[1]) * pf[i] : pw[i]));
  const order = answers.map((a, i) => i).sort((a, b) => score[a] - score[b] || a - b);
  const measured = answer => answer.views > 0 || answer.ngram > 0 || answer.ngramFb > 0;
  const n = def.rankMeasuredOnly ? answers.filter(measured).length : answers.length;
  let rank = 0;
  order.forEach(i => {
    const missing = def.rankMeasuredOnly && !measured(answers[i]);
    // Ein fehlender Messwert bestimmt keinen Rang innerhalb einer umfangreichen Quellliste.
    // Solche Antworten erhalten geschlossen die Stufe „Selten“.
    const p = missing ? (DATA_CUTS[1] + DATA_CUTS[2]) / 2 : rank++ / Math.max(1, n);
    answers[i].pos = Math.round(p * 1000) / 1000;
    answers[i].prior = tierAt(p);
    answers[i].pop = Math.round(3000 * (1 - p)) / 1000;       // Anzeige-Reihenfolge der Beispiele (bekannter = größer)
  });
  const jp = answers.find(a => L.norm(a.name) === L.norm(def.oiam || ''));
  if (!jp) errors.push(`One-in-a-Million-Antwort „${def.oiam}“ steht nicht in der Antwortliste`);
  else {
    if (M && jp.pos < JACKPOT_MIN_POS) errors.push(`One-in-a-Million-Antwort „${def.oiam}“ ist laut Messung nicht selten genug (Rang ${Math.round(jp.pos * 100)} %)`);
    jp.prior = 5;
  }
  const out = answers.map(({ ref, name, pop, prior, views, ngram, ngramFb, title, pos }) => ({ ref, name, pop, prior, views: views == null ? null : views,
    ngram: ngram != null ? ngram : ngramFb != null ? ngramFb : null, wiki: title, pos }));
  const vague = vagueOf(def, forms, keys, L), vset = new Set(vague), auto = new Map();
  const withAuto = def.autoAnswerCount == null ? list : list.slice(0, def.autoAnswerCount);
  withAuto.forEach(x => {
    const ref = 'f:' + L.norm(x.name);
    for (const f of autoForms(def, x)) {
      const k = L.norm(f);
      if (k.length < 3 || k.length > 60 || keys.has(k) || vset.has(k)) continue;
      if (!auto.has(k)) auto.set(k, new Set());
      auto.get(k).add(ref);
    }
  });
  // auch nicht, wenn die Form einer anderen Antwort zum Verwechseln ähnlich ist (Abstand ≤ 1 zu einer fremden Schreibweise)
  const near = (k, ref) => { for (const [o, r] of keys) if (r !== ref && Math.abs(o.length - k.length) <= 1 && L.dist(k, o, 1) <= 1) return true; return false; };
  let added = 0;
  for (const [k, rs] of auto) if (rs.size === 1) { const [ref] = rs; if (!near(k, ref)) { keys.set(k, ref); added++; } }
  return { answers: out, keys: [...keys.entries()], auto: added, vague, jackpot: jp ? { ref: jp.ref, reason: def.why } : null, sources: parseSources(def.src).map(({ label, url }) => ({ label, url })), errors };
}

// ── Prüfungen (Build bricht bei Fehlern ab) ─────────────────────────────────
// Fachwörter, die im Fragetext nur mit Erklärung in Klammern stehen dürfen (Regel 3a, K8)
export const PRUEFWOERTER = ['sitcom', 'mockumentary', 'franchise', 'binnenstaat', 'archipel', 'gattung', 'g20', 'mcu', 'anime', 'manga',
  'endemisch', 'achttausender', 'viertausender', 'enklave', 'exklave', 'operette', 'sonate', 'spin-off', 'sitcoms'];
const FILL = new Set('nenne ein eine einen einer eines der die das des dem den mit von vom im in auf aus und oder auch bzw sowie als zum zur an am bis heute ehemalige ehemaliger ehemalig'.split(' '));
export function promptSig(q) {
  return [...new Set(String(q).toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[„“"‚‘’'()–\-,.:;!?]/g, ' ').split(/\s+/).filter(w => w && !FILL.has(w)))].sort().join(' ');
}
export function altFragen() {
  try { return JSON.parse(readFileSync(new URL('./alt-fragen.json', import.meta.url), 'utf8')).fragen; } catch (_) { return {}; }
}
export function validate(defs, built, L) {
  const errs = [], cats = new Set(CATEGORIES.map(c => c[0])), seen = new Set(), sigs = new Map();
  const alt = altFragen(), altSigs = new Map(Object.entries(alt).map(([k, q]) => [promptSig(q), k]));
  for (const d of defs) {
    const at = `${d.key || '?'}:`;
    if (!/^f-[a-z0-9-]{2,44}$/.test(d.key || '')) errs.push(`${at} Schlüssel muss „f-…“ sein`);
    if (seen.has(d.key) || alt[d.key]) errs.push(`${at} Schlüssel doppelt`);
    seen.add(d.key);
    if (!cats.has(d.cat)) errs.push(`${at} unbekannter Bereich ${d.cat}`);
    if (!KINDS.has(d.kind)) errs.push(`${at} unbekannter Fragetyp ${d.kind}`);
    if (!POOLS.has(d.pool)) errs.push(`${at} pool muss daily oder frei sein`);
    if (!d.fam) errs.push(`${at} Familie fehlt`);
    if (!/^Nenne /.test(d.q || '') || d.q.length > 200) errs.push(`${at} Fragetext muss mit „Nenne“ beginnen (≤ 200 Zeichen)`);
    const plain = String(d.q || '').toLowerCase().replace(/\([^)]*\)/g, ' ');
    for (const w of PRUEFWOERTER) if (new RegExp(`(^|[^a-zäöüß])${w}([^a-zäöüß]|$)`).test(plain) && !/\(/.test(d.q)) errs.push(`${at} „${w}“ im Fragetext ohne Erklärung in Klammern (K8)`);
    const sig = promptSig(d.q);
    if (sigs.has(sig)) errs.push(`${at} (fast) gleiche Frage wie ${sigs.get(sig)}`);
    sigs.set(sig, d.key);
    if (d.pool === 'daily' && altSigs.has(sig)) errs.push(`${at} Daily-Frage gab es schon (${altSigs.get(sig)}) – Daily-Fragen müssen neu sein`);
    if (!d.why || d.why.length < 20 || d.why.length > 200) errs.push(`${at} Begründung fehlt oder ist nicht 20–200 Zeichen lang`);
    if (!d.gf || d.gf.length < 10) errs.push(`${at} Grenzfälle (gf) fehlen`);
    const src = parseSources(d.src);
    if (!src.length || src.some(s => !s.url)) errs.push(`${at} Quelle fehlt oder ist keine https-Adresse`);
  }
  for (const q of built) {
    for (const e of q.errors || []) errs.push(`${q.key}: ${e}`);
    if (q.answers.length < MIN_ANSWERS) errs.push(`${q.key}: nur ${q.answers.length} Antworten (mindestens ${MIN_ANSWERS})`);
  }
  // Fast gleiche Antwortmengen (Jaccard ≥ 0,8) sind Dubletten
  const sets = built.map(q => ({ key: q.key, s: new Set(q.answers.map(a => L.norm(a.name))) }));
  for (let i = 0; i < sets.length; i++) for (let j = i + 1; j < sets.length; j++) {
    const a = sets[i].s, b = sets[j].s;
    let inter = 0; for (const x of a) if (b.has(x)) inter++;
    const jac = inter / (a.size + b.size - inter || 1);
    if (jac >= 0.8) errs.push(`${sets[i].key}: Antwortmenge fast gleich wie ${sets[j].key} (Jaccard ${jac.toFixed(2)})`);
  }
  const daily = defs.filter(d => d.pool === 'daily').length;
  if (defs.length >= MIN_QUESTIONS && daily < DAILY_POOL) errs.push(`nur ${daily} Daily-Fragen (mindestens ${DAILY_POOL})`);
  return errs;
}
