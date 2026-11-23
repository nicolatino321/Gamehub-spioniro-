// Minesweeper: Regeln der privaten Räume (games/minesweeper/match.js) – Kartenfolge, Punktevergabe, Ergebnis.
//   node scripts/test-minesweeper-match.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const L = require('../games/minesweeper/logic.js');
const M = require('../games/minesweeper/match.js');

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; console.log('  ✓ ' + m); };
const eq = (a, b, m) => { assert.deepEqual(a, b, m + ' (' + JSON.stringify(a) + ' ≠ ' + JSON.stringify(b) + ')'); checks++; console.log('  ✓ ' + m); };

const mineCells = card => L.mineList(card.mines);
const safeHidden = run => { const out = []; for (let i = 0; i < run.n; i++) if (!run.rev[i] && !run.c.mines[i]) out.push(i); return out; };
const mv = (run, a, c, extra) => run.move(Object.assign({ card: run.card, a, c }, extra || {}));
const newRun = (goal, diff = 'beginner', seed = 4242) => new M.Run({ seed, diff, goal });

console.log('Kartenfolge');
{
  const a = M.makeCard(777, 'beginner', 0), b = M.makeCard(777, 'beginner', 0), c = M.makeCard(777, 'beginner', 1), d = M.makeCard(778, 'beginner', 0), e = M.makeCard(777, 'intermediate', 0);
  eq(Array.from(a.mines), Array.from(b.mines), 'gleicher Seed + Schwierigkeit + Nummer → gleiche Minenverteilung');
  ok(JSON.stringify(Array.from(a.mines)) !== JSON.stringify(Array.from(c.mines)), 'Karte 2 hat eine andere Verteilung als Karte 1');
  ok(JSON.stringify(Array.from(a.mines)) !== JSON.stringify(Array.from(d.mines)), 'anderer Match-Seed → andere Karte');
  ok(e.w === 16 && e.m === 40, 'Schwierigkeit bestimmt Größe und Minenzahl');
  ok(a.m === 10 && mineCells(a).length === 10, 'Anfänger: 10 Minen');
  ok(!a.mines[a.start] && a.open.length > 1 && a.open.every(([i]) => !a.mines[i]), 'Startbereich ist sicher und wird automatisch aufgedeckt');
  const r1 = newRun('time', 'beginner', 99), r2 = newRun('time', 'beginner', 99);
  // zwei Spieler mit ganz unterschiedlichem Tempo sehen dieselbe Folge
  for (let k = 0; k < 3; k++) { mineCells(r1.c).forEach(i => mv(r1, 'flag', i)); }
  mineCells(r2.c).slice(0, 4).forEach(i => mv(r2, 'flag', i));
  mineCells(r2.c).slice(4).forEach(i => mv(r2, 'flag', i));
  eq([r1.card, r2.card], [3, 1], 'Tempo unterschiedlich: Spieler 1 auf Karte 4, Spieler 2 auf Karte 2');
  eq(Array.from(r1.c.mines), Array.from(M.makeCard(99, 'beginner', 3).mines), 'Karte 4 ist für alle gleich (Spieler 1)');
  const r3 = newRun('time', 'beginner', 99); for (let k = 0; k < 3; k++) mineCells(r3.c).forEach(i => mv(r3, 'flag', i));
  eq(Array.from(r3.c.mines), Array.from(r1.c.mines), 'Karte 4 ist für alle gleich (Spieler 3)');
}

