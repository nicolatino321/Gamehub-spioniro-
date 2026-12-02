// One in a Million – reine Logik und Katalog (ohne Datenbank, Teil von npm run ci:check).
//   node scripts/test-oiam-logic.mjs
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { FRAGEN } from './oiam/fragen/index.mjs';
const require = createRequire(import.meta.url);
const L = require('../games/one-in-a-million/logic.js');
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('  ✗ ' + m); } };

// Stufen: Punkteskala 10/15/30/60/85/100 → Meter; Server-Konfiguration identisch
ok(L.TIERS.map(t => t.m).join() === '100,150,300,600,850,1000', 'Meter je Stufe');
const sql = readFileSync(new URL('../supabase/schema/86_one_in_a_million.sql', import.meta.url), 'utf8');
ok(sql.includes(`('meters', '[${L.TIERS.map(t => t.m).join(', ')}]'::jsonb)`), 'Meter in logic.js = private.oiam_config');
ok(L.tier(-1) === L.MISS && L.tier(5).key === 'oiam', 'Stufe nach ID');
ok(L.SINK_MS.length === 6 && Math.max(...L.SINK_MS) === L.SINK_MAX && L.SINK_MS.every(x => x >= 3000 && x <= 4600), 'Wortfahrt 3,0–4,6 s je Stufe');
ok(/dur := 4600 \+ 4400/.test(sql), 'Auflösungsdauer im Raum berücksichtigt die längste Wortfahrt (SINK_MAX)');

// Vorab-Einstufung
const pops = Array.from({ length: 200 }, (_, i) => 200 - i);
const pt = L.priorTiers(pops, 'sache');
ok(pt[0] === 0 && pt[199] === 5 && pt.every((t, i) => i === 0 || L.tierRank(t) >= L.tierRank(pt[i - 1])), 'bekannter → naheliegender, monoton');
ok(!pt.includes(1), '„Zu clever“ nie vorab (entsteht erst aus Spielerdaten)');
const wf = L.priorTiers([5, 4, 3, 1, 0.3, 0], 'wort', [100000, 10000, 1000, 9, 1, 0]);
ok(wf[5] === 5 && wf[3] === 4, 'Wortfragen: höchste Stufe nur bei praktisch unbelegten Wörtern ' + wf);
ok(L.priorTiers([1, 1, 1], 'name').every(t => typeof t === 'number'), 'gleiche Bekanntheit → stabile Einstufung');
// Statistik
ok(L.shareTier(10, 100) === 0 && L.shareTier(3, 100) === 2 && L.shareTier(1, 100) === 3 && L.shareTier(1, 1000) === 5, 'beobachtete Stufe aus dem Anteil');
ok(L.blendTier(5, 0, 0) === 5 && L.blendTier(5, 0, 5000) === 5 && L.blendTier(0, 900, 1000) === 0, 'Mischung Vorab/Statistik');
ok(L.blendTier(4, 20, 100) === 1 && L.blendTier(4, 20, 50) !== 1, '„Zu clever“ erst ab 60 Antworten');

