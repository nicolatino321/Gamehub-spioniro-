// Bann-System im Browser (Playwright, Server-Antworten simuliert – kein Backend nötig):
//   • Namensbann  → Vollbild „Name ändern“, Seite dahinter gesperrt, Fehlermeldungen, Erfolg schließt den Bildschirm
//   • Sperre      → Vollbild „Account gesperrt“ mit Grund, „Erneut prüfen“, „Abmelden“
//   • Bestenlisten-Bann → Hinweis (wegklickbar, einmal pro Sitzung)
//   • normaler Account → ban-ui.js wird nie geladen
// Aufruf: node scripts/test-account-bans-ui.mjs http://127.0.0.1:3100
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = (process.argv[2] || 'http://127.0.0.1:3100').replace(/\/$/, '');
const browser = await chromium.launch();

const ROW = { user_id: 'u-1', username: 'qban', display_name: 'Player48213', avatar: null, balance_cents: 1000, highscores: {}, role: null,
  last_name_change_at: null, last_code_change_at: null, ban_name: false, ban_name_prev: null, ban_leaderboard: false, ban_reason: null };

async function open(state, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => { try { localStorage.setItem('spioniroAccountUsername', 'qban'); localStorage.setItem('spioniroAccountCode', 'AB12'); } catch (_) {} });
  const page = await ctx.newPage();
  const calls = { login: 0, changeName: [], banUi: 0 };
  page.on('request', r => { if (/\/ban-ui\.js/.test(r.url())) calls.banUi++; });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  let current = state;
  await page.route('**/rest/v1/rpc/account_login', route => {
    calls.login++;
    if (current.locked) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: 'Account gesperrt', details: current.reason || '', hint: null }) });
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ ...ROW, ...current.row }]) });
  });
  await page.route('**/rest/v1/rpc/account_change_name', route => {
    const body = JSON.parse(route.request().postData() || '{}'); calls.changeName.push(body.p_new_display);
    if (/^player/i.test(body.p_new_display) || /^alter name$/i.test(body.p_new_display)) {
      return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: 'Dieser Name ist nicht zulässig – bitte wähle einen anderen Namen.', details: null, hint: null }) });
    }
    current = { row: { display_name: body.p_new_display, ban_name: false, ban_name_prev: null, ban_reason: null } };
    route.fulfill({ status: 204, body: '' });
  });
  await page.goto(base + (opts.path || '/games/memory/'));
  return { ctx, page, calls, errors, set: s => { current = s; } };
}
const overlay = p => p.locator('.bn-overlay');

// ── Normaler Account: keine Bann-Oberfläche ──────────────────────────────────────
{
  const { ctx, page, calls, errors } = await open({ row: { display_name: 'Max' } });
  await page.waitForFunction(() => window.SpioniroAccount && SpioniroAccount.isLoggedIn(), null, { timeout: 15000 });
  await page.waitForTimeout(500);
  assert.equal(await overlay(page).count(), 0); assert.equal(calls.banUi, 0, 'ban-ui.js ohne Bann geladen');
  assert.equal(await page.evaluate(() => window.SpioniroBanUI === undefined), true);
  assert.deepEqual(errors, []); await ctx.close();
  console.log('✓ Normaler Account: kein Bann-Bildschirm, ban-ui.js wird nicht geladen');
}

