import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const baseUrl = process.argv[2] || process.env.SOCIAL_TEST_URL || 'http://127.0.0.1:3000';
const artifacts = new URL('../test-artifacts/', import.meta.url);
await mkdir(artifacts, { recursive: true });

const ownId = '11111111-1111-4111-8111-111111111111';
const friendId = '22222222-2222-4222-8222-222222222222';

function supabaseStub() {
  const ownId = '11111111-1111-4111-8111-111111111111';
  const friendId = '22222222-2222-4222-8222-222222222222';
  const now = new Date().toISOString();
  let currentAvatar = null;
  let messageReads = 0;
  const avatarValue = id => id === 'bee' ? '🐝' : id === 'frog' ? '🐸' : null;
  const response = name => {
    if (name === 'account_login') return [{
      user_id: ownId, username: 'nico', display_name: 'Nico', avatar: avatarValue(currentAvatar),
      balance_cents: 100000, highscores: { suika: 8920 }, role: 'support',
    }];
    if (name === 'social_profile_get') return {
      user_id: ownId, username: 'nico', display_name: 'Nico', avatar_id: currentAvatar, avatar: avatarValue(currentAvatar),
      bio: 'Bereit fuer eine Runde.', status_text: 'Online', highscores: { casino: 12840, suika: 8920 },
      badges: ['verified'], presence: { status: 'ONLINE' }, is_self: true, is_friend: false,
      settings: { default_join_permission: 'FRIENDS', show_online_status: 'FRIENDS', show_current_game: 'FRIENDS', show_profile: 'EVERYONE' },
    };
    if (name === 'social_friends_get') return [{
      friendship_id: '33333333-3333-4333-8333-333333333333', user_id: friendId,
      username: 'felix', display_name: 'Felix', avatar: '🦊', badges: [],
      relationship: 'accepted', direction: 'incoming',
      presence: { status: 'IN_GAME', game_id: 'memory', lobby_id: '123456', join_url: '/games/memory/?join=123456', join_permission: 'FRIENDS', late_join: true, lobby_capacity: 8, lobby_size: 2 },
      last_seen_at: now,
    }];
    if (name === 'social_invites_get') return [];
    if (name === 'social_notifications_get') return [];
    if (name === 'social_presence_heartbeat' || name === 'social_presence_stop') return null;
    if (name === 'social_active_session_get') return null;
    if (name === 'social_avatars_get') return [
      { id: 'frog', type: 'emoji', value: '🐸', name: 'Frosch' },
      { id: 'fox', type: 'emoji', value: '🦊', name: 'Fuchs' },
      { id: 'bee', type: 'emoji', value: '🐝', name: 'Biene' },
      { id: 'smile-happy', type: 'emoji', value: '😀', name: 'Fröhlich' },
      { id: 'smile-laugh', type: 'emoji', value: '😂', name: 'Lachen' },
      { id: 'smile-cool', type: 'emoji', value: '😎', name: 'Cool' },
      { id: 'animal-dog', type: 'emoji', value: '🐶', name: 'Hund' },
      { id: 'animal-cat', type: 'emoji', value: '🐱', name: 'Katze' },
      { id: 'animal-bear', type: 'emoji', value: '🐻', name: 'Bär' },
      { id: 'food-pizza', type: 'emoji', value: '🍕', name: 'Pizza' },
      { id: 'food-sushi', type: 'emoji', value: '🍣', name: 'Sushi' },
      { id: 'food-cake', type: 'emoji', value: '🎂', name: 'Torte' },
      { id: 'sport-football', type: 'emoji', value: '⚽', name: 'Fußball' },
      { id: 'sport-gamepad', type: 'emoji', value: '🎮', name: 'Gamepad' },
      { id: 'sport-trophy', type: 'emoji', value: '🏆', name: 'Pokal' },
      { id: 'travel-car', type: 'emoji', value: '🚗', name: 'Auto' },
      { id: 'travel-rocket', type: 'emoji', value: '🚀', name: 'Rakete' },
      { id: 'object-diamond', type: 'emoji', value: '💎', name: 'Diamant' },
      { id: 'object-crown', type: 'emoji', value: '👑', name: 'Krone' },
    ];
    if (name === 'social_messages_get') {
      messageReads += 1;
      return messageReads < 2 ? [] : [{
        id: 1, sender_id: friendId, receiver_id: ownId,
        text: 'Live angekommen', created_at: now, read_at: null,
      }];
    }
    if (name === 'social_messages_mark_read') return 0;
    return null;
  };
  return {
    createClient() {
      return {
        rpc(name, params) {
          if (name === 'social_profile_update' && params && params.p_patch && params.p_patch.avatar_id) {
            currentAvatar = params.p_patch.avatar_id;
          }
          return Promise.resolve({ data: response(name), error: null });
        },
        channel() {
          const channel = {
            on() { return channel; },
            subscribe(callback) { setTimeout(() => callback && callback('SUBSCRIBED'), 0); return channel; },
            track() { return Promise.resolve('ok'); },
            untrack() { return Promise.resolve('ok'); },
            send() { return Promise.resolve('ok'); },
            presenceState() { return {}; },
          };
          return channel;
        },
        removeChannel() { return Promise.resolve(); },
        getChannels() { return []; },
      };
    },
  };
}

