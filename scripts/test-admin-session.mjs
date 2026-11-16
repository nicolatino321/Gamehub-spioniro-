import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseUrl = process.argv[2] || process.env.SPIONIRO_TEST_URL;
if (!baseUrl) throw new Error('Bitte eine Test-URL angeben.');

const dashboard = {
  actor: 'admin_test', stats: {}, accounts: [], race_lobbies: [], uno_lobbies: [],
  party_lobbies: [], race_history: [], tournaments: [], audit: [],
};

function accountSetup() {
  localStorage.setItem('spioniroAccountUsername', 'admin_test');
  localStorage.setItem('spioniroAccountCode', 'A1B2');
  localStorage.setItem('spioniroAccountSnapshot', JSON.stringify({
    user_id: '11111111-1111-4111-8111-111111111111',
    username: 'admin_test', display_name: 'Admin Test', role: 'dev', highscores: {},
  }));
  sessionStorage.setItem('spioniroAdminConsoleToken', 'admin-session-token');
}

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1000, height: 820 }, serviceWorkers: 'block' });
  await context.addInitScript(accountSetup);
  await context.route('https://cdn.jsdelivr.net/**', route => route.fulfill({
    contentType: 'text/javascript',
    body: `(() => {
      window.__adminRpcCalls = [];
      const dashboard = ${JSON.stringify(dashboard)};
      window.supabase = { createClient: () => ({ rpc: async (name) => {
        window.__adminRpcCalls.push(name);
        if (name === 'admin_console_dashboard') return { data: dashboard, error: null };
        if (name === 'admin_console_secret_codes') return { data: { codes: [] }, error: null };
        if (name === 'admin_console_rewards') return { data: { rewards: [] }, error: null };
        if (name === 'admin_console_create_secret_code') return { data: { secret_code: 'SUIKA-67-TEST', label: '67-Früchte' }, error: null };
        if (name === 'account_login') return { data: [{ ...dashboard, role: 'dev', username: 'admin_test', display_name: 'Admin Test' }], error: null };
        return { data: null, error: null };
      } }) };
    })();`,
  }));
  const page = await context.newPage();
  await page.clock.install();
  await page.goto(baseUrl.replace(/\/$/, '') + '/admin/?_session_test=' + Date.now(), { waitUntil: 'domcontentloaded' });
  await page.locator('#console').waitFor({ state: 'visible' });
  await page.locator('[data-view="secret-codes"]').click();
  await page.locator('#secretLabel').fill('Bleibt erhalten');
  await page.clock.fastForward(5 * 60 * 1000 + 100);
  assert.equal(await page.locator('#secretLabel').inputValue(), 'Bleibt erhalten');
  // Fokus verlassen (z. B. nach der Dateiauswahl): Der 15-s-Refresh darf das angefangene Formular trotzdem nicht neu zeichnen
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.clock.fastForward(60 * 1000);
  assert.equal(await page.locator('#secretLabel').inputValue(), 'Bleibt erhalten', 'Refresh hat das Formular ohne Fokus zurückgesetzt');
  assert.equal(await page.evaluate(() => window.__adminRpcCalls.filter(name => name === 'admin_console_dashboard').length >= 2), true);
  await page.locator('#secretPreset').selectOption('suika67');
  await page.locator('#createSecretCode').click();
  await page.locator('#latestSecretCode').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#latestSecretCode').inputValue(), 'SUIKA-67-TEST');
  assert.equal(await page.evaluate(() => window.__adminRpcCalls.includes('admin_console_create_secret_code')), true);
  await context.close();

  const expiredContext = await browser.newContext({ viewport: { width: 1000, height: 820 }, serviceWorkers: 'block' });
  await expiredContext.addInitScript(accountSetup);
  await expiredContext.route('https://cdn.jsdelivr.net/**', route => route.fulfill({
    contentType: 'text/javascript',
    body: `(() => {
      let dashboardCalls = 0;
      const dashboard = ${JSON.stringify(dashboard)};
      window.__secretCreateCalls = 0;
      window.supabase = { createClient: () => ({ rpc: async (name) => {
        if (name === 'admin_console_dashboard') {
          dashboardCalls += 1;
          return dashboardCalls === 1 ? { data: dashboard, error: null } : { data: null, error: { message: 'Admin-Sitzung ist abgelaufen' } };
        }
        if (name === 'admin_console_secret_codes') return { data: { codes: [] }, error: null };
        if (name === 'admin_console_rewards') return { data: { rewards: [] }, error: null };
        if (name === 'admin_console_create_secret_code') window.__secretCreateCalls += 1;
        if (name === 'account_login') return { data: [{ ...dashboard, role: 'dev', username: 'admin_test', display_name: 'Admin Test' }], error: null };
        return { data: null, error: null };
      } }) };
    })();`,
  }));
  const expiredPage = await expiredContext.newPage();
  await expiredPage.goto(baseUrl.replace(/\/$/, '') + '/admin/?_expired_test=' + Date.now(), { waitUntil: 'domcontentloaded' });
  await expiredPage.locator('#console').waitFor({ state: 'visible' });
  await expiredPage.locator('[data-view="secret-codes"]').click();
  await expiredPage.locator('#secretPreset').selectOption('suika67');
  await expiredPage.locator('#createSecretCode').click();
  await expiredPage.locator('#accessPanel').waitFor({ state: 'visible' });
  assert.match(await expiredPage.locator('#accessError').textContent(), /erneut mit dem Admin-Schlüssel anmelden/);
  assert.equal(await expiredPage.evaluate(() => sessionStorage.getItem('spioniroAdminConsoleToken')), null);
  assert.equal(await expiredPage.evaluate(() => window.__secretCreateCalls), 0);
  await expiredContext.close();

  const foreignFunctionContext = await browser.newContext({ viewport: { width: 1000, height: 820 }, serviceWorkers: 'block' });
  await foreignFunctionContext.addInitScript(accountSetup);
  await foreignFunctionContext.route('https://cdn.jsdelivr.net/**', route => route.fulfill({
    contentType: 'text/javascript',
    body: `(() => {
      const dashboard = ${JSON.stringify(dashboard)};
      window.supabase = { createClient: () => ({ rpc: async (name) => {
        if (name === 'admin_console_dashboard') return { data: dashboard, error: null };
        if (name === 'admin_console_secret_codes') return { data: { codes: [] }, error: null };
        if (name === 'admin_console_rewards') return { data: { rewards: [] }, error: null };
        if (name === 'account_login') return { data: [{ ...dashboard, role: 'dev', username: 'admin_test', display_name: 'Admin Test' }], error: null };
        return { data: null, error: null };
      } }) };
    })();`,
  }));
  await foreignFunctionContext.route('https://api.spioniro.de/functions/v1/secret-assets', route => route.fulfill({
    status: 401,
    contentType: 'application/json',
    body: JSON.stringify({ error: 'Admin-Sitzung ist abgelaufen' }),
  }));
  const foreignFunctionPage = await foreignFunctionContext.newPage();
  await foreignFunctionPage.goto(baseUrl.replace(/\/$/, '') + '/admin/?_foreign_function_test=' + Date.now(), { waitUntil: 'domcontentloaded' });
  await foreignFunctionPage.locator('#console').waitFor({ state: 'visible' });
  await foreignFunctionPage.locator('[data-view="secret-codes"]').click();
  // Seit 2026-11 ohne vorbelegte Beispielwerte: Vorlage „Privater Hintergrund“ + eigene Bezeichnung/Schlüssel
  assert.equal(await foreignFunctionPage.locator('#secretLabel').inputValue(), '', 'Bezeichnung ist vorbelegt');
  await foreignFunctionPage.locator('#secretPreset').selectOption('background');
  assert.equal(await foreignFunctionPage.locator('#secretKind').inputValue(), 'background');
  await foreignFunctionPage.locator('#secretLabel').fill('Test-Hintergrund');
  await foreignFunctionPage.locator('#secretKey').fill('background.test');
  await foreignFunctionPage.locator('#secretAssetFile').setInputFiles({
    name: 'private.png', mimeType: 'image/png', buffer: Buffer.from([137, 80, 78, 71]),
  });
  await foreignFunctionPage.locator('#createSecretCode').click();
  await foreignFunctionPage.getByText(/anderen Supabase-Projekt verbunden/).waitFor({ state: 'visible' });
  assert.equal(await foreignFunctionPage.locator('#console').isVisible(), true);
  assert.equal(await foreignFunctionPage.evaluate(() => sessionStorage.getItem('spioniroAdminConsoleToken')), 'admin-session-token');
  await foreignFunctionContext.close();

  console.log('Admin session tests: OK');
} finally {
  await browser.close();
}
