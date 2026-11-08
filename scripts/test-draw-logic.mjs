// Unit-Tests für games/draw/logic.js (läuft ohne Netz/Browser) + Prüfung der Wortliste.
// Aufruf: node scripts/test-draw-logic.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const L = require('../games/draw/logic.js');

// ── Punkteformel ─────────────────────────────────────────────────────
assert.equal(L.guessPoints(80, 80, 1), 500, 'sofort erraten, Platz 1 = 500');
assert.equal(L.guessPoints(0, 80, 1), 100, 'in letzter Sekunde = 100');
assert.equal(L.guessPoints(40, 80, 1), 300, 'halbe Zeit = 300');
assert.equal(L.guessPoints(80, 80, 2), 470, 'Platz 2: × 0,94');
assert.equal(L.guessPoints(40, 80, 3), 264, 'Platz 3, halbe Zeit: 300 × 0,88');
assert.equal(L.guessPoints(80, 80, 8), 290, 'Platz 8: × 0,58');
assert.equal(L.guessPoints(80, 80, 9), 275, 'Platz 9: 1 − 0,48 = 0,52 → Untergrenze 0,55');
assert.equal(L.guessPoints(80, 80, 20), 275, 'Untergrenze 0,55 bleibt');
assert.equal(L.guessPoints(-5, 60, 1), 100, 'negative Restzeit wird auf 0 begrenzt');
assert.equal(L.guessPoints(99, 60, 1), 500, 'Restzeit > Gesamtzeit wird begrenzt');
for (let p = 1; p < 12; p++) assert.ok(L.guessPoints(30, 60, p) >= L.guessPoints(30, 60, p + 1), 'Platz ' + p + ' bekommt nicht weniger als Platz ' + (p + 1));
for (let t = 0; t < 60; t++) assert.ok(L.guessPoints(t + 1, 60, 1) >= L.guessPoints(t, 60, 1), 'mehr Restzeit gibt nicht weniger Punkte');
assert.equal(L.drawerPoints(3, true), 250, 'Zeichner: 3 × 50 + 100');
assert.equal(L.drawerPoints(2, false), 100, 'Zeichner ohne Bonus');
assert.equal(L.drawerPoints(0, true), 0, 'niemand errät → 0');
console.log('✓ Punkteformel (Zeit, Reihenfolge, Grenzen, Zeichnerpunkte)');

// ── Antworten vergleichen ────────────────────────────────────────────
assert.equal(L.norm('  Eisbär '), 'eisbaer'); assert.equal(L.norm('EISBAER'), 'eisbaer'); assert.equal(L.norm('Eis-Bär'), 'eisbaer');
assert.equal(L.norm('Straße'), 'strasse'); assert.equal(L.norm('Crêpe'), 'crepe'); assert.equal(L.norm('Déjà-vu'), 'dejavu');
assert.equal(L.judge('elefant', 'Elefant'), 'correct');
assert.equal(L.judge('  ELEFANT ', 'Elefant'), 'correct');
assert.equal(L.judge('Dickhäuter', 'Elefant', ['Dickhäuter']), 'correct', 'Synonym');
assert.equal(L.judge('Elefnat', 'Elefant'), 'close', 'Buchstabendreher');
assert.equal(L.judge('Elefan', 'Elefant'), 'close', 'ein Buchstabe fehlt');
assert.equal(L.judge('Elefantenbaby', 'Elefant'), 'close', 'enthält das Wort');
assert.equal(L.judge('Giraffe', 'Elefant'), 'wrong');
assert.equal(L.judge('Eis', 'Ei'), 'wrong', 'kurze Wörter: keine Toleranz');
assert.equal(L.judge('Sonnenblme', 'Sonnenblume'), 'close');
assert.equal(L.judge('Sonnenbleme', 'Sonnenblume'), 'close');
assert.equal(L.levenshtein('abcd', 'abdc'), 1, 'Damerau: Dreher = 1');
assert.equal(L.levenshtein('kitten', 'sitting'), 3);
console.log('✓ Normalisierung, Synonyme, „Fast richtig“');

