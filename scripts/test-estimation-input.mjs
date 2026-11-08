// Reine Logik der Schätzfragen (ohne Browser/Backend): deutsche Zahleneingabe, Einheiten-Umrechnung,
// Dativ-Beschriftung und Taschenrechner. Aufruf: node scripts/test-estimation-input.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const EI = createRequire(import.meta.url)('../games/estimation/estimation-input.js');

// Eingabe: Tausenderpunkte automatisch, Komma als Dezimaltrenner, ein einziges Komma
assert.equal(EI.formatTyping('1234567').text, '1.234.567');
assert.equal(EI.formatTyping('1.234,5').text, '1.234,5');
assert.equal(EI.formatTyping(',5').text, '0,5');
assert.equal(EI.formatTyping('007').text, '7');
assert.equal(EI.formatTyping('12,3,4').text, '12,34');
assert.equal(EI.formatTyping('abc').text, '');
assert.equal(EI.formatTyping('1'.repeat(20)).tooBig, true);
assert.equal(EI.parseTyped('1.234,5'), 1234.5);
assert.equal(EI.parseTyped(''), null);
assert.equal(EI.parseTyped('0,'), 0);

// Einfügen: nur eindeutige Schreibweisen
assert.equal(EI.parsePasted('1.234,5'), '1234,5');
assert.equal(EI.parsePasted('1,234.5'), '1234,5');
assert.equal(EI.parsePasted('1.234'), '1234');          // Punkt + genau drei Ziffern = Tausendertrenner
assert.equal(EI.parsePasted('2.5'), '2,5');             // Punkt, keine Dreiergruppe = Dezimalpunkt
assert.equal(EI.parsePasted('1 234'), '1234');
assert.equal(EI.parsePasted('1,5.5.5'), null);
assert.equal(EI.parsePasted('zwölf'), null);

// Ausgabe
assert.equal(EI.formatNumber(1), '1');
assert.equal(EI.formatNumber(0.1 + 0.2), '0,3');
assert.equal(EI.formatNumber(1234567.891), '1.234.567,891');
assert.equal(EI.formatNumber(1e16), null);

// Einheiten: Basiswert = Eingabe × mul / div – 1.000 m sind 1 km, und zurück exakt
const m = { key: 'm', mul: 1, div: 1000 }, km = { key: 'km', label: 'Kilometer', mul: 1, div: 1 };
assert.equal(EI.convert(1000, m, km), 1);
assert.equal(EI.convert(1, km, m), 1000);
assert.equal(EI.toBase(1000, m), 1);
const min = { key: 'min', mul: 1, div: 1 }, s = { key: 's', mul: 1, div: 60 }, h = { key: 'h', mul: 60, div: 1 };
assert.equal(EI.convert(90, s, min), 1.5);
assert.equal(EI.convert(1.5, min, h), 0.025);
assert.equal(EI.fromBase(EI.toBase(7, s), s), 7);        // Hin- und Rückrechnung ohne Drift
assert.equal(EI.baseOption([m, km]).key, 'km');

// Beschriftung über dem Antwortfeld
assert.equal(EI.fieldLabel('Kilometer', km), 'Deine Schätzung in Kilometern');
assert.equal(EI.fieldLabel('Menschen', { label: 'Millionen Menschen' }), 'Deine Schätzung in Millionen Menschen');
assert.equal(EI.fieldLabel('Mal', { label: 'Mal' }), 'Wie oft?');
assert.equal(EI.dativ('Liter'), 'Litern'); assert.equal(EI.dativ('Tausend Bäume'), 'Tausend Bäumen');
assert.equal(EI.dativ('Euro'), 'Euro'); assert.equal(EI.dativ('Kilogramm'), 'Kilogramm'); assert.equal(EI.dativ('Gelbe Säcke'), 'Gelben Säcken');

// Taschenrechner
const ev = x => EI.evaluate(x);
assert.equal(ev('2+3×4').value, 14);
assert.equal(ev('(2+3)×4').value, 20);
assert.equal(ev('−5+3').value, -2);
assert.equal(ev('1,5×2').value, 3);
assert.equal(ev('0,1+0,2').value, 0.3);
assert.equal(ev('10÷4').value, 2.5);
assert.equal(ev('(2+3').value, 5);                       // fehlende Klammer wird ergänzt
assert.equal(ev('2(3+4)').value, 14);
assert.equal(ev('2×−3').value, -6);
assert.equal(ev('5÷0').error, 'Durch 0 kann man nicht teilen');
assert.equal(ev('3×').incomplete, true);
assert.equal(ev('').incomplete, true);
assert.equal(ev('2+3)').error, 'Die Klammern passen nicht zusammen');
assert.equal(ev('9999999999×9999999999').error, 'Das Ergebnis ist zu groß');
// Tasten verhindern Unsinn
assert.equal(['1', '2', '+', '×', '3'].reduce((e, k) => EI.pressKey(e, k), ''), '12×3');
assert.equal(EI.pressKey('1,5', ','), '1,5');
assert.equal(EI.pressKey('', ','), '0,');
assert.equal(EI.pressKey('2', '('), '2×(');
assert.equal(EI.pressKey('(2+3', ')'), '(2+3)');
assert.equal(EI.pressKey('2+', ')'), '2+');
console.log('✓ Schätzfragen-Logik: Zahleneingabe, Einheiten, Beschriftung, Taschenrechner');
