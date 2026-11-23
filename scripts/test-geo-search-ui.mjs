// Geo-Suche (Alpha) – Browser-Test (Playwright) mit dem Mock-Anbieter (?mock=1, keine Google-Zugangsdaten nötig).
//  • Solo: Einstellungen (eigene Begriffe) → Karte antippen → Straßenansicht → Capture → einkreisen → Begriff → Fertig
//    → „Ich bin fertig“ → Selbstkontrolle → Ergebnis → „Meine Funde“ zeigt den Fund mit Kreis
//  • Zu kleiner Kreis wird abgelehnt, „Fertig“ erst mit Kreis + Begriff
//  • Handy-Ansicht: Capture-Leiste und Begriffe erreichbar
// Startet einen eigenen Server auf Port 3101. Aufruf: node scripts/test-geo-search-ui.mjs [http://127.0.0.1:3101]
// Optional: GEO_SHOTS=<ordner> speichert Screenshots.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium, devices } from 'playwright';

const PORT = Number(process.env.GEO_TEST_PORT || 3101);
const base = (process.argv[2] || `http://127.0.0.1:${PORT}`).replace(/\/$/, '');
const URL_S = base + '/games/geo/search/?mock=1';
const SHOTS = process.env.GEO_SHOTS || '';
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: SHOTS.replace(/[\\/]$/, '') + '/' + name + '.png' }).catch(() => {}); };
const step = m => console.log('✓ ' + m);
const errors = [];

let server = null;
if (!process.argv[2]) {
  server = spawn(process.execPath, [new URL('./serve-local.mjs', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), String(PORT)], { stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(base + '/games/geo/search/'); break; } catch (_) { await new Promise(r => setTimeout(r, 100)); } }
}
const browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});

async function open(opts) {
  const ctx = await browser.newContext({ ...opts, serviceWorkers: 'block' });
  await ctx.route(/\/rest\/v1\//, r => r.abort());
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|supabase/i.test(m.text())) errors.push('console: ' + m.text()); });
  await page.goto(URL_S, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__geoSearch && document.querySelector('#smLocal'), null, { timeout: 15000 });
  return { ctx, page };
}
const S = page => page.evaluate(() => { const g = window.__geoSearch.state(); return g ? JSON.parse(JSON.stringify(g)) : null; });
async function circle(page, cx, cy, r) {
  const box = await page.locator('#draw').boundingBox();
  const x0 = box.x + box.width * cx, y0 = box.y + box.height * cy;
  await page.mouse.move(x0 + r, y0); await page.mouse.down();
  for (let i = 1; i <= 24; i++) { const a = i / 24 * Math.PI * 2; await page.mouse.move(x0 + Math.cos(a) * r, y0 + Math.sin(a) * r); }
  await page.mouse.up();
}
async function capture(page, termIndex) {
  await page.click('#btnCapture');
  await page.waitForSelector('#cap:not(.hidden)');
  assert.ok(await page.locator('#capDone').isDisabled(), '„Fertig“ darf ohne Kreis nicht gehen');
  await circle(page, 0.5, 0.5, 4);   // zu klein
  assert.ok(await page.locator('#capDone').isDisabled(), 'Mini-Kreis darf nicht zählen');
  await circle(page, 0.45, 0.5, 70);
  assert.ok(await page.locator('#capDone').isDisabled(), '„Fertig“ erst mit Begriff');
  await page.locator('#capTerms .chip').nth(termIndex).click();
  await shot(page, 'capture');
  await page.click('#capDone');
  await page.waitForSelector('#cap.hidden', { state: 'attached' });
}

