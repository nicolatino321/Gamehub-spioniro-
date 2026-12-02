// One in a Million – Backend (supabase/schema/86_one_in_a_million.sql) gegen eingebettetes Postgres (PGlite).
//   Einmalig: npm i --no-save @electric-sql/pglite     dann: node scripts/test-oiam-sql.mjs [--full]
// Die Serveruhr (private.oiam_ms) ist im Test steuerbar, um Fristen ohne Warten zu prüfen.
// --full spielt zusätzlich den echten Fragenkatalog ein (supabase/seed/oiam_questions.sql): Stichproben zu Schreibweisen,
// Vorschlägen und Wortfragen sowie 200 zusammengestellte Partien (Familien, Bereiche, Abwechslung).
import { createRequire } from 'node:module';
import { setupOiamDb } from './oiam-db.mjs';
const require = createRequire(import.meta.url);
const L = require('../games/one-in-a-million/logic.js');
const FULL = process.argv.includes('--full');

const db = await setupOiamDb({ twice: true });
let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('  ✗ ' + m); } else if (process.env.VERBOSE) console.log('  ✓ ' + m); };
const q = async (sql, args) => (await db.query(sql, args)).rows;
const call = async (fn, args) => (await db.query(`select public.${fn}(${args.map((_, i) => '$' + (i + 1)).join(',')}) as r`, args)).rows[0].r;
const err = async (fn, args) => { try { await call(fn, args); return ''; } catch (e) { return e.message; } };
const ACC = { anna: 'ABCD', ben: 'BBBB', cara: 'CCCC', dana: 'DDDD', emil: 'EEEE', fynn: 'FFFF', dev: 'DEVV' };
const C = u => [u, ACC[u]];
await db.exec(`create table public.test_clock(off bigint); insert into public.test_clock values (0);
create or replace function private.oiam_ms() returns bigint language sql volatile set search_path = '' as $$
  select (extract(epoch from clock_timestamp()) * 1000)::bigint + (select off from public.test_clock) $$;`);
const tick = ms => db.query('update public.test_clock set off = off + $1', [ms]);

// ── 1. Normalisierung, Abstand, Abgleich: SQL = JS ───────────────────────────
{
  const samples = ['Deutschland', '  Österreich ', 'Muenchen', 'São Tomé', 'Ærø', 'Die Ärzte', 'the beatles', 'Straße', 'STRASSE', 'Œuvre', 'İstanbul', 'Łódź', 'M&M’s', '7 Up', 'AC/DC', 'el Niño', '', 'a b', 'x y'];
  let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const alphabet = 'aAbBäÄöÖüÜßéÉèçñøØåÅœæ -–_.,\'’!?0123456789  İıŁłŠšŽžĞğ';
  for (let i = 0; i < 1500; i++) samples.push(Array.from({ length: 1 + (rnd() * 18 | 0) }, () => alphabet[rnd() * alphabet.length | 0]).join(''));
  const rows = await q('select s, private.oiam_norm(s) n, private.oiam_norm_alt(private.oiam_norm(s)) a from unnest($1::text[]) s', [samples]);
  const diff = rows.filter(r => r.n !== L.norm(r.s) || r.a !== L.normAlt(L.norm(r.s)));
  ok(diff.length === 0, `Normalisierung SQL = JS (${diff.length} Abweichungen ${JSON.stringify(diff.slice(0, 2))})`);
  const pairs = [['dackel', 'dakcel', 2], ['kitten', 'sitting', 3], ['abc', 'xyz', 1], ['slowenien', 'slowenein', 2], ['lamborgini', 'lamborghini', 3], ['ab', 'ba', 1], ['a', '', 0]];
  const d = await q(`select a, b, m, private.oiam_dist(a, b, m) d from unnest($1::text[], $2::text[], $3::int[]) v(a, b, m)`, [pairs.map(p => p[0]), pairs.map(p => p[1]), pairs.map(p => p[2])]);
  ok(d.every(r => r.d === L.dist(r.a, r.b, r.m)), 'Abstand mit Vertauschung SQL = JS ' + JSON.stringify(d.map(r => r.d)));
  ok(L.dist('dackel', 'dakcel', 2) === 1 && L.dist('ab', 'ba', 1) === 1, 'Vertauschte Nachbarbuchstaben zählen als ein Fehler');
  // Sammelbegriffe („Zu ungenau“): nur Einträge der festen Liste, nie falsche Eingaben
  await db.exec(`insert into private.oiam_vague(question_id, key) values (1, 'republik'), (1, 'sammelbegriff'), (2, 'sammelbegriff'), (3, 'sammelbegriff')`);
  const aliases = await q(`select question_id q, key, answer_id id from private.oiam_aliases`);
  const vag = await q(`select question_id q, key from private.oiam_vague`);
  const pops = await q(`select question_id q, id, name, pop from private.oiam_answers`);
  const typo = s => { const a = Array.from(s); const k = rnd() * 4 | 0, i = rnd() * a.length | 0;
    if (k === 0) a.splice(i, 1); else if (k === 1) a.splice(i, 0, 'abcdefghijklmnop'[rnd() * 16 | 0]); else if (k === 2) a[i] = 'aeiou'[rnd() * 5 | 0]; else if (i < a.length - 1) [a[i], a[i + 1]] = [a[i + 1], a[i]];
    return a.join(''); };
  const inputs = [];
  for (const r of pops) { inputs.push([r.q, r.name], [r.q, typo(r.name)], [r.q, typo(typo(r.name))], [r.q, r.name.toUpperCase()]); }
  inputs.push([1, 'Oesterreich'], [1, 'England'], [1, 'Atlantis'], [1, ''], [2, 'Teckel'], [2, 'xx'], [3, 'Banne'], [1, 'Republik'], [1, 'Republick'], [2, 'Republik']);
  let diffs = 0, sample = '';
  for (const [qq, s] of inputs) {
    const idx = L.buildIndex(aliases.filter(a => a.q === qq).map(a => [a.key, a.id]), new Map(pops.filter(p => p.q === qq).map(p => [p.id, p.pop])), vag.filter(v => v.q === qq).map(v => v.key));
    const js = L.matchAnswer(s, idx);
    const [{ m }] = await q('select private.oiam_match($1, $2) m', [qq, s]);
    if ((m.id ?? null) !== (js.id ?? null) || m.how !== js.how) { diffs++; if (!sample) sample = `${s}: SQL ${JSON.stringify(m)} JS ${JSON.stringify(js)}`; }
  }
  ok(diffs === 0, `Abgleich SQL = JS bei ${inputs.length} Eingaben (${diffs} Abweichungen) ${sample}`);
  const m = async (qq, s) => (await q('select private.oiam_match($1, $2) m', [qq, s]))[0].m;
  ok((await m(1, 'Oesterreich')).how === 'exact' && (await m(1, 'Österreich')).how === 'exact', 'Alias und Umlaute: Oesterreich = Österreich');
  ok((await m(1, 'Deutschlnd')).how === 'suggest' && (await m(2, 'Dakcel')).how === 'suggest', 'Tippfehler → Vorschlag (nicht gewertet)');
  ok((await m(1, 'Spa')).how === 'none' && (await m(1, 'Tschechien')).how === 'none', 'kurze oder unähnliche Eingaben → kein Vorschlag');
  ok((await m(1, 'Republik')).how === 'vague' && (await m(1, 'REPUBLIK ')).how === 'vague' && (await m(2, 'Republik')).how === 'none',
    'Sammelbegriff → „Zu ungenau“, aber nur bei der Frage, zu der er gehört');
  ok((await m(1, 'Quatschwort')).how === 'none' && (await m(1, 'Deutschland')).how === 'exact', 'falsche Eingaben bleiben „Nichts gefunden“, gültige werden gewertet');
}

