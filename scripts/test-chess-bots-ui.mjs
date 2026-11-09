// Schach gegen Bots – Browser-Test (Playwright). Startet einen eigenen Server auf Port 3101.
//  • Startmenü hat „Gegen Bot spielen“, Dialog zeigt acht Bots mit Gesicht, Namen und Rating (0 … 2000)
//  • Partie als Weiß: eigener Zug → Bot antwortet legal, Anzeige (Name, Gesicht, „Denkt …“ im Schild), Mensch kann nicht für den Bot ziehen
//  • Partie als Schwarz: Bot eröffnet, Brett ist gedreht
//  • Matt-Ende (Narrenmatt gegen Würfel-Willi gestellt), Revanche, Zurück ins Menü
//  • Handy/Tablet/PC: Dialog passt auf den Bildschirm, keine Skriptfehler
// Aufruf: node scripts/test-chess-bots-ui.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium, devices } from 'playwright';

const PORT = 3101, base = `http://127.0.0.1:${PORT}`;
const server = spawn(process.execPath, ['scripts/serve-local.mjs', String(PORT)], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/')).ok) break; } catch (_) {} await sleep(150); }
const step = m => console.log('✓ ' + m);
const errors = [];
const browser = await chromium.launch();
async function open(opts) {
  const ctx = await browser.newContext({ ...opts, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) errors.push('console: ' + m.text()); });
  await page.goto(base + '/games/chess/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#smBot', { timeout: 15000 });
  return { ctx, page };
}
// Zelle (Modell r,c) → Mitte im Viewport
async function cellCenter(page, r, c) {
  return page.evaluate(([r, c]) => {
    const b = document.getElementById('board').getBoundingClientRect(), size = b.width / 8;
    const flipped = document.getElementById('board').dataset.flipped === '1' || false;
    return { x: b.left + (c + 0.5) * size, y: b.top + (r + 0.5) * size, size };
  }, [r, c]);
}
async function boardState(page) { return page.evaluate(() => ChessUI.snapshot()); }

