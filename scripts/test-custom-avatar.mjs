// Eigenes Profilbild malen: Zeichnen (Maus + Touch), Rückgängig, Speichern, Anzeige
// des custom:-Verweises (Einstellungs-Kopf, Avatar-Kontexte), Gäste ohne Mal-Button.
// Aufruf: node scripts/test-custom-avatar.mjs http://127.0.0.1:3001
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseUrl = (process.argv[2] || process.env.SPIONIRO_TEST_URL || 'http://127.0.0.1:3001').replace(/\/$/, '');
const ID = '0d6f6c1e-1111-4222-8333-944455556666';
const browser = await chromium.launch({ headless: true });

async function testContext(options) {
  const context = await browser.newContext(options);
  // These tests mock account/profile services; the external SDK is unnecessary.
  await context.route('**/*supabase-js@2*', route => route.fulfill({
    contentType: 'text/javascript', body: '',
  }));
  return context;
}

async function setup(page) {
  await page.waitForFunction(() => !!window.SpioniroAccountUI && !!window.SpioniroAvatars, null, { timeout: 15000 });
  await page.evaluate(id => {
    const snap = { user_id: id, display_name: 'Maler', username: 'maler', avatar: '🦊', role: 'verified' };
    const listeners = new Set();
    window.__saved = [];
    window.SpioniroAccount = Object.assign({}, window.SpioniroAccount || {}, {
      isLoggedIn: () => true, getSnapshot: () => snap, getUsername: () => 'maler', getCode: () => 'AB12', getUserId: () => id,
      getDisplayName: () => snap.display_name, getAvatar: () => snap.avatar, badgeHtml: () => '',
      canDrawAvatar: () => true,
      onChange: fn => { listeners.add(fn); return () => listeners.delete(fn); },
      saveCustomAvatar: async url => {
        window.__saved.push(url);
        snap.avatar = `custom:${id}:${window.__saved.length}`;
        listeners.forEach(fn => fn(snap));
        return { avatar: snap.avatar, version: window.__saved.length };
      },
      deleteCustomAvatar: async () => { snap.avatar = '🦊'; listeners.forEach(fn => fn(snap)); return { avatar: '🦊' }; },
      fetchCustomAvatars: async ids => { window.__fetched = (window.__fetched || 0) + 1; return ids.map(x => ({ account_id: x, version: window.__saved.length || 1, mime: 'image/png', data: (window.__saved.at(-1) || '').split(',')[1] || '' })); },
    });
    window.SpioniroSocial = window.SpioniroSocial || {};
    window.SpioniroSocial.ProfileService = {
      getProfile: async () => ({ username: 'maler', display_name: 'Maler', avatar: snap.avatar, settings: {} }),
      getAvatars: async () => [],
    };
    window.SpioniroSocial.refresh = async () => {};
  }, ID);
}

