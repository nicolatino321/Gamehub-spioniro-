(function () {
  'use strict';

  // ── Kartenmotive: eigene SVGs statt Emojis ─────────────────────────────
  // Schlüssel (werden auch online synchronisiert):
  //   fc:<ausdruck>  Smiley · av:<avatar>  Tier · sh:<form>:<farbe>  Form
  //   fl:<land>      Flagge · ic:<icon>    Symbol
  const MEM_K = '#150f2b';
  const MEM_COL = ['#ff5fa2', '#ffd23f', '#3ddc84', '#3fa7ff', '#9b6bff', '#ff8f3d', '#2ee6c9', '#ff4d5e'];
  const MEM_FACES = {
    smile:  { c: '#ffd23f', e: 'dot', m: 'smile' }, grin: { c: '#ffc23f', e: 'dot', m: 'grin' }, wink: { c: '#ffd23f', e: 'wink', m: 'smile' },
    laugh:  { c: '#ffd23f', e: 'happy', m: 'laugh' }, love: { c: '#ffb3cf', e: 'heart', m: 'smile' }, cool: { c: '#ffd23f', e: 'shades', m: 'smirk' },
    tongue: { c: '#ffd23f', e: 'dot', m: 'tongue' }, wow: { c: '#ffe27a', e: 'big', m: 'o' }, sad: { c: '#9fd8ff', e: 'dot', m: 'frown', x: 'sadbrow' },
    cry:    { c: '#9fd8ff', e: 'closed', m: 'frown', x: 'tear' }, angry: { c: '#ff8a8a', e: 'dot', m: 'flat', x: 'angrybrow' },
    sleepy: { c: '#c9b8ff', e: 'closed', m: 'small', x: 'zzz' }, dizzy: { c: '#b8f0c8', e: 'x', m: 'zig' }, stars: { c: '#ffd23f', e: 'star', m: 'grin' },
    nerd:   { c: '#ffd23f', e: 'glasses', m: 'teeth' }, devil: { c: '#b18cff', e: 'dot', m: 'smirk', x: 'horns' }, kiss: { c: '#ffc2d8', e: 'wink', m: 'kiss' },
    shy:    { c: '#ffd9b8', e: 'happy', m: 'small', x: 'blush' }, sick: { c: '#a8e6a1', e: 'dot', m: 'flat', x: 'mask' }, party: { c: '#ffd23f', e: 'happy', m: 'smile', x: 'hat' },
  };
  function memFaceSvg(k) {
    const f = MEM_FACES[k] || MEM_FACES.smile, K = MEM_K, st = `stroke="${K}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"`;
    const eye = { dot: x => `<circle cx="${x}" cy="27" r="3.6" fill="${K}"/>`, big: x => `<circle cx="${x}" cy="27" r="6" fill="#fff" ${st}/><circle cx="${x}" cy="28" r="2.6" fill="${K}"/>`,
      happy: x => `<path d="M${x - 5} 29q5-7 10 0" fill="none" ${st}/>`, closed: x => `<path d="M${x - 5} 28h10" ${st}/>`,
      heart: x => `<path d="M${x} 32l-6-6a3.4 3.4 0 0 1 6-3.5 3.4 3.4 0 0 1 6 3.5z" fill="#ff4d5e" stroke="${K}" stroke-width="2"/>`,
      x: x => `<path d="M${x - 4} 23l8 8M${x + 4} 23l-8 8" ${st}/>`, star: x => `<path d="M${x} 20.5l2 4.6 5 .5-3.7 3.4 1 4.9-4.3-2.5-4.3 2.5 1-4.9-3.7-3.4 5-.5z" fill="#ff8f3d" stroke="${K}" stroke-width="1.8"/>` };
    let eyes;
    if (f.e === 'wink') eyes = eye.dot(23) + `<path d="M36 28q5-6 10 0" fill="none" ${st}/>`;
    else if (f.e === 'shades') eyes = `<path d="M13 23h38" ${st}/><path d="M15 23h14v4q0 6-7 6t-7-6zM35 23h14v4q0 6-7 6t-7-6z" fill="${K}"/>`;
    else if (f.e === 'glasses') eyes = `<circle cx="23" cy="27" r="7" fill="#fff" ${st}/><circle cx="41" cy="27" r="7" fill="#fff" ${st}/><path d="M30 27h4" ${st}/><circle cx="23" cy="28" r="2.5" fill="${K}"/><circle cx="41" cy="28" r="2.5" fill="${K}"/>`;
    else eyes = eye[f.e](23) + eye[f.e](41);
    const mouth = { smile: `<path d="M23 39q9 9 18 0" fill="none" ${st}/>`, grin: `<path d="M21 37h22q-2 12-11 12t-11-12z" fill="#fff" ${st}/>`,
      laugh: `<path d="M20 36h24q-2 14-12 14t-12-14z" fill="#ff7a8a" ${st}/>`, smirk: `<path d="M24 42q8 3 16-4" fill="none" ${st}/>`,
      tongue: `<path d="M23 39q9 8 18 0" fill="none" ${st}/><path d="M29 43v4a3 3 0 0 0 6 0v-4" fill="#ff7a8a" ${st} stroke-width="2.4"/>`,
      o: `<ellipse cx="32" cy="43" rx="5" ry="6" fill="${K}"/>`, frown: `<path d="M23 46q9-8 18 0" fill="none" ${st}/>`, flat: `<path d="M24 43h16" ${st}/>`,
      small: `<path d="M28 42q4 3 8 0" fill="none" ${st}/>`, zig: `<path d="M22 43l4-3 4 3 4-3 4 3 4-3" fill="none" ${st}/>`,
      teeth: `<path d="M22 38h20q-1 9-10 9t-10-9z" fill="#fff" ${st}/><path d="M29 38v4M35 38v4" ${st} stroke-width="2"/>`,
      kiss: `<path d="M30 38q5 1 2 4 4 1 0 5" fill="none" ${st}/><path d="M44 36l3-3 3 3-3 3z" fill="#ff4d5e" stroke="${K}" stroke-width="1.6"/>` }[f.m];
    const extra = { sadbrow: `<path d="M17 19l9 3M47 19l-9 3" ${st}/>`, angrybrow: `<path d="M16 19l10 5M48 19l-10 5" ${st}/>`,
      tear: `<path d="M44 33q-3 5 0 7 3-2 0-7z" fill="#3fa7ff" stroke="${K}" stroke-width="1.8"/>`, zzz: `<path d="M46 8h7l-7 7h7" fill="none" ${st} stroke-width="2.4"/>`,
      horns: `<path d="M16 14l-2-9 8 5M48 14l2-9-8 5" fill="#ff4d5e" ${st}/>`, blush: `<ellipse cx="17" cy="36" rx="4" ry="2.5" fill="#ff7aa8" opacity=".7"/><ellipse cx="47" cy="36" rx="4" ry="2.5" fill="#ff7aa8" opacity=".7"/>`,
      mask: `<path d="M16 37h32v7q-16 7-32 0z" fill="#fff" ${st}/><path d="M16 39l-5-3M48 39l5-3" ${st} stroke-width="2"/>`,
      hat: `<path d="M24 12L32-4l8 16z" fill="#3fa7ff" ${st}/><circle cx="32" cy="-4" r="3" fill="#ffd23f" stroke="${K}" stroke-width="2"/>` }[f.x] || '';
    return `<svg viewBox="0 -6 64 70" aria-hidden="true"><circle cx="32" cy="32" r="24" fill="${f.c}" ${st}/>${eyes}${mouth}${extra}</svg>`;
  }
  const MEM_FLAGS = {
    de: ['h', ['#111', '#dd0000', '#ffce00']], fr: ['v', ['#0055a4', '#fff', '#ef4135']], it: ['v', ['#009246', '#fff', '#ce2b37']],
    nl: ['h', ['#ae1c28', '#fff', '#21468b']], at: ['h', ['#ed2939', '#fff', '#ed2939']], be: ['v', ['#111', '#fae042', '#ed2939']],
    ie: ['v', ['#169b62', '#fff', '#ff883e']], pl: ['h', ['#fff', '#dc143c']], ua: ['h', ['#0057b7', '#ffd700']], ru: ['h', ['#fff', '#0039a6', '#d52b1e']],
    es: ['h', ['#c60b1e', '#ffc400', '#ffc400', '#c60b1e']], hu: ['h', ['#ce2939', '#fff', '#477050']], ro: ['v', ['#002b7f', '#fcd116', '#ce1126']],
    bg: ['h', ['#fff', '#00966e', '#d62612']], ee: ['h', ['#0072ce', '#111', '#fff']], lt: ['h', ['#fdb913', '#006a44', '#c1272d']],
    lu: ['h', ['#ed2939', '#fff', '#00a1de']], co: ['h', ['#fcd116', '#fcd116', '#003893', '#ce1126']], se: ['x', ['#006aa7', '#fecc00']],
    dk: ['x', ['#c8102e', '#fff']], fi: ['x', ['#fff', '#002f6c']], no: ['x', ['#ba0c2f', '#fff', '#00205b']], ch: ['p', ['#da291c', '#fff']], jp: ['o', ['#fff', '#bc002d']],
  };
  function memFlagSvg(k) {
    const def = MEM_FLAGS[k] || MEM_FLAGS.de, [type, c] = def;
    const W = 60, H = 42, x0 = 2, y0 = 11;
    let body = '';
    if (type === 'h') { const h = H / c.length; c.forEach((col, i) => { body += `<rect x="${x0}" y="${y0 + i * h}" width="${W}" height="${h + .3}" fill="${col}"/>`; }); }
    else if (type === 'v') { const w = W / c.length; c.forEach((col, i) => { body += `<rect x="${x0 + i * w}" y="${y0}" width="${w + .3}" height="${H}" fill="${col}"/>`; }); }
    else if (type === 'x') { body = `<rect x="${x0}" y="${y0}" width="${W}" height="${H}" fill="${c[0]}"/><rect x="${x0 + 17}" y="${y0}" width="9" height="${H}" fill="${c[1]}"/><rect x="${x0}" y="${y0 + 16.5}" width="${W}" height="9" fill="${c[1]}"/>` +
      (c[2] ? `<rect x="${x0 + 19.5}" y="${y0}" width="4" height="${H}" fill="${c[2]}"/><rect x="${x0}" y="${y0 + 19}" width="${W}" height="4" fill="${c[2]}"/>` : ''); }
    else if (type === 'p') { body = `<rect x="${x0}" y="${y0}" width="${W}" height="${H}" fill="${c[0]}"/><path d="M28 21h8v7h7v8h-7v7h-8v-7h-7v-8h7z" fill="${c[1]}"/>`; }
    else { body = `<rect x="${x0}" y="${y0}" width="${W}" height="${H}" fill="${c[0]}"/><circle cx="32" cy="32" r="11" fill="${c[1]}"/>`; }
    return `<svg viewBox="0 0 64 64" aria-hidden="true"><defs><clipPath id="mf-${k}"><rect x="${x0}" y="${y0}" width="${W}" height="${H}" rx="6"/></clipPath></defs><g clip-path="url(#mf-${k})">${body}</g><rect x="${x0}" y="${y0}" width="${W}" height="${H}" rx="6" fill="none" stroke="${MEM_K}" stroke-width="3"/></svg>`;
  }
  const MEM_SHAPES = {
    circle: '<circle cx="32" cy="32" r="20"/>', square: '<rect x="13" y="13" width="38" height="38" rx="7"/>', triangle: '<path d="M32 10l23 40H9z"/>',
    star: '<path d="M32 8l7 15 16 2-12 11 3 16-14-8-14 8 3-16L9 25l16-2z"/>', heart: '<path d="M32 53S10 40 10 24a11 11 0 0 1 22-4 11 11 0 0 1 22 4c0 16-22 29-22 29z"/>',
    diamond: '<path d="M32 8l22 24-22 24-22-24z"/>', hexagon: '<path d="M32 8l21 12v24L32 56 11 44V20z"/>', moon: '<path d="M44 48A20 20 0 1 1 38 12a16 16 0 1 0 6 36z"/>',
    drop: '<path d="M32 8s18 20 18 31a18 18 0 0 1-36 0C14 28 32 8 32 8z"/>', plus: '<path d="M25 10h14v15h15v14H39v15H25V39H10V25h15z"/>',
  };
  function memShapeSvg(k) {
    const [, name, ci] = k.split(':');
    return `<svg viewBox="0 0 64 64" aria-hidden="true"><g fill="${MEM_COL[Number(ci) % MEM_COL.length]}" stroke="${MEM_K}" stroke-width="3.5" stroke-linejoin="round">${MEM_SHAPES[name] || MEM_SHAPES.circle}</g></svg>`;
  }
  const MEM_ICONS = ['ball', 'trophy', 'medal', 'gamepad', 'target', 'dice', 'puzzle', 'pawn', 'music', 'palette', 'rocket', 'plane', 'car', 'ship', 'rainbow',
    'fire', 'gem', 'crown', 'crystal', 'wand', 'camera', 'bell', 'gift', 'key', 'anchor', 'bulb', 'cup', 'pizza', 'cake', 'balloon'];
  // Flaggen-Emojis (Regional-Indicator-Paare) kann die Emoji-Schrift unter
  // Windows nicht darstellen → als eigene SVG-Flagge zeichnen.
  function memFlagIso(k) {
    const cps = [...k].map(c => c.codePointAt(0));
    if (cps.length !== 2 || !cps.every(c => c >= 0x1F1E6 && c <= 0x1F1FF)) return '';
    return cps.map(c => String.fromCharCode(c - 0x1F1E6 + 97)).join('');
  }
  function isoToFlagEmoji(iso) { return [...iso.toUpperCase()].map(c => String.fromCodePoint(0x1F1E6 + c.charCodeAt(0) - 65)).join(''); }
  function memFace(key) {
    const k = String(key || '');
    const iso = memFlagIso(k);
    if (iso && MEM_FLAGS[iso]) return memFlagSvg(iso);
    if (k.startsWith('fc:')) return memFaceSvg(k.slice(3));
    if (k.startsWith('av:')) return window.SpioniroAvatars ? window.SpioniroAvatars.svg(k.slice(3), 'mem-av') : '';
    if (k.startsWith('fl:')) return memFlagSvg(k.slice(3));
    if (k.startsWith('sh:')) return memShapeSvg(k);
    if (k.startsWith('ic:')) {
      const n = k.slice(3), i = Math.max(0, MEM_ICONS.indexOf(n));
      return `<span class="mem-ic" style="color:${MEM_COL[i % MEM_COL.length]}">${window.SpioniroIcons ? window.SpioniroIcons.svg(n) : ''}</span>`;
    }
    // Emoji-Motive: U+FE0F erzwingt die farbige Emoji-Darstellung (♟, 🐿, 🏎 … wären sonst
    // schwarz-weiße Textzeichen bzw. unsichtbar). Die Kontur (CSS .mem-emo) hält helle Motive
    // wie 🦈, 🐘, 🐰 auf der hellen Karte sichtbar.
    const vs = k && !k.includes('️') && !k.includes('‍') ? k + '️' : k;
    return `<span class="mem-emo">${escHtml(vs)}</span>`;
  }
  // Kartenmotive: wieder Emojis (Stand vor dem Redesign). Die Karten-Fronten
  // tragen .c-no-emoji, damit icons.js sie nicht durch SVGs ersetzt. Die Werte
  // werden unverändert online synchronisiert; ältere Präfix-Schlüssel (fc:/av:/…)
  // von Spielern mit altem Cache rendert memFace() weiterhin als SVG.
  const FACE_EMOJI_CATS = {
    smileys: ['😀','😂','😍','😎','🤩','😜','🥳','😱','🤯','😈','👻','🤖','👽','🎃','😇','🥺','🤠','😋','🙃','😬'],
    animals: ['🐶','🐱','🐭','🐰','🦊','🐻','🐼','🐯','🦁','🐸','🐵','🐔','🦆','🦉','🐺','🦄','🐝','🦋','🐢','🐙','🦈','🐬','🐘','🦒','🦓','🦚','🦜','🦩','🐿','🦔'],
    food:    ['🍕','🍔','🌮','🍣','🍜','🍩','🎂','🍫','🍭','🍓','🍌','🍉','🍇','🥑','🌽','🧁','🥐','🍦','🥪','🍿','🍎','🍋','🥝','🥞','🍗','🌯','☕','🧋','🍺','🥩'],
    // Nur Flaggen, die memFlagSvg zeichnen kann (gut unterscheidbar, überall sichtbar)
    flags:   ['de','fr','it','nl','at','be','ie','pl','ua','es','hu','ro','bg','ee','lt','co','se','dk','fi','no','ch','jp'].map(isoToFlagEmoji),
    objects: ['⚽','🏀','🎾','🏆','🥇','🎮','🎯','🎲','🧩','♟','🎸','🎹','🎺','🥁','🎨','🎭','🚀','✈️','🚗','🏎','⛵','🌈','⭐','🔥','💎','👑','🎩','🔮','🧲','🪄'],
  };

  let activeCats = new Set(['smileys','animals','food','flags','objects']);

  // Avatar-Auswahl: eigene SVG-Avatare (icons.js); Wert = Stellvertreter-Emoji (kompatibel mit Online-Räumen)
  const EMOJI_CATS=[{id:'avatars',icon:'',label:'Avatare',emojis:((window.SpioniroAvatars&&window.SpioniroAvatars.list)||[]).map(a=>a.emoji)}];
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
    const list = q ? [...new Set(EMOJI_FLAT.filter(e => e.includes(q) || ((window.SpioniroAvatars && window.SpioniroAvatars.name(e)) || '').toLowerCase().includes(q)))].slice(0, 80) : (EMOJI_CATS.find(c => c.id === _emojiCat) || EMOJI_CATS[0]).emojis;
    list.forEach(em => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'emoji-btn c-av-pick'; b.innerHTML = window.SpioniroAvatars ? window.SpioniroAvatars.svg(em) : em; b.title = window.SpioniroAvatars ? window.SpioniroAvatars.name(em) : '';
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
    state.turnToastFor = -1;
    renderPlayersBar();
    renderTurnBanner();
    renderGrid();
  }

  function renderPlayersBar() {
    $('playersBar').innerHTML = state.players.map((p, i) => `
      <div class="mem-player-chip${i === state.currentPlayer ? ' active' : ''}" style="--p-color:${p.color}">
        <div class="chip-dot" style="background:${p.color}"></div>
        <span class="chip-name"${window.SpioniroPlayerIdentity?.profileAttrs(p) || ''}>${escHtml(p.name)}</span>
        <span class="chip-score">${p.score}</span>
      </div>
    `).join('');
  }

  // Online: unten kurz „Du bist dran“, sobald der Zug zu dir wechselt (der aktive Spieler ist oben umkreist)
  function renderTurnBanner() {
    const p = state.players[state.currentPlayer];
    const mine = state.mode === 'online' && p && p.id === state.myId;
    if (mine && state.turnToastFor !== state.currentPlayer) toast('Du bist dran');
    state.turnToastFor = mine ? state.currentPlayer : -1;
  }

  // Spielfeld nutzt die ganze Gerätegröße: Kartengröße aus dem verfügbaren
  // Platz (Breite UND Höhe bis zum unteren Rand) berechnen. Hoch- oder
  // Querformat des Rasters wird so gewählt, dass die Karten größer werden.
  function applyGridShape() {
    const grid = $('memGrid');
    if (!grid) return;
    const lo = Math.min(state.gridCols, state.gridRows);
    const hi = Math.max(state.gridCols, state.gridRows);
    const wrap = grid.parentElement;
    const gap = window.innerWidth < 600 ? 7 : 10;
    const availW = Math.max(160, (wrap && wrap.clientWidth) || window.innerWidth - 32);
    const top = grid.getBoundingClientRect().top;
    const sa = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sa-bottom')) || 0;
    const visible = top > 0 && top < window.innerHeight;
    const availH = Math.max(160, window.innerHeight - (visible ? top : 170) - 26 - sa);
    const fit = (cols, rows) => Math.floor(Math.min((availW - gap * (cols - 1)) / cols, (availH - gap * (rows - 1)) / rows));
    const sPortrait = fit(lo, hi), sLandscape = fit(hi, lo);
    const portrait = sPortrait > sLandscape;
    const displayCols = portrait ? lo : hi;
    const displayRows = portrait ? hi : lo;
    const size = Math.max(28, Math.min(190, portrait ? sPortrait : sLandscape));
    grid.dataset.cols = displayCols;
    grid.dataset.rows = displayRows;
    grid.style.gridTemplateColumns = `repeat(${displayCols},${size}px)`;
    grid.style.gap = gap + 'px';
    grid.style.width = (displayCols * size + gap * (displayCols - 1)) + 'px';
    grid.style.maxWidth = 'none';
    grid.style.setProperty('--card', size + 'px');
  }

  function renderGrid() {
    const grid = $('memGrid');
    applyGridShape();
    requestAnimationFrame(applyGridShape);
    grid.innerHTML = state.cards.map((card, idx) => `
      <div class="mem-card-wrap${card.flipped || card.matched ? ' flipped' : ''}${card.matched ? ' matched' : ''}" data-idx="${idx}">
        <div class="mem-card-inner">
          <div class="mem-card-back"></div>
          <div class="mem-card-front c-no-emoji">${memFace(card.emoji)}</div>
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
        <div class="rank-name"${window.SpioniroPlayerIdentity?.profileAttrs(p) || ''}>${escHtml(p.name)}</div>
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
  // Raumcode vom Server: 6 Zeichen, nie doppelt (supabase/schema/63_room_codes.sql)
  async function genCode(sb) {
    const { data, error } = await sb.rpc('room_code_new', { p_game: 'memory' });
    if (error || !data) throw new Error((error && error.message) || 'Kein Raumcode erhalten');
    return String(data);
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
    let code;
    try { code = await genCode(sb); } catch (e) { toast('Lobby konnte nicht erstellt werden: ' + e.message); return; }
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
          // Vorher blieb der Raum nach einem Reconnect des Hosts ohne Host (niemand wählte neu) – Start/Revanche
          // waren dann für alle gesperrt. Nach dem Presence-Abgleich wird deterministisch neu gewählt.
          scheduleElect();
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
    if (!state.onlinePlayers.some(player => player.host)) scheduleElect();   // Host hat seinen Anspruch verloren (z. B. Reconnect)
  }

  // Kurz warten, bis alle Presence-Meldungen da sind; dann wählen alle dasselbe Ergebnis (frühester Beitritt)
  let electTimer = null;
  function scheduleElect() {
    clearTimeout(electTimer);
    electTimer = setTimeout(() => {
      electTimer = null;
      if (!state.channel || state.onlinePlayers.some(player => player.host)) return;
      try { window.SpioniroMpDebug && window.SpioniroMpDebug.log('memory', 'elect', { players: state.onlinePlayers.length }); } catch (_) {}
      electHost();
    }, 1500);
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
      window.SpioniroPlayerIdentity?.decorateLobby(row,p,info,avatar);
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
  $('btnBackTop').addEventListener('click', async () => {
    if (state.inGame) {
      openOverlay('leaveOverlay');
    } else if (!$('screenWaiting').classList.contains('hidden')) {
      const ok = await window.SpioniroUI.confirm({ title: 'Lobby verlassen?', text: 'Du kehrst zur Startseite zurück. Über den Code kannst du wieder beitreten.', ok: 'Verlassen', cancel: 'Bleiben' });
      if (!ok || $('screenWaiting').classList.contains('hidden')) return;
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
    const v = e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (v !== e.target.value) e.target.value = v;
  });
  $('joinCodeInput').addEventListener('keydown', e => { if (e.key === 'Enter') joinLobby(e.target.value); });

  $('btnStartOnline').addEventListener('click', startOnlineGame);

  window.addEventListener('pagehide', () => {
    if (!state.channel || !state.lobbyCode) return;
    broadcastLeave();
    try { if (state.channel.untrack) state.channel.untrack(); } catch (_) {}
  });

  const requestedJoin = new URLSearchParams(location.search).get('join');
  if (requestedJoin && /^[A-Za-z0-9]{6}$/.test(requestedJoin)) {
    $('joinCodeInput').value = requestedJoin.toUpperCase();
    // Online nur mit Account: ohne Konto erst Hinweis, nach Anmeldung direkt in die Lobby.
    const goJoin = () => { setMode('online'); $('joinCodeInput').value = requestedJoin; joinLobby(requestedJoin); };
    setTimeout(() => window.SpioniroOnlineGate ? window.SpioniroOnlineGate.run(goJoin) : goJoin(), 350);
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
