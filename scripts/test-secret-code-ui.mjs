import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseUrl = process.argv[2] || process.env.SPIONIRO_TEST_URL;
if (!baseUrl) throw new Error('Bitte eine Test-URL angeben.');

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1000, height: 820 }, serviceWorkers: 'block' });
  await context.route('https://cdn.jsdelivr.net/**', route => route.fulfill({
    contentType: 'text/javascript',
    body: 'window.supabase={createClient:function(){return {rpc:async function(){return {data:null,error:null}}}}};',
  }));
  const page = await context.newPage();
  await page.goto(baseUrl.replace(/\/$/, '') + '/?_test=' + Date.now(), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.SpioniroAccountUI, null, { timeout: 15000 });
  await page.evaluate(() => {
    const rewards = [];
    window.SpioniroAccount = {
      isLoggedIn: () => true,
      getSnapshot: () => ({ display_name: 'Test', balance_cents: 0 }),
      getUsername: () => 'secret_test',
      getCode: () => 'A1B2',
      identityHtml: () => 'Test',
      badgeHtml: () => '',
      getSecretRewards: async () => rewards,
      redeemSecretCode: async code => {
        if (code !== 'TEST-CODE-123') throw new Error('Testcode wurde verändert');
        const unlocked = {
          entitlement_key: 'suika.skin.test',
          label: 'Test Suika Skin',
          reward: { game: 'suika', kind: 'image_skin' },
        };
        rewards.push(unlocked);
        return unlocked;
      },
      onChange: () => () => {},
      logout: () => {},
    };
    window.SpioniroAccountUI.openSettings();
  });

  await page.locator('.sa-overlay.visible').waitFor({ state: 'visible' });
  const moreTab = page.locator('.sa-tab[data-tab="mehr"]');
  assert.equal(await moreTab.count(), 1);
  assert.equal(await moreTab.isVisible(), true);
  await page.evaluate(() => document.querySelector('.sa-tab[data-tab="mehr"]')?.click());
  const input = page.locator('#saSecretCode');
  const redeem = page.getByRole('button', { name: 'Einlösen', exact: true });
  assert.equal(await input.isVisible(), true);
  assert.equal(await redeem.isVisible(), true);
  await input.fill('TEST-CODE-123');
  await redeem.click();
  await page.getByText('✓ Test Suika Skin', { exact: true }).waitFor({ state: 'visible' });
  await page.getByText('Test Suika Skin', { exact: true }).waitFor({ state: 'visible' });

  const admin = await context.newPage();
  await admin.goto(baseUrl.replace(/\/$/, '') + '/admin/', { waitUntil: 'domcontentloaded' });
  assert.equal(await admin.locator('button[data-view="secret-codes"]').count(), 1);

  console.log('Secret-code UI tests: OK');
} finally {
  await browser.close();
}