console.log('Minen auf Zeit – Punkte');
{
  const r = newRun('time');
  const mines = mineCells(r.c);
  ok(mv(r, 'flag', mines[0]).ev === 'confirm' && r.pts === 1, 'korrekt markierte Mine zählt einen Punkt');
  mv(r, 'flag', mines[1]); mv(r, 'flag', mines[2]);
  eq([r.pts, r.total], [3, 0], 'mehrere Markierungen: 3 Punkte auf der Karte, Gesamtstand noch 0');
  ok(mv(r, 'flag', mines[1]).ev === 'noop' && r.pts === 3, 'dieselbe Mine zweimal markieren zählt nicht doppelt');
  const safe = safeHidden(r)[0];
  const e = mv(r, 'flag', safe);
  ok(e.ev === 'error' && e.kind === 'flag' && e.lost === 3, 'Markierung auf sicherem Feld ist ein Fehler');
  eq([r.card, r.pts, r.total, r.errors], [1, 0, 0, 1], 'Fehler: Punkte der Karte verfallen, nächste Karte, Gesamtstand 0');
  // Karte lösen
  const m1 = mineCells(r.c);
  m1.slice(0, -1).forEach(i => mv(r, 'flag', i));
  eq([r.pts, r.card], [9, 1], '9 von 10 Minen bestätigt');
  const s = mv(r, 'flag', m1[m1.length - 1]);
  ok(s.ev === 'solved' && s.gained === 10, 'letzte Mine löst die Karte');
  eq([r.card, r.total, r.pts, r.cards], [2, 10, 0, 1], 'gelöst: Punkte im Gesamtstand, nächste Karte');
  // Fehler nach schon gelöster Karte: gesicherte Punkte bleiben
  const m2 = mineCells(r.c);
  mv(r, 'flag', m2[0]); mv(r, 'flag', m2[1]);
  const hit = mv(r, 'reveal', m2[5]);
  ok(hit.ev === 'error' && hit.kind === 'mine', 'Aufdecken einer Mine ist ein Fehler');
  eq([r.total, r.pts, r.card], [10, 0, 3], 'Fehler nach gelöster Karte: bereits gesicherte 10 Punkte bleiben, Karten-Punkte weg');
  // Zeitablauf mitten auf einer Karte
  const m3 = mineCells(r.c);
  mv(r, 'flag', m3[0]); mv(r, 'flag', m3[1]); mv(r, 'flag', m3[2]);
  eq(r.finalScore(), 13, 'Zeitablauf mitten auf der Karte: laufende Karten-Punkte (3) zählen dazu → 13');
  // Zeitablauf direkt nach Fehler: Karte neu, 0 Punkte → nur Gesamtstand
  const r2 = newRun('time'); mineCells(r2.c).slice(0, 2).forEach(i => mv(r2, 'flag', i)); mv(r2, 'flag', safeHidden(r2)[0]);
  eq(r2.finalScore(), 0, 'Fehler und dann Zeitablauf: nichts verloren, nichts dazu');
  // veraltete Eingabe nach Kartenwechsel
  const r3 = newRun('time'); const old = r3.card; const ms = mineCells(r3.c); ms.forEach(i => mv(r3, 'flag', i));
  ok(r3.card === old + 1 && r3.total === 10, 'Karte 1 gelöst');
  const late = r3.move({ card: old, a: 'flag', c: ms[0] });
  ok(late.ok === false && late.ev === 'stale' && r3.pts === 0 && r3.total === 10, 'verspätete Eingabe für die alte Karte vergibt nichts und landet nicht auf der nächsten');
  const dup = r3.move({ card: old, a: 'reveal', c: 0 });
  ok(dup.ev === 'stale', 'doppelt gesendeter Zug der alten Karte wird ignoriert');
  // Markieren auf aufgedecktem Feld und Aufdecken einer markierten Mine ohne Wirkung
  const r4 = newRun('time'); const open0 = r4.c.open[0][0];
  ok(mv(r4, 'flag', open0).ev === 'noop' && r4.errors === 0, 'Markieren eines offenen Feldes ist wirkungslos');
  const mm = mineCells(r4.c)[0]; mv(r4, 'flag', mm);
  ok(mv(r4, 'reveal', mm).ev === 'noop' && r4.errors === 0, 'bestätigte Mine lässt sich nicht aufdecken');
  // Chording mit bestätigten Minen ist sicher
  const r5 = newRun('time'); const cells = [];
  for (let i = 0; i < r5.n; i++) if (r5.rev[i] && r5.c.cnt[i] > 0) { const nb = L.nbrs(r5.c.w, r5.c.h, i); if (nb.some(q => !r5.rev[q])) { cells.push(i); break; } }
  const ci = cells[0]; L.nbrs(r5.c.w, r5.c.h, ci).filter(q => r5.c.mines[q]).forEach(q => mv(r5, 'flag', q));
  const ch = mv(r5, 'chord', ci);
  ok(ch.ev === 'open' && r5.errors === 0, 'Chording um eine Zahl mit allen bestätigten Minen deckt sicher auf');
}