// ── 2. Seltenheitsmodell SQL = JS ─────────────────────────────────────────────
{
  const cases = []; for (const p of [0, 2, 3, 4, 5]) for (const t of [0, 10, 59, 60, 150, 1000]) for (const c of [0, 1, 3, 10, 40, 200]) if (c <= t) cases.push([p, c, t]);
  const r = await q(`select p, c, t, private.oiam_blend_tier(p, c, t) b, private.oiam_share_tier(c, t) s from unnest($1::int[], $2::int[], $3::int[]) v(p, c, t)`, [cases.map(x => x[0]), cases.map(x => x[1]), cases.map(x => x[2])]);
  ok(r.every(x => x.b === L.blendTier(x.p, x.c, x.t) && x.s === L.shareTier(x.c, x.t)), `Mischung und Anteil SQL = JS (${r.length} Fälle)`);
  ok(L.blendTier(4, 30, 200) === 1 && L.blendTier(0, 30, 200) === 0, '„Zu clever“: vorab selten, tatsächlich oft genannt');
  const meters = (await q(`select value from private.oiam_config where key = 'meters'`))[0].value;
  ok(JSON.stringify(meters) === JSON.stringify(L.TIERS.map(t => t.m)), 'Meter je Stufe: Server = logic.js ' + JSON.stringify(meters));
}

// ── 3. Partie zusammenstellen ─────────────────────────────────────────────────
{
  const qs = (await q(`select private.oiam_compose(7, '{}', 'x') r`))[0].r;
  ok(qs.length === 3 && new Set(qs).size === 3, 'Testkatalog: alle 3 Fragen, keine doppelt');
  const a1 = (await q(`select private.oiam_compose(2, '{1,2}', 'x') r`))[0].r;
  ok(a1.length === 2 && a1[0] === 3, 'kürzlich gespielte Fragen werden zuerst gemieden ' + JSON.stringify(a1));
  ok(JSON.stringify((await q(`select private.oiam_compose(3, '{}', 'tag') r`))[0].r) === JSON.stringify((await q(`select private.oiam_compose(3, '{}', 'tag') r`))[0].r), 'gleicher Seed → gleiche Partie (Daily)');
}

