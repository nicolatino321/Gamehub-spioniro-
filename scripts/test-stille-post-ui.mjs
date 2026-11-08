// Browser-Test „Bilder-Stille-Post“: drei echte Clients (Desktop-Host, Smartphone, Tablet) gegen das Live-Backend.
// Prüft Lobby (Link-Beitritt, Bereitschaft, Host-Einstellungen), Startsatz → Zeichnen → Beschreiben mit echten
// Eingaben, Sichtbarkeit (nur der letzte Beitrag), Reconnect beim Zeichnen (Neuladen stellt den Entwurf wieder her),
// synchrone Auflösung auf allen drei Geräten, Endstand/Geschichte ansehen, zweite Partie mit Zeitablauf
// („Jetzt weitergeben“ → automatische Abgabe des aktuellen Stands), Layout ohne Querscrollen.
// Startet einen eigenen Server auf Port 3100 (Port 3000 = Live-Server des Nutzers).
// Aufruf: node scripts/test-stille-post-ui.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const PORT = Number(process.env.TEL_TEST_PORT || 3100);
const base = `http://127.0.0.1:${PORT}`;
const server = spawn(process.execPath, ['scripts/serve-local.mjs', String(PORT)], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 40; i++) { try { if ((await fetch(base + '/games/stille-post/')).ok) break; } catch (_) {} await sleep(150); }
mkdirSync('test-artifacts', { recursive: true });
const step = m => console.log('✓ ' + m);
const run = Date.now().toString(36);
const NAMES = { host: 'QA Host', phone: 'QA Handy', tablet: 'QA Tablet' };

