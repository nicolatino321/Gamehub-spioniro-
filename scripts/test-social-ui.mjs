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
  const incomingId = '44444444-4444-4444-8444-444444444444';
  const outgoingId = '55555555-5555-4555-8555-555555555555';
  const now = new Date().toISOString();
  let currentAvatar = null;
  let messageReads = 0;
  let outgoingPending = true;
  let notificationRead = false;
  let ownE2eeKey = null;
  let incomingEnvelope = null;
  const sentEnvelopes = [];
  const sentPlaintexts = [];
  const encoder = new TextEncoder();
  const toBase64 = bytes => {
    let binary = '';
    for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  };
  const keyIdFor = async key => toBase64(await crypto.subtle.digest(
    'SHA-256', encoder.encode(`P-256:${key.x}:${key.y}`)
  ));
  const friendIdentity = crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']
  ).then(async pair => {
    const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
    const publicKey = { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y };
    return { privateKey: pair.privateKey, publicKey, keyId: await keyIdFor(publicKey) };
  });
  const encryptForOwnAccount = async plaintext => {
    const friend = await friendIdentity;
    if (!ownE2eeKey) return null;
    const remote = await crypto.subtle.importKey(
      'jwk', { ...ownE2eeKey.public_key, ext: true },
      { name: 'ECDH', namedCurve: 'P-256' }, false, []
    );
    const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: remote }, friend.privateKey, 256);
    const material = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const message = {
      sender_id: friendId, receiver_id: ownId,
      sender_key_id: friend.keyId, receiver_key_id: ownE2eeKey.key_id,
      encryption_version: 1,
    };
    const info = encoder.encode(`spioniro-e2ee-v1|${message.sender_key_id}|${message.receiver_key_id}`);
    const aes = await crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt, info }, material,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt']
    );
    const aad = encoder.encode([
      'spioniro-e2ee', message.encryption_version, message.sender_id, message.receiver_id,
      message.sender_key_id, message.receiver_key_id,
    ].join('|'));
    const ciphertext = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 }, aes, encoder.encode(plaintext)
    );
    return { ...message, ciphertext: toBase64(ciphertext), iv: toBase64(iv), salt: toBase64(salt) };
  };
  const avatarValue = id => id === 'bee' ? '🐝' : id === 'frog' ? '🐸' : id === 'travel-rocket' ? '🚀' : null;
  const response = async (name, params) => {
    if (name === 'account_login') return [{
      user_id: ownId, username: 'nico', display_name: 'Nico', avatar: avatarValue(currentAvatar),
      balance_cents: 100000, highscores: { suika: 8920 }, role: 'support',
    }];
    if (name === 'social_profile_get') return {
      user_id: ownId, username: 'nico', display_name: 'Nico', avatar_id: currentAvatar, avatar: avatarValue(currentAvatar),
      bio: 'Bereit fuer eine Runde.', status_text: 'Online', highscores: { casino: 12840, suika: 8920 },
      turborush_time_trial_wins: { daily: 4, three_hour: 9, weekly: 2 },
      badges: ['verified'], presence: { status: 'ONLINE' }, is_self: true, is_friend: false,
      settings: { default_join_permission: 'FRIENDS', show_online_status: 'FRIENDS', show_current_game: 'FRIENDS', show_profile: 'EVERYONE' },
    };
    if (name === 'social_friends_get') return [{
        friendship_id: '33333333-3333-4333-8333-333333333333', user_id: friendId,
        username: 'felix', display_name: 'Felix', avatar: '🦊', badges: [],
        relationship: 'accepted', direction: 'incoming',
        presence: { status: 'IN_GAME', game_id: 'memory', lobby_id: '123456', join_url: '/games/memory/?join=123456', join_permission: 'FRIENDS', late_join: true, lobby_capacity: 8, lobby_size: 2 },
        last_seen_at: now,
      }, {
        friendship_id: '66666666-6666-4666-8666-666666666666', user_id: incomingId,
        username: 'mia', display_name: 'Mia', avatar: '🙂', badges: [],
        relationship: 'pending', direction: 'incoming', presence: { status: 'OFFLINE' }, last_seen_at: now,
      }, ...(outgoingPending ? [{
        friendship_id: '77777777-7777-4777-8777-777777777777', user_id: outgoingId,
        username: 'olivia', display_name: 'Olivia', avatar: '😀', badges: [],
        relationship: 'pending', direction: 'outgoing', presence: { status: 'OFFLINE' }, last_seen_at: now,
      }] : [])];
    if (name === 'social_invites_get') return globalThis.__socialInviteEnabled ? [{
      invite_id: '88888888-8888-4888-8888-888888888888', sender_id: friendId,
      username: 'felix', display_name: 'Felix', avatar: '🦊', badges: [],
      game_id: 'memory', join_url: '/games/memory/?join=246810', created_at: now,
    }] : [];
    if (name === 'social_invite_respond') return { join_url: '/games/memory/?join=246810' };
    if (name === 'social_notifications_get') return notificationRead ? [] : [{
      id: 9001, type: 'message', actor_id: friendId, actor_name: 'Felix', actor_avatar: '🦊',
      actor_badges: [], payload: { message_id: 1 }, read_at: null, created_at: now,
    }];
    if (name === 'social_presence_heartbeat' || name === 'social_presence_stop') return null;
    if (name === 'social_active_session_get') return null;
    if (name === 'social_avatars_get') return [
      { id: 'frog', type: 'emoji', value: '🐸', name: 'Frosch' },
      { id: 'panda', type: 'emoji', value: '🐼', name: 'Panda' },
      { id: 'monkey', type: 'emoji', value: '🐵', name: 'Affe' },
      { id: 'tiger', type: 'emoji', value: '🐯', name: 'Tiger' },
      { id: 'ghost', type: 'emoji', value: '👻', name: 'Geist' },
      { id: 'robot', type: 'emoji', value: '🤖', name: 'Roboter' },
      { id: 'alien', type: 'emoji', value: '👽', name: 'Alien' },
      { id: 'octopus', type: 'emoji', value: '🐙', name: 'Oktopus' },
      { id: 'lion', type: 'emoji', value: '🦁', name: 'Loewe' },
      { id: 'penguin', type: 'emoji', value: '🐧', name: 'Pinguin' },
      { id: 'wolf', type: 'emoji', value: '🐺', name: 'Wolf' },
      { id: 'unicorn', type: 'emoji', value: '🦄', name: 'Einhorn' },
      { id: 'dragon', type: 'emoji', value: '🐲', name: 'Drache' },
      { id: 'animal-mouse', type: 'emoji', value: '🐭', name: 'Maus' },
      { id: 'animal-rabbit', type: 'emoji', value: '🐰', name: 'Hase' },
      { id: 'animal-koala', type: 'emoji', value: '🐨', name: 'Koala' },
      { id: 'animal-owl', type: 'emoji', value: '🦉', name: 'Eule' },
      { id: 'object-star', type: 'emoji', value: '⭐', name: 'Stern' },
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
      { id: 'people-catalog-001', type: 'emoji', value: '👋', name: 'Winken' },
      { id: 'people-catalog-002', type: 'emoji', value: '👍', name: 'Daumen hoch' },
      { id: 'people-catalog-003', type: 'emoji', value: '🧑‍🚀', name: 'Astronaut' },
      { id: 'nature-catalog-001', type: 'emoji', value: '🌿', name: 'Kraut' },
      { id: 'nature-catalog-002', type: 'emoji', value: '🌻', name: 'Sonnenblume' },
      { id: 'nature-catalog-003', type: 'emoji', value: '🌍', name: 'Erde' },
      { id: 'symbol-catalog-001', type: 'emoji', value: '❤️', name: 'Herz' },
      { id: 'symbol-catalog-002', type: 'emoji', value: '✅', name: 'Erledigt' },
      { id: 'symbol-catalog-003', type: 'emoji', value: '💯', name: 'Hundert' },
    ];
    if (name === 'social_e2ee_key_register') {
      ownE2eeKey = { key_id: params.p_key_id, public_key: params.p_public_key, algorithm: 'ECDH-P256' };
      return ownE2eeKey;
    }
    if (name === 'social_e2ee_keys_get') {
      const friend = await friendIdentity;
      return {
        own: ownE2eeKey,
        friend: globalThis.__socialPeerKeyReady === false
          ? null
          : { key_id: friend.keyId, public_key: friend.publicKey, algorithm: 'ECDH-P256' },
      };
    }
    if (name === 'social_message_send_encrypted') {
      if (params.p_text || String(params.p_ciphertext || '').includes('Nur wir beide')) {
        throw new Error('Klartext wurde an Supabase übertragen.');
      }
      const envelope = {
        id: 10 + sentEnvelopes.length, sender_id: ownId, receiver_id: friendId,
        ciphertext: params.p_ciphertext, iv: params.p_iv, salt: params.p_salt,
        sender_key_id: params.p_sender_key_id, receiver_key_id: params.p_receiver_key_id,
        encryption_version: params.p_encryption_version, created_at: new Date().toISOString(), read_at: null,
      };
      sentEnvelopes.push(envelope);
      globalThis.__lastEncryptedMessage = structuredClone(params);
      return envelope.id;
    }
    if (name === 'social_message_send') {
      if (globalThis.__socialPeerKeyReady !== false) throw new Error('encryption available');
      const message = {
        id: 100 + sentPlaintexts.length, sender_id: ownId, receiver_id: friendId,
        text: params.p_text, ciphertext: null, encryption_version: null,
        created_at: new Date().toISOString(), read_at: null,
      };
      sentPlaintexts.push(message);
      globalThis.__lastPlainMessage = structuredClone(params);
      return message.id;
    }
    if (name === 'social_messages_get') {
      messageReads += 1;
      if (messageReads < 2) return [];
      if (globalThis.__socialPeerKeyReady === false) {
        return [{
          id: 1, sender_id: friendId, receiver_id: ownId,
          text: 'Noch unverschlüsselt angekommen', ciphertext: null,
          encryption_version: null, created_at: now, read_at: null,
        }, ...sentPlaintexts];
      }
      if (!incomingEnvelope) incomingEnvelope = await encryptForOwnAccount('Live angekommen');
      return [{ id: 1, ...incomingEnvelope, created_at: now, read_at: null }, ...sentPlaintexts, ...sentEnvelopes];
    }
    if (name === 'social_chat_poll') {
      // Nachrichten wie social_messages_get + Tippstatus; gesendete Klartexte gelten als vom Freund gelesen, sobald der Test es will
      (globalThis.__typingSent = globalThis.__typingSent || []).push(params.p_typing);
      const list = await response('social_messages_get', params);
      const readAt = globalThis.__peerRead ? new Date().toISOString() : null;
      return { messages: (list || []).map(m => m.sender_id === ownId && readAt ? { ...m, read_at: readAt } : m), peer_typing: !!globalThis.__peerTyping };
    }
    if (name === 'social_messages_mark_read' || name === 'social_notifications_mark_read') {
      notificationRead = true;
      return 1;
    }
    return null;
  };
  return {
    createClient() {
      return {
        async rpc(name, params) {
          globalThis.__lastSocialRpc = name;
          if (name === 'social_profile_update' && params && params.p_patch && params.p_patch.avatar_id) {
            currentAvatar = params.p_patch.avatar_id;
          }
          if (name === 'social_friend_cancel') outgoingPending = false;
          try { return { data: await response(name, params), error: null }; }
          catch (error) { return { data: null, error: { message: error.message || String(error) } }; }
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
        // room_code_new: Memory holt seinen Raumcode vom Server (63_room_codes.sql)
        rpc(name) { return Promise.resolve({ data: name === 'room_code_new' ? 'MEM234' : null, error: null }); },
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

const browser = await chromium.launch({ headless: true, ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}) });
try {
  for (const config of [
    { name: 'desktop', viewport: { width: 1440, height: 900 }, locale: 'de-DE' },
    { name: 'mobile', viewport: { width: 390, height: 844 }, locale: 'en-US' },
  ]) {
    const context = await browser.newContext({
      viewport: config.viewport,
      locale: config.locale,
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
    // Neuer Cartoon-Hub: Spion steht in der Kategorie "Partyspiele" und ist klickbar.
    const spyTile = page.locator('#cat-party + .cat-grid a.tile[data-game="spioniro"]');
    if (await spyTile.count() !== 1 || (await spyTile.getAttribute('href')) !== '/games/spioniro/') {
      throw new Error(`${config.name}: Spion fehlt als klickbare Kachel in den Partyspielen.`);
    }
    try {
      await page.locator('.soc-launch').waitFor({ state: 'visible', timeout: 10000 });
    } catch (error) {
      throw new Error(`${config.name}: Social-UI nicht geladen. Browserfehler: ${browserErrors.join(' | ') || 'keine'}`, { cause: error });
    }
    const networkHint = page.locator('.hub-network-hint');
    if (await networkHint.count() !== 1) throw new Error(`${config.name}: Schulnetzwerk-Hinweis fehlt auf der Startseite.`);
    const hintPlacement = await page.evaluate(() => {
      const hint = document.querySelector('.hub-network-hint').getBoundingClientRect();
      const friends = document.querySelector('.soc-launch').getBoundingClientRect();
      const dev = document.getElementById('hubDevBtn').getBoundingClientRect();
      const devOverlap = dev.width > 0 && !(hint.right <= dev.left || hint.left >= dev.right || hint.bottom <= dev.top || hint.top >= dev.bottom);
      return { hintRight: hint.right, friendsLeft: friends.left, gap: friends.left - hint.right, devOverlap };
    });
    if (hintPlacement.hintRight > hintPlacement.friendsLeft || hintPlacement.gap > 14 || hintPlacement.devOverlap) {
      throw new Error(`${config.name}: Schulnetzwerk-Hinweis sitzt nicht links neben Freunde: ${JSON.stringify(hintPlacement)}`);
    }
    await networkHint.click();
    const networkLink = page.locator('.hub-network-go');
    await networkLink.waitFor({ state: 'visible' });
    const networkText = await page.locator('.hub-network-dialog').textContent();
    if (await networkLink.getAttribute('href') !== 'https://spygamenico.netlify.app/'
      || !networkText.includes('gerade in Arbeit') || !networkText.includes('einmal erneut')) {
      throw new Error(`${config.name}: Erklärung oder alternative Domain ist unvollständig.`);
    }
    await page.getByRole('button', { name: 'Hinweis schließen' }).click();
    await page.locator('.soc-launch').click();
    await page.locator('.soc-panel.open').waitFor({ state: 'visible' });
    await page.locator('.soc-panel').getByText('Felix', { exact: false }).waitFor({ state: 'visible' });
    const launcherText = await page.locator('.soc-launch').textContent();
    if (!launcherText.includes('1 online') || launcherText.includes('Felix')) {
      throw new Error(`${config.name}: Online-Anzahl in der Pille ist falsch: ${launcherText}`);
    }
    if ((await page.locator('[data-soc-tab]').count()) !== 2 || !(await page.locator('.soc-search-form').isVisible())) {
      throw new Error(`${config.name}: Freunde, Suche und Anfragen sind nicht in der gemeinsamen Ansicht.`);
    }
    const peopleSearch = page.locator('.soc-search-form input[name="query"]');
    await peopleSearch.focus();
    await peopleSearch.pressSequentially('alex');
    await page.evaluate(() => window.SpioniroSocial.refresh({ silent: true }));
    const searchState = await peopleSearch.evaluate(input => ({
      value: input.value,
      focused: document.activeElement === input,
      language: navigator.language,
    }));
    if (searchState.value !== 'alex' || !searchState.focused || searchState.language !== config.locale) {
      throw new Error(`${config.name}: Personensuche verliert bei einem Hintergrund-Refresh Eingabe oder Fokus: ${JSON.stringify(searchState)}`);
    }
    await peopleSearch.fill('');
    const groupHeadings = (await page.locator('.soc-body > .soc-group > h3').allTextContents()).map(text => text.trim());
    if (!groupHeadings[0]?.startsWith('Online') || !groupHeadings.at(-2)?.startsWith('Anfragen') || !groupHeadings.at(-1)?.startsWith('Gesendet')) {
      throw new Error(`${config.name}: Anfragen stehen nicht am Ende der Freundeliste: ${groupHeadings.join(', ')}`);
    }
    const outgoingRow = page.locator('.soc-person', { hasText: 'Olivia' });
    await outgoingRow.getByRole('button', { name: 'Zurückziehen' }).click();
    await page.getByText('Anfrage zurückgezogen.', { exact: true }).waitFor({ state: 'visible' });
    await outgoingRow.waitFor({ state: 'detached' });
    if (!(await page.locator('.soc-person', { hasText: 'Mia' }).getByRole('button', { name: 'Ablehnen' }).isVisible())) {
      throw new Error(`${config.name}: Eingehende Anfrage kann nicht abgelehnt werden.`);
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
    const lobbyLauncherText = await page.locator('.soc-launch').textContent();
    if (!lobbyLauncherText.includes('1 online') || lobbyLauncherText.includes('Freunde einladen')) {
      throw new Error(`${config.name}: Freunde-Pille ändert sich in der Lobby unerwartet: ${lobbyLauncherText}`);
    }
    await page.screenshot({ path: fileURLToPath(new URL(`social-${config.name}.png`, artifacts)), fullPage: false });

    await page.evaluate(() => {
      window.__socialInviteEnabled = true;
      return window.SpioniroSocial.refresh();
    });
    const inviteToast = page.locator('.soc-invite-toast');
    await inviteToast.waitFor({ state: 'visible' });
    if (!(await inviteToast.getByRole('button', { name: 'Annehmen' }).isVisible())) {
      throw new Error(`${config.name}: Neue Spieleinladung kann nicht direkt angenommen werden.`);
    }
    const inviteLayout = await inviteToast.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return { top: rect.top, rightGap: innerWidth - rect.right, width: rect.width, fullscreen: rect.width >= innerWidth - 8 || rect.height > innerHeight * .8 };
    });
    if (inviteLayout.fullscreen || inviteLayout.top < 50 || inviteLayout.rightGap > 40 || inviteLayout.width > 350) {
      throw new Error(`${config.name}: Einladung ist keine kompakte Meldung oben rechts: ${JSON.stringify(inviteLayout)}`);
    }
    await inviteToast.getByRole('button', { name: 'Einladung schließen' }).click();
    await inviteToast.waitFor({ state: 'detached' });
    const mute = page.locator('.soc-mute');
    await mute.click();
    if (await mute.getAttribute('aria-pressed') !== 'true') throw new Error(`${config.name}: Stummmodus wurde nicht aktiviert.`);
    await page.evaluate(() => window.SpioniroSocial.refresh());
    await page.waitForTimeout(350);
    if (await page.locator('.soc-invite-toast').count()) throw new Error(`${config.name}: Stummmodus unterdrückt Einladungsmeldung nicht.`);
    await page.evaluate(() => {
      window.__socialInviteEnabled = false;
      return window.SpioniroSocial.refresh({ silent: true });
    });
    await page.evaluate(() => window.SpioniroSocial.open());
    await mute.click();
    if (await mute.getAttribute('aria-pressed') !== 'false') throw new Error(`${config.name}: Stummmodus wurde nicht deaktiviert.`);

    await page.evaluate(() => { window.__socialPeerKeyReady = false; });
    await page.locator('[data-soc-tab="news"]').click();
    const messageNotice = page.locator('.soc-news-item[data-notification-id="9001"]');
    await messageNotice.waitFor({ state: 'visible' });
    await messageNotice.getByRole('button', { name: 'Chat' }).click();
    const chat = page.locator('.soc-chat:not([hidden])');
    await chat.waitFor({ state: 'visible' });
    await messageNotice.waitFor({ state: 'detached' });
    if (await page.locator('.soc-news-item[data-notification-id="9001"]').count()) {
      throw new Error(`${config.name}: Gelesene Chat-Mitteilung bleibt in der Mitteilungszentrale.`);
    }
    if (await chat.locator('.soc-quick').count()) throw new Error(`${config.name}: Schnellnachrichten sind noch sichtbar.`);
    await chat.locator('.soc-chat-expiry').filter({ hasText: 'Nachrichten werden nach 24 Stunden gelöscht.' }).waitFor({ state: 'visible' });
    const transitionNotice = await chat.locator('.soc-chat-expiry').textContent();
    if (transitionNotice.includes('verschlüsselt') || transitionNotice.includes('Sicherheitscode')) {
      throw new Error(`${config.name}: Alter Verschluesselungs-Hinweis ist noch sichtbar: ${transitionNotice}`);
    }
    if (await page.getByText('Dein Freund muss Spioniro einmal online', { exact: false }).count()) {
      throw new Error(`${config.name}: Fehlermeldung fuer einen noch fehlenden Freund-Schluessel ist sichtbar.`);
    }
    await chat.getByText('Noch unverschlüsselt angekommen', { exact: true }).waitFor({ state: 'visible', timeout: 3500 });
    await chat.locator('input[name="message"]').fill('Vorher normal');
    await chat.getByRole('button', { name: 'Senden' }).click();
    await chat.getByText('Vorher normal', { exact: true }).waitFor({ state: 'visible' });
    const plainRpc = await page.evaluate(() => globalThis.__lastPlainMessage);
    if (!plainRpc || plainRpc.p_text !== 'Vorher normal') {
      throw new Error(`${config.name}: Nachricht vor dem Schluesseltausch wurde nicht normal gesendet.`);
    }
    await chat.locator('input[name="message"]').fill('Weiter normal');
    await chat.getByRole('button', { name: 'Senden' }).click();
    await chat.getByText('Weiter normal', { exact: true }).waitFor({ state: 'visible' });
    const secondPlainRpc = await page.evaluate(() => globalThis.__lastPlainMessage);
    if (!secondPlainRpc || secondPlainRpc.p_text !== 'Weiter normal') {
      throw new Error(`${config.name}: Nachricht wurde nicht normal gesendet.`);
    }
    // Lesebestätigung: erst ✓ (gesendet), nach dem Lesen durch den Freund ✓✓ und „Gelesen hh:mm“
    await chat.locator('.soc-message.mine .soc-tick').last().waitFor({ state: 'visible' });
    if (await chat.locator('.soc-message.mine .soc-tick.read').count()) throw new Error(`${config.name}: Nachricht gilt als gelesen, bevor der Freund sie gesehen hat.`);
    await page.evaluate(() => { globalThis.__peerRead = true; });
    await chat.locator('.soc-message.mine .soc-tick.read').last().waitFor({ state: 'visible', timeout: 5000 });
    await chat.locator('.soc-seen').filter({ hasText: 'Gelesen' }).waitFor({ state: 'visible' });
    // Nachrichten lassen sich markieren und kopieren (cartoon.css sperrt das Markieren sonst seitenweit)
    const msgText = chat.locator('.soc-message.mine > span').filter({ hasText: 'Weiter normal' }).last();
    const selectable = await msgText.evaluate(el => [getComputedStyle(el).userSelect || getComputedStyle(el).webkitUserSelect, getComputedStyle(el).webkitTouchCallout]);
    if (selectable[0] !== 'text') throw new Error(`${config.name}: Chatnachricht ist nicht markierbar (${selectable.join(', ')}).`);
    await msgText.dblclick();
    const picked = await page.evaluate(() => String(window.getSelection()).trim());
    if (picked !== 'Weiter' && picked !== 'normal') throw new Error(`${config.name}: Doppelklick markiert kein Wort der Nachricht („${picked}“).`);
    await page.evaluate(() => window.getSelection().removeAllRanges());
    // „tippt gerade …“: Anzeige erscheint und verschwindet wieder; eigenes Tippen wird an den Server gemeldet
    await page.evaluate(() => { globalThis.__peerTyping = true; });
    await chat.locator('.soc-typing').filter({ hasText: 'tippt gerade' }).waitFor({ state: 'visible', timeout: 5000 });
    await page.evaluate(() => { globalThis.__peerTyping = false; });
    await chat.locator('.soc-typing').waitFor({ state: 'detached', timeout: 5000 });
    await page.evaluate(() => { globalThis.__typingSent = []; });
    await chat.locator('input[name="message"]').pressSequentially('Hal', { delay: 60 });
    await page.waitForFunction(() => (globalThis.__typingSent || []).includes(true), null, { timeout: 5000 });
    await chat.locator('input[name="message"]').fill('');
    await page.waitForFunction(() => (globalThis.__typingSent || []).includes(false), null, { timeout: 9000 });
    const encryptedRpc = await page.evaluate(() => globalThis.__lastEncryptedMessage);
    if (encryptedRpc) {
      throw new Error(`${config.name}: Es wurde weiterhin ein E2EE-Umschlag gesendet.`);
    }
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
    const timeTrialStats = await ownProfile.locator('.soc-stats').filter({ hasText: 'Turbo Rush' }).textContent();
    if (!timeTrialStats.includes('Daily4') || !timeTrialStats.includes('3 Stunden9') || !timeTrialStats.includes('7 Tage2')) {
      throw new Error(`${config.name}: getrennte Time-Trial-Siege fehlen im Profil: ${timeTrialStats}`);
    }
    if (await ownProfile.locator('.soc-avatar-picker, .soc-profile-form').count()) {
      throw new Error(`${config.name}: Profil ist noch ausserhalb der Settings bearbeitbar.`);
    }
    await ownProfile.getByRole('button', { name: 'Profileinstellungen öffnen' }).click();
    // Profil liegt jetzt als Tab in den normalen Einstellungen (#hubOverlay).
    await page.locator('#hubOverlay.is-open [data-pane="profil"].set-pane.is-on').waitFor({ state: 'visible' });
    // Profil-Tab: nur noch Privatsphäre; Avatar und Name werden über die Stifte im Profilkopf geändert
    await page.locator('#saSocialForm').waitFor({ state: 'visible' });
    if (await page.locator('#saSocialForm .sa-avatar-picker, #saSocialForm [name="display_name"], #saSocialForm [name="bio"], #saSocialForm [name="status_text"]').count()) {
      throw new Error(`${config.name}: „Über dich“/Avatar-Auswahl steht noch im Profil-Tab.`);
    }
    if (!(await page.locator('#saSocialForm .sa-seg').count())) throw new Error(`${config.name}: Privatsphäre fehlt im Profil-Tab.`);
    const penAvatar = page.locator('#hubOverlay [data-sa-edit="avatar"]'), penName = page.locator('#hubOverlay [data-sa-edit="name"]');
    await penAvatar.waitFor({ state: 'visible' }); await penName.waitFor({ state: 'visible' });
    if (!(await page.locator('#hubOverlay [data-sa-head-user]').textContent()).includes('@nico')) {
      throw new Error(`${config.name}: @Benutzername fehlt im Profil-Kopf.`);
    }
    const avatarGrid = page.locator('#saBox .sa-avatar-grid');
    const pickAvatar = async id => {
      await penAvatar.click();
      await avatarGrid.waitFor({ state: 'visible' });
      if ((await avatarGrid.locator('.sa-avatar-choice').count()) < 24) throw new Error(`${config.name}: Die zentrale Avatarliste ist zu klein.`);
      if (await avatarGrid.locator('.sa-avatar-choice.on').count()) throw new Error(`${config.name}: Avatar darf vor der Auswahl nicht vorbelegt sein.`);
      return avatarGrid.locator(`[data-avatar-id="${id}"]`);
    };
    const bee = await pickAvatar('bee');
    if (!(await bee.count())) {
      const socialHtml = await page.locator('#saBox').innerHTML();
      throw new Error(`${config.name}: Avatar-Katalog fehlt: ${socialHtml}`);
    }
    await page.waitForTimeout(300);
    await page.screenshot({ path: fileURLToPath(new URL(`account-social-${config.name}.png`, artifacts)), fullPage: false });
    await bee.click();
    await page.locator('#saBox #peSave').click();
    await page.locator('.sa-overlay.visible').waitFor({ state: 'detached' }).catch(() => page.locator('.sa-overlay:not(.visible)').waitFor({ state: 'attached' }));
    await page.waitForFunction(() => window.SpioniroAccount.getAvatar() === '🐝');
    await page.locator('.soc-my-profile > svg.c-av-bee').waitFor({ state: 'attached' });
    await page.evaluate(() => window.SpioniroSocial.refresh());
    if (await page.locator('.soc-my-profile > svg.c-av-bee').count() !== 1) {
      throw new Error(`${config.name}: Freunde-Kopf verliert den gewählten Avatar beim Aktualisieren.`);
    }
    if (await page.locator('#saAvatarCustom').count()) throw new Error(`${config.name}: Freie Emoji-Eingabe ist noch vorhanden.`);
    await page.waitForFunction(() => !document.querySelector('.sa-overlay.visible'));
    const rocket = await pickAvatar('travel-rocket');
    await rocket.click();
    await page.locator('#saBox #peSave').click();
    await page.waitForFunction(() => window.SpioniroAccount.getAvatar() === '🚀');
    await page.locator('.soc-my-profile > svg.c-av-rocket').waitFor({ state: 'attached' });
    if (config.name === 'desktop') {
      await page.evaluate(() => {
        window.__socialInviteEnabled = true;
        return window.SpioniroSocial.refresh();
      });
      const acceptToast = page.locator('.soc-invite-toast');
      await acceptToast.waitFor({ state: 'visible' });
      await acceptToast.getByRole('button', { name: 'Annehmen' }).click();
      await page.waitForTimeout(500);
      const inviteTarget = new URL('/games/memory/?join=246810', baseUrl).href;
      if (page.url() !== inviteTarget) {
        const inviteDiagnostic = await page.evaluate(() => ({
          rpc: window.__lastSocialRpc,
          toast: document.querySelector('.soc-toast')?.textContent || '',
        }));
        throw new Error(`${config.name}: Einladung führt nicht zum Spiel (${page.url()}): ${JSON.stringify(inviteDiagnostic)}`);
      }
    }
    await context.close();
  }

  for (const gamePath of [
    '/games/memory/', '/games/chess/', '/games/battleships/',
    '/games/spioniro/', '/games/uno/', '/games/turborush/', '/games/suika/',
    '/games/casino/chicken/', '/games/casino/hilo/',
  ]) {
    const context = await browser.newContext({
      viewport: gamePath === '/games/turborush/' ? { width: 770, height: 600 } : { width: 1280, height: 800 },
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
        // Die Pille öffnet den Einladen-Dialog (Freunde + Teilen), nicht das Freunde-Panel.
        const shareDialog = page.locator('.soc-lobby-share-backdrop');
        await shareDialog.waitFor({ state: 'visible' });
        await shareDialog.locator('[data-share-close]').click();
        await shareDialog.waitFor({ state: 'detached' });
      }
    }
    const emojiTitle = page.getByText('Emoji wählen', { exact: true });
    if (await emojiTitle.count() && await emojiTitle.first().isVisible()) {
      throw new Error(`${gamePath}: Lokale Emoji-Auswahl ist noch sichtbar.`);
    }
    const docked = await page.locator('.soc-launch').evaluate(element =>
      element.classList.contains('soc-docked') || element.classList.contains('soc-hub-docked'));
    if (!docked) throw new Error(`${gamePath}: Freunde-Button ist nicht in der Topbar angedockt.`);
    if (await page.locator('.hub-network-hint').count()) {
      throw new Error(`${gamePath}: Schulnetzwerk-Hinweis darf nur auf der Startseite stehen.`);
    }
    if (gamePath === '/games/turborush/') {
      const turboLayout = await page.evaluate(() => {
        const launch = document.querySelector('.soc-launch').getBoundingClientRect();
        const settings = document.getElementById('btnSettings').getBoundingClientRect();
        const toasts = document.querySelector('.soc-toasts').getBoundingClientRect();
        return { launchRight: launch.right, settingsLeft: settings.left, toastTop: toasts.top };
      });
      if (turboLayout.launchRight > turboLayout.settingsLeft + 1 || turboLayout.toastTop < 68) {
        throw new Error(`${gamePath}: Social-UI blockiert die Topbar: ${JSON.stringify(turboLayout)}`);
      }
      await page.evaluate(() => { document.getElementById('loadingScreen').style.display = 'none'; });
      await page.locator('#btnSettings').click();
      await page.locator('#overlaySettings:not(.hidden)').waitFor({ state: 'visible' });
    }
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
        const rulesOk = await page.evaluate(() => {
          for (let previous = 1; previous <= 13; previous++) {
            for (let next = 1; next <= 13; next++) {
              const previousStrength = HiLoRules.strength(previous);
              const nextStrength = HiLoRules.strength(next);
              if (HiLoRules.isCorrectGuess(previous, next, 'higher') !== (nextStrength > previousStrength)) return false;
              if (HiLoRules.isCorrectGuess(previous, next, 'lower') !== (nextStrength < previousStrength)) return false;
            }
          }
          return HiLoRules.probability(1, 'higher') === 0 && HiLoRules.probability(2, 'lower') === 0;
        });
        if (!rulesOk) throw new Error('/games/casino/hilo/: Höher-/Niedriger-Regeln sind inkonsistent.');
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
        if ((value === 1 && (hilo.lowerDisabled || !hilo.higherDisabled))
          || (value === 2 && (!hilo.lowerDisabled || hilo.higherDisabled))
          || (value > 2 && (hilo.higherDisabled || hilo.lowerDisabled))
          || (!hilo.higherDisabled && hilo.higherMult === '—')
          || (!hilo.lowerDisabled && hilo.lowerMult === '—')) {
          throw new Error(`/games/casino/hilo/: Kartenlogik inkonsistent: ${JSON.stringify(hilo)}`);
        }
      }
      await page.screenshot({ path: fileURLToPath(new URL(`social-${slug}-topbar.png`, artifacts)), fullPage: false });
    }
    if (gamePath === '/games/chess/') {
      // Schach ist fertig: keine Beta-Warnung und keine Zugangssperre mehr.
      if (await page.locator('#betaOverlay, #betaGuardOverlay, .beta-badge').count()) throw new Error('/games/chess/: Beta-Hinweis ist noch vorhanden.');
      if (await page.locator('#netCode, #netCopy').count()) throw new Error('/games/chess/: Lobby-Code ist noch in der laufenden Partie vorhanden.');
      if (await page.getByText('Online-Partie', { exact: true }).count()) throw new Error('/games/chess/: Online-Partie-Pille ist noch vorhanden.');
      await page.locator('#settingsBtn').click();
      await page.locator('#setTabs [data-tab="game"]').click();
      if (!(await page.locator('#freeplaySettings').isVisible())) throw new Error('/games/chess/: Freeplay fehlt im Hauptmenü.');
      await page.locator('#settingsClose').click();
      await page.locator('#smLocal').click();   // Startmenü im UNO-Stil
      await page.locator('#startLocalBtn').click();
      const move = async (from, to) => {
        await page.locator(`.sqr[data-r="${from[0]}"][data-c="${from[1]}"]`).click();
        await page.locator(`.sqr[data-r="${to[0]}"][data-c="${to[1]}"]`).click();
      };
      await move([6, 4], [4, 4]);
      await move([1, 3], [3, 3]);
      await move([4, 4], [3, 3]);
      if (!(await page.locator('#capBot svg').count())) throw new Error('/games/chess/: Geschlagene Figuren verwenden nicht das eigene SVG-Set.');
      const capturedMove = page.locator('.mv-capture');
      if (await capturedMove.count() !== 1 || await capturedMove.locator('svg').count() !== 1
        || (await capturedMove.textContent()).trim() !== '+1') {
        throw new Error('/games/chess/: Geschlagene Figur und Wert fehlen im Zugverlauf.');
      }
      await page.locator('#settingsBtn').click();
      await page.locator('#settingsOverlay.show').waitFor({ state: 'visible' });
      await page.locator('#setTabs [data-tab="game"]').click();
      if (await page.locator('#freeplaySettings').isVisible()) throw new Error('/games/chess/: Freeplay ist während einer Partie verfügbar.');
      const historyToggle = page.locator('#moveHistoryToggle');
      const historyToggleRow = page.locator('label[for="moveHistoryToggle"]');
      await historyToggleRow.click();
      if (await historyToggle.isChecked() || await page.locator('#movesBody').isVisible() || !(await page.locator('.moves-nav').isVisible())
        || await page.evaluate(() => localStorage.getItem('chessMoveHistoryVisible')) !== '0') {
        throw new Error('/games/chess/: Zugliste lässt sich nicht getrennt von der Navigation ausblenden.');
      }
      await historyToggleRow.click();
      await page.locator('#settingsClose').click();
      await page.locator('#movePrev').click();
      if (await page.locator('.moves-body .mv.cur[data-ply="2"]').count() !== 1) throw new Error('/games/chess/: Zurückspulen zeigt nicht den vorherigen Zug.');
      if (await page.locator('#moveLive').isDisabled()) throw new Error('/games/chess/: Schaltfläche für den aktuellen Zug fehlt beim Zurückspulen.');
      await page.locator('#moveNext').click();
      if (await page.locator('.moves-body .mv.cur[data-ply="3"]').count() !== 1) throw new Error('/games/chess/: Vorspulen erreicht nicht wieder den aktuellen Zug.');
      const navHeight = await page.locator('#movePrev').evaluate(button => button.getBoundingClientRect().height);
      if (navHeight < 40) throw new Error('/games/chess/: Zugnavigation ist nicht groß genug.');
      await page.evaluate(() => document.getElementById('startLocalBtn').click());
      await move([6, 5], [5, 5]);
      await move([1, 4], [3, 4]);
      await move([6, 6], [4, 6]);
      await move([0, 3], [4, 7]);
      const review = page.getByRole('button', { name: 'Spielfeld ansehen' });
      await review.waitFor({ state: 'visible' });
      await review.click();
      if (await page.locator('#endOverlay.show').count()) throw new Error('/games/chess/: Spielfeld ansehen schließt das Ergebnis nicht.');
      await page.locator('#movePrev').click();
      if (await page.locator('.moves-body .mv.cur[data-ply="3"]').count() !== 1) {
        throw new Error('/games/chess/: Beendete Partie kann nach dem Ergebnis nicht zurückgespult werden.');
      }
      const historyLayout = await page.evaluate(() => {
        const body = document.getElementById('movesBody');
        for (let i = 0; i < 60; i++) {
          body.insertAdjacentHTML('beforeend', `<div class="mn">${i + 3}</div><button class="mv"><span class="mv-san">Sf3</span></button><button class="mv"><span class="mv-san">Sc6</span></button>`);
        }
        body.scrollTop = body.scrollHeight;
        const board = document.getElementById('boardShell').getBoundingClientRect();
        const side = document.getElementById('sidePanel').getBoundingClientRect();
        const card = body.closest('.moves-card').getBoundingClientRect();
        const list = body.getBoundingClientRect();
        const nav = document.querySelector('.moves-nav').getBoundingClientRect();
        return {
          boardHeight: board.height,
          sideHeight: side.height,
          cardBottom: card.bottom,
          sideBottom: side.bottom,
          listBottom: list.bottom,
          navTop: nav.top,
          navBottom: nav.bottom,
          scrollable: body.scrollHeight > body.clientHeight,
          overflowY: getComputedStyle(body).overflowY,
        };
      });
      if (Math.abs(historyLayout.boardHeight - historyLayout.sideHeight) > 1
        || !historyLayout.scrollable || historyLayout.overflowY !== 'auto'
        || historyLayout.listBottom > historyLayout.navTop + 1
        || historyLayout.navBottom > historyLayout.sideBottom + 1
        || historyLayout.cardBottom > historyLayout.sideBottom + 1) {
        throw new Error(`/games/chess/: Zugverlauf ist nicht fest am Brett ausgerichtet: ${JSON.stringify(historyLayout)}`);
      }
      if (await page.locator('#waitPresets .preset').count() !== 6) throw new Error('/games/chess/: Online-Lobby nutzt nicht die Schnellwahl-Presets.');
      if (await page.locator('#waitTimeChips, #waitIncChips').count()) throw new Error('/games/chess/: Alte getrennte Zeiteinstellungen sind noch vorhanden.');
    }
    if (gamePath === '/games/spioniro/') {
      // Spieler kommen eindeutig vom Server (game_room_members, PK room_id+player_id);
      // die Lobby zeigt jeden genau einmal, inkl. „Du“/„Host“-Markierung.
      const lobby = await page.evaluate(() => {
        const now = new Date().toISOString();
        online.roomId = 'room-test'; online.meId = 'account:test'; online.code = 'ABC234';
        onRoom({ host_player_id: 'account:test', state: { phase: 'lobby', settings: {}, profiles: {} } }, [
          { player_id: 'account:test', player_name: 'Neu', last_seen: now },
          { player_id: 'guest:x', player_name: 'Gast', last_seen: now },
        ]);
        const rows = [...document.querySelectorAll('#onlinePlayers .online-player-row')].map(r => r.textContent);
        stopSession(); resetOnline();
        return rows;
      });
      if (lobby.length !== 2 || !/Neu.*Du.*Host/s.test(lobby[0]) || !/Gast/.test(lobby[1])) throw new Error('/games/spioniro/: Lobby-Spielerliste falsch: ' + JSON.stringify(lobby));
    }
    if (browserErrors.length) {
      throw new Error(`${gamePath}: Browserfehler: ${browserErrors.join(' | ')}`);
    }
    await context.close();
  }

  const turboInviteContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    serviceWorkers: 'block',
  });
  await turboInviteContext.addInitScript(({ ownId }) => {
    localStorage.setItem('spioniroAccountUsername', 'nico');
    localStorage.setItem('spioniroAccountCode', 'AB12');
    localStorage.setItem('spioniroAccountSnapshot', JSON.stringify({
      user_id: ownId, username: 'nico', display_name: 'Nico', avatar: null, highscores: {},
    }));
  }, { ownId });
  const turboInvite = await turboInviteContext.newPage();
  const turboErrors = [];
  turboInvite.on('pageerror', error => turboErrors.push(error.message));
  await turboInvite.route('**/*supabase-js@2*', route => route.fulfill({
    status: 200, contentType: 'application/javascript', body: `window.supabase = (${supabaseStub.toString()})();`,
  }));
  await turboInvite.route('**/three.min.js', route => route.fulfill({
    status: 200,
    contentType: 'application/javascript',
    body: `(() => {
      class Color { setHex() {} }
      class Base { constructor() { this.position = { set() {} }; this.color = new Color(); } add() {} lookAt() {} }
      class Renderer { constructor() { this.shadowMap = {}; } setPixelRatio() {} setClearColor() {} setSize() {} render() {} }
      class Scene extends Base {}
      class Fog { constructor() { this.color = new Color(); } }
      class Camera extends Base { updateProjectionMatrix() {} }
      class Material { constructor() { this.color = new Color(); } }
      window.THREE = {
        WebGLRenderer: Renderer, Scene, Fog, PerspectiveCamera: Camera,
        AmbientLight: Base, DirectionalLight: Base, MeshBasicMaterial: Material,
        Mesh: Base, SphereGeometry: Base, BackSide: 1,
      };
    })();`,
  }));
  await turboInvite.route('**/games/turborush/track.js*', route => route.fulfill({
    status: 200, contentType: 'application/javascript', body: 'window.TrackGen = {};',
  }));
  await turboInvite.route('**/games/turborush/car.js*', route => route.fulfill({
    status: 200, contentType: 'application/javascript', body: 'window.CarFactory = {};',
  }));
  await turboInvite.route('**/games/turborush/race.js*', route => route.fulfill({
    status: 200, contentType: 'application/javascript', body: 'window.RaceManager = {};',
  }));
  await turboInvite.route('**/games/turborush/multiplayer.js*', route => route.fulfill({
    status: 200,
    contentType: 'application/javascript',
    body: `(() => {
      let code = '';
      window.MultiplayerManager = {
        init: () => true,
        joinLobby: nextCode => { code = String(nextCode); window.__turboJoinedCode = code; return Promise.resolve(); },
        getCode: () => code, playerList: () => [], isHost: () => false,
        getMyId: () => 'test-player', leave() {}, setReady() {}, stopSync() {},
      };
    })();`,
  }));
  await turboInvite.goto(new URL('/games/turborush/?join=825850', baseUrl).href, { waitUntil: 'domcontentloaded' });
  await turboInvite.waitForFunction(() => window.__turboJoinedCode === '825850', null, { timeout: 5000 });
  await turboInvite.locator('#screenLobby:not(.hidden)').waitFor({ state: 'visible' });
  if ((await turboInvite.locator('#lobbyCodeDisplay').textContent()).trim() !== '825850') {
    throw new Error('/games/turborush/: Einladungslink öffnet nicht direkt die Lobby.');
  }
  if (turboErrors.length) throw new Error(`/games/turborush/?join=: Browserfehler: ${turboErrors.join(' | ')}`);
  await turboInviteContext.close();

  const unoInviteContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    serviceWorkers: 'block',
  });
  await unoInviteContext.addInitScript(() => {
    // Online-Modi nur mit Account (online-gate.js): Test-Account im Cache.
    localStorage.setItem('spioniroAccountUsername', 'unoinvite');
    localStorage.setItem('spioniroAccountCode', 'AB12');
    localStorage.setItem('spioniroAccountSnapshot', JSON.stringify({ user_id: '00000000-0000-4000-8000-0000000000a1', username: 'unoinvite', display_name: 'UNO Gast', avatar: null, highscores: {} }));
  });
  const unoInvite = await unoInviteContext.newPage();
  const unoErrors = [];
  unoInvite.on('pageerror', error => unoErrors.push(error.message));
  await unoInvite.route('**/*supabase-js@2*', route => route.fulfill({
    status: 200,
    contentType: 'application/javascript',
    body: `(() => {
      let room = {
        hostId: 'host-player',
        lobby: { hostId: 'host-player', started: false },
        players: [{ id: 'host-player', name: 'Host', emoji: '😀', connected: true, hand: [], seat: 0 }],
        turn: 0,
      };
      window.supabase = {
        createClient() {
          return {
            from() {
              const query = {
                select() { return query; },
                update(payload) { if (payload && payload.state) room = payload.state; return query; },
                eq() { return query; },
                maybeSingle() { return Promise.resolve({ data: { code: '825850', state: room }, error: null }); },
                then(resolve, reject) { return Promise.resolve({ data: null, error: null }).then(resolve, reject); },
              };
              return query;
            },
            channel() {
              const channel = {
                on() { return channel; },
                subscribe(callback) { setTimeout(() => callback && callback('SUBSCRIBED'), 0); return channel; },
                send() { return Promise.resolve('ok'); },
              };
              return channel;
            },
            removeChannel() { return Promise.resolve(); },
            rpc() { return Promise.resolve({ data: null, error: null }); },
          };
        },
      };
    })();`,
  }));
  await unoInvite.goto(new URL('/games/uno/?join=825850', baseUrl).href, { waitUntil: 'domcontentloaded' });
  await unoInvite.locator('#screen-lobby:not(.hidden)').waitFor({ state: 'visible', timeout: 5000 });
  if ((await unoInvite.locator('#onlineCode').textContent()).trim() !== '825850') {
    throw new Error('/games/uno/: Einladungslink öffnet nicht direkt die Lobby.');
  }
  if (unoErrors.length) throw new Error(`/games/uno/?join=: Browserfehler: ${unoErrors.join(' | ')}`);
  await unoInviteContext.close();

  const memoryContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    serviceWorkers: 'block',
  });
  // Online-Modi nur mit Account (online-gate.js). Alle Seiten teilen sich den
  // localStorage dieses Kontexts → vor jedem Seitenaufruf den passenden
  // Test-Account setzen (A = ursprünglicher Host, B = Nachfolger).
  const MEM_A = { user_id: '00000000-0000-4000-8000-0000000000d1', username: 'memhost', display_name: 'Mem Host' };
  const MEM_B = { user_id: '00000000-0000-4000-8000-0000000000d2', username: 'memnext', display_name: 'Mem Next' };
  const useMemAccount = acc => {
    localStorage.setItem('spioniroAccountUsername', acc.username);
    localStorage.setItem('spioniroAccountCode', 'AB12');
    localStorage.setItem('spioniroAccountSnapshot', JSON.stringify({ ...acc, avatar: null, highscores: {} }));
  };
  await memoryContext.addInitScript(([fn, acc]) => {
    if (!localStorage.getItem('spioniroAccountUsername')) (new Function('return ' + fn)())(acc);
  }, [useMemAccount.toString(), MEM_A]);
  const host = await memoryContext.newPage();
  await host.route('**/*supabase-js@2*', route => route.fulfill({
    status: 200, contentType: 'application/javascript', body: `window.supabase = (${memoryRealtimeStub.toString()})();`,
  }));
  await host.goto(new URL('/games/memory/', baseUrl).href, { waitUntil: 'domcontentloaded' });
  await host.locator('#smCreate').click();   // Startmenü im UNO-Stil: „Lobby erstellen“
  await host.locator('#screenWaiting:not(.hidden)').waitFor({ state: 'visible' });
  if (!(await host.locator('#waitingPlayers .avatar').count())) {
    throw new Error('/games/memory/: Eigenes Lobby-Emoji fehlt.');
  }
  const memoryCode = (await host.locator('#waitingCode').textContent()).trim();
  await host.evaluate(([fn, acc]) => (new Function('return ' + fn)())(acc), [useMemAccount.toString(), MEM_B]);

  const successor = await memoryContext.newPage();
  await successor.route('**/*supabase-js@2*', route => route.fulfill({
    status: 200, contentType: 'application/javascript', body: `window.supabase = (${memoryRealtimeStub.toString()})();`,
  }));
  await successor.goto(new URL(`/games/memory/?join=${memoryCode}`, baseUrl).href, { waitUntil: 'domcontentloaded' });
  await host.locator('#waitingPlayers .online-player-row').nth(1).waitFor({ state: 'visible', timeout: 5000 });

  await host.locator('#btnBackTop').click();
  await host.locator('.c-confirm [data-ok]').click();   // Warnung beim Verlassen der Lobby
  await successor.locator('#btnStartOnline').waitFor({ state: 'visible', timeout: 5000 });
  await successor.evaluate(([fn, acc]) => (new Function('return ' + fn)())(acc), [useMemAccount.toString(), MEM_A]);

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

  console.log('Social UI: Desktop, Mobile, zehn Spielseiten, Turbo-/UNO-Einladungslinks, Memory-Hostwechsel und Wiederbeitritt erfolgreich geprüft.');
} finally {
  await browser.close();
}