// ── 4. Solo: Ankündigung, Versuche, Vorschlag, Bestätigung, Zeitablauf ───────
const SOL = { 1: ['Deutschland', 'Deutschlnd', 'San Marino'], 2: ['Mops', 'Dakcel', 'Xoloitzcuintle'], 3: ['Banane', 'Erdbere', 'Durian'] };
{
  const r = await call('oiam_run_start', [null, null, 'unlimited', '{}']);
  ok(r.total === 3 && r.time === 25 && r.secret, 'Endlos: Partie mit 25 s je Frage');
  const s1 = await call('oiam_run_state', [r.id, r.secret, true]);
  const qid = s1.q.id;
  ok(s1.q.opened > s1.now + 2000 && s1.q.deadline === s1.q.opened + 25000, 'Frage offen, Uhr startet 3 s später');
  ok(/Uhr läuft noch nicht/.test(await err('oiam_run_answer', [r.id, r.secret, 0, SOL[qid][0], false])), 'Antwort vor dem Uhrstart wird abgelehnt');
  await tick(3100);
  const w = await call('oiam_run_answer', [r.id, r.secret, 0, 'Quatsch', false]);
  ok(w.final === false && w.result.st === 'wrong' && w.run.idx === 0, 'ungültige Antwort: nicht endgültig, Frage bleibt offen');
  const vg = await call('oiam_run_answer', [r.id, r.secret, 0, 'Sammelbegriff', false]);
  ok(vg.final === false && vg.result.st === 'vague' && vg.result.m === 0 && vg.run.idx === 0, '„Zu ungenau“: nicht gewertet, Frage bleibt offen');
  ok(!(await q(`select 1 from private.oiam_unknown where norm = 'sammelbegriff'`)).length, 'Sammelbegriff landet nicht in der Prüfliste');
  const sg = await call('oiam_run_answer', [r.id, r.secret, 0, SOL[qid][1], false]);
  ok(sg.final === false && sg.result.st === 'suggest' && sg.result.name && sg.run.idx === 0, `Vorschlag „${sg.result.name}“ ohne Wertung`);
  const cf = await call('oiam_run_answer', [r.id, r.secret, 0, SOL[qid][1], true]);
  ok(cf.final === true && cf.result.st === 'ok' && cf.result.how === 'confirmed' && cf.run.idx === 1 && cf.run.depth === cf.result.m, 'bestätigter Vorschlag wird gewertet');
  const again = await call('oiam_run_answer', [r.id, r.secret, 0, SOL[qid][2], false]);
  ok(again.repeat === true && again.result.name === cf.result.name, 'Wiederholung liefert das gespeicherte Ergebnis (keine zweite Wertung)');
  await call('oiam_run_state', [r.id, r.secret, true]); await tick(3100);
  for (let i = 0; i < 30; i++) await call('oiam_run_answer', [r.id, r.secret, 1, 'falsch' + i, false]);
  ok((await call('oiam_run_answer', [r.id, r.secret, 1, 'noch eins', false])).result.st === 'limit', 'höchstens 30 Versuche je Frage');
  await tick(26600);
  const st = await call('oiam_run_state', [r.id, r.secret, false]);
  ok(st.idx === 2 && st.results[1].st === 'timeout' && st.results[1].raw === 'falsch29' && st.results[1].m === 0, 'Zeitablauf: 0 m, letzter Versuch bleibt sichtbar');
  ok(await err('oiam_appeal', [r.id, r.secret, 1]) === '' && (await q(`select appeals from private.oiam_unknown where norm = 'falsch29'`))[0].appeals === 1, 'Einspruch zum letzten Versuch landet in der Prüfliste');
  await call('oiam_run_state', [r.id, r.secret, true]); await tick(3100);
  const q3 = st.q ? st.q.id : (await call('oiam_run_state', [r.id, r.secret, false])).q.id;
  const fin = await call('oiam_run_answer', [r.id, r.secret, 2, SOL[q3][2], false]);
  ok(fin.final && fin.run.status === 'done' && Array.isArray(fin.run.examples) && fin.run.examples.length === 3, 'Partie beendet, Beispiele je Frage');
}