try {
  // ── Desktop: Solo komplett ────────────────────────────────────────────────
  {
    const { ctx, page } = await open({ viewport: { width: 1280, height: 800 } });
    await shot(page, 'menu');
    await page.click('#smLocal');
    await page.waitForSelector('#soloSetup [data-r="start"]:visible');
    await page.click('#soloSetup .chip[data-v="custom"]');
    await page.fill('#soloSetup textarea', 'Gelbes Auto, Rollstuhlfahrer\nKran');
    await page.click('#soloSetup .chip[data-v="0"]');   // ohne Zeitlimit
    await shot(page, 'solo-setup');
    await page.click('#soloSetup [data-r="start"]');
    await page.waitForSelector('#play:not(.hidden)');
    let g = await S(page);
    assert.equal(g.mode, 'solo');
    assert.deepEqual(g.terms.map(t => t.label).sort(), ['Gelbes Auto', 'Kran', 'Rollstuhlfahrer']);
    assert.equal(await page.locator('#hudTime').textContent(), '∞');
    step('Solo mit eigenen Begriffen gestartet');

    // Karte antippen → Straßenansicht
    assert.equal(await page.getAttribute('#play', 'data-view'), 'map');
    await shot(page, 'map');
    const mb = await page.locator('#map').boundingBox();
    await page.mouse.click(mb.x + mb.width * 0.55, mb.y + mb.height * 0.4);
    await page.waitForFunction(() => document.getElementById('play').dataset.view === 'pano');
    step('Karte → Straßenansicht');

    await capture(page, 1);
    g = await S(page);
    const caps = Object.values(g.caps);
    assert.equal(caps.length, 1);
    assert.ok(caps[0].pano.startsWith('mock-') && caps[0].poly.length >= 10 && caps[0].ar > 1, 'Fund unvollständig: ' + JSON.stringify(caps[0]));
    assert.equal(await page.locator('#hudFound').textContent(), '1/3');
    assert.equal(await page.locator('#termsList li.is-found').count(), 1);
    await shot(page, 'after-capture');
    step('Capture: einkreisen, Begriff, Fertig → Fund gespeichert');

    // zurück zur Karte: Fund-Marker
    await page.click('#btnToMap');
    await page.waitForFunction(() => document.getElementById('play').dataset.view === 'map');
    assert.equal(await page.locator('[data-mock-mark]').count(), 1, 'Fund-Marker auf der Karte fehlt');
    step('Karte zeigt Fund-Marker');

    // Ich bin fertig → Selbstkontrolle → Ergebnis
    await page.click('#btnPlayMenu'); await page.click('#pmFinish');
    await page.waitForSelector('[data-screen="vote"]:not([hidden])');
    assert.equal(await page.locator('#voteTerm').textContent(), caps[0].term ? g.terms.find(t => t.id === caps[0].term).label : '');
    assert.equal(await page.locator('#voteShot svg path').count(), 1);
    const d = await page.getAttribute('#voteShot svg path', 'd');
    assert.ok(/^M[\d.]+ [\d.]+ L/.test(d), 'Kreis wird nicht gezeichnet: ' + d);
    await shot(page, 'review');
    await page.click('#voteYes');
    await page.waitForSelector('[data-screen="end"]:not([hidden])');
    assert.match(await page.locator('#endScore').textContent(), /1 \/ 3/);
    await shot(page, 'end');
    step('Selbstkontrolle → Ergebnis 1/3');

    // Album
    await page.click('#endMenu');
    await page.click('#smAlbum');
    await page.waitForSelector('[data-screen="album"]:not([hidden])');
    assert.equal(await page.locator('#albumList [data-album]').count(), 1);
    await page.click('#albumList [data-album]');
    await page.waitForSelector('#albumView:not(.hidden)');
    assert.equal(await page.locator('#albumShot svg path').count(), 1);
    await shot(page, 'album');
    step('Meine Funde zeigt den bestätigten Fund');
    await ctx.close();
  }

  // ── Handy: Capture erreichbar ─────────────────────────────────────────────
  {
    const { ctx, page } = await open({ ...devices['iPhone 13'] });
    await page.tap('#smLocal');
    await page.tap('#soloSetup [data-r="start"]');
    await page.waitForSelector('#play:not(.hidden)');
    const mb = await page.locator('#map').boundingBox();
    await page.mouse.click(mb.x + mb.width * 0.5, mb.y + mb.height * 0.5);
    await page.waitForFunction(() => document.getElementById('play').dataset.view === 'pano');
    assert.ok(await page.locator('#btnCapture').isVisible());
    await page.tap('#btnTerms');
    assert.ok(await page.locator('#terms').isVisible(), 'Begriffe lassen sich auf dem Handy nicht öffnen');
    await shot(page, 'mobile-pano');
    await capture(page, 0);
    assert.equal(Object.keys((await S(page)).caps).length, 1);
    step('Handy: Capture + Begriffe');
    await ctx.close();
  }

  // ── Duo über Supabase Realtime (übersprungen ohne Verbindung) ─────────────
  {
    const A = await open({ viewport: { width: 1100, height: 760 } });
    const B = await open({ viewport: { width: 1100, height: 760 } });
    await A.page.click('#smCreate');
    const ok = await A.page.waitForSelector('[data-screen="lobby"]:not([hidden])', { timeout: 15000 }).then(() => true, () => false);
    if (!ok) {
      console.log('– Duo übersprungen (Realtime nicht erreichbar): ' + (await A.page.locator('#homeStatus').textContent()));
    } else {
      const code = (await A.page.locator('#lobby [data-r="code"]').textContent()).trim();
      assert.match(code, /^\d{5}$/);
      await B.page.fill('#smCode', code); await B.page.click('#smJoin');
      await B.page.waitForSelector('[data-screen="lobby"]:not([hidden])', { timeout: 15000 });
      await A.page.waitForFunction(() => document.querySelectorAll('#lobby .lobby-list li').length === 2, null, { timeout: 10000 });
      step('Duo: Raum ' + code + ' erstellt, Gast beigetreten');
      // Host stellt 4 Begriffe + ohne Zeit ein, Gast sieht es
      await A.page.click('#lobby .chip[data-v="4"]'); await A.page.click('#lobby .chip[data-v="0"]');
      await B.page.waitForFunction(() => /4 Begriffe · ohne Zeit/.test(document.querySelector('#lobby [data-r="summary"]').textContent), null, { timeout: 8000 });
      assert.ok(await B.page.locator('#lobby .chip[data-v="4"]').isDisabled(), 'Gast darf Einstellungen nicht ändern');
      await shot(A.page, 'duo-lobby');
      await A.page.click('#lobby [data-r="start"]');
      for (const X of [A, B]) {
        await X.page.waitForSelector('#play:not(.hidden)', { timeout: 10000 });
        await X.page.waitForFunction(() => document.getElementById('loading').classList.contains('hidden'), null, { timeout: 10000 });
      }
      const ta = (await S(A.page)).terms.map(t => t.id).join(), tb = (await S(B.page)).terms.map(t => t.id).join();
      assert.equal(ta, tb, 'Beide brauchen dieselben Begriffe');
      step('Duo: Start mit Countdown, gleiche Begriffe');
      for (const [X, fx, term] of [[A, 0.3, 0], [B, 0.7, 0]]) {
        const mb = await X.page.locator('#map').boundingBox();
        await X.page.mouse.click(mb.x + mb.width * fx, mb.y + mb.height * 0.5);
        await X.page.waitForFunction(() => document.getElementById('play').dataset.view === 'pano');
        await capture(X.page, term);
      }
      await A.page.waitForFunction(() => window.__geoSearch.net.st.caps.length === 2, null, { timeout: 10000 });
      await B.page.waitForFunction(() => document.getElementById('hudOpp').textContent === '1', null, { timeout: 10000 });
      step('Duo: beide Funde beim Host, Gegner-Zähler aktuell');
      for (const X of [A, B]) { await X.page.click('#btnPlayMenu'); await X.page.click('#pmFinish'); }
      for (const X of [A, B]) await X.page.waitForSelector('[data-screen="vote"]:not([hidden])', { timeout: 10000 });
      await shot(B.page, 'duo-vote');
      // Fund 1 (Host): beide „Passt“ → 1 · Fund 2 (Gast): uneinig → ½
      await A.page.click('#voteYes'); await B.page.click('#voteYes');
      await A.page.waitForFunction(() => /Zählt: 1 Punkt/.test(document.getElementById('voteStatus').textContent), null, { timeout: 8000 });
      await A.page.waitForFunction(() => document.getElementById('voteCount').textContent.startsWith('2'), null, { timeout: 8000 });
      await B.page.waitForFunction(() => document.getElementById('voteCount').textContent.startsWith('2'), null, { timeout: 8000 });
      await A.page.click('#voteNo'); await B.page.click('#voteYes');
      await B.page.waitForFunction(() => /½ Punkt/.test(document.getElementById('voteStatus').textContent), null, { timeout: 8000 });
      for (const X of [A, B]) await X.page.waitForSelector('[data-screen="end"]:not([hidden])', { timeout: 10000 });
      assert.match(await A.page.locator('#endTitle').textContent(), /gewonnen/);
      assert.match(await B.page.locator('#endTitle').textContent(), /gewinnt/);
      assert.ok(await B.page.locator('#endAgain').isHidden(), 'Nur der Host startet die Revanche');
      await shot(A.page, 'duo-end');
      step('Duo: Abstimmung (1 / ½) → Ergebnis, Host gewinnt');
      await A.page.click('#endAgain');
      await B.page.waitForSelector('[data-screen="lobby"]:not([hidden])', { timeout: 8000 });
      step('Duo: Revanche bringt beide in die Lobby');
      await A.page.click('#backLink');
      await B.page.waitForSelector('[data-screen="home"]:not([hidden])', { timeout: 8000 });
      assert.match(await B.page.locator('#homeStatus').textContent(), /Host/);
      step('Duo: Host verlässt → Gast zurück im Menü');
    }
    await A.ctx.close(); await B.ctx.close();
  }

  assert.deepEqual(errors, [], 'Seitenfehler: ' + errors.join(' | '));
  step('keine Seitenfehler');
} finally {
  await browser.close();
  if (server) server.kill();
}