// ── Zeichen-Ops: Rückgängig/Wiederherstellen/Leeren, Reconnect-Rekonstruktion ──
const s1 = { k: 's', i: 1, g: 0, c: '#000000', w: 10, p: [0, 0, 10, 10] };
const s1b = { k: 's', i: 1, g: 1, c: '#000000', w: 10, p: [10, 10, 20, 5] };
const s2 = { k: 's', i: 2, g: 0, c: '#ff0000', w: 4, p: [5, 5] };
const f3 = { k: 'f', i: 3, x: 500, y: 300, c: '#00ff00' };
let m = L.replay([s1, s1b, s2]);
assert.equal(m.actions.length, 2, 'Segmente gleicher ID bilden eine Aktion');
assert.equal(m.actions[0].segs.length, 2);
m = L.replay([s1, s1b, s2, { k: 'u' }]);
assert.equal(m.actions.length, 1); assert.equal(m.redo.length, 1, 'Rückgängig nimmt ganze Aktion');
m = L.replay([s1, s2, { k: 'u' }, { k: 'u' }, { k: 'r' }]);
assert.deepEqual(m.actions.map(a => a.id), [1], 'Wiederherstellen in richtiger Reihenfolge');
m = L.replay([s1, { k: 'u' }, s2, { k: 'r' }]);
assert.deepEqual(m.actions.map(a => a.id), [2], 'neue Aktion leert Wiederherstellen-Stapel');
m = L.replay([s1, s2, { k: 'c', i: 3 }, f3]);
assert.deepEqual(L.visibleActions(m).map(a => a.t), ['f'], 'nach „Leeren“ nur Neues sichtbar');
m = L.replay([s1, { k: 'c', i: 2 }, { k: 'u' }]);
assert.deepEqual(L.visibleActions(m).map(a => a.id), [1], 'Leeren ist rückgängig machbar');
m = L.replay([{ k: 'u' }, { k: 'r' }, { k: 'x' }, null, s1]);
assert.equal(m.actions.length, 1, 'ungültige/leere Ops werden ignoriert');
m = L.replay([{ k: 's', i: 5, g: 0, c: 'javascript:alert(1)', w: 9999, p: [1e9, -1e9, 'a', 3] }]);
assert.equal(m.actions[0].c, '#000000', 'Farbe wird bereinigt'); assert.equal(m.actions[0].w, 80, 'Breite begrenzt');
assert.ok(m.actions[0].segs[0].every(v => Number.isFinite(v) && v <= L.W + 50 && v >= -50), 'Koordinaten begrenzt');
assert.equal(L.replay([s1, s2, f3]).maxId, 3, 'maxId für neue IDs nach Reconnect');
// Reconnect: gleiche Ops in gleicher Reihenfolge → identisches Modell
const ops = [s1, s1b, s2, { k: 'u' }, f3, { k: 'c', i: 4 }, { k: 'u' }, { k: 'r' }];
assert.deepEqual(JSON.stringify(L.replay(ops)), JSON.stringify(L.replay(JSON.parse(JSON.stringify(ops)))), 'deterministische Rekonstruktion');
const inc = L.newModel(); ops.forEach(o => L.applyOp(inc, o));
assert.deepEqual(JSON.stringify(inc), JSON.stringify(L.replay(ops)), 'inkrementell = komplett neu aufgebaut');
console.log('✓ Zeichen-Ops: Undo/Redo/Leeren, Bereinigung, deterministische Rekonstruktion');

// ── Anzeige/Statistik ────────────────────────────────────────────────
assert.equal(L.letterCount('___ _-__'), 6);
assert.deepEqual(L.maskParts('a_ ').map(p => [p.hidden, p.gap]), [[false, false], [true, false], [false, true]]);
assert.deepEqual(L.summary({ guessed: 2, guessMs: 30500, drew: 1, hits: 3, possible: 4 }), { guessed: 2, avgGuessSec: 15.3, drew: 1, drawRate: 75 });
assert.deepEqual(L.summary(null), { guessed: 0, avgGuessSec: null, drew: 0, drawRate: null });
assert.ok(L.COLORS.length >= 20 && new Set(L.COLORS).size === L.COLORS.length, 'mindestens 20 verschiedene Farben');
console.log('✓ Maske, Statistik, Farbpalette');

// ── Wortliste ────────────────────────────────────────────────────────
const r = spawnSync(process.execPath, [new URL('./build-draw-words.mjs', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), '--check'], { encoding: 'utf8' });
if (r.status !== 0) throw new Error(r.stderr || r.stdout);
console.log(r.stdout.trim());