// ── 4b. „One in a Million aufdecken“ (Solo): erst am Ende der Partie, auch ohne Treffer ──
{
  const END = /erst am Ende/;
  const r = await call('oiam_run_start', [null, null, 'unlimited', '{"recent":[]}']);
  ok(END.test(await err('oiam_run_jackpot', [r.id, r.secret, 0])), 'Jackpot vor Spielbeginn: nicht abrufbar');
  ok(/nicht gefunden/.test(await err('oiam_run_jackpot', [r.id, r.id, 0])), 'Jackpot nur mit dem Geheimnis des Laufs');
  const s0 = await call('oiam_run_state', [r.id, r.secret, true]);
  ok(!JSON.stringify(s0).includes('San Marino') || s0.q.id !== 1, 'offene Frage: Lauf-Zustand enthält keine Jackpot-Antwort');
  await tick(3100);
  ok(END.test(await err('oiam_run_jackpot', [r.id, r.secret, 0])), 'Jackpot während der Antwortzeit: nicht abrufbar');
  await tick(26600);                                   // Frage 0: niemand antwortet → Zeit abgelaufen
  ok(END.test(await err('oiam_run_jackpot', [r.id, r.secret, 0])), 'Frage abgeschlossen, Partie läuft noch: Jackpot weiter gesperrt');
  const st = await call('oiam_run_state', [r.id, r.secret, false]);
  const qs = [st.results[0].q];
  for (let i = 1; i < st.total; i++) {
    const s = await call('oiam_run_state', [r.id, r.secret, true]); await tick(3100);
    qs.push(s.q.id);
    ok(END.test(await err('oiam_run_jackpot', [r.id, r.secret, i - 1])), `Frage ${i + 1} offen: auch die vorige Frage bleibt gesperrt`);
    await call('oiam_run_answer', [r.id, r.secret, i, SOL[s.q.id][2], false]);
  }
  const j0 = await call('oiam_run_jackpot', [r.id, r.secret, 0]);
  ok(j0 && j0.name && (j0.basis === 'redaktion' ? !!j0.reason : j0.reason === undefined) && j0.found === false, `Partie beendet: Jackpot auch für die Frage ohne Treffer („${j0 && j0.name}“)`);
  ok(/gehört nicht/.test(await err('oiam_run_jackpot', [r.id, r.secret, 9])), 'Fragennummer außerhalb der Partie: Fehler');
  const all = [];
  for (let i = 0; i < qs.length; i++) all.push(await call('oiam_run_jackpot', [r.id, r.secret, i]));
  const k = qs.indexOf(1), cur = all[k], auto = all.find((x, i) => i !== k);
  ok(cur.name === 'San Marino' && cur.basis === 'redaktion' && cur.tier_basis === 'redaktion' && /Republik/.test(cur.reason) && cur.tier === 5, 'kuratierte Frage: redaktionelle Jackpot-Antwort mit Begründung und Stufe One in a Million');
  ok(k === 0 ? cur.found === false : cur.found === true, 'Treffer wird erkannt („Genau die hast du gefunden“)');
  ok(auto && auto.basis === 'automatisch' && auto.name && auto.tier === 5, `Rückfallebene für eine Frage ohne Eintrag: automatisch gewählte Antwort („${auto && auto.name}“)`);
  const fk = await q(`select count(*)::int n from private.oiam_jackpots j join private.oiam_answers a on a.id = j.answer_id and a.question_id = j.question_id`);
  ok(fk[0].n === 1 && /violates|verletzt/.test(await q(`insert into private.oiam_jackpots(question_id, answer_id, reason) values (2, 1000, 'falsche Frage zur Antwort') `).then(() => '', e => e.message)), 'Jackpot-Antwort muss zur eigenen Frage gehören (Fremdschlüssel)');
}

// ── 5. Daily: gleiche Fragen, ein gewerteter Versuch, Rangliste ──────────────
{
  const a = await call('oiam_run_start', [...C('anna'), 'daily', '{}']);
  const b = await call('oiam_run_start', [...C('ben'), 'daily', '{}']);
  const a2 = await call('oiam_run_start', [...C('anna'), 'daily', '{}']);
  ok(a.id === a2.id && a.id !== b.id, 'Daily mit Konto: genau ein Lauf je Tag');
  for (const [r, pick] of [[a, 2], [b, 0]]) {
    for (let i = 0; i < r.total; i++) {
      const s = await call('oiam_run_state', [r.id, r.secret, true]); await tick(3100);
      await call('oiam_run_answer', [r.id, r.secret, i, SOL[s.q.id][pick], false]);
    }
  }
  const sa = await call('oiam_run_state', [a.id, a.secret, false]), sb = await call('oiam_run_state', [b.id, b.secret, false]);
  ok(JSON.stringify(sa.results.map(x => x.q)) === JSON.stringify(sb.results.map(x => x.q)), 'Daily: alle bekommen dieselben Fragen');
  const board = await call('oiam_daily_board', [...C('anna'), null, 'all', 10]);
  ok(board.rows.length === 2 && board.rows[0].name === 'Anna' && board.me.rank === 1, 'Daily-Rangliste: seltene Antworten liegen vorn');
  // Tagesrangliste mit Antworten: erst, wer selbst fertig ist; Gäste über Lauf + Geheimnis
  ok(board.reveal === true && board.rows.every(x => Array.isArray(x.answers) && x.answers.length === a.total) && board.prompts.length === a.total
    && board.rows[0].username === 'anna', 'Rangliste nach der eigenen Daily: Fragen und Antworten aller Spieler, mit Benutzername');
  const guest = await call('oiam_daily_board', [null, null, null, 'all', 10]);
  ok(guest.reveal === false && guest.rows.every(x => x.answers === undefined || x.answers === null) && !guest.prompts, 'Gast ohne eigene Daily: nur Tiefe und Muster, keine Antworten');
  const g = await call('oiam_run_start', [null, null, 'daily', '{}']);
  ok((await call('oiam_daily_board', [null, null, null, 'all', 10, g.id, g.secret])).reveal === false, 'Gast mit laufender Daily: noch keine Antworten');
  for (let i = 0; i < g.total; i++) { const s = await call('oiam_run_state', [g.id, g.secret, true]); await tick(3100); await call('oiam_run_answer', [g.id, g.secret, i, SOL[s.q.id][0], false]); }
  ok((await call('oiam_daily_board', [null, null, null, 'all', 10, g.id, g.secret])).reveal === true, 'Gast nach seiner Daily (Lauf + Geheimnis): Antworten sichtbar');
}

