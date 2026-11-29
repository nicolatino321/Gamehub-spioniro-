// Schiffe versenken online mit zwei getrennten Sitzungen gegen das echte Backend:
// Lobby (Host startet, Items-Schalter), Platzieren trotz Heartbeat stabil, Sperre nach „Bereit“, Schuss auf beiden Seiten.
// Braucht die Migration 20261129150000_battleships_items.sql auf dem Server.
// Aufruf: node scripts/test-battleships-online.mjs http://127.0.0.1:3000
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = (process.argv[2] || 'http://127.0.0.1:3000').replace(/\/$/, '');
const browser = await chromium.launch();
async function open(name, viewport, mobile) {
  const ctx = await browser.newContext({ viewport, hasTouch: mobile, isMobile: mobile, serviceWorkers: 'block' });
  await ctx.addInitScript(n => { try { localStorage.setItem('battlePlayerId', 'qa-bs-' + n + '-' + Date.now()); localStorage.setItem('battleName', n); } catch (_) {} }, name);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.route('**/beta-guard.js*', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.route('**/online-gate.js*', r => r.fulfill({ contentType: 'text/javascript', body: 'window.SpioniroOnlineGate={protect(){},run(f){f()}}' }));
  await page.goto(base + '/games/battleships/');
  return { ctx, page, errors };
}
const A = await open('Host', { width: 1280, height: 800 }, false);
const B = await open('Gast', { width: 390, height: 844 }, true);
await A.page.locator('#smCreate').click();
await A.page.locator('#lobby:not(.hidden)').waitFor({ timeout: 15000 });
const code = (await A.page.locator('#lobby .room-code').textContent()).trim();
await B.page.locator('#smCode').fill(code); await B.page.locator('#smJoin').click();
await B.page.locator('#lobby:not(.hidden)').waitFor({ timeout: 15000 });
// Lobby wie bei den anderen Spielen: nur der Host schaltet Items und startet
assert.equal(await B.page.locator('#lobby [data-r="start"]:not(.hidden)').count(), 0, 'Gast sieht Start-Knopf');
await A.page.waitForFunction(() => !document.querySelector('#lobby [data-r="start"]').disabled, null, { timeout: 15000 });
const sw = A.page.locator('#lobby .switch');
if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
await B.page.waitForFunction(() => document.querySelector('#lobby .switch')?.getAttribute('aria-checked') === 'true', null, { timeout: 10000 });
await A.page.locator('#lobby [data-r="start"]').click();
for (const s of [A, B]) await s.page.locator('#screenPlace:not(.hidden)').waitFor({ timeout: 15000 });
// Länger als ein Heartbeat-Intervall (8 s) im Platzier-Bildschirm bleiben
await A.page.locator('#btnRandom').click();
await A.page.waitForTimeout(9500);
assert.ok(await A.page.locator('#screenPlace:not(.hidden)').count(), 'Host wurde während des Platzierens in den Warteraum geworfen');
assert.equal(await A.page.locator('#placeBoard .cell.ship').count(), 17, 'Platzierung ging verloren');
await A.page.locator('#btnReady').click();
await A.page.waitForFunction(() => document.getElementById('screenPlace').classList.contains('is-locked'), null, { timeout: 10000 });
assert.equal(await A.page.locator('#placeBoard .ship-el.pickable').count(), 0, 'nach Bereit noch verschiebbar');
await B.page.locator('#btnRandom').click(); await B.page.locator('#btnReady').click();
for (const s of [A, B]) await s.page.locator('#screenGame:not(.hidden)').waitFor({ timeout: 20000 });
const shooter = (await A.page.locator('#bigBoard.is-target').count()) ? A : B, other = shooter === A ? B : A;
await shooter.page.waitForFunction(() => document.querySelector('#bigBoard.is-target'), null, { timeout: 10000 });
await shooter.page.locator('#bigBoard .cell.open').first().click();
await shooter.page.waitForFunction(() => document.querySelector('#bigBoard .mark'), null, { timeout: 10000 });
await other.page.waitForFunction(() => document.querySelector('#bigBoard .mark, #miniBoard .mark'), null, { timeout: 15000 });
// Items online: Sonar-Knöpfe sichtbar, ohne Punkte gesperrt (Zählung testet test-battleships-sql)
for (const s of [A, B]) assert.ok(await s.page.locator('[data-items]:not([hidden]) .bs-sonar').count(), 'Items-Leiste fehlt');
assert.ok(await shooter.page.locator('[data-items]:not([hidden]) .bs-sonar').first().isDisabled(), 'Sonar ohne Punkte nutzbar');
console.log('✓ Schiffe online: Lobby (Host startet, Items-Schalter), Platzieren trotz Heartbeat, Sperre nach Bereit, Schuss beidseitig, Items-Leiste');
for (const s of [A, B]) await s.ctx.close();
assert.deepEqual([...A.errors, ...B.errors], [], 'Browserfehler');
await browser.close();
