// Online nur mit Account: Gäste sehen ausgegraute Online-Einstiege, ein Tipp zeigt
// „Du brauchst einen Account" (Anmelden/Registrieren), nach dem Login geht es direkt
// weiter. Einladungslinks warten ebenfalls auf den Login. Offline bleibt frei.
// Aufruf: node scripts/test-online-gate.mjs http://127.0.0.1:3001
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = (process.argv[2] || process.env.SPIONIRO_TEST_URL || 'http://127.0.0.1:3001').replace(/\/$/, '');
const fakeSupabase = 'window.supabase={createClient:()=>({channel:()=>({on(){return this},subscribe(){return this},track:async()=>{},send:async()=>{},untrack(){}}),removeChannel(){},from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:null,error:null}),single:async()=>({data:null,error:null}),insert:async()=>({data:null,error:null}),update(){return this},upsert:async()=>({data:null,error:null}),delete(){return this},order(){return this},limit:async()=>({data:[],error:null})}),rpc:async()=>({data:null,error:null})})};';

// [Name, Pfad, Online-Einstieg, Erfolgsprüfung nach Login, Offline-Elemente die frei bleiben, Original-Knopf hinter „Lobby erstellen"]
// Startmenü im UNO-Stil (games/shared/start-menu.js): #smCreate löst den vorhandenen Erstellen-Knopf aus.
const OK = () => window.__ogOk === true;
const GAMES = [
  ['spioniro', '/games/spioniro/', '#smCreate', OK, ['#smLocal', '#btnSettings'], '#btnHost'],
  ['uno', '/games/uno/', '#btnHost', () => window.__ogHost === true, [], null],
  ['memory', '/games/memory/', '#smCreate', OK, ['#smLocal'], '#btnCreateLobby'],
  ['turborush', '/games/turborush/', '#smCreate', OK, ['#btnSolo', '#btnTimeTrial'], '#btnCreate'],
  ['chess', '/games/chess/', '#smCreate', OK, ['#smLocal'], '#btnCreate'],
  ['connect4', '/games/connect-four/', '#smCreate', OK, ['#smLocal'], '#createBtn'],
  ['battleships', '/games/battleships/', '#smCreate', OK, ['#smLocal'], '#btnCreate'],
  ['poker', '/games/casino/poker/', '#smCreate', OK, ['#smLocal'], '#pkBtnCreate'],
];