console.log('Kartenrennen');
{
  const r = newRun('race');
  eq([r.card, r.status], [0, 'playing'], 'Rennen startet auf einer Karte');
  ok(r.opened === r.c.open.length && r.opened > 1, 'gleicher sicherer Anfangsbereich bei allen');
  ok(mv(r, 'flag', mineCells(r.c)[0]).ev === 'noop' && r.pts === 0, 'Flaggen sind im Rennen nur lokale Merkhilfen – keine Punkte');
  const mine = mineCells(r.c)[0];
  const d = newRun('race'); const dd = mv(d, 'reveal', mine);
  ok(dd.ev === 'dead' && d.status === 'dead', 'Mine ausgelöst → ausgeschieden');
  ok(mv(d, 'reveal', safeHidden(d)[0]).ev === 'over', 'Ausgeschiedene können nichts mehr aufdecken');
  let last = null;
  for (let guard = 0; guard < 500 && r.status === 'playing'; guard++) { const s = safeHidden(r)[0]; if (s == null) break; last = mv(r, 'reveal', s); }
  ok(r.status === 'won' && last.ev === 'won', 'alle sicheren Felder offen → gewonnen');
  ok(mv(r, 'reveal', 0).ev === 'over', 'nach dem Sieg keine weiteren Züge');
  // Chording mit falscher Flagge löst Mine aus
  const c = newRun('race');
  let target = null, wrong = null;
  for (let i = 0; i < c.n && target == null; i++) if (c.rev[i] && c.c.cnt[i] > 0) {
    const nb = L.nbrs(c.c.w, c.c.h, i), hid = nb.filter(q => !c.rev[q]);
    const mn = hid.filter(q => c.c.mines[q]), sf = hid.filter(q => !c.c.mines[q]);
    if (mn.length && sf.length && mn.length === c.c.cnt[i]) { target = i; wrong = { fl: mn.slice(1).concat(sf[0]) }; }
  }
  if (target != null) { const cr = mv(c, 'chord', target, wrong); ok(cr.ev === 'dead', 'Chording mit falsch gesetzter Flagge trifft eine Mine'); }
}

console.log('Ergebnis');
{
  const mk = (goal, scores) => scores.map((s, i) => { const r = newRun(goal, 'beginner', 5); r.total = s; r.status = 'playing'; return { id: 'p' + i, name: 'S' + i, run: r }; });
  let res = M.results(mk('time', [30, 50, 10]), 'time');
  eq([res.winnerIds, res.tie, res.rows.map(r => r.score)], [['p1'], false, [50, 30, 10]], 'Minen auf Zeit: meiste Punkte gewinnt');
  eq(res.rows.map(r => r.rank), [1, 2, 3], 'Rangfolge 1-2-3');
  res = M.results(mk('time', [40, 40, 10]), 'time');
  eq([res.winnerIds, res.tie], [[], true], 'Gleichstand an der Spitze → Unentschieden');
  eq(res.rows.map(r => r.rank), [1, 1, 3], 'Gleichstand teilt den Rang');
  const many = mk('time', [30, 50]); many[0].run.cards = 9; many[1].run.cards = 2;
  eq(M.results(many, 'time').winnerIds, ['p1'], 'Anzahl abgeschlossener Karten entscheidet nicht');
  const live = mk('time', [20, 0]); live[1].run.pts = 25;       // laufende Karte zählt beim Zeitablauf
  eq(M.results(live, 'time').winnerIds, ['p1'], 'Punkte der laufenden Karte zählen im Endergebnis');
  const race = mk('race', [0, 0, 0]); race[0].run.status = 'dead'; race[2].run.status = 'won';
  res = M.results(race, 'race', { winnerId: 'p2' });
  eq([res.winnerIds, res.rows[0].id, res.rows[2].id], [['p2'], 'p2', 'p0'], 'Kartenrennen: Erster, der löst, gewinnt; Ausgeschiedene am Ende');
  res = M.results(mk('race', [0, 0]), 'race', { reason: 'Zeit abgelaufen' });
  eq([res.winnerIds, res.reason], [[], 'Zeit abgelaufen'], 'Zeit ohne gelöste Karte: kein Sieger');
}

console.log(`\n${checks} Prüfungen bestanden`);
