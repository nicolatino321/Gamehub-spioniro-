// Logik-Test „Bilder-Stille-Post“ (games/stille-post/logic.js) – ohne Netzwerk.
// Prüft für 3–20 Spieler die Zuordnung (Permutation je Schritt, jeder höchstens einmal je Geschichte,
// nie zweimal hintereinander), Schrittarten, Einstellungen (Spiegel von private.tel_settings) und Zeichnungsdaten.
// Aufruf: node scripts/test-stille-post-logic.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const L = require('../games/stille-post/logic.js');
const step = m => console.log('✓ ' + m);

// ── Zuordnung ────────────────────────────────────────────────────────
for (let n = 3; n <= 20; n++) {
  const order = Array.from({ length: n }, (_, i) => 'p' + i).sort(() => Math.random() - 0.5);
  for (const manual of [0, 2, 3, n - 1, n, 25]) {
    const plan = L.plan(order, manual), steps = L.stepsFor(n, manual);
    assert.equal(plan.length, Math.min(n, manual || n), `Schrittzahl n=${n} steps=${manual}`);
    plan.forEach((row, k) => {
      assert.equal(new Set(row).size, n, `Schritt ${k}: jeder genau eine Aufgabe (n=${n})`);
      row.forEach((p, story) => assert.equal(L.storyFor(order.indexOf(p), k, n), story, 'storyFor ist die Umkehrung von assignee'));
    });
    for (let story = 0; story < n; story++) {
      const chain = plan.map(row => row[story]);
      assert.equal(chain[0], order[story], 'Geschichte i beginnt bei order[i]');
      assert.equal(new Set(chain).size, chain.length, `n=${n}: niemand trägt doppelt zu Geschichte ${story} bei`);
      for (let k = 1; k < chain.length; k++) assert.notEqual(chain[k], chain[k - 1], 'zweimal hintereinander');
    }
    assert.ok(steps >= 2 && steps <= n);
  }
}
step('Zuordnung für 3–20 Spieler: Permutation je Schritt, jeder höchstens einmal je Geschichte, nie zweimal hintereinander');

assert.deepEqual([0, 1, 2, 3, 4].map(L.kind), ['write', 'draw', 'describe', 'draw', 'describe']);
assert.deepEqual([0, 1, 2, 3].map(L.entryKind), ['text', 'drawing', 'text', 'drawing']);
step('Schrittarten: Startsatz → Zeichnen → Beschreiben → …');

// ── Einstellungen (wie private.tel_settings) ─────────────────────────
assert.deepEqual(L.normalizeSettings({}), { textTime: 60, drawTime: 120, noTimer: false, steps: 0, voting: false, present: false });
assert.deepEqual(L.normalizeSettings({ textTime: 45, drawTime: 999, steps: 1, voting: true }), { textTime: 45, drawTime: 120, noTimer: false, steps: 2, voting: true, present: false });
assert.equal(L.normalizeSettings({ drawTime: 61 }, { drawTime: 180 }).drawTime, 180, 'ungültig → bisheriger Wert');
assert.equal(L.normalizeSettings({ steps: 99 }).steps, 20);
assert.equal(L.normalizeSettings({ noTimer: 'ja' }).noTimer, false, 'nur echte Booleans');
step('Einstellungen werden wie auf dem Server normalisiert');

// ── Texte ────────────────────────────────────────────────────────────
assert.equal(L.cleanText('  Ein   Hund\n frisst  '), 'Ein Hund frisst');
assert.equal(L.cleanText('x'.repeat(250)).length, 200);
step('Texte: Leerraum zusammengefasst, max. 200 Zeichen');

// ── Zeichnungen ──────────────────────────────────────────────────────
const evil = { ops: [{ k: 's', c: 'red;background:url(x)', w: 999, p: [1.4, 2.6, 'a', 5, 9e9, -9e9] }, { k: 'x' }, { k: 'f', x: -5, y: 9999, c: '#ABCDEF' }, null, { k: 'c' }, { k: 's', p: [] }] };
const clean = L.sanitize(evil);
assert.deepEqual(clean, [{ k: 's', c: '#000000', w: 80, p: [1, 3, 0, 5, 1040, -40] }, { k: 'f', x: 0, y: 624, c: '#abcdef' }, { k: 'c' }]);
assert.deepEqual(L.visibleOps(clean), [], 'nach „Leeren“ ist nichts sichtbar');
assert.ok(L.isBlank(clean));
// Große Zeichnung wird unter die Größengrenze gepackt
const big = { ops: Array.from({ length: 600 }, (_, i) => ({ k: 's', c: '#123456', w: 10, p: Array.from({ length: 1200 }, (_, j) => (j * 7 + i) % 800) })) };
const packed = L.pack(L.sanitize(big));
assert.ok(JSON.stringify(packed).length <= L.MAX_BYTES, 'gepackte Zeichnung zu groß: ' + JSON.stringify(packed).length);
assert.equal(packed.ops.length, 600, 'beim Packen gehen keine Striche verloren');
assert.ok(packed.ops.every(o => o.p.length >= 4 && o.p.length % 2 === 0));
step('Zeichnungen: fremde Daten bereinigt, große Zeichnungen verlustarm verkleinert');

// ── Anzeige ──────────────────────────────────────────────────────────
assert.equal(L.fmtTime(125000), '2:05'); assert.equal(L.fmtTime(9001), '10'); assert.equal(L.fmtTime(-5), '0');
assert.ok(L.canVote(['a', 'b', 'c'], 'a', 1)); assert.ok(!L.canVote(['a', 'b', 'c'], 'a', 0)); assert.ok(!L.canVote(['a', 'b', 'c'], 'x', 1));
step('Anzeige-Helfer');
console.log('\nAlle Logik-Tests bestanden.');
