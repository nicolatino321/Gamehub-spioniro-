import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const baseUrl = process.argv[2] || process.env.SPIONIRO_TEST_URL;
if (!baseUrl) throw new Error('Bitte eine Test-URL angeben.');

const browser = await chromium.launch({ headless: true });

async function openSuika(entitled, width = 375) {
  const context = await browser.newContext({ viewport: { width, height: 812 }, serviceWorkers: 'block' });
  await context.route('https://cdn.jsdelivr.net/**', route => route.fulfill({
    contentType: 'text/javascript',
    body: 'window.supabase={createClient:function(){return {rpc:async function(){return {data:[],error:null}}}}};',
  }));
  await context.route('**/account.js*', route => route.fulfill({
    contentType: 'text/javascript',
    body: `window.SpioniroAccount={
      isLoggedIn:()=>true,
      getUsername:()=>"suika_test",
      getSnapshot:()=>({display_name:"Test",balance_cents:0}),
      getSecretRewards:async()=>${entitled ? '[{entitlement_key:"suika.fruits.67",label:"67-Früchte",reward:{game:"suika",kind:"cosmetic"}}]' : '[]'},
      hasEntitlement:key=>${entitled ? 'key==="suika.fruits.67"' : 'false'},
      onChange:fn=>{fn({display_name:"Test"});return()=>{}},
      identityHtml:()=>"Test",badgeHtml:()=>"",logout:()=>{}
    };`,
  }));
  const page = await context.newPage();
  await page.goto(baseUrl.replace(/\/$/, '') + '/games/suika/?test67=' + Date.now(), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.SuikaGame && !!window.SpioniroAccount, null, { timeout: 15000 });
  await page.locator('#btnSettings').click();
  await page.locator('#overlaySettings.show').waitFor({ state: 'visible' });
  await page.waitForTimeout(80);
  return { context, page };
}

try {
  const locked = await openSuika(false);
  assert.equal(await locked.page.locator('#suika67Setting').isVisible(), false);
  assert.equal(await locked.page.evaluate(() => window.SuikaGame.is67Enabled()), false);
  await locked.context.close();

  const unlocked = await openSuika(true);
  const setting = unlocked.page.locator('#suika67Setting');
  const toggle = unlocked.page.locator('#suika67Toggle');
  assert.equal(await setting.isVisible(), true);
  assert.equal(await toggle.isChecked(), true);
  assert.equal(await unlocked.page.evaluate(() => window.SuikaGame.is67Enabled()), true);

  await toggle.uncheck();
  assert.equal(await unlocked.page.evaluate(() => window.SuikaGame.is67Enabled()), false);
  assert.equal(await unlocked.page.evaluate(() => localStorage.getItem('suika67Enabled:suika_test')), '0');

  await unlocked.page.reload({ waitUntil: 'domcontentloaded' });
  await unlocked.page.waitForFunction(() => !!window.SuikaGame && !!window.SpioniroAccount, null, { timeout: 15000 });
  await unlocked.page.locator('#btnSettings').click();
  await unlocked.page.locator('#overlaySettings.show').waitFor({ state: 'visible' });
  await unlocked.page.waitForTimeout(80);
  assert.equal(await unlocked.page.locator('#suika67Setting').isVisible(), true);
  assert.equal(await unlocked.page.locator('#suika67Toggle').isChecked(), false);
  assert.equal(await unlocked.page.evaluate(() => window.SuikaGame.is67Enabled()), false);
  await unlocked.context.close();

  for (const width of [320, 414, 768]) {
    const responsive = await openSuika(true, width);
    assert.equal(await responsive.page.locator('#suika67Setting').isVisible(), true);
    assert.equal(await responsive.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await responsive.context.close();
  }

  const adminSource = await readFile(new URL('../admin/app.js', import.meta.url), 'utf8');
  assert.equal(adminSource.includes("$('secretKey').value='suika.fruits.67'"), true);
  assert.equal(adminSource.includes("$('secretKind').value='cosmetic'"), true);
  console.log('Suika 67 entitlement tests: OK');
} finally {
  await browser.close();
}
