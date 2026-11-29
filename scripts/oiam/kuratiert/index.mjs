// One in a Million – kuratierte Fragen (redaktionell, ab 28.11.2026). Quelle für scripts/build-oiam-catalog.mjs.
//
// Anders als die Wikidata-Fragen in ../catalog.mjs sind diese Fragen geschlossene, vollständig aufzählbare Mengen
// („Nenne einen Achttausender“), von Hand zusammengestellt und gegen die angegebenen Quellen geprüft
// (scripts/oiam/check-sources.mjs gleicht jede Antwort mit dem Quelltext der Wikipedia-Artikel ab).
//
// Aufbau einer Frage (paket-NN.mjs, je 25 Fragen):
//   key   stabiler Schlüssel mit Präfix „k-“ (wird zur Fragen-ID, nie umbenennen)
//   cat   Themenbereich (CATEGORIES in ../catalog.mjs) · fam Familie (fast gleiche Antwortmengen → höchstens eine je
//         Partie) · kind name | sache | kombi · q Fragetext
//   a     gültige Antworten, eine je Zeile, **nach geschätzter Geläufigkeit sortiert** (naheliegend zuerst).
//         „Anzeigename | Schreibweise | Schreibweise …“ – Groß-/Kleinschreibung, Akzente, Bindestriche, Leerzeichen und
//         ein Artikel am Anfang sind ohnehin egal (Normalisierung in logic.js); der Name ohne Klammerzusatz zählt automatisch.
//   oiam  die eine „One in a Million“-Antwort (muss in `a` stehen, im seltenen Teil der Liste)
//   why   kurze Begründung, warum sie zur Frage passt (wird nach der Frage aufgedeckt)
//   src   Quellen: 'de:Artikel' / 'en:Artikel' (Wikipedia) oder 'https://…'
//
// Seltenheit: Aus der Reihenfolge wird eine Vorab-Stufe (curatedTier) – ausdrücklich eine **redaktionelle Einschätzung**
// (private.oiam_answers.prior_basis = 'redaktion'). Die Jackpot-Antwort bekommt als einzige die Stufe One in a Million.
// Mit echten Spielerantworten mischt private.oiam_recalc die Statistik ein (wie bei allen Fragen).
import p01 from './paket-01.mjs';
import p02 from './paket-02.mjs';
import p03 from './paket-03.mjs';
import p04 from './paket-04.mjs';
import p05 from './paket-05.mjs';
import p06 from './paket-06.mjs';
import p07 from './paket-07.mjs';
import p08 from './paket-08.mjs';
import p09 from './paket-09.mjs';

export const PAKETE = [p01, p02, p03, p04, p05, p06, p07, p08, p09];
// off: 'Grund' schaltet eine Frage ab (zu speziell, 28.11.2026) – sie bleibt in der Datenbank inaktiv, ihre ID bleibt.
export const CURATED_ALL = PAKETE.flat();
export const CURATED = CURATED_ALL.filter(d => !d.off);
export const MIN_CURATED_ANSWERS = 10;       // private.oiam_compose spielt nur Fragen mit ≥ 10 Antworten
const KINDS = new Set(['name', 'sache', 'kombi']);

export function parseList(text) {
  return String(text || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const parts = l.split('|').map(s => s.trim()).filter(Boolean);
    return { name: parts[0], aliases: parts.slice(1) };
  });
}
export function parseSources(src) {
  return (src || []).map(s => {
    const m = /^(de|en):(.+)$/.exec(s);
    if (m) return { label: `Wikipedia (${m[1]}): ${m[2]}`, url: `https://${m[1]}.wikipedia.org/wiki/${encodeURIComponent(m[2].replace(/ /g, '_')).replace(/%2F/g, '/').replace(/%3A/g, ':').replace(/%2C/g, ',').replace(/%28/g, '(').replace(/%29/g, ')')}`, wiki: m[1], title: m[2] };
    if (/^https:\/\//.test(s)) return { label: new URL(s).hostname, url: s };
    return { label: s, url: null };
  });
}

// Redaktionelle Vorab-Stufe nach Listenplatz (geschlossene, kleine Mengen: Spieler verteilen sich gleichmäßiger als bei
// den großen Wikidata-Listen, deshalb nicht L.priorTiers). Vorderstes Fünftel Naheliegend, dann je rund ein Viertel
// Solide und Selten, der Rest Tiefgang. One in a Million ist allein die Jackpot-Antwort – bis Spielerdaten etwas
// anderes zeigen (private.oiam_recalc mischt die Statistik ein).
export const CURATED_CUTS = [0.2, 0.45, 0.7];
export function curatedTier(i, n) {
  const p = i / Math.max(1, n);
  return p < CURATED_CUTS[0] ? 0 : p < CURATED_CUTS[1] ? 2 : p < CURATED_CUTS[2] ? 3 : 4;
}

// Antworten, Schreibweisen (normalisiert → Antwort), Vorab-Stufen, Jackpot. Fehler werden gesammelt, nicht verschluckt:
// anders als bei den Wikidata-Mengen ist hier jede Kollision ein Redaktionsfehler.
export function buildCurated(def, L) {
  const errors = [], list = parseList(def.a), n = list.length;
  const pops = list.map((_, i) => Math.round(3000 * (n - i) / Math.max(1, n)) / 1000);
  const tiers = list.map((_, i) => curatedTier(i, n));
  const answers = [], refs = new Set(), keys = new Map();
  list.forEach((x, i) => {
    const ref = 'red:' + L.norm(x.name);
    if (!L.norm(x.name)) { errors.push(`leerer Name in Zeile ${i + 1}`); return; }
    if (refs.has(ref)) { errors.push(`doppelte Antwort „${x.name}“`); return; }
    refs.add(ref);
    answers.push({ ref, name: x.name, pop: pops[i], prior: tiers[i], basis: 'redaktion' });
    const forms = [x.name, x.name.replace(/\s*\([^)]*\)\s*/g, ' ').trim(), ...x.aliases];
    for (const f of forms) {
      const k = L.norm(f);
      if (!k) continue;
      if (k.length > 60) { errors.push(`Schreibweise zu lang: „${f}“`); continue; }
      const had = keys.get(k);
      if (had && had !== ref) errors.push(`Schreibweise „${f}“ (${k}) gehört zu „${answers.find(a => a.ref === had).name}“ und „${x.name}“`);
      else keys.set(k, ref);
    }
  });
  const jp = answers.find(a => L.norm(a.name) === L.norm(def.oiam || ''));
  if (!jp) errors.push(`One-in-a-Million-Antwort „${def.oiam}“ steht nicht in der Antwortliste`);
  else {
    const pos = answers.indexOf(jp);
    if (pos < Math.floor(answers.length / 3)) errors.push(`One-in-a-Million-Antwort „${def.oiam}“ steht im naheliegenden Teil der Liste (Platz ${pos + 1} von ${answers.length})`);
    jp.prior = 5;
  }
  return { answers, keys: [...keys.entries()], jackpot: jp ? { ref: jp.ref, reason: def.why } : null, sources: parseSources(def.src).map(({ label, url }) => ({ label, url })), errors };
}

