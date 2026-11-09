// Browser-Test „Zeichnen & Raten“: zwei echte Clients (Desktop-Host + Smartphone-Gast) gegen das Live-Backend.
// Prüft Lobby (Code/Link, Einstellungen, Start durch den Host mit Countdown), Wortwahl, Live-Zeichnen, Raten/Chat, Zugende, Reconnect
// (Neuladen stellt Raum + Zeichnung wieder her), Layout ohne Querscrollen auf dem Smartphone.
// Startet einen eigenen Server auf Port 3100 (Port 3000 = Live-Server des Nutzers).
// Aufruf: node scripts/test-draw-ui.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const PORT = Number(process.env.DRAW_TEST_PORT || 3100);
const base = `http://127.0.0.1:${PORT}`;
const server = spawn(process.execPath, ['scripts/serve-local.mjs', String(PORT)], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 40; i++) { try { if ((await fetch(base + '/games/draw/')).ok) break; } catch (_) {} await sleep(150); }
mkdirSync('test-artifacts', { recursive: true });
const step = m => console.log('✓ ' + m);
const run = Date.now().toString(36);

async function makeClient(browser, who, opts) {
  const context = await browser.newContext({ serviceWorkers: 'block', ...opts });
  const uid = `00000000-0000-4000-8000-${run.padStart(10, '0').slice(-10)}${who === 'host' ? '01' : '02'}`;
  await context.addInitScript(([u, name]) => {
    localStorage.setItem('spioniroAccountUsername', 'qa_draw_' + u.slice(-4));
    localStorage.setItem('spioniroAccountCode', 'AB12');
    localStorage.setItem('spioniroAccountSnapshot', JSON.stringify({ user_id: u, username: 'qa_draw', display_name: name, avatar: name === 'QA Host' ? '🦊' : '🐼', highscores: {} }));
  }, [uid, who === 'host' ? 'QA Host' : 'QA Gast']);
  // Test-Account: Re-Login abbrechen (gilt als vorübergehender Fehler → Login aus dem Cache bleibt)
  await context.route('**/rest/v1/rpc/account_login', r => r.abort());
  await context.route('**/rest/v1/rpc/social_*', r => r.abort());   // Social-Funktionen kennen den Test-Account nicht
  // Fehler-Toasts der Social-Schicht (Test-Account) verdecken sonst die Screenshots
  await context.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '[class*="toast"]{display:none!important}'; document.head.appendChild(st); }));
  await context.route('https://fonts.googleapis.com/**', r => r.abort());
  await context.route('https://fonts.gstatic.com/**', r => r.abort());
  const page = await context.newPage();
  page.on('pageerror', e => console.error(`[${who}] Seitenfehler:`, e.message));
  return { context, page };
}
const S = (page, fn, arg) => page.evaluate(fn, arg);
const state = page => S(page, () => window.__draw?.state || {});
async function waitFor(page, fn, arg, what, timeout = 15000) {
  try { await page.waitForFunction(fn, arg, { timeout, polling: 150 }); }
  catch (e) { throw new Error(`Zeitüberschreitung: ${what} (${JSON.stringify(await state(page)).slice(0, 300)})`); }
}
async function strokeOn(page, from, to) {
  const box = await page.locator('#board').boundingBox();
  const p = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
  await page.mouse.move(...p(...from)); await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(...p(from[0] + (to[0] - from[0]) * i / 12, from[1] + (to[1] - from[1]) * i / 12));
  await page.mouse.up();
}
const pixelAt = (page, fx, fy) => S(page, ([x, y]) => { const c = document.querySelector('#board'); const d = c.getContext('2d').getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data; return [d[0], d[1], d[2]]; }, [fx, fy]);

