import { chromium } from 'playwright';
import { readFile, mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';

const base = process.env.SPIONIRO_TEST_URL || 'http://127.0.0.1:3000';
await mkdir('test-artifacts', { recursive: true });
const browser = await chromium.launch({ headless: true });
const pageErrors = [];
const watch = page => page.on('pageerror', error => pageErrors.push(`${page.url()}: ${error.message}`));
async function waitUntil(check, message, timeout = 12000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error(message);
}

try {
  const admin = await browser.newPage({ viewport: { width: 1440, height: 980 } });
  watch(admin);
  await admin.goto(`${base}/admin/`, { waitUntil: 'domcontentloaded' });
  await admin.getByRole('heading', { name: 'ADMIN-KONSOLE' }).waitFor();
  await assert.doesNotReject(() => admin.getByLabel('Admin-Schlüssel').fill('nur-lokaler-ui-test'));
  assert.equal(await admin.getByRole('button', { name: 'Konsole öffnen' }).isVisible(), true);
  await admin.screenshot({ path: 'test-artifacts/admin-console-access.png', fullPage: true });

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const guestContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  for (const [ctx, name] of [[hostContext, 'host'], [guestContext, 'gast']]) {
    await ctx.addInitScript(n => {
    // Online-Modi nur mit Account (online-gate.js): Test-Account im Cache.
    localStorage.setItem('spioniroAccountUsername', `tr_${n}`);
    localStorage.setItem('spioniroAccountCode', 'AB12');
    localStorage.setItem('spioniroAccountSnapshot', JSON.stringify({ user_id: `00000000-0000-4000-8000-0000000000${n==='host'?'01':'02'}`, username: `tr_${n}`, display_name: `tr_${n}`, avatar: null, highscores: {} }));
    }, name);
    // Nur den Login-RPC beantworten (Test-Account existiert auf dem Server nicht);
    // Lobbys und Realtime laufen weiter gegen das echte Backend.
    await ctx.route('**/rest/v1/rpc/account_login*', route => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify([{ user_id: `00000000-0000-4000-8000-0000000000${name==='host'?'01':'02'}`, username: `tr_${name}`, display_name: `tr_${name}`, avatar: null, balance_cents: 0, highscores: {} }]),
    }));
  }
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  watch(host); watch(guest);
  await host.goto(`${base}/games/turborush/`, { waitUntil: 'domcontentloaded' });
  await host.locator('#loadingScreen').waitFor({ state: 'hidden', timeout: 20000 });
  // Startmenü im UNO-Stil: „Lobby erstellen“ direkt auf der Startkarte
  await host.locator('#smCreate').click();
  await host.locator('#screenLobby:not(.hidden)').waitFor({ timeout: 15000 });
  // Raumcodes sind 6 Zeichen aus Buchstaben und Ziffern (supabase/schema/63_room_codes.sql).
  const code = (await host.locator('#lobbyCodeDisplay').innerText()).replace(/[^A-Z0-9]/gi, '').toUpperCase();
  assert.match(code, /^[A-Z0-9]{6}$/);

  await guest.goto(`${base}/games/turborush/`, { waitUntil: 'domcontentloaded' });
  await guest.locator('#loadingScreen').waitFor({ state: 'hidden', timeout: 20000 });
  await guest.locator('#smCode').fill(code);
  await guest.locator('#smJoin').click();
  await guest.locator('#screenLobby:not(.hidden)').waitFor({ timeout: 15000 });
  // Kein „Bereit“ mehr: der Host kann sofort starten, der Bereit-Knopf ist verschwunden
  assert.equal(await guest.locator('#btnReady').isVisible(), false, 'Bereit-Knopf ist noch sichtbar');
  await waitUntil(() => host.locator('#btnStartRace').isEnabled(), 'Host-Start blieb gesperrt');
  await host.screenshot({ path: 'test-artifacts/turborush-online-ready.png', fullPage: true });
  await host.locator('#btnStartRace').click();
  await host.locator('#gameCanvas.active').waitFor({ timeout: 15000 });
  await Promise.allSettled([
    host.evaluate(() => window.MultiplayerManager?.leave?.()),
    guest.evaluate(() => window.MultiplayerManager?.leave?.()),
  ]);
  await hostContext.close(); await guestContext.close();

  const memory = await browser.newPage({ viewport: { width: 1180, height: 900 } });
  watch(memory);
  await memory.goto(`${base}/games/memory/`, { waitUntil: 'domcontentloaded' });
  await memory.evaluate(() => localStorage.removeItem('mem_players'));
  await memory.reload({ waitUntil: 'domcontentloaded' });
  await memory.locator('#smLocal').click();   // Startmenü: lokale Einstellungen öffnen
  await memory.locator('#playerNameInput').fill('Test 1');
  await memory.locator('#btnAddPlayer').click();
  await waitUntil(async () => await memory.locator('#playerList input[data-idx]').count() === 1, 'Erster Memory-Spieler fehlt');
  await memory.locator('#playerNameInput').fill('Test 2');
  await memory.locator('#btnAddPlayer').click();
  await waitUntil(async () => await memory.locator('#playerList input[data-idx]').count() === 2, 'Zweiter Memory-Spieler fehlt');
  assert.equal(await memory.locator('#playerList input[data-idx]').count(), 2, 'Memory-Spieler wurden nicht hinzugefügt');
  await memory.locator('#btnOfflineStart').click();
  await memory.locator('#screenGame:not(.hidden)').waitFor();
  const cards = memory.locator('.mem-card-wrap');
  assert.equal(await cards.count(), 24);
  await cards.nth(0).click(); await cards.nth(1).click();
  await memory.waitForTimeout(3300);
  const candidates = memory.locator('.mem-card-wrap:not(.matched)');
  assert.ok(await candidates.count() > 0);
  await candidates.nth(0).click();
  assert.equal(await candidates.nth(0).getAttribute('class').then(value => value.includes('flipped')), true);
  await memory.screenshot({ path: 'test-artifacts/memory-click-recovery.png', fullPage: true });

  const uno = await readFile('games/uno/index.html', 'utf8');
  assert.match(uno, /opp-badge next">Als Nächstes/);
  assert.match(uno, /nextActiveId===me\.id[\s\S]{0,180}meStatusText\.textContent='Als Nächstes'/);
  assert.doesNotMatch(uno, /Danach:/);
  assert.doesNotMatch(uno, /Color Clash/i);
  assert.match(uno, /lastAppliedRoomUpdate/);

  assert.deepEqual(pageErrors, [], `Browser errors:\n${pageErrors.join('\n')}`);
  console.log('Requested game fixes browser regression: OK');
} finally {
  if (pageErrors.length) console.error(pageErrors.join('\n'));
  await browser.close();
}