// Wortmenge eines Fragetexts ohne Füllwörter – gleiche Menge = fast identische Frage
const FILL = new Set('nenne ein eine einen einer eines der die das des dem den mit von vom im in auf aus und oder auch bzw sowie als zum zur an am bis heute ehemalige ehemaliger ehemalig'.split(' '));
export function promptSig(q) {
  return [...new Set(String(q).toLowerCase().replace(/[„“"‚‘’'()–\-,.:;!?]/g, ' ').split(/\s+/).filter(w => w && !FILL.has(w)))].sort().join(' ');
}

// Prüfungen vor jedem Import (Build bricht bei Fehlern ab, es wird nichts geschrieben)
//   catalogDefs  Definitionen aus ../catalog.mjs (Schlüssel/Fragetexte), built: gebaute Fragen inkl. Antworten
export function validateCurated(defs, catalogDefs, built, categories, L) {
  const errs = [], cats = new Set(categories.map(c => c[0]));
  const oldKeys = new Set(catalogDefs.map(d => d.key)), seenKeys = new Set();
  const sigs = new Map(catalogDefs.map(d => [promptSig(d.q), d.key]));
  for (const d of defs) {
    const at = `${d.key || '?'}:`;
    if (!/^k-[a-z0-9-]{2,40}$/.test(d.key || '')) errs.push(`${at} Schlüssel muss „k-…“ sein`);
    if (oldKeys.has(d.key) || seenKeys.has(d.key)) errs.push(`${at} Schlüssel doppelt`);
    seenKeys.add(d.key);
    if (!cats.has(d.cat)) errs.push(`${at} unbekannter Bereich ${d.cat}`);
    if (!KINDS.has(d.kind)) errs.push(`${at} unbekannter Fragetyp ${d.kind}`);
    if (!d.fam) errs.push(`${at} Familie fehlt`);
    if (!/^Nenne /.test(d.q || '') || d.q.length > 200) errs.push(`${at} Fragetext muss mit „Nenne“ beginnen (≤ 200 Zeichen)`);
    const sig = promptSig(d.q);
    if (sigs.has(sig)) errs.push(`${at} (fast) gleiche Frage wie ${sigs.get(sig)}`);
    sigs.set(sig, d.key);
    if (!d.why || d.why.length < 20 || d.why.length > 200) errs.push(`${at} Begründung fehlt oder ist nicht 20–200 Zeichen lang`);
    const src = parseSources(d.src);
    if (!src.length || src.some(s => !s.url)) errs.push(`${at} Quelle fehlt oder ist keine https-Adresse`);
    const r = buildCurated(d, L);
    for (const e of r.errors) errs.push(`${at} ${e}`);
    if (r.answers.length < MIN_CURATED_ANSWERS) errs.push(`${at} nur ${r.answers.length} Antworten (mindestens ${MIN_CURATED_ANSWERS})`);
  }
  // Antwortmengen: fast gleiche Mengen (Jaccard ≥ 0,8) sind Duplikate – gegen alle Katalog- und kuratierten Fragen
  const sets = built.map(q => ({ key: q.key, s: new Set(q.answers.map(a => L.norm(a.name))) }));
  for (let i = 0; i < sets.length; i++) {
    if (!sets[i].key.startsWith('k-')) continue;
    for (let j = 0; j < sets.length; j++) {
      if (i === j || (j < i && sets[j].key.startsWith('k-'))) continue;
      const a = sets[i].s, b = sets[j].s;
      let inter = 0; for (const x of a) if (b.has(x)) inter++;
      const jac = inter / (a.size + b.size - inter || 1);
      if (jac >= 0.8) errs.push(`${sets[i].key}: Antwortmenge fast gleich wie ${sets[j].key} (Jaccard ${jac.toFixed(2)})`);
    }
  }
  return errs;
}
