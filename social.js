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
    spioniro: { name: 'Spioniro', url: '/games/spioniro/' },
    battleships: { name: 'Schiffe versenken', url: '/games/battleships/' },
    uno: { name: 'Color Clash', url: '/games/uno/' },
    turborush: { name: 'Turbo Rush', url: '/games/turborush/' },
  };
  const HEARTBEAT_MS = 15000;
  const REFRESH_MS = 12000;
  const CHAT_REFRESH_MS = 2000;
  const events = new EventTarget();

  let client = null;
  let socialChannel = null;
  let heartbeatTimer = 0;
  let refreshTimer = 0;
  let chatRefreshTimer = 0;
  let refreshPromise = null;
  let startedFor = null;
  let gameContext = null;
  let state = { friends: [], invites: [], notifications: [], profile: null };
  let ui = null;

  const sessionId = getSessionId();
  let notificationsMuted = readNotificationsMuted();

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
    const key = env.SUPABASE_ANON_KEY || window.SUPABASE_ANON_KEY;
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
    getConversation(userId, beforeId) { return rpc('social_messages_get', { p_friend_user_id: userId, p_before_id: beforeId || null }); },
    sendMessage(userId, text) { return rpc('social_message_send', { p_receiver_id: userId, p_text: text }).then(result => { signal(userId); return result; }); },
    markRead(userId) { return rpc('social_messages_mark_read', { p_friend_user_id: userId }).then(result => { signal(userId); return result; }); },
  };

  const NotificationService = {
    getNotifications(limit) { return rpc('social_notifications_get', { p_limit: limit || 50 }); },
    markRead(id) { return rpc('social_notifications_mark_read', { p_notification_id: id || null }); },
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
    if (gameContext && gameContext.joinUrl) clearDismissedSession(gameContext.joinUrl);
    PresenceService.heartbeat().catch(() => {});
    renderUI();
    renderLobbyInvitePill();
    emit('context', gameContext);
    return Promise.resolve(gameContext);
  }

  function clearGameContext(options) {
    const leavingContext = gameContext;
    if (leavingContext && leavingContext.joinUrl) rememberDismissedSession(leavingContext.joinUrl);
    gameContext = null;
    renderLobbyInvitePill();
    renderUI();
    const done = options && options.finished ? RejoinService.finishSession() : RejoinService.leaveSession();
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
      battleships: 'waitPlayers',
    };
    const list = document.getElementById(playerLists[gameContext.gameId]);
    const card = list && list.closest('.card, .lobby-card');
    if (!card) return;
    const heading = card.querySelector('.card-title, .lobby-label, .settings-label');
    if (!heading) return;

    heading.classList.add('soc-player-heading');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'soc-lobby-invite';
    button.title = 'Freunde öffnen';
    button.setAttribute('aria-label', 'Freunde öffnen');
    button.innerHTML = '<span aria-hidden="true">👥</span> Freunde';
    button.addEventListener('click', event => {
      event.stopPropagation();
      if (ui) {
        ui.profileId = null;
        ui.tab = 'friends';
        ui.root.querySelectorAll('[data-soc-tab]').forEach(tab => tab.classList.toggle('on', tab.dataset.socTab === 'friends'));
      }
      renderUI();
      openPanel();
    });
    heading.appendChild(button);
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
      ProfileService.getProfile(),
    ]).then(([friends, invites, notifications, profile]) => {
      const previousUnread = unreadCount(state);
      state = {
        friends: friends || [], invites: invites || [],
        notifications: (notifications || []).filter(note => note.type !== 'game_invite'), profile: profile || null,
      };
      const snap = account() && account().getSnapshot ? account().getSnapshot() : null;
      if (snap && profile) {
        snap.avatar = profile.avatar || snap.avatar;
        snap.avatar_id = profile.avatar_id;
        snap.badges = profile.badges || snap.badges;
      }
      renderUI();
      if (!(options && options.silent) && unreadCount(state) > previousUnread) showNewestToast();
      emit('update', state);
      return state;
    }).finally(() => { refreshPromise = null; });
    return refreshPromise;
  }

  function unreadCount(source) {
    const s = source || state;
    return (s.invites || []).length + (s.notifications || []).filter(n => !n.read_at).length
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
    await PresenceService.heartbeat().catch(() => {});
    await refresh({ silent: true }).catch(error => toast(error.message, 'error'));
    heartbeatTimer = window.setInterval(() => PresenceService.heartbeat().catch(() => {}), HEARTBEAT_MS);
    refreshTimer = window.setInterval(() => refresh({ silent: true }).catch(() => {}), REFRESH_MS);
    window.setTimeout(checkRejoin, 1400);
  }

  function stop(sendStop) {
    window.clearInterval(heartbeatTimer); heartbeatTimer = 0;
    window.clearInterval(refreshTimer); refreshTimer = 0;
    stopChatRefresh();
    if (sendStop !== false) PresenceService.stop().catch(() => {});
    if (client && socialChannel) { try { client.removeChannel(socialChannel); } catch (_) {} }
    socialChannel = null;
    startedFor = null;
    state = { friends: [], invites: [], notifications: [], profile: null };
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
        <nav class="soc-tabs" aria-label="Social-Bereiche">
          <button type="button" data-soc-tab="friends" class="on">Freunde</button>
          <button type="button" data-soc-tab="news">Neu</button>
        </nav>
        <div class="soc-body"></div>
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
      tab: 'friends', profileId: null, chatUser: null, searchQuery: '', searchResults: null,
    };

    ui.launch.addEventListener('click', openPanel);
    root.querySelector('.soc-close').addEventListener('click', closePanel);
    root.querySelector('.soc-scrim').addEventListener('click', closePanel);
    root.querySelector('.soc-refresh').addEventListener('click', () => refresh().catch(e => toast(e.message, 'error')));
    root.querySelector('.soc-mute').addEventListener('click', () => setNotificationsMuted(!notificationsMuted));
    root.querySelector('.soc-my-profile').addEventListener('click', () => openProfile(account() && account().getUserId()));
    root.querySelectorAll('[data-soc-tab]').forEach(button => button.addEventListener('click', () => {
      ui.tab = button.dataset.socTab; ui.profileId = null;
      root.querySelectorAll('[data-soc-tab]').forEach(b => b.classList.toggle('on', b === button));
      renderUI();
      if (ui.tab === 'news') NotificationService.markRead().then(() => refresh({ silent: true })).catch(() => {});
    }));
    root.addEventListener('click', handleClick);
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

  function openPanel() {
    if (!ui) return;
    ui.panel.classList.add('open');
    ui.panel.setAttribute('aria-hidden', 'false');
    ui.root.querySelector('.soc-scrim').hidden = false;
    ui.launch.setAttribute('aria-expanded', 'true');
    refresh({ silent: true }).catch(() => {});
  }
  function closePanel(immediate) {
    if (!ui) return;
    closeChat(immediate === true);
    if (immediate === true) ui.panel.style.transition = 'none';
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
    myAvatar.textContent = state.profile && state.profile.avatar || snap && snap.avatar || '';
    ui.root.querySelector('.soc-subtitle').textContent = loggedIn()
      ? acceptedFriends().length + ' Freunde' : 'Nicht angemeldet';

    if (!loggedIn()) {
      ui.body.innerHTML = `<div class="soc-empty"><strong>Mit Account verfügbar</strong><p>Melde dich an, um Freunde hinzuzufügen, Einladungen zu senden und zu chatten.</p><button class="soc-primary" data-soc-action="login" type="button">Anmelden</button></div>`;
      return;
    }
    if (ui.profileId) { renderProfile(ui.profileId); return; }
    if (ui.tab === 'news') renderNews();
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
    html += groupHtml('Online', online) + groupHtml('Offline', offline);
    if (!friends.length && !incoming.length && !outgoing.length) {
      html += '<div class="soc-empty"><strong>Noch keine Freunde</strong><p>Suche oben nach einem Username und sende eine Anfrage.</p></div>';
    }
    if (incoming.length) html += `<section class="soc-group"><h3>Anfragen <span>${incoming.length}</span></h3>${incoming.map(r => requestHtml(r, true)).join('')}</section>`;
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
    return `<article class="soc-person" data-user-id="${attr(friend.user_id)}">
      <button class="soc-person-main" type="button" data-soc-action="profile" data-user-id="${attr(friend.user_id)}">
        <span class="soc-avatar">${esc(friend.avatar || '')}<i class="soc-status ${statusClass(p.status)}"></i></span>
        <span class="soc-person-copy"><strong>${identityName(friend)}</strong><small>${esc(statusLabel(p, friend.last_seen_at))}</small></span>
      </button>
      <div class="soc-actions">
        ${canJoin ? `<button type="button" data-soc-action="join" data-user-id="${attr(friend.user_id)}">Beitreten</button>` : ''}
        ${canInvite ? `<button type="button" data-soc-action="invite" data-user-id="${attr(friend.user_id)}">Einladen</button>` : ''}
        <button class="soc-icon" type="button" title="Chat" aria-label="Chat" data-soc-action="chat" data-user-id="${attr(friend.user_id)}">✉</button>
      </div>
    </article>`;
  }

  function requestHtml(friend, incoming) {
    return `<article class="soc-person">
      <button class="soc-person-main" type="button" data-soc-action="profile" data-user-id="${attr(friend.user_id)}"><span class="soc-avatar">${esc(friend.avatar)}</span><span class="soc-person-copy"><strong>${identityName(friend)}</strong><small>@${esc(friend.username)}</small></span></button>
      <div class="soc-actions">${incoming
        ? `<button type="button" data-soc-action="decline-friend" data-id="${attr(friend.friendship_id)}" data-user-id="${attr(friend.user_id)}">Ablehnen</button><button class="soc-primary" type="button" data-soc-action="accept-friend" data-id="${attr(friend.friendship_id)}" data-user-id="${attr(friend.user_id)}">Annehmen</button>`
        : `<button type="button" data-soc-action="cancel-friend" data-id="${attr(friend.friendship_id)}" data-user-id="${attr(friend.user_id)}">Zurückziehen</button>`}</div>
    </article>`;
  }

  function searchResultsHtml(results) {
    if (!results.length) return '<div class="soc-empty"><p>Niemand gefunden.</p></div>';
    return results.map(user => `<article class="soc-person"><button class="soc-person-main" type="button" data-soc-action="profile" data-user-id="${attr(user.user_id)}"><span class="soc-avatar">${esc(user.avatar)}</span><span class="soc-person-copy"><strong>${identityName(user)}</strong><small>@${esc(user.username)}</small></span></button><div class="soc-actions">${user.friendship_status === 'accepted' ? '<span class="soc-muted">Freund</span>' : user.friendship_status === 'pending' ? '<span class="soc-muted">Angefragt</span>' : `<button class="soc-primary" type="button" data-soc-action="add-friend" data-user-id="${attr(user.user_id)}">Hinzufügen</button>`}</div></article>`).join('');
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
    return `<article class="soc-news-item"><span class="soc-avatar">${esc(invite.avatar || '')}</span><div><strong>${identityName(invite)}</strong><p>lädt dich zu ${esc(gameName(invite.game_id))} ein.</p><small>${esc(relativeTime(invite.created_at))}</small></div><div class="soc-actions"><button type="button" data-soc-action="decline-invite" data-id="${attr(invite.invite_id)}" data-user-id="${attr(invite.sender_id)}">Ablehnen</button><button class="soc-primary" type="button" data-soc-action="accept-invite" data-id="${attr(invite.invite_id)}" data-user-id="${attr(invite.sender_id)}">Beitreten</button></div></article>`;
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
    return `<article class="soc-news-item ${note.read_at ? '' : 'unread'}"><span class="soc-avatar">${esc(note.actor_avatar || (note.actor_id ? '' : '🔔'))}</span><div><strong>${esc(note.actor_name || 'Spioniro')} ${badgesHtml(note.actor_badges)}</strong><p>${esc(texts[note.type] || 'Neue Mitteilung')}</p><small>${esc(relativeTime(note.created_at))}</small></div>${note.type === 'message' && note.actor_id ? `<button class="soc-icon" type="button" title="Chat" aria-label="Chat" data-soc-action="chat" data-user-id="${attr(note.actor_id)}">✉</button>` : ''}</article>`;
  }

  async function renderProfile(userId) {
    ui.body.innerHTML = '<div class="soc-loading">Profil wird geladen...</div>';
    try {
      const profile = await ProfileService.getProfile(userId);
      if (!ui || ui.profileId !== userId) return;
      const p = profile.presence || {};
      const self = !!profile.is_self;
      const highscores = Object.entries(profile.highscores || {}).sort((a, b) => Number(b[1]) - Number(a[1])).slice(0, 6);
      ui.body.innerHTML = `<div class="soc-profile">
        <button class="soc-back" type="button" data-soc-action="profile-back">← Zurück</button>
        <div class="soc-profile-hero"><span class="soc-profile-avatar">${esc(profile.avatar || '')}</span><div><h2>${esc(profile.display_name)} ${badgesHtml(profile.badges)}</h2><p>@${esc(profile.username)}</p><span class="soc-presence-line"><i class="soc-status ${statusClass(p.status)}"></i>${esc(statusLabel(p))}</span></div></div>
        ${profile.bio ? `<p class="soc-bio">${esc(profile.bio)}</p>` : ''}
        ${self ? profileSettingsShortcutHtml() : profileActionsHtml(profile)}
        <section class="soc-stats"><h3>Highscores</h3>${highscores.length ? highscores.map(([game, score]) => `<div><span>${esc(gameName(game))}</span><strong>${esc(formatScore(score))}</strong></div>`).join('') : '<p class="soc-muted">Noch keine Highscores.</p>'}</section>
      </div>`;
    } catch (error) {
      ui.body.innerHTML = `<div class="soc-empty"><strong>Profil nicht verfügbar</strong><p>${esc(error.message)}</p><button type="button" data-soc-action="profile-back">Zurück</button></div>`;
    }
  }

  function profileSettingsShortcutHtml() {
    return `<div class="soc-profile-actions"><button class="soc-primary" type="button" data-soc-action="open-profile-settings">Profileinstellungen öffnen</button></div>`;
  }

  function profileActionsHtml(profile) {
    const friend = (state.friends || []).find(f => f.user_id === profile.user_id);
    const canJoin = friend && LobbyJoinService.canJoin(friend);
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
    chat.innerHTML = `<header><button class="soc-person-main" type="button" data-soc-action="profile" data-user-id="${attr(userId)}"><span class="soc-avatar">${esc(friend.avatar)}</span><span><strong>${identityName(friend)}</strong><small>${esc(statusLabel(friend.presence, friend.last_seen_at))}</small></span></button><button class="soc-icon" type="button" data-soc-action="close-chat" aria-label="Chat schließen">&times;</button></header><div class="soc-messages"><div class="soc-loading">Nachrichten werden geladen...</div></div><div class="soc-chat-expiry">Nachrichten werden nach 24 Stunden gelöscht.</div><form class="soc-chat-form"><input name="message" maxlength="300" autocomplete="off" placeholder="Nachricht"><button class="soc-primary" type="submit" aria-label="Senden">↑</button></form>`;
    await loadChat(userId);
    startChatRefresh();
  }

  async function loadChat(userId) {
    try {
      const messages = await ChatService.getConversation(userId);
      if (!ui || !ui.chatUser || ui.chatUser.user_id !== userId) return;
      const ownId = account().getUserId();
      const box = ui.root.querySelector('.soc-messages');
      const signature = messages.map(m => `${m.id}:${m.read_at || ''}`).join('|');
      if (box.dataset.signature !== signature) {
        const stayAtBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
        box.innerHTML = messages.length ? messages.map(m => `<div class="soc-message ${m.sender_id === ownId ? 'mine' : ''}"><span>${esc(m.text)}</span><small>${esc(timeOnly(m.created_at))}</small></div>`).join('') : '<div class="soc-empty"><p>Schreib die erste Nachricht.</p></div>';
        box.dataset.signature = signature;
        if (stayAtBottom || !box.dataset.loaded) box.scrollTop = box.scrollHeight;
        box.dataset.loaded = '1';
      }
      if (messages.some(m => m.receiver_id === ownId && !m.read_at)) ChatService.markRead(userId).catch(() => {});
    } catch (error) { toast(error.message, 'error'); }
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
      else if (action === 'open-profile-settings') { closePanel(); window.SpioniroAccountUI && window.SpioniroAccountUI.openSocial(); }
      else if (action === 'profile') openProfile(userId);
      else if (action === 'profile-back') { ui.profileId = null; renderUI(); }
      else if (action === 'add-friend') { await FriendService.sendRequest(userId); ui.searchResults = null; ui.searchQuery = ''; toast('Anfrage gesendet.', 'success'); await refresh({ silent: true }); }
      else if (action === 'accept-friend') { await FriendService.acceptRequest(button.dataset.id, userId); toast('Freundschaft angenommen.', 'success'); await refresh({ silent: true }); }
      else if (action === 'decline-friend') { await FriendService.declineRequest(button.dataset.id, userId); await refresh({ silent: true }); }
      else if (action === 'cancel-friend') { await FriendService.cancelRequest(button.dataset.id, userId); toast('Anfrage zurückgezogen.', 'success'); await refresh({ silent: true }); }
      else if (action === 'remove-friend') { if (confirm('Freund wirklich entfernen?')) { await FriendService.removeFriend(userId); ui.profileId = null; await refresh({ silent: true }); } }
      else if (action === 'invite') { await InviteService.sendInvite(userId); toast('Einladung gesendet.', 'success'); }
      else if (action === 'join') { const result = await LobbyJoinService.joinFriend(userId); location.href = safeJoinUrl(result.join_url); }
      else if (action === 'accept-invite') { const result = await InviteService.acceptInvite(button.dataset.id, userId); location.href = safeJoinUrl(result.join_url); }
      else if (action === 'decline-invite') { await InviteService.declineInvite(button.dataset.id, userId); await refresh({ silent: true }); }
      else if (action === 'chat') { await openChat(userId); }
      else if (action === 'close-chat') { closeChat(); }
    } catch (error) { toast(error.message, 'error'); }
    finally { button.disabled = false; }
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
    await ChatService.sendMessage(userId, text);
    await loadChat(userId);
  }

  function switchTab(name) {
    ui.tab = name; ui.profileId = null;
    ui.root.querySelectorAll('[data-soc-tab]').forEach(b => b.classList.toggle('on', b.dataset.socTab === name));
    renderUI();
  }

  function showNewestToast() {
    if (notificationsMuted) return;
    const invite = state.invites && state.invites[0];
    const note = state.notifications && state.notifications.find(n => !n.read_at);
    if (invite) showInvitePopup(invite);
    else if (note) toast(`${note.actor_name || 'Spioniro'}: ${notificationText(note.type)}`, 'info');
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
    card.innerHTML = `<div class="soc-invite-copy"><strong>Spieleinladung</strong><span><b>${esc(invite.display_name || invite.username || 'Ein Freund')}</b> lädt dich zu ${esc(gameName(invite.game_id))} ein.</span><div class="soc-invite-actions"><button type="button" data-decline>Ablehnen</button><button class="soc-primary" type="button" data-accept>Annehmen</button></div></div><button class="soc-popup-close" type="button" data-close aria-label="Einladung schließen">&times;</button>`;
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
    window.setTimeout(() => card.remove(), 15000);
  }

  function showRejoin(session) {
    const modal = document.createElement('div');
    modal.className = 'soc-rejoin soc-popup';
    modal.innerHTML = `<div role="dialog" aria-modal="true" aria-label="Laufendes Spiel gefunden"><button class="soc-popup-close" type="button" data-close aria-label="Meldung schließen">&times;</button><strong>Laufendes Spiel gefunden</strong><p>Du warst noch in ${esc(gameName(session.game_id))}.</p><div class="soc-popup-actions"><button type="button" data-leave>Verlassen</button><button class="soc-primary" type="button" data-rejoin>Wieder rein</button></div></div>`;
    document.body.appendChild(modal);
    const dismiss = async () => { rememberDismissedSession(session.join_url); await RejoinService.leaveSession().catch(() => {}); modal.remove(); };
    modal.querySelector('[data-close]').addEventListener('click', dismiss);
    modal.querySelector('[data-leave]').addEventListener('click', dismiss);
    modal.querySelector('[data-rejoin]').addEventListener('click', () => RejoinService.rejoinSession(session));
  }

  function identityName(user) { return esc(user.display_name || user.username || 'Spieler') + ' ' + badgesHtml(user.badges); }
  function badgesHtml(badges) {
    const renderer = window.SpioniroPlayerIdentity;
    if (renderer && renderer.badgesHtml) return renderer.badgesHtml(Array.isArray(badges) ? badges : []);
    return (badges || []).map(b => `<span class="soc-badge">${b === 'developer' ? 'DEV' : '✓'}</span>`).join('');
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
    NotificationService, LobbyJoinService, RejoinService,
    setGameContext, clearGameContext, buildJoinUrl, getGameContext: () => gameContext,
    refresh, open: openPanel, close: closePanel, openProfile, openChat, on,
    getState: () => state, games: GAMES,
  };
})();
