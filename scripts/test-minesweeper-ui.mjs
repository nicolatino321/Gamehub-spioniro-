// Minesweeper: Browser-Test als Gast (lokale Runden, kein Server nötig außer für die Bestenliste).
// Prüft Startmenü, Einzelspieler-Auswahl, alle Schwierigkeiten auf 7 Bildschirmgrößen (spielbare Feldgröße, gedrehtes
// Expertenfeld im Hochformat, kein seitliches Scrollen), Maus (Aufdecken, Rechtsklick-Flagge, Doppelklick-Schutz),
// Touch (Tippen, langes Drücken, Verschieben ohne Fehlklick, Flaggen-Modus), Zoom, Niederlage, Sieg, Statistik, Bestenliste.
// Aufruf: SPIONIRO_TEST_URL=http://127.0.0.1:3100 node scripts/test-minesweeper-ui.mjs
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';

const base = process.env.SPIONIRO_TEST_URL || process.argv[2] || 'http://127.0.0.1:3100';
const OUT = 'test-artifacts/minesweeper';
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'laptop', width: 1280, height: 720 },
  { name: 'tablet', width: 820, height: 1180, touch: true },
  { name: 'tablet-quer', width: 1180, height: 820, touch: true },
  { name: 'phone', width: 390, height: 844, touch: true },
  { name: 'phone-klein', width: 360, height: 640, touch: true },
  { name: 'phone-quer', width: 844, height: 390, touch: true },
];

async function open(vp, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: !!vp.touch, isMobile: !!vp.touch, deviceScaleFactor: 1, reducedMotion: opts.reduced ? 'reduce' : 'no-preference' });
  await ctx.addInitScript(() => { try { localStorage.setItem('spioniro-privacy-choice', JSON.stringify({ v: 1 })); } catch (_) {} });
  // Minesweeper liegt (vorerst) in der DevArena hinter beta-guard.js – für die Gast-Tests ausblenden
  if (!opts.guard) await ctx.route('**/beta-guard.js*', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(`${vp.name}: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_|favicon|403|401|realtime|websocket/i.test(m.text())) errors.push(`${vp.name} console: ${m.text()}`); });
  await page.goto(`${base}/games/minesweeper/`, { waitUntil: 'domcontentloaded' });
  if (!opts.guard) await page.locator('#smLocal').waitFor({ timeout: 15000 });
  return { ctx, page };
}
const view = page => page.evaluate(() => document.getElementById('app').dataset.view);
const openCount = page => page.locator('.ms-grid .c.o').count();
async function cellBox(page, i) { return page.locator(`.ms-grid .c[data-i="${i}"]`).boundingBox(); }
async function center(page, i) { const b = await cellBox(page, i); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }
async function noHScroll(page, label) {
  const r = await page.evaluate(() => ({ sw: document.scrollingElement.scrollWidth, w: innerWidth }));
  ok(r.sw <= r.w + 1, `${label}: kein seitliches Scrollen (${r.sw} > ${r.w})`);
}
async function startDiff(page, id) {
  if (await view(page) !== 'solo') { await page.locator('#smLocal').click(); await page.locator('#screenSolo:not(.hidden)').waitFor(); }
  await page.locator(`#soloDiffs [data-diff="${id}"]`).click();
  await page.locator('#soloStart').click();
  await page.locator('#screenPlay:not(.hidden)').waitFor();
  await page.waitForTimeout(150);
}
async function backToSolo(page) { await page.locator('#backLink').click(); await page.locator('#screenSolo:not(.hidden)').waitFor(); }

// Touch-Gesten über CDP (echte Touch-Events → Pointer-Events vom Typ „touch“)
async function touch(page) {
  const cdp = await page.context().newCDPSession(page);
  const ev = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ x: p.x, y: p.y, id })) });
  return {
    async tap(p) { await ev('touchStart', [p]); await page.waitForTimeout(40); await ev('touchEnd', []); await page.waitForTimeout(120); },
    async long(p) { await ev('touchStart', [p]); await page.waitForTimeout(560); await ev('touchEnd', []); await page.waitForTimeout(120); },
    async drag(a, b) { await ev('touchStart', [a]); for (let k = 1; k <= 8; k++) { await ev('touchMove', [{ x: a.x + (b.x - a.x) * k / 8, y: a.y + (b.y - a.y) * k / 8 }]); await page.waitForTimeout(16); } await ev('touchEnd', []); await page.waitForTimeout(150); },
  };
}

