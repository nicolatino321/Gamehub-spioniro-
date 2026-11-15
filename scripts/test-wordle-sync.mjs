import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
const base = process.argv[2] || 'http://127.0.0.1:3100';
const browser = await chromium.launch();
const boards = new Map(), errors = [];
const sample = { sourceVersion: 2, answer: 'APFEL', guesses: [], ended: false, solved: false };
const initialDay = '2026-11-13'; // Berlin is already on the next day, UTC is still Nov 12.
boards.set('alice:de:' + initialDay, structuredClone(sample));
const words = ['APFEL', 'BLUME', 'TISCH'];
for (let n = 0; n < 600; n++) words.push('AA' + String.fromCharCode(65 + Math.floor(n / 26)) + String.fromCharCode(65 + n % 26) + 'Z');
let offline = false;
async function device(zone) {
  const ctx = await browser.newContext({ timezoneId: zone, viewport: { width: 390, height: 844 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await ctx.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/account.js') return route.fulfill({ contentType: 'text/javascript', body: `window.__who='alice';window.__accountListeners=[];window.SpioniroAccount={getUsername:()=>window.__who,getCode:()=>window.__who?'AB12':'',getSnapshot:()=>null,isLoggedIn:()=>!!window.__who,getDisplayName:()=>window.__who,onChange:f=>{window.__accountListeners.push(f);return()=>{}}};` });
    if (url.pathname === '/games/shared/room-net.js') return route.fulfill({ contentType: 'text/javascript', body: `window.SpioniroRoomNet={rpc:async(name,args)=>{const r=await fetch('/fake-rpc/'+name,{method:'POST',body:JSON.stringify(args)});if(!r.ok)throw Error('offline');return r.json()}};` });
    if (/account-ui\.js|social\.js/.test(url.pathname)) return route.fulfill({ contentType: 'text/javascript', body: '' });
    if (url.pathname.includes('/fake-rpc/') || url.pathname.includes('/rest/v1/rpc/wordle_')) {
      const name = url.pathname.split('/').at(-1), a = route.request().postDataJSON(), key = a.p_username + ':' + a.p_language + ':' + a.p_day;
      assert.equal(a.p_language, 'de', 'Only German data may be synchronized');
      if (offline) return route.fulfill({ status: 503, body: '{}' });
      let result = null;
      if (name === 'wordle_daily_sync') {
        const old = boards.get(key), s = a.p_state;
        if (s && (!old || (!old.ended && old.answer === s.answer && old.guesses.every((g, i) => g === s.guesses[i]) && s.guesses.length >= old.guesses.length))) {
          const solved = s.guesses.at(-1) === s.answer;
          boards.set(key, { ...s, ended: solved || s.guesses.length === 6, solved });
        }
        result = boards.get(key) || null;
      }
      if (name === 'wordle_daily_friends') {
        const s = boards.get(key); result = s?.ended ? [{ display_name: a.p_username, is_me: true, solved: s.solved, attempts: s.solved ? s.guesses.length : 7 }] : [];
      }
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(result) });
    }
    if (url.pathname === '/games/wordle/data/words.de.json') return route.fulfill({ contentType: 'application/json', body: JSON.stringify({schema:1,language:'de',allowed:words,answers:words}) });
    if (url.origin !== new URL(base).origin) return route.fulfill({ contentType: 'text/javascript', body: '' });
    return route.continue();
  });
  const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.clock.install({ time: new Date('2026-11-12T23:30:00Z') });
  return { ctx, page };
}
const loaded = p => p.waitForFunction(() => !/geladen|nicht erreichbar/.test(document.querySelector('#status').textContent));
const guess = async (p, word) => { await p.keyboard.type(word); await p.keyboard.press('Enter'); };
try {
  const a = await device('America/Los_Angeles'), b = await device('Asia/Tokyo');
  await a.page.goto(base + '/games/wordle/'); await loaded(a.page);
  assert.equal(await a.page.evaluate(() => WordleDaily.day()), initialDay);
  assert.equal(await a.page.locator('#friendsPanel').isVisible(), false);
  await guess(a.page, 'BLUME');
  await a.page.waitForFunction(() => WordleDaily.read('de')?.guesses.length === 1);
  await b.page.goto(base + '/games/wordle/'); await loaded(b.page);
  assert.equal(await b.page.locator('#grid').textContent(), 'BLUME');
  await guess(b.page, 'APFEL');
  await b.page.locator('#friendsPanel:not(.hidden)').waitFor();
  assert.match(await b.page.locator('#dailyResultSummary').textContent(), /2 von 6/);
  await a.page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await a.page.locator('#friendsPanel:not(.hidden)').waitFor();
  assert.equal(await a.page.locator('#grid').textContent(), 'BLUMEAPFEL');
  await a.page.reload(); await a.page.locator('#friendsPanel:not(.hidden)').waitFor();
  assert.equal(await a.page.locator('#grid').textContent(), 'BLUMEAPFEL');
  // Hub reads the same words with empty local storage on a third device.
  const hub = await device('Pacific/Honolulu');
  await hub.page.goto(base + '/');
  await hub.page.waitForFunction(() => document.querySelector('#dailyBtn').textContent === 'Gelöst 2/6');
  assert.equal(await hub.page.locator('#dailyMini .mt-g').count() >= 5, true);
  assert.equal(await hub.page.locator('.legal-access').count(), 0);
  // Account switch must not expose the previous account's words.
  await b.page.evaluate(() => { window.__who = 'bob'; window.__accountListeners.forEach(f => f(null)); }); await loaded(b.page);
  assert.equal(await b.page.locator('#grid').textContent(), '');
  // Offline input survives and gets uploaded when the connection returns.
  offline = true; await guess(b.page, 'BLUME');
  assert.equal(await b.page.evaluate(() => WordleDaily.read('de').guesses[0]), 'BLUME');
  offline = false; await b.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await b.page.evaluate(() => WordleDaily.sync('de'));
  assert.deepEqual(boards.get('bob:de:' + initialDay).guesses, ['BLUME']);
  // A missing bundled list may not silently select a different daily answer.
  await b.ctx.route('**/games/wordle/data/words.de.json', route => route.fulfill({ status: 503, body: '' }));
  await b.page.evaluate(() => { window.__who = 'carol'; window.__accountListeners.forEach(f => f(null)); });
  await b.page.waitForFunction(() => /nicht erreichbar/.test(document.querySelector('#status').textContent));
  assert.equal(await b.page.locator('#grid').textContent(), '');
  // Both the game and the countdown move at Berlin midnight, including DST days.
  assert.equal(await a.page.evaluate(() => WordleDaily.nextMidnight(Date.parse('2026-03-28T23:00:00Z')) - Date.parse('2026-03-28T23:00:00Z')), 23 * 3600000);
  assert.equal(await a.page.evaluate(() => WordleDaily.nextMidnight(Date.parse('2026-10-24T22:00:00Z')) - Date.parse('2026-10-24T22:00:00Z')), 25 * 3600000);
  await a.page.clock.fastForward(24 * 3600000);
  await loaded(a.page);
  assert.equal(await a.page.evaluate(() => WordleDaily.day()), '2026-11-14');
  assert.equal(await a.page.locator('#grid').textContent(), '');
  assert.equal(await a.page.locator('#friendsPanel').isVisible(), false);
  mkdirSync('test-artifacts/wordle-sync', { recursive: true });
  await hub.page.screenshot({ path: 'test-artifacts/wordle-sync/hub.png', fullPage: true });
  await a.ctx.close(); await b.ctx.close(); await hub.ctx.close();
  assert.deepEqual(errors, []);
  console.log('Wordle: separate devices, words and result, hub, account switch, offline, Berlin midnight and DST passed.');
} finally { await browser.close(); }
