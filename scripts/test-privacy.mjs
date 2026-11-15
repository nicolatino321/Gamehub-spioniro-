import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base = (process.argv[2] || 'http://127.0.0.1:3000').replace(/\/$/, '');
const browser = await chromium.launch();
try {
  for (const legacy of [false, true]) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(legacy => {
      window.__registered = 0; window.__unregistered = 0;
      if (legacy) localStorage.setItem('spioniroPrivacyChoice', JSON.stringify({ version: 1, at: Date.now(), onlineCounter: true, offline: true }));
      Object.defineProperty(navigator, 'serviceWorker', { value: {
        register: async () => { window.__registered++; }, addEventListener() {},
        getRegistrations: async () => [{ active: { scriptURL: location.origin + '/sw.js', postMessage() {} }, unregister: async () => { window.__unregistered++; return true; } }],
      } });
    }, legacy);
    await ctx.route('**/env.js*', route => route.fulfill({ contentType: 'text/javascript', body: 'window.ENV={};' }));
    await ctx.route(/https:\/\/(?!127\.0\.0\.1|localhost)/, route => route.fulfill({ contentType: 'text/javascript', body: '' }));
    const page = await ctx.newPage();
    for (const path of ['/', '/games/memory/', '/imprint.html', '/datenschutz.html']) {
      await page.goto(base + path);
      await page.waitForFunction(() => !!window.SpioniroPrivacy);
      assert.equal(await page.locator('.privacy-dialog,[data-privacy-open]').count(), 0);
      assert.equal(await page.evaluate(() => SpioniroPrivacy.allows('onlineCounter') || SpioniroPrivacy.allows('offline')), false);
      assert.equal(await page.evaluate(() => localStorage.getItem('spioniroPrivacyChoice')), null);
      assert.equal(await page.evaluate(() => window.__registered), 0);
      assert.equal(await page.locator('.legal-access').count(), 0);
      if (!path.startsWith('/games/')) {
        assert.ok(await page.locator('a[href="/imprint.html"]:visible').count() > 0);
        assert.ok(await page.locator('a[href="/datenschutz.html"]:visible').count() > 0);
      }
      await page.waitForFunction(() => window.__unregistered > 0);
    }
    await page.evaluate(async () => {
      const cache = await caches.open('spy-platform-old'); await cache.put('/old', new Response('old'));
      const other = await caches.open('unrelated-cache'); await other.put('/keep', new Response('keep'));
      localStorage.setItem('privacyTestGameState', 'keep');
    });
    await page.reload();
    await page.waitForFunction(async () => !(await caches.keys()).some(key => key.startsWith('spy-platform-')));
    assert.equal(await page.evaluate(() => localStorage.getItem('privacyTestGameState')), 'keep');
    assert.equal(await page.evaluate(async () => (await caches.keys()).includes('unrelated-cache')), true);
    await ctx.close();
  }
  console.log('Cookie UI removed; legal links retained; optional features disabled and legacy choices cleared.');
} finally { await browser.close(); }
