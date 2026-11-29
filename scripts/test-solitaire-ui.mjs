// Solitär im Browser (Port 3000): Startmenü, Layout auf sechs Geräten, Ziehen/Antippen mit Maus und Touch,
// Rückgängig, Neuladen → Weiterspielen, Tipp, Menü (gleiche Karten neu), 3-Karten-Modus, Fertig legen, Sieg, Bestenliste.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { mkdirSync } from 'node:fs';
import { E as L, solve } from './solitaire-test-helpers.mjs';
const base = process.argv[2] || 'http://127.0.0.1:3000', browser = await chromium.launch();
mkdirSync('test-artifacts/solitaire', { recursive: true });
const errors = [];
async function open(opts = {}, initial = null) {
  const context = await browser.newContext({ ...opts, serviceWorkers: 'block' });
  await context.route('**/beta-guard.js*', r => r.fulfill({ contentType: 'text/javascript', body: '' }));   // Beta-Sperre: Mechanik im Test ohne Rollenkonto
  await context.addInitScript(s => { if (s && !sessionStorage.getItem('seeded')) { localStorage.setItem('solitaire:v1:guest', JSON.stringify(s)); sessionStorage.setItem('seeded', '1'); } }, initial);
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/games/solitaire/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.SolitaireGame);
  return { context, page };
}
const snap = page => page.evaluate(() => ({ state: SolitaireGame.state, save: SolitaireGame.save, view: SolitaireGame.view }));
const saveOf = (seed, mode, events = []) => ({ fmt: 1, id: crypto.randomUUID(), seed, mode, events, elapsed: 0, official: false, synced: 0, updated: Date.now() });
async function resume(page) { await page.locator('#smResume').click(); await page.locator('#play').waitFor(); await page.waitForTimeout(150); }