// Normalisierung und Abgleich
ok(L.norm('Die Ärzte') === 'arzte' && L.norm('  São Tomé ') === 'saotome' && L.norm('Straße') === 'strasse', 'Normalisierung');
const idx = L.buildIndex([['lamborghini', 1], ['lambo', 1], ['lancia', 2], ['dackel', 3], ['deutschland', 4], ['osterreich', 5]], new Map([[1, 3], [2, 2], [3, 1], [4, 1], [5, 1]]));
const m = s => L.matchAnswer(s, idx);
ok(m('Lamborghini').how === 'exact' && m('LAMBORGHINI ').how === 'exact', 'exakt, Groß/klein und Leerzeichen egal');
ok(m('Lamborgini').how === 'suggest' && m('Lamborgini').id === 1, '„Lamborgini“ → Vorschlag Lamborghini');
ok(m('Dakcel').how === 'suggest' && m('Dakcel').id === 3, 'Vertauschung → Vorschlag');
ok(m('Oesterreich').how === 'alt', 'Umlaut-Umschreibung wird direkt gewertet');
ok(m('Ferrari').how === 'none' && m('xyz').how === 'none' && m('').how === 'empty', 'unähnlich → kein Vorschlag');
ok(m('Kacker').how === 'none', 'Abstand 2 nur bei gleichem Anfangsbuchstaben (sonst kein Vorschlag)');
const vidx = L.buildIndex([['spidermanhomecoming', 1], ['ironman', 2], ['spinne', 3]], new Map(), ['spiderman', 'spider']);
ok(L.matchAnswer('Spider-Man', vidx).how === 'vague' && L.matchAnswer('spider man', vidx).how === 'vague', 'Sammelbegriff → „Zu ungenau“');
ok(L.matchAnswer('Iron Man', vidx).how === 'exact' && L.matchAnswer('Batman', vidx).how === 'none' && L.matchAnswer('Spiderwoman', vidx).how !== 'vague', 'falsche Eingaben nie „Zu ungenau“');
const vk = L.vagueKeys([['Spider-Man: Homecoming', 'a'], ['Spider-Man: No Way Home', 'b'], ['Iron Man', 'c'], ['Golden Retriever', 'd'], ['Labrador Retriever', 'e'],
  ['Schlacht am Kahlenberg', 'f'], ['Schlacht am Wallberg', 'g'], ['Frankfurt an der Oder', 'h'], ['Schwedt an der Oder', 'i'], ['Bad Ems', 'j'], ['Bad Tölz', 'k'], ['Bad', 'l']],
  new Set(['bad']));
ok(['spider', 'spiderman', 'retriever', 'schlacht'].every(k => vk.includes(k)) && !['schlachtam', 'oder', 'bad', 'iron', 'man'].some(k => vk.includes(k)),
  `Sammelbegriffe aus Antwortlisten: ${vk.join(', ')}`);
ok(L.fuzzyMax(3) === 0 && L.fuzzyMax(6) === 1 && L.fuzzyMax(10) === 2 && L.fuzzyMax(20) === 3, 'erlaubter Abstand je Länge');
ok(/when p_len <= 3 then 0 when p_len <= 6 then 1 when p_len <= 10 then 2 else 3/.test(sql), 'erlaubter Abstand SQL = JS');

// Welt
ok(L.LAYERS.every((l, i) => i === 0 || l.top > L.LAYERS[i - 1].top) && L.layerAt(-5).name === L.LAYERS[0].name, 'Erdschichten aufsteigend');
ok(L.FACTS.every((f, i) => i === 0 || f.d >= L.FACTS[i - 1].d) && L.FACTS.length >= 6, 'Tiefenmarken sortiert');
ok(L.verdict(7000, 7).includes('One in a Million') && L.verdict(0, 7).length > 5, 'Gesamturteil');
const share = L.shareText({ results: [{ tier: 5 }, { tier: -1 }, { tier: 0 }], total: 3, depth: 1100 });
ok(share.includes('🟨⬛⬜') && share.includes('1.100 m') && !/Deutschland/.test(share), 'Teilen ohne Antworten');

