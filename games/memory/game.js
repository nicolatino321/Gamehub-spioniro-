(function () {
  'use strict';

  const FACE_EMOJI_CATS = {
    smileys: ['😀','😂','😍','😎','🤩','😜','🥳','😱','🤯','😈','👻','🤖','👽','🎃','😇','🥺','🤠','😋','🙃','😬'],
    animals: ['🐶','🐱','🐭','🐰','🦊','🐻','🐼','🐯','🦁','🐸','🐵','🐔','🦆','🦉','🐺','🦄','🐝','🦋','🐢','🐙','🦈','🐬','🐘','🦒','🦓','🦚','🦜','🦩','🐿','🦔'],
    food:    ['🍕','🍔','🌮','🍣','🍜','🍩','🎂','🍫','🍭','🍓','🍌','🍉','🍇','🥑','🌽','🧁','🥐','🍦','🥪','🍿','🍎','🍋','🥝','🥞','🍗','🌯','☕','🧋','🍺','🥩'],
    flags:   ['🇩🇪','🇺🇸','🇫🇷','🇯🇵','🇧🇷','🇮🇹','🇪🇸','🇬🇧','🇨🇳','🇷🇺','🇰🇷','🇮🇳','🇦🇺','🇨🇦','🇲🇽','🇵🇹','🇳🇱','🇸🇪','🇨🇭','🇵🇱'],
    objects: ['⚽','🏀','🎾','🏆','🥇','🎮','🎯','🎲','🧩','♟','🎸','🎹','🎺','🥁','🎨','🎭','🚀','✈️','🚗','🏎','⛵','🌈','⭐','🔥','💎','👑','🎩','🔮','🧲','🪄'],
  };
  let activeCats = new Set(['smileys','animals','food','flags','objects']);

  const EMOJI_CATS=[
    {id:'smileys',icon:'😀',label:'Smileys',emojis:['😀','😃','😄','😁','😅','😂','🤣','🙂','🙃','😉','😊','😇','🥰','😍','🤩','😘','😋','😛','😜','🤪','🤑','🤗','🤔','😐','😑','😶','😏','😒','🙄','😬','😪','😴','🥵','🥶','🤯','🤠','🥳','😎','🤓','😕','😮','😲','😳','🥺','😨','😰','😢','😭','😱','😡','😈','💀','👻','👽','🤖','🎃']},
    {id:'people',icon:'👋',label:'Menschen',emojis:['👋','✋','👌','✌️','🤞','👍','👎','✊','👏','🙌','🤝','🙏','💪','🧠','👀','🧑','👶','👦','👧','👨','👩','👴','👵','👮','🕵️','👷','🤴','👸','🧙','🧚','🧛','🧜','🧝','🧟','💃','🕺','🧘','👪']},
    {id:'animals',icon:'🐶',label:'Tiere',emojis:['🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🙈','🙉','🙊','🐔','🐧','🐦','🦆','🦅','🦉','🦇','🐺','🐴','🦄','🐝','🦋','🐌','🐞','🐢','🐍','🐙','🐬','🐳','🦈','🐊','🐘','🦒','🦓','🦚','🦜','🦢','🦩']},
    {id:'food',icon:'🍕',label:'Essen',emojis:['🍎','🍊','🍋','🍌','🍉','🍇','🍓','🍒','🍑','🥭','🍍','🥥','🥝','🍅','🥑','🌽','🥕','🍞','🧇','🥚','🥞','🥓','🍗','🌭','🍔','🍟','🍕','🌮','🌯','🍣','🍜','🍦','🍩','🍪','🎂','🍫','🍭','☕','🍵','🍺','🍷','🧋']},
    {id:'sports',icon:'⚽',label:'Sport',emojis:['⚽','🏀','🏈','⚾','🎾','🏐','🎱','🏓','🏸','⛳','🎣','🥊','🥋','🛹','⛸','🎿','🏋️','🤸','🏄','🏊','🚴','🏆','🥇','🥈','🥉','🎭','🎨','🎬','🎤','🎧','🎹','🥁','🎸','🎻','🎲','🎯','🎳','🎮','🕹','🧩','♟']},
    {id:'travel',icon:'🚀',label:'Reise',emojis:['🚗','🚕','🏎','🚑','🚒','🚲','✈️','🚀','🛸','🚁','⛵','🚢','🗺','🗽','🗼','🏰','🏟','🎡','🎢','⛲','🏖','🏝','🏜','🏕','⛰','🏔','🌋','🌃','🌈','🌊']},
    {id:'objects',icon:'💡',label:'Objekte',emojis:['💡','🔦','🔑','🎁','🎈','🎉','🎊','💎','💍','👑','🎩','🎓','🎒','💼','📱','💻','🖥','📷','🔍','📚','📖','💰','💳','✉️','📦','⚙','🔬','🔭','🚀','⚡','🌈','☀️','🌙','⭐','✨','🔥','❤️','🌊']},
  ];
  const EMOJI_FLAT = EMOJI_CATS.flatMap(c => c.emojis);

  let _emojiCb = null, _emojiCat = 'smileys';
  function openEmojiPicker(cb) {
    _emojiCb = cb;
    _renderEmojiPicker();
    $('overlayEmoji').classList.remove('hidden');
  }
  function _renderEmojiPicker() {
    const searchEl = $('emojiSearch');
    const q = (searchEl?.value || '').toLowerCase().trim();
    const tabs = $('emojiPickerTabs');
    if (tabs) {
      tabs.innerHTML = '';
      EMOJI_CATS.forEach(c => {
        const b = document.createElement('button');
        b.type = 'button';
        b.style.cssText = 'flex-shrink:0;width:40px;height:40px;border-radius:10px;border:2px solid transparent;background:var(--surface2);font-size:20px;cursor:pointer;touch-action:manipulation;transition:border-color .15s';
        b.textContent = c.icon; b.title = c.label;
        if (_emojiCat === c.id && !q) b.style.borderColor = 'var(--accent)';
        b.onclick = () => { _emojiCat = c.id; if (searchEl) searchEl.value = ''; _renderEmojiPicker(); };
        tabs.appendChild(b);
      });
    }
    const grid = $('emojiPickerGrid');
    if (!grid) return;
    grid.innerHTML = '';
    const list = q ? [...new Set(EMOJI_FLAT.filter(e => e.includes(q)))].slice(0, 80) : (EMOJI_CATS.find(c => c.id === _emojiCat) || EMOJI_CATS[0]).emojis;
    list.forEach(em => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'emoji-btn'; b.textContent = em;
      b.onclick = () => { if (_emojiCb) _emojiCb(em); $('overlayEmoji').classList.add('hidden'); };
      grid.appendChild(b);
    });
  }
  const PLAYER_COLORS = ['#7c5cfc','#ff5c7d','#5cf490','#ffba5a','#5cf4fc','#fc8c3c'];

  // ── State ─────────────────────────────────────────────────────────────────
  // Grid presets: [cols, rows]
  const GRID_PRESETS = { 'S': [6,4], 'M': [9,6], 'L': [12,8] };

  const state = {
    mode: 'offline',
    gridKey: 'S',
    gridCols: 4,
    gridRows: 4,
    players: [],
    currentPlayer: 0,
    cards: [],
    flipped: [],
    locked: false,
    foundPairs: 0,
    totalPairs: 0,
    inGame: false,
    isHost: false,
    lobbyCode: null,
    myName: '',
    myEmoji: '',
    channel: null,
    onlinePlayers: [],
    myId: null,
    myJoinedAt: 0,
    lockTimer: null,
    resolvingPair: null,
  };
  const transientLeaveTimers = new Map();
  const PRESENCE_GRACE_MS = 45000;

  const $ = id => document.getElementById(id);
  const lobbyEmoji = (value, seed) => window.SpioniroPlayerIdentity?.avatarFor
    ? window.SpioniroPlayerIdentity.avatarFor(value, seed)
    : (value || '🙂');

  // ── Screens ───────────────────────────────────────────────────────────────
  function showScreen(name) {
    ['screenLobby','screenWaiting','screenGame'].forEach(id => {
      const el = $(id);
      if (id === name) el.classList.remove('hidden');
      else el.classList.add('hidden');
    });
    const topbarStatus = document.querySelector('.memory-topbar-status');
    if (topbarStatus) topbarStatus.classList.toggle('hidden', name === 'screenGame');
    state.inGame = name === 'screenGame';
  }

  // ── Toast ─────────────────────────────────────────────────────────────────
  let toastTimer;
  function toast(msg, duration = 2200) {
    const el = $('memToast');
    clearTimeout(toastTimer);
    el.textContent = msg;
    el.classList.add('show');
    toastTimer = setTimeout(() => el.classList.remove('show'), duration);
  }

  // ── Overlay ───────────────────────────────────────────────────────────────
  function openOverlay(id) {
    const ov = $(id);
    ov.classList.add('show');
    requestAnimationFrame(() => requestAnimationFrame(() => ov.classList.add('visible')));
  }
  function closeOverlay(id) {
    $(id).classList.remove('show');
  }

  // ── Shuffle ───────────────────────────────────────────────────────────────
  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  // ── Lobby: Spieler-Liste ──────────────────────────────────────────────────
  function renderPlayerList() {
    const list = $('playerList');
    list.innerHTML = state.players.map((p, i) => `
      <div class="player-row">
        <div class="player-dot" style="background:${PLAYER_COLORS[i]}"></div>
        <input class="input" style="flex:1;padding:8px 10px;min-height:36px;font-size:14px"
          data-idx="${i}" value="${escHtml(p.name)}" maxlength="14" placeholder="Spieler ${i+1}">
        <button class="del-btn" data-rm="${i}" type="button">✕</button>
      </div>
    `).join('');
    list.querySelectorAll('[data-idx]').forEach(inp => {
      inp.addEventListener('input', () => {
        state.players[+inp.dataset.idx].name = inp.value || `Spieler ${+inp.dataset.idx + 1}`;
        savePlayersLocal();
      });
    });
    list.querySelectorAll('[data-rm]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.players.splice(+btn.dataset.rm, 1);
        renderPlayerList();
        savePlayersLocal();
      });
    });
  }

  function addPlayer(name) {
    if (!name.trim()) return;
    if (state.players.length >= 6) { toast('Maximal 6 Spieler'); return; }
    const i = state.players.length;
    state.players.push({ name: name.trim(), color: PLAYER_COLORS[i], score: 0 });
    renderPlayerList();
    savePlayersLocal();
    $('playerNameInput').value = '';
    $('playerNameInput').focus();
  }

  // ── Grid-Chip-Wiring ──────────────────────────────────────────────────────
  function setGridKey(key, containerId) {
    const preset = GRID_PRESETS[key];
    if (!preset) return;
    state.gridKey = key;
    [state.gridCols, state.gridRows] = preset;
    if (containerId) {
      $(containerId).querySelectorAll('.chip').forEach(c => c.classList.toggle('active', c.dataset.grid === key));
    }
    updateCatChipStates();
  }

  function wireGridChips(containerId, isOnline) {
    $(containerId).querySelectorAll('.chip[data-grid]').forEach(chip => {
      chip.addEventListener('click', () => {
        setGridKey(chip.dataset.grid, containerId);
        if (isOnline) broadcastSettings();
      });
    });
  }

  function availableEmojiCount(catsSet) {
    return [...catsSet].reduce((n, k) => n + (FACE_EMOJI_CATS[k] ? FACE_EMOJI_CATS[k].length : 0), 0);
  }

  function neededPairs() {
    return (state.gridCols * state.gridRows) / 2;
  }

  function updateCatChipStates() {
    const needed = neededPairs();
    ['themeCats','onlineThemeCats'].forEach(id => {
      const el = $(id);
      if (!el) return;
      el.querySelectorAll('.theme-cat').forEach(chip => {
        const cat = chip.dataset.cat;
        const isActive = activeCats.has(cat);
        chip.classList.toggle('active', isActive);
        // Prüfen ob diese Kategorie alleine (ohne andere) genug Emojis hätte
        const alone = availableEmojiCount(new Set([cat]));
        const withOthers = availableEmojiCount(activeCats);
        const wouldBeEmpty = isActive && (activeCats.size <= 1);
        const tooFewAlone = !isActive && alone < needed;
        const hint = chip.querySelector('.cat-hint');
        if (hint) hint.remove();
        if (tooFewAlone && availableEmojiCount(new Set([...activeCats, cat])) >= needed) {
          // Kann nur kombiniert genutzt werden
          const h = document.createElement('span');
          h.className = 'cat-hint';
          h.textContent = 'nur kombiniert';
          chip.appendChild(h);
        }
        chip.style.opacity = (wouldBeEmpty || (isActive && withOthers - (FACE_EMOJI_CATS[cat]?.length||0) < needed && activeCats.size <= 1)) ? '1' : '';
      });
    });
  }

  function wireCatChips(containerId, isOnline) {
    const el = $(containerId);
    if (!el) return;
    el.querySelectorAll('.theme-cat').forEach(chip => {
      chip.addEventListener('click', () => {
        const cat = chip.dataset.cat;
        if (activeCats.has(cat)) {
          // Deaktivieren nur erlaubt wenn danach noch genug Emojis vorhanden
          const remaining = new Set([...activeCats].filter(c => c !== cat));
          if (remaining.size === 0) { toast('Mindestens 1 Thema muss aktiv sein'); return; }
          if (availableEmojiCount(remaining) < neededPairs()) {
            toast('Zu wenige Emojis für dieses Format'); return;
          }
          activeCats.delete(cat);
        } else {
          activeCats.add(cat);
        }
        ['themeCats','onlineThemeCats'].forEach(id => {
          const c = $(id);
          if (c) c.querySelectorAll('.theme-cat').forEach(b => b.classList.toggle('active', activeCats.has(b.dataset.cat)));
        });
        updateCatChipStates();
        if (isOnline) broadcastSettings();
      });
    });
  }

  // ── LocalStorage ──────────────────────────────────────────────────────────
  function savePlayersLocal() {
    try { localStorage.setItem('mem_players', JSON.stringify(state.players.map(p => p.name))); } catch(_) {}
  }
  function loadPlayersLocal() {
    try {
      const saved = JSON.parse(localStorage.getItem('mem_players') || '[]');
      if (!Array.isArray(saved)) return;
      saved.slice(0, 6).forEach((name, i) => {
        if (name && typeof name === 'string')
          state.players.push({ name: name.slice(0, 14), color: PLAYER_COLORS[i], score: 0 });
      });
    } catch(_) {}
  }
  function saveOnlineNameLocal(name) {
    try { localStorage.setItem('mem_online_name', name); } catch(_) {}
  }
  function loadOnlineNameLocal() {
    try { return localStorage.getItem('mem_online_name') || ''; } catch(_) { return ''; }
  }
  // Name kommt aus dem Account (Anzeigename → Username); Gäste = gespeicherter
  // Name bzw. „Spieler". Umbenannt wird erst in der Lobby (kein Vorab-Feld).
  function getName() {
    const acc = window.SpioniroAccount;
    if (acc && acc.isLoggedIn && acc.isLoggedIn()) {
      return ((acc.getDisplayName && acc.getDisplayName()) || (acc.getUsername && acc.getUsername()) || 'Spieler').slice(0, 14);
    }
    return (loadOnlineNameLocal() || 'Spieler').slice(0, 14);
  }
  function saveOnlineEmojiLocal(em) {
    try { localStorage.setItem('mem_online_emoji', em); } catch(_) {}
  }
  function loadOnlineEmojiLocal() {
    const acc = window.SpioniroAccount;
    if (acc && acc.isLoggedIn && acc.isLoggedIn() && acc.getAvatar) return acc.getAvatar();
    return '';
  }

  function hasAccount() {
    const acc = window.SpioniroAccount;
    return !!(acc && acc.isLoggedIn && acc.isLoggedIn());
  }

  function syncSocialContext(status) {
    if (!window.SpioniroSocial || !state.lobbyCode) return;
    window.SpioniroSocial.setGameContext({
      gameId: 'memory', lobbyId: state.lobbyCode,
      joinUrl: window.SpioniroSocial.buildJoinUrl('memory', state.lobbyCode),
      status: status || 'IN_LOBBY', lateJoin: status !== 'IN_GAME',
      capacity: 8, size: state.onlinePlayers.length,
    });
  }

  // ── Init Lobby ────────────────────────────────────────────────────────────
  function initLobby() {
    state.players = [];
    loadPlayersLocal();
    setGridKey('S', 'gridChips');
    renderPlayerList();
    state.myEmoji = loadOnlineEmojiLocal();
    setMode('offline');
  }

  function setMode(mode) {
    state.mode = mode;
    const isOffline = mode === 'offline';
    $('chipOffline').classList.toggle('active', isOffline);
    $('chipOnline').classList.toggle('active', !isOffline);
    $('offlineSection').classList.toggle('hidden', !isOffline);
    $('onlineSection').classList.toggle('hidden', isOffline);
    $('btnOfflineStart').style.display = isOffline ? '' : 'none';
  }

  // ── Offline Start ─────────────────────────────────────────────────────────
  function startOfflineGame() {
    if (state.players.length < 2) { toast('Bitte mindestens 2 Spieler hinzufügen'); return; }
    state.players.forEach(p => { p.score = 0; });
    state.currentPlayer = 0;
    state.foundPairs = 0;
    state.flipped = [];
    state.locked = false;
    state.resolvingPair = null;
    clearPairLock();
    state.mode = 'offline';
    buildCards();
    showScreen('screenGame');
    renderGame();
  }

  // ── Karten ────────────────────────────────────────────────────────────────
  function buildCards() {
    const total = state.gridCols * state.gridRows;
    const numPairs = total / 2;
    const pool = shuffle([...Object.entries(FACE_EMOJI_CATS)
      .filter(([k]) => activeCats.has(k))
      .flatMap(([,v]) => v)]);
    if (pool.length < numPairs) { toast('Zu wenige Themen aktiv!'); return; }
    const chosen = pool.slice(0, numPairs);
    const pairs = shuffle([...chosen, ...chosen]);
    state.cards = pairs.map((emoji, i) => ({ id: i, emoji, flipped: false, matched: false }));
    state.totalPairs = numPairs;
  }

  // ── Game Render ───────────────────────────────────────────────────────────
  function renderGame() {
    renderPlayersBar();
    renderTurnBanner();
    renderGrid();
  }

  function renderPlayersBar() {
    $('playersBar').innerHTML = state.players.map((p, i) => `
      <div class="mem-player-chip${i === state.currentPlayer ? ' active' : ''}" style="--p-color:${p.color}">
        <div class="chip-dot" style="background:${p.color}"></div>
        <span class="chip-name">${escHtml(p.name)}</span>
        <span class="chip-score">${p.score}</span>
      </div>
    `).join('');
  }

  function renderTurnBanner() {
    const p = state.players[state.currentPlayer];
    const banner = $('turnBanner');
    banner.innerHTML = `<strong style="color:${p.color}">${escHtml(p.name)}</strong> ist dran`;
    banner.style.borderColor = p.color + '55';
    banner.style.background = p.color + '14';
  }

  // Spalten/Reihen je nach Viewport festlegen. Auf dem Handy (Hochformat)
  // nutzen wir die KÜRZERE Seite als Spaltenzahl → das Board wird hochkant
  // statt extrem breit, die Karten werden deutlich größer und füllen den
  // vertikalen Platz. Auf größeren/breiten Screens bleibt es Querformat.
  function applyGridShape() {
    const grid = $('memGrid');
    if (!grid) return;
    const lo = Math.min(state.gridCols, state.gridRows);
    const hi = Math.max(state.gridCols, state.gridRows);
    const portrait = window.matchMedia('(max-width: 600px)').matches;
    const displayCols = portrait ? lo : hi;
    const displayRows = portrait ? hi : lo;
    grid.dataset.cols = displayCols;
    grid.dataset.rows = displayRows;
    grid.style.gridTemplateColumns = `repeat(${displayCols},1fr)`;
  }

  function renderGrid() {
    const grid = $('memGrid');
    applyGridShape();
    grid.innerHTML = state.cards.map((card, idx) => `
      <div class="mem-card-wrap${card.flipped || card.matched ? ' flipped' : ''}${card.matched ? ' matched' : ''}" data-idx="${idx}">
        <div class="mem-card-inner">
          <div class="mem-card-back"></div>
          <div class="mem-card-front">${card.emoji}</div>
        </div>
      </div>
    `).join('');
    grid.querySelectorAll('.mem-card-wrap').forEach(el => {
      el.addEventListener('click', () => handleCardClick(+el.dataset.idx));
    });
  }

  // ── Karten-Logik ─────────────────────────────────────────────────────────
  function handleCardClick(idx) {
    if (state.locked) return;
    if (state.mode === 'online' && state.players[state.currentPlayer]?.id !== state.myId) return;
    const card = state.cards[idx];
    if (card.matched || card.flipped) return;
    if (state.flipped.length >= 2) return;

    card.flipped = true;
    state.flipped.push(idx);
    flipCardDOM(idx, true);
    if (state.mode === 'online') broadcastFlip(idx);
    if (state.flipped.length === 2) {
      state.locked = true;
      armPairLock(state.flipped[0], state.flipped[1]);
      setTimeout(() => checkMatch(), 900);
    }
  }

  function clearPairLock() {
    if (state.lockTimer) clearTimeout(state.lockTimer);
    state.lockTimer = null;
  }

  function sameOpenPair(a, b) {
    return state.flipped.length === 2
      && state.flipped.includes(a)
      && state.flipped.includes(b);
  }

  // Falls ein Broadcast verloren geht oder ein Tab kurz schläft, darf das
  // Board nicht für immer gesperrt bleiben. Das Paar ist deterministisch und
  // kann auf jedem Client nach kurzer Frist identisch aufgelöst werden.
  function armPairLock(a, b) {
    clearPairLock();
    state.lockTimer = setTimeout(() => {
      state.lockTimer = null;
      if (!state.locked || !sameOpenPair(a, b)) return;
      checkMatch(false);
    }, 2600);
  }

  function flipCardDOM(idx, up) {
    const el = $('memGrid').querySelector(`[data-idx="${idx}"]`);
    if (!el) return;
    if (up) el.classList.add('flipped');
    else    el.classList.remove('flipped');
  }

  function checkMatch(shouldBroadcast = state.mode === 'online') {
    if (state.flipped.length !== 2) {
      state.locked = false;
      state.resolvingPair = null;
      clearPairLock();
      return;
    }
    const [a, b] = state.flipped;
    const pairKey = [a, b].sort((x, y) => x - y).join(':');
    if (state.resolvingPair === pairKey) return;
    state.resolvingPair = pairKey;
    const ca = state.cards[a], cb = state.cards[b];
    if (!ca || !cb) { state.flipped = []; state.locked = false; state.resolvingPair = null; clearPairLock(); return; }
    if (ca.emoji === cb.emoji) {
      ca.matched = cb.matched = true;
      state.foundPairs++;
      state.players[state.currentPlayer].score++;
      markMatchedDOM(a); markMatchedDOM(b);
      state.flipped = [];
      state.locked = false;
      state.resolvingPair = null;
      clearPairLock();
      renderPlayersBar();
      toast(`${state.players[state.currentPlayer].name} hat ein Paar! 🎉`);
      if (shouldBroadcast) broadcastMatch(a, b);
      if (state.foundPairs === state.totalPairs) setTimeout(showResult, 600);
    } else {
      nopeDOMs(a, b);
      setTimeout(() => {
        ca.flipped = cb.flipped = false;
        flipCardDOM(a, false); flipCardDOM(b, false);
        state.flipped = [];
        state.locked = false;
        state.resolvingPair = null;
        clearPairLock();
        nextPlayer();
        if (shouldBroadcast) broadcastNoMatch(a, b);
      }, 500);
    }
  }

  function markMatchedDOM(idx) {
    const el = $('memGrid').querySelector(`[data-idx="${idx}"]`);
    if (el) el.classList.add('flipped', 'matched', 'locked');
  }

  function nopeDOMs(...idxs) {
    idxs.forEach(idx => {
      const el = $('memGrid').querySelector(`[data-idx="${idx}"]`);
      if (el) { el.classList.add('nope'); setTimeout(() => el.classList.remove('nope'), 420); }
    });
  }

  function nextPlayer() {
    if (!state.players.length) return;
    let attempts = 0;
    do {
      state.currentPlayer = (state.currentPlayer + 1) % state.players.length;
      attempts++;
    } while (state.players[state.currentPlayer].connected === false && attempts < state.players.length);
    renderPlayersBar();
    renderTurnBanner();
  }

  // ── Ergebnis ──────────────────────────────────────────────────────────────
  function showResult() {
    const sorted = [...state.players].sort((a, b) => b.score - a.score);
    const medals = ['🥇','🥈','🥉'];
    $('resultRanking').innerHTML = sorted.map((p, i) => `
      <div class="rank-row">
        <div class="rank-pos">${medals[i] || (i+1)}</div>
        <div class="rank-dot" style="background:${p.color}"></div>
        <div class="rank-name">${escHtml(p.name)}</div>
        <div class="rank-score">${p.score} Paare</div>
      </div>
    `).join('');
    const winner = sorted[0];
    const ties = sorted.filter(p => p.score === winner.score);
    $('resultSubline').textContent = ties.length > 1
      ? `Unentschieden! ${ties.map(p => p.name).join(' & ')}`
      : `${winner.name} gewinnt mit ${winner.score} Paaren!`;
    openOverlay('resultOverlay');
  }

  // ── Verlassen ─────────────────────────────────────────────────────────────
  function leaveGame() {
    clearPairLock();
    state.locked = false;
    state.resolvingPair = null;
    broadcastLeave();
    if (state.channel && supabase) supabase.removeChannel(state.channel);
    state.channel = null;
    if (window.SpioniroSocial) window.SpioniroSocial.clearGameContext();
    closeOverlay('resultOverlay');
    showScreen('screenLobby');
    initLobby();
  }

  // ── Online ────────────────────────────────────────────────────────────────
  let supabase = null;
  function getSupabase() {
    if (supabase) return supabase;
    const env = window.ENV || window.__SPIONIRO_ENV__;
    if (!env || !env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return null;
    supabase = window.supabase.createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY);
    return supabase;
  }
  function genCode() {
    return String(Math.floor(100000 + Math.random() * 900000));
  }
  function genId() { return Math.random().toString(36).slice(2, 10); }
  function getLobbyPlayerId(code) {
    const account = window.SpioniroAccount;
    const accountId = account && account.isLoggedIn && account.isLoggedIn() && account.getUserId
      ? account.getUserId()
      : null;
    if (accountId) return `account:${accountId}`;
    const key = `mem_player_${code}`;
    let id = '';
    try { id = localStorage.getItem(key) || ''; } catch (_) {}
    if (!id) {
      id = `guest:${genId()}`;
      try { localStorage.setItem(key, id); } catch (_) {}
    }
    return id;
  }
  function getLobbyJoinedAt(code, playerId, fresh) {
    const key = `mem_joined_${code}_${playerId}`;
    let joinedAt = 0;
    if (!fresh) {
      try { joinedAt = Number(localStorage.getItem(key)) || 0; } catch (_) {}
    }
    if (!joinedAt) {
      joinedAt = Date.now();
      try { localStorage.setItem(key, String(joinedAt)); } catch (_) {}
    }
    return joinedAt;
  }

  function syncHostControls() {
    const settings = $('hostSettings');
    if (settings) {
      settings.style.display = '';
      settings.querySelectorAll('.chip').forEach(chip => { chip.style.pointerEvents = state.isHost ? '' : 'none'; });
    }
    $('btnStartOnline').style.display = state.isHost ? '' : 'none';
    $('lobbyWaitMsg').style.display = state.isHost ? 'none' : '';
  }

  async function createLobby() {
    const sb = getSupabase();
    if (!sb) { toast('Kein Netz / keine Config'); return; }
    const name = getName();
    saveOnlineNameLocal(name);
    const code = genCode();
    state.lobbyCode = code;
    state.isHost = true;
    state.myId = getLobbyPlayerId(code);
    state.myJoinedAt = getLobbyJoinedAt(code, state.myId, true);
    state.myName = name;
    state.myEmoji = loadOnlineEmojiLocal();
    state.onlinePlayers = [{ id: state.myId, name: state.myName, emoji: state.myEmoji, score: 0, host: true, joinedAt: state.myJoinedAt }];
    $('waitingCode').textContent = code;
    syncHostControls();
    updateWaitingPlayers();
    showScreen('screenWaiting');
    joinChannel(code);
    syncSocialContext('IN_LOBBY');
  }

  async function joinLobby(code) {
    const sb = getSupabase();
    if (!sb) { toast('Kein Netz / keine Config'); return; }
    code = code.toUpperCase().trim();
    if (code.length !== 6) { toast('Code muss 6 Zeichen haben'); return; }
    const name = getName();
    saveOnlineNameLocal(name);
    state.lobbyCode = code;
    state.isHost = false;
    state.myId = getLobbyPlayerId(code);
    state.myJoinedAt = getLobbyJoinedAt(code, state.myId, false);
    state.myName = name;
    state.myEmoji = loadOnlineEmojiLocal();
    state.onlinePlayers = [{ id: state.myId, name: state.myName, emoji: state.myEmoji, score: 0, host: false, joinedAt: state.myJoinedAt }];
    $('waitingCode').textContent = code;
    syncHostControls();
    updateWaitingPlayers();
    showScreen('screenWaiting');
    joinChannel(code);
    syncSocialContext('IN_LOBBY');
    setTimeout(() => broadcastPresence(), 500);
  }

  function joinChannel(code) {
    const sb = getSupabase();
    if (!sb) return;
    try {
      const allChannels = sb.getChannels ? sb.getChannels() : [];
      allChannels.forEach(ch => { if (ch.topic && ch.topic.startsWith('memory:')) sb.removeChannel(ch); });
    } catch(_) {}
    if (state.channel) { try { sb.removeChannel(state.channel); } catch(_) {} }
    let subscribedOnce = false;
    state.channel = sb.channel(`memory:${code}`, {
      config: { broadcast: { self: false }, presence: { key: state.myId } },
    });
    state.channel
      .on('broadcast', { event: 'presence' }, ({ payload }) => handlePresence(payload))
      .on('presence', { event: 'sync' }, syncPresenceState)
      .on('broadcast', { event: 'leave' }, ({ payload }) => handleRemoteLeave(payload))
      .on('broadcast', { event: 'host-change' }, ({ payload }) => applyHostChange(payload && payload.hostId))
      .on('presence', { event: 'leave' }, ({ leftPresences }) => {
        (leftPresences || []).forEach(presence => scheduleRemoteLeave(presence.id || presence.playerId));
      })
      .on('broadcast', { event: 'settings' }, ({ payload }) => { if (!state.isHost) applyOnlineSettings(payload); })
      .on('broadcast', { event: 'start' }, ({ payload }) => applyGameStart(payload))
      .on('broadcast', { event: 'state-request' }, ({ payload }) => {
        if (state.inGame && payload && payload.playerId !== state.myId) sendGameState(payload.playerId);
      })
      .on('broadcast', { event: 'state-sync' }, ({ payload }) => {
        if (payload && payload.targetId === state.myId) applyGameState(payload);
      })
      .on('broadcast', { event: 'flip' }, ({ payload }) => { if (payload.playerId !== state.myId) remoteFlip(payload.idx, payload.playerId); })
      .on('broadcast', { event: 'match' }, ({ payload }) => { if (payload.playerId !== state.myId) remoteMatch(payload.a, payload.b, payload.playerIdx, payload.playerId); })
      .on('broadcast', { event: 'nomatch' }, ({ payload }) => { if (payload.playerId !== state.myId) remoteNoMatch(payload.a, payload.b); })
      .subscribe(status => {
        if (status !== 'SUBSCRIBED') return;
        if (subscribedOnce) {
          state.isHost = false;
          state.onlinePlayers.forEach(player => { if (player.id === state.myId) player.host = false; });
          state.players.forEach(player => { if (player.id === state.myId) player.host = false; });
          syncHostControls();
        }
        subscribedOnce = true;
        if (state.channel.track) {
          state.channel.track({
            id: state.myId,
            playerId: state.myId,
            name: state.myName,
            emoji: state.myEmoji,
            joinedAt: state.myJoinedAt,
            host: state.isHost,
          });
        }
        broadcastPresence();
        [350, 1000, 2200].forEach(delay => setTimeout(broadcastPresence, delay));
        if (!state.inGame) {
          state.channel.send({ type: 'broadcast', event: 'state-request', payload: { playerId: state.myId } });
        }
      });
  }

  function broadcastLeave() {
    if (!state.channel) return;
    try { state.channel.send({ type: 'broadcast', event: 'leave', payload: { id: state.myId } }); } catch(_) {}
  }

  function handleRemoteLeave(payload) {
    if (!payload || !payload.id || payload.id === state.myId) return;
    clearTimeout(transientLeaveTimers.get(payload.id));
    transientLeaveTimers.delete(payload.id);
    const leaving = state.onlinePlayers.find(p => p.id === payload.id);
    if (!leaving) return;
    state.onlinePlayers = state.onlinePlayers.filter(p => p.id !== payload.id);
    if (state.inGame) {
      const player = state.players.find(p => p.id === payload.id);
      if (player) {
        player.connected = false;
        player.host = false;
      }
      if (state.players[state.currentPlayer] && state.players[state.currentPlayer].connected === false) nextPlayer();
      renderPlayersBar();
      renderTurnBanner();
      toast('Ein Spieler hat das Spiel verlassen.');
    } else {
      updateWaitingPlayers();
    }
    if (leaving.host || !state.onlinePlayers.some(player => player.host)) electHost();
  }

  function scheduleRemoteLeave(playerId) {
    if (!playerId || playerId === state.myId || transientLeaveTimers.has(playerId)) return;
    transientLeaveTimers.set(playerId, setTimeout(() => {
      transientLeaveTimers.delete(playerId);
      handleRemoteLeave({ id: playerId });
    }, PRESENCE_GRACE_MS));
  }

  function broadcastPresence() {
    if (!state.channel) return;
    state.channel.send({
      type: 'broadcast',
      event: 'presence',
      payload: {
        id: state.myId,
        name: state.myName,
        emoji: state.myEmoji,
        host: state.isHost,
        joinedAt: state.myJoinedAt,
      },
    });
  }

  function syncPresenceState() {
    if (!state.channel || !state.channel.presenceState) return;
    const presence = state.channel.presenceState() || {};
    Object.values(presence).forEach(entries => {
      (Array.isArray(entries) ? entries : [entries]).forEach(entry => {
        if (!entry) return;
        handlePresence({
          id: entry.id || entry.playerId,
          name: entry.name,
          emoji: entry.emoji,
          host: entry.host,
          joinedAt: entry.joinedAt,
        });
      });
    });
  }

  function handlePresence(payload) {
    if (!payload || !payload.id || payload.id === state.myId) return;
    clearTimeout(transientLeaveTimers.get(payload.id));
    transientLeaveTimers.delete(payload.id);
    const hasHost = state.onlinePlayers.some(player => player.host);
    const existing = state.onlinePlayers.find(p => p.id === payload.id);
    if (!existing) {
      state.onlinePlayers.push({
        id: payload.id,
        name: payload.name,
        emoji: payload.emoji || '',
        host: !hasHost && !!payload.host,
        score: 0,
        joinedAt: Number(payload.joinedAt) || Date.now(),
      });
    } else {
      existing.name = payload.name;
      existing.emoji = payload.emoji || '';
      existing.joinedAt = Number(payload.joinedAt) || existing.joinedAt;
      if (!hasHost || existing.host) existing.host = !!payload.host;
    }
    const gamePlayer = state.players.find(player => player.id === payload.id);
    if (gamePlayer) {
      gamePlayer.connected = true;
      gamePlayer.name = payload.name || gamePlayer.name;
    }
    updateWaitingPlayers();
    if (state.isHost) { broadcastSettings(); broadcastPresence(); }
    if (state.inGame && payload.id !== state.myId) sendGameState(payload.id);
  }

  function applyHostChange(hostId, announce) {
    if (!hostId) return;
    state.onlinePlayers.forEach(player => { player.host = player.id === hostId; });
    state.players.forEach(player => { player.host = player.id === hostId; });
    const becameHost = !state.isHost && hostId === state.myId;
    state.isHost = hostId === state.myId;
    syncHostControls();
    updateWaitingPlayers();
    if (state.inGame) renderPlayersBar();
    if (announce || becameHost) toast(becameHost ? 'Du bist jetzt Host.' : 'Ein neuer Host wurde bestimmt.');
  }

  function electHost() {
    const current = state.onlinePlayers.find(player => player.host);
    if (current) { applyHostChange(current.id); return; }
    const next = [...state.onlinePlayers].sort((a, b) =>
      (Number(a.joinedAt) || 0) - (Number(b.joinedAt) || 0) || String(a.id).localeCompare(String(b.id)))[0];
    if (!next) return;
    applyHostChange(next.id, true);
    if (next.id === state.myId && state.channel) {
      state.channel.send({ type: 'broadcast', event: 'host-change', payload: { hostId: next.id } });
      broadcastPresence();
    }
  }

  let _renderWaitingPending = false, _renderWaitingDebounce = null;
  function updateWaitingPlayers() {
    const active = document.activeElement;
    if (active && active.classList.contains('inline-input')) {
      _renderWaitingPending = true;
      clearTimeout(_renderWaitingDebounce);
      _renderWaitingDebounce = setTimeout(() => { if (_renderWaitingPending) { _renderWaitingPending = false; updateWaitingPlayers(); } }, 1200);
      return;
    }
    _renderWaitingPending = false;
    const container = $('waitingPlayers');
    container.innerHTML = '';
    if (!state.onlinePlayers.length) {
      container.innerHTML = '<p style="font-size:13px;color:var(--muted);text-align:center;padding:12px 0">Warte auf Mitspieler…</p>';
      return;
    }
    const sorted = [...state.onlinePlayers].sort((a, b) => a.id === state.myId ? -1 : b.id === state.myId ? 1 : 0);
    sorted.forEach((p, i) => {
      const isMe = p.id === state.myId;
      const row = document.createElement('div');
      row.className = 'online-player-row';
      const avatar = document.createElement('div');
      avatar.className = 'avatar';
      avatar.textContent = lobbyEmoji(p.emoji, p.id || p.name);
      avatar.style.border = '2px solid ' + (isMe ? 'var(--accent)' : 'var(--border2)');
      // Name
      const info = document.createElement('div');
      info.style.flex = '1';
      if (isMe && !hasAccount()) {
        const inp = document.createElement('input');
        inp.className = 'inline-input';
        inp.value = state.myName || '';
        inp.placeholder = 'Dein Name';
        inp.maxLength = 14;
        inp.oninput = () => { state.myName = inp.value; };
        const commit = () => {
          const n = (inp.value || '').trim() || 'Spieler';
          state.myName = n;
          saveOnlineNameLocal(n);
          const mp = state.onlinePlayers.find(q => q.id === state.myId);
          if (mp) mp.name = n;
          broadcastPresence();
        };
        inp.addEventListener('blur', commit);
        inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } });
        info.appendChild(inp);
      } else {
        info.textContent = p.name || state.myName || 'Spieler';
        info.style.fontWeight = '500';
        info.style.fontSize = '15px';
      }
      row.append(avatar, info);
      if (isMe) { const yc = document.createElement('span'); yc.className = 'you-chip'; yc.textContent = 'Du'; row.appendChild(yc); }
      if (p.host) { const hc = document.createElement('span'); hc.className = 'host-chip'; hc.textContent = 'Host'; row.appendChild(hc); }
      container.appendChild(row);
    });
  }

  function broadcastSettings() {
    if (!state.channel || !state.isHost) return;
    state.channel.send({ type: 'broadcast', event: 'settings', payload: { gridKey: state.gridKey, cats: [...activeCats] } });
  }

  function applyOnlineSettings(payload) {
    setGridKey(payload.gridKey || 'S', 'onlineGridChips');
    if (Array.isArray(payload.cats)) {
      activeCats = new Set(payload.cats);
      ['themeCats','onlineThemeCats'].forEach(id => {
        const c = $(id);
        if (c) c.querySelectorAll('.theme-cat').forEach(b => b.classList.toggle('active', activeCats.has(b.dataset.cat)));
      });
    }
  }

  function sendGameState(targetId) {
    if (!state.channel || !state.inGame || !targetId) return;
    state.channel.send({
      type: 'broadcast',
      event: 'state-sync',
      payload: {
        targetId,
        gridKey: state.gridKey,
        gridCols: state.gridCols,
        gridRows: state.gridRows,
        players: state.players,
        cards: state.cards,
        currentPlayer: state.currentPlayer,
        foundPairs: state.foundPairs,
        flipped: state.flipped,
      },
    });
  }

  function applyGameState(payload) {
    if (!Array.isArray(payload.cards) || !Array.isArray(payload.players)) return;
    state.gridKey = payload.gridKey || 'S';
    state.gridCols = payload.gridCols || 4;
    state.gridRows = payload.gridRows || 4;
    state.players = payload.players.map(player => ({ ...player, connected: player.connected !== false }));
    state.cards = payload.cards.map((card, i) => ({
      id: Number.isFinite(card.id) ? card.id : i,
      emoji: card.emoji,
      flipped: !!card.flipped,
      matched: !!card.matched,
    }));
    state.currentPlayer = Math.max(0, Math.min(Number(payload.currentPlayer) || 0, state.players.length - 1));
    state.foundPairs = Number(payload.foundPairs) || state.cards.filter(card => card.matched).length / 2;
    state.totalPairs = state.cards.length / 2;
    state.flipped = Array.isArray(payload.flipped) ? payload.flipped.slice(0, 2) : [];
    state.locked = state.flipped.length === 2;
    state.resolvingPair = null;
    if (state.locked) armPairLock(state.flipped[0], state.flipped[1]);
    else clearPairLock();
    state.mode = 'online';
    const me = state.players.find(player => player.id === state.myId);
    state.isHost = !!(me && me.host);
    syncHostControls();
    showScreen('screenGame');
    syncSocialContext('IN_GAME');
    renderGame();
    toast('Laufende Runde wiederhergestellt');
  }

  function startOnlineGame() {
    if (!state.isHost) return;
    buildCards();
    const serialized = state.cards.map(c => c.emoji);
    state.players = state.onlinePlayers.map((p, i) => ({
      name: p.name,
      color: PLAYER_COLORS[i % PLAYER_COLORS.length],
      score: 0,
      id: p.id,
      host: !!p.host,
      joinedAt: p.joinedAt,
      connected: true,
    }));
    state.currentPlayer = 0;
    state.foundPairs = 0;
    state.flipped = [];
    state.locked = false;
    state.resolvingPair = null;
    clearPairLock();
    state.mode = 'online';
    state.channel.send({ type: 'broadcast', event: 'start', payload: { cards: serialized, players: state.players, gridKey: state.gridKey, gridCols: state.gridCols, gridRows: state.gridRows } });
    showScreen('screenGame');
    syncSocialContext('IN_GAME');
    renderGame();
  }

  function applyGameStart(payload) {
    state.gridKey = payload.gridKey || 'S';
    state.gridCols = payload.gridCols || 4;
    state.gridRows = payload.gridRows || 4;
    state.players = payload.players.map(player => ({ ...player, connected: player.connected !== false }));
    state.cards = payload.cards.map((emoji, i) => ({ id: i, emoji, flipped: false, matched: false }));
    state.totalPairs = state.cards.length / 2;
    state.currentPlayer = 0;
    state.foundPairs = 0;
    state.flipped = [];
    state.locked = false;
    state.resolvingPair = null;
    clearPairLock();
    state.mode = 'online';
    showScreen('screenGame');
    syncSocialContext('IN_GAME');
    renderGame();
  }

  function broadcastFlip(idx) {
    if (!state.channel) return;
    state.channel.send({ type: 'broadcast', event: 'flip', payload: { idx, playerId: state.myId } });
  }
  function broadcastMatch(a, b) {
    if (!state.channel) return;
    state.channel.send({ type: 'broadcast', event: 'match', payload: { a, b, playerIdx: state.currentPlayer, playerId: state.myId } });
  }
  function broadcastNoMatch(a, b) {
    if (!state.channel) return;
    state.channel.send({ type: 'broadcast', event: 'nomatch', payload: { a, b, playerId: state.myId } });
  }

  function remoteFlip(idx, playerId) {
    const current = state.players[state.currentPlayer];
    if (!current || current.id !== playerId || !Number.isInteger(idx)) return;
    const card = state.cards[idx];
    if (!card || card.matched || card.flipped || state.flipped.includes(idx) || state.flipped.length >= 2) return;
    state.cards[idx].flipped = true;
    state.flipped.push(idx);
    flipCardDOM(idx, true);
    if (state.flipped.length === 2) {
      state.locked = true;
      armPairLock(state.flipped[0], state.flipped[1]);
    }
  }
  function remoteMatch(a, b, playerIdx, playerId) {
    if (!state.cards[a] || !state.cards[b]) return;
    if (state.cards[a].matched && state.cards[b].matched) {
      state.locked = false;
      state.resolvingPair = null;
      clearPairLock();
      return;
    }
    const resolvedPlayerIdx = state.players.findIndex(player => player.id === playerId);
    const scoreIdx = resolvedPlayerIdx >= 0 ? resolvedPlayerIdx : playerIdx;
    state.cards[a].matched = state.cards[b].matched = true;
    state.foundPairs++;
    if (state.players[scoreIdx]) state.players[scoreIdx].score++;
    markMatchedDOM(a); markMatchedDOM(b);
    state.flipped = [];
    state.locked = false;
    state.resolvingPair = null;
    clearPairLock();
    renderPlayersBar();
    if (state.foundPairs === state.totalPairs) setTimeout(showResult, 600);
  }
  function remoteNoMatch(a, b) {
    if (!sameOpenPair(a, b) || !state.cards[a] || !state.cards[b]) return;
    const pairKey = [a, b].sort((x, y) => x - y).join(':');
    if (state.resolvingPair === pairKey) return;
    state.resolvingPair = pairKey;
    nopeDOMs(a, b);
    setTimeout(() => {
      state.cards[a].flipped = state.cards[b].flipped = false;
      flipCardDOM(a, false); flipCardDOM(b, false);
      state.flipped = [];
      state.locked = false;
      state.resolvingPair = null;
      clearPairLock();
      nextPlayer();
    }, 500);
  }

  // ── Button-Wiring ─────────────────────────────────────────────────────────

  // ← Zurück (übernimmt auch Lobby-Verlassen)
  $('btnBackTop').addEventListener('click', () => {
    if (state.inGame) {
      openOverlay('leaveOverlay');
    } else if (!$('screenWaiting').classList.contains('hidden')) {
      broadcastLeave();
      if (state.channel && supabase) supabase.removeChannel(state.channel);
      state.channel = null;
      if (window.SpioniroSocial) window.SpioniroSocial.clearGameContext();
      showScreen('screenLobby');
    } else {
      window.location.href = '../../';
    }
  });

  $('btnLeaveConfirm').addEventListener('click', () => { closeOverlay('leaveOverlay'); leaveGame(); });
  $('btnLeaveCancel').addEventListener('click', () => closeOverlay('leaveOverlay'));

  // Code anklicken → kopieren
  $('waitingCode').addEventListener('click', () => {
    const code = $('waitingCode').textContent.trim();
    navigator.clipboard?.writeText(code).then(() => toast('Code kopiert ✓')).catch(() => toast(code));
  });

  // Emoji-Picker
  $('emojiSearch').addEventListener('input', _renderEmojiPicker);
  $('btnCloseEmoji').addEventListener('click', () => $('overlayEmoji').classList.add('hidden'));
  $('overlayEmoji').addEventListener('click', e => { if (e.target === $('overlayEmoji')) $('overlayEmoji').classList.add('hidden'); });

  // Grid-Chips
  wireGridChips('gridChips', false);
  wireGridChips('onlineGridChips', true);
  wireCatChips('themeCats', false);
  wireCatChips('onlineThemeCats', true);
  updateCatChipStates();

  // Spieler hinzufügen
  $('btnAddPlayer').addEventListener('click', () => addPlayer($('playerNameInput').value));
  $('playerNameInput').addEventListener('keydown', e => { if (e.key === 'Enter') addPlayer(e.target.value); });

  // Modus-Chips
  $('chipOffline').addEventListener('click', () => setMode('offline'));
  $('chipOnline').addEventListener('click', () => setMode('online'));

  // Offline starten
  $('btnOfflineStart').addEventListener('click', startOfflineGame);

  // Online Lobby
  $('btnCreateLobby').addEventListener('click', createLobby);
  $('btnJoinLobby').addEventListener('click', () => joinLobby($('joinCodeInput').value));
  $('joinCodeInput').addEventListener('input', e => {
    e.target.value = e.target.value.replace(/[^0-9]/g, '');
  });
  $('joinCodeInput').addEventListener('keydown', e => { if (e.key === 'Enter') joinLobby(e.target.value); });

  $('btnStartOnline').addEventListener('click', startOnlineGame);

  window.addEventListener('pagehide', () => {
    if (!state.channel || !state.lobbyCode) return;
    broadcastLeave();
    try { if (state.channel.untrack) state.channel.untrack(); } catch (_) {}
  });

  const requestedJoin = new URLSearchParams(location.search).get('join');
  if (requestedJoin && /^\d{6}$/.test(requestedJoin)) {
    setMode('online');
    $('joinCodeInput').value = requestedJoin;
    setTimeout(() => joinLobby(requestedJoin), 350);
  }

  $('btnPlayAgain').addEventListener('click', () => {
    closeOverlay('resultOverlay');
    if (state.mode === 'offline') startOfflineGame();
    else if (state.isHost) startOnlineGame();
    else toast('Nur der Host kann neu starten');
  });
  $('btnResultLobby').addEventListener('click', () => {
    closeOverlay('resultOverlay');
    leaveGame();
  });

  // ── Hilfsfunktionen ───────────────────────────────────────────────────────
  function escHtml(s) {
    return String(s || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  // Board-Form bei Rotation/Resize anpassen (Karten bleiben, nur Spaltenzahl)
  let _gridResizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(_gridResizeTimer);
    _gridResizeTimer = setTimeout(applyGridShape, 150);
  });

  // Account-Wechsel live übernehmen (Name folgt dem Anzeigenamen, solange der
  // Spieler ihn nicht in der Lobby manuell überschrieben hat).
  if (window.SpioniroAccount && window.SpioniroAccount.onChange) {
    window.SpioniroAccount.onChange(snap => {
      if (snap && snap.display_name) {
        state.myName = snap.display_name.slice(0, 14);
        state.myEmoji = lobbyEmoji(snap.avatar, snap.user_id || snap.username || state.myId);
        const me = state.onlinePlayers.find(player => player.id === state.myId);
        if (me) {
          me.name = state.myName;
          me.emoji = state.myEmoji;
          broadcastPresence();
          updateWaitingPlayers();
        }
      }
    });
  }

  // ── Init ──────────────────────────────────────────────────────────────────
  if (window.HubOnline) window.HubOnline.mountPill('hubOnlinePill');
  initLobby();
})();
