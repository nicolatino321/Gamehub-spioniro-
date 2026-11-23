// Billard-Backend (supabase/schema/84_billiard.sql) gegen ein eingebettetes Postgres (PGlite) mit nachgebauten Konten.
//   Einmalig: npm i --no-save @electric-sql/pglite     dann: node scripts/test-billiard-sql.mjs
// Geprüft: Regeln SQL = engine.js (Parität), Raum erstellen/beitreten/voll/Rückkehr, nur wer am Zug ist,
// genau ein Stoß je Zug, Plausibilität der Ergebnisse, komplette Partie bis zur Acht, Revanche, Aufgeben, idempotent.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { setupBilliardDb } from './billiard-db.mjs';
const require = createRequire(import.meta.url);
const E = require('../games/billiard/engine.js');

const db = await setupBilliardDb({ twice: true });
let n = 0; const ok = (c, m) => { n++; if (!c) { console.log('  ✗ ' + m); process.exitCode = 1; } };
const call = async (fn, args) => (await db.query(`select public.${fn}(${args.map((_, i) => '$' + (i + 1)).join(',')}) as r`, args)).rows[0].r;
const err = async (fn, args) => { try { await call(fn, args); return null; } catch (e) { return e.message; } };
let seed = 4242; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// ── 1. Regel-Parität ─────────────────────────────────────────────────────
{
  const states = [], evs = [];
  for (let k = 0; k < 600; k++) {
    const balls = Array(16).fill(null).map((_, i) => (rand() < 0.35 && i ? null : [40 + i * 50, 250]));
    balls[0] = [100, 100];
    const gRoll = rand(), groups = gRoll < 0.4 ? [null, null] : gRoll < 0.7 ? ['solids', 'stripes'] : ['stripes', 'solids'];
    if (rand() < 0.25) for (let i = 1; i < 16; i++) if (i !== 8 && E.groupOf(i) === groups[0]) balls[i] = null;   // auf der Acht
    const S = { phase: 'playing', balls, turn: rand() < 0.5 ? 0 : 1, groups, ballInHand: false, isBreak: rand() < 0.15, shotNo: 5 };
    if (rand() < 0.4) S.opts = { guide: rand() < 0.5, firstHit: rand() < 0.3 };   // auch mit abgeschalteter Regel
    const onTable = balls.map((b, i) => (b && i ? i : -1)).filter(i => i > 0);
    const pocketed = onTable.filter(() => rand() < 0.15).sort(() => rand() - 0.5);
    if (rand() < 0.15) pocketed.splice(Math.floor(rand() * (pocketed.length + 1)), 0, 0);
    if (rand() < 0.15 && balls[8] && !pocketed.includes(8)) pocketed.push(8);
    let first = rand() < 0.1 || !onTable.length ? null : onTable[Math.floor(rand() * onTable.length)];
    if (groups[0] && balls[8] && rand() < 0.3) { first = 8; if (rand() < 0.5 && !pocketed.includes(8)) pocketed.push(8); }
    states.push(S); evs.push({ first, rail: rand() < 0.7, pocketed });
  }
  const rows = (await db.query(`select private.billiard_rules(s, e) r from jsonb_array_elements($1::jsonb) with ordinality a(s, o)
                                 join jsonb_array_elements($2::jsonb) with ordinality b(e, o2) on o = o2 order by o`,
                               [JSON.stringify(states), JSON.stringify(evs)])).rows;
  let bad = 0;
  rows.forEach(({ r }, i) => { const js = JSON.parse(JSON.stringify(E.evaluate(states[i], evs[i]))); try { assert.deepEqual(r, js); } catch (e) { if (bad++ < 3) console.log('Abweichung', JSON.stringify(states[i]), JSON.stringify(evs[i]), '\nSQL', JSON.stringify(r), '\nJS ', JSON.stringify(js)); } });
  ok(bad === 0, `Regeln SQL = JS (${bad} Abweichungen)`);
  const codes = new Set(rows.map(x => x.r.last.code));
  ok(['scratch', 'no_hit', 'wrong_first', 'no_rail', 'pot', 'opp_pot', 'no_pot', 'eight_win', 'eight_early', 'eight_foul', 'break_pot'].every(c => codes.has(c)), 'alle Regelfälle kommen vor: ' + [...codes].join(','));
  console.log(`✓ Regel-Parität: ${rows.length} Zufallsstände, SQL = engine.js`);
}

