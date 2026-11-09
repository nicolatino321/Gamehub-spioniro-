import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = (process.argv[2] || process.env.SPIONIRO_TEST_URL || 'http://127.0.0.1:3001').replace(/\/$/, '');
const games = [
  ['memory', '/games/memory/'],
  ['uno', '/games/uno/'],
  ['chess', '/games/chess/'],
  ['battleships', '/games/battleships/'],
  ['turborush', '/games/turborush/'],
  ['spioniro', '/games/spioniro/'],
  ['connect4', '/games/connect-four/'],
  ['poker', '/games/casino/poker/'],
];
const browser = await chromium.launch({ headless: true });
try {
  for (const width of [390, 1024]) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
    await context.addInitScript(() => {
    // Online-Modi nur mit Account (online-gate.js): Test-Account im Cache.
    localStorage.setItem('spioniroAccountUsername', 'invite');
    localStorage.setItem('spioniroAccountCode', 'AB12');
    localStorage.setItem('spioniroAccountSnapshot', JSON.stringify({ user_id: '00000000-0000-4000-8000-0000000000c1', username: 'invite', display_name: 'Invite', avatar: null, highscores: {} }));
    });
    const page = await context.newPage();
    await page.route('https://fonts.googleapis.com/**', route => route.abort());
    await page.route('https://fonts.gstatic.com/**', route => route.abort());
    const fakeSupabase = 'window.supabase={createClient:()=>({channel:()=>({on(){return this},subscribe(){return this},track:async()=>{},send:async()=>{}}),removeChannel(){},rpc:async()=>({data:[],error:null})})};';
    await page.route('https://cdn.jsdelivr.net/**', route => route.fulfill({ contentType: 'text/javascript', body: fakeSupabase }));
    await page.route('https://unpkg.com/**', route => route.fulfill({ contentType: 'text/javascript', body: fakeSupabase }));
    await page.route('**/beta-guard.js*', route => route.fulfill({ contentType: 'text/javascript', body: '' }));
    for (const [gameId, path] of games) {
      await page.goto(base + path + (gameId === 'poker' ? '?join=ABC234' : ''), { waitUntil: 'domcontentloaded' });
      if (gameId === 'poker') {
        const pokerStatus = await page.locator('#pkStatus').innerText();
        assert.equal(await page.locator('#pkInputCode').inputValue(), 'ABC234', `poker: Beitrittslink setzt den Tischcode (${pokerStatus})`);
      }
      await page.evaluate(id => {
        window.SpioniroAccount = { isLoggedIn: () => true, getUsername: () => 'Nico', getCode: () => 'test', getUserId: () => 'self' };
        window.__onlineInviteSent = [];
        window.SpioniroSocial.FriendService.getFriends = async () => [
          { user_id: 'friend-online', display_name: 'Sam', avatar: '🐱', relationship: 'accepted', presence: { status: 'ONLINE' } },
          { user_id: 'friend-offline', display_name: 'Alex', avatar: '🐶', relationship: 'accepted', presence: { status: 'OFFLINE' } },
          { user_id: 'pending', display_name: 'Bea', avatar: '🦊', relationship: 'pending', presence: { status: 'ONLINE' } },
        ];
        window.SpioniroSocial.InviteService.sendInvite = async (userId, lobby) => window.__onlineInviteSent.push({ userId, lobby });
        window.QRCode = class { static CorrectLevel = { M: 0 }; constructor(target, options) { target.dataset.qrText = options.text; target.append(document.createElement('canvas')); } };
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { window.__copiedLobbyLink = value; } } });
        window.SpioniroSocial.setGameContext({ gameId: id, lobbyId: 'room-123', joinUrl: window.SpioniroSocial.buildJoinUrl(id, 'ABC234'), status: 'IN_LOBBY', lateJoin: true, capacity: 8, size: 1 });
      }, gameId);
      if (gameId === 'poker') {
        assert.equal(await page.locator('#pkInviteBtn').count(), 1, 'poker: Einladen-Knopf fehlt');
        await page.evaluate(() => { document.querySelector('#pkInviteBtn').hidden = false; document.querySelector('#pkTable').classList.remove('casino-hidden'); });
        await page.locator('#pkInviteBtn').click();
      } else {
        assert.equal(await page.locator('.soc-lobby-invite').count(), 1, `${gameId}: Einladen-Knopf fehlt`);
        await page.evaluate(() => window.SpioniroSocial.openLobbyInvite());
      }
      await page.locator('[data-friends-online] .soc-invite-friend').waitFor({ state: 'visible' });
      assert.match(await page.locator('[data-friends-online]').innerText(), /Sam/s, `${gameId}: Online-Freund fehlt`);
      assert.match(await page.locator('[data-friends-offline]').innerText(), /Alex/s, `${gameId}: Offline-Freund fehlt`);
      assert.ok(await page.locator('[data-friends-online] .soc-avatar svg,[data-friends-online] .soc-avatar .c-emo').count(), `${gameId}: Online-Avatar fehlt`);
      assert.ok(await page.locator('[data-friends-offline] .soc-avatar svg,[data-friends-offline] .soc-avatar .c-emo').count(), `${gameId}: Offline-Avatar fehlt`);
      assert.equal(await page.locator('.soc-lobby-share-card').getByText('Bea').count(), 0);
      await page.locator('[data-invite-user="friend-online"]').click();
      assert.equal((await page.evaluate(() => window.__onlineInviteSent))[0].lobby.gameId, gameId);
      await page.locator('[data-share-toggle]').click();
      const expected = `https://spioniro.de${path}?join=ABC234`;
      assert.equal(await page.locator('[data-share-link]').inputValue(), expected);
      assert.equal(await page.locator('[data-share-qr] canvas').count(), 1);
      assert.equal(await page.locator('[data-share-qr]').getAttribute('data-qr-text'), expected);
      await page.locator('[data-copy-link]').click();
      assert.equal(await page.evaluate(() => window.__copiedLobbyLink), expected);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 1, `${gameId}: Einladen-Dialog hat bei ${width}px horizontalen Overflow`);
      await page.locator('[data-share-close]').click();
      assert.equal(await page.locator('.soc-lobby-share-backdrop').count(), 0);
    }
    await context.close();
  }
  const linkContext = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  // 4 Gewinnt: Einladungslinks nur mit Account (online-gate.js) → Test-Account im Cache
  await linkContext.addInitScript(() => {
    localStorage.setItem('spioniroAccountUsername', 'invite');
    localStorage.setItem('spioniroAccountCode', 'AB12');
    localStorage.setItem('spioniroAccountSnapshot', JSON.stringify({ user_id: '00000000-0000-4000-8000-0000000000c1', username: 'invite', display_name: 'Invite', avatar: null, highscores: {} }));
  });
  const linkPage = await linkContext.newPage();
  await linkPage.route('https://cdn.jsdelivr.net/**', route => route.fulfill({ contentType: 'text/javascript', body: 'window.supabase={createClient:()=>({})};' }));
  await linkPage.route('**/games/shared/room-net.js', route => route.fulfill({ contentType: 'text/javascript', body: `window.SpioniroRoomNet={join:async({code})=>{window.__joinedCode=code;return {room_id:'room-123',room_code:code,version:1}},subscribe:(_id,callback)=>{queueMicrotask(()=>callback({version:1,state:{phase:'lobby',board:Array(42).fill(0),turn:1,round:1}},[]));return()=>{}},leave:async()=>{}};` }));
  await linkPage.goto(base + '/games/connect-four/?join=ABC234', { waitUntil: 'domcontentloaded' });
  await linkPage.locator('#lobby').waitFor({ state: 'visible' });
  assert.equal(await linkPage.evaluate(() => window.__joinedCode), 'ABC234', '4 Gewinnt: geteilter Link tritt der Lobby bei');
  await linkContext.close();
  console.log('Online-Einladungen: 8 Lobbys, Emojis, QR, Link und Mobil/Desktop OK');
} finally {
  await browser.close();
}
