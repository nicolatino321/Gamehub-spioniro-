// Block Boom – Browser-Test (Playwright) inkl. echtem Backend aus env.js.
//  • iPhone (Touch per CDP): Ziehen + Einrasten, ungültige Position springt zurück, neben das Feld,
//    Antippen + Zielfeld, kein Scrollen, Reload stellt alles wieder her
//  • Desktop: Maus-Ziehen, Tastatur (1–3, Pfeile, Enter), Seitenleiste mit Bestenliste
//  • Layouts: iPhone/iPad hoch + quer, kleines Handy, Desktop – Feld vollständig sichtbar, kein Überlauf
//  • Account: Sync nach jedem Zug, zweites Gerät (iPad) setzt exakt fort, Offline-Züge + Konflikt-Dialog,
//    Game Over mit Rang, Bestenliste zeigt den Spieler. Test-Account „qbbu…“ wird am Ende gelöscht.
// Aufruf: node scripts/test-blockboom-ui.mjs [http://127.0.0.1:3100]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, devices } from 'playwright';

const base = (process.argv[2] || process.env.BLOCKBOOM_TEST_URL || 'http://127.0.0.1:3100').replace(/\/$/, '');
const URLG = base + '/games/blockboom/';
const env = readFileSync(new URL('../env.js', import.meta.url), 'utf8');
const API = env.match(/SUPABASE_URL:\s*"([^"]+)"/)[1], KEY = env.match(/SUPABASE_PUBLISHABLE_KEY:\s*"([^"]+)"/)[1];
async function rpc(name, args) {
  const r = await fetch(`${API}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  const t = await r.text(); if (!r.ok) throw new Error(t); return t ? JSON.parse(t) : null;
}
const step = m => console.log('✓ ' + m);
const errors = [];
const browser = await chromium.launch();

async function open(opts, creds) {
  const ctx = await browser.newContext({ ...opts, serviceWorkers: 'block' });
  if (creds) await ctx.addInitScript(c => { localStorage.setItem('spioniroAccountUsername', c.u); localStorage.setItem('spioniroAccountCode', c.code); }, creds);
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) errors.push('console: ' + m.text()); });
  await page.goto(URLG, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.BlockBoomGame && window.BlockBoomGame.save && window.BlockBoomGame.save.gameId, null, { timeout: 15000 });
  await page.waitForTimeout(250);
  return { ctx, page };
}
const S = page => page.evaluate(() => { const g = window.BlockBoomGame; return { st: JSON.parse(JSON.stringify(g.state)), save: JSON.parse(JSON.stringify(g.save)) }; });
// Ziel für einen Block: erste freie Position (oder belegte für Negativtests); liefert Finger-/Mauskoordinaten
async function plan(page, { slot, invalid = false, pointer = 'touch' } = {}) {
  return page.evaluate(({ slot, invalid, pointer }) => {
    const g = window.BlockBoomGame, L = window.BlockBoomLogic, st = g.state, m = g.metrics();
    const s = slot != null ? slot : st.hand.findIndex(id => id >= 0 && L.fitsAnywhere(st.board, id));
    const sh = L.SHAPES[st.hand[s]];
    let pos = null;
    for (let r = 0; r + sh.h <= 8 && !pos; r++) for (let c = 0; c + sh.w <= 8; c++) {
      if (L.canPlace(st.board, sh.id, r, c) !== invalid) { pos = { r, c }; break; }
    }
    const gw = sh.w * m.cell + (sh.w - 1) * m.gap, gh = sh.h * m.cell + (sh.h - 1) * m.gap;
    const gx = m.originX + pos.c * m.pitch, gy = m.originY + pos.r * m.pitch;
    const piece = document.querySelector(`#tray [data-slot="${s}"] .bb-piece`).getBoundingClientRect();
    const start = { x: piece.left + piece.width / 2, y: piece.top + piece.height / 2 };
    const end = pointer === 'touch' ? { x: gx + gw / 2, y: gy + gh + m.cell * 0.95 } : { x: gx + gw / 2, y: gy + gh / 2 };
    return { slot: s, shape: sh.id, row: pos.r, col: pos.c, start, end, cells: sh.cells.map(([a, b]) => (pos.r + a) * 8 + pos.c + b) };
  }, { slot, invalid, pointer });
}
async function touchDrag(page, cdp, from, to, steps = 8) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + (to.x - from.x) * i / steps, y: from.y + (to.y - from.y) * i / steps }] });
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(40);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(320);
}
async function playUntil(page, n) {          // schneller Zug über die Spiel-API (für längere Abläufe)
  return page.evaluate(n => {
    const g = window.BlockBoomGame, L = window.BlockBoomLogic;
    let k = 0;
    while (k < n && !g.state.over) {
      const st = g.state; let done = false;
      for (let s = 0; s < 3 && !done; s++) if (st.hand[s] >= 0) { const p = L.placements(st.board, st.hand[s]); if (p.length) { g.commit(s, p[0][0], p[0][1]); done = true; } }
      k++;
    }
    return g.state.moves;
  }, n);
}

