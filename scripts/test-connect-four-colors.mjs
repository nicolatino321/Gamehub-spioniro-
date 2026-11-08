// Vier gewinnt: Spielerfarben und Zuganzeige – lokal und online aus Sicht beider Spieler.
// Aufruf: node scripts/test-connect-four-colors.mjs http://127.0.0.1:3000
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = (process.argv[2] || 'http://127.0.0.1:3000').replace(/\/$/, '');
const shotDir = process.env.SHOT_DIR || tmpdir();
const browser = await chromium.launch();
const RED = 'rgb(255, 77, 94)', YELLOW = 'rgb(255, 210, 63)';
// Gemeinsamer Raum über beide Browserkontexte; keine Änderungen an der Live-Datenbank.
const rooms = new Map();
async function emit(room) {
  await Promise.all([...room.pages].map(page => page.evaluate(({ state, people, version }) => {
    window.__c4Receive?.({ state, version }, people);
  }, { state: room.state, people: room.people, version: room.version })));
}
async function open(name, viewport, mobile) {
  const ctx = await browser.newContext({ viewport, hasTouch: mobile, isMobile: mobile, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await ctx.addInitScript(n => { try { localStorage.setItem('sp-connect-id', 'qa-c4-' + n + '-' + Date.now()); } catch (_) {} }, name);
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.exposeBinding('__c4Room', async ({ page }, method, args) => {
    if (method === 'create') {
      const [options] = args, id = 'room-' + rooms.size;
      rooms.set(id, { state: options.state, version: 1, people: [{ player_id: options.playerId, player_name: options.playerName, is_host: true }], pages: new Set() });
      return { room_id: id, room_code: 'ABC234', version: 1 };
    }
    if (method === 'join') {
      const [options] = args, [id, room] = [...rooms.entries()].at(-1);
      assert.equal(options.code, 'ABC234');
      room.people.push({ player_id: options.playerId, player_name: options.playerName, is_host: false });
      await emit(room);
      return { room_id: id, room_code: 'ABC234', version: room.version };
    }
    const [id] = args, room = rooms.get(id);
    if (method === 'subscribe') { room.pages.add(page); await emit(room); }
    if (method === 'update') { room.state = args[3]; room.version++; await emit(room); return room.version; }
    if (method === 'leave') { room.pages.delete(page); room.people = room.people.filter(p => p.player_id !== args[1]); await emit(room); }
  });
  await page.route('**/games/shared/room-net.js*', r => r.fulfill({ contentType: 'text/javascript', body: `
    window.SpioniroRoomNet={create:(...a)=>__c4Room('create',a),join:(...a)=>__c4Room('join',a),
      update:(...a)=>__c4Room('update',a),leave:(...a)=>__c4Room('leave',a),
      subscribe:(id,fn)=>{window.__c4Receive=fn;__c4Room('subscribe',[id]);return()=>{window.__c4Receive=null}}};` }));
  await page.route('https://**/*', r => r.abort());
  // Online-Gate (Account-Pflicht) für den Test überspringen
  await page.route('**/online-gate.js*', r => r.fulfill({ contentType: 'text/javascript', body: 'window.SpioniroOnlineGate={protect(){},run(f){f()}}' }));
  await page.goto(base + '/games/connect-four/');
  return { ctx, page, errors };
}
const view = p => p.evaluate(() => {
  const active = document.getElementById('turnDot');
  const board = document.getElementById('board');
  return {
    turn: document.getElementById('turn').textContent,
    activeColor: active ? getComputedStyle(active).backgroundColor : null,
    activeIsRed: active ? !active.classList.contains('yellow') : null,
    lowerPlayers: document.querySelectorAll('#players,.connect-seat').length,
    boardTurn: board.classList.contains('turn-red') ? 'red' : board.classList.contains('turn-yellow') ? 'yellow' : null,
    myTurn: board.classList.contains('my-turn'),
  };
});

// ── Lokal ────────────────────────────────────────────────────────────
const L = await open('local', { width: 390, height: 844 }, true);
await L.page.locator('#smLocal').click();   // startet sofort (ohne Namensabfrage)
let v = await view(L.page);
assert.equal(v.activeIsRed, true, 'lokal: Rot ist nicht als aktiv markiert');
assert.equal(v.activeColor, RED, `lokal: aktiver Rot-Platz ist ${v.activeColor} statt rot`);
assert.equal(v.boardTurn, 'red', 'lokal: Brett zeigt nicht Rot am Zug');
assert.match(v.turn, /Rot.*dran|dran/, 'lokal: kein Zugtext');
assert.equal(v.lowerPlayers, 0, 'lokal: doppelte Spieleranzeige unter dem Brett');
assert.equal(await L.page.locator('.brand .beta,#betaGuardOverlay').count(), 0, 'Alpha-Kennzeichnung oder Sperre vorhanden');
await L.page.locator('#board .slot').nth(3).click();
await L.page.waitForTimeout(900);
v = await view(L.page);
assert.equal(v.activeColor, YELLOW, 'lokal: nach Zug ist nicht Gelb aktiv');
assert.equal(await L.page.locator('#board .slot.red').count(), 1, 'lokal: roter Stein fehlt');
await L.page.screenshot({ path: join(shotDir, 'c4-local-handy.png') });

// ── Online: zwei getrennte Sitzungen ────────────────────────────────
const R = await open('red', { width: 1280, height: 800 }, false);
const Y = await open('yellow', { width: 390, height: 844 }, true);
await R.page.locator('#playerName').evaluate(el => { el.value = 'Mia'; });
await Y.page.locator('#playerName').evaluate(el => { el.value = 'Leo'; });
await R.page.locator('#smCreate').click();
await R.page.locator('#lobby:not(.hidden)').waitFor({ timeout: 15000 });
const code = (await R.page.locator('#lobbyCode').textContent()).trim();
await Y.page.locator('#smCode').fill(code); await Y.page.locator('#smJoin').click();
await Y.page.locator('#lobby:not(.hidden)').waitFor({ timeout: 15000 });
await R.page.waitForFunction(() => !document.getElementById('lobbyStart').disabled, null, { timeout: 15000 });
await R.page.locator('#lobbyStart').click();
for (const s of [R, Y]) await s.page.locator('#game:not(.hidden)').waitFor({ timeout: 15000 });
await R.page.waitForTimeout(500);
let r = await view(R.page), y = await view(Y.page);
assert.equal(r.turn, 'Mia ist dran', 'Host sieht nicht den Namen am Zug');
assert.equal(y.turn, 'Mia ist dran', 'Gast sieht nicht den Namen am Zug');
assert.equal(r.lowerPlayers + y.lowerPlayers, 0, 'Online: Spieleranzeige unter dem Brett');
assert.equal(r.activeColor, RED, 'Rot: aktiver Platz nicht rot'); assert.equal(y.activeColor, RED, 'Gelb: aktiver Platz nicht rot');
assert.equal(r.boardTurn, 'red'); assert.equal(y.boardTurn, 'red');
assert.equal(r.myTurn, true, 'Rot: Brett nicht als eigener Zug markiert'); assert.equal(y.myTurn, false, 'Gelb: Brett fälschlich aktiv');
// Vorschau in Rot beim Überfahren (Desktop)
await R.page.locator('#board .slot').nth(2).hover();
assert.equal(await R.page.locator('#board .slot.preview').count(), 1, 'keine Platzierungsvorschau');
assert.equal(await R.page.locator('#board.turn-red .slot.preview').count(), 1, 'Vorschau nicht in Rot');
await R.page.screenshot({ path: join(shotDir, 'c4-online-red-pc.png') });
await R.page.locator('#board .slot').nth(2).click();
await Y.page.waitForFunction(() => document.getElementById('turn').textContent === 'Leo ist dran', null, { timeout: 15000 });
await R.page.waitForTimeout(600);
r = await view(R.page); y = await view(Y.page);
assert.equal(y.activeColor, YELLOW, 'Gelb: aktiver Platz nicht gelb'); assert.equal(r.activeColor, YELLOW, 'Rot sieht Gelb nicht als aktiv');
assert.equal(r.turn, 'Leo ist dran');
assert.equal(y.turn, 'Leo ist dran');
assert.equal(await Y.page.locator('#board .slot.red').getAttribute('aria-label'), 'Stein von Mia');
assert.equal(await Y.page.locator('#board .slot.red').count(), 1, 'Gelb sieht den roten Stein nicht rot');
await Y.page.waitForTimeout(400);
await Y.page.screenshot({ path: join(shotDir, 'c4-online-yellow-handy.png') });
for (const s of [R, Y]) await s.page.locator('#backLink').click().catch(() => {});
await L.page.goto(base + '/');
const tile = L.page.locator('a[href="/games/connect-four/"]');
assert.equal(await tile.count(), 1, '4 Gewinnt fehlt als spielbare Hub-Kachel');
assert.match(await tile.innerText(), /NEU/);
assert.doesNotMatch(await tile.innerText(), /SOON|ALPHA/);
assert.deepEqual([...L.errors, ...R.errors, ...Y.errors], [], 'Browserfehler');
await browser.close();
console.log('✓ Vier gewinnt: Farben, Zugtext, Vorschau – lokal und online aus Sicht beider Spieler');
