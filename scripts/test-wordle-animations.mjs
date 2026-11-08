// Wordle: Animationen aller fünf Felder (auch des zuletzt getippten Buchstabens) – ohne Netzwerk.
// Hintergrund: „.tile.pop“ (Tipp-Animation) bleibt auf dem zuletzt getippten Feld stehen und war spezifischer als
// „.w-row-shake“ → der letzte Buchstabe wackelte bei ungültigem/zu kurzem Wort nicht mit. Geprüft wird der BERECHNETE
// Stil (was wirklich läuft), nicht nur die gesetzte Klasse. Wortliste und Lösung werden im Browser vorgegeben.
// Startet einen eigenen Server auf Port 3103. Aufruf: node scripts/test-wordle-animations.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const PORT = Number(process.env.WORDLE_TEST_PORT || 3103), base = `http://127.0.0.1:${PORT}`;
const server = spawn(process.execPath, ['scripts/serve-local.mjs', String(PORT)], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 40; i++) { try { if ((await fetch(base + '/games/wordle/')).ok) break; } catch (_) {} await sleep(150); }
const step = m => console.log('✓ ' + m);

// 600 eindeutige 5-Buchstaben-Wörter; Freeplay mit Math.random = 0 → Lösung = erstes Wort der Liste
const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', words = [];
for (let i = 0; i < 600; i++) { let n = i * 7919 + 12345, w = ''; for (let k = 0; k < 5; k++) { w += L[n % 26]; n = Math.floor(n / 26) + k * 3 + 1; } words.push(w); }
assert.equal(new Set(words).size, 600);
const sql = words.map(w => `insert into words values (default, "${w.toLowerCase()}", 1)`).join('\n');

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 820, height: 1000 } });
  await ctx.route('**/darwinbecker/**', r => r.request().url().includes('Wordlist') ? r.fulfill({ status: 404, body: '' }) : r.fulfill({ status: 200, contentType: 'text/plain', body: sql }));
  await ctx.route('https://fonts.*/**', r => r.abort());
  await ctx.addInitScript(() => { Math.random = () => 0; localStorage.setItem('sp-wordle-lang', 'de'); });
  const p = await ctx.newPage(); p.on('pageerror', e => console.error('Seitenfehler:', e.message));
  await p.goto(base + '/games/wordle/', { waitUntil: 'commit' });
  await p.waitForSelector('#freeplayBtn', { state: 'attached' });
  await p.evaluate(() => document.querySelector('#freeplayBtn').click());
  await p.waitForFunction(() => !/geladen|nicht erreichbar/.test(document.querySelector('#status').textContent), null, { timeout: 15000 });

  const type = async s => { for (const ch of s) { await p.keyboard.press(ch); await sleep(40); } };
  const clear = async () => { for (let i = 0; i < 5; i++) await p.keyboard.press('Backspace'); await sleep(60); };
  // Animationsname je Feld der Reihe row (berechneter Stil) – direkt nach der Aktion
  const names = (row, ms = 40) => sleep(ms).then(() => p.evaluate(r => [...document.querySelectorAll('#grid .tile')].slice(r * 5, r * 5 + 5).map(t => getComputedStyle(t).animationName), row));

  // Tippen: jeder Buchstabe poppt – auch der fünfte
  for (let i = 0; i < 5; i++) {
    await p.keyboard.press('ZZZZZ'[i]);
    assert.equal((await names(0, 20))[i], 'w-pop', `Buchstabe ${i + 1} poppt beim Tippen`);
  }
  step('Tippen: jeder Buchstabe (auch der fünfte) poppt');

  // Ungültiges Wort + ENTER: ALLE fünf Felder wackeln, auch das zuletzt getippte
  await p.keyboard.press('Enter');
  assert.deepEqual(await names(0), Array(5).fill('c-shake'), 'ungültiges Wort: alle fünf Felder wackeln');
  await sleep(600);
  await p.keyboard.press('Enter');
  assert.deepEqual(await names(0), Array(5).fill('c-shake'), 'zweites ENTER: alle fünf wackeln erneut');
  await sleep(600); await clear();
  step('Ungültiges Wort: alle fünf Felder wackeln (auch der letzte Buchstabe), wiederholbar');

  // Zu kurzes Wort + ENTER: das zuletzt getippte Feld wackelt mit
  await type('ZZZ'); await p.keyboard.press('Enter');
  assert.deepEqual(await names(0), Array(5).fill('c-shake'), 'zu kurzes Wort: alle Felder wackeln');
  await sleep(600); await clear();
  step('Zu kurzes Wort: alle Felder wackeln, auch das zuletzt getippte');

  // Nach dem Tippen bleibt kein „pop“ stehen
  await type(words[5]); await sleep(400);
  assert.equal(await p.evaluate(() => document.querySelectorAll('#grid .tile.pop').length), 0, '„pop“ bleibt nach der Animation nicht stehen');
  step('„pop“-Klasse wird nach der Animation entfernt');

  // Gültiges Wort: Aufdecken – alle fünf Felder drehen sich nacheinander, das fünfte zuletzt
  const flips = await p.evaluate(() => new Promise(res => {
    const tiles = [...document.querySelectorAll('#grid .tile')].slice(0, 5), seen = tiles.map(() => new Set());
    const t0 = performance.now(), at = Array(5).fill(null);
    tiles.forEach((t, i) => new MutationObserver(() => { for (const c of ['flip-out', 'flip-in']) if (t.classList.contains(c)) { seen[i].add(c); if (c === 'flip-out' && at[i] == null) at[i] = Math.round(performance.now() - t0); } }).observe(t, { attributes: true, attributeFilter: ['class'] }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    setTimeout(() => res({ seen: seen.map(s => [...s].sort().join('+')), at }), 2200);
  }));
  assert.deepEqual(flips.seen, Array(5).fill('flip-in+flip-out'), 'Aufdecken: jedes Feld dreht sich raus und rein: ' + JSON.stringify(flips));
  assert.ok(flips.at.every((v, i) => i === 0 || v > flips.at[i - 1]) && flips.at[4] - flips.at[0] > 700, 'Aufdecken nacheinander, fünftes zuletzt: ' + flips.at);
  assert.equal(await p.evaluate(() => [...document.querySelectorAll('#grid .tile')].slice(0, 5).every(t => /correct|present|absent/.test(t.className))), true, 'alle fünf Felder sind eingefärbt');
  step('Aufdecken: alle fünf Felder drehen sich nacheinander und werden eingefärbt');

  // Lösung eingeben: Aufdecken + Hüpfen – auch das fünfte Feld hüpft
  await type(words[0]);
  const jumps = await p.evaluate(() => new Promise(res => {
    const tiles = [...document.querySelectorAll('#grid .tile')].slice(5, 10), seen = tiles.map(() => false);
    tiles.forEach((t, i) => new MutationObserver(() => { if (t.classList.contains('jump')) seen[i] = true; }).observe(t, { attributes: true, attributeFilter: ['class'] }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    setTimeout(() => res(seen), 3200);
  }));
  assert.deepEqual(jumps, Array(5).fill(true), 'Gewinn: alle fünf Felder hüpfen: ' + jumps);
  step('Gewinn: alle fünf Felder hüpfen, auch das letzte');
  console.log('\nAlle Wordle-Animationstests bestanden.');
} finally { await browser.close(); server.kill(); }