const acc = { u: 'qbbu' + Date.now().toString(36).slice(-8), code: 'QB3U' };
let registered = false;
try {
  // ── iPhone als Gast: Touch ────────────────────────────────────────────────
  {
    const { ctx, page } = await open({ ...devices['iPhone 13'] });
    const cdp = await ctx.newCDPSession(page);
    let s0 = await S(page);
    assert.equal(s0.save.official, false); assert.equal(s0.st.moves, 0);
    const p1 = await plan(page);
    await touchDrag(page, cdp, p1.start, p1.end);
    let s1 = await S(page);
    assert.equal(s1.st.moves, 1, 'Touch-Ziehen hat keinen Block gesetzt');
    p1.cells.forEach(k => assert.ok(s1.st.board[k] > 0, 'Block nicht an der Zielposition'));
    assert.equal(await page.locator('#board .bb-cell.blk').count(), s1.st.board.filter(Boolean).length);
    assert.equal(await page.evaluate(() => document.getElementById('ghost').classList.contains('hidden')), true, 'Geist bleibt sichtbar');
    assert.equal(await page.evaluate(() => window.scrollY + document.scrollingElement.scrollTop), 0, 'Seite hat beim Ziehen gescrollt');
    step('iPhone: Block per Finger gezogen, Vorschau, Einrasten an der berechneten Position, kein Scrollen');

    // ungültig: auf belegte Felder → zurück, nichts gesetzt
    const bad = await plan(page, { invalid: true });
    await touchDrag(page, cdp, bad.start, bad.end);
    assert.equal((await S(page)).st.moves, 1, 'Block auf belegte Felder gesetzt');
    assert.equal(await page.locator('#tray .bb-piece.lifting').count(), 0, 'Block bleibt angehoben');
    // neben das Feld ziehen → zurück
    const p2 = await plan(page);
    await touchDrag(page, cdp, p2.start, { x: p2.start.x, y: 20 });
    assert.equal((await S(page)).st.moves, 1);
    // Vorschau während des Ziehens sichtbar (gültig = .pv, ungültig = .pv-bad)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p2.start] });
    for (let i = 1; i <= 6; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p2.start.x + (p2.end.x - p2.start.x) * i / 6, y: p2.start.y + (p2.end.y - p2.start.y) * i / 6 }] }); await page.waitForTimeout(20); }
    await page.waitForTimeout(60);
    assert.ok(await page.locator('#board .bb-cell.pv').count() >= 1, 'keine Vorschau beim Ziehen');
    assert.equal(await page.evaluate(() => document.getElementById('ghost').classList.contains('good')), true);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await page.waitForTimeout(300);
    assert.equal((await S(page)).st.moves, 1, 'Abbruch hat einen Block gesetzt');
    step('iPhone: ungültige Position und Ziehen neben das Feld → Block springt zurück; Vorschau hell bei gültiger Position');

    // Antippen + Zielfeld
    const p3 = await plan(page);
    await page.touchscreen.tap(p3.start.x, p3.start.y);
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#tray .bb-slot.selected').count(), 1, 'Antippen wählt keinen Block');
    const target = await page.evaluate(({ row, col, shape }) => {
      const L = window.BlockBoomLogic, sh = L.SHAPES[shape], m = window.BlockBoomGame.metrics();
      const r = row + Math.floor((sh.h - 1) / 2), c = col + Math.floor((sh.w - 1) / 2);
      return { x: m.originX + c * m.pitch + m.cell / 2, y: m.originY + r * m.pitch + m.cell / 2 };
    }, p3);
    await page.touchscreen.tap(target.x, target.y);
    await page.waitForTimeout(250);
    const s3 = await S(page);
    assert.equal(s3.st.moves, 2, 'Antippen + Zielfeld setzt keinen Block');
    p3.cells.forEach(k => assert.ok(s3.st.board[k] > 0));
    step('iPhone: Block antippen und Zielfeld antippen');

    // weiterspielen bis mind. eine neue Dreiergruppe kam, dann Reload
    await playUntil(page, 5);
    const before = await S(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.BlockBoomGame && window.BlockBoomGame.save && window.BlockBoomGame.save.gameId);
    const after = await S(page);
    assert.deepEqual(after.st.board, before.st.board, 'Spielfeld nach Reload anders');
    assert.deepEqual(after.st.hand, before.st.hand, 'Blöcke nach Reload anders');
    for (const k of ['score', 'combo', 'streak', 'lines', 'rng', 'moves']) assert.equal(after.st[k], before.st[k], `${k} nach Reload anders`);
    assert.equal(await page.locator('#scoreValue').textContent(), before.st.score.toLocaleString('de-DE'));
    const raw = await page.evaluate(() => JSON.parse(localStorage.getItem('blockboom:save:v1:guest')));
    for (const k of ['fmt', 'gameId', 'seed', 'moves', 'synced', 'status', 'snap', 'best', 'updatedAt']) assert.ok(k in raw, `Speicherformat ohne ${k}`);
    // „Mehrere Tage später“: Stand mit alter Zeit liegt im Speicher → wird genauso geladen
    await page.evaluate(() => { const k = 'blockboom:save:v1:guest', s = JSON.parse(localStorage.getItem(k)); s.updatedAt -= 5 * 864e5; localStorage.setItem(k, JSON.stringify(s)); });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.BlockBoomGame && window.BlockBoomGame.save && window.BlockBoomGame.save.gameId);
    assert.equal((await S(page)).st.score, before.st.score);
    step(`Reload (auch mit 5 Tage altem Stand) stellt Feld, Blöcke, ${before.st.score} Punkte, Combo und Zufallszustand wieder her`);

    // Menü: Neues Spiel nur nach Bestätigung
    await page.click('#btnMenu'); await page.click('#menuNew');
    await page.waitForSelector('.c-confirm.is-on');
    await page.click('.c-confirm [data-cancel]'); await page.waitForTimeout(250);
    assert.equal((await S(page)).st.moves, before.st.moves, 'Partie ohne Bestätigung ersetzt');
    step('Neues Spiel ersetzt die laufende Partie nur nach Bestätigung');

    // Game Over
    await playUntil(page, 2000);
    await page.waitForSelector('#overDialog.on', { timeout: 5000 });
    assert.equal((await S(page)).save.status, 'over');
    assert.match(await page.locator('#overScore').textContent(), /\d/);
    assert.ok(await page.locator('#overBoardList .bb-lb-tabs').isVisible(), 'Bestenliste fehlt beim Spielende');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#overDialog.on', { timeout: 5000 });
    assert.equal((await S(page)).st.over, true, 'beendete Partie nach Reload fortsetzbar');
    await page.click('#overNew'); await page.waitForTimeout(300);
    const fresh = await S(page);
    assert.equal(fresh.st.moves, 0); assert.ok(fresh.save.best >= before.st.score, 'Rekord nach neuer Partie verloren');
    step('Game Over: Dialog mit Punkten, beendete Partie bleibt beendet, Rekord bleibt bei neuer Partie');
    await ctx.close();
  }

  // ── Desktop: Maus + Tastatur + Seitenleiste ──────────────────────────────
  {
    const { ctx, page } = await open({ viewport: { width: 1440, height: 900 } });
    const p = await plan(page, { pointer: 'mouse' });
    await page.mouse.move(p.start.x, p.start.y); await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(p.start.x + (p.end.x - p.start.x) * i / 10, p.start.y + (p.end.y - p.start.y) * i / 10);
    await page.mouse.up(); await page.waitForTimeout(300);
    const s = await S(page);
    assert.equal(s.st.moves, 1, 'Maus-Ziehen setzt keinen Block'); p.cells.forEach(k => assert.ok(s.st.board[k] > 0));
    const slot = s.st.hand.findIndex(x => x >= 0);
    await page.keyboard.press(String(slot + 1)); await page.waitForTimeout(80);
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter'); await page.waitForTimeout(250);
    assert.equal((await S(page)).st.moves, 2, 'Tastatur setzt keinen Block');
    // Bestenliste nur auf Knopfdruck: keine Seitenleiste, Pokal öffnet sie mit genau „Alle“ + „Freunde“
    assert.equal(await page.locator('#side').count(), 0, 'Bestenliste dauerhaft sichtbar');
    assert.equal(await page.locator('#boardDialog.on').count(), 0);
    await page.click('#btnBoard'); await page.waitForSelector('#boardDialog.on');
    assert.deepEqual((await page.locator('#sheetBoard .bb-lb-tabs button').allTextContents()).map(t => t.trim()), ['Alle', 'Freunde']);
    await page.click('#sheetBoard [data-scope="friends"]');
    await page.waitForSelector('#sheetBoard [data-login]');      // Gast → Hinweis zum Anmelden
    await page.click('[data-close="boardDialog"]'); await page.waitForTimeout(250);
    // Einstellungen
    await page.click('#btnMenu');
    await page.click('label:has(#optReduced)');
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('bb-reduced')), true);
    await page.click('label:has(#optReduced)');
    await page.click('[data-close="menuDialog"]');
    step('Desktop: Maus-Ziehen, Tastatur (Zahl + Pfeile + Enter), Bestenliste nur über den Pokal (Alle/Freunde), Einstellungen');
    await ctx.close();
  }

  // ── Layouts ──────────────────────────────────────────────────────────────
  for (const [name, opts] of [['iPhone hoch', devices['iPhone 13']], ['iPhone quer', devices['iPhone 13 landscape']], ['iPad hoch', devices['iPad Pro 11']],
    ['iPad quer', devices['iPad Pro 11 landscape']], ['iPhone SE', devices['iPhone SE']], ['Desktop', { viewport: { width: 1280, height: 720 } }]]) {
    const { ctx, page } = await open(opts);
    const r = await page.evaluate(() => {
      const b = id => document.getElementById(id).getBoundingClientRect();
      return { vw: innerWidth, vh: innerHeight, board: b('board'), tray: b('tray'), hud: b('hud'), top: b('topbar'), sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, layout: document.getElementById('app').dataset.layout, mini: parseFloat(getComputedStyle(document.getElementById('app')).getPropertyValue('--mini')) };
    });
    const inside = x => x.left >= 0 && x.top >= 0 && x.right <= r.vw + 0.5 && x.bottom <= r.vh + 0.5;
    assert.ok(inside(r.board), `${name}: Spielfeld nicht vollständig sichtbar`); assert.ok(inside(r.tray), `${name}: Ablage abgeschnitten`); assert.ok(inside(r.hud), `${name}: Punkte abgeschnitten`);
    assert.ok(r.sw <= r.vw && r.sh <= r.vh, `${name}: Seite scrollt`);
    const overlap = (a, b) => !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
    assert.ok(!overlap(r.board, r.tray) && !overlap(r.board, r.hud) && !overlap(r.top, r.board), `${name}: Elemente überlappen`);
    assert.ok(r.board.width >= Math.min(r.vw, r.vh) * 0.55, `${name}: Spielfeld zu klein (${Math.round(r.board.width)} px)`);
    assert.ok(r.mini >= 10, `${name}: Blöcke in der Ablage zu klein`);
    console.log(`  · ${name} (${r.vw}×${r.vh}, ${r.layout}): Feld ${Math.round(r.board.width)} px, Ablage-Zelle ${r.mini} px`);
    await ctx.close();
  }
  step('Layouts: Feld vollständig sichtbar, nichts überlappt, kein Scrollen');

  // ── Account: Sync, zweites Gerät, Offline + Konflikt, Bestenliste ────────
  acc.code = await rpc('account_register', { p_username: acc.u, p_display_name: 'QA Boom', p_code: acc.code }); registered = true;
  const d1 = await open({ ...devices['iPhone 13'] }, acc);
  await d1.page.waitForFunction(() => window.BlockBoomGame.save.official === true, null, { timeout: 15000 });
  await playUntil(d1.page, 8);
  await d1.page.waitForFunction(() => { const s = window.BlockBoomGame.save; return s.synced === s.moves.length && document.getElementById('saveStatus').classList.contains('s-saved'); }, null, { timeout: 15000 });
  const one = await S(d1.page);
  let srv = await rpc('blockboom_state', { p_username: acc.u, p_code: acc.code });
  assert.equal(srv.current.id, one.save.gameId); assert.equal(srv.current.version, one.st.moves); assert.equal(srv.current.score, one.st.score);
  step(`Angemeldet: offizielle Partie, nach jedem Zug synchronisiert, Anzeige „Gespeichert“ (${one.st.score} Punkte)`);

  const d2 = await open({ ...devices['iPad Pro 11'] }, acc);
  await d2.page.waitForFunction(id => window.BlockBoomGame.save.gameId === id, one.save.gameId, { timeout: 15000 });
  const two = await S(d2.page);
  assert.deepEqual(two.st.board, one.st.board); assert.deepEqual(two.st.hand, one.st.hand);
  assert.equal(two.st.score, one.st.score); assert.equal(two.st.combo, one.st.combo);
  step('iPad (zweites Gerät): gleiche Belegung, gleiche Blöcke, gleiche Punkte und Combo – direkt weiterspielbar');

  // iPad spielt weiter, iPhone kommt zurück (Sichtbarkeitswechsel/Reload) → übernimmt ohne Konflikt
  await playUntil(d2.page, 3);
  await d2.page.waitForFunction(() => { const s = window.BlockBoomGame.save; return s.synced === s.moves.length; }, null, { timeout: 15000 });
  await d1.page.reload({ waitUntil: 'domcontentloaded' });
  await d1.page.waitForFunction(n => window.BlockBoomGame.save && window.BlockBoomGame.state.moves === n, (await S(d2.page)).st.moves, { timeout: 15000 });
  assert.equal(await d1.page.locator('#conflictDialog.on').count(), 0, 'Konflikt angezeigt, obwohl nichts verloren geht');
  step('Zurück auf dem iPhone: Fortschritt vom iPad übernommen (kein Konflikt, nichts überschrieben)');

  // Konflikt: iPhone offline weiter, iPad online anders weiter
  await d1.ctx.setOffline(true);
  await playUntil(d1.page, 2);
  await d1.page.waitForFunction(() => /offline|saving|error/.test(document.getElementById('saveStatus').className), null, { timeout: 8000 });
  await d2.page.reload({ waitUntil: 'domcontentloaded' });
  await d2.page.waitForFunction(() => window.BlockBoomGame.save && window.BlockBoomGame.save.official, null, { timeout: 15000 });
  await d2.page.waitForTimeout(500);
  await d2.page.evaluate(() => {                      // anderer Zug als auf dem iPhone: letzter statt erster passender Platz
    const g = window.BlockBoomGame, L = window.BlockBoomLogic;
    for (let k = 0; k < 2 && !g.state.over; k++) { const st = g.state; for (let s = 2; s >= 0; s--) if (st.hand[s] >= 0) { const p = L.placements(st.board, st.hand[s]); if (p.length) { const q = p[p.length - 1]; g.commit(s, q[0], q[1]); break; } } }
  });
  await d2.page.waitForFunction(() => { const s = window.BlockBoomGame.save; return s.synced === s.moves.length; }, null, { timeout: 15000 });
  await d1.ctx.setOffline(false);
  await d1.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await d1.page.waitForSelector('#conflictDialog.on', { timeout: 15000 });
  assert.equal(await d1.page.locator('#conflictLocal .bb-mini').count(), 1); assert.equal(await d1.page.locator('#conflictServer .bb-mini').count(), 1);
  step('Offline auf dem iPhone + anders weitergespielt auf dem iPad → Konfliktdialog mit beiden Ständen (nichts still überschrieben)');
  await d1.page.click('#conflictUseServer');
  await d1.page.waitForFunction(() => !document.getElementById('conflictDialog').classList.contains('on'));
  const srvState = (await S(d2.page)).st;
  const after = await S(d1.page);
  assert.deepEqual(after.st.board, srvState.board); assert.equal(after.st.score, srvState.score);
  step('Konflikt aufgelöst: Online-Stand gewählt, beide Geräte identisch');

  // Partie beenden → Rang + Bestenliste
  await playUntil(d1.page, 3000);
  await d1.page.waitForSelector('#overDialog.on', { timeout: 8000 });
  await d1.page.waitForFunction(() => /Rang/.test(document.getElementById('overRank').textContent), null, { timeout: 15000 });
  const fin = await S(d1.page);
  srv = await rpc('blockboom_state', { p_username: acc.u, p_code: acc.code });
  assert.equal(srv.player.best, fin.st.score, 'Server-Rekord ≠ angezeigte Punktzahl');
  // Bestenliste erscheint direkt im Game-Over-Fenster, inkl. eigenem Eintrag; Wechsel zu „Freunde“
  await d1.page.waitForSelector('#overBoardList .bb-lb-row.me', { timeout: 10000 });
  assert.match(await d1.page.locator('#overBoardList .bb-lb-row.me').first().textContent(), new RegExp(fin.st.score.toLocaleString('de-DE').replace('.', '\\.')));
  await d1.page.click('#overBoardList [data-scope="friends"]');
  await d1.page.waitForSelector('#overBoardList .bb-lb-row.me', { timeout: 10000 });
  step(`Game Over mit globalem Rang und Bestenliste (Alle → Freunde), Rekord ${fin.st.score} serverseitig bestätigt`);
  await d1.ctx.close(); await d2.ctx.close();
} finally {
  if (registered) { try { await rpc('account_delete', { p_username: acc.u, p_code: acc.code }); } catch (e) { console.warn('Aufräumen:', e.message); } }
  await browser.close();
}
assert.deepEqual(errors, [], 'JavaScript-Fehler im Browser:\n' + errors.join('\n'));
step('Keine JavaScript-Fehler; Test-Account gelöscht');