for (const [name, vp, touch] of [['pc', { width: 1280, height: 800 }, false], ['ipad', { width: 1024, height: 768 }, true], ['ipad-hoch', { width: 768, height: 1024 }, true]]) {
  const ctx = await testContext({ viewport: vp, hasTouch: touch, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(baseUrl + '/games/uno/', { waitUntil: 'domcontentloaded' });
  await setup(page);
  await page.evaluate(() => window.SpioniroAccountUI.openSettings('profil'));
  await page.locator('#saSettings [data-sa-edit="avatar"]').click();
  await page.locator('#peDraw').click();
  const stage = page.locator('.sad-stage canvas');
  await stage.waitFor({ state: 'visible' });
  const box = await stage.boundingBox();
  assert.ok(box.width >= 220, `${name}: Zeichenfläche zu klein (${box.width})`);
  const pix = async () => page.evaluate(() => { const c = document.querySelector('.sad-stage canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 120 && d[i + 1] < 120) n++; return n; });
  const before = await pix();
  if (touch) {
    const cdp = await ctx.newCDPSession(page);
    const pt = (x, y) => [{ x: box.x + box.width * x, y: box.y + box.height * y, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(0.2, 0.3) });
    for (let i = 1; i <= 20; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(0.2 + i * 0.03, 0.3 + i * 0.02) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) await page.mouse.move(box.x + box.width * (0.2 + i * 0.03), box.y + box.height * (0.3 + i * 0.02));
    await page.mouse.up();
  }
  const after = await pix();
  assert.ok(after > before + 200, `${name}: Strich wurde nicht gezeichnet (${before} → ${after})`);
  await page.locator('.sad [data-act="undo"]').click();
  assert.equal(await pix(), before, `${name}: Rückgängig stellt die Fläche nicht wieder her`);
  // erneut malen (Maus reicht hier) + Radierer + Hintergrund
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5); await page.mouse.down();
  for (let i = 1; i <= 15; i++) await page.mouse.move(box.x + box.width * (0.3 + i * 0.03), box.y + box.height * 0.5);
  await page.mouse.up();
  await page.locator('.sad [data-color="#3fa7ff"]').click();
  await page.locator('.sad [data-act="bg"]').click();
  await page.locator('.sad [data-mode="eraser"]').click();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4); await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.6); await page.mouse.up();
  await page.screenshot({ path: `test-artifacts/custom-avatar-draw-${name}.png` });
  await page.locator('.sad [data-act="save"]').click();
  await page.locator('.sad').waitFor({ state: 'hidden' });
  const saved = await page.evaluate(() => window.__saved[0] || '');
  assert.match(saved, /^data:image\/(webp|png);base64,/, `${name}: kein Bild exportiert`);
  assert.ok(saved.length - saved.indexOf(',') - 1 <= 87000, `${name}: Bild > 64 KB`);
  const size = await page.evaluate(url => new Promise(r => { const i = new Image(); i.onload = () => r([i.width, i.height]); i.src = url; }), saved);
  assert.ok(size[0] <= 256 && size[0] === size[1], `${name}: Bildgröße ${size}`);
  // Kopf zeigt das eigene Bild (aus dem Cache, ohne erneuten Abruf)
  await page.waitForFunction(() => { const im = document.querySelector('#saSettings [data-sa-head-ava] svg.c-av-custom image'); return im && /^data:image\//.test(im.getAttribute('href') || ''); }, null, { timeout: 5000 });
  // Text-Verweis in einem Avatar-Kontext (wie in Lobbys) wird zum Bild
  await page.evaluate(id => { const d = document.createElement('div'); d.className = 'player-avatar'; d.id = '__cavTest'; d.textContent = `custom:${id}:1`; document.body.appendChild(d); }, ID);
  await page.waitForFunction(() => { const im = document.querySelector('#__cavTest svg.c-av-custom image'); return im && /^data:image\//.test(im.getAttribute('href') || ''); }, null, { timeout: 5000 });
  // Central identity rendering is shared by friends, games and leaderboards.
  await page.evaluate(id => {
    const d = document.createElement('div');
    d.id = '__identityAvatarTest';
    d.innerHTML = window.SpioniroPlayerIdentity.render({
      display_name: '<img src=x onerror="window.__avatarXss=true">',
      avatar: `custom:${id}:1`,
    });
    document.body.appendChild(d);
  }, ID);
  await page.waitForFunction(() => {
    const im = document.querySelector('#__identityAvatarTest .spi-avatar image');
    return im && /^data:image\//.test(im.getAttribute('href') || '');
  });
  assert.equal(await page.locator('#__identityAvatarTest img').count(), 0, 'Spielernamen müssen als Text bleiben');
  assert.equal(await page.evaluate(() => !!window.__avatarXss), false);
  await page.locator('#__identityAvatarTest').evaluate(node => node.remove());
  assert.equal(await page.evaluate(() => document.getElementById('__cavTest').textContent.includes('custom:')), false, `${name}: Verweis-Text sichtbar`);
  await page.screenshot({ path: `test-artifacts/custom-avatar-settings-${name}.png` });
  assert.deepEqual(errors, [], `${name}: Browserfehler`);
  await ctx.close();
}

// Gast: kein Mal-Button (Profil-Tab zeigt nur Anmelden/Registrieren)
{
  const ctx = await testContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.SpioniroAccountUI);
  await page.evaluate(() => window.SpioniroAccountUI.openSettings('profil'));
  await page.locator('#hubOverlay [data-sa-login]').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#peDraw').count(), 0, 'Gast sieht Mal-Button');
  // Gäste behalten SVG-Avatare
  assert.equal(await page.locator('#hubOverlay [data-sa-head-ava] svg.c-av').count(), 1);
  await ctx.close();
}
await browser.close();
console.log('Eigenes Profilbild: Malen (Maus/Touch), Rückgängig, Export ≤ 64 KB, Anzeige und Gast-Ansicht OK');