const browser = await chromium.launch({ headless: true });
const fails = [];
async function newPage(ctx) {
  const page = await ctx.newPage();
  await page.route('https://cdn.jsdelivr.net/**', r => r.fulfill({ contentType: 'text/javascript', body: fakeSupabase }));
  await page.route('https://unpkg.com/**', r => r.fulfill({ contentType: 'text/javascript', body: fakeSupabase }));
  await page.route('https://fonts.googleapis.com/**', r => r.abort());
  await page.route('**/beta-guard.js*', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  return page;
}
// Login-Attrappe: login() setzt den Zustand, wie account.js es tun würde.
async function stubLogin(page) {
  await page.evaluate(() => {
    const real = window.SpioniroAccount || {};
    let logged = false;
    const snap = { user_id: 'u1', username: 'gate', display_name: 'Gate', avatar: '🦊' };
    window.SpioniroAccount = Object.assign({}, real, {
      isLoggedIn: () => logged, getSnapshot: () => (logged ? snap : null), getUsername: () => (logged ? 'gate' : null),
      getCode: () => (logged ? 'AB12' : null), getDisplayName: () => 'Gate', getAvatar: () => '🦊', getUserId: () => 'u1',
      onChange: () => () => {}, login: async () => { logged = true; return snap; },
    });
  });
}

for (const [label, vp] of [['handy', { width: 390, height: 844 }], ['ipad', { width: 1024, height: 768 }], ['pc', { width: 1280, height: 800 }]]) {
  const ctx = await browser.newContext({ viewport: vp, serviceWorkers: 'block', hasTouch: label !== 'pc' });
  for (const [name, path, entry, success, offline, hook] of GAMES) {
    const page = await newPage(ctx);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    try {
      await page.goto(base + path, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => !!window.SpioniroAccountUI && !!window.SpioniroAccount, null, { timeout: 15000 });
      await stubLogin(page);
      await page.evaluate(() => window.SpioniroOnlineGate.refresh());
      if (name === 'uno') await page.evaluate(() => { window.hostRoom = () => { window.__ogHost = true; }; window.createRoom = window.hostRoom; document.getElementById('btnHost').addEventListener('click', () => { window.__ogHost = true; }); });
      // Original-Knopf beobachten (Bubble-Phase: läuft nur, wenn das Gate den Klick durchlässt)
      if (hook) await page.evaluate(sel => document.querySelector(sel).addEventListener('click', () => { window.__ogOk = true; }), hook);
      // Code-Feld im Startmenü ist ebenfalls gesperrt
      if (entry === '#smCreate') assert.equal(await page.locator('#smCode').evaluate(e => e.classList.contains('og-locked')), true, `${name}: Code-Feld nicht ausgegraut`);
      const el = page.locator(entry).first();
      await el.waitFor({ state: 'attached' });
      // Spioniro: Online-Knopf sitzt im Kopf; Turbo Rush: Startkarte – beides direkt sichtbar.
      assert.equal(await el.evaluate(e => e.classList.contains('og-locked') && e.getAttribute('aria-disabled') === 'true'), true, `${name}: Online-Einstieg nicht ausgegraut`);
      for (const off of offline) {
        const o = page.locator(off).first();
        if (await o.count()) assert.equal(await o.evaluate(e => e.classList.contains('og-locked')), false, `${name}: Offline-Element ${off} gesperrt`);
      }
      try { await el.waitFor({ state: 'visible', timeout: 5000 }); } catch (_) { await el.evaluate(e => e.scrollIntoView()); }
      await el.click({ force: true });
      const dlg = page.locator('.sa-overlay.visible');
      await dlg.waitFor({ state: 'visible', timeout: 5000 });
      const text = await dlg.innerText();
      assert.match(text, /Du brauchst einen Account/, `${name}: Hinweistext fehlt`);
      assert.equal(await dlg.getByRole('button', { name: 'Anmelden' }).count(), 1, `${name}: Anmelden fehlt`);
      assert.equal(await dlg.getByRole('button', { name: 'Registrieren' }).count(), 1, `${name}: Registrieren fehlt`);
      assert.equal(await page.evaluate(success), false, `${name}: Online-Aktion lief ohne Account`);
      if (label === 'ipad') await page.screenshot({ path: `test-artifacts/online-gate-${name}-${label}.png` });
      await dlg.getByRole('button', { name: 'Anmelden' }).click();
      await page.locator('#saLogUser').fill('gate');
      await page.locator('#saLogCode').fill('AB12');
      await page.locator('#saLogBtn').click();
      await page.waitForFunction(success, null, { timeout: 5000 });
      assert.equal(await el.evaluate(e => e.classList.contains('og-locked')), false, `${name}: bleibt nach Login gesperrt`);
      assert.deepEqual(errors.filter(m => !/supabase|fetch|channel|realtime/i.test(m)), [], `${name}: Browserfehler`);
    } catch (e) { fails.push(`${label}/${name}: ${e.message.split('\n')[0]}`); }
    await page.close();
  }
  await ctx.close();
}

// Einladungslinks: ohne Konto erst Hinweis, nach Login automatisch beitreten.
{
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 768 }, serviceWorkers: 'block' });
  const LINKS = [
    ['uno', '/games/uno/?join=123456', () => { window.joinRoom = c => { window.__joined = String(c); }; }],
    ['memory', '/games/memory/?join=123456', null],
    ['poker', '/games/casino/poker/?join=ABC234', null],
    ['connect4', '/games/connect-four/?join=ABC234', null],
    ['battleships', '/games/battleships/?join=ABCD', null],
  ];
  for (const [name, url, stub] of LINKS) {
    const page = await newPage(ctx);
    try {
      if (stub) await page.addInitScript(`window.addEventListener('DOMContentLoaded',()=>{(${stub.toString()})()})`);
      await page.goto(base + url, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => !!window.SpioniroAccountUI && !!window.SpioniroAccount, null, { timeout: 15000 });
      await stubLogin(page);
      const dlg = page.locator('.sa-overlay.visible');
      await dlg.waitFor({ state: 'visible', timeout: 6000 });
      assert.match(await dlg.innerText(), /eingeladen/, `${name}: Einladungs-Hinweis fehlt`);
      if (name === 'poker') assert.equal(await page.locator('#pkInputCode').inputValue(), 'ABC234', 'poker: Code nicht vorbelegt');
      if (name === 'uno') assert.equal(await page.evaluate(() => window.__joined || ''), '', 'uno: ohne Account beigetreten');
      await dlg.getByRole('button', { name: 'Anmelden' }).click();
      await page.locator('#saLogUser').fill('gate');
      await page.locator('#saLogCode').fill('AB12');
      await page.locator('#saLogBtn').click();
      if (name === 'uno') await page.waitForFunction(() => window.__joined === '123456', null, { timeout: 5000 });
      if (name === 'memory') await page.waitForFunction(() => !document.getElementById('onlineSection').classList.contains('hidden'), null, { timeout: 5000 });
    } catch (e) { fails.push(`link/${name}: ${e.message.split('\n')[0]}`); }
    await page.close();
  }
  await ctx.close();
}
await browser.close();
if (fails.length) { console.error('FEHLER:\n' + fails.join('\n')); process.exit(1); }
console.log('Online-Gate: 8 Spiele (Startmenü) × Handy/iPad/PC, Hinweis, Weiterleitung nach Login, Einladungslinks und Offline frei OK');