// ── 5b. Daily-Pool: nur für die Daily, jede Frage genau einmal, vorher nirgends ─
{
  const today = (await q(`select private.oiam_today() d`))[0].d;
  // Die Testdatenbank hat nur drei Fragen, die heutige Daily hat sie alle schon verbraucht → für diesen Teil beiseitelegen
  const saved = await q(`delete from private.oiam_daily returning day, questions, epoch`);
  await q(`update public.oiam_questions set pool = 'daily' where id = 3`);
  const free = (await q(`select private.oiam_compose(10, '{}', 'pool-test') r`))[0].r;
  ok(!free.includes(3), 'freie Partie: Daily-Pool-Frage, die noch nicht dran war, kommt nicht vor');
  const day = (await q(`select (questions) qs from private.oiam_daily_for(($1::date + 3))`, [today]))[0].qs;
  ok(day[0] === 3 && day.length >= 1, 'Daily nimmt zuerst die Frage aus dem Daily-Pool');
  const day2 = (await q(`select (questions) qs from private.oiam_daily_for(($1::date + 4))`, [today]))[0].qs;
  ok(!day2.includes(3), 'eine Daily-Pool-Frage kommt nur einmal in der Daily dran');
  const after = (await q(`select private.oiam_compose(10, '{}', 'pool-test') r`))[0].r;
  ok(!after.includes(3), 'solange ihr Tag nicht vorbei ist, bleibt sie für freie Partien gesperrt');
  await q(`update private.oiam_daily set day = $1::date - 1 where day = ($1::date + 3)`, [today]);
  const later = (await q(`select private.oiam_compose(10, '{}', 'pool-test') r`))[0].r;
  ok(later.includes(3), 'nach ihrem Daily-Tag steht sie auch für Endlos und Räume bereit');
  await q(`delete from private.oiam_daily where day in ($1::date - 1, $1::date + 4)`, [today]);
  await q(`update public.oiam_questions set pool = 'frei' where id = 3`);
  for (const d of saved) await q(`insert into private.oiam_daily(day, questions, epoch) values ($1, $2, $3) on conflict (day) do nothing`, [d.day, d.questions, d.epoch]);
  const tiers =await q(`select count(*)::int n from private.oiam_answers a where a.active and private.oiam_tier_at(a.id, private.oiam_epoch()) is distinct from coalesce(a.tier_override, a.prior_tier)`);
  await q(`select private.oiam_recalc()`);
  const tiers2 = await q(`select count(*)::int n from private.oiam_answers a where a.active and private.oiam_tier_at(a.id, private.oiam_epoch()) is distinct from coalesce(a.tier_override, a.prior_tier)`);
  ok(tiers2[0].n === 0, `Seltenheit ohne Spielerdaten: nach der Neuberechnung gilt überall die Stufe aus den Bekanntheitsdaten (${tiers[0].n} → 0 Abweichungen)`);
}