async function makeClient(browser, who, opts) {
  const context = await browser.newContext({ serviceWorkers: 'block', ...opts });
  const uid = `00000000-0000-4000-8000-${run.padStart(10, '0').slice(-10)}${{ host: '01', phone: '02', tablet: '03' }[who]}`;
  await context.addInitScript(([u, name]) => {
    localStorage.setItem('spioniroAccountUsername', 'qa_tel_' + u.slice(-4));
    localStorage.setItem('spioniroAccountCode', 'AB12');
    localStorage.setItem('spioniroAccountSnapshot', JSON.stringify({ user_id: u, username: 'qa_tel', display_name: name, avatar: '', highscores: {} }));
  }, [uid, NAMES[who]]);
  await context.route('**/rest/v1/rpc/account_login', r => r.abort());
  await context.route('**/rest/v1/rpc/social_*', r => r.abort());
  await context.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '[class*="toast"]{display:none!important}'; document.head.appendChild(st); }));
  await context.route('https://fonts.googleapis.com/**', r => r.abort());
  await context.route('https://fonts.gstatic.com/**', r => r.abort());
  const page = await context.newPage();
  page.on('pageerror', e => console.error(`[${who}] Seitenfehler:`, e.message));
  return { context, page, who };
}
const S = (page, fn, arg) => page.evaluate(fn, arg);
const state = page => S(page, () => window.__tel?.state || {});
async function waitFor(page, fn, arg, what, timeout = 15000) {
  try { await page.waitForFunction(fn, arg, { timeout, polling: 150 }); }
  catch (e) { throw new Error(`Zeitüberschreitung: ${what} (${JSON.stringify(await state(page)).slice(0, 400)})`); }
}
async function strokeOn(page, from, to) {
  const box = await page.locator('#pad').boundingBox();
  const p = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
  await page.mouse.move(...p(...from)); await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(...p(from[0] + (to[0] - from[0]) * i / 12, from[1] + (to[1] - from[1]) * i / 12));
  await page.mouse.up();
}
const pixelAt = (page, sel, fx, fy) => S(page, ([s, x, y]) => { const c = document.querySelector(s); const d = c.getContext('2d').getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data; return [d[0], d[1], d[2]]; }, [sel, fx, fy]);
// Apple Pencil simulieren (Pointer Events mit pointerType „pen“). palm: zuerst liegt ein Handballen (touch) auf.
async function penStroke(page, from, to, { palm = false, type = 'pen' } = {}) {
  await S(page, ([from, to, palm, type]) => {
    const c = document.querySelector('#pad'), r = c.getBoundingClientRect();
    const at = (fx, fy) => ({ clientX: r.left + r.width * fx, clientY: r.top + r.height * fy });
    const fire = (t, id, kind, p, tgt) => (tgt || c).dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, pointerId: id, pointerType: kind, isPrimary: true, buttons: t === 'pointerup' ? 0 : 1, pressure: 0.5, ...p }));
    if (palm) fire('pointerdown', 41, 'touch', at(0.5, 0.95));
    fire('pointerdown', 42, type, at(...from));
    for (let i = 1; i <= 24; i++) { fire('pointermove', 42, type, at(from[0] + (to[0] - from[0]) * i / 24, from[1] + (to[1] - from[1]) * i / 24)); if (palm && i % 6 === 0) fire('pointermove', 41, 'touch', at(0.5 + i / 400, 0.95)); }
    fire('pointerup', 42, type, at(...to), window);
    if (palm) fire('pointerup', 41, 'touch', at(0.5, 0.95), window);
  }, [from, to, palm, type]);
}
const noHScroll = page => S(page, () => document.documentElement.scrollWidth <= innerWidth + 1);
const visible = (page, sel) => page.locator(sel).isVisible();
// iPad-Bildschirmtastatur simulieren: Safari verkleinert nur den sichtbaren Bereich (visualViewport), nicht die Seite.
// Prüft, dass Eingabefeld und „Fertig“ beim Tippen über der Tastatur sichtbar sind.
async function keyboardCheck(page, input, button, what, shot) {
  const VH = 480;
  await S(page, h => { Object.defineProperty(window.visualViewport, 'height', { configurable: true, get: () => h }); }, VH);
  await page.locator(input).tap(); await sleep(800);
  const g = await S(page, ([i, b]) => { const r = s => document.querySelector(s).getBoundingClientRect().toJSON(); return { kb: document.documentElement.classList.contains('kb-open'), focus: document.activeElement?.id, input: r(i), btn: r(b), frame: r('#descFrame') }; }, [input, button]);
  assert.ok(g.kb && g.focus === input.slice(1), `${what}: Tastatur-Modus aktiv ` + JSON.stringify(g));
  assert.ok(g.input.top >= 0 && g.input.bottom <= VH && g.btn.top >= 0 && g.btn.bottom <= VH, `${what}: Eingabefeld und „Fertig“ über der Tastatur ` + JSON.stringify(g));
  await page.keyboard.type('Test');
  assert.ok((await page.locator(input).inputValue()).endsWith('Test'), `${what}: Tippen kommt an`);
  if (shot) await page.screenshot({ path: shot, clip: { x: 0, y: 0, width: page.viewportSize().width, height: VH } });
  await page.locator(input).fill('');
  await S(page, () => { document.activeElement.blur(); delete window.visualViewport.height; }); await sleep(500);
  assert.ok(!(await S(page, () => document.documentElement.classList.contains('kb-open'))), `${what}: Tastatur-Modus endet`);
  return g;
}