// ── 2. Räume ─────────────────────────────────────────────────────────────
const A = await call('billiard_create', ['anna', 'ABCD']);
ok(/^[A-Z2-9]{6}$/.test(A.code) && A.seat === 0 && A.token && A.state.phase === 'lobby', 'Raum erstellen');
ok((await err('billiard_create', ['anna', 'XXXX'])).includes('wrong code'), 'falscher Kontocode abgelehnt');
ok((await err('billiard_join', ['ZZZZZZ', 'ben', 'BBBB'])).includes('Kein Raum'), 'unbekannter Code');
ok((await err('billiard_start', [A.room_id, A.token])).includes('Mitspieler'), 'Start erst zu zweit');
const B = await call('billiard_join', [A.code.toLowerCase(), 'ben', 'BBBB']);
ok(B.seat === 1 && B.room_id === A.room_id && B.members.length === 2, 'Beitreten (Code ohne Großschreibung)');
ok((await err('billiard_join', [A.code, 'cara', 'CCCC'])).includes('voll'), 'dritter Spieler: Raum voll');
const B2 = await call('billiard_join', [A.code, 'ben', 'BBBB']);
ok(B2.token === B.token && B2.seat === 1, 'Rückkehr mit demselben Konto: gleicher Platz und Zugang');
ok((await err('billiard_sync', [A.room_id, '00000000-0000-0000-0000-000000000000'])).includes('Kein Zugriff'), 'fremdes Token ohne Zugriff');
const priv = await db.query(`select has_table_privilege('anon', 'public.billiard_members', 'select') m, has_column_privilege('anon', 'public.billiard_rooms', 'state', 'select') s`);
ok(!priv.rows[0].m && priv.rows[0].s, 'Mitglieder (Tokens) nicht direkt lesbar, Raumstand schon');
ok((await err('billiard_start', [A.room_id, B.token])).includes('erstellt'), 'nur der Gastgeber startet');
ok(A.state.opts.guide === true && A.state.opts.firstHit === true, 'Einstellungen: Standard beide an');
ok((await err('billiard_configure', [A.room_id, B.token, JSON.stringify({ guide: false })])).includes('erstellt'), 'nur der Gastgeber ändert Einstellungen');
let cfg = await call('billiard_configure', [A.room_id, A.token, JSON.stringify({ guide: false, firstHit: false, hack: 1 })]);
ok(JSON.stringify(cfg.state.opts) === JSON.stringify({ guide: false, firstHit: false }), 'Einstellungen gespeichert, Fremdes verworfen');
cfg = await call('billiard_configure', [A.room_id, A.token, JSON.stringify({ guide: 'ja', firstHit: true })]);
ok(cfg.state.opts.guide === true && cfg.state.opts.firstHit === true, 'ungültige Werte → Standard');
await call('billiard_configure', [A.room_id, A.token, JSON.stringify({ guide: false, firstHit: true })]);
let v = await call('billiard_start', [A.room_id, A.token]);
ok(v.state.opts.guide === false && v.state.opts.firstHit === true, 'Partie übernimmt die Einstellungen');
ok((await err('billiard_configure', [A.room_id, A.token, '{}'])).includes('läuft'), 'während der Partie keine Änderung');
ok(v.state.phase === 'playing' && v.state.turn === 0 && v.state.ballInHand && v.state.isBreak && v.state.balls.filter(Boolean).length === 16, 'Partie startet mit Dreieck');
{
  const b = v.state.balls; let minD = 1e9;
  for (let i = 0; i < 16; i++) for (let j = i + 1; j < 16; j++) minD = Math.min(minD, Math.hypot(b[i][0] - b[j][0], b[i][1] - b[j][1]));
  ok(minD >= 30 && b[8][0] > 800 && b[8][0] < 805, 'Dreieck ohne Überlappung, Acht in der Mitte');
}
console.log('✓ Räume: erstellen, beitreten, voll, Rückkehr, Rechte, Start');