function memoryRealtimeStub() {
  return {
    createClient() {
      const channels = [];
      return {
        rpc() { return Promise.resolve({ data: null, error: null }); },
        channel(topic) {
          const handlers = [];
          const transport = new BroadcastChannel(`memory-test:${topic}`);
          const channel = {
            topic,
            on(_type, filter, callback) { handlers.push({ event: filter.event, callback }); return channel; },
            subscribe(callback) { setTimeout(() => callback && callback('SUBSCRIBED'), 0); return channel; },
            send(message) { transport.postMessage(message); return Promise.resolve('ok'); },
            track() { return Promise.resolve('ok'); },
            untrack() { return Promise.resolve('ok'); },
            presenceState() { return {}; },
            close() { transport.close(); },
          };
          transport.onmessage = ({ data }) => {
            handlers.filter(handler => handler.event === data.event)
              .forEach(handler => handler.callback({ payload: data.payload }));
          };
          channels.push(channel);
          return channel;
        },
        removeChannel(channel) { channel.close(); return Promise.resolve(); },
        getChannels() { return channels; },
      };
    },
  };
}

const browser = await chromium.launch({ headless: true });
try {
  for (const config of [
    { name: 'desktop', viewport: { width: 1440, height: 900 } },
    { name: 'mobile', viewport: { width: 390, height: 844 } },
  ]) {
    const context = await browser.newContext({
      viewport: config.viewport,
      serviceWorkers: 'block',
    });
    await context.addInitScript(({ ownId }) => {
      localStorage.setItem('spioniroAccountUsername', 'nico');
      localStorage.setItem('spioniroAccountCode', 'AB12');
      localStorage.setItem('spioniroAccountSnapshot', JSON.stringify({
        user_id: ownId, username: 'nico', display_name: 'Nico', avatar: null, highscores: {},
      }));
    }, { ownId });
    const page = await context.newPage();
    const browserErrors = [];
    page.on('pageerror', error => browserErrors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error' && !message.text().includes('Failed to load resource')) {
        browserErrors.push(message.text());
      }
    });
    await page.route('**/*supabase-js@2*', route => route.fulfill({
      status: 200, contentType: 'application/javascript', body: `window.supabase = (${supabaseStub.toString()})();`,
    }));
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    const hubGameTitles = await page.locator('.games-grid .card-title').allTextContents();
    if (hubGameTitles.at(-1)?.trim() !== 'Spioniro') {
      throw new Error(`${config.name}: Spioniro steht nicht am Ende der Spieleliste: ${hubGameTitles.join(', ')}`);
    }
    try {
      await page.locator('.soc-launch').waitFor({ state: 'visible', timeout: 10000 });
    } catch (error) {
      throw new Error(`${config.name}: Social-UI nicht geladen. Browserfehler: ${browserErrors.join(' | ') || 'keine'}`, { cause: error });
    }
    await page.locator('.soc-launch').click();
    await page.locator('.soc-panel.open').waitFor({ state: 'visible' });
    await page.locator('.soc-panel').getByText('Felix', { exact: false }).waitFor({ state: 'visible' });
    const launcherText = await page.locator('.soc-launch').textContent();
    if (!launcherText.includes('1 Freund') || !launcherText.includes('Felix')) {
      throw new Error(`${config.name}: Online-Freunde fehlen in der Pille: ${launcherText}`);
    }
    await page.waitForTimeout(300);

    const overflow = await page.evaluate(() => {
      const panel = document.querySelector('.soc-panel');
      const launch = document.querySelector('.soc-launch');
      const rect = panel.getBoundingClientRect();
      const launchRect = launch.getBoundingClientRect();
      return {
        panelClass: panel.className,
        panelTransform: getComputedStyle(panel).transform,
        panelTransition: getComputedStyle(panel).transition,
        panelInside: rect.left >= -1 && rect.right <= innerWidth + 1 && rect.top >= -1 && rect.bottom <= innerHeight + 1,
        launchInside: launchRect.left >= 0 && launchRect.right <= innerWidth && launchRect.top >= 0 && launchRect.bottom <= innerHeight,
        bodyOverflow: document.documentElement.scrollWidth > innerWidth + 1,
        launcherDocked: launch.classList.contains('soc-docked') || launch.classList.contains('soc-hub-docked'),
        panelRect: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom },
        viewport: { width: innerWidth, height: innerHeight },
      };
    });
    if (!overflow.panelInside || !overflow.launchInside || overflow.bodyOverflow || !overflow.launcherDocked) {
      throw new Error(`${config.name}: Layout ausserhalb des Viewports: ${JSON.stringify(overflow)}`);
    }
    await page.evaluate(() => window.SpioniroSocial.setGameContext({
      gameId: 'memory', lobbyId: '654321', joinUrl: '/games/memory/?join=654321', status: 'IN_LOBBY', capacity: 8, size: 1,
    }));
    await page.locator('.soc-panel [data-soc-action="invite"]').waitFor({ state: 'visible' });
    if (!(await page.locator('.soc-launch').textContent()).includes('Freunde einladen')) {
      throw new Error(`${config.name}: Lobby-Einladung fehlt in der Freunde-Pille.`);
    }
    await page.screenshot({ path: fileURLToPath(new URL(`social-${config.name}.png`, artifacts)), fullPage: false });

    await page.locator('.soc-person .soc-actions button[title="Chat"]').first().click();
    const chat = page.locator('.soc-chat:not([hidden])');
    await chat.waitFor({ state: 'visible' });
    if (await chat.locator('.soc-quick').count()) throw new Error(`${config.name}: Schnellnachrichten sind noch sichtbar.`);
    await chat.getByText('Live angekommen', { exact: true }).waitFor({ state: 'visible', timeout: 3500 });
    const chatInside = await chat.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return rect.left >= -1 && rect.right <= innerWidth + 1 && rect.top >= -1 && rect.bottom <= innerHeight + 1;
    });
    if (!chatInside) throw new Error(`${config.name}: Chat ausserhalb des Viewports.`);
    await page.screenshot({ path: fileURLToPath(new URL(`social-chat-${config.name}.png`, artifacts)), fullPage: false });
    await page.evaluate(() => window.SpioniroSocial.close());
    await chat.waitFor({ state: 'hidden' });

    await page.locator('.soc-launch').click();
    await page.locator('.soc-my-profile').click();
    const ownProfile = page.locator('.soc-profile');
    await ownProfile.waitFor({ state: 'visible' });
    if (!(await ownProfile.textContent()).includes('@nico')) {
      throw new Error(`${config.name}: @Benutzername fehlt im eigenen Profil.`);
    }
    if (await ownProfile.locator('.soc-avatar-picker, .soc-profile-form').count()) {
      throw new Error(`${config.name}: Profil ist noch ausserhalb der Settings bearbeitbar.`);
    }
    await ownProfile.getByRole('button', { name: 'Profileinstellungen öffnen' }).click();
    await page.locator('.sa-overlay.visible').waitFor({ state: 'visible' });
    const avatarGrid = page.locator('.sa-avatar-grid');
    await avatarGrid.waitFor({ state: 'visible' });
    if ((await avatarGrid.locator('.sa-avatar-choice').count()) < 15) {
      throw new Error(`${config.name}: Die zentrale Avatarliste ist zu klein.`);
    }
    if (!(await page.locator('.sa-profile-summary').textContent()).includes('@nico')) {
      throw new Error(`${config.name}: @Benutzername fehlt im Sozial-Tab.`);
    }
    if (await avatarGrid.locator('.sa-avatar-choice.on').count()) {
      throw new Error(`${config.name}: Avatar darf vor der Auswahl nicht vorbelegt sein.`);
    }
    await page.waitForTimeout(300);
    await page.screenshot({ path: fileURLToPath(new URL(`account-social-${config.name}.png`, artifacts)), fullPage: false });
    const bee = avatarGrid.locator('[data-avatar-id="bee"]');
    if (!(await bee.count())) {
      const socialHtml = await page.locator('#saSocialBody').innerHTML();
      throw new Error(`${config.name}: Avatar-Katalog fehlt: ${socialHtml}`);
    }
    await bee.click();
    await page.locator('#saSocialForm').getByRole('button', { name: 'Speichern' }).click();
    await page.getByText('Sozialprofil gespeichert.', { exact: true }).waitFor({ state: 'visible' });
    const savedAvatar = await page.evaluate(() => window.SpioniroAccount.getAvatar());
    if (savedAvatar !== '🐝') throw new Error(`${config.name}: Avatar wurde nicht zentral uebernommen.`);
    await context.close();
  }

  for (const gamePath of [
    '/games/memory/', '/games/chess/', '/games/battleships/',
    '/games/spioniro/', '/games/uno/', '/games/turborush/', '/games/suika/',
    '/games/casino/chicken/', '/games/casino/hilo/',
  ]) {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      serviceWorkers: 'block',
    });
    await context.addInitScript(({ ownId }) => {
      localStorage.setItem('spioniroAccountUsername', 'nico');
      localStorage.setItem('spioniroAccountCode', 'AB12');
      localStorage.setItem('spioniroAccountSnapshot', JSON.stringify({
        user_id: ownId, username: 'nico', display_name: 'Nico', avatar: null, highscores: {},
      }));
    }, { ownId });
    const page = await context.newPage();
    const browserErrors = [];
    page.on('pageerror', error => {
      if (!(gamePath === '/games/turborush/' && error.message.includes('THREE is not defined'))) {
        browserErrors.push(error.message);
      }
    });
    page.on('console', message => {
      const text = message.text();
      const blockedExternal = text.includes('Failed to load resource')
        || (gamePath === '/games/turborush/' && text.includes('THREE is not defined'));
      if (message.type() === 'error' && !blockedExternal) {
        browserErrors.push(text);
      }
    });
    await page.route('**/*supabase-js@2*', route => route.fulfill({
      status: 200, contentType: 'application/javascript', body: `window.supabase = (${supabaseStub.toString()})();`,
    }));
    await page.goto(new URL(gamePath, baseUrl).href, { waitUntil: 'domcontentloaded' });
    await page.locator('.soc-launch').waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(300);
    const lobbyPlayerLists = {
      '/games/memory/': 'waitingPlayers',
      '/games/chess/': 'waitPlayers',
      '/games/battleships/': 'waitPlayers',
      '/games/spioniro/': 'onlinePlayers',
      '/games/uno/': 'lobbyPlayers',
      '/games/turborush/': 'onlinePlayerList',
    };
    if (lobbyPlayerLists[gamePath]) {
      const gameId = gamePath.split('/').filter(Boolean).pop();
      await page.evaluate(gameId => window.SpioniroSocial.setGameContext({
        gameId, lobbyId: '654321', joinUrl: `${location.pathname}?join=654321`, status: 'IN_LOBBY', capacity: 8, size: 1,
      }), gameId);
      const invitePill = page.locator('.soc-lobby-invite');
      await invitePill.waitFor({ state: 'attached' });
      const placedAtPlayerList = await invitePill.evaluate((button, playerListId) => {
        const card = button.closest('.card, .lobby-card');
        return !!(card && card.querySelector(`#${playerListId}`));
      }, lobbyPlayerLists[gamePath]);
      if (!placedAtPlayerList) throw new Error(`${gamePath}: Freund-einladen-Pille sitzt nicht im Online-Spielerblock.`);
      if (gamePath === '/games/memory/') {
        await page.evaluate(() => {
          document.querySelectorAll('.screen').forEach(screen => screen.classList.add('hidden'));
          document.getElementById('screenWaiting').classList.remove('hidden');
        });
        await page.screenshot({ path: fileURLToPath(new URL('lobby-invite-pill-memory.png', artifacts)), fullPage: false });
        await invitePill.click();
        await page.locator('.soc-panel.open').waitFor({ state: 'visible' });
        await page.locator('.soc-panel [data-soc-action="invite"]').waitFor({ state: 'visible' });
        await page.evaluate(() => window.SpioniroSocial.close());
      }
    }
    const emojiTitle = page.getByText('Emoji wählen', { exact: true });
    if (await emojiTitle.count() && await emojiTitle.first().isVisible()) {
      throw new Error(`${gamePath}: Lokale Emoji-Auswahl ist noch sichtbar.`);
    }
    const docked = await page.locator('.soc-launch').evaluate(element =>
      element.classList.contains('soc-docked') || element.classList.contains('soc-hub-docked'));
    if (!docked) throw new Error(`${gamePath}: Freunde-Button ist nicht in der Topbar angedockt.`);
    if (gamePath.includes('/games/casino/')) {
      const slug = gamePath.split('/').filter(Boolean).pop();
      if (slug === 'chicken') {
        const dimensions = await page.evaluate(() => {
          const main = document.querySelector('.ch-main').getBoundingClientRect();
          const stage = document.querySelector('.ch-stage').getBoundingClientRect();
          const road = document.querySelector('.ch-road').getBoundingClientRect();
          return { mainWidth: main.width, stageWidth: stage.width, roadWidth: road.width, roadHeight: road.height };
        });
        if (dimensions.stageWidth < dimensions.mainWidth * 0.95 || dimensions.roadWidth < 700 || dimensions.roadHeight < 400) {
          throw new Error(`/games/casino/chicken/: Spielfeld ist noch zu klein: ${JSON.stringify(dimensions)}`);
        }
      }
      if (slug === 'hilo') {
        const start = page.locator('#hlBtnStart');
        if (!(await start.isVisible())) throw new Error('/games/casino/hilo/: Startknopf fehlt.');
        await start.click();
        await page.waitForTimeout(100);
        const hilo = await page.evaluate(() => ({
          rank: document.querySelector('#hlRankTop').textContent,
          higherDisabled: document.querySelector('#hlBtnHigher').disabled,
          lowerDisabled: document.querySelector('#hlBtnLower').disabled,
          higherMult: document.querySelector('#hlMultHigher').textContent,
          lowerMult: document.querySelector('#hlMultLower').textContent,
        }));
        const value = ({ A: 1, J: 11, Q: 12, K: 13 })[hilo.rank] || Number(hilo.rank);
        if ((value === 1 && (!hilo.lowerDisabled || hilo.higherDisabled))
          || (value === 13 && (!hilo.higherDisabled || hilo.lowerDisabled))
          || (value > 1 && value < 13 && (hilo.higherDisabled || hilo.lowerDisabled))
          || (!hilo.higherDisabled && hilo.higherMult === '—')
          || (!hilo.lowerDisabled && hilo.lowerMult === '—')) {
          throw new Error(`/games/casino/hilo/: Kartenlogik inkonsistent: ${JSON.stringify(hilo)}`);
        }
      }
      await page.screenshot({ path: fileURLToPath(new URL(`social-${slug}-topbar.png`, artifacts)), fullPage: false });
    }
    if (gamePath === '/games/chess/') {
      const beta = page.locator('#betaOverlay.show');
      if (!(await beta.isVisible())) throw new Error('/games/chess/: Beta-Warnung fehlt beim Öffnen.');
      if (await page.locator('#betaGuardOverlay').count()) throw new Error('/games/chess/: Alte Zugangssperre ist noch aktiv.');
      await page.locator('#betaConfirm').click();
      if (await page.locator('#netCode, #netCopy').count()) throw new Error('/games/chess/: Lobby-Code ist noch in der laufenden Partie vorhanden.');
    }
    if (browserErrors.length) {
      throw new Error(`${gamePath}: Browserfehler: ${browserErrors.join(' | ')}`);
    }
    await context.close();
  }

  const memoryContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    serviceWorkers: 'block',
  });
  const host = await memoryContext.newPage();
  await host.route('**/*supabase-js@2*', route => route.fulfill({
    status: 200, contentType: 'application/javascript', body: `window.supabase = (${memoryRealtimeStub.toString()})();`,
  }));
  await host.goto(new URL('/games/memory/', baseUrl).href, { waitUntil: 'domcontentloaded' });
  await host.locator('#chipOnline').click();
  await host.locator('#btnCreateLobby').click();
  await host.locator('#screenWaiting:not(.hidden)').waitFor({ state: 'visible' });
  const memoryCode = (await host.locator('#waitingCode').textContent()).trim();
  const originalHostId = await host.evaluate(code => localStorage.getItem(`mem_player_${code}`), memoryCode);
  await host.evaluate(code => localStorage.setItem(`mem_player_${code}`, 'guest:second-player'), memoryCode);

  const successor = await memoryContext.newPage();
  await successor.route('**/*supabase-js@2*', route => route.fulfill({
    status: 200, contentType: 'application/javascript', body: `window.supabase = (${memoryRealtimeStub.toString()})();`,
  }));
  await successor.goto(new URL(`/games/memory/?join=${memoryCode}`, baseUrl).href, { waitUntil: 'domcontentloaded' });
  await host.locator('#waitingPlayers .online-player-row').nth(1).waitFor({ state: 'visible', timeout: 5000 });

  await host.locator('#btnBackTop').click();
  await successor.locator('#btnStartOnline').waitFor({ state: 'visible', timeout: 5000 });
  await successor.evaluate(({ code, id }) => localStorage.setItem(`mem_player_${code}`, id), { code: memoryCode, id: originalHostId });

  const returningHost = await memoryContext.newPage();
  await returningHost.route('**/*supabase-js@2*', route => route.fulfill({
    status: 200, contentType: 'application/javascript', body: `window.supabase = (${memoryRealtimeStub.toString()})();`,
  }));
  await returningHost.goto(new URL(`/games/memory/?join=${memoryCode}`, baseUrl).href, { waitUntil: 'domcontentloaded' });
  await successor.locator('#waitingPlayers .online-player-row').nth(1).waitFor({ state: 'visible', timeout: 5000 });
  if (await returningHost.locator('#btnStartOnline').isVisible()) {
    throw new Error('/games/memory/: Zurückgekehrter alter Host hat die Hostrolle zurückerhalten.');
  }

  await successor.locator('#btnStartOnline').click();
  await successor.locator('#screenGame:not(.hidden)').waitFor({ state: 'visible' });
  await returningHost.locator('#screenGame:not(.hidden)').waitFor({ state: 'visible', timeout: 5000 });
  await successor.locator('.mem-card-wrap').first().click();
  await returningHost.reload({ waitUntil: 'domcontentloaded' });
  await returningHost.locator('#screenGame:not(.hidden)').waitFor({ state: 'visible', timeout: 5000 });
  if (!(await returningHost.locator('.mem-card-wrap.flipped').count())) {
    throw new Error('/games/memory/: Laufender Kartenstand wurde beim Wiederbeitritt nicht übernommen.');
  }
  await returningHost.screenshot({ path: fileURLToPath(new URL('memory-rejoin.png', artifacts)), fullPage: false });
  await memoryContext.close();

  console.log('Social UI: Desktop, Mobile, neun Spielseiten, Memory-Hostwechsel und Wiederbeitritt erfolgreich geprüft.');
} finally {
  await browser.close();
}
