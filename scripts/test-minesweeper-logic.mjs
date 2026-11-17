// Minesweeper: Spielregeln aus games/minesweeper/logic.js (ohne Browser).
// Prüft Minengenerierung, Zahlen, sicheres erstes Feld, Flood-Fill, Flaggen, Chording, Sieg/Niederlage, Zeitformat.
// Aufruf: node scripts/test-minesweeper-logic.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const L = require('../games/minesweeper/logic.js');
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };

// ── Schwierigkeiten ───────────────────────────────────────────────────────────
assert.deepEqual([L.DIFFS.beginner.w, L.DIFFS.beginner.h, L.DIFFS.beginner.m], [9, 9, 10]);
assert.deepEqual([L.DIFFS.intermediate.w, L.DIFFS.intermediate.h, L.DIFFS.intermediate.m], [16, 16, 40]);
assert.deepEqual([L.DIFFS.expert.w, L.DIFFS.expert.h, L.DIFFS.expert.m], [30, 16, 99]);
checks += 3;

// ── Eigene Größe ──────────────────────────────────────────────────────────────
{ const c = L.custom(2, 999, 5000); ok(c.w === 5 && c.h * c.w <= 2000 && c.m === c.w * c.h - 1, 'custom klemmt Größe und Minen'); }
{ const c = L.custom(50, 50, 10); ok(c.w * c.h <= 2000, 'höchstens 2.000 Felder'); }
{ const c = L.custom('x', 10, 0); ok(c.w >= 5 && c.m === 1, 'ungültige Eingaben → Standard/Minimum'); }

// ── Generierung ───────────────────────────────────────────────────────────────
const brute = (w, h, mines, i) => L.nbrs(w, h, i).reduce((s, q) => s + mines[q], 0);
for (const d of Object.values(L.DIFFS)) {
  for (let seed = 1; seed <= 300; seed++) {
    const r = L.rng(seed * 7919), n = d.w * d.h, safe = Math.floor(r() * n);
    const mines = L.generate(d.w, d.h, d.m, safe, r);
    ok(mines.reduce((a, b) => a + b, 0) === d.m, `${d.id}: genau ${d.m} Minen`);
    ok(!mines[safe] && L.nbrs(d.w, d.h, safe).every(q => !mines[q]), `${d.id}: Startfeld + Nachbarn minenfrei`);
    if (seed <= 20) {
      const cnt = L.counts(d.w, d.h, mines);
      for (let i = 0; i < n; i++) assert.equal(cnt[i], brute(d.w, d.h, mines, i), 'Zahl = Nachbarminen');
      checks++;
    }
  }
}
// Sehr dicht: nur das Startfeld bleibt frei
{ const mines = L.generate(5, 5, 24, 12, L.rng(3)); ok(!mines[12] && mines.reduce((a, b) => a + b, 0) === 24, 'dichtes Feld: nur Startfeld frei'); }
// Deterministisch mit gleichem Seed
{ const a = L.generate(16, 16, 40, 5, L.rng(42)), b = L.generate(16, 16, 40, 5, L.rng(42)); ok(a.join() === b.join(), 'gleicher Seed → gleiches Feld'); }

// ── Flood-Fill (unabhängige Referenz) ─────────────────────────────────────────
function refFlood(w, h, mines, cnt, start, flags) {
  const seen = new Set(), out = new Set(), stack = [start];
  while (stack.length) {
    const q = stack.pop();
    if (seen.has(q)) continue;
    seen.add(q); out.add(q);
    if (cnt[q] === 0) for (const p of L.nbrs(w, h, q)) if (!mines[p] && !flags.has(p)) stack.push(p);
  }
  return out;
}
for (let seed = 1; seed <= 200; seed++) {
  const d = [L.DIFFS.beginner, L.DIFFS.intermediate, L.DIFFS.expert][seed % 3];
  const r = L.rng(seed), n = d.w * d.h;
  const mines = L.generate(d.w, d.h, d.m, null, r), cnt = L.counts(d.w, d.h, mines);
  const safeCells = [...Array(n).keys()].filter(i => !mines[i]);
  const start = safeCells[Math.floor(r() * safeCells.length)];
  const flags = new Set(safeCells.filter(() => r() < 0.03));
  flags.delete(start);
  const res = L.apply(d.w, d.h, mines, new Uint8Array(n), 'reveal', start, [...flags], cnt);
  const exp = refFlood(d.w, d.h, mines, cnt, start, flags);
  assert.equal(res.hit, null);
  assert.deepEqual(new Set(res.cells.map(c => c[0])), exp, 'Flood-Fill öffnet genau den zusammenhängenden Bereich');
  ok(res.cells.every(([i, v]) => v === cnt[i] && !flags.has(i)), 'Zahlen korrekt, Flaggen bleiben zu');
  ok(res.revealed === exp.size, 'Zählung stimmt');
}

