import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseUrl = process.argv[2] || process.env.SPIONIRO_TEST_URL;
if (!baseUrl) throw new Error('Bitte eine Test-URL angeben.');

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.route('https://unpkg.com/**', route => route.fulfill({
    contentType: 'text/javascript',
    body: `window.supabase={createClient:()=>({channel:()=>{const c={on:()=>c,subscribe:fn=>{fn&&fn('SUBSCRIBED');return c},track:async()=>{},presenceState:()=>({})};return c}})};`,
  }));
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
  await page.goto(baseUrl.replace(/\/$/, '') + '/games/memory/', { waitUntil: 'domcontentloaded' });

  const pill = page.locator('#hubOnlinePill.online-pill');
  await pill.waitFor({ state: 'visible', timeout: 10000 });
  const styles = await pill.evaluate(element => {
    const computed = getComputedStyle(element);
    const dot = element.querySelector('.dot');
    return {
      display: computed.display,
      height: computed.height,
      radius: computed.borderRadius,
      dotWidth: dot ? getComputedStyle(dot).width : '',
    };
  });
  assert.ok(['flex', 'inline-flex'].includes(styles.display));
  assert.equal(styles.height, '36px');
  assert.equal(styles.radius, '999px');
  assert.equal(styles.dotWidth, '7px');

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
  console.log('Memory header test: OK');
} finally {
  await browser.close();
}