// ── 3. Stoß-Prüfungen ────────────────────────────────────────────────────
const tok = [A.token, B.token], rid = A.room_id;
const shoot = (seat, st, dx, dy, power, cx, cy) => call('billiard_shoot', [rid, tok[seat], st.shotNo, dx, dy, power, cx ?? null, cy ?? null]);
ok((await err('billiard_shoot', [rid, B.token, 0, 1, 0, 0.5, 200, 250])).includes('nicht am Zug'), 'nicht am Zug abgelehnt');
ok((await err('billiard_shoot', [rid, A.token, 3, 1, 0, 0.5, 200, 250])).includes('schon gespielt'), 'falsche Stoßnummer abgelehnt');
ok((await err('billiard_shoot', [rid, A.token, 0, 1, 1, 0.5, 200, 250])).includes('Stoßrichtung'), 'ungültige Richtung abgelehnt');
ok((await err('billiard_shoot', [rid, A.token, 0, 1, 0, 1.5, 200, 250])).includes('Stoßstärke'), 'zu starker Stoß abgelehnt');
ok((await err('billiard_shoot', [rid, A.token, 0, 1, 0, 0.5, 400, 250])).includes('nicht liegen'), 'Anstoß vor der Kopflinie abgelehnt');
v = await shoot(0, v.state, 1, 0, 1, 210, 250);
ok(v.state.pending && v.state.pending.no === 0 && v.state.balls[0][0] === 210 && !v.state.ballInHand, 'Stoß angenommen, Weiße platziert');
ok((await err('billiard_shoot', [rid, A.token, 0, 1, 0, 0.5, 200, 250])).includes('rollen'), 'kein zweiter Stoß, solange die Kugeln rollen');
// Plausibilität des Ergebnisses
const pre = v.state.balls, sim = E.simulate(pre, v.state.pending, { frames: false });
const settleErr = (balls, events) => err('billiard_settle', [rid, B.token, 0, JSON.stringify(balls), JSON.stringify(events)]);
ok((await settleErr(sim.balls.slice(0, 15), sim.events)).includes('Kugelliste'), 'Ergebnis: falsche Länge abgelehnt');
{ const b = sim.balls.slice(); const i = b.findIndex((p, k) => k && p); b[i] = null; ok((await settleErr(b, sim.events)).includes('ohne Tasche'), 'Ergebnis: Kugel verschwindet ohne Tasche'); }
{ const b = sim.balls.slice(); const i = b.findIndex((p, k) => k > 0 && p); const j = b.findIndex((p, k) => k > i && p); b[j] = [b[i][0] + 3, b[i][1]]; ok((await settleErr(b, sim.events)).includes('überlappen'), 'Ergebnis: Überlappung abgelehnt'); }
{ const b = sim.balls.slice(); b[3] = [1200, 30]; ok((await settleErr(b, sim.events)).includes('außerhalb'), 'Ergebnis: außerhalb des Tisches'); }
ok((await settleErr(sim.balls, { ...sim.events, first: 0 })).includes('erste Kugel'), 'Ergebnis: Weiße als erste Kugel abgelehnt');
ok((await settleErr(sim.balls, { ...sim.events, pocketed: [99] })).includes('versenkte'), 'Ergebnis: unbekannte Kugel abgelehnt');
ok((await err('billiard_settle', [rid, B.token, 1, JSON.stringify(sim.balls), JSON.stringify(sim.events)])).includes('anderen Stoß'), 'Ergebnis für falschen Stoß');
// gültig (vom Gegner gemeldet, z. B. weil der Schütze die Verbindung verlor)
const local = E.applyShot({ ...v.state, ballInHand: false }, sim);
v = await call('billiard_settle', [rid, B.token, 0, JSON.stringify(sim.balls), JSON.stringify(sim.events)]);
ok(v.state.shotNo === 1 && v.state.pending === null && v.state.lastShot.no === 0 && v.state.lastShot.before[0][0] === 210, 'Ergebnis angenommen, Stoß abgeschlossen');
ok(v.state.turn === local.turn && JSON.stringify(v.state.groups) === JSON.stringify(local.groups) && v.state.ballInHand === local.ballInHand, 'Server-Regeln = lokale Regeln');
ok(JSON.stringify(v.state.balls) === JSON.stringify(sim.balls), 'Kugellage exakt übernommen (Zahlen unverändert)');
const again = await call('billiard_settle', [rid, A.token, 0, JSON.stringify(sim.balls), JSON.stringify(sim.events)]);
ok(again.state.shotNo === 1 && again.version === v.version, 'zweite Meldung desselben Stoßes ändert nichts');
console.log('✓ Stöße: Zug, Stoßnummer, Richtung, Stärke, Kopflinie, nur ein Stoß, Ergebnis-Prüfung, idempotent');