// ── Mine, Flaggen, Chording ───────────────────────────────────────────────────
{
  // 3×3, Mine unten rechts
  const mines = Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0, 1]);
  let r = L.apply(3, 3, mines, new Uint8Array(9), 'reveal', 0, []);
  ok(r.revealed === 8 && r.hit === null, '0-Feld öffnet alles außer der Mine');
  r = L.apply(3, 3, mines, new Uint8Array(9), 'reveal', 8, []);
  ok(r.hit === 8 && r.cells.length === 0, 'Mine getroffen');
  r = L.apply(3, 3, mines, new Uint8Array(9), 'reveal', 8, [8]);
  ok(r.hit === null && !r.changed, 'geflaggtes Feld lässt sich nicht aufdecken');
  // Chording: Feld 4 zeigt 1; richtige Flagge auf 8 → Rest öffnet
  const rev = Uint8Array.from([0, 0, 0, 0, 1, 0, 0, 0, 0]);
  r = L.apply(3, 3, mines, rev, 'chord', 4, [8]);
  ok(r.hit === null && r.revealed === 8, 'Chording mit richtiger Flagge öffnet alle Nachbarn');
  r = L.apply(3, 3, mines, rev, 'chord', 4, []);
  ok(!r.changed, 'Chording ohne passende Flaggenzahl macht nichts');
  r = L.apply(3, 3, mines, rev, 'chord', 4, [0, 8]);
  ok(!r.changed, 'Chording mit zu vielen Flaggen macht nichts');
  r = L.apply(3, 3, mines, rev, 'chord', 4, [0]);
  ok(r.hit === 8, 'Chording mit falscher Flagge trifft die Mine');
  r = L.apply(3, 3, mines, new Uint8Array(9), 'chord', 4, [8]);
  ok(!r.changed, 'Chording auf verdecktem Feld macht nichts');
  assert.throws(() => L.apply(3, 3, mines, rev, 'reveal', 9, []), /Ungültiges Feld/); checks++;
  assert.throws(() => L.apply(3, 3, mines, rev, 'boom', 1, []), /Unbekannte Aktion/); checks++;
}

// ── LocalRun: erstes Feld sicher, Sieg, Niederlage, Flaggen gewinnen nicht ────
for (const d of Object.values(L.DIFFS)) {
  for (let seed = 1; seed <= 150; seed++) {
    const r = L.rng(seed + 99), n = d.w * d.h, first = Math.floor(r() * n);
    const run = new L.LocalRun({ w: d.w, h: d.h, m: d.m, seed });
    const res = run.act('reveal', first, []);
    ok(res.status !== 'lost' && res.cells.length >= 1 && res.cells[0][1] === 0, `${d.id}: erster Klick sicher und eine 0`);
  }
}
{
  const d = L.DIFFS.intermediate, run = new L.LocalRun({ w: d.w, h: d.h, m: d.m, seed: 7 });
  run.act('reveal', 0, []);
  // Alle Minen flaggen gewinnt nicht
  const mineList = L.mineList(run.mines);
  let res = run.act('reveal', mineList.length ? (mineList[0] + 1) % (d.w * d.h) : 1, mineList);
  ok(res.status === 'playing' || res.status === 'won', 'Flaggen allein beenden die Runde nicht');
  // Alle sicheren Felder aufdecken → gewonnen
  for (let i = 0; i < d.w * d.h && run.status === 'playing'; i++) if (!run.mines[i] && !run.rev[i]) res = run.act('reveal', i, []);
  ok(res.status === 'won' && res.revealed === d.w * d.h - d.m && res.mines.length === d.m, 'alle sicheren Felder offen = Sieg (mit Minenliste)');
  ok(run.act('reveal', 0, []).cells.length === 0, 'nach Spielende keine Züge mehr');
}
{
  const run = new L.LocalRun({ w: 9, h: 9, m: 10, seed: 3 });
  run.act('reveal', 40, []);
  const m = L.mineList(run.mines)[0];
  const res = run.act('reveal', m, []);
  ok(res.status === 'lost' && res.hit === m && res.mines.length === 10, 'Mine = verloren, Minen werden gezeigt');
  ok(run.act('chord', 40, []).status === 'lost', 'verloren bleibt verloren');
}
{
  // Chording über LocalRun bis zum Sieg (Löser mit Flaggen + Chording)
  const d = L.DIFFS.beginner, run = new L.LocalRun({ w: d.w, h: d.h, m: d.m, seed: 1234 });
  run.act('reveal', 40, []);
  const flags = L.mineList(run.mines);
  for (let k = 0; k < 200 && run.status === 'playing'; k++) {
    let moved = false;
    for (let i = 0; i < 81 && run.status === 'playing'; i++) {
      if (run.rev[i] && run.cnt[i] > 0 && L.nbrs(9, 9, i).some(q => !run.rev[q] && !run.mines[q])) { run.act('chord', i, flags); moved = true; }
    }
    if (!moved) { const i = [...Array(81).keys()].find(q => !run.rev[q] && !run.mines[q]); if (i == null) break; run.act('reveal', i, flags); }
  }
  ok(run.status === 'won', 'Lösen per Chording mit korrekten Flaggen');
}

// ── Zeitformat ────────────────────────────────────────────────────────────────
assert.equal(L.formatMs(0), '0,00');
assert.equal(L.formatMs(12345), '12,34');
assert.equal(L.formatMs(62345), '1:02,34');
assert.equal(L.formatMs(3723000), '1:02:03');
checks += 4;

console.log(`Minesweeper-Logik: ${checks} Prüfungen bestanden.`);