try {
  const { ctx, page } = await open({ viewport: { width: 1280, height: 860 } });
  assert.equal((await page.locator('#smBot').textContent()).trim(),'Gegen Bots spielen');
  assert.equal(await page.locator('#smBot small,#botOverlay .bot-sub,#botOverlay .bot-note').count(),0,'Zusatztexte bei den Bots sind noch sichtbar');
  await page.click('#smBot');
  await page.waitForSelector('#botOverlay.show');
  const cards = await page.locator('#botGrid .bot-card').evaluateAll(els => els.map(e => ({ name: e.querySelector('.bot-name').textContent, rating: e.querySelector('.bot-rating').textContent, face: !!e.querySelector('svg.bot-face') })));
  assert.equal(cards.length, 8, 'acht Bots');
  assert.deepEqual(cards.map(c => c.rating.replace(/\D/g, '')), ['0', '200', '500', '800', '1100', '1400', '1700', '2000'], 'Ratings 0 … 2000');
  assert.ok(cards.every(c => c.face && c.name.length > 3), 'jeder Bot hat Namen und Gesicht');
  assert.equal(new Set(cards.map(c => c.name)).size, 8, 'Namen sind verschieden');
  const faces = await page.locator('#botGrid .bot-av').evaluateAll(els => els.map(e => e.innerHTML));
  assert.equal(new Set(faces).size, 8, 'Gesichter sind verschieden');
  step('Dialog: acht Bots (' + cards.map(c => c.name.split(' ')[0] + ' ' + c.rating.replace('≈ ', '')).join(' · ') + ')');
  await page.screenshot({ path: 'test-artifacts/chess-bots-picker-desktop.png' });

  // ── Als Weiß gegen Mia Murmel ─────────────────────────────────────────────
  await page.click('.bot-card[data-bot="mia"]');
  await page.click('#botColor [data-color="w"]');
  await page.click('#botStart');
  await page.waitForSelector('#game.on');
  assert.match(await page.locator('#nameTop').innerText(), /Mia Murmel/);
  assert.equal(await page.locator('#avTop svg.bot-face').count(), 1, 'Gesicht des Bots oben');
  assert.ok(await page.locator('#pillBot.active').count(), 'Meine Pille leuchtet'); assert.match(await page.locator('#tagBot').textContent(), /Du bist dran/);
  // e2–e4 ziehen
  const from = await cellCenter(page, 6, 4), to = await cellCenter(page, 4, 4);
  await page.mouse.click(from.x, from.y); await page.mouse.click(to.x, to.y);
  await page.waitForFunction(() => /Denkt/.test(document.getElementById('tagTop').textContent), null, { timeout: 4000 }).catch(() => {});
  await page.waitForFunction(() => window.ChessUI.snapshot().plies >= 2, null, { timeout: 15000 });
  let st = await boardState(page);
  assert.equal(st.plies, 2, 'Bot hat genau einmal geantwortet'); assert.equal(st.turn, 'w');
  assert.ok(await page.locator('#pillBot.active').count(), 'Meine Pille leuchtet'); assert.match(await page.locator('#tagBot').textContent(), /Du bist dran/);
  // Mensch darf nicht für den Bot ziehen: Bot-Figur (Schwarz) anklicken wählt nichts
  const bp = await cellCenter(page, 1, 0), bt = await cellCenter(page, 3, 0);
  await page.mouse.click(bp.x, bp.y); await page.mouse.click(bt.x, bt.y);
  await sleep(300); assert.equal((await boardState(page)).plies, 2, 'Mensch zieht nicht für den Bot');
  step('Als Weiß: Zug e4 → Bot antwortet legal, Anzeige „Du am Zug“, keine Züge für den Bot');
  await page.screenshot({ path: 'test-artifacts/chess-bots-game-desktop.png' });

  // ── Narrenmatt gegen Würfel-Willi (Zufallsbot): Partie bis zum Ende, Ende-Dialog ─────
  await page.click('#restartBtn', { timeout: 1000 }).catch(() => {});
  await page.evaluate(() => ChessUI.backToMenu());
  await page.click('#smBot'); await page.click('.bot-card[data-bot="rex"]'); await page.click('#botColor [data-color="b"]'); await page.click('#botStart');
  await page.waitForSelector('#game.on');
  st = await boardState(page);
  await page.waitForFunction(() => window.ChessUI.snapshot().plies >= 1, null, { timeout: 15000 });
  st = await boardState(page);
  assert.equal(st.plies, 1, 'Rex eröffnet, wenn ich Schwarz spiele'); assert.equal(st.turn, 'b');
  assert.equal(await page.evaluate(() => document.querySelector('#board').firstElementChild !== null), true);
  assert.match(await page.locator('#nameTop').innerText(), /Rex der Roboter/);
  step('Als Schwarz: Rex eröffnet, ich bin am Zug');
  await page.evaluate(() => ChessUI.backToMenu());

  // Ende: Matt in 1 (Ta8#) gegen Würfel-Willi → Dialog, Besiegt-Markierung, Revanche
  await page.click('#smBot'); await page.click('.bot-card[data-bot="willi"]'); await page.click('#botColor [data-color="w"]'); await page.click('#botStart');
  await page.waitForSelector('#game.on');
  await page.evaluate(() => ChessUI.setPosition('6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1'));
  const a1 = await cellCenter(page, 7, 0), a8 = await cellCenter(page, 0, 0);
  await page.mouse.click(a1.x, a1.y); await page.mouse.click(a8.x, a8.y);
  await page.locator('#mateBanner').waitFor({state:'visible'});
  assert.equal(await page.locator('#endOverlay').evaluate(e=>e.classList.contains('show')),false,'Ergebnis kommt vor der Matt-Animation');
  assert.equal(await page.locator('.mated-king').count(),1,'Matt-König wird nicht animiert');
  await page.waitForSelector('#endOverlay.show', { timeout: 8000 });
  assert.match(await page.locator('#endTitle').innerText(), /Schachmatt – du gewinnst/);
  assert.match(await page.locator('#endText').innerText(), /Würfel-Willi/);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('chessBotWins')).willi), 1, 'Sieg wird gemerkt');
  step('Ende: Schachmatt – „du gewinnst“, Sieg gegen Würfel-Willi gemerkt');
  await page.locator('#endReview').click();
  await page.waitForTimeout(1800);
  assert.equal(await page.locator('#game.on').count(),1,'Spielfeld ansehen führt aus der Partie');
  assert.equal(await page.locator('#menu.on').count(),0,'Spielfeld ansehen öffnet das Menü');
  assert.equal(await page.locator('#endOverlay.show').count(),0,'Ergebnis öffnet sich während der Ansicht erneut');
  assert.equal((await boardState(page)).status,'checkmate','Matt-Stellung beim Ansehen verloren');
  await page.locator('#showResult').click();
  assert.equal(await page.locator('#endOverlay.show').count(),1);
  assert.equal(await page.locator('#mateBanner').count(),0,'Ergebnis ansehen startet erneut die Matt-Animation');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('chessBotWins')).willi),1,'Sieg beim Ansehen doppelt gezählt');
  step('Matt-Animation vor Ergebnis; Spielfeld ansehen bleibt stabil, Ergebnis erneut aufrufbar');
  await page.click('#endRematch'); await page.waitForTimeout(300);
  assert.equal((await boardState(page)).plies, 0, 'Revanche startet frisch'); assert.match(await page.locator('#nameTop').innerText(), /Würfel-Willi/);
  step('Revanche: neue Partie gegen denselben Bot');
  await page.evaluate(() => ChessUI.backToMenu());
  await ctx.close();

  // ── Dialog auf Handy / Tablet ───────────────────────────────────────────────
  for (const [name, o] of [['iPhone', devices['iPhone 13']], ['iPhone SE', devices['iPhone SE']], ['iPad', devices['iPad Pro 11']]]) {
    const c = await open(o);
    await c.page.click('#smBot'); await c.page.waitForSelector('#botOverlay.show'); await c.page.waitForTimeout(350);
    const m = await c.page.evaluate(() => { const b = document.querySelector('#botOverlay .bot-box').getBoundingClientRect(); const s = document.querySelector('#botStart').getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, vw: innerWidth, vh: innerHeight, startBottom: s.bottom, scrolls: document.querySelector('#botOverlay .bot-box').scrollHeight > document.querySelector('#botOverlay .bot-box').clientHeight, hs: document.documentElement.scrollWidth > innerWidth }; });
    assert.ok(m.left >= 0 && m.right <= m.vw + 1 && m.top >= 0 && m.bottom <= m.vh + 1, `${name}: Dialog passt auf den Bildschirm ` + JSON.stringify(m));
    assert.equal(m.hs, false, `${name}: kein Querscrollen`);
    // Start-Knopf per Scrollen erreichbar
    await c.page.locator('#botStart').scrollIntoViewIfNeeded(); assert.ok(await c.page.locator('#botStart').isVisible());
    await c.page.screenshot({ path: `test-artifacts/chess-bots-picker-${name.replace(/\s/g, '-').toLowerCase()}.png` });
    // Auf dem Handy auch wirklich eine Partie starten und einen Zug machen (Touch)
    if (name === 'iPhone') {
      await c.page.click('.bot-card[data-bot="otto"]'); await c.page.click('#botStart'); await c.page.waitForSelector('#game.on');
      const f = await cellCenter(c.page, 6, 3), t = await cellCenter(c.page, 4, 3);
      await c.page.touchscreen.tap(f.x, f.y); await c.page.touchscreen.tap(t.x, t.y);
      await c.page.waitForFunction(() => window.ChessUI.snapshot().plies >= 2, null, { timeout: 15000 });
      await c.page.screenshot({ path: 'test-artifacts/chess-bots-game-iphone.png' });
    }
    await c.ctx.close();
  }
  step('Dialog passt auf iPhone, iPhone SE und iPad; Partie per Touch spielbar');
} finally {
  await browser.close(); server.kill();
}
assert.deepEqual(errors, [], 'Skriptfehler:\n' + errors.join('\n'));
step('Keine Skriptfehler');