const browser = await chromium.launch({ headless: true });
let clients = [];
try {
  const host = await makeClient(browser, 'host', { viewport: { width: 1366, height: 820 } });
  const phone = await makeClient(browser, 'phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const tablet = await makeClient(browser, 'tablet', { viewport: { width: 820, height: 1180 }, hasTouch: true });
  clients = [host, phone, tablet];
  const [H, P, T] = clients.map(c => c.page);

  // ── Lobby ──────────────────────────────────────────────────────────
  await H.goto(base + '/games/stille-post/', { waitUntil: 'domcontentloaded' });
  await H.locator('#smCreate').click();
  await H.locator('#lobby').waitFor({ state: 'visible' });
  const code = (await H.locator('#lobbyCode').innerText()).trim();
  assert.match(code, /^[A-Z2-9]{6}$/, 'Raumcode');
  for (const pg of [P, T]) { await pg.goto(`${base}/games/stille-post/?join=${code}`, { waitUntil: 'domcontentloaded' }); await pg.locator('#lobby').waitFor({ state: 'visible' }); }
  await waitFor(H, () => document.querySelectorAll('#lobbyPlayers .lp').length === 3, null, 'drei Spieler in der Host-Lobby');
  assert.ok(await P.locator('[data-draw="60"]').isDisabled(), 'Gast kann Einstellungen nicht ändern');
  await P.locator('#readyBtn').click();
  await waitFor(H, () => document.querySelectorAll('#lobbyPlayers .tag--ready').length === 1, null, 'Bereitschaft beim Host sichtbar');
  await H.locator('[data-text="30"]').click();
  await H.locator('#setVoting').click();
  await H.locator('#setPresent').click();
  await waitFor(T, () => document.querySelector('[data-text="30"]').classList.contains('is-on') && document.querySelector('#setVoting').getAttribute('aria-checked') === 'true' && document.querySelector('#setPresent').getAttribute('aria-checked') === 'true', null, 'Einstellungen beim Gast');
  assert.equal((await H.locator('.brand').innerText()).trim(), 'Bilderpost', 'Name „Bilderpost“');
  assert.ok(await noHScroll(P), 'Handy-Lobby ohne Querscrollen');
  await H.screenshot({ path: 'test-artifacts/stille-post-lobby-desktop.png' });
  await P.screenshot({ path: 'test-artifacts/stille-post-lobby-mobile.png', fullPage: true });
  step(`Lobby ${code}: Beitritt per Link, Bereitschaft, Host-Einstellungen synchron`);

  // ── Startsatz ──────────────────────────────────────────────────────
  await H.locator('#startBtn').click();
  for (const pg of [H, P, T]) await waitFor(pg, () => !document.querySelector('#countdown').classList.contains('hidden'), null, 'Countdown');
  for (const pg of [H, P, T]) await waitFor(pg, () => !document.querySelector('#taskWrite').classList.contains('hidden') && document.querySelector('#countdown').classList.contains('hidden'), null, 'Startsatz-Eingabe', 12000);
  const sentences = { host: `Ein Pinguin fährt Motorrad ${run}`, phone: `Oma tanzt mit einem Dino ${run}`, tablet: `Ein Hund frisst eine Wolke ${run}` };
  const pid = {};
  for (const c of clients) pid[c.who] = await S(c.page, () => window.__tel.room.pid);
  await P.screenshot({ path: 'test-artifacts/stille-post-write-mobile.png' });
  for (const c of clients.slice(0, 2)) {
    await c.page.locator('#writeInput').fill(sentences[c.who]);
    if (c.who === 'phone') await c.page.locator('#writeDone').tap(); else await c.page.locator('#writeDone').click();
  }
  await waitFor(H, () => !document.querySelector('#taskWait').classList.contains('hidden'), null, 'Wartebildschirm nach Abgabe');
  // Wer fertig ist, kann die Zeit der anderen nicht verkürzen
  assert.ok(await H.locator('#forceBtn').isHidden(), 'Host kann mit Zeitlimit die Runde abkürzen');
  // „Fertig“ zurücknehmen (wie Gartic Phone): Host ändert seinen Satz und gibt erneut ab
  await waitFor(H, () => !document.querySelector('#editBtn').classList.contains('hidden'), null, '„Doch noch ändern“ sichtbar');
  await H.locator('#editBtn').click();
  await waitFor(H, () => !document.querySelector('#taskWrite').classList.contains('hidden'), null, 'nach „Doch noch ändern“ wieder im Eingabefeld');
  assert.equal(await H.locator('#writeInput').inputValue(), sentences.host, 'Satz nach Zurücknehmen verloren');
  assert.ok(!(await state(H)).done?.[await S(H, () => window.__tel.room.pid)], 'Host noch als fertig markiert');
  sentences.host = `Ein Pinguin fährt Fahrrad ${run}`;
  await H.locator('#writeInput').fill(sentences.host); await H.locator('#writeDone').click();
  await waitFor(H, () => !document.querySelector('#taskWait').classList.contains('hidden'), null, 'Wartebildschirm nach erneuter Abgabe');
  step('„Doch noch ändern“: Abgabe zurückgenommen, Text bleibt erhalten, geändert erneut abgegeben');
  // Apple Pencil auf dem Textfeld: kein Scribble, das Feld wird fokussiert (→ normale Tastatur)
  await S(T, () => {
    const i = document.querySelector('#writeInput'); i.blur();
    const r = i.getBoundingClientRect(), x = r.left + 20, y = r.top + 10;
    i.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 77, pointerType: 'pen', clientX: x, clientY: y }));
    i.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 77, pointerType: 'pen', clientX: x, clientY: y }));
  });
  assert.equal(await S(T, () => document.activeElement?.id), 'writeInput', 'Stift-Tippen fokussiert das Textfeld nicht');
  await S(T, () => document.activeElement?.blur());
  const dlBefore = Number((await state(H)).deadline), nowBefore = await S(H, () => window.__tel.now());
  await keyboardCheck(T, '#writeInput', '#writeDone', 'iPad Startsatz', 'test-artifacts/stille-post-keyboard-write-tablet.png');
  await T.locator('#writeInput').fill(sentences.tablet);
  const tDone = Date.now();
  await T.locator('#writeDone').tap();
  for (const c of clients) await waitFor(c.page, () => window.__tel.state.phase === 'draw' && !document.querySelector('#taskDraw').classList.contains('hidden'), null, `${c.who}: Zeichenphase`, 15000);
  const waited = Date.now() - tDone;
  assert.ok(waited < 4000, `nach der letzten Abgabe sofort weiter (${waited} ms)`);
  assert.ok(dlBefore - nowBefore > 15000, 'Zeit war noch lange nicht abgelaufen');
  step(`Startsatz: Wer fertig ist, wartet (kein Abkürzen); nach der letzten Abgabe sofort weiter (${waited} ms)`);

  // ── Zeichnen: nur der letzte Satz sichtbar ─────────────────────────
  const order = (await state(H)).order, whoOf = id => Object.keys(pid).find(k => pid[k] === id);
  for (const c of clients) {
    const pos = order.indexOf(pid[c.who]), story = ((pos - 1) % 3 + 3) % 3, author = whoOf(order[story]);
    assert.notEqual(author, c.who, 'eigener Satz zum Zeichnen');
    assert.equal((await c.page.locator('#drawPrompt').innerText()).trim(), sentences[author], `${c.who} zeichnet den Satz von ${author}`);
    const body = await c.page.locator('#play').innerText();
    for (const k of Object.keys(sentences)) if (k !== author) assert.ok(!body.includes(sentences[k]), `${c.who} sieht fremden Satz von ${k}`);
  }
  assert.equal((await H.locator('#drawDone').innerText()).trim(), 'Fertig', 'Knopf heißt „Fertig“');
  // Tablet: dieselbe Werkzeugleiste wie am PC (Farben und Strichstärken direkt sichtbar), nur kleiner; Handy kompakt
  for (const pg of [H, T]) {
    const tb = await S(pg, () => ({ swatch: document.querySelector('.swatch').getBoundingClientRect().width, swatchVisible: !!document.querySelector('.swatch').offsetParent, sizes: getComputedStyle(document.querySelector('#sizePop')).display, colorNow: getComputedStyle(document.querySelector('#colorNow')).display, toolsW: document.querySelector('#tools').getBoundingClientRect().width, padW: document.querySelector('#padWrap').getBoundingClientRect().width, doneTop: document.querySelector('#drawDone').getBoundingClientRect().top, toolsTop: document.querySelector('#tools').getBoundingClientRect().top }));
    assert.ok(tb.swatchVisible && tb.sizes === 'grid' && tb.colorNow === 'none', 'PC-Werkzeugleiste: ' + JSON.stringify(tb));
    assert.ok(tb.toolsW > tb.padW * 0.7 && Math.abs(tb.doneTop - tb.toolsTop) < 2, 'breite Leiste, „Fertig“ daneben: ' + JSON.stringify(tb));
  }
  assert.ok(await S(T, () => document.querySelector('.swatch').getBoundingClientRect().width) < await S(H, () => document.querySelector('.swatch').getBoundingClientRect().width), 'Tablet-Leiste kleiner als am PC');
  assert.ok(await S(P, () => getComputedStyle(document.querySelector('#colorNow')).display !== 'none' && !document.querySelector('.swatch').offsetParent), 'Handy: kompakte Leiste');
  const fit = await S(P, () => { const r = document.querySelector('#padWrap').getBoundingClientRect(); return { w: r.width, h: r.height, vw: innerWidth }; });
  assert.ok(fit.w > fit.vw * 0.8 && Math.abs(fit.w / fit.h - 1.6) < 0.03, 'Handy: breite Zeichenfläche über die volle Breite: ' + JSON.stringify(fit));
  // Aufbau: Satz oben, breite Fläche, Werkzeuge und „Zeichnung fertig“ darunter
  for (const c of clients) {
    const g = await S(c.page, () => { const r = s => document.querySelector(s).getBoundingClientRect().toJSON(); return { prompt: r('.d-prompt'), pad: r('#padWrap'), tools: r('#tools'), done: r('#drawDone'), vh: innerHeight }; });
    assert.ok(g.prompt.bottom <= g.pad.top + 1 && g.pad.bottom <= g.tools.top + 1 && g.pad.bottom <= g.done.top + 1, `${c.who}: Satz oben, Werkzeuge unter der Fläche ` + JSON.stringify(g));
    assert.ok(g.pad.width > g.pad.height * 1.5, `${c.who}: breites Bild`);
    assert.ok(g.done.bottom <= g.vh + 1, `${c.who}: „Zeichnung fertig“ ohne Scrollen sichtbar ` + JSON.stringify(g));
  }
  assert.ok(await noHScroll(P) && await noHScroll(T), 'Zeichnen ohne Querscrollen');
  // Host: Pinsel, Farbe, Größe, Rückgängig/Wiederherstellen, Fülleimer
  await H.locator('[data-color="#e02424"]').click();
  await H.locator('[data-size="20"]').click();
  await strokeOn(H, [0.2, 0.3], [0.8, 0.3]);
  assert.ok((await pixelAt(H, '#pad', 0.5, 0.3))[0] > 180, 'roter Strich');
  await H.locator('[data-act="undo"]').click();
  assert.deepEqual(await pixelAt(H, '#pad', 0.5, 0.3), [255, 255, 255], 'Rückgängig');
  await H.locator('[data-act="redo"]').click();
  assert.ok((await pixelAt(H, '#pad', 0.5, 0.3))[0] > 180, 'Wiederherstellen');
  await H.locator('[data-tool="fill"]').click(); await H.locator('[data-color="#2f6dff"]').click();
  await H.locator('#pad').click({ position: { x: 30, y: 30 } });
  assert.ok((await pixelAt(H, '#pad', 0.05, 0.9))[2] > 200, 'Fülleimer');
  // Handy (Finger) und Tablet zeichnen; Tablet lädt mitten im Zeichnen neu (Reconnect)
  await strokeOn(P, [0.2, 0.2], [0.8, 0.8]);
  // iPad mit Apple Pencil: Handballen liegt zuerst auf → trotzdem ein durchgehender Stift-Strich (keine Punkte)
  await penStroke(T, [0.1, 0.5], [0.9, 0.5], { palm: true });
  const penOps = await S(T, () => window.__tel.pad.drawing().ops);
  assert.equal(penOps.length, 1, 'Handballen hat mitgemalt oder Stift-Strich zerrissen: ' + JSON.stringify(penOps.map(o => o.p && o.p.length)));
  assert.ok(penOps[0].p.length >= 30, 'Stift-Strich besteht nur aus wenigen Punkten');
  for (const fx of [0.2, 0.35, 0.5, 0.65, 0.8]) assert.ok((await pixelAt(T, '#pad', fx, 0.5))[0] < 60, `Linie bei ${fx} unterbrochen`);
  // Finger/Handballen nach Stiftbenutzung malt nicht
  await penStroke(T, [0.2, 0.2], [0.8, 0.8], { type: 'touch' });
  assert.equal(await S(T, () => window.__tel.pad.state().count), 1, 'Finger malt trotz Stift-Modus');
  await waitFor(T, () => window.__tel.task && window.__tel.pad.state().count > 0, null, 'Tablet hat gezeichnet');
  step('Apple Pencil: durchgehende Linie auch mit aufliegendem Handballen, Finger malen im Stift-Modus nicht');
  await sleep(5600);   // Entwurf wird alle 5 s gespeichert
  await T.reload({ waitUntil: 'domcontentloaded' });
  await waitFor(T, () => window.__tel?.state?.phase === 'draw' && window.__tel.task && !document.querySelector('#taskDraw').classList.contains('hidden'), null, 'Tablet nach Neuladen wieder in der Zeichenphase', 20000);
  await waitFor(T, () => window.__tel.pad.state().count > 0, null, 'Entwurf nach Reconnect wiederhergestellt', 8000);
  assert.ok((await pixelAt(T, '#pad', 0.5, 0.5))[0] < 60, 'Strich nach Neuladen sichtbar');
  await H.screenshot({ path: 'test-artifacts/stille-post-draw-desktop.png' });
  await P.screenshot({ path: 'test-artifacts/stille-post-draw-mobile.png' });
  await T.screenshot({ path: 'test-artifacts/stille-post-draw-tablet.png' });
  await H.locator('#drawDone').click(); await P.locator('#drawDone').tap(); await T.locator('#drawDone').tap();
  for (const c of clients) await waitFor(c.page, () => window.__tel.state.phase === 'describe' && !document.querySelector('#taskDescribe').classList.contains('hidden'), null, `${c.who}: Beschreiben`, 15000);
  step('Zeichnen: nur der letzte Satz sichtbar, Werkzeuge funktionieren, Entwurf übersteht Neuladen');

  // ── Beschreiben: nur die Zeichnung, kein Satz ──────────────────────
  for (const c of clients) {
    const body = await c.page.locator('#play').innerText();
    for (const k of Object.keys(sentences)) assert.ok(!body.includes(sentences[k]), `${c.who} sieht beim Beschreiben einen früheren Satz`);
    await waitFor(c.page, () => { const cv = document.querySelector('#descCanvas'); const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; for (let i = 0; i < d.length; i += 4 * 97) if (d[i] < 200 || d[i + 1] < 200 || d[i + 2] < 200) return true; return false; }, null, `${c.who}: Zeichnung wird angezeigt`, 6000);
  }
  const kbd = await keyboardCheck(T, '#descInput', '#descDone', 'iPad Beschreiben', 'test-artifacts/stille-post-keyboard-describe-tablet.png');
  assert.ok(kbd.frame.height > 60 && kbd.frame.bottom <= kbd.input.top, 'iPad Beschreiben: Bild bleibt über dem Eingabefeld sichtbar ' + JSON.stringify(kbd.frame));
  const desc = { host: `Ein Kreuz auf weiß ${run}`, phone: `Eine rote Linie im Blauen ${run}`, tablet: `Ein Strich durch die Mitte ${run}` };
  for (const c of clients) { await c.page.locator('#descInput').fill(desc[c.who]); await c.page.keyboard.press('Enter'); }
  for (const c of clients) await waitFor(c.page, () => window.__tel.state.phase === 'reveal' && !document.querySelector('#reveal').classList.contains('hidden'), null, `${c.who}: Auflösung`, 15000);
  step('Beschreiben: nur die Zeichnung sichtbar, Abgabe mit Enter; iPad-Tastatur verdeckt weder Satz-Eingabe noch Bild-Beschreibung');

  // ── Synchrone Auflösung ────────────────────────────────────────────
  const snap = pg => S(pg, () => ({ title: document.querySelector('#rvTitle').textContent, items: [...document.querySelectorAll('#rvFeed .c-item')].map(li => li.querySelector('q')?.textContent || (li.querySelector('canvas') ? 'BILD' : 'LÜCKE')) }));
  const same = async (what, n) => {
    let last = '';
    for (let i = 0; i < 40; i++) {
      const v = await Promise.all([H, P, T].map(snap)); last = JSON.stringify(v);
      if (new Set(v.map(x => JSON.stringify(x))).size === 1 && v[0].items.length === n) return v[0];
      await sleep(200);
    }
    throw new Error('Auflösung nicht synchron: ' + what + ' ' + last);
  };
  assert.ok(await P.locator('#rvControls').isHidden() && await P.locator('#rvGuest').isVisible(), 'Gäste steuern nicht');
  let v = await same('Start', 1);
  const owner0 = whoOf(order[0]);
  assert.deepEqual(v.items, [sentences[owner0]], 'Auflösung beginnt mit dem Startsatz von Geschichte 1');
  await H.locator('#rvNext').click(); v = await same('Zeichnung', 2);
  assert.deepEqual(v.items, [sentences[owner0], 'BILD']);
  await H.locator('#rvNext').click(); v = await same('Beschreibung', 3);
  assert.equal(v.items.length, 3); assert.ok(Object.values(desc).includes(v.items[2]), 'Beschreibung als drittes');
  await sleep(800);
  await H.screenshot({ path: 'test-artifacts/stille-post-reveal-desktop.png' });
  await P.screenshot({ path: 'test-artifacts/stille-post-reveal-mobile.png' });
  await H.locator('#rvPrev').click(); v = await same('Zurück', 2);
  assert.equal(v.items.length, 2, 'Vorheriger Beitrag');
  await H.locator('#rvNext').click(); v = await same('Wieder vor', 3);
  // Präsentationsmodus: Host hat nur „Zurück“ und „Weiter“
  assert.deepEqual(await H.locator('#rvControls button').evaluateAll(b => b.map(x => x.id)), ['rvPrev', 'rvNext'], 'nur Zurück und Weiter');
  assert.equal(await H.locator('#rvOverview, [data-rv="all"], [data-rv="auto"], #rvDownload').count(), 0, 'keine weiteren Optionen');
  await H.locator('#rvNext').click(); v = await same('Nächste Geschichte', 1);
  assert.deepEqual(v.items, [sentences[whoOf(order[1])]]);
  for (const pg of [H, P, T]) await waitFor(pg, () => /Geschichte 2 von 3/.test(document.querySelector('#rvTitle').textContent), null, 'Geschichte 2');
  assert.ok(await noHScroll(P), 'Auflösung ohne Querscrollen');
  // Ende → Abstimmung, danach sieht sich jeder alles selbst an
  for (let i = 0; i < 8 && (await state(H)).phase === 'reveal'; i++) { await H.locator('#rvNext').click(); await sleep(400); }
  for (const pg of [H, P, T]) await waitFor(pg, () => window.__tel.state.phase === 'vote' && document.querySelectorAll('#voteGrid .s-card').length === 3, null, 'Abstimmung');
  step('Präsentationsmodus: Host hat nur Zurück/Weiter, alle drei Geräte zeigen synchron dieselbe Geschichte');

  // ── Abstimmung + Endstand ──────────────────────────────────────────
  assert.equal(await P.locator('#voteGrid [data-vote]').count(), 2, 'eigene Geschichte nicht wählbar');
  for (const c of clients) {
    const own = order.indexOf(pid[c.who]), target = (own + 1) % 3;
    await c.page.locator(`#voteGrid [data-vote="${target}"]`).click();
  }
  for (const pg of [H, P, T]) await waitFor(pg, () => window.__tel.state.phase === 'finished' && !document.querySelector('#award').classList.contains('hidden'), null, 'Endstand mit Auszeichnung');
  await P.locator('#finGrid [data-view-story="0"]').tap();
  await waitFor(P, () => document.querySelectorAll('#smFeed .c-item').length === 3, null, 'Geschichte ansehen');
  assert.ok(await noHScroll(P), 'Endstand ohne Querscrollen');
  await P.screenshot({ path: 'test-artifacts/stille-post-story-mobile.png' });
  const dl = H.waitForEvent('download', { timeout: 10000 });
  await H.locator('#finGrid [data-view-story="1"]').click();
  await waitFor(H, () => document.querySelectorAll('#smFeed .c-item').length === 3, null, 'Host: Geschichte ansehen');
  await H.locator('#smDownload').click();
  const file = await dl;
  assert.match(file.suggestedFilename(), /^bilderpost-geschichte-2-.*\.png$/, 'Download als Bild');
  await H.locator('#smClose').click(); await P.locator('#smClose').tap();
  assert.ok(await noHScroll(H), 'Endstand Desktop ohne Querscrollen: ' + await S(H, () => document.documentElement.scrollWidth));
  await H.screenshot({ path: 'test-artifacts/stille-post-finished-desktop.png' });
  step('Abstimmung (eigene Geschichte gesperrt) → Endstand mit „Lustigste Geschichte“, Geschichte ansehen, Download als Bild');

  // ── Zweite Partie: echter Zeitablauf (30 s) ────────────────────────
  await H.locator('#againBtn').click();
  for (const pg of [H, P, T]) await waitFor(pg, () => window.__tel.state.phase === 'write' && window.__tel.state.round === 2 && !document.querySelector('#taskWrite').classList.contains('hidden') && document.querySelector('#countdown').classList.contains('hidden'), null, 'zweite Partie', 15000);
  await H.locator('#writeInput').fill(`Zweite Runde Host ${run}`); await H.locator('#writeDone').click();
  await P.locator('#writeInput').fill(`Nicht abgeschickt ${run}`);   // Handy tippt, schickt aber nicht ab; Tablet tut nichts
  assert.ok(await H.locator('#forceBtn').isHidden(), 'kein Abkürzen durch den Host');
  for (const pg of [H, P, T]) await waitFor(pg, () => window.__tel.state.phase === 'draw', null, 'Zeitablauf → Zeichnen', 45000);
  const order2 = (await state(H)).order;
  const pPos = order2.indexOf(pid.phone), nextOfPhone = clients.find(c => pid[c.who] === order2[(pPos + 1) % 3]);
  await waitFor(nextOfPhone.page, () => !document.querySelector('#taskDraw').classList.contains('hidden'), null, 'Nachfolger zeichnet');
  assert.equal((await nextOfPhone.page.locator('#drawPrompt').innerText()).trim(), `Nicht abgeschickt ${run}`, 'Bei Zeitablauf wurde der getippte Stand abgegeben');
  const tPos = order2.indexOf(pid.tablet), nextOfTablet = clients.find(c => pid[c.who] === order2[(tPos + 1) % 3]);
  const filler = (await nextOfTablet.page.locator('#drawPrompt').innerText()).trim();
  assert.ok(filler.length > 5 && !filler.includes(run), 'fehlender Startsatz → Zufallssatz: ' + filler);
  step('Zeitablauf: getippter Stand automatisch abgegeben, fehlender Satz durch Zufallssatz ersetzt');
  console.log('\nAlle Browser-Tests bestanden.');
} finally {
  for (const c of clients) { try { await S(c.page, () => window.__tel?.room && window.__tel.rpc('tel_leave', {})); } catch (_) {} }
  await browser.close();
  server.kill();
}
