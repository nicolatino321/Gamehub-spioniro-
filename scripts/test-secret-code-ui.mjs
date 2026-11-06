import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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
      getSecretAssetUrl: async () => ({ signed_url: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', expires_in: 90 }),
      redeemSecretCode: async code => {
        if (code !== 'TEST-CODE-123') throw new Error('Testcode wurde verändert');
        const unlocked = {
          entitlement_key: 'suika.skin.test',
          label: 'Test Suika Skin',
          reward: { game: 'global', kind: 'background', has_asset: true },
        };
        rewards.push(unlocked);
        return unlocked;
      },
      onChange: () => () => {},
      logout: () => {},
    };
    window.SpioniroAccountUI.openSettings();
  });

  // Profil/Konto/Extras sind Tabs der normalen Einstellungen (#hubOverlay), kein eigenes Profilfenster mehr.
  await page.locator('#hubOverlay.is-open').waitFor({ state: 'visible' });
  assert.equal(await page.locator('.sa-box-pro, .sa-tab[data-tab="mehr"], .sa-tab[data-tab="secret"]').count(), 0);
  const moreTab = page.locator('#hubOverlay .set-side [data-pane="extras"]');
  assert.equal(await moreTab.count(), 1);
  assert.equal(await moreTab.isVisible(), true);
  await moreTab.click();
  const input = page.locator('#saSecretCode');
  const redeem = page.getByRole('button', { name: 'Einlösen', exact: true });
  assert.equal(await input.isVisible(), true);
  assert.equal(await redeem.isVisible(), true);
  await input.fill('TEST-CODE-123');
  await redeem.click();
  await page.getByText('✓ Test Suika Skin', { exact: true }).waitFor({ state: 'visible' });
  await page.getByText('Test Suika Skin', { exact: true }).waitFor({ state: 'visible' });
  await page.getByRole('button', { name: 'Aktivieren', exact: true }).click();
  await page.waitForFunction(() => document.documentElement.classList.contains('secret-background-active'));
  assert.equal(await page.evaluate(() => window.SpioniroSecretBackground.getActive()), 'suika.skin.test');
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement, '::before').zIndex), '0');
  assert.match(await page.evaluate(() => getComputedStyle(document.documentElement, '::before').backgroundImage), /^url\(/);
  const removeBackground = page.getByRole('button', { name: 'Entfernen', exact: true });
  await removeBackground.waitFor({ state: 'visible' });
  await removeBackground.click();
  await page.evaluate(() => { window.SpioniroAccount.getSecretAssetUrl = async () => ({ signed_url: '/missing-secret-background.png' }); });
  await page.getByRole('button', { name: 'Aktivieren', exact: true }).click();
  await page.getByText('Der private Hintergrund konnte nicht geladen werden.', { exact: true }).waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => window.SpioniroSecretBackground.getActive()), '');
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('secret-background-active')), false);
  assert.equal(await page.evaluate(() => localStorage.getItem('spioniroSecretBackground')), null);
  await page.evaluate(() => { localStorage.setItem('spioniroSecretBackground', 'suika.skin.test'); window.dispatchEvent(new Event('spioniro:account')); });
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => localStorage.getItem('spioniroSecretBackground')), 'suika.skin.test');
  await page.evaluate(() => {
    window.SpioniroAccount.getSecretAssetUrl = async () => ({ signed_url: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==' });
    window.dispatchEvent(new Event('spioniro:account'));
  });
  await page.waitForFunction(() => document.documentElement.classList.contains('secret-background-active'));
  assert.equal(await page.evaluate(() => window.SpioniroSecretBackground.getActive()), 'suika.skin.test');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.SpioniroAccountUI);
  assert.equal(await page.evaluate(() => localStorage.getItem('spioniroSecretBackground')), 'suika.skin.test');
  await page.evaluate(() => {
    window.SpioniroAccount = {
      isLoggedIn: () => true,
      getSecretAssetUrl: async () => ({ signed_url: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==' }),
      onChange: () => () => {},
    };
    window.dispatchEvent(new Event('spioniro:account'));
  });
  await page.waitForFunction(() => document.documentElement.classList.contains('secret-background-active'));
  assert.equal(await page.locator('[data-family="black"]').count(), 0); // Black-Theme wurde entfernt

  const admin = await context.newPage();
  await admin.goto(baseUrl.replace(/\/$/, '') + '/admin/', { waitUntil: 'domcontentloaded' });
  assert.equal(await admin.locator('button[data-view="secret-codes"]').count(), 1);
  const adminSource = await readFile(new URL('../admin/app.js', import.meta.url), 'utf8');
  const accountSource = await readFile(new URL('../account.js', import.meta.url), 'utf8');
  const envSource = await readFile(new URL('../env.js', import.meta.url), 'utf8');
  assert.equal(adminSource.includes('id="secretAssetFile" type="file"'), true);
  assert.equal(adminSource.includes('p_asset_path:assetPath'), true);
  assert.equal(adminSource.includes('p_asset_url'), false);
  assert.equal(adminSource.includes('jdwpffuiyasmkslwzpky'), false);
  assert.equal(accountSource.includes('jdwpffuiyasmkslwzpky'), false);
  assert.equal(envSource.includes('SUPABASE_FUNCTIONS_URL: "https://api.spioniro.de/functions/v1"'), true);

  const urlContext = await browser.newContext({ viewport: { width: 1000, height: 820 }, serviceWorkers: 'block' });
  await urlContext.addInitScript(() => {
    localStorage.setItem('spioniroAccountUsername', 'asset_test');
    localStorage.setItem('spioniroAccountCode', 'A1B2');
    localStorage.setItem('spioniroAccountSnapshot', JSON.stringify({
      user_id: '11111111-1111-4111-8111-111111111111', username: 'asset_test', display_name: 'Asset Test', highscores: {},
    }));
  });
  await urlContext.route('https://cdn.jsdelivr.net/**', route => route.fulfill({
    contentType: 'text/javascript',
    body: `window.supabase={createClient:()=>({rpc:async name=>({data:name==='account_login'?[{user_id:'11111111-1111-4111-8111-111111111111',username:'asset_test',display_name:'Asset Test',highscores:{}}]:[],error:null})})};`,
  }));
  await urlContext.route('https://api.spioniro.de/functions/v1/secret-assets', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify({ signed_url: 'http://kong:8000/storage/v1/object/sign/secret-rewards/secret/test.png?token=private' }),
  }));
  const urlPage = await urlContext.newPage();
  await urlPage.goto(baseUrl.replace(/\/$/, '') + '/?_asset_url_test=' + Date.now(), { waitUntil: 'domcontentloaded' });
  await urlPage.waitForFunction(() => window.SpioniroAccount?.isLoggedIn?.());
  const normalized = await urlPage.evaluate(() => window.SpioniroAccount.getSecretAssetUrl('background.filip'));
  assert.equal(normalized.signed_url, 'https://api.spioniro.de/storage/v1/object/sign/secret-rewards/secret/test.png?token=private');
  await urlContext.close();

  const gameContext = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await gameContext.addInitScript(() => localStorage.setItem('spioniroSecretBackground', 'background.filip'));
  await gameContext.route('https://cdn.jsdelivr.net/**', route => route.fulfill({
    contentType: 'text/javascript',
    body: 'window.supabase={createClient:function(){return {rpc:async function(){return {data:null,error:null}}}}};',
  }));
  const gamePage = await gameContext.newPage();
  await gamePage.goto(baseUrl.replace(/\/$/, '') + '/games/wordle/', { waitUntil: 'domcontentloaded' });
  await gamePage.waitForFunction(() => !!window.SpioniroSecretBackground);
  assert.equal(await gamePage.evaluate(() => document.documentElement.classList.contains('secret-background-active')), false);
  assert.equal(await gamePage.evaluate(() => getComputedStyle(document.documentElement, '::before').backgroundImage), 'none');
  assert.equal(await gamePage.evaluate(() => localStorage.getItem('spioniroSecretBackground')), 'background.filip');
  await gameContext.close();

  console.log('Secret-code UI tests: OK');
} finally {
  await browser.close();
}