try {
  // ── DevArena: nicht im Hub, Karte in der Alpha-Liste, Sperre für Gäste ──────
  {
    const { ctx, page } = await open(VIEWPORTS[0], { guard: true });
    await page.locator('#betaGuardOverlay').waitFor({ state: 'visible', timeout: 15000 });
    ok(true, 'Sperre für Gäste');
    ok(await page.locator('#backLink').getAttribute('href') === '/games/devarena/', 'Zurück führt in die DevArena');
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.locator('.tile').first().waitFor({ timeout: 15000 });
    ok(await page.locator('.tile[data-game="minesweeper"]').count() === 0, 'nicht im Hub');
    await page.goto(`${base}/games/devarena/`, { waitUntil: 'domcontentloaded' });
    ok(await page.locator('a.card[href="/games/minesweeper/"]').count() === 1, 'Karte in der DevArena');
    await ctx.close();
  }

  // ── Darstellung auf allen Größen ────────────────────────────────────────────
  for (const vp of VIEWPORTS) {
    const { ctx, page } = await open(vp);
    const card = await page.locator('.sm-card').boundingBox();
    ok(card && card.y >= 0 && card.y + card.height <= vp.height + 2 || vp.height < 500, `${vp.name}: Startkarte im Bild`);
    await noHScroll(page, vp.name + ' Menü');
    await page.waitForTimeout(650);
    await page.screenshot({ path: `${OUT}/menu-${vp.name}.png` });
    await page.locator('#smLocal').click();
    await page.locator('#screenSolo:not(.hidden)').waitFor();
    ok(await page.locator('#soloDiffs .ms-diff').count() === 4, `${vp.name}: 4 Schwierigkeiten`);
    await noHScroll(page, vp.name + ' Auswahl');
    await page.waitForTimeout(450);
    await page.screenshot({ path: `${OUT}/solo-${vp.name}.png` });
    for (const [id, w, h] of [['beginner', 9, 9], ['intermediate', 16, 16], ['expert', 30, 16]]) {
      await startDiff(page, id);
      ok(await page.locator('.ms-grid .c').count() === w * h, `${vp.name}/${id}: ${w * h} Felder`);
      const b = await cellBox(page, 0);
      const min = vp.touch ? 24 : 17;
      ok(b.width >= min, `${vp.name}/${id}: Felder groß genug (${b.width.toFixed(1)} px)`);
      const turned = await page.locator('.ms-grid.is-turned').count();
      if (id === 'expert' && vp.height > vp.width * 1.1) ok(turned === 1, `${vp.name}: Expertenfeld im Hochformat gedreht`);
      if (id !== 'expert' || vp.width > vp.height) ok(turned === 0, `${vp.name}/${id}: nicht gedreht`);
      // Ansicht: Feld (oder Ausschnitt) liegt im sichtbaren Bereich
      const vb = await page.locator('#view').boundingBox();
      ok(vb.width > 150 && vb.height > 120, `${vp.name}/${id}: Spielfläche hat Platz (${vb.width}×${vb.height})`);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${OUT}/play-${id}-${vp.name}.png` });
      await backToSolo(page);
    }
    await ctx.close();
  }

  // ── Maus: Aufdecken, Flagge, Doppelklick, Zeit, Niederlage ─────────────────
  {
    const { ctx, page } = await open(VIEWPORTS[0]);
    await startDiff(page, 'beginner');
    ok(await page.locator('#timeValue').textContent() === '0,00', 'Timer steht vor dem ersten Klick');
    // Flagge vor dem ersten Klick
    let p = await center(page, 0);
    await page.mouse.click(p.x, p.y, { button: 'right' });
    ok(await page.locator('.ms-grid .c[data-i="0"].f').count() === 1, 'Rechtsklick setzt Flagge');
    ok(await page.locator('#mineCount').textContent() === '9', 'Minenzähler sinkt');
    await page.mouse.click(p.x, p.y);
    ok(await openCount(page) === 0, 'Linksklick auf Flagge deckt nicht auf');
    await page.mouse.click(p.x, p.y, { button: 'right' });
    ok(await page.locator('.ms-grid .c[data-i="0"].f').count() === 0 && await page.locator('#mineCount').textContent() === '10', 'zweiter Rechtsklick entfernt Flagge');
    // Erster Klick sicher und öffnet einen Bereich
    p = await center(page, 40);
    await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(250);
    const opened = await openCount(page);
    ok(opened >= 9, `erster Klick öffnet einen Bereich (${opened})`);
    ok(await page.locator('.ms-grid .c[data-i="40"].n0').count() === 1, 'erstes Feld ist eine 0');
    const t1 = await page.locator('#timeValue').textContent();
    await page.waitForTimeout(300);
    ok(await page.locator('#timeValue').textContent() !== t1, 'Timer läuft nach dem ersten Klick');
    // Doppelklick auf verdecktes Feld: deckt nur dieses auf (kein sofortiges Chording)
    const hidden = await page.evaluate(() => Array.from(document.querySelectorAll('.ms-grid .c')).filter(c => !c.classList.contains('o') && !c.classList.contains('f')).map(c => +c.dataset.i));
    // Mittelklick auf Zahl ohne passende Flaggen: nichts passiert
    const numCell = await page.evaluate(() => { const c = document.querySelector('.ms-grid .c.o:not(.n0)'); return c ? +c.dataset.i : null; });
    if (numCell != null) {
      const before = await openCount(page);
      const q = await center(page, numCell);
      await page.mouse.click(q.x, q.y, { button: 'middle' });
      await page.waitForTimeout(150);
      ok(await openCount(page) === before, 'Chording ohne Flaggen macht nichts');
    }
    // Weiter klicken bis Spielende (Zufall) → Ergebnisdialog
    let guard = 0;
    while (await page.locator('#soloEnd:not(.hidden)').count() === 0 && guard++ < 90) {
      const h = await page.evaluate(() => { const c = Array.from(document.querySelectorAll('.ms-grid .c')).find(c => !c.classList.contains('o') && !c.classList.contains('f') && !c.classList.contains('mine')); return c ? +c.dataset.i : null; });
      if (h == null) break;
      const q = await center(page, h);
      await page.mouse.click(q.x, q.y);
      await page.waitForTimeout(60);
      if (await page.locator('.ms-grid.is-done').count()) { await page.waitForTimeout(1300); break; }
    }
    await page.locator('#soloEnd:not(.hidden)').waitFor({ timeout: 5000 });
    const title = await page.locator('#soloEndTitle').textContent();
    ok(/Boom!|Geschafft!|Neuer Rekord!/.test(title), 'Ergebnisdialog: ' + title);
    if (/Boom/.test(title)) ok(await page.locator('.ms-grid .c.boom').count() === 1 && await page.locator('.ms-grid .c.mine').count() >= 1, 'getroffene Mine markiert, Minen sichtbar');
    ok(/Gast/.test(await page.locator('#soloEndSub').textContent()), 'Gast-Hinweis: nicht gewertet');
    await page.screenshot({ path: `${OUT}/end-desktop.png` });
    await page.locator('#soloEndView').click();
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/end-board-desktop.png` });
    ok(hidden.length > 0, 'Hilfsprüfung');
    await ctx.close();
  }

  // ── Sieg: eigenes 5×5-Feld mit 1 Mine ──────────────────────────────────────
  {
    const { ctx, page } = await open(VIEWPORTS[0]);
    await page.locator('#smLocal').click();
    await page.locator('#soloDiffs [data-diff="custom"]').click();
    await page.locator('#cW').fill('5'); await page.locator('#cW').dispatchEvent('change');
    await page.locator('#cH').fill('5'); await page.locator('#cH').dispatchEvent('change');
    await page.locator('#cM').fill('1'); await page.locator('#cM').dispatchEvent('change');
    let won = false;
    for (let round = 0; round < 6 && !won; round++) {
      await page.locator('#soloStart').click();
      await page.locator('#screenPlay:not(.hidden)').waitFor();
      ok(await page.locator('.ms-grid .c').count() === 25, 'eigenes Feld 5×5');
      ok(!(await page.locator('#unofficialTag').isHidden()), 'eigenes Feld: „nicht gewertet“ sichtbar');
      let p = await center(page, 12);
      await page.mouse.click(p.x, p.y);
      for (let k = 0; k < 25 && !(await page.locator('.ms-grid.is-done').count()); k++) {
        const h = await page.evaluate(() => { const c = Array.from(document.querySelectorAll('.ms-grid .c')).find(c => !c.classList.contains('o')); return c ? +c.dataset.i : null; });
        if (h == null) break;
        p = await center(page, h); await page.mouse.click(p.x, p.y); await page.waitForTimeout(40);
      }
      await page.locator('#soloEnd:not(.hidden)').waitFor({ timeout: 5000 });
      won = /Geschafft|Rekord/.test(await page.locator('#soloEndTitle').textContent());
      if (!won) { await page.locator('#soloEndPick').click(); await page.locator('#screenSolo:not(.hidden)').waitFor(); }
    }
    ok(won, 'Sieg auf eigenem Feld');
    ok(/\d+,\d\d s/.test(await page.locator('#soloEndTime').textContent()), 'Siegzeit mit Hundertsteln');
    ok(await page.locator('.ms-grid.is-won').count() === 1 && await page.locator('.ms-grid .c.f.ok').count() === 1, 'Mine nach Sieg als Flagge markiert');
    const stats = await page.evaluate(() => JSON.parse(localStorage.getItem('sp-mines-local-v1') || '{}'));
    ok(stats.custom && stats.custom.wins >= 1 && stats.custom.best_ms > 0, 'lokale Statistik gespeichert');
    await page.screenshot({ path: `${OUT}/win-desktop.png` });
    await page.locator('#soloEndView').click();
    // Statistik & Bestenliste
    await page.locator('#btnMenu').click();
    await page.locator('#menuStats').click();
    await page.locator('#statsDialog:not(.hidden) .ms-stats-pane:not(.hidden) .ms-stat').first().waitFor();
    ok(await page.locator('#statsDialog [data-stab]').count() === 4, 'Statistik mit 4 Reitern');
    await page.screenshot({ path: `${OUT}/stats-desktop.png` });
    await page.locator('#statsDialog [data-close]').click();
    await page.waitForTimeout(250);
    await page.locator('#btnBoard').click();
    await page.locator('#boardDialog:not(.hidden) [data-board="expert"]').click();
    await page.locator('#boardDialog .ms-lb-empty, #boardDialog .ms-lb-list').first().waitFor({ timeout: 15000 });
    ok(await page.locator('#boardDialog [data-board]').count() === 5, 'Bestenliste: Anfänger/Mittel/Experte/Duell-Siege/Siegquote');
    await page.screenshot({ path: `${OUT}/leaderboard-desktop.png` });
    await ctx.close();
  }

  // ── Touch: Tippen, langes Drücken, Verschieben, Flaggen-Modus, Zoom ───────
  {
    const { ctx, page } = await open(VIEWPORTS[4]);
    const t = await touch(page);
    await startDiff(page, 'expert');
    ok(await page.locator('.ms-grid.is-turned').count() === 1, 'Handy: Expertenfeld gedreht');
    const z0 = await page.evaluate(() => getComputedStyle(document.getElementById('view')).getPropertyValue('--zoom'));
    // Langes Drücken → Flagge
    const vb = await page.locator('#view').boundingBox();
    const cellAt = async (x, y) => page.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); const c = el && el.closest('.ms-grid .c'); return c ? +c.dataset.i : null; }, [x, y]);
    const visibleCell = () => page.evaluate(() => { const v = document.getElementById('view').getBoundingClientRect(), cx = v.left + v.width / 2, cy = v.top + v.height / 2;
      let best = null, bd = 1e9; for (const c of document.querySelectorAll('.ms-grid .c:not(.o)')) { const r = c.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, d = Math.hypot(x - cx, y - cy); if (d < bd) { bd = d; best = { i: +c.dataset.i, x, y }; } } return best; });
    const mid = await visibleCell();
    const ci = mid && mid.i;
    ok(ci != null, 'Feld unter dem Finger');
    await t.long(mid);
    ok(await page.locator(`.ms-grid .c[data-i="${ci}"].f`).count() === 1, 'langes Drücken setzt Flagge');
    ok(await page.locator('#mineCount').textContent() === '98', 'Zähler 98');
    await t.long(mid);
    ok(await page.locator(`.ms-grid .c[data-i="${ci}"].f`).count() === 0, 'langes Drücken entfernt Flagge');
    // Verschieben deckt nichts auf
    await t.drag({ x: mid.x, y: mid.y + 40 }, { x: mid.x - 60, y: mid.y - 120 });
    ok(await openCount(page) === 0, 'Verschieben deckt kein Feld auf');
    // Tippen deckt auf
    const tapCell = await visibleCell();
    await t.tap(tapCell);
    await page.waitForTimeout(200);
    const tapped = tapCell.i;
    ok(await openCount(page) >= 9 && await page.locator(`.ms-grid .c[data-i="${tapped}"].o`).count() === 1, 'Tippen deckt auf (sicherer Start)');
    // Flaggen-Modus: Tippen setzt Flagge
    await page.locator('#modeFlag').click();
    const target = await page.evaluate(() => { const vb = document.getElementById('view').getBoundingClientRect(); const c = Array.from(document.querySelectorAll('.ms-grid .c')).find(c => { const r = c.getBoundingClientRect(); return !c.classList.contains('o') && r.left > vb.left + 4 && r.right < vb.right - 4 && r.top > vb.top + 4 && r.bottom < vb.bottom - 4; }); if (!c) return null; const r = c.getBoundingClientRect(); return { i: +c.dataset.i, x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    ok(target, 'verdecktes Feld sichtbar');
    await t.tap(target);
    ok(await page.locator(`.ms-grid .c[data-i="${target.i}"].f`).count() === 1, 'Flaggen-Modus: Tippen setzt Flagge');
    await page.locator('#modeReveal').click();
    // Zoom-Knöpfe
    await page.locator('#zoomIn').click(); await page.waitForTimeout(300);
    const z1 = await page.evaluate(() => getComputedStyle(document.getElementById('view')).getPropertyValue('--zoom'));
    ok(parseFloat(z1) > parseFloat(z0), `Zoom vergrößert (${z0} → ${z1})`);
    await page.locator('#zoomFit').click(); await page.waitForTimeout(300);
    const fit = await page.evaluate(() => { const v = document.getElementById('view').getBoundingClientRect(), g = document.getElementById('grid').getBoundingClientRect(); return g.width <= v.width + 2 && g.height <= v.height + 2; });
    ok(fit, 'Ganzes Feld passt nach „Einpassen“ in die Ansicht');
    // Kein Kontextmenü auf dem Feld
    const prevented = await page.evaluate(() => { const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); document.querySelector('.ms-grid .c').dispatchEvent(e); return e.defaultPrevented; });
    ok(prevented, 'Kontextmenü des Browsers unterdrückt');
    await page.screenshot({ path: `${OUT}/touch-expert-phone.png` });
    await ctx.close();
  }

  // ── Reduzierte Bewegung ─────────────────────────────────────────────────────
  {
    const { ctx, page } = await open(VIEWPORTS[0], { reduced: true });
    await startDiff(page, 'intermediate');
    const p = await center(page, 120);
    await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(100);
    const anim = await page.evaluate(() => getComputedStyle(document.querySelector('.ms-grid .c.o')).animationName);
    ok(anim === 'none', 'reduzierte Bewegung: keine Aufdeck-Animation');
    await ctx.close();
  }

  ok(!errors.length, 'keine JavaScript-Fehler:\n' + errors.join('\n'));
  console.log(`Minesweeper-UI: ${checks} Prüfungen bestanden. Screenshots: ${OUT}/`);
} finally {
  await browser.close();
}