// ── 4. Komplette Partie (einfacher Bot, Schütze meldet) ──────────────────
function botShot(S) {
  const me = S.turn, g = S.groups[me], onEight = g && E.remaining(S.balls, g) === 0;
  let cue = S.balls[0];
  if (S.ballInHand) {
    const tries = S.isBreak ? [[200, 250]] : [[100 + rand() * 800, 40 + rand() * 420]];
    cue = E.freeSpot(S.balls, tries[0][0], tries[0][1], S.isBreak);
  }
  const legal = S.balls.map((b, i) => (b && i && (onEight ? i === 8 : g ? E.groupOf(i) === g : i !== 8) ? i : -1)).filter(i => i > 0);
  const t = S.balls[legal.length ? legal[Math.floor(rand() * legal.length)] : 8] || S.balls.find((b, i) => b && i);
  let dx = t[0] - cue[0] + (rand() - 0.5) * 4, dy = t[1] - cue[1] + (rand() - 0.5) * 4; const l = Math.sqrt(dx * dx + dy * dy);
  return { dx: dx / l, dy: dy / l, power: S.isBreak ? 1 : 0.25 + rand() * 0.6, cx: cue[0], cy: cue[1] };
}
const endings = [];
let shots = 0, fouls = 0, groupsSet = 0;
for (let game = 0; game < 5; game++) {
  if (game) { await call('billiard_rematch', [rid, A.token]); v = await call('billiard_rematch', [rid, B.token]); }
  let k = 0;
  while (v.state.phase === 'playing' && k < 500) {
    const S = v.state, s = botShot(S), seat = S.turn;
    v = await shoot(seat, S, s.dx, s.dy, s.power, s.cx, s.cy);
    const r = E.simulate(v.state.balls, v.state.pending, { frames: false });
    const expect = E.applyShot({ ...v.state, pending: null }, r);
    v = await call('billiard_settle', [rid, tok[seat], v.state.shotNo, JSON.stringify(r.balls), JSON.stringify(r.events)]);
    assert.equal(v.state.turn, expect.turn, 'Zug weicht ab'); assert.deepEqual(v.state.groups, expect.groups); assert.equal(v.state.winner, expect.winner);
    if (v.state.last.foul) fouls++;
    if (v.state.last.groupSet) groupsSet++;
    k++;
  }
  shots += k;
  ok(v.state.phase === 'over' && (v.state.winner === 0 || v.state.winner === 1), `Partie ${game + 1} endet mit der Acht (${k} Stöße)`);
  endings.push(`${v.state.last.code} nach ${k}`);
}
ok(groupsSet > 0 && fouls > 0, 'Gruppen vergeben und Fouls kommen vor');
console.log(`✓ 5 komplette Partien per Revanche: ${shots} Stöße, ${fouls} Fouls, Enden: ${endings.join(', ')}`);

// ── 5. Revanche, Aufgeben, Verlassen ─────────────────────────────────────
ok((await err('billiard_shoot', [rid, tok[v.state.turn], v.state.shotNo, 1, 0, 0.5, null, null])).includes('läuft'), 'nach dem Ende kein Stoß mehr');
const breaker = v.state.breaker, round = v.state.round;
v = await call('billiard_rematch', [rid, A.token]);
ok(v.state.phase === 'over' && v.state.rematch[0] === true && v.state.rematch[1] === false, 'Revanche: erste Zustimmung');
v = await call('billiard_rematch', [rid, B.token]);
ok(v.state.phase === 'playing' && v.state.round === round + 1 && v.state.breaker === 1 - breaker && v.state.turn === v.state.breaker, 'Revanche: neue Partie, der andere stößt an');
ok(v.state.opts.guide === false, 'Revanche behält die Einstellungen');
await call('billiard_leave', [rid, B.token]);
v = await call('billiard_sync', [rid, A.token]);
ok(v.state.phase === 'over' && v.state.winner === 0 && v.state.last.code === 'left' && v.members.length === 1, 'Verlassen während der Partie = Aufgeben');
ok((await err('billiard_rematch', [rid, A.token])).includes('verlassen'), 'keine Revanche ohne Mitspieler');
const C = await call('billiard_join', [A.code, 'cara', 'CCCC']);
ok(C.seat === 1, 'freier Platz kann neu besetzt werden');
await call('billiard_leave', [rid, A.token]); await call('billiard_leave', [rid, C.token]);
ok((await db.query('select count(*)::int c from public.billiard_rooms where id = $1', [rid])).rows[0].c === 0, 'leerer Raum wird gelöscht');
// Lobby: Gastgeber geht → Gast wird Gastgeber
{
  const L = await call('billiard_create', ['anna', 'ABCD']); const G = await call('billiard_join', [L.code, 'ben', 'BBBB']);
  await call('billiard_leave', [L.room_id, L.token]);
  const s = await call('billiard_sync', [L.room_id, G.token]);
  ok(s.seat === 0 && s.members.length === 1 && s.state.phase === 'lobby', 'Lobby: Gast rückt auf Platz 1');
}
console.log('✓ Revanche, Aufgeben, neuer Mitspieler, Aufräumen, Gastgeberwechsel');
console.log(process.exitCode ? 'Billard-SQL: FEHLER' : `Billard-SQL: ${n} Prüfungen bestanden.`);