// ── 6. Räume: mehrere Versuche, verborgene Antworten, Auflösung, Endstand ────
{
  const v = await call('oiam_room_create', [...C('cara'), '{"rounds":99,"time":7}']);
  ok(v.state.settings.rounds === 7 && v.state.settings.time === 25 && Object.keys(v.state.settings).length === 2, 'Raum: nur Fragen (5–15) und Antwortzeit (15/25/40)');
  const vd = await call('oiam_room_join', [v.code, ...C('dana')]);
  const room = v.room_id, tc = v.token, td = vd.token;
  ok(/Nur der Host/.test(await err('oiam_room_start', [room, td])), 'nur der Host startet');
  await call('oiam_room_configure', [room, tc, '{"rounds":5}']);
  const s0 = await call('oiam_room_start', [room, tc]);
  ok(s0.state.phase === 'question' && s0.state.total === 3, 'Start: Plan mit allen verfügbaren Fragen (Testkatalog)');
  ok(/nicht begonnen/.test(await err('oiam_room_answer', [room, tc, 1, 'x', false])), 'Antwort vor dem Rundenstart wird abgelehnt');
  await tick(3600);
  const qid = s0.state.q.id;
  const w = await call('oiam_room_answer', [room, td, 1, 'Unsinn', false]);
  ok(w.final === false && w.result.st === 'wrong', 'Raum: ungültiger Versuch beendet die Runde nicht');
  const sg = await call('oiam_room_answer', [room, td, 1, SOL[qid][1], false]);
  ok(sg.final === false && sg.result.st === 'suggest', 'Raum: Vorschlag ohne Wertung');
  const okd = await call('oiam_room_answer', [room, td, 1, SOL[qid][1], true]);
  ok(okd.final === true && okd.result.st === 'ok' && okd.result.m > 0 && !('aid' in okd.result), 'Raum: eigenes Ergebnis sofort zurück (für die eigene Wortfahrt)');
  const viewC = await call('oiam_room_sync', [room, tc]);
  ok(!JSON.stringify(viewC.state).includes(okd.result.name) && viewC.state.answered && Object.keys(viewC.state.answered).length === 1 && !viewC.mine, 'Antworten anderer bleiben verborgen, nur „hat geantwortet“');
  const viewD = await call('oiam_room_sync', [room, td]);
  ok(viewD.mine && viewD.mine.name === okd.result.name, 'nach Neuladen: eigenes Ergebnis der Runde ist bekannt');
  const dup = await call('oiam_room_answer', [room, td, 1, SOL[qid][2], false]);
  ok(dup.repeat === true && dup.result.name === okd.result.name, 'zweite gültige Antwort zählt nicht');
  await call('oiam_room_answer', [room, tc, 1, 'erst falsch', false]);
  await tick(27000);
  const rv = await call('oiam_room_sync', [room, tc]);
  const res = rv.state.results[0];
  ok(rv.state.phase === 'reveal' && res.a[viewC.me].st === 'timeout' && res.a[viewC.me].raw === 'erst falsch', 'Auflösung: Zeitablauf mit letztem Versuch');
  ok(res.d1[viewD.me] === okd.result.m && rv.state.depth[viewD.me] === okd.result.m, 'Tiefen verbindlich fortgeschrieben');
  ok(/erst am Ende/.test(await err('oiam_room_jackpot', [room, tc, 1])), 'Raum: Jackpot auch nach der Auflösung einer Runde gesperrt, solange die Partie läuft');
  for (let r = 2; r <= 3; r++) {
    await tick(9100); const s = await call('oiam_room_sync', [room, tc]);
    ok(s.state.phase === 'question' && s.state.round === r, `Runde ${r} startet automatisch`);
    await tick(3100);
    await call('oiam_room_answer', [room, tc, r, SOL[s.state.q.id][2], false]);
    await call('oiam_room_answer', [room, td, r, SOL[s.state.q.id][0], false]);
  }
  await tick(9100);
  const fc = await call('oiam_room_sync', [room, tc]), fd = await call('oiam_room_sync', [room, td]);
  ok(fc.state.phase === 'final' && JSON.stringify(fc.state.depth) === JSON.stringify(fd.state.depth), 'Endstand bei allen identisch');
  const jr = await call('oiam_room_jackpot', [room, td, 1]);
  ok(jr && jr.name && (jr.basis === 'redaktion' ? !!jr.reason : jr.reason === undefined) && Array.isArray(jr.found) && jr.round === 1, `Raum, Endstand: Jackpot für jedes Mitglied („${jr && jr.name}“)`);
  ok(/Kein Zugriff/.test(await err('oiam_room_jackpot', [room, room, 1])), 'Raum: Jackpot nur für Mitglieder');
  ok(!JSON.stringify(fc.state).includes(jr.reason || 'Republiken'), 'Raumzustand (öffentlich lesbar) enthält keine Jackpot-Begründung');
  const rec = (await q(`select recent from private.oiam_players p join public.accounts a on a.id = p.account_id where a.username = 'cara'`))[0].recent;
  ok(rec.length >= 3, 'Raumpartie fließt in den Verlauf ein (nächste Partien meiden diese Fragen)');
}

// ── 7. Rechte ─────────────────────────────────────────────────────────────────
{
  const priv = await q(`select count(*)::int n from information_schema.role_table_grants where grantee in ('anon','authenticated') and table_schema = 'private' and table_name like 'oiam_%'`);
  ok(priv[0].n === 0, 'keine Rechte auf private Tabellen');
  const cols = await q(`select column_name from information_schema.column_privileges where grantee = 'anon' and table_name = 'oiam_questions'`);
  ok(!cols.some(c => c.column_name === 'prompt'), 'Fragetexte nicht direkt lesbar');
  const fns = await q(`select count(*)::int n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname in ('oiam_room_list')`);
  ok(fns[0].n === 0, 'öffentliche Lobby-Liste entfernt');
}