// ── Namensbann ───────────────────────────────────────────────────────────────────
{
  const { ctx, page, calls, errors } = await open({ row: { ban_name: true, ban_name_prev: 'Alter Name', ban_reason: 'Beleidigung' } });
  await overlay(page).waitFor({ timeout: 15000 });
  assert.equal(await page.locator('#bnTitle').textContent(), 'Name ändern');
  const text = await page.locator('#bnText').textContent();
  assert.match(text, /Alter Name/); assert.match(text, /nicht zulässig/); assert.match(text, /Player48213/); assert.match(text, /nicht benutzen/);
  assert.match(await page.locator('.bn-reason').textContent(), /Beleidigung/);
  // Seite dahinter ist gesperrt
  assert.equal(await page.evaluate(() => [...document.body.children].filter(e => !e.classList.contains('bn-overlay') && e.tagName !== 'SCRIPT' && e.tagName !== 'STYLE').every(e => e.inert)), true, 'Seite nicht inert');
  if (process.env.SHOT_DIR) await page.screenshot({ path: process.env.SHOT_DIR + '/ban-name.png' });
  // Zu kurz / „Player…“ / alter Name → Fehlermeldung, kein Serveraufruf bei lokalen Fehlern
  await page.fill('#bnName', 'A'); await page.click('#bnSave');
  assert.match(await page.locator('#bnError').textContent(), /2 bis 20/);
  await page.fill('#bnName', 'Player99'); await page.click('#bnSave');
  assert.match(await page.locator('#bnError').textContent(), /nicht zulässig/);
  await page.fill('#bnName', 'alter name'); await page.click('#bnSave');
  assert.match(await page.locator('#bnError').textContent(), /nicht zulässig/);
  assert.deepEqual(calls.changeName, [], 'unzulässige Namen dürfen nicht zum Server');
  // Server lehnt einen ähnlichen Namen ab → Meldung des Servers
  await page.fill('#bnName', 'Alter Name'); await page.evaluate(() => { document.getElementById('bnName').value = 'ALTER NAME'; });
  await page.click('#bnSave');
  assert.match(await page.locator('#bnError').textContent(), /nicht zulässig/);
  // Gültiger Name: Bildschirm verschwindet, Seite wieder bedienbar
  await page.fill('#bnName', 'Hans Wurst'); await page.press('#bnName', 'Enter');
  await overlay(page).waitFor({ state: 'detached', timeout: 5000 });
  assert.deepEqual(calls.changeName.at(-1), 'Hans Wurst');
  assert.equal(await page.evaluate(() => [...document.body.children].some(e => e.inert)), false, 'Seite bleibt gesperrt');
  assert.equal(await page.evaluate(() => SpioniroAccount.getDisplayName()), 'Hans Wurst');
  assert.equal(await page.evaluate(() => SpioniroAccount.getBan().blocked), false);
  assert.deepEqual(errors, []); await ctx.close();
  console.log('✓ Namensbann: „Name ändern“-Vollbild, Seite gesperrt, unzulässige Namen abgelehnt, neuer Name hebt den Bann auf');
}

// ── Namensbann bleibt nach Neuladen, „Abmelden“ ──────────────────────────────────
{
  const { ctx, page } = await open({ row: { ban_name: true, ban_name_prev: 'X Y', display_name: 'Player11111' } });
  await overlay(page).waitFor({ timeout: 15000 });
  await page.reload(); await overlay(page).waitFor({ timeout: 15000 });
  await page.click('#bnLogout');
  await overlay(page).waitFor({ state: 'detached', timeout: 5000 });
  assert.equal(await page.evaluate(() => SpioniroAccount.isLoggedIn()), false);
  await ctx.close();
  console.log('✓ Namensbann bleibt nach Neuladen; „Abmelden“ führt aus dem Account');
}

// ── Komplette Sperre ─────────────────────────────────────────────────────────────
{
  const h = await open({ locked: true, reason: 'Betrug' });
  await overlay(h.page).waitFor({ timeout: 15000 });
  assert.equal(await h.page.locator('#bnTitle').textContent(), 'Account gesperrt');
  assert.match(await h.page.locator('.bn-reason').textContent(), /Betrug/);
  assert.equal(await h.page.locator('#bnName').count(), 0);
  await h.page.click('#bnRecheck');
  await h.page.waitForFunction(() => /weiterhin gesperrt/.test(document.getElementById('bnError').textContent));
  // Admin hebt die Sperre auf → „Erneut prüfen“ öffnet den Account wieder
  h.set({ row: { display_name: 'Max' } });
  await h.page.click('#bnRecheck');
  await overlay(h.page).waitFor({ state: 'detached', timeout: 5000 });
  assert.deepEqual(h.errors, []); await h.ctx.close();
  console.log('✓ Sperre: „Account gesperrt“ mit Grund, „Erneut prüfen“ bleibt gesperrt bzw. öffnet nach Entsperren');
}

