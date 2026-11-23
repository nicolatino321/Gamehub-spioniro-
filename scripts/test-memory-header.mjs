import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseUrl = process.argv[2] || process.env.SPIONIRO_TEST_URL;
if (!baseUrl) throw new Error('Bitte eine Test-URL angeben.');

const browser = await chromium.launch({ headless: true, ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}) });
try {
  const context = await browser.newContext({ viewport: { width: 430, height: 932 } /* große Handys; ≤420 px blendet die Online-Pille aus */, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.route('https://unpkg.com/**', route => route.fulfill({
    contentType: 'text/javascript',
    body: `window.supabase={createClient:()=>({channel:()=>{const c={on:()=>c,subscribe:fn=>{fn&&fn('SUBSCRIBED');return c},track:async()=>{},presenceState:()=>({})};return c}})};`,
  }));
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
  await page.goto(baseUrl.replace(/\/$/, '') + '/games/memory/', { waitUntil: 'domcontentloaded' });

  // Online-Counter nur auf der Hub-Startseite – auf Spielseiten entfernt
  await page.waitForTimeout(600);
  assert.equal(await page.locator('#hubOnlinePill').count(), 0, 'Online-Counter darf auf der Memory-Seite nicht erscheinen');

  // Startmenü im UNO-Stil: Spielerliste erscheint nach „Lokal spielen“
  await page.locator('#smLocal').click();
  const playerInput = page.locator('#playerNameInput');
  const addPlayerButton = page.locator('#btnAddPlayer');
  assert.equal(await playerInput.count(), 1);
  assert.equal(await addPlayerButton.count(), 1);
  await playerInput.fill('Spieler 1');
  await addPlayerButton.click();
  await playerInput.fill('Spieler 2');
  await addPlayerButton.click();

  const startButton = page.locator('#btnOfflineStart');
  assert.equal(await startButton.count(), 1);
  await startButton.click();
  await page.locator('#screenGame:not(.hidden)').waitFor({ state: 'visible', timeout: 10000 });
  assert.equal(await page.locator('.memory-topbar-status').isVisible(), false);
  // Auch der Hub zeigt den Online-Zähler nicht mehr
  await page.goto(baseUrl.replace(/\/$/, '') + '/', { waitUntil: 'domcontentloaded' });
  await page.locator('#hubFeedbackBtn').waitFor({ state: 'visible', timeout: 10000 });
  assert.equal(await page.locator('#hubOnlinePill, .online-pill').count(), 0, 'Online-Zähler darf im Hub nicht mehr erscheinen');
  console.log('Memory header test: OK');
} finally {
  await browser.close();
}
