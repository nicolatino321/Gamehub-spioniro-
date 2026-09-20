import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseUrl = process.argv[2] || process.env.SPIONIRO_TEST_URL;
if (!baseUrl) throw new Error('Bitte eine Test-URL angeben.');

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1000, height: 820 }, serviceWorkers: 'block' });
  await context.addInitScript(() => {
    localStorage.setItem('spioniroAccountUsername', 'reward_test');
    localStorage.setItem('spioniroAccountCode', 'R3W4');
    localStorage.setItem('spioniroAccountSnapshot', JSON.stringify({
      user_id: '11111111-1111-4111-8111-111111111111',
      username: 'reward_test', display_name: 'Reward Test', role: 'dev', highscores: {},
    }));
    sessionStorage.setItem('spioniroAdminConsoleToken', 'admin-test-token');
  });
  await context.route('https://cdn.jsdelivr.net/**', route => route.fulfill({
    contentType: 'text/javascript',
    body: `(() => {
      let confirmations = 0;
      window.__rewardRevealCalls = 0;
      const reward = () => ({
        id: '99999999-9999-4999-8999-999999999999', title: 'Amazon-Gutschein',
        description: 'Danke fürs Mitmachen!', has_code: true, has_url: true,
        confirmation_count: confirmations,
        created_at: new Date().toISOString(),
      });
      const response = async (name, args) => {
        if (name === 'account_login') return [{ user_id: '11111111-1111-4111-8111-111111111111', username: 'reward_test', display_name: 'Reward Test', role: 'dev', highscores: {} }];
        if (name === 'account_pending_rewards') return confirmations < 2 ? [reward()] : [];
        if (name === 'account_reveal_reward') {
          window.__rewardRevealCalls += 1;
          if (args.p_code !== 'R3W4') throw new Error('Anmeldung ungültig');
          return { reward_code: 'AMAZON-TEST-1234', reward_url: 'https://example.com/reward' };
        }
        if (name === 'account_confirm_reward') { confirmations += 1; return { confirmation_count: confirmations, done: confirmations >= 2 }; }
        if (name === 'admin_console_dashboard') return { actor: 'reward_test', stats: {}, accounts: [{ username: 'reward_test', display_name: 'Reward Test', role: 'dev' }], race_lobbies: [], uno_lobbies: [], party_lobbies: [], race_history: [], tournaments: [], audit: [] };
        if (name === 'admin_console_secret_codes') return { codes: [] };
        if (name === 'admin_console_rewards') return { rewards: [] };
        if (name === 'social_profile_get') return { user_id: '11111111-1111-4111-8111-111111111111', username: 'reward_test', display_name: 'Reward Test', settings: {}, presence: { status: 'ONLINE' }, is_self: true };
        if (name === 'social_friends_get' || name === 'social_invites_get' || name === 'social_notifications_get') return [];
        return null;
      };
      window.supabase = { createClient: () => ({
        rpc: async (name, args) => { try { return { data: await response(name, args || {}), error: null }; } catch (error) { return { data: null, error: { message: error.message } }; } },
        channel: () => { const channel = { on: () => channel, subscribe: callback => { setTimeout(() => callback && callback('SUBSCRIBED'), 0); return channel; }, track: async () => {}, untrack: async () => {}, send: async () => {}, presenceState: () => ({}) }; return channel; },
        removeChannel: async () => {}, getChannels: () => [],
      }) };
    })();`,
  }));

  const page = await context.newPage();
  await page.goto(baseUrl.replace(/\/$/, '') + '/?_reward_test=' + Date.now(), { waitUntil: 'domcontentloaded' });
  const alert = page.locator('.soc-reward-alert');
  await alert.waitFor({ state: 'visible', timeout: 15000 });
  assert.match(await alert.textContent(), /Du hast eine Belohnung/);
  await page.locator('.soc-launch').click();
  await page.locator('.soc-panel.open').waitFor({ state: 'visible' });
  await alert.click();
  assert.equal(await page.getByText('AMAZON-TEST-1234', { exact: true }).count(), 0);
  const loginCode = page.getByLabel('Login-Code');
  await loginCode.fill('FALSCH');
  await page.getByRole('button', { name: 'Code ansehen' }).click();
  await page.getByText('Anmeldung ungültig', { exact: true }).waitFor({ state: 'visible' });
  await loginCode.fill('R3W4');
  await page.getByRole('button', { name: 'Code ansehen' }).click();
  await page.getByText('AMAZON-TEST-1234', { exact: true }).waitFor({ state: 'visible' });
  await page.getByRole('button', { name: 'Code ausblenden' }).click();
  assert.equal(await page.getByText('AMAZON-TEST-1234', { exact: true }).count(), 0);
  assert.equal(await page.getByLabel('Login-Code').inputValue(), '');
  await page.getByLabel('Login-Code').fill('R3W4');
  await page.getByRole('button', { name: 'Code ansehen' }).click();
  await page.getByText('AMAZON-TEST-1234', { exact: true }).waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => window.__rewardRevealCalls), 3);
  await page.getByRole('button', { name: 'Ich habe sie eingelöst (1/2)' }).click();
  const finalConfirm = page.getByRole('button', { name: 'Ja, wirklich eingelöst (2/2)' });
  await finalConfirm.waitFor({ state: 'visible' });
  page.once('dialog', dialog => dialog.accept());
  await finalConfirm.click();
  await alert.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.soc-reward-card').count(), 0);

  const admin = await context.newPage();
  await admin.goto(baseUrl.replace(/\/$/, '') + '/admin/', { waitUntil: 'domcontentloaded' });
  assert.equal(await admin.locator('button[data-view="rewards"]').count(), 1);
  await admin.locator('button[data-view="rewards"]').click();
  await admin.locator('#rewardTarget').fill('reward_test');
  await admin.locator('#rewardCode').fill('BLEIBT-ERHALTEN');
  await admin.waitForTimeout(16000);
  assert.equal(await admin.locator('#rewardTarget').inputValue(), 'reward_test');
  assert.equal(await admin.locator('#rewardCode').inputValue(), 'BLEIBT-ERHALTEN');

  const fallbackContext = await browser.newContext({ viewport: { width: 1000, height: 820 }, serviceWorkers: 'block' });
  await fallbackContext.addInitScript(() => {
    localStorage.setItem('spioniroAccountUsername', 'reward_test');
    localStorage.setItem('spioniroAccountCode', 'R3W4');
    localStorage.setItem('spioniroAccountSnapshot', JSON.stringify({
      user_id: '11111111-1111-4111-8111-111111111111',
      username: 'reward_test', display_name: 'Reward Test', highscores: {},
    }));
  });
  await fallbackContext.route('https://cdn.jsdelivr.net/**', route => route.fulfill({
    contentType: 'text/javascript',
    body: `window.supabase={createClient:()=>({rpc:async name=>name==='account_pending_rewards'?{data:null,error:{message:'Could not find the function public.account_pending_rewards(p_code, p_username) in the schema cache'}}:{data:name==='social_profile_get'?{user_id:'11111111-1111-4111-8111-111111111111',username:'reward_test',display_name:'Reward Test',settings:{},presence:{status:'ONLINE'},is_self:true}:name==='account_login'?[{user_id:'11111111-1111-4111-8111-111111111111',username:'reward_test',display_name:'Reward Test',highscores:{}}]:[],error:null},channel:()=>{const c={on:()=>c,subscribe:fn=>{setTimeout(()=>fn&&fn('SUBSCRIBED'),0);return c},track:async()=>{},untrack:async()=>{},send:async()=>{},presenceState:()=>({})};return c},removeChannel:async()=>{},getChannels:()=>[]})};`,
  }));
  const fallbackPage = await fallbackContext.newPage();
  await fallbackPage.goto(baseUrl.replace(/\/$/, '') + '/?_reward_fallback=' + Date.now(), { waitUntil: 'domcontentloaded' });
  await fallbackPage.locator('.soc-launch').waitFor({ state: 'visible', timeout: 15000 });
  assert.equal(await fallbackPage.locator('.soc-reward-alert').isVisible(), false);
  assert.equal(await fallbackPage.locator('.soc-toast.error').count(), 0);
  await fallbackContext.close();

  console.log('Reward UI tests: OK');
} finally {
  await browser.close();
}
