// Spioniro Rush: Browser-Test (Playwright) – Desktop, Handy hoch, Handy quer.
//   node scripts/serve-local.mjs 3100 &   (eigener Server; Port 3000 ist der Live Server)
//   node scripts/test-rush-ui.mjs http://127.0.0.1:3100
// Prüft: Laden ohne Fehler, kein horizontales Scrollen, Steuerung (Tastatur bzw. Wischen), Pause/Fortsetzen,
// Unfall → Ergebnis → Neustart, alle Welten per Autopilot, keine wachsende GPU-Geometrie über zwei lange Läufe.
// Screenshots: test-artifacts/rush/ui-*.png
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const base = (process.argv[2] || process.env.SPIONIRO_TEST_URL || '').replace(/\/$/, '');
if (!base) { console.error('Bitte eine Test-URL angeben, z. B. http://127.0.0.1:3100'); process.exit(2); }
mkdirSync('test-artifacts/rush', { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'] });
const PROFILES = [
  ['desktop', { viewport: { width: 1280, height: 720 } }],
  ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }],
  ['landscape', { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }],
];
let checks = 0;
const ok = (p, m) => { checks++; console.log(`  ✓ [${p}] ${m}`); };

for (const [name, opts] of PROFILES) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|favicon/i.test(m.text())) errors.push(m.text()); });
  await page.goto(base + '/games/rush/?mock=1&seed=4242', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__rush && window.__rush.screen === 'menu', null, { timeout: 20000 });
  await page.waitForTimeout(900);
  const ov = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: innerWidth, sh: document.documentElement.scrollHeight, h: innerHeight }));
  assert.ok(ov.sw <= ov.w + 1 && ov.sh <= ov.h + 1, `Seite scrollt: ${JSON.stringify(ov)}`);
  const play = await page.locator('#btnPlay').boundingBox();
  assert.ok(play && play.y + play.height <= ov.h && play.y >= 0, 'Los-Knopf sichtbar');
  ok(name, 'Menü geladen, kein Scrollen, Los-Knopf sichtbar');
  await page.screenshot({ path: `test-artifacts/rush/ui-${name}-menu.png` });

  // Start
  await page.click('#btnPlay');
  await page.waitForFunction(() => window.__rush.screen === 'play');
  await page.waitForTimeout(500);
  const P = () => page.evaluate(() => { const p = window.__rush.run.P; return { lane: p.lane, y: p.y, slide: p.slide, d: p.d, ground: p.ground }; });
  async function swipe(dx, dy) {
    await page.evaluate(([dx, dy]) => {
      const c = document.getElementById('glc'), x = innerWidth / 2, y = innerHeight * 0.6;
      const ev = (type, cx, cy) => c.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: cx, clientY: cy, bubbles: true, cancelable: true }));
      ev('pointerdown', x, y); ev('pointermove', x + dx * 0.4, y + dy * 0.4); ev('pointermove', x + dx, y + dy); ev('pointerup', x + dx, y + dy);
    }, [dx, dy]);
  }
  const touch = !!opts.hasTouch;
  const act = async (a) => {
    if (touch) await swipe(a === 'L' ? -90 : a === 'R' ? 90 : 0, a === 'U' ? -90 : a === 'D' ? 90 : 0);
    else await page.keyboard.press({ L: 'ArrowLeft', R: 'ArrowRight', U: 'ArrowUp', D: 'ArrowDown' }[a]);
  };
  await act('L'); await page.waitForTimeout(250);
  assert.equal((await P()).lane, 0, 'links');
  await act('R'); await act('R'); await page.waitForTimeout(300);
  assert.equal((await P()).lane, 2, 'zweimal rechts (Puffer)');
  await act('L'); await page.waitForTimeout(250);
  await act('U'); await page.waitForTimeout(160);
  assert.ok((await P()).y > 0.4, 'springen');
  await page.waitForTimeout(700);
  await act('D'); await page.waitForTimeout(120);
  assert.ok((await P()).slide > 0, 'rutschen');
  ok(name, touch ? 'Wischen: links, rechts (zweimal), hoch, runter' : 'Tasten: ←, → (zweimal), ↑, ↓');
  await page.screenshot({ path: `test-artifacts/rush/ui-${name}-play.png` });

  // Pause
  if (touch) await page.click('#btnPause'); else await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__rush.screen === 'paused');
  const d1 = (await P()).d; await page.waitForTimeout(500); const d2 = (await P()).d;
  assert.equal(d1, d2, 'Pause hält an');
  await page.screenshot({ path: `test-artifacts/rush/ui-${name}-pause.png` });
  await page.click('#pResume');
  await page.waitForFunction(() => window.__rush.screen === 'play', null, { timeout: 5000 });
  ok(name, 'Pause hält an, Fortsetzen mit Countdown');

  // Unfall (keine Eingaben mehr) → Ergebnis
  await page.waitForFunction(() => window.__rush.screen === 'over', null, { timeout: 90000 });
  await page.waitForTimeout(900);
  const over = await page.evaluate(() => ({ score: document.getElementById('overScore').textContent, vis: !document.getElementById('over').hidden }));
  assert.ok(over.vis, 'Ergebnis sichtbar');
  const again = await page.locator('#oAgain').boundingBox();
  assert.ok(again && again.y + again.height <= ov.h + 1, 'Nochmal-Knopf sichtbar');
  await page.screenshot({ path: `test-artifacts/rush/ui-${name}-over.png` });
  await page.click('#oAgain');
  await page.waitForFunction(() => window.__rush.screen === 'play');
  assert.ok((await P()).d < 6, 'neuer Lauf');
  ok(name, `Unfall → Ergebnis (${over.score} Punkte) → Nochmal`);

  // Blätter
  if (name === 'phone') {
    await page.evaluate(() => { window.__rush.run.R.over = true; });
    await page.waitForFunction(() => window.__rush.screen === 'over', null, { timeout: 10000 });
    await page.click('#oMenu');
    await page.waitForFunction(() => window.__rush.screen === 'menu');
    for (const id of ['#navChars', '#navMissions', '#navBoard', '#navHelp', '#btnSettings']) {
      await page.click(id); await page.waitForTimeout(350);
      const box = await page.locator('#sheetCard').boundingBox();
      assert.ok(box && box.width <= ov.w + 1, 'Blatt passt');
      await page.screenshot({ path: `test-artifacts/rush/ui-${name}-sheet-${id.slice(1)}.png` });
      await page.click('#sheetClose'); await page.waitForTimeout(200);
    }
    ok(name, 'Agenten, Missionen, Bestenliste, Hilfe, Einstellungen öffnen und schließen');
  }

  // Lange Läufe (Autopilot) – Welten, Speicher
  if (name === 'desktop') {
    const geo = [];
    for (let rep = 0; rep < 2; rep++) {
      await page.evaluate(() => { window.__rush.start('normal', 4242); window.__rush.bot(true); });
      const worlds = new Set();
      for (let k = 0; k < 34; k++) {
        await page.evaluate(() => window.__rush.fast(9));
        await page.waitForTimeout(120);
        const s = await page.evaluate(() => ({ w: window.__rush.run.gen.worldAt(window.__rush.run.P.d).id, over: window.__rush.run.R.over, d: window.__rush.run.P.d }));
        worlds.add(s.w);
        assert.ok(!s.over, 'Autopilot verunglückt bei ' + Math.round(s.d));
        if (rep === 0 && k % 7 === 3) await page.screenshot({ path: `test-artifacts/rush/ui-${name}-world-${s.w}.png` });
      }
      const info = await page.evaluate(() => window.__rush.info());
      geo.push(info.geos);
      if (rep === 0) assert.equal(worlds.size, 5, 'alle fünf Welten: ' + [...worlds]);
    }
    assert.ok(geo[1] <= geo[0] + 2, `GPU-Geometrien wachsen: ${geo}`);
    ok(name, `Autopilot durch alle Welten, Geometrien stabil (${geo.join(' → ')})`);
  }
  assert.deepEqual(errors, [], 'Fehler im Browser');
  ok(name, 'keine Fehler in der Konsole');
  await ctx.close();
}
await browser.close();
console.log(`\n${checks} Prüfungen bestanden.`);