// ── Bestenlisten-Bann: Hinweis, kein Blocker ─────────────────────────────────────
{
  const { ctx, page, errors } = await open({ row: { ban_leaderboard: true, ban_reason: 'Cheating' } });
  await page.locator('.bn-note').waitFor({ timeout: 15000 });
  assert.equal(await overlay(page).count(), 0, 'Bestenlisten-Bann darf nicht blockieren');
  assert.match(await page.locator('.bn-note').textContent(), /Bestenlisten/); assert.match(await page.locator('.bn-note').textContent(), /Cheating/);
  assert.equal(await page.evaluate(() => [...document.body.children].some(e => e.inert)), false);
  await page.click('.bn-note button'); assert.equal(await page.locator('.bn-note').count(), 0);
  await page.reload(); await page.waitForTimeout(1500);
  assert.equal(await page.locator('.bn-note').count(), 0, 'Hinweis kam in derselben Sitzung wieder');
  assert.deepEqual(errors, []); await ctx.close();
  console.log('✓ Bestenlisten-Bann: wegklickbarer Hinweis, Seite bleibt benutzbar');
}
// ── Admin-Konsole: Abschnitt „Sperren & Bann“ (Server-Aufrufe simuliert) ────────────
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/admin/');
  await page.waitForFunction(() => window.SpioniroAdminAccounts);
  const calls = await page.evaluate(async () => {
    const calls = [];
    const acct = (username, extra) => ({ username, display_name: username.toUpperCase(), role: '', locked: false, ban_name: false, ban_leaderboard: false, ban_reason: null,
      is_online: false, created_at: new Date().toISOString(), last_seen_at: new Date().toISOString(), highscore_count: 0, balance_cents: 0, ...extra });
    const profile = { ...acct('opfer'), highscores: {}, activity: [], audit: [] };
    const api = { token: 'tok', toast: m => calls.push(['toast', m]), reload: async () => { calls.push(['reload']); window.SpioniroAdminAccounts.render(data, api); }, handleError: () => false,
      rpc: async (name, args) => { calls.push([name, args]); return name === 'admin_console_account_detail' ? profile : { ok: true, deleted: { casino: 2, geo: 1 }, display_name: 'Player12345' }; } };
    const data = { generated_at: new Date().toISOString(), accounts: [acct('opfer'), acct('boese', { ban_name: true }), acct('cheater', { ban_leaderboard: true })] };
    document.getElementById('console').classList.remove('hidden');
    window.SpioniroAdminAccounts.render(data, api);
    calls.push(['rows', [...document.querySelectorAll('#accountRows tr')].map(r => r.innerText)]);
    // Filter „Gebannt“
    const f = document.getElementById('accountFilter'); f.value = 'banned'; f.dispatchEvent(new Event('change'));
    calls.push(['banned-rows', document.querySelectorAll('#accountRows tr').length]);
    f.value = 'all'; f.dispatchEvent(new Event('change'));
    document.querySelector('[data-account="opfer"]').click();
    await new Promise(r => setTimeout(r, 200));
    calls.push(['buttons', [...document.querySelectorAll('#accountDetail [data-ban]')].map(b => b.dataset.ban + ':' + b.dataset.on + ':' + b.textContent)]);
    window.confirm = () => true;
    document.getElementById('banReason').value = 'Beleidigender Name';
    document.querySelector('#accountDetail [data-ban="name"]').click();
    await new Promise(r => setTimeout(r, 100));
    document.querySelector('#accountDetail [data-ban="leaderboard"]').click();
    await new Promise(r => setTimeout(r, 100));
    return calls;
  });
  const rows = calls.find(c => c[0] === 'rows')[1].map(r => r.replace(/\s+/g, ' '));
  assert.ok(/Namensbann/.test(rows[1]) && /Bestenlisten-Bann/.test(rows[2]), 'Liste zeigt die Bann-Arten: ' + rows.join(' | '));
  assert.equal(calls.find(c => c[0] === 'banned-rows')[1], 2, 'Filter „Gebannt“');
  assert.deepEqual(calls.find(c => c[0] === 'buttons')[1].map(s => s.split(':').slice(0, 2).join(':')), ['name:1', 'leaderboard:1', 'lock:1']);
  const bans = calls.filter(c => c[0] === 'admin_console_set_account_ban').map(c => c[1]);
  assert.deepEqual(bans[0], { p_token: 'tok', p_target_username: 'opfer', p_kind: 'name', p_on: true, p_reason: 'Beleidigender Name' });
  assert.equal(bans[1].p_kind, 'leaderboard'); assert.equal(bans[1].p_on, true);
  assert.ok(calls.some(c => c[0] === 'toast' && /Name gesperrt → Player12345/.test(c[1])), 'Toast Namensbann');
  assert.ok(calls.some(c => c[0] === 'reload'), 'Liste wird neu geladen');
  assert.deepEqual(errors, []); await ctx.close();
  console.log('✓ Admin-Konsole: Bann-Arten in der Liste, Filter „Gebannt“, drei Knöpfe mit Grund → richtige RPC-Aufrufe');
}
await browser.close();