try {
  // 1) Layout + Grundbedienung auf sechs Geräten
  for (const [name, opts] of [['desktop', { viewport: { width: 1440, height: 1000 } }], ['phone', devices['iPhone 13']], ['small', { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }],
    ['ipad', devices['iPad (gen 7)']], ['ipad-landscape', { viewport: { width: 1080, height: 810 }, isMobile: true, hasTouch: true }], ['phone-landscape', { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true }]]) {
    const { page, context } = await open(opts);
    await page.locator('.sm-card').waitFor();
    assert.equal(await page.locator('#smResume').isVisible(), false, `${name}: Weiterspielen ohne Partie`);
    await page.locator('#smEasy').click();
    await page.locator('#play').waitFor(); await page.waitForTimeout(250);
    const m = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('.so-card:not(.gone)')].map(e => e.getBoundingClientRect());
      return { n: document.querySelectorAll('.so-card').length, w: innerWidth, sw: document.documentElement.scrollWidth, minX: Math.min(...cards.map(r => r.left)), maxX: Math.max(...cards.map(r => r.right)) };
    });
    assert.equal(m.n, 52);
    assert.ok(m.sw <= m.w + 1, `${name}: waagerechter Überlauf`);
    assert.ok(m.minX >= 0 && m.maxX <= m.w, `${name}: Karten abgeschnitten`);
    await page.screenshot({ path: `test-artifacts/solitaire/${name}.png` });
    const before = await snap(page);
    await page.locator('.so-card[data-pile="stock"]:not([disabled])').click();
    await page.waitForTimeout(260);
    assert.equal((await snap(page)).state.waste.length, 1, `${name}: Nachziehen`);
    await page.locator('#btnUndo').click();
    assert.deepEqual((await snap(page)).state, before.state, `${name}: Rückgängig`);
    await page.locator('.so-card[data-pile="stock"]:not([disabled])').click(); await page.waitForTimeout(150);
    const saved = await snap(page);
    await page.reload(); await page.waitForFunction(() => window.SolitaireGame);
    await page.locator('#smResume').waitFor();
    assert.equal((await snap(page)).view, 'menu');
    const t0 = (await snap(page)).save.elapsed; await page.waitForTimeout(600);
    assert.equal((await snap(page)).save.elapsed, t0, `${name}: Zeit läuft im Menü`);
    await resume(page);
    assert.deepEqual((await snap(page)).state, saved.state, `${name}: Spielstand nach Neuladen`);
    console.log('✓ Layout, Nachziehen, Rückgängig, Neuladen → Weiterspielen: ' + name);
    await context.close();
  }

  // 2) Antippen und echtes Ziehen (Maus, Touch) mit einer festen Verteilung
  let chosen = null;
  for (let seed = 1; seed < 2000 && !chosen; seed++) {
    const s = L.create(seed, 1), a = L.legalMoves(s).find(m => m.from.pile === 'tableau' && m.to.pile === 'tableau' && s.tableau[m.to.index].length);
    if (a) chosen = { seed, a };
  }
  for (const how of ['tap', 'mouse', 'touch']) {
    const { page, context } = await open(how === 'touch' ? devices['iPhone 13'] : { viewport: { width: 1280, height: 900 } }, saveOf(chosen.seed, 1, [{ type: 'draw' }, { type: 'undo' }]));
    await resume(page);
    const st = (await snap(page)).state, a = chosen.a, id = st.tableau[a.from.index][a.from.card].id;
    const expect = L.apply(st, a);
    if (how === 'tap') await page.locator(`.so-card[data-id="${id}"]`).click();
    else {
      const src = await page.locator(`.so-card[data-id="${id}"]`).boundingBox();
      const col = st.tableau[a.to.index], dstId = col[col.length - 1].id;
      const dst = await page.locator(`.so-card[data-id="${dstId}"]`).boundingBox();
      const x = src.x + src.width / 2, y = src.y + 12, tx = dst.x + dst.width / 2, ty = dst.y + dst.height * 0.6;
      if (how === 'touch') {
        const cdp = await context.newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        for (let i = 1; i <= 12; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (tx - x) * i / 12, y: y + (ty - y) * i / 12 }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(tx, ty, { steps: 12 }); await page.mouse.up(); }
    }
    await page.waitForTimeout(300);
    const after = (await snap(page)).state;
    if (how === 'tap') assert.deepEqual(after, L.apply(st, L.bestMove(st, a.from)), 'Antippen: bester Zug');
    else assert.deepEqual(after, expect, how + ': Ziehen und Ablegen');
    assert.equal(await page.evaluate(() => scrollY), 0, how + ': Seite gescrollt');
    // Ungültiges Ablegen: Karte gleitet zurück, Zustand unverändert
    if (how === 'mouse') {
      const top = after.tableau.map(c => c[c.length - 1]).find(c => c && c.up);
      const b = await page.locator(`.so-card[data-id="${top.id}"]`).boundingBox();
      await page.mouse.move(b.x + 10, b.y + 10); await page.mouse.down(); await page.mouse.move(b.x + 10, 30, { steps: 6 }); await page.mouse.up();
      await page.waitForTimeout(300);
      assert.deepEqual((await snap(page)).state, after, 'ungültiges Ablegen veränderte den Zustand');
    }
    console.log('✓ Kartenzug per ' + how);
    await context.close();
  }

  // 3) Tipp, Menü (gleiche Karten neu), 3-Karten-Modus, Bestenliste, Navigation
  {
    const { page, context } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await page.locator('#smEasy').click(); await page.locator('#play').waitFor();
    await page.locator('#btnHint').click();
    assert.ok(await page.locator('.so-board .hint').count() > 0, 'Tipp zeigt nichts');
    await page.evaluate(() => { for (let i = 0; i < 5; i++) SolitaireGame.act({ type: 'draw' }); });
    const seed = (await snap(page)).save.seed;
    await page.locator('#btnMenu').click(); await page.locator('#mRestart').click();
    await page.locator('.c-confirm [data-ok]').click();
    await page.waitForFunction(() => SolitaireGame.state.moves === 0);
    assert.equal((await snap(page)).save.seed, seed, 'gleiche Karten');
    await page.locator('#backLink').click(); await page.locator('.sm-card').waitFor();
    assert.equal((await snap(page)).view, 'menu');
    await page.locator('#smClassic').click();
    await page.waitForFunction(() => SolitaireGame.view === 'game' && SolitaireGame.state.mode === 3);
    await page.locator('.so-card[data-pile="stock"]:not([disabled])').click(); await page.waitForTimeout(200);
    assert.equal((await snap(page)).state.waste.length, 3, '3 Karten ziehen');
    await page.locator('#btnBoard').click();
    await page.locator('#boardDialog:not(.hidden)').waitFor();
    await page.waitForFunction(() => !/geladen/.test(document.getElementById('boardList').textContent), null, { timeout: 15000 });
    assert.equal(await page.locator('#stats .so-stat').count(), 6);
    await page.locator('#boardDialog .so-x').click();
    await page.locator('#backLink').click(); await page.locator('.sm-card').waitFor();
    await Promise.all([page.waitForURL(u => new URL(u).pathname === '/'), page.locator('#backLink').click()]);
    console.log('✓ Tipp, gleiche Karten neu, 3 Karten, Bestenliste, Zurück → Menü → Startseite');
    await context.close();
  }

  // 4) Fertig legen und Sieg
  {
    let won = null, seed = 1;
    for (; seed < 80 && !won; seed++) won = solve(seed, 1, 12000);
    seed--;
    let s = L.create(seed, 1); const prefix = [];
    for (const a of won.events) { if (L.finishPlan(s)) break; s = L.apply(s, a); prefix.push(a); }
    assert.ok(L.finishPlan(s));
    const { page, context } = await open(devices['iPhone 13'], saveOf(seed, 1, prefix));
    await resume(page);
    await page.locator('#btnFinish').click();
    await page.locator('#winDialog:not(.hidden)').waitFor({ timeout: 20000 });
    const end = await snap(page);
    assert.ok(end.state.won); assert.equal(end.state.foundations.flat().length, 52);
    assert.equal(await page.locator('#smResume').count(), 1);
    await page.screenshot({ path: 'test-artifacts/solitaire/win-phone.png' });
    await page.locator('#winHome').click(); await page.locator('.sm-card').waitFor();
    assert.equal(await page.locator('#smResume').isVisible(), false, 'gewonnene Partie bietet Weiterspielen an');
    console.log('✓ Fertig legen, Sieg-Dialog, zurück ins Menü');
    await context.close();
  }
  assert.deepEqual(errors, [], 'Browserfehler');
  console.log('✓ Keine JavaScript-Fehler');
} finally { await browser.close(); }