// ── 8. Echter Katalog ─────────────────────────────────────────────────────────
if (FULL) {
  const t0 = Date.now();
  const { readFileSync } = await import('node:fs');
  // Testkatalog entfernen: seine Fragen-/Antwort-IDs gehören im echten Katalog zu anderen Fragen (der Seed bricht dann ab)
  await db.exec('delete from public.oiam_questions where id in (1, 2, 3);');
  await db.exec(readFileSync(new URL('../supabase/seed/oiam_questions.sql', import.meta.url), 'utf8'));
  console.log(`  Katalog eingespielt in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const id = async key => (await q('select id from public.oiam_questions where key = $1 and active', [key]))[0]?.id;
  const m = async (key, s) => (await q('select private.oiam_match($1, $2) m', [await id(key), s]))[0].m;
  const name = async a => (await q('select name from private.oiam_answers where id = $1', [a]))[0]?.name;
  const cases = [
    ['f-automarke', 'Lamborgini', 'suggest', 'Lamborghini'], ['f-automarke', 'lamborghini', 'exact', 'Lamborghini'],
    ['f-land-europa', 'Holland', 'exact', 'Niederlande'], ['f-land-europa', 'Oesterreich', 'alt', 'Österreich'], ['f-land-amerika', 'USA', 'exact', 'USA'],
    ['f-hunderasse', 'Dakcel', 'suggest', 'Dackel'], ['f-land-s', 'Schweden', 'exact', 'Schweden'], ['f-land-s', 'Deutschland', 'none', null],
    ['f-obst', 'Bannane', 'suggest', 'Banane'], ['f-bundesliga-verein', 'BVB', 'exact', 'Borussia Dortmund'], ['f-schokoriegel', 'Kit Kat', 'exact', 'KitKat'],
    ['f-programmiersprache', 'C++', 'exact', 'C'], ['f-dateiendung', '.pdf', 'exact', '.pdf'], ['f-dateiendung', 'pdf', 'exact', '.pdf'],
    // „Zu ungenau“ nur für Sammelbegriffe, nie für falsche Antworten
    ['f-bundesliga-verein', 'Borussia', 'vague', null], ['f-bundesliga-verein', '1. FC', 'vague', null], ['f-stadt-bad', 'Bad', 'vague', null],
    ['f-hunderasse', 'Terrier', 'vague', null], ['f-tier-australien', 'Hai', 'vague', null], ['f-greifvogel', 'Adler', 'vague', null],
    ['f-bundesliga-verein', 'Real Madrid', 'none', null], ['f-stadt-ost', 'Oder', 'none', null], ['f-insel-welt', 'Island', 'none', null],
    ['f-hunderasse', 'Katze', 'none', null], ['f-stadt-bad', 'Berlin', 'none', null],
    ['f-stadt-usa', 'Springfield, OH', 'exact', 'Springfield'], ['f-stadt-usa', 'Brooklyn', 'vague', null],
    ['f-stadt-usa', 'Brooklyn, Ohio', 'exact', 'Brooklyn, Ohio'], ['f-stadt-usa', 'Washington', 'vague', null],
    ['f-stadt-italien', 'Castegnero, Vicenza', 'exact', 'Castegnero'], ['f-sprache-welt', 'Ghotuo', 'exact', 'Ghotuo'],
    ['f-gestein', 'Abenakiite-(Ce)', 'exact', 'Abenakiite-Ce'], ['f-eule', 'Aegolius acadicus', 'exact', 'Sägekauz'],
    ['f-apollo-mondreisende', 'Jim Lovell', 'exact', 'James Lovell'],
    ['f-oscar-international', 'All Quiet on the Western Front', 'exact', 'Im Westen nichts Neues'],
    ['f-apple-iphone-modelle', 'iPhone SE', 'vague', null],
    ['f-vierschanzentournee-gesamtsieg', 'Prevc', 'vague', null],
    ['f-welterbe-gb', 'Stonehenge', 'exact', 'Stonehenge und Avebury'],
    ['f-taube-arten', 'Raphus cucullatus', 'exact', 'Dodo'],
  ];
  for (const [key, s, how, want] of cases) {
    const r = await m(key, s);
    ok(r.how === how && (!want || await name(r.id) === want), `Katalog ${key}: „${s}“ → ${r.how} ${await name(r.id) || ''}`);
  }
  const longAnswer = 'Die Abenteuer von Tim und Struppi – Das Geheimnis der Einhorn';
  const [long] = await q(`select private.oiam_eval(id, $1, private.oiam_epoch()) r
    from public.oiam_questions where key = 'f-film-spielberg'`, [longAnswer]);
  ok(longAnswer.length > 60 && long.r.st === 'ok' && long.r.raw === longAnswer && long.r.name === longAnswer,
    'Langer Filmtitel wird vollständig übergeben und exakt erkannt');
  const t1 = Date.now();
  for (let i = 0; i < 20; i++) await m('f-hunderasse', 'Labradr Retrievr' + 'abcdefghij'[i % 10]);
  ok((Date.now() - t1) / 20 < 400, `Vorschlagssuche in großer Antwortmenge: ${Math.round((Date.now() - t1) / 20)} ms je Eingabe (PGlite)`);
  const usId = await id('f-stadt-usa');
  const cityStart = Date.now();
  for (const input of ['Springfeild', 'Sprinfield', 'Abbevile', 'Hollywod FL', 'Gxqmphnn', 'Broklyn', 'Admzterdm', 'Trontoe', 'Yxpptmly', 'Zzqxyzts']) {
    const [{ result }] = await q('select private.oiam_match($1, $2) result', [usId, input]);
    ok(['none', 'suggest'].includes(result.how), `Städteliste wertet „${input}“ nicht automatisch (${result.how})`);
  }
  const cityMs = Math.round((Date.now() - cityStart) / 10);
  ok(cityMs < 400, `Vorschlagssuche im US-Städtekatalog: ${cityMs} ms je Eingabe (PGlite)`);
  const meta = await q(`select id, cat, fam, kind from public.oiam_questions where active`);
  const by = new Map(meta.map(x => [x.id, x]));
  let famDup = 0, catAdj = 0, wortAdj = 0, catOver = 0, repeat = 0, prev = [];
  for (let i = 0; i < 200; i++) {
    const qs = (await q(`select private.oiam_compose(7, $1::int[], null) r`, [prev]))[0].r;
    const fams = qs.map(x => by.get(x).fam), cats = qs.map(x => by.get(x).cat);
    if (new Set(fams).size !== fams.length) famDup++;
    for (let k = 1; k < qs.length; k++) { if (cats[k] === cats[k - 1]) catAdj++; if (by.get(qs[k]).kind === 'wort' && by.get(qs[k - 1]).kind === 'wort') wortAdj++; }
    const cc = {}; cats.forEach(c => { cc[c] = (cc[c] || 0) + 1; }); if (Object.entries(cc).some(([c, k]) => k > (c === 'sprache' ? 2 : 1))) catOver++;
    if (qs.some(x => prev.includes(x))) repeat++;
    prev = qs.concat(prev).slice(0, 60);
  }
  ok(famDup === 0 && catAdj === 0 && wortAdj === 0 && catOver === 0, `200 Partien: keine doppelte Familie, kein Bereich zweimal hintereinander (${famDup}/${catAdj}/${wortAdj}/${catOver})`);
  ok(repeat === 0, `aufeinanderfolgende Partien ohne Wiederholung (${repeat} Partien mit Wiederholung)`);

  // Jede Frage: genau eine Jackpot-Antwort aus der eigenen Liste, Stufen aus Bekanntheitsdaten, Quellen; Daily-Pool
  const built = require('../supabase/seed/oiam/catalog.json').questions;
  const nAll = built.length, nDaily = built.filter(x => x.pool === 'daily').length;
  const cur = (await q(`select count(*)::int n,
      count(*) filter (where a.prior_tier = 5 and a.prior_basis = 'bekanntheit' and a.active)::int ok,
      (select count(distinct question_id)::int from private.oiam_sources s where s.question_id in (select id from public.oiam_questions where active)) src
    from private.oiam_jackpots j join private.oiam_answers a on a.id = j.answer_id and a.question_id = j.question_id
    join public.oiam_questions qq on qq.id = j.question_id where qq.active`))[0];
  ok(cur.n === nAll && cur.ok === nAll && cur.src === nAll, `alle ${nAll} Fragen mit One-in-a-Million-Antwort, Seltenheit aus Bekanntheitsdaten, Quellen (${JSON.stringify(cur)})`);
  const pools = (await q(`select count(*) filter (where pool = 'daily')::int d, count(*)::int n, (select count(*)::int from public.oiam_questions where not active) off from public.oiam_questions where active`))[0];
  ok(pools.d === nDaily && pools.n === nAll && pools.d >= 100, `${pools.d} aktive Daily-Pool-Fragen, ${pools.n} aktiv insgesamt`);
  const dq = (await q(`select questions from private.oiam_daily_for(private.oiam_today() + 30)`))[0].questions;
  const dpool = (await q(`select count(*)::int n from public.oiam_questions where id = any($1::int[]) and pool = 'daily'`, [dq]))[0].n;
  ok(dq.length === 5 && dpool === 5, 'Daily aus dem echten Katalog: fünf Fragen, alle aus dem Daily-Pool');
  const freeQs = (await q(`select private.oiam_compose(7, '{}', 'frei-test') r`))[0].r;
  ok(!(await q(`select count(*)::int n from public.oiam_questions where id = any($1::int[]) and pool = 'daily'`, [freeQs]))[0].n, 'Endlos aus dem echten Katalog: keine Daily-Pool-Frage');
  await q(`delete from private.oiam_daily where day = private.oiam_today() + 30`);
  // Wiederholbarer Import: zweiter Durchlauf ändert nichts
  const counts = async () => JSON.stringify((await q(`select (select count(*) from public.oiam_questions) a, (select count(*) from private.oiam_answers) b,
    (select count(*) from private.oiam_aliases) c, (select count(*) from private.oiam_jackpots) d, (select count(*) from private.oiam_sources) e`))[0]);
  const c1 = await counts();
  await db.exec(readFileSync(new URL('../supabase/seed/oiam_questions.sql', import.meta.url), 'utf8'));
  ok(await counts() === c1, 'Seed zweimal eingespielt: keine Duplikate ' + c1);
  // Schutz: passt eine Fragen-ID nicht mehr zum Schlüssel, bricht der Import ab, bevor etwas geändert wird
  const victim = (await q(`select id, key, prompt from public.oiam_questions where key = 'f-land-europa'`))[0];
  await q(`update public.oiam_questions set key = 'fremd-test', prompt = 'Fremde Frage' where id = $1`, [victim.id]);
  let blocked = '';
  try { await db.exec(readFileSync(new URL('../supabase/seed/oiam_questions.sql', import.meta.url), 'utf8')); } catch (e) { blocked = e.message; await db.exec('rollback'); }
  const after = (await q(`select key, prompt from public.oiam_questions where id = $1`, [victim.id]))[0];
  ok(/passen nicht/.test(blocked) && after.key === 'fremd-test' && after.prompt === 'Fremde Frage', 'abweichende Fragen-ID: Import bricht ab, vorhandene Frage bleibt unangetastet');
  await q(`update public.oiam_questions set key = $2, prompt = $3 where id = $1`, [victim.id, victim.key, victim.prompt]);
}

console.log(`${n - bad}/${n} Prüfungen bestanden${bad ? ` – ${bad} fehlgeschlagen` : ''}.`);
process.exitCode = bad ? 1 : 0;
