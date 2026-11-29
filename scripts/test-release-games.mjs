// Freigabestand (29.11.2026): One in a Million, Solitär, Minesweeper und Schiffe versenken liegen im Beta-Bereich –
// Hub-Kachel nur für verifizierte/Support/Dev-Konten, beta-guard.js sperrt Gäste (auch per Direkt-Link), noindex, DevArena-Karte.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base = process.argv[2] || 'http://127.0.0.1:3000';
const GAMES = [
  ['oiam', '/games/one-in-a-million/', 'One in a Million'],
  ['solitaire', '/games/solitaire/', 'Solitär'],
  ['minesweeper', '/games/minesweeper/', 'Minesweeper'],
  ['battleships', '/games/battleships/', 'Schiffe versenken'],
];
const browser = await chromium.launch();
const errors = [];
try {
  // Gast: keine Kacheln, Direktaufruf gesperrt, nicht indexierbar
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 900 } }), page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/');
  await page.locator('.tile').first().waitFor();
  for (const [id, , name] of GAMES) assert.equal(await page.locator(`[data-game="${id}"]`).count(), 0, name + ': für Gäste im Hub sichtbar');
  const html = await (await fetch(base + '/')).text();
  for (const [id, url, name] of GAMES) assert.match(html, new RegExp(`id:'${id}',[^\\n]*category:'beta', gate:true, url:'${url}'`), name + ': nicht als Beta-Spiel eingetragen');
  await page.goto(base + '/games/devarena/');
  for (const [, url, name] of GAMES) assert.equal(await page.locator(`a.card[href="${url}"]`).count(), 1, name + ': fehlt in der DevArena');
  for (const [, url, name] of GAMES) {
    await page.goto(base + url);
    await page.locator('#betaGuardOverlay').waitFor({ timeout: 15000 });
    assert.match(await page.locator('meta[name="robots"]').getAttribute('content'), /noindex/, name + ': indexierbar');
  }
  const sitemap = await (await fetch(base + '/sitemap.xml')).text();
  for (const [, url, name] of GAMES) assert.ok(!sitemap.includes(url), name + ': steht in der Sitemap');
  await ctx.close();

  // Daily-Leiste: One in a Million nur mit Beta-Berechtigung (Gast: unsichtbar, GeoGuessr allein)
  {
    const c = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 900 } }), g = await c.newPage();
    await g.goto(base + '/'); await g.locator('#geoBanner').waitFor(); await g.waitForTimeout(1500);
    assert.equal(await g.locator('#oiamBanner').isVisible(), false, 'Gast sieht One-in-a-Million-Daily');
    assert.ok(await g.locator('#geoDailies.dailies--solo').count(), 'GeoGuessr nicht mehr allein für Gäste');
    await c.close();
    for (const [role, want] of [['verified', true], ['support', true], ['dev', true], ['', false]]) {
      const c2 = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 900 } }), p2 = await c2.newPage();
      // Konto-Modul nachgebaut: angemeldet mit Rolle; oiam_meta liefert eine laufende Daily (Frage 3 von 5)
      await p2.route('**/account.js*', r => r.fulfill({ contentType: 'text/javascript', body: `window.SpioniroAccount={isLoggedIn:()=>true,getUsername:()=>'qa',getCode:()=>'0000',getDisplayName:()=>'QA',getUserId:()=>null,
        getSnapshot:()=>({username:'qa',display_name:'QA',role:${JSON.stringify(role)}}),onChange(cb){setTimeout(()=>cb(this.getSnapshot()),50);return()=>{}}};` }));
      await p2.route('**/account-ui.js*', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
      await p2.route('**/rest/v1/rpc/oiam_meta', r => r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ daily: { status: 'active', idx: 2, total: 5, depth: 120 } }) }));
      await p2.goto(base + '/'); await p2.locator('#geoBanner').waitFor(); await p2.waitForTimeout(2000);
      assert.equal(await p2.locator('#oiamBanner').isVisible(), want, `Rolle „${role || 'keine'}“: Sichtbarkeit falsch`);
      if (want) {
        assert.ok(await p2.locator('#geoDailies.dailies--duo').count(), 'nicht neben GeoGuessr');
        await p2.waitForFunction(() => /Frage 3 von 5/.test(document.getElementById('oiamState').textContent), null, { timeout: 5000 });
        assert.equal(await p2.locator('#oiamBanner').getAttribute('href'), '/games/one-in-a-million/?daily=1');
        if (role === 'verified') await p2.screenshot({ path: 'test-artifacts/hub-daily-oiam.png' });
      }
      await c2.close();
    }
    console.log('✓ Daily-Leiste: One in a Million nur für verifiziert/Support/Dev, neben GeoGuessr, Stand vom Server, Direktlink zur Daily');
  }
  console.log('✓ One in a Million, Solitär, Minesweeper, Schiffe versenken: Beta-Bereich (Gäste gesperrt, nicht im Hub, noindex, nicht in der Sitemap, DevArena)');
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