const browser = await chromium.launch({ headless: true });
let host, guest;
try {
  host = await makeClient(browser, 'host', { viewport: { width: 1366, height: 820 } });
  guest = await makeClient(browser, 'guest', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const H = host.page, G = guest.page;

  // ── Lobby ──────────────────────────────────────────────────────────
  await H.goto(base + '/games/draw/', { waitUntil: 'domcontentloaded' });
  await H.locator('#smCreate').click();
  await H.locator('#lobby').waitFor({ state: 'visible' });
  const code = (await H.locator('#lobbyCode').innerText()).trim();
  assert.match(code, /^[A-Z2-9]{6}$/, 'Raumcode');
  await G.goto(`${base}/games/draw/?join=${code}`, { waitUntil: 'domcontentloaded' });
  await G.locator('#lobby').waitFor({ state: 'visible' });
  await waitFor(H, () => document.querySelectorAll('#lobbyPlayers .lp').length === 2, null, 'zwei Spieler in der Host-Lobby');
  await waitFor(H, () => Object.keys(window.__draw?.state?.profiles || {}).length === 2, null, 'Profile beider Spieler vollständig synchronisiert');
  assert.ok(await G.locator('#settingsNote').isVisible(), 'Gast sieht Hinweis „Nur der Host …“');
  assert.ok(await G.locator('[data-time="80"]').isDisabled(), 'Gast kann Einstellungen nicht ändern');
  // Spielerliste baut sich nicht ständig neu auf (Abfragen laufen im Hintergrund weiter)
  await H.evaluate(() => { window.__lpMut = 0; new MutationObserver(m => { window.__lpMut += m.length; }).observe(document.querySelector('#lobbyPlayers'), { childList: true }); });
  await sleep(5000);
  assert.equal(await H.evaluate(() => window.__lpMut), 0, 'Lobby-Spielerliste wird ohne Änderung neu aufgebaut');
  assert.equal(await H.locator('#topCode').count(), 0, 'Raumcode nur in der Lobby, nicht in der Kopfleiste');
  assert.equal(await H.locator('#copyLink').count(), 0, '„Link kopieren“ entfernt');
  assert.ok(await H.locator('.lobby-players-head #inviteBtn').isVisible(), 'Einladen im Spieler-Bereich');
  assert.equal(await G.locator('#readyBtn').count(), 0, 'Bereit-System entfernt');
  assert.equal(await H.locator('.tag--ready, .tag--wait').count(), 0, 'keine Bereit-/Warte-Markierungen');
  await waitFor(H, () => document.querySelector('#startBtn').textContent.trim() === 'Spiel starten' && !document.querySelector('#startBtn').disabled, null, 'Host kann ohne Bereit-Meldung starten');
  await H.locator('[data-time="30"]').click();
  await H.locator('[data-step="rounds"][data-dir="-1"]').click(); await H.locator('[data-step="rounds"][data-dir="-1"]').click();
  await waitFor(G, () => document.querySelector('[data-time="30"]').classList.contains('is-on') && document.querySelector('#valRounds').textContent === '1', null, 'Einstellungen beim Gast');
  await H.screenshot({ path: 'test-artifacts/draw-lobby-desktop.png' });
  await G.screenshot({ path: 'test-artifacts/draw-lobby-mobile.png' });
  step(`Lobby ${code}: Beitritt per Link, Host startet ohne Bereit-System, Host-Einstellungen synchron (30 s, 1 Runde)`);

  // ── Start + Wortwahl ───────────────────────────────────────────────
  await H.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));   // wie ein Nutzer, der zum Start-Knopf scrollt
  await H.locator('#startBtn').click();
  await H.locator('#game').waitFor({ state: 'visible' });
  // Countdown nach dem Start: beide sehen die Zahl, Wortvorschläge erst danach
  await waitFor(H, () => !!document.querySelector('#ovCd'), null, 'Countdown beim Host');
  await waitFor(G, () => !!document.querySelector('#ovCd'), null, 'Countdown beim Gast');
  assert.equal(await H.locator('.choice').count(), 0, 'Wortvorschläge erst nach dem Countdown');
  await waitFor(H, () => !document.querySelector('#ovCd') && document.querySelectorAll('.choice').length > 0, null, 'Countdown endet, Wortwahl beginnt', 12000);
  const top = await S(H, () => ({ y: scrollY, canvasTop: document.querySelector('#canvasWrap').getBoundingClientRect().top }));
  assert.ok(top.y === 0 && top.canvasTop > 0 && top.canvasTop < 300, 'Spielfeld nach Lobby-Scroll im Sichtbereich: ' + JSON.stringify(top));
  await H.locator('.choice').first().waitFor({ state: 'visible' });
  await waitFor(G, () => /wählt ein Wort/.test(document.querySelector('#overlay').textContent), null, 'Gast sieht „… wählt ein Wort“');
  assert.equal(await G.locator('.choice').count(), 0, 'Gast sieht Wortvorschläge');
  const choices = await H.locator('.choice').count();
  assert.equal(choices, 3, 'drei Vorschläge');
  await H.locator('.choice').nth(0).click();
  await waitFor(H, () => window.__draw.drawerMode && !!window.__draw.secret.word, null, 'Host im Zeichenmodus');
  const word = await S(H, () => window.__draw.secret.word);
  await waitFor(G, () => window.__draw.state.phase === 'draw', null, 'Gast in Zeichenphase');
  const maskText = await G.locator('#wordLabel').innerText();
  assert.ok(!maskText.toLowerCase().includes(word.toLowerCase()), 'Gast sieht das Wort');
  assert.ok(await H.locator('#wordLabel').innerText().then(t => t.includes(word)), 'Zeichner sieht das Wort');
  assert.ok(await H.locator('#chatInput').isDisabled(), 'Zeichner kann nicht raten');
  // Kopfleiste: Zurück-Knopf liegt vollständig in der Leiste und ist auch an der Unterkante klickbar
  await S(H, () => { window.scrollTo(400, 300); document.body.scrollLeft = 480; document.querySelector('#chatInput').scrollIntoView(); });
  await sleep(150);
  assert.deepEqual(await S(H, () => [scrollX, scrollY, document.body.scrollLeft, Math.round(document.querySelector('#app').getBoundingClientRect().left)]), [0, 0, 0, 0], 'Spielseite verrutscht beim Scrollen/Fokus');
  assert.ok(await H.locator('.draw-shell > .topbar').isHidden(), 'obere Leiste „Zeichnen & Raten“ im Spiel ausgeblendet');
  const hd = await S(H, () => { const r = s => document.querySelector(s)?.getBoundingClientRect(); const f = document.querySelector('.soc-launch'); return { head: r('.g-head'), leave: r('#gLeave'), round: r('#roundLabel'), timer: r('#timer'), friendsInHead: !!f && f.parentElement === document.querySelector('.g-head'), friends: f && f.getBoundingClientRect() }; });
  assert.ok(hd.head.top < 24, 'Spielleiste rückt nach oben');
  assert.ok(hd.leave.right <= hd.round.left + 1, 'Zurück-Knopf links neben dem Runden-Zähler');
  if (hd.friends && hd.friends.width) assert.ok(hd.friendsInHead && hd.friends.right <= hd.timer.left + 1 && hd.friends.left > hd.round.right, 'Freunde-online links neben dem Timer');
  const back = await S(H, () => { const b = document.querySelector('#gLeave').getBoundingClientRect(), t = document.querySelector('.g-head').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.bottom - 3, inside: b.top >= t.top && b.bottom <= t.bottom }; });
  assert.ok(back.inside, 'Zurück-Knopf ragt aus der Spielleiste');
  await H.mouse.click(back.x, back.y);   // beim Malen auf die Unterkante des Zurück-Knopfs tippen
  try { await H.locator('.c-confirm.is-on').waitFor({ state: 'visible', timeout: 3000 }); }
  catch (e) {
    const dbg = await S(H, ([x, y]) => { const el = document.elementFromPoint(x, y); const chain = []; for (let n = el; n && chain.length < 6; n = n.parentElement) chain.push(n.tagName + (n.id ? '#' + n.id : '') + (n.className && typeof n.className === 'string' ? '.' + n.className.split(' ').join('.') : '')); const wide = [...document.querySelectorAll('body *')].filter(n => { const r = n.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1); }).slice(0, 8).map(n => n.tagName + '#' + n.id + '.' + (typeof n.className === 'string' ? n.className : '') + ' ' + Math.round(n.getBoundingClientRect().left) + '..' + Math.round(n.getBoundingClientRect().right)); return { wide, scrollX, sw: document.documentElement.scrollWidth, chain, scrollY, back: document.querySelector('#gLeave').getBoundingClientRect().toJSON(), url: location.href, phase: window.__draw.state.phase }; }, [back.x, back.y]);
    throw new Error('Zurück-Knopf öffnet keinen Dialog: ' + JSON.stringify(dbg) + ' Klick bei ' + JSON.stringify(back));
  }
  await H.locator('.c-confirm [data-cancel]').click();
  await H.locator('.c-confirm').waitFor({ state: 'detached' });
  assert.ok(await S(H, () => window.__draw.drawerMode), 'Weiterspielen nach „Zurück“');
  // Rater: Werkzeugleiste sichtbar, aber ausgegraut (Zeichenfläche springt nicht)
  // Handy: Rater sehen keine Werkzeugleiste; Chat bekommt den Platz
  assert.ok(await G.locator('#tools.is-idle').count() === 1 && await G.locator('#tools').isHidden(), 'Handy-Rater: Werkzeugleiste ausgeblendet');
  // Tippen im Chat (Tastatur simuliert): Zeichenfläche bleibt unverändert, nur der Chat steht über der Tastatur
  {
    const geo = () => S(G, () => { const r = s => { const b = document.querySelector(s).getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; }; return { canvas: r('#canvasWrap'), head: r('.g-head'), chat: r('.g-chat'), input: r('#chatInput') }; });
    const before = await geo();
    assert.ok(before.chat[3] > 300, 'Handy: Chat ist groß genug ' + before.chat);
    await S(G, () => { Object.defineProperty(window.visualViewport, 'height', { configurable: true, get: () => 500 }); });
    await G.locator('#chatInput').tap(); await sleep(600);
    const after = await geo();
    assert.deepEqual([after.canvas, after.head], [before.canvas, before.head], 'Zeichenfläche/Kopf ändern sich beim Tippen');
    assert.ok(after.input[1] + after.input[3] <= 500, 'Eingabefeld über der Tastatur ' + after.input);
    await S(G, () => { document.activeElement.blur(); delete window.visualViewport.height; }); await sleep(400);
  }
  const guestCanvasW = await S(G, () => document.querySelector('#canvasWrap').getBoundingClientRect().width);
  step(`Wortwahl: Host wählt „${word}“, Gast sieht nur ${[...word].filter(c => c !== ' ').length} Lücken`);

  // ── Live-Zeichnen ──────────────────────────────────────────────────
  await H.locator('[data-size="20"]').click();
  await H.locator('[data-color="#e02424"]').click();
  const hit = await S(H, () => { const b = document.querySelector('#board').getBoundingClientRect(); const el = document.elementFromPoint(b.left + b.width * 0.2, b.top + b.height * 0.3); return (el?.id || '') + '.' + (el?.className || '') + ' ov=' + document.querySelector('#overlay').className + ' banner=' + document.querySelector('#banner').className; });
  await strokeOn(H, [0.2, 0.3], [0.7, 0.3]);
  try { await waitFor(G, () => window.__draw.model.actions.length >= 1, null, 'Strich kommt beim Gast an', 8000); }
  catch (e) {
    const hd = await S(H, () => ({ actions: window.__draw.model.actions.length, queue: window.__draw.queue, drawer: window.__draw.drawerMode, phase: window.__draw.state.phase, turn: window.__draw.state.turn }));
    const gd = await S(G, () => ({ actions: window.__draw.model.actions.length, phase: window.__draw.state.phase, turn: window.__draw.state.turn }));
    throw new Error(e.message + `\n  Host: ${JSON.stringify(hd)}\n  Gast: ${JSON.stringify(gd)}\n  Element am Strichanfang: ${hit}`);
  }
  // ganzer Strich angekommen (Segmente treffen nacheinander ein)
  await waitFor(G, () => { const c = document.querySelector('#board'), d = c.getContext('2d').getImageData(Math.round(0.45 * c.width), Math.round(0.3 * c.height), 1, 1).data; return d[0] > 180 && d[1] < 90; }, null, 'roter Strich vollständig beim Gast', 8000);
  const px = await pixelAt(G, 0.45, 0.3);
  assert.ok(px[0] > 180 && px[1] < 90 && px[2] < 90, 'roter Strich auf der Gast-Zeichenfläche: ' + px);
  // Erste Linie rückgängig machen und wiederherstellen
  await H.locator('[data-act="u"]').click();
  await waitFor(H, () => window.__draw.model.actions.length === 0, null, 'Zeichner: erste Linie rückgängig', 4000);
  await waitFor(H, () => { const c = document.querySelector('#board'), d = c.getContext('2d').getImageData(Math.round(0.45 * c.width), Math.round(0.3 * c.height), 1, 1).data; return d[0] > 240 && d[1] > 240; }, null, 'Zeichner: erste Linie auch auf der Fläche weg', 4000);
  await waitFor(G, () => { const c = document.querySelector('#board'), d = c.getContext('2d').getImageData(Math.round(0.45 * c.width), Math.round(0.3 * c.height), 1, 1).data; return d[0] > 240 && d[1] > 240 && d[2] > 240; }, null, 'Gast: erste Linie nach Rückgängig weg', 8000);
  await H.locator('[data-act="r"]').click();
  await waitFor(G, () => { const c = document.querySelector('#board'), d = c.getContext('2d').getImageData(Math.round(0.45 * c.width), Math.round(0.3 * c.height), 1, 1).data; return d[0] > 180 && d[1] < 90; }, null, 'Gast: Linie nach Wiederherstellen wieder da', 8000);
  await H.locator('[data-tool="fill"]').click();
  await H.locator('[data-color="#2f6dff"]').click();
  await H.locator('#board').click({ position: { x: 20, y: 20 } });
  await waitFor(G, () => window.__draw.model.actions.some(a => a.t === 'f'), null, 'Füllung kommt an', 8000);
  await sleep(300);
  const bg = await pixelAt(G, 0.05, 0.9);
  assert.ok(bg[2] > 200 && bg[0] < 90, 'Fülleimer beim Gast: ' + bg);
  await H.locator('[data-act="u"]').click();
  await waitFor(G, () => !window.__draw.model.actions.some(a => a.t === 'f'), null, 'Rückgängig kommt an', 8000);
  await sleep(300);
  assert.deepEqual(await pixelAt(G, 0.05, 0.9), [255, 255, 255], 'nach Rückgängig wieder weiß');
  await H.screenshot({ path: 'test-artifacts/draw-drawing-desktop.png' });
  await G.screenshot({ path: 'test-artifacts/draw-guessing-mobile.png' });
  step('Live-Zeichnen: Pinsel, Farbe, Größe, Fülleimer und Rückgängig erscheinen beim Gast');

  // ── Farbregler, Pinselgröße am Mauszeiger ──────────────────────────
  await H.locator('[data-tool="brush"]').click();
  await H.locator('#hueBtn').click();
  await H.locator('#huePop').waitFor({ state: 'visible' });
  await H.locator('#hueRange').evaluate(el => { el.value = '120'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  const hueColor = await S(H, () => document.querySelector('.hue-preview') && getComputedStyle(document.querySelector('#huePop')).getPropertyValue('--hue-col').trim());
  await H.locator('.g-head').click({ position: { x: 5, y: 5 } });   // wegklicken
  assert.ok(await H.locator('#huePop').isHidden(), 'Farbregler schließt beim Wegklicken');
  assert.ok(await H.locator('#hueBtn.is-on').count() === 1 && /^#[0-9a-f]{6}$/.test(hueColor), 'Reglerfarbe bleibt ausgewählt: ' + hueColor);
  const bb = await H.locator('#board').boundingBox();
  await H.mouse.move(bb.x + bb.width * 0.5, bb.y + bb.height * 0.6);
  const cur = await S(H, () => { const c = document.querySelector('.brush-cursor'); const b = document.querySelector('#board').getBoundingClientRect(); return { shown: !c.hidden, w: c.getBoundingClientRect().width, exp: 20 * b.width / 1000 }; });
  assert.ok(cur.shown && Math.abs(cur.w - cur.exp) < 3, 'Kreis in Pinselgröße am Mauszeiger: ' + JSON.stringify(cur));
  step('Farbregler (Antippen → Regler, Wegklicken → Farbe bleibt), Pinselgröße am Mauszeiger');

  // ── iPad quer: große Zeichenfläche, Werkzeuge überlappen nicht ─────
  for (const vp of [{ width: 1180, height: 820 }, { width: 1024, height: 768 }, { width: 820, height: 1180 }]) {
    await H.setViewportSize(vp); await sleep(400);
    const r = await S(H, () => {
      const rect = el => el.getBoundingClientRect(), boxes = [...document.querySelectorAll('#tools .tool, #tools .swatch, #tools .color-now')].filter(e => e.offsetParent).map(rect);
      let overlap = 0; for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) { const p = boxes[i], q = boxes[j]; if (p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1) overlap++; }
      const t = rect(document.querySelector('#tools')), c = rect(document.querySelector('#canvasWrap'));
      const out = boxes.filter(b => b.left < t.left - 1 || b.right > t.right + 1 || b.bottom > t.bottom + 1).length;
      const pl = rect(document.querySelector('#gPlayers')); const playersVisible = innerWidth >= 700 ? (pl.left >= 0 && pl.right <= innerWidth + 1 && pl.width > 100 && pl.height > 30 && pl.bottom <= innerHeight) : true;
      return { canvasW: Math.round(c.width), canvasBottom: c.bottom, toolsBottom: t.bottom, vh: innerHeight, vw: innerWidth, overlap, out, playersVisible };
    });
    assert.ok(r.playersVisible, `${vp.width}×${vp.height}: Spielerliste nicht sichtbar`);
    assert.equal(r.overlap, 0, `${vp.width}×${vp.height}: Werkzeuge überlappen`);
    assert.equal(r.out, 0, `${vp.width}×${vp.height}: Werkzeuge ragen aus der Leiste`);
    assert.ok(r.canvasW >= Math.min(700, vp.width * 0.55) && r.toolsBottom <= r.vh, `${vp.width}×${vp.height}: Zeichenfläche zu klein/abgeschnitten ${JSON.stringify(r)}`);
    await H.screenshot({ path: `test-artifacts/draw-ipad-${vp.width}x${vp.height}.png` });
  }
  await H.setViewportSize({ width: 1366, height: 820 }); await sleep(300);
  step('iPad hoch/quer: große Zeichenfläche, Spieler sichtbar, Werkzeuge ohne Überlappung');

  // ── Layout Smartphone ─────────────────────────────────────────────
  const lay = await S(G, () => {
    const vw = innerWidth, vh = innerHeight, r = el => document.querySelector(el).getBoundingClientRect();
    return { scrollW: document.documentElement.scrollWidth, vw, vh, canvas: r('#canvasWrap'), input: r('#chatInput'), bodyOverflow: getComputedStyle(document.body).overflow };
  });
  assert.ok(lay.scrollW <= lay.vw + 1, 'kein horizontales Scrollen auf dem Smartphone');
  assert.ok(lay.canvas.left >= 0 && lay.canvas.right <= lay.vw + 1 && lay.canvas.width >= lay.vw * 0.85, 'Zeichenfläche nutzt die Breite');
  assert.ok(lay.input.bottom <= lay.vh && lay.input.top > lay.canvas.bottom, 'Ratefeld unter der Zeichenfläche sichtbar');
  assert.ok(['hidden', 'clip'].includes(lay.bodyOverflow), 'Seite scrollt im Spiel nicht');
  const touchAction = await S(G, () => getComputedStyle(document.querySelector('#board')).touchAction);
  assert.equal(touchAction, 'none', 'kein Scrollen/Zoomen beim Zeichnen');
  const deskLay = await S(H, () => { const r = el => document.querySelector(el).getBoundingClientRect(); return { players: r('.g-players'), canvas: r('#canvasWrap'), chat: r('.g-chat') }; });
  assert.ok(deskLay.players.right <= deskLay.canvas.left && deskLay.chat.left >= deskLay.canvas.right, 'Desktop: Spieler links, Zeichenfläche Mitte, Chat rechts');
  // Querformat: Zeichenfläche links, Chat rechts, alles ohne Scrollen sichtbar
  await G.setViewportSize({ width: 844, height: 390 });
  await sleep(400);
  const land = await S(G, () => { const r = el => document.querySelector(el).getBoundingClientRect(); return { vw: innerWidth, vh: innerHeight, sw: document.documentElement.scrollWidth, canvas: r('#canvasWrap'), chat: r('.g-chat'), input: r('#chatInput') }; });
  assert.ok(land.chat.left >= land.canvas.right - 1, 'Querformat: Chat rechts neben der Zeichenfläche');
  assert.ok(land.canvas.bottom <= land.vh + 1 && land.input.bottom <= land.vh + 1 && land.sw <= land.vw + 1, 'Querformat: alles sichtbar, kein Scrollen ' + JSON.stringify(land));
  await G.screenshot({ path: 'test-artifacts/draw-landscape-mobile.png' });
  await G.setViewportSize({ width: 390, height: 844 });
  await sleep(300);
  step('Layout: Smartphone hoch/quer ohne Scrollen, Ratefeld erreichbar; Desktop dreispaltig');

  // ── Raten ──────────────────────────────────────────────────────────
  await G.locator('#chatInput').fill('Zzzwortxyz');
  await G.locator('#chatInput').press('Enter');
  await waitFor(H, () => /Zzzwortxyz/.test(document.querySelector('#chatList').textContent), null, 'falsche Antwort im Chat des Hosts');
  // Zwei Nachrichten direkt hintereinander: beide kommen an, nichts Altes bleibt im Feld, Chattext ist markier-/kopierbar
  await G.locator('#chatInput').fill('Qwertzuiop'); await G.locator('#chatInput').press('Enter');
  await G.locator('#chatInput').fill('Asdfghjkl'); await G.locator('#chatInput').press('Enter');
  await waitFor(H, () => /Qwertzuiop/.test(document.querySelector('#chatList').textContent) && /Asdfghjkl/.test(document.querySelector('#chatList').textContent), null, 'zwei schnelle Nachrichten kommen an');
  assert.equal(await G.locator('#chatInput').inputValue(), '', 'Eingabefeld nach dem Senden leer');
  assert.equal(await G.evaluate(() => getComputedStyle(document.querySelector('#chatList .msg')).userSelect), 'text', 'Chattext markier-/kopierbar');
  await sleep(450);
  await G.locator('#chatInput').fill(word.toUpperCase() + ' ');
  await G.locator('#chatInput').press('Enter');
  await waitFor(G, () => /Du hast das Wort erraten/.test(document.querySelector('#chatList').textContent), null, 'Erraten-Meldung beim Gast');
  await waitFor(H, () => /hat das Wort erraten/.test(document.querySelector('#chatList').textContent), null, 'Erraten-Meldung beim Host');
  const hostChat = await H.locator('#chatList').innerText();
  assert.ok(!hostChat.split('\n').some(l => /QA Gast:/.test(l) && l.toLowerCase().includes(word.toLowerCase())), 'Lösung als Klartext im Chat');
  await waitFor(G, () => window.__draw.state.phase === 'turnEnd', null, 'Zugende nach richtiger Antwort');
  assert.ok((await G.locator('#overlay').innerText()).includes(word), 'Auflösung zeigt das Wort');
  const sc = (await state(G)).scores;
  const gid = await S(G, () => window.__draw.room.pid), hid = await S(H, () => window.__draw.room.pid);
  assert.ok(sc[gid] > 100 && sc[hid] === 150, `Punkte: Gast ${sc[gid]}, Zeichner ${sc[hid]} (50 + 100 Bonus)`);
  await sleep(900);   // Einblend-Animation der Auflösung
  assert.ok(await G.locator('#overlay .res-row').count() >= 2, 'Auflösung listet Rater und Zeichner');
  await G.screenshot({ path: 'test-artifacts/draw-turnend-mobile.png' });
  step(`Raten: falsche Antwort sichtbar, richtige verborgen, Gast ${sc[gid]} Punkte, Zeichner ${sc[hid]}`);

  // ── Zeichnerwechsel + Reconnect ───────────────────────────────────
  await waitFor(G, () => window.__draw.state.phase === 'choose' && window.__draw.state.drawer === window.__draw.room.pid, null, 'Gast ist als Nächstes dran', 15000);
  await G.locator('.choice').first().tap();
  await waitFor(G, () => window.__draw.drawerMode, null, 'Gast zeichnet');
  const drawW = await S(G, () => document.querySelector('#canvasWrap').getBoundingClientRect().width);
  assert.ok(Math.abs(drawW - guestCanvasW) < 2, `Zeichenfläche ändert beim Zeichnerwechsel die Größe (${guestCanvasW} → ${drawW})`);
  await strokeOn(G, [0.1, 0.6], [0.9, 0.7]);
  await waitFor(H, () => window.__draw.model.actions.length >= 1, null, 'Strich vom Gast beim Host', 8000);
  await G.reload({ waitUntil: 'domcontentloaded' });   // Verbindungsabbruch/Neuladen des Zeichners
  await waitFor(G, () => window.__draw?.drawerMode && window.__draw.model.actions.length >= 1, null, 'Zeichner nach Neuladen wieder im Raum, Zeichnung wiederhergestellt', 15000);
  await strokeOn(G, [0.1, 0.2], [0.3, 0.9]);
  await waitFor(H, () => window.__draw.model.actions.length >= 2, null, 'weiterer Strich nach Reconnect', 8000);
  await H.reload({ waitUntil: 'domcontentloaded' });
  await waitFor(H, () => window.__draw?.state?.phase === 'draw' && window.__draw.model.actions.length >= 2, null, 'Rater nach Neuladen: Zeichnung vollständig', 15000);
  const ids = await S(H, () => window.__draw.model.actions.map(a => a.id));
  assert.equal(new Set(ids).size, ids.length, 'keine doppelten Strich-IDs nach Reconnect');
  step('Reconnect: Zeichner und Rater laden neu → Raum, Rolle und Zeichnung vollständig wiederhergestellt');

  // ── Endstand ──────────────────────────────────────────────────────
  const hw = await S(G, () => window.__draw.secret.word);
  await H.locator('#chatInput').fill(hw); await H.locator('#chatInput').press('Enter');
  await waitFor(H, () => window.__draw.state.phase === 'final', null, 'Endstand nach einer Runde', 20000);
  await H.locator('#podium .pod').first().waitFor({ state: 'visible' });
  assert.equal(await H.locator('#finalTable tbody tr').count(), 2, 'vollständige Rangliste');
  assert.ok(await H.locator('#againBtn').isVisible(), 'Host: „Noch einmal spielen“');
  await waitFor(G, () => !document.querySelector('#finalWait').classList.contains('hidden'), null, 'Gast wartet auf Host');
  const finalText = await H.locator('#finalTable').innerText();
  assert.ok(/QA Host/.test(finalText) && /QA Gast/.test(finalText), 'Namen bleiben nach Reconnect erhalten: ' + finalText.replace(/s+/g, ' '));
  await sleep(1600);   // Podest-Animation
  await H.screenshot({ path: 'test-artifacts/draw-final-desktop.png' });
  step('Endstand: Podest, Rangliste mit Statistik, „Noch einmal spielen“ für den Host');
} finally {
  for (const c of [guest, host]) { try { await c?.page.evaluate(() => window.__draw?.rpc('draw_leave')); } catch (_) {} }
  await browser.close();
  server.kill();
}
console.log('✓ Zeichnen & Raten: UI-Test bestanden');