// Katalog
const CAT = new URL('../supabase/seed/oiam/catalog.json', import.meta.url);
if (existsSync(CAT)) {
  const cat = JSON.parse(readFileSync(CAT, 'utf8'));
  const qs = cat.questions;
  // Katalog nach docs/OIAM_FRAGEN_SYSTEM.md (seit 29.11.2026): Seltenheit aus Bekanntheitsdaten, Daily-Pool
  ok(qs.length >= 350, `Katalog mit ${qs.length} Fragen`);
  ok(qs.every(q => q.answers.length >= 20), 'jede Frage mit mindestens 20 gültigen Antworten');
  ok(qs.filter(q => q.pool === 'daily').length >= 100 && qs.every(q => q.pool === 'daily' || q.pool === 'frei'), `${qs.filter(q => q.pool === 'daily').length} Fragen im Daily-Pool`);
  ok(qs.every(q => q.basis === 'daten' && q.jackpot && q.jackpot.reason && q.sources.length && q.sources.every(s => /^https:\/\//.test(s.url)) && q.gf),
    'jede Frage: Jackpot mit Begründung, Quellen und Grenzfällen');
  ok(qs.every(q => { const j = q.answers.filter(a => a.prior === 5); return j.length === 1 && j[0].ref === q.jackpot.ref && j[0].pos >= 0.5; }),
    'genau die Jackpot-Antwort hat Stufe One in a Million – und liegt laut Messung in der seltenen Hälfte');
  ok(qs.every(q => q.answers.every(a => a.prior !== 5 || a.ref === q.jackpot.ref) && q.answers.some(a => a.prior === 0)), 'Stufen aus Rangplätzen: jede Frage hat naheliegende Antworten');
  const measuredRanks = new Set(FRAGEN.filter(q => q.rankMeasuredOnly).map(q => q.key));
  const legacy = qs.filter(q => !measuredRanks.has(q.key)).flatMap(q => q.answers);
  const measured = legacy.filter(a => a.views != null || a.ngram != null).length;
  ok(measured / legacy.length > 0.9, `Bekanntheitsdaten im übrigen Katalog für ${measured} von ${legacy.length} Antworten`);
  const unmeasured = qs.filter(q => measuredRanks.has(q.key)).flatMap(q => q.answers)
    .filter(a => !(a.views > 0 || a.ngram > 0) && a.prior !== 5);
  ok(unmeasured.length > 0 && unmeasured.every(a => a.prior === 3), `${unmeasured.length} belegte Antworten ohne Bekanntheitswert auf Stufe Selten`);
  ok(qs.every(q => q.jackpot && q.jackpot.reason.length >= 20), 'jede Frage hat eine One-in-a-Million-Antwort mit Begründung');
  ok(new Set(qs.map(q => q.key)).size === qs.length && new Set(qs.map(q => q.q)).size === qs.length, 'keine doppelten Schlüssel oder Fragetexte');
  ok(qs.every(q => q.fam && q.kind && q.cat), 'jede Frage mit Familie, Typ und Bereich');
  ok(qs.every(q => Array.isArray(q.vague) && q.vague.every(v => !q.keys.some(([k]) => k === v))) && qs.filter(q => q.vague.length).length > qs.length / 2,
    `Sammelbegriffe für ${qs.filter(q => q.vague.length).length} Fragen, nie gleich einer gültigen Schreibweise`);
  const kinds = new Set(qs.map(q => q.kind)), cats = new Set(qs.map(q => q.cat));
  ok(['name', 'sache'].every(k => kinds.has(k)) && !kinds.has('wort') && cats.size >= 10, `Vielfalt: ${kinds.size} Typen (keine Wortfragen), ${cats.size} Bereiche`);
  const famSize = {}; qs.forEach(q => { famSize[q.fam] = (famSize[q.fam] || 0) + 1; });
  ok(Object.keys(famSize).length >= 60, `${Object.keys(famSize).length} Familien (größte: ${Object.entries(famSize).sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => x.join(' ')).join(', ')})`);
  let keyErr = 0, priorErr = 0;
  for (const q of qs) {
    const refs = new Set(q.answers.map(a => a.ref));
    if (!q.keys.every(([k, r]) => refs.has(r) && /^[a-z0-9]{1,60}$/.test(k))) keyErr++;
    if (!q.answers.every(a => a.prior >= 0 && a.prior <= 5 && a.prior !== 1)) priorErr++;
    if (!q.answers.every(a => q.keys.some(([k, r]) => r === a.ref))) keyErr++;
  }
  ok(keyErr === 0, 'jede Antwort hat mindestens eine Schreibweise, jede Schreibweise gehört zu einer Antwort');
  ok(priorErr === 0, 'Vorab-Stufen gültig');
}

console.log(`${n - bad}/${n} Prüfungen bestanden${bad ? ` – ${bad} fehlgeschlagen` : ''}.`);
process.exitCode = bad ? 1 : 0;
