/**
 * Zentrale Social-Schicht fuer spioniro.de.
 *
 * Alle persistierten Aktionen laufen ueber credential-gepruefte Supabase-RPCs.
 * Realtime wird nur als schnelles Aktualisierungssignal und fuer Presence-Sync
 * verwendet; UI-Daten werden nie aus einem ungeprueften Broadcast uebernommen.
 */
window.SpioniroSocial = (function () {
  'use strict';

  const GAMES = {
    memory: { name: 'Memory', url: '/games/memory/' },
    chess: { name: 'Schach', url: '/games/chess/' },
    spioniro: { name: 'Imposter', url: '/games/spioniro/' },
    battleships: { name: 'Schiffe versenken', url: '/games/battleships/' },
    uno: { name: 'UNO', url: '/games/uno/' },
    turborush: { name: 'Turbo Rush', url: '/games/turborush/' },
    estimation: { name: 'Schätzfragen', url: '/games/estimation/' },
    draw: { name: 'Zeichnen & Raten', url: '/games/draw/' },
    'stille-post': { name: 'Bilderpost', url: '/games/stille-post/' },
    connect4: { name: '4 Gewinnt', url: '/games/connect-four/' },
    poker: { name: 'Poker', url: '/games/poker/' },
    blockboom: { name: 'Block Boom', url: '/games/blockboom/' },
    g2048: { name: '2048', url: '/games/2048/' },
    geo: { name: 'GeoGuessr', url: '/games/geo/' },
    minesweeper: { name: 'Minesweeper', url: '/games/minesweeper/' },
    solitaire: { name: 'Solitär', url: '/games/solitaire/' },
    minigolf: { name: 'Minigolf', url: '/games/minigolf/' },
    billiard: { name: 'Billard', url: '/games/billiard/' },
    oiam: { name: 'One in a Million', url: '/games/one-in-a-million/' },
    rush: { name: 'Spioniro Rush', url: '/games/rush/' },
  };
  const HEARTBEAT_MS = 15000;
  const REFRESH_MS = 30000;   // 5 Abfragen je Durchlauf – selten und nur bei sichtbarem Tab (Serverlast, 20.11.2026)
  const INVITE_POLL_MS = 10000;   // Einladungen: Fallback, falls das Realtime-Signal ausbleibt (kommt normalerweise sofort)
  const CHAT_REFRESH_MS = 2000;
  const events = new EventTarget();

  let client = null;
  let socialChannel = null;
  let heartbeatTimer = 0;
  let refreshTimer = 0;
  let inviteTimer = 0;
  const shownInvites = new Set();   // Einladungen, für die in dieser Seitensitzung schon ein Fenster kam
  let chatRefreshTimer = 0;
  let refreshPromise = null;
  let startedFor = null;
  let gameContext = null;
  let lobbyInviteDialog = null;
  let lobbyInviteKeyListener = null;
  let qrCodeLoader = null;
  let state = { friends: [], invites: [], notifications: [], rewards: [], profile: null };
  let ui = null;

  const sessionId = getSessionId();
  let notificationsMuted = readNotificationsMuted();

  // Private E2EE-Schluessel verlassen den Browser nie. IndexedDB kann
  // nicht-extrahierbare Web-Crypto-Schluessel direkt speichern; Supabase
  // erhaelt ausschliesslich den oeffentlichen Schluessel und Ciphertext.
  const E2EE_DB_NAME = 'spioniro-e2ee';
  const E2EE_DB_VERSION = 1;
  const E2EE_VERSION = 1;
  const E2EE_ALGORITHM = 'ECDH-P256-HKDF-SHA256-AES-GCM';
  let e2eeDbPromise = null;
  let e2eeIdentityPromise = null;
  let e2eeIdentityAccount = null;

  function requireE2EE() {
    if (!window.isSecureContext || !window.crypto || !crypto.subtle || !window.indexedDB) {
      throw new Error('Verschluesselte Chats brauchen HTTPS und einen aktuellen Browser.');
    }
  }

  function e2eeBytesToBase64(bytes) {
    let binary = '';
    const value = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    for (let i = 0; i < value.length; i += 0x8000) {
      binary += String.fromCharCode(...value.subarray(i, i + 0x8000));
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function e2eeBase64ToBytes(value) {
    const normalized = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
    const binary = atob(padded);
    return Uint8Array.from(binary, char => char.charCodeAt(0));
  }

  function e2eeOpenDb() {
    requireE2EE();
    if (e2eeDbPromise) return e2eeDbPromise;
    e2eeDbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(E2EE_DB_NAME, E2EE_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('identities')) db.createObjectStore('identities', { keyPath: 'accountId' });
        if (!db.objectStoreNames.contains('peerPins')) db.createObjectStore('peerPins', { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Sicherheitsschluessel konnten nicht geoeffnet werden.'));
    });
    return e2eeDbPromise;
  }

  async function e2eeStoreGet(storeName, key) {
    const db = await e2eeOpenDb();
    return new Promise((resolve, reject) => {
      const request = db.transaction(storeName, 'readonly').objectStore(storeName).get(key);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
  }

  async function e2eeStorePut(storeName, value) {
    const db = await e2eeOpenDb();
    return new Promise((resolve, reject) => {
      const request = db.transaction(storeName, 'readwrite').objectStore(storeName).put(value);
      request.onsuccess = () => resolve(value);
      request.onerror = () => reject(request.error);
    });
  }

  async function e2eeKeyId(publicKey) {
    const canonical = `P-256:${publicKey.x}:${publicKey.y}`;
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
    return e2eeBytesToBase64(digest);
  }

  function e2eeValidPublicKey(value) {
    return !!value && value.kty === 'EC' && value.crv === 'P-256'
      && /^[A-Za-z0-9_-]{43}$/.test(String(value.x || ''))
      && /^[A-Za-z0-9_-]{43}$/.test(String(value.y || ''));
  }

  async function e2eeLocalIdentity() {
    requireE2EE();
    const accountId = String(account() && account().getUserId() || '');
    if (!accountId) throw new Error('Bitte zuerst anmelden.');
    if (e2eeIdentityPromise && e2eeIdentityAccount === accountId) return e2eeIdentityPromise;
    e2eeIdentityAccount = accountId;
    e2eeIdentityPromise = (async () => {
      const saved = await e2eeStoreGet('identities', accountId);
      if (saved && saved.privateKey && e2eeValidPublicKey(saved.publicKey)
          && saved.keyId === await e2eeKeyId(saved.publicKey)) return saved;
      const pair = await crypto.subtle.generateKey(
        { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']
      );
      const publicKey = await crypto.subtle.exportKey('jwk', pair.publicKey);
      const identity = {
        accountId,
        keyId: await e2eeKeyId(publicKey),
        publicKey: { kty: 'EC', crv: 'P-256', x: publicKey.x, y: publicKey.y },
        privateKey: pair.privateKey,
        createdAt: new Date().toISOString(),
      };
      await e2eeStorePut('identities', identity);
      return identity;
    })().catch(error => {
      e2eeIdentityPromise = null;
      throw error;
    });
    return e2eeIdentityPromise;
  }

  async function e2eeRegisterIdentity() {
    const identity = await e2eeLocalIdentity();
    const registered = await rpc('social_e2ee_key_register', {
      p_key_id: identity.keyId,
      p_public_key: identity.publicKey,
    });
    if (!registered || registered.key_id !== identity.keyId) {
      throw new Error('Der Sicherheitsschluessel dieses Accounts gehoert zu einem anderen Browser.');
    }
    return identity;
  }

  async function e2eeConversationState(friendUserId) {
    const identity = await e2eeRegisterIdentity();
    const result = await rpc('social_e2ee_keys_get', { p_friend_user_id: friendUserId });
    const own = result && result.own;
    const friend = result && result.friend;
    if (!own || own.key_id !== identity.keyId || !e2eeValidPublicKey(own.public_key)) {
      throw new Error('Der lokale Sicherheitsschluessel passt nicht zu diesem Account.');
    }
    if (!friend || !friend.key_id || !e2eeValidPublicKey(friend.public_key)) {
      return { encrypted: false, identity, own, friend: null };
    }
    const pinId = `${identity.accountId}:${friendUserId}`;
    const pin = await e2eeStoreGet('peerPins', pinId);
    if (pin && pin.keyId !== friend.key_id) {
      throw new Error('Der Sicherheitsschluessel deines Freundes hat sich geaendert. Chat zum Schutz blockiert.');
    }
    if (!pin) await e2eeStorePut('peerPins', { id: pinId, keyId: friend.key_id, pinnedAt: new Date().toISOString() });
    return { encrypted: true, identity, own, friend };
  }

  async function e2eeConversationKeys(friendUserId) {
    const state = await e2eeConversationState(friendUserId);
    if (!state.encrypted) throw new Error('Ende-zu-Ende-Verschluesselung ist noch nicht bereit.');
    return state;
  }

  function e2eeAad(message) {
    return new TextEncoder().encode([
      'spioniro-e2ee', message.encryption_version, message.sender_id, message.receiver_id,
      message.sender_key_id, message.receiver_key_id,
    ].join('|'));
  }

  async function e2eeDerivedKey(privateKey, remotePublicKey, salt, message) {
    const remote = await crypto.subtle.importKey(
      'jwk', { ...remotePublicKey, ext: true }, { name: 'ECDH', namedCurve: 'P-256' }, false, []
    );
    const sharedBits = await crypto.subtle.deriveBits({ name: 'ECDH', public: remote }, privateKey, 256);
    const material = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
    const info = new TextEncoder().encode([
      'spioniro-e2ee-v1', message.sender_key_id, message.receiver_key_id,
    ].join('|'));
    return crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt, info }, material,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
    );
  }

  async function e2eeEncrypt(friendUserId, plaintext) {
    const keys = await e2eeConversationKeys(friendUserId);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const message = {
      sender_id: keys.identity.accountId,
      receiver_id: friendUserId,
      sender_key_id: keys.identity.keyId,
      receiver_key_id: keys.friend.key_id,
      encryption_version: E2EE_VERSION,
    };
    const aesKey = await e2eeDerivedKey(keys.identity.privateKey, keys.friend.public_key, salt, message);
    const encrypted = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: e2eeAad(message), tagLength: 128 },
      aesKey, new TextEncoder().encode(plaintext)
    );
    return {
      p_ciphertext: e2eeBytesToBase64(encrypted),
      p_iv: e2eeBytesToBase64(iv),
      p_salt: e2eeBytesToBase64(salt),
      p_sender_key_id: message.sender_key_id,
      p_receiver_key_id: message.receiver_key_id,
      p_encryption_version: message.encryption_version,
    };
  }

  async function e2eeDecrypt(friendUserId, message, keys) {
    if (!message || Number(message.encryption_version) !== E2EE_VERSION) throw new Error('Unbekannte Verschluesselung.');
    const values = keys || await e2eeConversationKeys(friendUserId);
    const ownIsSender = message.sender_id === values.identity.accountId;
    const ownKeyId = ownIsSender ? message.sender_key_id : message.receiver_key_id;
    const friendKeyId = ownIsSender ? message.receiver_key_id : message.sender_key_id;
    if (ownKeyId !== values.identity.keyId || friendKeyId !== values.friend.key_id) {
      throw new Error('Sicherheitsschluessel stimmen nicht ueberein.');
    }
    const salt = e2eeBase64ToBytes(message.salt);
    const iv = e2eeBase64ToBytes(message.iv);
    if (salt.length !== 16 || iv.length !== 12) throw new Error('Ungueltiger Nachrichtenumschlag.');
    const aesKey = await e2eeDerivedKey(values.identity.privateKey, values.friend.public_key, salt, message);
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: e2eeAad(message), tagLength: 128 },
      aesKey, e2eeBase64ToBytes(message.ciphertext)
    );
    return new TextDecoder('utf-8', { fatal: true }).decode(plain);
  }

  async function e2eeSafetyCode(friendUserId) {
    const keys = await e2eeConversationKeys(friendUserId);
    const entries = [
      `${keys.identity.accountId}:${keys.identity.keyId}`,
      `${friendUserId}:${keys.friend.key_id}`,
    ].sort();
    const digest = new Uint8Array(await crypto.subtle.digest(
      'SHA-256', new TextEncoder().encode(`spioniro-safety-v1|${entries.join('|')}`)
    ));
    return Array.from(digest.slice(0, 12), byte => byte.toString(16).padStart(2, '0'))
      .join('').match(/.{4}/g).join(' ');
  }

  function readNotificationsMuted() {
    try { return localStorage.getItem('spioniroSocialMuted') === '1'; } catch (_) { return false; }
  }

  function setNotificationsMuted(muted) {
    notificationsMuted = !!muted;
    try { localStorage.setItem('spioniroSocialMuted', notificationsMuted ? '1' : '0'); } catch (_) {}
    renderMuteButton();
    if (notificationsMuted) document.querySelectorAll('.soc-invite-toast,.soc-toast').forEach(node => node.remove());
  }

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 3 | 8)).toString(16);
    });
  }

  function getSessionId() {
    const key = 'spioniroSocialTabId';
    try {
      let value = sessionStorage.getItem(key);
      if (!value) { value = uuid(); sessionStorage.setItem(key, value); }
      return value;
    } catch (_) { return uuid(); }
  }

  function account() { return window.SpioniroAccount || null; }
  function loggedIn() { const a = account(); return !!(a && a.isLoggedIn && a.isLoggedIn()); }
  function creds() {
    const a = account();
    if (!a || !loggedIn()) throw new Error('Bitte zuerst anmelden.');
    return { p_username: a.getUsername(), p_code: a.getCode() };
  }

  function getClient() {
    if (client) return client;
    if (!window.supabase || typeof window.supabase.createClient !== 'function') return null;
    const env = window.ENV || window.__SPIONIRO_ENV__ || {};
    const url = env.SUPABASE_URL || window.SUPABASE_URL;
    const key = env.SUPABASE_PUBLISHABLE_KEY || window.SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return null;
    client = window.supabase.createClient(url, key, { realtime: { params: { eventsPerSecond: 5 } } });
    return client;
  }

  async function rpc(name, params) {
    const c = getClient();
    if (!c) throw new Error('Online-Dienste sind gerade nicht erreichbar.');
    const { data, error } = await c.rpc(name, { ...creds(), ...(params || {}) });
    if (error) throw new Error(friendlyError(error.message || String(error)));
    return data;
  }

  function friendlyError(message) {
    const m = String(message || 'Unbekannter Fehler');
    const map = [
      [/rate limit/i, 'Bitte kurz warten, bevor du das erneut sendest.'],
      [/already friends/i, 'Ihr seid bereits befreundet.'],
      [/cannot add yourself/i, 'Du kannst dich nicht selbst hinzufügen.'],
      [/not friends/i, 'Diese Aktion ist nur für Freunde möglich.'],
      [/interaction blocked/i, 'Diese Interaktion ist blockiert.'],
      [/profile is private/i, 'Dieses Profil ist privat.'],
      [/lobby full/i, 'Die Lobby ist bereits voll.'],
      [/game already started/i, 'Das Spiel hat bereits begonnen.'],
      [/join not allowed/i, 'Beitritt ist nicht erlaubt.'],
      [/lobby no longer exists/i, 'Diese Lobby existiert nicht mehr.'],
      [/friend not in game/i, 'Dein Freund ist nicht mehr in diesem Spiel.'],
      [/invite expired/i, 'Diese Einladung ist nicht mehr gültig.'],
      [/invite not found/i, 'Diese Einladung ist nicht mehr gültig.'],
      [/invite cooldown/i, 'Nach dem Ablehnen kann erst nach 10 Sekunden erneut eingeladen werden.'],
      [/request not found/i, 'Diese Anfrage ist nicht mehr offen.'],
      [/wrong code|account not found|account locked/i, 'Deine Anmeldung ist nicht mehr gültig.'],
    ];
    const hit = map.find(([re]) => re.test(m));
    return hit ? hit[1] : m;
  }

  function emit(name, detail) {
    events.dispatchEvent(new CustomEvent(name, { detail }));
    try { window.dispatchEvent(new CustomEvent('spioniro:social:' + name, { detail })); } catch (_) {}
  }
  function on(name, fn) { events.addEventListener(name, fn); return () => events.removeEventListener(name, fn); }

  const ProfileService = {
    getProfile(userId) { return rpc('social_profile_get', { p_target_user_id: userId || null }); },
    updateProfile(patch) { return rpc('social_profile_update', { p_patch: patch || {} }); },
    getAvatars() { return rpc('social_avatars_get'); },
    search(query) { return rpc('social_user_search', { p_query: query }); },
  };

  const FriendService = {
    getFriends() { return rpc('social_friends_get'); },
    sendRequest(userId) { return rpc('social_friend_request', { p_target_user_id: userId }).then(result => { signal(userId); return result; }); },
    acceptRequest(friendshipId, userId) { return rpc('social_friend_respond', { p_friendship_id: friendshipId, p_accept: true }).then(result => { signal(userId); return result; }); },
    declineRequest(friendshipId, userId) { return rpc('social_friend_respond', { p_friendship_id: friendshipId, p_accept: false }).then(result => { signal(userId); return result; }); },
    cancelRequest(friendshipId, userId) { return rpc('social_friend_cancel', { p_friendship_id: friendshipId }).then(result => { signal(userId); return result; }); },
    removeFriend(userId) { return rpc('social_friend_remove', { p_friend_user_id: userId }).then(result => { signal(userId); return result; }); },
    block(userId, blocked) { return rpc('social_block_user', { p_target_user_id: userId, p_block: blocked !== false }).then(result => { signal(userId); return result; }); },
  };

  const PresenceService = {
    async heartbeat() {
      if (!loggedIn()) return;
      const visible = document.visibilityState !== 'hidden';
      const context = gameContext || {};
      let status = context.status || 'ONLINE';
      if (!visible && status === 'ONLINE') status = 'AWAY';
      await rpc('social_presence_heartbeat', {
        p_session_id: sessionId,
        p_status: status,
        p_game_id: context.gameId || null,
        p_lobby_id: context.lobbyId || null,
        p_match_id: context.matchId || null,
        p_join_url: context.joinUrl || null,
        p_join_permission: context.joinPermission || null,
        p_late_join: context.lateJoin !== false,
        p_lobby_capacity: numberOrNull(context.capacity),
        p_lobby_size: numberOrNull(context.size),
      });
      trackRealtime(status);
    },
    stop() { return loggedIn() ? rpc('social_presence_stop', { p_session_id: sessionId }) : Promise.resolve(); },
    setOnline() { return setGameContext(null); },
    setAway() { return setGameContext({ status: 'AWAY' }); },
    setInGame(context) { return setGameContext({ ...(context || {}), status: 'IN_GAME' }); },
    setInLobby(context) { return setGameContext({ ...(context || {}), status: 'IN_LOBBY' }); },
  };

  const InviteService = {
    getInvites() { return rpc('social_invites_get'); },
    async sendInvite(receiverId, context) {
      const c = context || gameContext;
      if (!c || !c.gameId || !c.joinUrl) return Promise.reject(new Error('Erstelle zuerst eine Online-Lobby.'));
      await PresenceService.heartbeat();
      const result = await rpc('social_invite_send', {
        p_receiver_id: receiverId,
        p_game_id: c.gameId,
        p_lobby_id: c.lobbyId || null,
        p_match_id: c.matchId || null,
        p_join_url: c.joinUrl,
      });
      signal(receiverId);
      return result;
    },
    async acceptInvite(inviteId, senderId) {
      const result = await rpc('social_invite_respond', { p_invite_id: inviteId, p_accept: true });
      signal(senderId);
      return result;
    },
    declineInvite(inviteId, senderId) {
      return rpc('social_invite_respond', { p_invite_id: inviteId, p_accept: false }).then(result => { signal(senderId); return result; });
    },
  };

  const ChatService = {
    prepare() { return Promise.resolve(); },
    encryptionState() { return Promise.resolve({ encrypted: false }); },
    async getConversation(userId, beforeId) {
      const messages = await rpc('social_messages_get', {
        p_friend_user_id: userId,
        p_before_id: beforeId || null,
      });
      return (messages || []).map(message => ({
        ...message,
        text: message.text == null
          ? 'Ältere Nachricht ist nicht mehr verfügbar.'
          : String(message.text),
        encrypted: false,
      }));
    },
    async sendMessage(userId, text) {
      const result = await rpc('social_message_send', { p_receiver_id: userId, p_text: text });
      signal(userId);
      return result;
    },
    markRead(userId) { return rpc('social_messages_mark_read', { p_friend_user_id: userId }).then(result => { signal(userId); return result; }); },
    /** Nachrichten + „tippt gerade“ des Freundes; meldet zugleich den eigenen Tippstatus (true/false/null = unverändert). */
    async poll(userId, typing) {
      if (!pollMissing) {
        try {
          const r = await rpc('social_chat_poll', { p_friend_user_id: userId, p_typing: typing == null ? null : !!typing });
          return { messages: (r && r.messages || []).map(normalizeMessage), peerTyping: !!(r && r.peer_typing) };
        } catch (error) {
          if (!/social_chat_poll|function .* does not exist|PGRST202/i.test(error.message)) throw error;
          pollMissing = true;                       // Server noch ohne 87_chat_typing.sql: wie bisher, nur ohne Tippanzeige
        }
      }
      return { messages: await this.getConversation(userId, null), peerTyping: false };
    },
  };
  let pollMissing = false;
  function normalizeMessage(message) {
    return { ...message, text: message.text == null ? 'Ältere Nachricht ist nicht mehr verfügbar.' : String(message.text), encrypted: false };
  }

  const NotificationService = {
    getNotifications(limit) { return rpc('social_notifications_get', { p_limit: limit || 50 }); },
    markRead(id) { return rpc('social_notifications_mark_read', { p_notification_id: id || null }); },
  };

  const RewardService = {
    async getPending() {
      try { return await rpc('account_pending_rewards'); }
      catch (error) {
        if (/could not find the function|schema cache/i.test(error.message || '')) return [];
        throw error;
      }
    },
    reveal(id, loginCode) {
      const code = String(loginCode || '').trim();
      if (!code) throw new Error('Bitte gib deinen Login-Code ein.');
      return rpc('account_reveal_reward', { p_reward_id: id, p_code: code });
    },
    confirm(id) { return rpc('account_confirm_reward', { p_reward_id: id }); },
  };

  const LobbyJoinService = {
    canJoin(friend) {
      const p = friend && friend.presence || {};
      return friend && friend.relationship === 'accepted' && !!p.join_url
        && p.join_permission === 'FRIENDS' && ['IN_LOBBY', 'IN_GAME'].includes(p.status)
        && !(p.status === 'IN_GAME' && p.late_join === false)
        && !(Number.isFinite(+p.lobby_capacity) && Number.isFinite(+p.lobby_size) && +p.lobby_size >= +p.lobby_capacity);
    },
    joinFriend(userId) { return rpc('social_join_friend', { p_friend_user_id: userId }); },
  };

  const RejoinService = {
    getActiveSession() { return rpc('social_active_session_get'); },
    leaveSession() { return rpc('social_active_session_leave'); },
    finishSession() { return rpc('social_active_session_finish'); },
    rejoinSession(session) { if (session && session.join_url) location.href = safeJoinUrl(session.join_url); },
  };

  function numberOrNull(value) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : null;
  }

  function safeJoinUrl(value) {
    try {
      const url = new URL(value, location.origin);
      if (url.origin !== location.origin) throw new Error('invalid origin');
      return url.pathname + url.search + url.hash;
    } catch (_) { throw new Error('Ungültiger Beitrittslink.'); }
  }

  function setGameContext(context) {
    const previousJoinUrl = gameContext && gameContext.joinUrl;
    gameContext = context ? {
      gameId: String(context.gameId || detectGameId() || '').slice(0, 40),
      lobbyId: context.lobbyId == null ? null : String(context.lobbyId),
      matchId: context.matchId == null ? null : String(context.matchId),
      joinUrl: context.joinUrl ? safeJoinUrl(context.joinUrl) : null,
      joinPermission: context.joinPermission || (state.profile && state.profile.settings && state.profile.settings.default_join_permission) || 'INVITE_ONLY',
      lateJoin: context.lateJoin !== false,
      capacity: context.capacity,
      size: context.size,
      playerSlot: context.playerSlot || null,
      status: context.status || 'IN_LOBBY',
    } : null;
    if (lobbyInviteDialog && (!gameContext || previousJoinUrl !== gameContext.joinUrl || gameContext.status !== 'IN_LOBBY' && gameContext.lateJoin === false)) closeLobbyInvite();
    if (gameContext && gameContext.joinUrl) clearDismissedSession(gameContext.joinUrl);
    PresenceService.heartbeat().catch(() => {});
    renderUI();
    renderLobbyInvitePill();
    emit('context', gameContext);
    return Promise.resolve(gameContext);
  }

  function clearGameContext(options) {
    closeLobbyInvite();
    const leavingContext = gameContext;
    if (leavingContext && leavingContext.joinUrl) rememberDismissedSession(leavingContext.joinUrl);
    gameContext = null;
    renderLobbyInvitePill();
    renderUI();
    const finished = !!(options && options.finished);
    const call = () => (finished ? RejoinService.finishSession() : RejoinService.leaveSession());
    // Schlägt der Aufruf fehl (z. B. Serverlast), einmal später wiederholen – sonst bleibt die Sitzung „laufend“
    const done = Promise.resolve().then(call).catch(() => new Promise(resolve => window.setTimeout(resolve, 4000)).then(call));
    return Promise.resolve(done).catch(() => {}).then(() => PresenceService.heartbeat()).catch(() => {});
  }

  function detectGameId() {
    const match = location.pathname.match(/\/games\/([^/]+)/);
    return match ? match[1].toLowerCase() : null;
  }

  function renderLobbyInvitePill() {
    document.querySelectorAll('.soc-lobby-invite').forEach(button => button.remove());
    document.querySelectorAll('.soc-player-heading').forEach(heading => heading.classList.remove('soc-player-heading'));
    if (!gameContext || !gameContext.joinUrl) return;

    const playerLists = {
      memory: 'waitingPlayers',
      uno: 'lobbyPlayers',
      spioniro: 'onlinePlayers',
      turborush: 'onlinePlayerList',
      chess: 'waitPlayers',
      connect4: 'lobbyPlayers',
      minigolf: 'lobbyPlayers',
    };
    const list = document.getElementById(playerLists[gameContext.gameId]);
    const card = list && list.closest('.card, .lobby-card, .panel');
    if (!card) return;
    const heading = card.querySelector('.card-title, .lobby-label, .settings-label, .panel-title');
    if (!heading) return;

    heading.classList.add('soc-player-heading');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'soc-lobby-invite';
    button.title = 'Freunde einladen oder Lobby teilen';
    button.setAttribute('aria-label', 'Freunde einladen oder Lobby teilen');
    button.innerHTML = '<span aria-hidden="true">＋</span> Einladen';
    button.addEventListener('click', event => {
      event.stopPropagation();
      openLobbyInvite(button);
    });
    heading.appendChild(button);
  }

  function closeLobbyInvite() {
    if (!lobbyInviteDialog) return;
    const focusTarget = lobbyInviteDialog._returnFocus;
    lobbyInviteDialog.remove();
    lobbyInviteDialog = null;
    document.removeEventListener('keydown', lobbyInviteKeyListener, true);
    lobbyInviteKeyListener = null;
    if (focusTarget?.isConnected) focusTarget.focus();
  }

  function lobbyShareUrl(context) {
    const origin = ['localhost', '127.0.0.1'].includes(location.hostname) ? 'https://spioniro.de' : location.origin;
    return origin + safeJoinUrl(context.joinUrl);
  }

  function loadQrCode() {
    if (window.QRCode) return Promise.resolve(window.QRCode);
    if (!qrCodeLoader) qrCodeLoader = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js';
      script.onload = () => window.QRCode ? resolve(window.QRCode) : reject(new Error('QR-Code nicht verfügbar'));
      script.onerror = () => reject(new Error('QR-Code nicht verfügbar'));
      document.head.appendChild(script);
    }).catch(error => { qrCodeLoader = null; throw error; });
    return qrCodeLoader;
  }

  function lobbyInviteFriendHtml(friend, context) {
    const presence = friend.presence || {};
    const alreadyHere = presence.game_id === context.gameId && String(presence.lobby_id || '') === String(context.lobbyId || '');
    return `<div class="soc-invite-friend"><span class="soc-avatar" aria-hidden="true" data-frame-id="${attr(friend.user_id)}">${socialAvatarHtml(friend)}<i class="soc-status ${statusClass(presence.status)}"></i></span><span class="soc-invite-friend-name">${identityName(friend)}</span><button type="button" data-invite-user="${attr(friend.user_id)}"${alreadyHere ? ' disabled' : ''}>${alreadyHere ? 'Im Raum' : 'Einladen'}</button></div>`;
  }

  function openLobbyInvite(returnFocus) {
    if (!gameContext?.joinUrl) return;
    closeLobbyInvite();
    const context = { ...gameContext }, url = lobbyShareUrl(context);
    const dialog = document.createElement('section');
    dialog.className = 'soc-lobby-share-backdrop';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', 'Zur Lobby einladen');
    dialog._returnFocus = returnFocus || document.activeElement;
    dialog.innerHTML = `<div class="soc-lobby-share-card"><div class="soc-lobby-share-head"><h2>Einladen</h2><div><button type="button" data-share-toggle>Teilen</button><button type="button" data-share-close aria-label="Einladungen schließen">×</button></div></div><div data-friend-view><section class="soc-lobby-share-group"><h3>Online</h3><div data-friends-online><p>Freunde werden geladen…</p></div></section><section class="soc-lobby-share-group"><h3>Offline</h3><div data-friends-offline></div></section></div><div data-share-view hidden><p>QR-Code scannen oder Lobby-Link teilen.</p><div class="soc-lobby-share-qr" data-share-qr aria-label="QR-Code zum Beitreten"></div><div class="soc-lobby-share-link"><input data-share-link readonly aria-label="Einladungslink"/><button type="button" data-native-share aria-label="Einladungslink teilen"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V3m0 0L7 8m5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg></button></div><button type="button" data-copy-link>Link kopieren</button></div><p class="soc-lobby-share-status" role="status"></p></div>`;
    document.body.appendChild(dialog);
    lobbyInviteDialog = dialog;
    const status = (message, error = false) => { const node = dialog.querySelector('.soc-lobby-share-status'); node.textContent = message; node.classList.toggle('error', error); };
    const shareView = dialog.querySelector('[data-share-view]'), friendView = dialog.querySelector('[data-friend-view]');
    const showShare = async () => {
      const sharing = shareView.hidden;
      shareView.hidden = !sharing;
      friendView.hidden = sharing;
      dialog.querySelector('[data-share-toggle]').textContent = sharing ? 'Freunde' : 'Teilen';
      status('');
      if (!sharing) return;
      const qrTarget = dialog.querySelector('[data-share-qr]');
      qrTarget.textContent = 'QR-Code wird geladen…';
      try {
        const QRCode = await loadQrCode();
        if (lobbyInviteDialog !== dialog || shareView.hidden) return;
        qrTarget.replaceChildren();
        new QRCode(qrTarget, { text: url, width: 196, height: 196, colorDark: '#0a0a0f', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M });
      } catch (_) { if (lobbyInviteDialog === dialog) qrTarget.textContent = 'QR-Code nicht verfügbar. Nutze den Link darunter.'; }
    };
    const copyLink = async () => {
      try { await navigator.clipboard.writeText(url); status('Link kopiert.'); }
      catch (_) { dialog.querySelector('[data-share-link]').select(); status('Link markieren und kopieren.', true); }
    };
    dialog.querySelector('[data-share-link]').value = url;
    dialog.querySelector('[data-share-link]').addEventListener('click', event => event.target.select());
    dialog.querySelector('[data-share-toggle]').addEventListener('click', showShare);
    dialog.querySelector('[data-share-close]').addEventListener('click', closeLobbyInvite);
    dialog.querySelector('[data-copy-link]').addEventListener('click', copyLink);
    dialog.querySelector('[data-native-share]').addEventListener('click', async () => {
      if (!navigator.share) return copyLink();
      try { await navigator.share({ title: `${GAMES[context.gameId]?.name || 'Spioniro'}-Lobby`, text: 'Spiel mit mir!', url }); }
      catch (error) { if (error.name !== 'AbortError') status('Teilen nicht möglich. Nutze den Link.', true); }
    });
    dialog.addEventListener('click', async event => {
      if (event.target === dialog) return closeLobbyInvite();
      const button = event.target.closest('[data-invite-user]');
      if (!button || !dialog.contains(button)) return;
      button.disabled = true;
      try { await InviteService.sendInvite(button.dataset.inviteUser, context); button.textContent = 'Gesendet'; status('Einladung gesendet.'); }
      catch (error) { button.disabled = false; status(error.message || 'Einladung konnte nicht gesendet werden.', true); }
    });
    lobbyInviteKeyListener = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); closeLobbyInvite(); } };
    document.addEventListener('keydown', lobbyInviteKeyListener, true);
    dialog.querySelector('[data-share-close]').focus();
    if (!loggedIn()) {
      dialog.querySelector('[data-friends-online]').innerHTML = '<p>Melde dich an, um Freunde einzuladen.</p>';
      dialog.querySelector('[data-friends-offline]').innerHTML = '<p>Den Lobby-Link kannst du trotzdem teilen.</p>';
      return;
    }
    FriendService.getFriends().then(data => {
      if (lobbyInviteDialog !== dialog) return;
      const friends = (Array.isArray(data) ? data : []).filter(friend => friend.relationship === 'accepted');
      const onlineFriends = friends.filter(friend => statusOf(friend) !== 'OFFLINE');
      const offlineFriends = friends.filter(friend => statusOf(friend) === 'OFFLINE');
      dialog.querySelector('[data-friends-online]').innerHTML = onlineFriends.length ? onlineFriends.map(friend => lobbyInviteFriendHtml(friend, context)).join('') : '<p>Gerade ist niemand online.</p>';
      dialog.querySelector('[data-friends-offline]').innerHTML = offlineFriends.length ? offlineFriends.map(friend => lobbyInviteFriendHtml(friend, context)).join('') : '<p>Keine weiteren Freunde.</p>';
    }).catch(error => {
      if (lobbyInviteDialog !== dialog) return;
      dialog.querySelector('[data-friends-online]').innerHTML = '<p>Freunde konnten nicht geladen werden.</p>';
      status(error.message || 'Freunde konnten nicht geladen werden.', true);
    });
  }

  function buildJoinUrl(gameId, lobbyCode) {
    const game = GAMES[gameId];
    if (!game || !lobbyCode) return null;
    return game.url + '?join=' + encodeURIComponent(lobbyCode);
  }

  async function refresh(options) {
    if (!loggedIn()) return state;
    if (refreshPromise) return refreshPromise;
    refreshPromise = Promise.all([
      FriendService.getFriends(),
      InviteService.getInvites(),
      NotificationService.getNotifications(50),
      RewardService.getPending(),
      ProfileService.getProfile(),
    ]).then(([friends, invites, notifications, rewards, profile]) => {
      state = {
        friends: friends || [], invites: invites || [],
        notifications: (notifications || []).filter(note => note.type !== 'game_invite'),
        rewards: rewards || [], profile: profile || null,
      };
      const snap = account() && account().getSnapshot ? account().getSnapshot() : null;
      if (snap && profile) {
        snap.avatar = profile.avatar || snap.avatar;
        snap.avatar_id = profile.avatar_id;
        snap.badges = profile.badges || snap.badges;
      }
      renderUI();
      popupNewInvites();   // Einladungen immer anzeigen – auch wenn der Abruf im Hintergrund lief oder das Realtime-Signal verpasst wurde
      toastNewEvents();    // Popups nur für wirklich neue Ereignisse (Wasserlinie je Konto), nie für Altbestand
      emit('update', state);
      document.dispatchEvent(new CustomEvent('spioniro:social-update'));
      return state;
    }).finally(() => { refreshPromise = null; });
    return refreshPromise;
  }

  // Einladungs-Popups: je Einladung nur einmal pro Gerät – auch über Seitenwechsel/Neuladen (jede Spielseite lädt social.js neu). Offene
  // Einladungen bleiben im Panel und am Zähler sichtbar. In einem versteckten Tab wird nichts „verbraucht“.
  const INVITES_SHOWN_KEY = 'sp-soc-invites-shown';
  function readShownInvites() { try { const v = JSON.parse(localStorage.getItem(INVITES_SHOWN_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; } }
  function rememberShownInvite(id) {
    try {
      const all = readShownInvites(), cutoff = Date.now() - 24 * 3600 * 1000;
      all[id] = Date.now();
      const keep = Object.entries(all).filter(([, at]) => at > cutoff).sort((a, b) => b[1] - a[1]).slice(0, 100);
      localStorage.setItem(INVITES_SHOWN_KEY, JSON.stringify(Object.fromEntries(keep)));
    } catch (_) {}
  }
  function popupNewInvites() {
    const current = new Set((state.invites || []).map(i => String(i.invite_id)));
    shownInvites.forEach(id => { if (!current.has(id)) shownInvites.delete(id); });   // erledigte Einladungen vergessen
    // Erledigte/abgelaufene Einladungen auch aus dem Geräte-Speicher entfernen (eine erneute Einladung bekommt ohnehin eine neue ID)
    const persisted = readShownInvites();
    const stale = Object.keys(persisted).filter(id => !current.has(id));
    if (stale.length) { stale.forEach(id => delete persisted[id]); try { localStorage.setItem(INVITES_SHOWN_KEY, JSON.stringify(persisted)); } catch (_) {} }
    if (!ui || notificationsMuted || document.hidden) return;
    (state.invites || []).forEach(invite => {
      const id = String(invite.invite_id);
      if (shownInvites.has(id) || persisted[id]) return;
      shownInvites.add(id);
      rememberShownInvite(id);
      showInvitePopup(invite);
    });
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pollInvites(); });

  // Bildschirmtastatur (Touch): Beim Tippen in Suche/Chat/Login-Code verkleinert Safari nur den sichtbaren Bereich (visualViewport) und
  // schiebt die Seite. Solange ein Feld im Social-Bereich Fokus hat, füllen Panel/Chat genau diesen sichtbaren Bereich – so liegt das
  // Feld über der Tastatur und die Oberfläche verrutscht nicht (CSS: html.soc-kb in social.css).
  (function watchSocialKeyboard() {
    const vv = window.visualViewport, root = document.documentElement;
    if (!vv || !window.matchMedia) return;
    const coarse = window.matchMedia('(pointer:coarse)');
    const phone = window.matchMedia('(max-width:600px), (max-height:500px)');   // nur Handys – iPad/Desktop bleiben unverändert
    const inSocialField = () => {
      const el = document.activeElement;
      return !!(el && /^(INPUT|TEXTAREA)$/.test(el.tagName) && el.closest('.soc-panel,.soc-chat') && !el.readOnly);
    };
    let timer = 0;
    const apply = () => {
      if (!coarse.matches || !phone.matches || !inSocialField()) {
        window.clearInterval(timer); timer = 0;
        if (root.classList.contains('soc-kb')) { root.classList.remove('soc-kb'); root.style.removeProperty('--soc-vh'); root.style.removeProperty('--soc-vt'); }
        return;
      }
      root.classList.add('soc-kb');
      root.style.setProperty('--soc-vh', Math.round(vv.height) + 'px');
      root.style.setProperty('--soc-vt', Math.round(vv.offsetTop) + 'px');
      if (!timer) timer = window.setInterval(apply, 250);   // fängt verpasste Resize-Ereignisse ab
    };
    vv.addEventListener('resize', apply); vv.addEventListener('scroll', apply);
    document.addEventListener('focusin', () => { apply(); window.setTimeout(apply, 150); });
    document.addEventListener('focusout', () => window.setTimeout(apply, 80));
  })();
  async function pollInvites() {
    if (document.hidden || !loggedIn() || !ui) return;
    try {
      const invites = await InviteService.getInvites();
      const key = list => (list || []).map(i => i.invite_id).join();
      if (key(invites) !== key(state.invites)) { state = { ...state, invites: invites || [] }; renderUI(); }
      popupNewInvites();
    } catch (_) {}
  }

  function unreadCount(source) {
    const s = source || state;
    return (s.invites || []).length + (s.notifications || []).filter(n => !n.read_at).length
      + (s.rewards || []).length
      + (s.friends || []).filter(f => f.relationship === 'pending' && f.direction === 'incoming').length;
  }

  function signal(targetUserId) {
    if (!socialChannel) return;
    try {
      socialChannel.send({ type: 'broadcast', event: 'refresh', payload: { target: targetUserId || null } });
    } catch (_) {}
  }

  function connectRealtime(userId) {
    const c = getClient();
    if (!c || socialChannel) return;
    socialChannel = c.channel('spioniro-social', {
      config: { presence: { key: userId + ':' + sessionId }, broadcast: { self: false } },
    });
    socialChannel
      .on('broadcast', { event: 'refresh' }, ({ payload }) => {
        if (!payload || !payload.target || payload.target === userId) {
          refresh().catch(() => {});
          refreshOpenChat();
        }
      })
      .on('presence', { event: 'sync' }, () => {
        window.clearTimeout(connectRealtime._syncTimer);
        connectRealtime._syncTimer = window.setTimeout(() => refresh({ silent: true }).catch(() => {}), 500);
      })
      .subscribe(status => {
        if (status === 'SUBSCRIBED') trackRealtime(gameContext && gameContext.status || 'ONLINE');
      });
  }

  function trackRealtime(status) {
    if (!socialChannel || !loggedIn()) return;
    try {
      socialChannel.track({
        user_id: account().getUserId(), session_id: sessionId,
        status: status || 'ONLINE', game_id: gameContext && gameContext.gameId || null,
        at: new Date().toISOString(),
      });
    } catch (_) {}
  }

  async function start() {
    if (!loggedIn()) { renderUI(); return; }
    const userId = account().getUserId();
    if (startedFor === userId) return;
    stop(false);
    startedFor = userId;
    connectRealtime(userId);
    await ChatService.prepare();
    await PresenceService.heartbeat().catch(() => {});
    await refresh({ silent: true }).catch(error => toast(error.message, 'error'));
    heartbeatTimer = window.setInterval(() => PresenceService.heartbeat().catch(() => {}), HEARTBEAT_MS);
    refreshTimer = window.setInterval(() => { if (!document.hidden) refresh({ silent: true }).catch(() => {}); }, REFRESH_MS);
    inviteTimer = window.setInterval(pollInvites, INVITE_POLL_MS);
    window.setTimeout(checkRejoin, 1400);
  }

  function stop(sendStop) {
    window.clearInterval(heartbeatTimer); heartbeatTimer = 0;
    window.clearInterval(refreshTimer); refreshTimer = 0;
    window.clearInterval(inviteTimer); inviteTimer = 0;
    stopChatRefresh();
    if (sendStop !== false) PresenceService.stop().catch(() => {});
    if (client && socialChannel) { try { client.removeChannel(socialChannel); } catch (_) {} }
    socialChannel = null;
    startedFor = null;
    e2eeIdentityPromise = null;
    e2eeIdentityAccount = null;
    state = { friends: [], invites: [], notifications: [], rewards: [], profile: null };
    knownRewardIds = null;
    renderUI();
  }

  async function checkRejoin() {
    if (!loggedIn() || gameContext || document.querySelector('.soc-rejoin')) return;
    try {
      const session = await RejoinService.getActiveSession();
      if (!session || !session.join_url || session.status === 'LEFT' || session.status === 'FINISHED') return;
      if (isDismissedSession(session.join_url)) {
        await RejoinService.leaveSession().catch(() => {});
        return;
      }
      const current = location.pathname.replace(/\/+$/, '/');
      const target = new URL(session.join_url, location.origin).pathname.replace(/\/+$/, '/');
      if (current === target) return;
      showRejoin(session);
    } catch (_) {}
  }

  const DISMISSED_SESSION_KEY = 'spioniroDismissedSession';
  function rememberDismissedSession(joinUrl) {
    try { localStorage.setItem(DISMISSED_SESSION_KEY, JSON.stringify({ joinUrl: safeJoinUrl(joinUrl), at: Date.now() })); } catch (_) {}
  }
  function clearDismissedSession(joinUrl) {
    try {
      const saved = JSON.parse(localStorage.getItem(DISMISSED_SESSION_KEY) || 'null');
      if (saved && saved.joinUrl === safeJoinUrl(joinUrl)) localStorage.removeItem(DISMISSED_SESSION_KEY);
    } catch (_) {}
  }
  function isDismissedSession(joinUrl) {
    try {
      const saved = JSON.parse(localStorage.getItem(DISMISSED_SESSION_KEY) || 'null');
      if (!saved || Date.now() - Number(saved.at || 0) > 86400000) return false;
      return saved.joinUrl === safeJoinUrl(joinUrl);
    } catch (_) { return false; }
  }

  function initUI() {
    if (ui || !document.body) return;
    const root = document.createElement('div');
    root.id = 'spioniroSocialRoot';
    root.innerHTML = `
      <button class="soc-launch" type="button" title="Freunde" aria-label="Freunde" aria-expanded="false">
        <span class="soc-launch-avatar">👥</span>
        <span class="soc-launch-copy"><strong class="soc-online-label">0 online</strong></span>
        <span class="soc-count" hidden>0</span>
      </button>
      <div class="soc-scrim" hidden></div>
      <aside class="soc-panel" aria-label="Freunde" aria-hidden="true">
        <header class="soc-head">
          <button class="soc-icon soc-close" type="button" title="Schließen" aria-label="Schließen">&times;</button>
          <button class="soc-my-profile" type="button" title="Mein Profil"></button>
          <div class="soc-title"><strong>Freunde</strong><span class="soc-subtitle"></span></div>
          <button class="soc-icon soc-mute" type="button" title="Benachrichtigungen stummschalten" aria-label="Benachrichtigungen stummschalten" aria-pressed="false">🔔</button>
          <button class="soc-icon soc-refresh" type="button" title="Aktualisieren" aria-label="Aktualisieren">↻</button>
        </header>
        <button class="soc-reward-alert" type="button" data-soc-action="open-rewards" hidden>🎁 Du hast eine Belohnung</button>
        <nav class="soc-tabs" aria-label="Social-Bereiche">
          <button type="button" data-soc-tab="friends" class="on">Freunde</button>
          <button type="button" data-soc-tab="news">Neu</button>
        </nav>
        <div class="soc-body"></div>
        <section class="soc-activity" aria-label="Online-Aktivität" hidden>
          <header>
            <strong>Online-Aktivität</strong>
            <div class="soc-act-seg" role="group" aria-label="Zeitraum"><button type="button" data-act-range="day" class="on" aria-pressed="true">24 Std</button><button type="button" data-act-range="week" aria-pressed="false">Ø Woche</button></div>
          </header>
          <p class="soc-act-read" aria-live="polite"></p>
          <div class="soc-act-chart" data-act-chart></div>
          <p class="soc-act-note"></p>
        </section>
      </aside>
      <section class="soc-chat" aria-label="Quick Chat" hidden></section>
      <div class="soc-toasts" aria-live="polite"></div>`;
    document.body.appendChild(root);
    ui = {
      root,
      launch: root.querySelector('.soc-launch'),
      count: root.querySelector('.soc-count'),
      panel: root.querySelector('.soc-panel'),
      body: root.querySelector('.soc-body'),
      tab: 'friends', profileId: null, chatUser: null, searchQuery: '', searchResults: null, rewardReveal: null,
    };

    bindActivity();
    ui.launch.addEventListener('click', openPanel);
    root.querySelector('.soc-close').addEventListener('click', closePanel);
    root.querySelector('.soc-scrim').addEventListener('click', closePanel);
    root.querySelector('.soc-refresh').addEventListener('click', async () => {
      try {
        await refresh();
        if (ui.profileId) await renderProfile(ui.profileId, { preserve: true });
      } catch (e) { toast(e.message, 'error'); }
    });
    root.querySelector('.soc-mute').addEventListener('click', () => setNotificationsMuted(!notificationsMuted));
    root.querySelector('.soc-my-profile').addEventListener('click', () => openProfile(account() && account().getUserId()));
    root.querySelectorAll('[data-soc-tab]').forEach(button => button.addEventListener('click', () => {
      ui.tab = button.dataset.socTab; ui.profileId = null;
      ui.rewardReveal = null;
      root.querySelectorAll('[data-soc-tab]').forEach(b => b.classList.toggle('on', b === button));
      playPanelIntro();
      renderUI();
    }));
    root.addEventListener('click', handleClick);
    root.addEventListener('input', handleInput);
    root.addEventListener('submit', handleSubmit);
    dockLauncher();
    renderMuteButton();
    renderUI();
  }

  function renderMuteButton() {
    if (!ui) return;
    const button = ui.root.querySelector('.soc-mute');
    if (!button) return;
    button.textContent = notificationsMuted ? '🔕' : '🔔';
    button.setAttribute('aria-pressed', notificationsMuted ? 'true' : 'false');
    button.setAttribute('aria-label', notificationsMuted ? 'Benachrichtigungen einschalten' : 'Benachrichtigungen stummschalten');
    button.title = notificationsMuted ? 'Benachrichtigungen einschalten' : 'Benachrichtigungen stummschalten';
  }

  function dockLauncher() {
    if (!ui || !ui.launch) return;
    const launch = ui.launch;
    const hubSettings = document.getElementById('hubSettingsBtn');
    if (hubSettings) {
      launch.classList.add('soc-hub-docked');
      document.body.appendChild(launch);
      const dev = document.getElementById('hubDevBtn');
      if (dev) {
        const positionDevButton = () => {
          dev.style.right = matchMedia('(max-width:760px)').matches
            ? 'calc(var(--sa-right) + 118px)'
            : 'calc(var(--sa-right) + 206px)';
        };
        positionDevButton();
        matchMedia('(max-width:760px)').addEventListener('change', positionDevButton);
      }
      return;
    }

    // Einheitlicher Seitenrahmen (page-chrome.js): Freunde immer links neben den Einstellungen oben rechts.
    const chromeRight = document.getElementById('spChromeR');
    if (chromeRight) {
      launch.classList.add('soc-docked', 'sp-chrome-item');
      chromeRight.insertBefore(launch, chromeRight.firstChild);
      return;
    }
    const settings = document.getElementById('btnSettings')
      || document.getElementById('settingsBtn')
      || document.querySelector('[aria-label="Einstellungen"], [title="Einstellungen"]');
    if (settings && settings.parentElement && settings.parentElement !== document.body) {
      launch.classList.add('soc-docked');
      settings.parentElement.insertBefore(launch, settings);
      return;
    }

    const toolbar = document.querySelector('.topbar-actions, .topbar-right, .casino-topbar-actions, .topbar');
    if (toolbar) {
      launch.classList.add('soc-docked');
      toolbar.appendChild(launch);
      return;
    }
    launch.hidden = true;
  }

  function playPanelIntro() {
    if (!ui) return;
    ui.panel.classList.add('soc-anim');
    clearTimeout(ui.animTimer);
    ui.animTimer = setTimeout(() => ui && ui.panel.classList.remove('soc-anim'), 750);
  }

  /* ---------- Online-Aktivität: Balkendiagramm nach Uhrzeit (echte, aggregierte Werte vom Server) ---------- */
  const ACT = { data: null, range: 'day', at: 0, loading: false, timer: 0 };
  const berlinHour = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Berlin' });   // nur die Zahl (de-DE ergäbe „14 Uhr“)
  const berlinDay = new Intl.DateTimeFormat('de-DE', { weekday: 'short', timeZone: 'Europe/Berlin' });
  const berlinDate = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Berlin' });
  const hourOf = sec => parseInt(berlinHour.format(new Date(sec * 1000)), 10) % 24;
  /* Nur für angemeldete Spieler (das Freunde-Panel ist nur dann nutzbar); es werden ausschließlich Summen geladen, keine Namen */
  function activityAllowed() { return loggedIn(); }
  async function loadActivity(force) {
    if (!ui || ACT.loading || !activityAllowed()) return;
    if (!force && ACT.data && Date.now() - ACT.at < 60000) return;
    const c = getClient(); if (!c) return;
    ACT.loading = true;
    try {
      const { data, error } = await c.rpc('online_activity_overview');
      if (!error && data && Array.isArray(data.hours)) { ACT.data = data; ACT.at = Date.now(); }
    } catch (_) { /* Diagramm bleibt auf dem letzten Stand */ }
    ACT.loading = false;
    renderActivity();
  }
  /* Balkenwerte: 24 Std = die letzten 24 Stunden (älter als die Erfassung = keine Daten); Woche = Mittel der Tagesspitzen je Uhrzeit */
  function activityBars() {
    const d = ACT.data; if (!d) return null;
    const map = new Map(d.hours.map(h => [h.t, h.n]));
    const nowH = Math.floor(d.now / 3600) * 3600, first = d.first_hour;
    if (ACT.range === 'day') {
      const out = [];
      for (let i = 23; i >= 0; i--) {
        const t = nowH - i * 3600, has = first != null && t >= first && map.has(t);
        out.push({ t, hour: hourOf(t), n: has ? map.get(t) : null, now: i === 0, label: `${berlinDay.format(new Date(t * 1000))} ${String(hourOf(t)).padStart(2, '0')}–${String((hourOf(t) + 1) % 24).padStart(2, '0')} Uhr` });
      }
      return out;
    }
    const sum = Array(24).fill(0), cnt = Array(24).fill(0);
    for (const h of d.hours) { const hr = hourOf(h.t); sum[hr] += h.n; cnt[hr]++; }
    return sum.map((v, hr) => ({ hour: hr, n: cnt[hr] ? v / cnt[hr] : null, days: cnt[hr], now: hr === hourOf(nowH), label: `${String(hr).padStart(2, '0')}–${String((hr + 1) % 24).padStart(2, '0')} Uhr` }));
  }
  function renderActivity() {
    if (!ui) return;
    const box = ui.root.querySelector('.soc-activity'); if (!box) return;
    const ok = activityAllowed();
    box.hidden = !ok || !ACT.data;
    if (box.hidden) return;
    const bars = activityBars(), chart = box.querySelector('[data-act-chart]');
    const vals = bars.map(b => b.n).filter(v => v != null);
    const max = Math.max(3, Math.ceil(Math.max(0, ...vals)));
    const hasAny = vals.length > 0 && Math.max(...vals) > 0;
    const showLbl = i => ACT.range === 'day' ? (bars[i].hour % 6 === 0) : (i % 6 === 0);
    chart.innerHTML = `<div class="soc-act-y"><span>${max}</span><span>${Math.round(max / 2)}</span><span>0</span></div><div class="soc-act-bars" role="list">${bars.map((b, i) => {
      const h = b.n == null ? 0 : Math.max(b.n > 0 ? 4 : 0, Math.round(b.n / max * 100));
      const val = b.n == null ? 'noch keine Daten' : ACT.range === 'week' ? `Ø ${(Math.round(b.n * 10) / 10).toLocaleString('de-DE')} gleichzeitig (Spitze, ${b.days} Tage)` : `${b.n} gleichzeitig (Spitze)`;
      return `<button type="button" class="soc-act-bar${b.now ? ' now' : ''}${b.n == null ? ' none' : ''}" role="listitem" data-act-i="${i}" aria-label="${attr(b.label + ': ' + val)}"><i style="height:${h}%"></i><span>${showLbl(i) ? String(b.hour).padStart(2, '0') : ''}</span></button>`;
    }).join('')}</div>`;
    const d = ACT.data;
    const since = d.first_hour ? berlinDate.format(new Date(d.first_hour * 1000)) : null;
    box.querySelector('.soc-act-note').textContent = !hasAny && !vals.length ? 'Noch keine Aktivität erfasst.'
      : `Angemeldete Spieler, gleichzeitig aktiv (Spitze je Stunde), Uhrzeit Berlin${since ? ' · erfasst seit ' + since : ''}`;
    ui.actBars = bars;
    const cur = bars.find(b => b.now);
    setActivityReadout(cur, true);
    for (const b of box.querySelectorAll('[data-act-range]')) { const on = b.dataset.actRange === ACT.range; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); }
  }
  function setActivityReadout(b, isNow) {
    const el = ui && ui.root.querySelector('.soc-act-read'); if (!el || !b) return;
    const d = ACT.data;
    const val = b.n == null ? 'noch keine Daten erfasst' : ACT.range === 'week' ? `Ø ${(Math.round(b.n * 10) / 10).toLocaleString('de-DE')} gleichzeitig` : `bis zu ${b.n} gleichzeitig`;
    el.innerHTML = `<b>${esc(isNow && ACT.range === 'day' ? 'Jetzt (' + b.label + ')' : b.label)}</b> · ${esc(val)}${isNow && d && d.online_now != null ? ` · gerade online: <b>${d.online_now}</b>` : ''}`;
  }
  function bindActivity() {
    const box = ui.root.querySelector('.soc-activity');
    box.addEventListener('click', e => {
      const r = e.target.closest('[data-act-range]');
      if (r) { ACT.range = r.dataset.actRange; renderActivity(); return; }
      const b = e.target.closest('[data-act-i]');
      if (b && ui.actBars) { const bar = ui.actBars[+b.dataset.actI]; for (const x of box.querySelectorAll('.soc-act-bar.sel')) x.classList.remove('sel'); b.classList.add('sel'); setActivityReadout(bar, false); }
    });
    box.addEventListener('mouseover', e => { const b = e.target.closest('[data-act-i]'); if (b && ui.actBars) setActivityReadout(ui.actBars[+b.dataset.actI], false); });
    box.addEventListener('mouseleave', () => { if (ui.actBars) setActivityReadout(ui.actBars.find(x => x.now), true); });
  }

  function openPanel() {
    if (!ui) return;
    loadActivity(false);
    clearInterval(ACT.timer); ACT.timer = setInterval(() => loadActivity(true), 120000);
    playPanelIntro();
    ui.panel.classList.add('open');
    ui.panel.setAttribute('aria-hidden', 'false');
    ui.root.querySelector('.soc-scrim').hidden = false;
    ui.launch.setAttribute('aria-expanded', 'true');
    refresh({ silent: true }).catch(() => {});
  }
  function closePanel(immediate) {
    if (!ui) return;
    ui.rewardReveal = null;
    closeChat(immediate === true);
    if (immediate === true) ui.panel.style.transition = 'none';
    clearInterval(ACT.timer);
    ui.panel.classList.remove('open');
    ui.panel.setAttribute('aria-hidden', 'true');
    ui.root.querySelector('.soc-scrim').hidden = true;
    ui.launch.setAttribute('aria-expanded', 'false');
    if (immediate === true) requestAnimationFrame(() => { if (ui) ui.panel.style.transition = ''; });
  }

  function renderUI() {
    if (!ui) return;
    const count = unreadCount(state);
    const countEl = ui.count;
    countEl.textContent = count > 99 ? '99+' : String(count);
    countEl.hidden = count === 0;
    renderLauncherStatus();
    const myAvatar = ui.root.querySelector('.soc-my-profile');
    const snap = account() && account().getSnapshot ? account().getSnapshot() : null;
    myAvatar.innerHTML = socialAvatarHtml(state.profile || snap || {});
    ui.root.querySelector('.soc-subtitle').textContent = loggedIn()
      ? acceptedFriends().length + ' Freunde' : 'Nicht angemeldet';
    const rewardAlert = ui.root.querySelector('.soc-reward-alert');
    const hasRewards = loggedIn() && (state.rewards || []).length > 0;
    rewardAlert.hidden = !hasRewards;
    rewardAlert.textContent = hasRewards
      ? `🎁 Du hast ${state.rewards.length > 1 ? `${state.rewards.length} Belohnungen` : 'eine Belohnung'}`
      : '';
    if (!hasRewards && ui.tab === 'rewards') {
      ui.tab = 'friends';
      ui.root.querySelectorAll('[data-soc-tab]').forEach(b => b.classList.toggle('on', b.dataset.socTab === 'friends'));
    }

    if (!loggedIn()) {
      ui.body.innerHTML = `<div class="soc-empty"><strong>Mit Account verfügbar</strong><p>Melde dich an, um Freunde hinzuzufügen, Einladungen zu senden und zu chatten.</p><button class="soc-primary" data-soc-action="login" type="button">Anmelden</button></div>`;
      return;
    }
    // Periodische Presence-/Freunde-Updates dürfen ein geöffnetes Profil nicht
    // alle 12 Sekunden durch Loading-State + neues Markup ersetzen.
    // Hintergrund-Updates duerfen ein aktives Suchfeld nicht ersetzen. Gerade
    // iPadOS Safari klappt sonst die Bildschirmtastatur ein und unterbricht
    // die Eingabe. Launcher und Badges oben wurden bereits aktualisiert.
    const activeElement = document.activeElement;
    if (ui.tab === 'friends' && activeElement && activeElement.closest
      && activeElement.closest('.soc-search-form')) return;
    if (ui.profileId) return;
    if (ui.tab === 'rewards' && document.activeElement && document.activeElement.closest && document.activeElement.closest('.soc-reward-login-form')) return;
    if (ui.tab === 'rewards') renderRewards();
    else if (ui.tab === 'news') renderNews();
    else renderFriends();
  }

  function acceptedFriends() { return (state.friends || []).filter(f => f.relationship === 'accepted'); }
  function onlineFriends() { return acceptedFriends().filter(f => statusOf(f) !== 'OFFLINE'); }

  function renderLauncherStatus() {
    if (!ui || !ui.launch) return;
    const online = onlineFriends();
    const label = ui.launch.querySelector('.soc-online-label');
    if (label) label.textContent = `${online.length} online`;
    ui.launch.title = online.length
      ? `Online: ${online.map(friend => friend.display_name || friend.username || 'Spieler').join(', ')}`
      : 'Keine Freunde online';
    ui.launch.setAttribute('aria-label', `Freunde, ${online.length} online`);
  }
  function incomingRequests() { return (state.friends || []).filter(f => f.relationship === 'pending' && f.direction === 'incoming'); }
  function outgoingRequests() { return (state.friends || []).filter(f => f.relationship === 'pending' && f.direction === 'outgoing'); }

  function renderFriends() {
    const friends = acceptedFriends();
    const online = friends.filter(f => statusOf(f) !== 'OFFLINE');
    const offline = friends.filter(f => statusOf(f) === 'OFFLINE');
    const incoming = incomingRequests();
    const outgoing = outgoingRequests();
    const query = ui.searchQuery || '';
    let html = `<form class="soc-search-form"><input name="query" type="search" minlength="2" maxlength="30" autocomplete="off" value="${attr(query)}" placeholder="Username suchen" aria-label="Username suchen"><button class="soc-primary" type="submit">Suchen</button></form>`;
    if (ui.searchResults !== null) {
      html += `<section class="soc-group soc-search-results"><h3>Suchergebnisse</h3>${searchResultsHtml(ui.searchResults)}</section>`;
    }
    if (incoming.length) {
      html += `<button class="soc-request-alert" type="button" data-soc-action="jump-requests"><span class="soc-request-alert-ico">📬</span><span><strong>${incoming.length === 1 ? 'Neue Freundschaftsanfrage' : incoming.length + ' neue Freundschaftsanfragen'}</strong><small>${incoming.slice(0, 3).map(r => esc(r.display_name || r.username || 'Spieler')).join(', ')}</small></span><span class="soc-request-alert-go">Ansehen ↓</span></button>`;
    }
    html += groupHtml('Online', online) + groupHtml('Offline', offline);
    if (!friends.length && !incoming.length && !outgoing.length) {
      html += '<div class="soc-empty"><strong>Noch keine Freunde</strong><p>Suche oben nach einem Username und sende eine Anfrage.</p></div>';
    }
    if (incoming.length) html += `<section class="soc-group soc-requests"><h3>Anfragen <span>${incoming.length}</span></h3>${incoming.map(r => requestHtml(r, true)).join('')}</section>`;
    if (outgoing.length) html += `<section class="soc-group"><h3>Gesendet <span>${outgoing.length}</span></h3>${outgoing.map(r => requestHtml(r, false)).join('')}</section>`;
    ui.body.innerHTML = html;
  }

  function groupHtml(label, items) {
    if (!items.length) return '';
    return `<section class="soc-group"><h3>${esc(label)} <span>${items.length}</span></h3>${items.map(friendHtml).join('')}</section>`;
  }

  function friendHtml(friend) {
    const p = friend.presence || {};
    const canJoin = LobbyJoinService.canJoin(friend);
    const canInvite = !!(gameContext && gameContext.joinUrl
      && (gameContext.status === 'IN_LOBBY' || gameContext.lateJoin !== false)
      && (p.game_id !== gameContext.gameId || String(p.lobby_id || '') !== String(gameContext.lobbyId || '')));
    const isOnline = statusOf(friend) !== 'OFFLINE';
    // Schnell-Einladen: ohne eigene Lobby erklärt der Button, wie Einladen funktioniert.
    const inviteHint = !canInvite && !canJoin && isOnline;
    return `<article class="soc-person soc-friend ${isOnline ? 'is-online' : 'is-offline'}" data-user-id="${attr(friend.user_id)}" data-status="${attr(statusClass(p.status))}">
      <button class="soc-person-main" type="button" data-soc-action="profile" data-user-id="${attr(friend.user_id)}">
        <span class="soc-avatar" data-frame-id="${attr(friend.user_id)}">${socialAvatarHtml(friend)}<i class="soc-status ${statusClass(p.status)}"></i></span>
        <span class="soc-person-copy"><strong>${identityName(friend)}</strong><small>${esc(statusLabel(p, friend.last_seen_at))}</small></span>
      </button>
      <div class="soc-actions">
        ${canJoin ? `<button class="soc-join" type="button" data-soc-action="join" data-user-id="${attr(friend.user_id)}">Beitreten</button>` : ''}
        ${canInvite ? `<button class="soc-quick-invite" type="button" data-soc-action="invite" data-user-id="${attr(friend.user_id)}">Einladen</button>` : ''}
        ${inviteHint ? `<button class="soc-quick-invite is-hint" type="button" data-soc-action="invite-hint" data-name="${attr(friend.display_name || friend.username || 'deinen Freund')}">Einladen</button>` : ''}
        <button class="soc-icon" type="button" title="Chat" aria-label="Chat" data-soc-action="chat" data-user-id="${attr(friend.user_id)}">✉</button>
      </div>
    </article>`;
  }

  function requestHtml(friend, incoming) {
    return `<article class="soc-person soc-request ${incoming ? 'is-incoming' : 'is-outgoing'}">
      <button class="soc-person-main" type="button" data-soc-action="profile" data-user-id="${attr(friend.user_id)}"><span class="soc-avatar" data-frame-id="${attr(friend.user_id)}">${socialAvatarHtml(friend)}</span><span class="soc-person-copy"><strong>${identityName(friend)}</strong><small>@${esc(friend.username)}</small></span></button>
      <div class="soc-actions">${incoming
        ? `<button type="button" data-soc-action="decline-friend" data-id="${attr(friend.friendship_id)}" data-user-id="${attr(friend.user_id)}">Ablehnen</button><button class="soc-primary" type="button" data-soc-action="accept-friend" data-id="${attr(friend.friendship_id)}" data-user-id="${attr(friend.user_id)}">Annehmen</button>`
        : `<button type="button" data-soc-action="cancel-friend" data-id="${attr(friend.friendship_id)}" data-user-id="${attr(friend.user_id)}">Zurückziehen</button>`}</div>
    </article>`;
  }

  function searchResultsHtml(results) {
    if (!results.length) return '<div class="soc-empty"><p>Niemand gefunden.</p></div>';
    return results.map(user => `<article class="soc-person"><button class="soc-person-main" type="button" data-soc-action="profile" data-user-id="${attr(user.user_id)}"><span class="soc-avatar" data-frame-id="${attr(user.user_id)}">${socialAvatarHtml(user)}</span><span class="soc-person-copy"><strong>${identityName(user)}</strong><small>@${esc(user.username)}</small></span></button><div class="soc-actions">${user.friendship_status === 'accepted' ? '<span class="soc-muted">Freund</span>' : user.friendship_status === 'pending' ? '<span class="soc-muted">Angefragt</span>' : `<button class="soc-primary" type="button" data-soc-action="add-friend" data-user-id="${attr(user.user_id)}">Hinzufügen</button>`}</div></article>`).join('');
  }

  function renderRewards() {
    const rewards = state.rewards || [];
    ui.body.innerHTML = rewards.length ? `<section class="soc-group soc-rewards"><h3>Deine Belohnungen <span>${rewards.length}</span></h3>${rewards.map(reward => {
      const firstConfirmed = Number(reward.confirmation_count || 0) >= 1;
      const revealed = ui.rewardReveal && String(ui.rewardReveal.id) === String(reward.id) ? ui.rewardReveal : null;
      const hasSecret = !!(reward.has_code || reward.has_url || reward.reward_code || reward.reward_url);
      return `<article class="soc-reward-card">
        <div class="soc-reward-icon">🎁</div>
        <div class="soc-reward-copy"><strong>${esc(reward.title)}</strong>${reward.description ? `<p>${esc(reward.description)}</p>` : ''}
          ${revealed ? `${revealed.reward_code ? `<div class="soc-reward-code"><code>${esc(revealed.reward_code)}</code><button type="button" data-soc-action="copy-reward" data-code="${attr(revealed.reward_code)}">Kopieren</button></div>` : ''}${revealed.reward_url ? `<a class="soc-reward-link" href="${attr(revealed.reward_url)}" target="_blank" rel="noopener noreferrer">Belohnung öffnen</a>` : ''}<button class="soc-reward-hide" type="button" data-soc-action="hide-reward">Code ausblenden</button>` : hasSecret ? `<form class="soc-reward-login-form" data-id="${attr(reward.id)}"><label>Login bestätigen, um den Code anzusehen</label><div><input name="loginCode" type="password" required autocomplete="current-password" aria-label="Login-Code" placeholder="Dein Login-Code"><button class="soc-primary" type="submit">Code ansehen</button></div></form>` : ''}
          <button class="soc-primary soc-reward-confirm" type="button" data-soc-action="confirm-reward" data-id="${attr(reward.id)}" data-step="${firstConfirmed ? '2' : '1'}">${firstConfirmed ? 'Ja, wirklich eingelöst (2/2)' : 'Ich habe sie eingelöst (1/2)'}</button>
          ${firstConfirmed ? '<small>Noch einmal bestätigen, dann verschwindet der Hinweis.</small>' : '<small>Zur Sicherheit ist danach eine zweite Bestätigung nötig.</small>'}
        </div>
      </article>`;
    }).join('')}</section>` : '<div class="soc-empty"><strong>Keine offene Belohnung</strong></div>';
  }

  function renderNews() {
    const invites = state.invites || [];
    const notes = state.notifications || [];
    let html = '';
    if (invites.length) html += `<section class="soc-group"><h3>Spieleinladungen <span>${invites.length}</span></h3>${invites.map(inviteHtml).join('')}</section>`;
    if (notes.length) html += `<section class="soc-group"><h3>Mitteilungen</h3>${notes.map(notificationHtml).join('')}</section>`;
    ui.body.innerHTML = html || '<div class="soc-empty"><strong>Alles gesehen</strong><p>Neue Einladungen und Nachrichten erscheinen hier.</p></div>';
  }

  function inviteHtml(invite) {
    return `<article class="soc-news-item"><span class="soc-avatar">${socialAvatarHtml(invite)}</span><div><strong>${identityName(invite)}</strong><p>lädt dich zu ${esc(gameName(invite.game_id))} ein.</p><small>${esc(relativeTime(invite.created_at))}</small></div><div class="soc-actions"><button type="button" data-soc-action="decline-invite" data-id="${attr(invite.invite_id)}" data-user-id="${attr(invite.sender_id)}">Ablehnen</button><button class="soc-primary" type="button" data-soc-action="accept-invite" data-id="${attr(invite.invite_id)}" data-user-id="${attr(invite.sender_id)}">Beitreten</button></div></article>`;
  }

  function notificationHtml(note) {
    const texts = {
      friend_request: 'hat dir eine Freundschaftsanfrage geschickt.',
      friend_accepted: 'hat deine Freundschaftsanfrage angenommen.',
      game_invite: 'hat dich zu einem Spiel eingeladen.',
      friend_joined: 'ist deiner Lobby beigetreten.',
      message: 'hat dir geschrieben.',
      system: 'Systemmeldung',
    };
    const avatar = note.actor_id ? socialAvatarHtml({ avatar: note.actor_avatar, user_id: note.actor_id }) : '🔔';
    return `<article class="soc-news-item unread" data-notification-id="${attr(note.id)}"><span class="soc-avatar">${avatar}</span><div><strong>${esc(note.actor_name || 'Spioniro')} ${badgesHtml(note.actor_badges)}</strong><p>${esc(texts[note.type] || 'Neue Mitteilung')}</p><small>${esc(relativeTime(note.created_at))}</small></div><div class="soc-actions">${note.type === 'message' && note.actor_id ? `<button class="soc-icon" type="button" title="Chat" aria-label="Chat" data-soc-action="chat" data-user-id="${attr(note.actor_id)}">✉</button>` : ''}<button class="soc-icon" type="button" title="Gelesen" aria-label="Mitteilung als gelesen entfernen" data-soc-action="dismiss-notification" data-id="${attr(note.id)}">×</button></div></article>`;
  }

  async function renderProfile(userId, options) {
    if (!(options && options.preserve)) ui.body.innerHTML = '<div class="soc-loading">Profil wird geladen...</div>';
    try {
      const profile = await ProfileService.getProfile(userId);
      if (!ui || ui.profileId !== userId) return;
      const p = profile.presence || {};
      const self = !!profile.is_self;
      const highscores = Object.entries(profile.highscores || {}).sort((a, b) => Number(b[1]) - Number(a[1])).slice(0, 6);
      ui.body.innerHTML = `<div class="soc-profile">
        <button class="soc-back" type="button" data-soc-action="profile-back">← Zurück</button>
        <div class="soc-profile-hero"><span class="soc-profile-avatar">${socialAvatarHtml(profile)}</span><div class="soc-profile-id"><h2>${esc(profile.display_name)} ${badgesHtml(profile.badges, { profile: true })}</h2><p>@${esc(profile.username)}</p><span class="soc-presence-line"><i class="soc-status ${statusClass(p.status)}"></i>${esc(statusLabel(p))}</span></div><div class="soc-profile-level" data-soc-progress hidden></div></div>
        ${self ? profileSettingsShortcutHtml() : profileActionsHtml(profile)}
        <section class="soc-stats"><h3>Highscores</h3>${highscores.length ? highscores.map(([game, score]) => `<div><span>${esc(gameName(game))}</span><strong>${esc(formatScore(score))}</strong></div>`).join('') : '<p class="soc-muted">Noch keine Highscores.</p>'}</section>
      </div>`;
      renderProfileProgress(userId, profile);
    } catch (error) {
      ui.body.innerHTML = `<div class="soc-empty"><strong>Profil nicht verfügbar</strong><p>${esc(error.message)}</p><button type="button" data-soc-action="profile-back">Zurück</button></div>`;
    }
  }

  // Level, Streak und Profilrahmen (progress.js, Server: supabase/schema/88_progression.sql) – nur im geöffneten Profil,
  // rechts neben Name und Online-Status
  function loadProgress() {
    if (window.SpioniroProgress) return Promise.resolve(window.SpioniroProgress);
    if (window.SpioniroAccountUI?.loadProgress) return window.SpioniroAccountUI.loadProgress();
    return Promise.resolve(null);
  }
  async function renderProfileProgress(userId, profile) {
    try {
      const P = await loadProgress();
      if (!P || !ui) return;
      const d = await P.profile(profile.user_id);
      if (!ui || ui.profileId !== userId) return;
      const line = ui.body.querySelector('[data-soc-progress]');
      if (line) {
        line.innerHTML = P.levelBoxHtml(d);
        line.hidden = !line.innerHTML;
        // Nur im eigenen Profil: Antippen öffnet „Level & Belohnungen“ (Battle Pass)
        if (profile.is_self && line.innerHTML && P.openPass) {
          line.classList.add('is-self');
          line.setAttribute('role', 'button'); line.tabIndex = 0;
          line.setAttribute('aria-haspopup', 'dialog'); line.title = 'Level & Belohnungen ansehen';
          const open = () => P.openPass();
          line.addEventListener('click', open);
          line.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
        }
      }
      P.applyFrame(ui.body.querySelector('.soc-profile-avatar'), d && d.frame);
    } catch (_) { /* Level ist Beiwerk – ohne bleibt das Profil wie gehabt */ }
  }

  function profileSettingsShortcutHtml() {
    return `<div class="soc-profile-actions"><button class="soc-primary" type="button" data-soc-action="open-profile-settings">Profileinstellungen öffnen</button></div>`;
  }

  function profileActionsHtml(profile) {
    const friend = (state.friends || []).find(f => f.user_id === profile.user_id);
    const canJoin = friend && LobbyJoinService.canJoin(friend);
    if (friend?.relationship === 'pending') return friend.direction === 'incoming'
      ? `<div class="soc-profile-actions"><button class="soc-primary" type="button" data-soc-action="accept-friend" data-id="${attr(friend.friendship_id)}" data-user-id="${attr(profile.user_id)}">Freundschaftsanfrage annehmen</button><button type="button" data-soc-action="decline-friend" data-id="${attr(friend.friendship_id)}" data-user-id="${attr(profile.user_id)}">Ablehnen</button></div>`
      : '<div class="soc-profile-actions"><button type="button" disabled>Freundschaftsanfrage gesendet</button></div>';
    if (profile.is_friend) return `<div class="soc-profile-actions">${canJoin ? `<button class="soc-primary" type="button" data-soc-action="join" data-user-id="${attr(profile.user_id)}">Spiel beitreten</button>` : ''}<button type="button" data-soc-action="chat" data-user-id="${attr(profile.user_id)}">Nachricht</button><button type="button" data-soc-action="remove-friend" data-user-id="${attr(profile.user_id)}">Entfernen</button></div>`;
    return `<div class="soc-profile-actions"><button class="soc-primary" type="button" data-soc-action="add-friend" data-user-id="${attr(profile.user_id)}">Freund hinzufügen</button></div>`;
  }

  function openProfile(userId) { if (!userId || !ui) return; ui.profileId = userId; renderProfile(userId); openPanel(); }

  async function openChat(userId) {
    const friend = acceptedFriends().find(f => f.user_id === userId);
    if (!friend) return toast('Chat ist nur mit Freunden möglich.', 'error');
    ui.chatUser = friend;
    const chat = ui.root.querySelector('.soc-chat');
    chat.classList.remove('closing');
    chat.hidden = false;
    chat.innerHTML = `<header><button class="soc-person-main" type="button" data-soc-action="profile" data-user-id="${attr(userId)}"><span class="soc-avatar" data-frame-id="${attr(friend.user_id)}">${socialAvatarHtml(friend)}</span><span><strong>${identityName(friend)}</strong><small>${esc(statusLabel(friend.presence, friend.last_seen_at))}</small></span></button><button class="soc-icon" type="button" data-soc-action="close-chat" aria-label="Chat schließen">&times;</button></header><div class="soc-messages"><div class="soc-loading">Nachrichten werden geladen...</div></div><div class="soc-chat-expiry">Nachrichten werden nach 24 Stunden gelöscht.</div><form class="soc-chat-form"><input name="message" maxlength="300" autocomplete="off" placeholder="Nachricht"><button class="soc-primary" type="submit" aria-label="Senden">↑</button></form>`;
    await loadChat(userId);
    startChatRefresh();
  }

  function renderChatSecurity(userId) {
    if (!ui || !ui.chatUser || ui.chatUser.user_id !== userId) return;
    const notice = ui.root.querySelector('.soc-chat-expiry');
    const input = ui.root.querySelector('.soc-chat-form input[name="message"]');
    if (!notice) return;
    notice.textContent = 'Nachrichten werden nach 24 Stunden gelöscht.';
    if (input) input.placeholder = 'Nachricht';
  }

  async function loadChat(userId) {
    try {
      const typing = ownTypingState();
      const { messages, peerTyping } = await ChatService.poll(userId, typing);
      if (typing != null) ui.typingSent = typing;
      if (!ui || !ui.chatUser || ui.chatUser.user_id !== userId) return;
      renderTyping(peerTyping);
      renderChatSecurity(userId);
      const ownId = account().getUserId();
      const box = ui.root.querySelector('.soc-messages');
      const signature = messages.map(m => `${m.id}:${m.read_at || ''}:${m.ciphertext || ''}`).join('|');
      // Markiert jemand gerade Text im Verlauf (zum Kopieren), nicht neu zeichnen – sonst verschwindet die Markierung.
      // Die nächste Abfrage holt das nach, sobald die Markierung weg ist.
      const sel = window.getSelection ? window.getSelection() : null;
      const selecting = !!(sel && !sel.isCollapsed && sel.rangeCount && box.contains(sel.anchorNode));
      if (box.dataset.signature !== signature && !selecting) {
        const stayAtBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
        // Lesebestätigung: ✓ gesendet, ✓✓ gelesen; unter der letzten gelesenen eigenen Nachricht „Gelesen hh:mm“
        let lastOwn = -1;
        messages.forEach((m, i) => { if (m.sender_id === ownId) lastOwn = i; });
        box.innerHTML = messages.length ? messages.map((m, i) => {
          const mine = m.sender_id === ownId;
          const tick = mine ? `<b class="soc-tick${m.read_at ? ' read' : ''}" aria-label="${m.read_at ? 'Gelesen' : 'Gesendet'}" title="${m.read_at ? 'Gelesen' : 'Gesendet'}">${m.read_at ? '✓✓' : '✓'}</b>` : '';
          const seen = i === lastOwn && m.read_at
            ? `<div class="soc-seen">Gelesen ${esc(timeOnly(m.read_at))}</div>` : '';
          return `<div class="soc-message ${mine ? 'mine' : ''}"><span>${esc(m.text)}</span><small>${esc(timeOnly(m.created_at))}${tick}</small></div>${seen}`;
        }).join('') : '<div class="soc-empty"><p>Schreib die erste Nachricht.</p></div>';
        box.dataset.signature = signature;
        if (stayAtBottom || !box.dataset.loaded) box.scrollTop = box.scrollHeight;
        box.dataset.loaded = '1';
      }
      const hasUnreadMessage = messages.some(m => m.receiver_id === ownId && !m.read_at);
      const hasMessageNotice = (state.notifications || []).some(note =>
        note.type === 'message' && note.actor_id === userId);
      if (hasUnreadMessage || hasMessageNotice) markConversationRead(userId).catch(() => {});
    } catch (error) { toast(error.message, 'error'); }
  }

  // ── „tippt gerade …“ ──
  // Eigener Status: tippt = Eingabe nicht leer und letzte Taste < 4 s her. Nur Änderungen werden gemeldet (sonst null).
  const TYPING_IDLE_MS = 4000;
  function ownTypingState() {
    if (!ui) return null;
    const input = ui.root.querySelector('.soc-chat-form input[name="message"]');
    const now = Date.now();
    const typing = !!(input && input.value.trim() && now - (ui.typedAt || 0) < TYPING_IDLE_MS);
    if (typing) return now - (ui.typingPingAt || 0) > 2500 ? (ui.typingPingAt = now, true) : null;   // alle 2,5 s erneuern (Server: 6 s gültig)
    return ui.typingSent ? false : null;
  }
  function renderTyping(on) {
    const chat = ui && ui.root.querySelector('.soc-chat');
    if (!chat || !ui.chatUser) return;
    let row = chat.querySelector('.soc-typing');
    if (on && !row) {
      row = document.createElement('div');
      row.className = 'soc-typing'; row.setAttribute('role', 'status');
      row.innerHTML = `<i></i><i></i><i></i><span>${identityName(ui.chatUser)} tippt gerade …</span>`;
      chat.querySelector('.soc-chat-expiry').before(row);
      const box = chat.querySelector('.soc-messages');
      if (box && box.scrollHeight - box.scrollTop - box.clientHeight < 80) box.scrollTop = box.scrollHeight;
    } else if (!on && row) row.remove();
    const sub = chat.querySelector('header small');
    if (sub) sub.textContent = on ? 'tippt gerade …' : statusLabel(ui.chatUser.presence, ui.chatUser.last_seen_at);
  }
  function chatTyped() {
    if (!ui || !ui.chatUser) return;
    const now = Date.now(), first = now - (ui.typedAt || 0) > TYPING_IDLE_MS;
    ui.typedAt = now;
    // Beginn des Tippens: sofort melden und den Freund zum Abfragen anstoßen (sonst bis zu 2 s + 2 s Verzögerung)
    if (first && now - (ui.typingSignalAt || 0) > 4000) {
      ui.typingSignalAt = now;
      const peer = ui.chatUser.user_id;
      loadChat(peer).then(() => signal(peer)).catch(() => {});
    }
  }

  function removeNotifications(predicate) {
    const before = (state.notifications || []).length;
    state.notifications = (state.notifications || []).filter(note => !predicate(note));
    if (state.notifications.length === before) return;
    renderUI();
    emit('update', state);
  }

  async function markConversationRead(userId) {
    const ids = (state.notifications || [])
      .filter(note => note.type === 'message' && note.actor_id === userId)
      .map(note => note.id);
    // Sofort aus der geöffneten Mitteilungszentrale entfernen; die RPCs
    // gleichen Nachrichten und Mitteilungen anschließend dauerhaft ab.
    removeNotifications(note => note.type === 'message' && note.actor_id === userId);
    await Promise.all([
      ChatService.markRead(userId),
      ...ids.map(id => NotificationService.markRead(id)),
    ]);
  }

  async function dismissNotification(id) {
    const normalizedId = String(id || '');
    if (!normalizedId) return;
    removeNotifications(note => String(note.id) === normalizedId);
    await NotificationService.markRead(id);
  }

  function refreshOpenChat() {
    const userId = ui && ui.chatUser && ui.chatUser.user_id;
    if (userId) loadChat(userId).catch(() => {});
  }

  function startChatRefresh() {
    stopChatRefresh();
    chatRefreshTimer = window.setInterval(refreshOpenChat, CHAT_REFRESH_MS);
  }

  function stopChatRefresh() {
    window.clearInterval(chatRefreshTimer);
    chatRefreshTimer = 0;
  }

  function closeChat(immediate) {
    if (!ui) return;
    stopChatRefresh();
    if (ui.chatUser && ui.typingSent) { const peer = ui.chatUser.user_id; ui.typingSent = false; ChatService.poll(peer, false).catch(() => {}); }
    ui.typedAt = 0; ui.typingPingAt = 0;
    const chat = ui.root.querySelector('.soc-chat');
    ui.chatUser = null;
    if (!chat || chat.hidden) return;
    if (immediate) { chat.hidden = true; chat.classList.remove('closing'); return; }
    chat.classList.add('closing');
    window.setTimeout(() => {
      if (!ui || ui.chatUser) return;
      chat.hidden = true;
      chat.classList.remove('closing');
    }, 190);
  }

  async function handleClick(event) {
    const button = event.target.closest('[data-soc-action]');
    if (!button) return;
    const action = button.dataset.socAction;
    const userId = button.dataset.userId;
    try {
      button.disabled = true;
      if (action === 'login') { closePanel(); window.SpioniroAccountUI && window.SpioniroAccountUI.open(); }
      else if (action === 'open-rewards') { switchTab('rewards'); }
      else if (action === 'copy-reward') { await copyText(button.dataset.code); toast('Belohnungscode kopiert.', 'success'); }
      else if (action === 'hide-reward') { ui.rewardReveal = null; renderRewards(); }
      else if (action === 'confirm-reward') {
        if (button.dataset.step === '2' && !confirm('Hast du die Belohnung wirklich eingelöst? Danach verschwindet sie.')) return;
        const result = await RewardService.confirm(button.dataset.id);
        await refresh({ silent: true });
        toast(result && result.done ? 'Belohnung als eingelöst bestätigt.' : 'Bitte noch einmal bestätigen.', 'success');
      }
      else if (action === 'open-profile-settings') { closePanel(); window.SpioniroAccountUI && window.SpioniroAccountUI.openSocial(); }
      else if (action === 'profile') openProfile(userId);
      else if (action === 'profile-back') { ui.profileId = null; renderUI(); }
      else if (action === 'add-friend') { await FriendService.sendRequest(userId); ui.searchResults = null; ui.searchQuery = ''; toast('Anfrage gesendet.', 'success'); await refresh({ silent: true }); }
      else if (action === 'accept-friend') { await FriendService.acceptRequest(button.dataset.id, userId); toast('Freundschaft angenommen.', 'success'); await refresh({ silent: true }); }
      else if (action === 'decline-friend') { await FriendService.declineRequest(button.dataset.id, userId); await refresh({ silent: true }); }
      else if (action === 'cancel-friend') { await FriendService.cancelRequest(button.dataset.id, userId); toast('Anfrage zurückgezogen.', 'success'); await refresh({ silent: true }); }
      else if (action === 'remove-friend') { if (confirm('Freund wirklich entfernen?')) { await FriendService.removeFriend(userId); ui.profileId = null; await refresh({ silent: true }); } }
      else if (action === 'invite') { await InviteService.sendInvite(userId); toast('Einladung gesendet.', 'success'); }
      else if (action === 'invite-hint') { toast('Öffne ein Spiel und erstelle eine Lobby – dann kannst du ' + (button.dataset.name || 'Freunde') + ' direkt einladen.', 'info'); }
      else if (action === 'jump-requests') { const target = ui.body.querySelector('.soc-requests'); if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      else if (action === 'join') { const result = await LobbyJoinService.joinFriend(userId); location.href = safeJoinUrl(result.join_url); }
      else if (action === 'accept-invite') { const result = await InviteService.acceptInvite(button.dataset.id, userId); location.href = safeJoinUrl(result.join_url); }
      else if (action === 'decline-invite') { await InviteService.declineInvite(button.dataset.id, userId); await refresh({ silent: true }); }
      else if (action === 'chat') { await openChat(userId); }
      else if (action === 'dismiss-notification') { await dismissNotification(button.dataset.id); }
      else if (action === 'close-chat') { closeChat(); }
    } catch (error) { toast(error.message, 'error'); }
    finally { button.disabled = false; }
  }

  function handleInput(event) {
    const input = event.target;
    if (input && input.name === 'message' && input.closest('.soc-chat-form')) { chatTyped(); return; }
    if (!input || input.name !== 'query' || !input.closest('.soc-search-form')) return;
    ui.searchQuery = input.value;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (event.target.classList.contains('soc-search-form')) {
      const query = String(new FormData(event.target).get('query') || '').trim();
      if (query.length < 2) return;
      try {
        ui.searchQuery = query;
        ui.searchResults = await ProfileService.search(query);
        renderFriends();
      } catch (error) { toast(error.message, 'error'); }
    } else if (event.target.classList.contains('soc-reward-login-form')) {
      const form = event.target;
      const input = form.elements.loginCode;
      const submit = form.querySelector('[type="submit"]');
      const code = String(input.value || '').trim();
      if (!code) return;
      submit.disabled = true;
      try {
        const result = await RewardService.reveal(form.dataset.id, code);
        input.value = '';
        ui.rewardReveal = { id: form.dataset.id, reward_code: result && result.reward_code, reward_url: result && result.reward_url };
        renderRewards();
      } catch (error) {
        input.value = '';
        input.focus();
        toast(error.message, 'error');
      } finally {
        if (submit.isConnected) submit.disabled = false;
      }
    } else if (event.target.classList.contains('soc-chat-form')) {
      const input = event.target.elements.message;
      const text = input.value.trim();
      if (!text || !ui.chatUser) return;
      input.value = '';
      try { await sendChat(ui.chatUser.user_id, text); } catch (error) { input.value = text; toast(error.message, 'error'); }
    }
  }

  async function sendChat(userId, text) {
    if (!userId || !text) return;
    ui.typedAt = 0; ui.typingPingAt = 0;
    await ChatService.sendMessage(userId, text);
    await loadChat(userId);                      // meldet dabei „tippt nicht mehr“
  }

  function switchTab(name) {
    ui.tab = name; ui.profileId = null;
    ui.rewardReveal = null;
    ui.root.querySelectorAll('[data-soc-tab]').forEach(b => b.classList.toggle('on', b.dataset.socTab === name));
    renderUI();
  }

  // Popups für Mitteilungen/Belohnungen: Ursache der „alten“ Meldungen war, dass bei jeder Zähler-Erhöhung (z. B. neue Einladung) die
  // erste noch nicht auf DIESEM Gerät gezeigte ungelesene Mitteilung gepoppt ist – also auch uralte „Freundschaft angenommen“-Einträge,
  // die serverseitig nie als gelesen markiert wurden (anderes Gerät, geleerter Speicher, >200 Einträge). Jetzt gilt:
  //  • je Konto merkt sich das Gerät eine Wasserlinie (höchste verarbeitete Mitteilungs-ID, IDs wachsen streng);
  //  • nur Mitteilungen oberhalb der Wasserlinie UND jünger als NOTE_FRESH_MS dürfen als Popup erscheinen;
  //  • erster Abruf auf einem Gerät/Konto setzt nur die Wasserlinie (Altbestand bleibt im Panel/Zähler, poppt aber nie);
  //  • stummgeschaltete oder zu alte Mitteilungen werden trotzdem als „verarbeitet“ gezählt, damit sie später nicht nachpoppen.
  const NOTE_MARK_PREFIX = 'sp-soc-note-mark:';
  const REWARD_TOASTED_PREFIX = 'sp-soc-reward-toasted:';
  const NOTE_FRESH_MS = 15 * 60 * 1000;
  const MAX_NOTE_TOASTS = 3;
  let knownRewardIds = null;   // Belohnungen, die beim ersten Abruf dieser Sitzung schon da waren
  function storageGet(key) { try { return localStorage.getItem(key); } catch (_) { return null; } }
  function storageSet(key, value) { try { localStorage.setItem(key, value); } catch (_) {} }
  function currentUserKey() { try { return String(account().getUserId() || ''); } catch (_) { return ''; } }

  function claimNewNotifications(notes) {
    const user = currentUserKey();
    if (!user) return [];
    const ids = (notes || []).map(n => Number(n.id)).filter(Number.isFinite);
    const maxId = ids.length ? Math.max(...ids) : 0;
    const raw = storageGet(NOTE_MARK_PREFIX + user);
    const mark = raw === null || raw === '' ? null : Number(raw);
    if (mark === null || !Number.isFinite(mark)) { storageSet(NOTE_MARK_PREFIX + user, String(maxId)); return []; }   // Erstabruf: nur Basislinie
    if (maxId > mark) storageSet(NOTE_MARK_PREFIX + user, String(maxId));
    const now = Date.now();
    return (notes || [])
      .filter(n => !n.read_at && Number(n.id) > mark && now - Date.parse(n.created_at) < NOTE_FRESH_MS)
      .sort((a, b) => Number(a.id) - Number(b.id));
  }

  function claimNewRewards(rewards) {
    const user = currentUserKey();
    if (!user) return [];
    const list = Array.isArray(rewards) ? rewards : [];
    if (knownRewardIds === null) { knownRewardIds = new Set(list.map(r => String(r.id))); return []; }
    let done = [];
    try { done = JSON.parse(storageGet(REWARD_TOASTED_PREFIX + user) || '[]').map(String); } catch (_) {}
    const fresh = list.filter(r => !knownRewardIds.has(String(r.id)) && !done.includes(String(r.id)));
    list.forEach(r => knownRewardIds.add(String(r.id)));
    if (fresh.length) storageSet(REWARD_TOASTED_PREFIX + user, JSON.stringify(done.concat(fresh.map(r => String(r.id))).slice(-100)));
    return fresh;
  }

  function toastNewEvents() {
    const notes = claimNewNotifications(state.notifications);
    const rewards = claimNewRewards(state.rewards);
    if (notificationsMuted || !ui) return;
    if (rewards.length) toast('Du hast eine Belohnung: ' + rewards[0].title, 'success');
    notes.filter(note => !(note.type === 'message' && ui.chatUser && ui.chatUser.user_id === note.actor_id))   // offener Chat zeigt die Nachricht selbst
      .slice(-MAX_NOTE_TOASTS).forEach(note => toast(`${note.actor_name || 'Spioniro'}: ${notificationText(note.type)}`, 'info'));
  }

  function toast(message, type) {
    if (!ui || !message || notificationsMuted) return;
    const box = document.createElement('div');
    box.className = 'soc-toast ' + (type || 'info');
    box.innerHTML = `<button class="soc-toast-content" type="button">${esc(message)}</button><button class="soc-popup-close" type="button" aria-label="Meldung schließen">&times;</button>`;
    box.querySelector('.soc-toast-content').addEventListener('click', () => { box.remove(); openPanel(); });
    box.querySelector('.soc-popup-close').addEventListener('click', () => box.remove());
    ui.root.querySelector('.soc-toasts').appendChild(box);
    window.setTimeout(() => box.remove(), 10000);
  }

  function showInvitePopup(invite) {
    if (!ui || notificationsMuted || !invite || document.querySelector(`.soc-invite-toast[data-invite-id="${CSS.escape(String(invite.invite_id))}"]`)) return;
    const card = document.createElement('div');
    card.className = 'soc-toast soc-invite-toast invite';
    card.dataset.inviteId = invite.invite_id;
    card.setAttribute('role', 'status');
    card.innerHTML = `<span class="soc-invite-ava" aria-hidden="true">${socialAvatarHtml(invite)}</span><div class="soc-invite-copy"><strong>Spieleinladung</strong><span><b>${esc(invite.display_name || invite.username || 'Ein Freund')}</b> lädt dich zu <b>${esc(gameName(invite.game_id))}</b> ein.</span><div class="soc-invite-actions"><button type="button" data-decline>Ablehnen</button><button class="soc-primary" type="button" data-accept>Annehmen</button></div></div><button class="soc-popup-close" type="button" data-close aria-label="Einladung schließen">&times;</button>`;
    ui.root.querySelector('.soc-toasts').appendChild(card);
    card.querySelector('[data-close]').addEventListener('click', () => card.remove());
    card.querySelector('[data-decline]').addEventListener('click', async event => {
      event.currentTarget.disabled = true;
      await InviteService.declineInvite(invite.invite_id, invite.sender_id).catch(error => toast(error.message, 'error'));
      card.remove();
      refresh({ silent: true }).catch(() => {});
    });
    card.querySelector('[data-accept]').addEventListener('click', async event => {
      event.currentTarget.disabled = true;
      try {
        const result = await InviteService.acceptInvite(invite.invite_id, invite.sender_id);
        location.href = safeJoinUrl(result.join_url);
      } catch (error) {
        event.currentTarget.disabled = false;
        toast(error.message, 'error');
      }
    });
    window.setTimeout(() => card.remove(), 25000);
  }

  function showRejoin(session) {
    const modal = document.createElement('div');
    modal.className = 'soc-rejoin soc-popup';
    modal.innerHTML = `<div role="dialog" aria-modal="true" aria-label="Laufendes Spiel gefunden"><button class="soc-popup-close" type="button" data-close aria-label="Meldung schließen">&times;</button><strong>Laufendes Spiel gefunden</strong><p>Du warst noch in ${esc(gameName(session.game_id))}.</p><div class="soc-popup-actions"><button type="button" data-leave>Verlassen</button><button class="soc-primary" type="button" data-rejoin>Wieder rein</button></div></div>`;
    document.body.appendChild(modal);
    const dismiss = async () => {
      rememberDismissedSession(session.join_url);
      modal.remove();
      await RejoinService.leaveSession().catch(() => new Promise(resolve => window.setTimeout(resolve, 4000)).then(() => RejoinService.leaveSession())).catch(() => {});
    };
    modal.querySelector('[data-close]').addEventListener('click', dismiss);
    modal.querySelector('[data-leave]').addEventListener('click', dismiss);
    modal.querySelector('[data-rejoin]').addEventListener('click', () => RejoinService.rejoinSession(session));
  }

  function identityName(user) { return esc(user.display_name || user.username || 'Spieler') + ' ' + badgesHtml(user.badges); }
  function socialAvatar(user) {
    const value = user && (user.avatar || user.actor_avatar);
    const seed = user && (user.user_id || user.actor_id || user.sender_id || user.username);
    return window.SpioniroPlayerIdentity?.avatarFor
      ? window.SpioniroPlayerIdentity.avatarFor(value, seed)
      : (value || '👤');
  }
  function socialAvatarHtml(user) {
    const value = socialAvatar(user);
    return window.SpioniroPlayerIdentity?.avatarHtml
      ? window.SpioniroPlayerIdentity.avatarHtml(value)
      : window.SpioniroAvatars?.svg ? window.SpioniroAvatars.svg(value) : `<span data-avatar>${esc(value)}</span>`;
  }
  // Blauer Verifiziert-Haken nur bei „Verifiziert“ (support) und Dev – nie bei Beta-Testern, siehe player-identity.js
  function badgesHtml(badges, opts) {
    const renderer = window.SpioniroPlayerIdentity;
    if (renderer && renderer.badgesHtml) return renderer.badgesHtml(Array.isArray(badges) ? badges : [], opts);
    const list = Array.isArray(badges) ? badges : [];
    const staff = list.includes('developer') || list.includes('support');
    return list.filter(b => b === 'developer' || (b === 'verified' && staff))
      .map(b => `<span class="soc-badge">${b === 'developer' ? 'ADMIN' : '✓'}</span>`).join('');
  }
  function statusOf(friend) { return friend && friend.presence && friend.presence.status || 'OFFLINE'; }
  function statusClass(status) { return String(status || 'OFFLINE').toLowerCase().replace('_', '-'); }
  function statusLabel(presence, lastSeen) {
    const p = presence || {};
    if (p.status === 'IN_GAME') return 'Spielt ' + gameName(p.game_id);
    if (p.status === 'IN_LOBBY') return 'In ' + gameName(p.game_id) + '-Lobby';
    if (p.status === 'ONLINE') return 'Online';
    if (p.status === 'AWAY') return 'Abwesend';
    return lastSeen ? relativeTime(lastSeen) : 'Offline';
  }
  function gameName(id) { return GAMES[id] && GAMES[id].name || String(id || 'Spiel'); }
  function formatScore(value) { return new Intl.NumberFormat('de-DE').format(Number(value) || 0); }
  function timeOnly(value) { try { return new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' }).format(new Date(value)); } catch (_) { return ''; } }
  function relativeTime(value) {
    const ms = Date.now() - new Date(value).getTime();
    if (!Number.isFinite(ms)) return 'Offline';
    if (ms < 60000) return 'gerade eben';
    if (ms < 3600000) return 'vor ' + Math.floor(ms / 60000) + ' Min.';
    if (ms < 86400000) return 'vor ' + Math.floor(ms / 3600000) + ' Std.';
    return 'vor ' + Math.floor(ms / 86400000) + ' Tagen';
  }
  function notificationText(type) {
    return ({ friend_request: 'Neue Freundschaftsanfrage', friend_accepted: 'Freundschaft angenommen', game_invite: 'Neue Spieleinladung', message: 'Neue Nachricht', friend_joined: 'Freund ist beigetreten', system: 'Neue Mitteilung' })[type] || 'Neue Mitteilung';
  }
  async function copyText(value) {
    const text = String(value || '');
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    const input = document.createElement('textarea');
    input.value = text; input.setAttribute('readonly', ''); input.style.position = 'fixed'; input.style.opacity = '0';
    document.body.appendChild(input); input.select(); document.execCommand('copy'); input.remove();
  }
  function esc(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]); }
  function attr(value) { return esc(value).replace(/`/g, '&#96;'); }

  function boot() {
    initUI();
    if (account() && account().onChange) account().onChange(snap => { if (snap) start(); else stop(); });
    else window.setTimeout(boot, 250);
    document.addEventListener('visibilitychange', () => {
      if (loggedIn()) PresenceService.heartbeat().catch(() => {});
      if (document.visibilityState === 'visible') refresh({ silent: true }).catch(() => {});
    });
    window.addEventListener('pagehide', () => {
      try { socialChannel && socialChannel.untrack(); } catch (_) {}
      PresenceService.stop().catch(() => {});
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();

  return {
    ProfileService, FriendService, PresenceService, InviteService, ChatService,
    NotificationService, RewardService, LobbyJoinService, RejoinService,
    setGameContext, clearGameContext, buildJoinUrl, openLobbyInvite, getGameContext: () => gameContext,
    refresh, open: openPanel, close: closePanel, openProfile, openChat, on,
    getState: () => state, games: GAMES,
  };
})();
