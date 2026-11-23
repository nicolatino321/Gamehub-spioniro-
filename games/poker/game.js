/**
 * game.js – Poker: Startmenü, Bot-Match, Online-Lobby (Code), Spieltisch.
 *
 * Modi
 *  • solo:  Bot-Match – alles läuft lokal (engine.js + bots.js).
 *  • host:  Ersteller einer Online-Lobby. Führt das Spiel, steuert Bots, verteilt den öffentlichen Stand
 *           (Broadcast) und die eigenen Karten jedes Gastes verschlüsselt (net.js).
 *  • guest: schickt nur Absichten („act“ mit Zugnummer) und zeigt den Stand des Hosts.
 * Die Darstellung ist für alle Modi gleich: render(view) mit einer öffentlichen Ansicht (PokerHoldem.publicView).
 * Elemente am Tisch werden nur einmal erzeugt und danach gezielt geändert – kein Flackern bei jeder Meldung.
 */
(function () {
  'use strict';
  const E = window.PokerHoldem, Bots = window.PokerBots, Net = window.PokerNet;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = n => (window.SpioniroIcons && window.SpioniroIcons.svg ? window.SpioniroIcons.svg(n) : '');
  const sfx = n => { try { window.SpioniroUI && window.SpioniroUI.sfx(n); } catch (_) {} };
  const fmt = n => Number(n || 0).toLocaleString('de-DE');
  const params = new URLSearchParams(location.search);
  // Online (Tisch erstellen/beitreten) ist noch nicht freigegeben: Schalter für Entwicklung/Tests (?online=1 oder localStorage sp-poker-online = 1)
  let ONLINE = false;
  try { ONLINE = params.get('online') === '1' || localStorage.getItem('sp-poker-online') === '1'; } catch (_) {}
  const FAST = params.get('fast') === '1';      // nur für Tests: kürzere Pausen zwischen den Händen
  const LS = {
    get(k, d) { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : Object.assign({}, d, v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
  };
  const setText = (el, t) => { if (el && el.textContent !== String(t)) el.textContent = t; };
  const setHtml = (el, h) => { if (el && el.__h !== h) { el.__h = h; el.innerHTML = h; return true; } return false; };
  const toggle = (el, cls, on) => { if (el && el.classList.contains(cls) !== !!on) el.classList.toggle(cls, !!on); };
  const show = (el, on) => { if (el && el.hidden === !!on) el.hidden = !on; };
  function toast(msg, ms) { const t = $('toast'); t.textContent = msg; t.classList.add('is-on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('is-on'), ms || 2600); }
  const modal = (id, on) => { const m = $(id); if (m) m.classList.toggle('is-open', !!on); };

  /* ───────── Identität ───────── */
  const myId = (() => { let id = ''; try { id = sessionStorage.getItem('pkId') || ''; } catch (_) {} if (!id) { id = 'p' + Math.random().toString(36).slice(2, 10); try { sessionStorage.setItem('pkId', id); } catch (_) {} } return id; })();
  const acc = () => window.SpioniroAccount;
  function myName() { const a = acc(); const n = a && a.getDisplayName && a.getDisplayName(); return String(n || 'Spieler').slice(0, 16); }
  /* Poker gibt es nur mit Konto: Der Name kommt vom Konto, ein Namensfeld gibt es nicht. Ohne Anmeldung öffnet jeder
     Einstieg (Bot-Match, Match erstellen, Beitreten, Einladungslink) den Hinweis „Du brauchst einen Account“. */
  const loggedIn = () => !!(acc() && acc().isLoggedIn && acc().isLoggedIn());
  const credsPending = () => { const a = acc(); try { return !!(a && a.getUsername && a.getCode && a.getUsername() && a.getCode() && !a.isLoggedIn()); } catch (_) { return false; } };
  const t0 = Date.now();
  function whenAccountReady(fn, n) {
    if (!credsPending() || Date.now() - t0 > 5000 || (n || 0) > 80) { fn(); return; }     // Login wird noch aus dem Cache/vom Server wiederhergestellt
    setTimeout(() => whenAccountReady(fn, (n || 0) + 1), 80);
  }
  /** fn nur mit Konto ausführen; sonst Anmelden/Registrieren anbieten und danach fn. */
  function gate(fn, invite) {
    whenAccountReady(() => {
      if (loggedIn()) { fn(); return; }
      const ui = window.SpioniroAccountUI;
      const text = invite ? 'Du wurdest an einen Poker-Tisch eingeladen. Melde dich an oder registriere dich – danach geht es direkt an den Tisch.'
        : 'Poker spielst du mit deinem Konto – so musst du keinen Namen eingeben. Melde dich an oder registriere dich, danach geht es direkt los.';
      const again = () => setTimeout(() => { syncGateHint(); fn(); }, 60);
      if (ui && ui.requireAccount) ui.requireAccount({ title: 'Poker nur mit Account', text, onSuccess: again });
      else status('Poker geht nur mit Account – bitte anmelden.', true);
    });
  }
  /** Hinweis im Menü, solange man nicht angemeldet ist. */
  function syncGateHint() {
    const el = $('homeStatus');
    if (mode !== 'none' || !el) return;
    if (loggedIn()) { if (el.dataset.gate) { el.dataset.gate = ''; setText(el, ''); el.classList.remove('error'); } return; }
    if (!el.textContent || el.dataset.gate) { el.dataset.gate = '1'; setText(el, 'Poker geht nur mit Account – tippe auf einen Knopf zum Anmelden.'); el.classList.remove('error'); }
  }
  function myAvatar() { const a = acc(); return (a && a.getAvatar && a.getAvatar()) || ''; }

  /* ───────── Einstellungen ───────── */
  const CFG0 = { start: 1000, blinds: 10, blindUp: 10, goal: 0, bots: 3, lvl: 1, turn: 30 };
  const soloCfg = LS.get('pkSolo', Object.assign({}, CFG0));
  const lobbyCfg = LS.get('pkLobby', Object.assign({}, CFG0, { bots: 0 }));
  const OPT = {
    start: [[500, '500'], [1000, '1.000'], [2000, '2.000'], [5000, '5.000']],
    blinds: [[10, '5/10'], [20, '10/20'], [50, '25/50']],
    blindUp: [[0, 'Nie'], [10, 'alle 10 Hände'], [5, 'alle 5 Hände']],
    goal: [[0, 'Bis zum Sieg'], [20, '20 Hände'], [40, '40 Hände']],
    lvl: [[0, 'Locker'], [1, 'Normal'], [2, 'Stark']],
    turn: [[20, '20 s'], [30, '30 s'], [60, '60 s']],
  };
  const chips = (key, label, extra) => Object.assign({ key, label, kind: 'chips', options: OPT[key] }, extra || {});
  const engineCfg = c => ({ start: Number(c.start) || 1000, bb: Number(c.blinds) || 10, sb: Math.max(1, Math.floor((Number(c.blinds) || 10) / 2)), blindUp: Number(c.blindUp) || 0, hands: Number(c.goal) || 0 });

  /* ───────── Zustand ───────── */
  let mode = 'none';                 // 'solo' | 'host' | 'guest'
  let G = null;                      // Engine-Zustand (solo/host)
  let ST = null;                     // Online-Raum (host: eigener, guest: empfangen)
  let ch = null;                     // Realtime-Kanal
  let myKeys = null;                 // ECDH-Schlüssel
  const peerKeys = {};               // host: id → AES-Schlüssel
  let hostKey = null;                // guest: AES-Schlüssel zum Host
  const sealed = {};                 // host: 'hand:id' → Box
  let myHole = { hand: 0, cards: null };
  let pending = null;                // guest: Aktion bis zur Bestätigung wiederholen
  let paused = false;
  let offset = 0;                    // guest: Uhrversatz zum Host
  const D = { next: 0, botAt: 0, botFor: -1, ro: 0 };   // Ablaufsteuerung (nur Host/Solo)
  const rand = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; };

  /* ═════════ Bildschirme ═════════ */
  function screen(name) {
    document.querySelectorAll('.mp-screen').forEach(s => { s.hidden = s.dataset.screen !== name; });
    const inGame = name === 'game';
    $('game').classList.toggle('hidden', !inGame);
    document.body.classList.toggle('in-game', inGame);
    if (!inGame) { modal('end', false); modal('menu', false); }
  }

  /* ═════════ Ablauf (Solo + Host) ═════════ */
  function seatList(players, cfg) {
    const humans = players.map(p => ({ id: p.id, name: p.name, av: p.av || '' }));
    const n = Math.max(0, Math.min(6 - humans.length, Number(cfg.bots) || 0));
    const bots = Bots.names(n, humans.map(h => h.name)).map((name, i) => ({ id: 'bot' + i, name, bot: true, lvl: Number(cfg.lvl) || 0, av: 'robot' }));
    const all = humans.concat(bots);
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = all[i]; all[i] = all[j]; all[j] = t; }
    return all;
  }
  function newGame(players, cfg) {
    G = E.create(engineCfg(cfg), seatList(players, cfg));
    G.cfg.turn = Number(cfg.turn) || 30;
    D.next = 0; D.botFor = -1; D.ro = 0;
    for (const o of [dealt, revealed, prevBet]) for (const k in o) delete o[k];
    lastHandSeen = 0; lastBoardN = 0; lastPhase = ''; resultKey = '';
    E.startHand(G, rand);
    changed();
  }
  /** Spiel vorantreiben: Bots, Zeitlimit, Aufdecken, nächste Hand. */
  function drive() {
    if (!G || paused || (mode !== 'solo' && mode !== 'host')) return;
    const t = Date.now();
    if (G.over) return;
    if (G.phase === 'done') {
      if (!D.next) { D.next = t + (Object.keys(G.shown || {}).length ? 6000 : 3800) * (FAST ? 0.2 : 1); G.doneAt = t; G.nextAt = D.next; changed(); }
      if (t >= D.next) {
        D.next = 0;
        const me = G.seats.find(s => s.id === myId);
        if (mode === 'solo' && me && me.stack <= 0) E.finish(G);     // Bot-Match: ausgeschieden → Ergebnis statt Zuschauen
        else E.startHand(G, rand);
        changed();
      }
      return;
    }
    if (G.runout) {
      if (!D.ro) D.ro = t + 900;
      if (t >= D.ro) { D.ro = t + 1300; E.runout(G); changed(); }
      return;
    }
    D.ro = 0;
    const s = G.seats[G.cur];
    if (!s) return;
    if (s.bot) {
      if (D.botFor !== G.seq) { D.botFor = G.seq; D.botAt = t + 650 + rand() * 900; return; }
      if (t < D.botAt) return;
      const a = Bots.decide(E.publicView(G, s.id), s.id, rand);
      if (!E.act(G, s.id, a)) E.timeoutAct(G);
      changed();
      return;
    }
    // Mensch: Zeitlimit (online) bzw. weg (Verbindung verloren)
    const away = mode === 'host' && s.id !== myId && ch && !ch.present(s.id);
    const limit = away ? 5000 : mode === 'host' ? (G.cfg.turn || 30) * 1000 : 0;
    if (limit && t - G.turnAt > limit) { E.timeoutAct(G); changed(); }
  }
  setInterval(drive, 150);

  /** Nach jeder Änderung: neu zeichnen (+ online verteilen). */
  function changed() {
    if (mode === 'host') publish();
    render();
  }

  /* ═════════ Online: Host ═════════ */
  let beat = 0;
  function bump() {
    if (!ST || !ch) return;
    ST.v++; ST.now = Date.now(); beat = Date.now();
    ch.send('state', ST);
  }
  function publish() {
    if (!ST) return;
    ST.game = G ? E.publicView(G, null) : null;
    ST.priv = {};
    if (G && G.hand) {
      for (const s of G.seats) {
        const box = sealed[G.hand + ':' + s.id];
        if (box) ST.priv[s.id] = box;
      }
      sealHoles();
    }
    bump();
  }
  let sealing = false;
  async function sealHoles() {
    if (sealing || !G) return;
    sealing = true;
    let added = false;
    try {
      for (const s of G.seats) {
        const k = G.hand + ':' + s.id;
        if (s.bot || s.id === myId || sealed[k] || !peerKeys[s.id] || !G.hole[s.id]) continue;
        sealed[k] = await Net.seal(await peerKeys[s.id], { hand: G.hand, cards: G.hole[s.id] });
        added = true;
      }
    } catch (e) { console.warn('[poker] Verschlüsseln fehlgeschlagen', e); }
    sealing = false;
    if (added) publish();
  }
  async function createRoom() {
    if (!Net.available()) { toast('Online-Modus ist hier nicht verfügbar.'); return; }
    status('Tisch wird erstellt …');
    try {
      myKeys = myKeys || await Net.keys();
      for (let attempt = 0; attempt < 4; attempt++) {
        const code = String(10000 + Math.floor(rand() * 90000));
        ch = await Net.open(code, myId, { onState: () => {}, onMsg: hostHandle, onPresence: onPresence });
        await new Promise(r => setTimeout(r, 700));
        if (ch.others().length) { await ch.close(); ch = null; continue; }      // Code schon belegt
        mode = 'host';
        ST = { v: 1, code, host: myId, hostPk: myKeys.pub, phase: 'lobby', players: [{ id: myId, name: myName(), av: myAvatar() }], cfg: Object.assign({}, lobbyCfg), kicked: [], game: null, priv: {} };
        clearInterval(createRoom.hb); createRoom.hb = setInterval(() => { if (mode === 'host' && Date.now() - beat > 2500) bump(); }, 1000);
        bump();
        status('');
        screen('lobby'); renderLobby();
        history.replaceState(null, '', '?join=' + code);
        syncSocial();
        return;
      }
      throw new Error('Kein freier Tisch-Code gefunden. Versuch es nochmal.');
    } catch (e) { mode = 'none'; status(e.message || 'Tisch konnte nicht erstellt werden.', true); }
  }
  function hostHandle(m) {
    if (mode !== 'host' || !ST || !m || !m.from) return;
    const inRoom = ST.players.some(p => p.id === m.from);
    if (m.t === 'hello') {
      if (ST.kicked.includes(m.from)) { ch.send('msg', { t: 'reject', to: m.from, reason: 'Du wurdest vom Tisch entfernt.' }); return; }
      const name = String(m.name || 'Gast').slice(0, 16), av = String(m.av || '').slice(0, 80);
      if (m.pk && m.pk.x && m.pk.y) {
        const fresh = !peerKeys[m.from] || peerKeys[m.from].x !== m.pk.x;
        if (fresh) { const pr = myKeys.derive(m.pk); pr.x = m.pk.x; peerKeys[m.from] = pr; for (const k in sealed) if (k.endsWith(':' + m.from)) delete sealed[k]; }
      }
      if (inRoom) {
        ST.players.forEach(p => { if (p.id === m.from) { p.name = name; p.av = av; } });
        if (G) { const s = G.seats.find(x => x.id === m.from); if (s) s.away = false; }
        publish(); return;
      }
      if (ST.phase !== 'lobby') { ch.send('msg', { t: 'reject', to: m.from, reason: 'An diesem Tisch läuft schon ein Spiel.' }); return; }
      if (ST.players.length >= 6) { ch.send('msg', { t: 'reject', to: m.from, reason: 'Der Tisch ist voll (6 Plätze).' }); return; }
      ST.players.push({ id: m.from, name, av });
      sfx('pop'); publish(); renderLobby(); syncSocial();
      return;
    }
    if (!inRoom) return;
    if (m.t === 'act' && G && ST.phase === 'game') {
      if (m.seq !== G.seq) { bump(); return; }                     // veraltet/doppelt: Stand erneut senden
      if (E.act(G, m.from, m.a || {})) changed(); else bump();
      return;
    }
    if (m.t === 'leave') {
      if (ST.phase === 'lobby') { ST.players = ST.players.filter(p => p.id !== m.from); publish(); renderLobby(); syncSocial(); }
      else if (G) { const s = G.seats.find(x => x.id === m.from); if (s) { s.away = true; toast(s.name + ' hat den Tisch verlassen.'); } changed(); }
    }
  }
  function hostStart() {
    if (mode !== 'host' || !ST || ST.phase !== 'lobby') return;
    const humans = ST.players.filter(p => p.id === myId || ch.present(p.id));
    if (humans.length + (Number(ST.cfg.bots) || 0) < 2) { lobbyUi.status('Mindestens 2 Spieler – lade jemanden ein oder füge Bots hinzu.', true); return; }
    ST.players = humans;
    ST.phase = 'game';
    for (const k in sealed) delete sealed[k];
    newGame(humans, ST.cfg);
    screen('game');
    syncSocial();
  }
  function hostToLobby() {
    if (mode !== 'host' || !ST) return;
    G = null; ST.phase = 'lobby'; ST.game = null; ST.priv = {};
    publish(); screen('lobby'); renderLobby(); syncSocial();
  }
  function onPresence() {
    if (mode === 'host' && ST) {
      if (ST.phase === 'lobby') renderLobby();
      render();
    } else if (mode === 'guest' && ST) {
      clearTimeout(onPresence.t);
      if (!ch.present(ST.host)) onPresence.t = setTimeout(() => { if (mode === 'guest' && ST && ch && !ch.present(ST.host)) gone('Der Host hat den Tisch verlassen.'); }, 9000);
    }
  }

  /* ═════════ Online: Gast ═════════ */
  async function joinRoom(code) {
    code = String(code || '').replace(/\D/g, '');
    if (code.length !== 5) { status('Bitte den 5-stelligen Code eingeben.', true); return; }
    if (!Net.available()) { status('Online-Modus ist hier nicht verfügbar.', true); return; }
    status('Tisch wird gesucht …');
    try {
      myKeys = myKeys || await Net.keys();
      mode = 'guest'; ST = null; hostKey = null; myHole = { hand: 0, cards: null };
      let rejected = '';
      ch = await Net.open(code, myId, {
        onState: s => onGuestState(s, code),
        onMsg: m => { if (m && m.t === 'reject' && m.to === myId) rejected = m.reason || 'Beitritt abgelehnt.'; },
        onPresence,
      });
      const hello = () => ch && ch.send('msg', { t: 'hello', from: myId, name: myName(), av: myAvatar(), pk: myKeys.pub });
      hello();
      await new Promise((resolve, reject) => {
        let n = 0;
        const iv = setInterval(() => {
          if (rejected) { clearInterval(iv); reject(new Error(rejected)); return; }
          if (ST && ST.players.some(p => p.id === myId)) { clearInterval(iv); resolve(); return; }
          if (++n > 9) { clearInterval(iv); reject(new Error(ST ? 'Beitritt fehlgeschlagen.' : 'Tisch nicht gefunden.')); return; }
          hello();
        }, 900);
      });
      clearInterval(joinRoom.rs); joinRoom.rs = setInterval(resendPending, 1200);
      status('');
      history.replaceState(null, '', '?join=' + code);
      applyGuest(true);
      syncSocial();
    } catch (e) {
      await leave(true);
      status(e.message || 'Beitritt fehlgeschlagen.', true);
    }
  }
  async function onGuestState(s, code) {
    if (mode !== 'guest' || !s || s.code !== code) return;
    if (s.closed) { gone('Der Host hat den Tisch geschlossen.'); return; }
    if (ST && ST.host === s.host && s.v < ST.v) return;
    offset = (s.now || Date.now()) - Date.now();
    const wasIn = ST && ST.players.some(p => p.id === myId);
    ST = s;
    if (pending && (!s.game || s.game.seq !== pending.seq)) pending = null;
    if (s.hostPk && (!hostKey || hostKey.x !== s.hostPk.x)) { hostKey = myKeys.derive(s.hostPk); hostKey.x = s.hostPk.x; }
    const box = s.priv && s.priv[myId];
    if (box && s.game && myHole.hand !== s.game.hand && hostKey) {
      try { const h = await Net.unseal(await hostKey, box); if (h && h.hand === s.game.hand) myHole = h; } catch (_) {}
    }
    const isIn = s.players.some(p => p.id === myId) || (s.game && s.game.seats.some(x => x.id === myId));
    if (wasIn && !isIn) { gone((s.kicked || []).includes(myId) ? 'Du wurdest vom Tisch entfernt.' : 'Du bist nicht mehr am Tisch.'); return; }
    if (isIn) applyGuest(false);
  }
  function applyGuest(first) {
    if (!ST) return;
    if (ST.phase === 'lobby') { screen('lobby'); renderLobby(); }
    else { screen('game'); render(); }
  }
  function resendPending() { if (mode === 'guest' && pending && ch) ch.send('msg', pending); }

  async function leave(silent) {
    if (ch && !silent) {
      if (mode === 'host') ch.send('state', { code: ch.code, closed: true });
      else if (mode === 'guest') ch.send('msg', { t: 'leave', from: myId });
    }
    clearInterval(joinRoom.rs); clearInterval(createRoom.hb); clearTimeout(onPresence.t);
    const c = ch; ch = null;
    if (c) await c.close();
    mode = 'none'; ST = null; G = null; pending = null; hostKey = null; myHole = { hand: 0, cards: null };
    for (const k in peerKeys) delete peerKeys[k];
    for (const k in sealed) delete sealed[k];
    try { window.SpioniroSocial && window.SpioniroSocial.clearGameContext && window.SpioniroSocial.clearGameContext(); } catch (_) {}
    history.replaceState(null, '', location.pathname);
  }
  function gone(msg) { leave(true).then(() => { screen('home'); status(msg, true); toast(msg, 5000); }); }
  function kick(id) {
    if (mode !== 'host' || !ST || id === myId) return;
    ST.players = ST.players.filter(p => p.id !== id); ST.kicked.push(id);
    publish(); renderLobby(); syncSocial();
  }
  function syncSocial() {
    const S = window.SpioniroSocial;
    if (!S || !S.setGameContext || !ST || !ch) return;
    try { S.setGameContext({ gameId: 'poker', lobbyId: ST.code, matchId: ST.code, joinUrl: '/games/poker/?join=' + ST.code, joinPermission: 'INVITE_ONLY', status: ST.phase === 'game' ? 'IN_GAME' : 'IN_LOBBY', lateJoin: false, capacity: 6, size: ST.players.length }).catch(() => {}); } catch (_) {}
  }

  /* ═════════ Aktionen des Spielers ═════════ */
  function currentView() {
    if (mode === 'solo' || mode === 'host') return G ? E.publicView(G, myId) : null;
    if (mode === 'guest' && ST && ST.game) {
      const v = ST.game;
      v.hole = Object.assign({}, v.hole);
      if (myHole.cards && myHole.hand === v.hand) v.hole[myId] = myHole.cards;
      return v;
    }
    return null;
  }
  function doAct(a) {
    const v = currentView(); if (!v) return;
    if (!E.legal(v, myId)) return;
    raiseOpen = false;
    if (mode === 'guest') {
      pending = { t: 'act', from: myId, seq: v.seq, a };
      ch.send('msg', pending);
      $('actions').classList.add('is-sent');
      return;
    }
    if (E.act(G, myId, a)) changed();
  }

  /* ═════════ Darstellung ═════════ */
  const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
  const RANKLBL = r => (r === 'T' ? '10' : r === 'J' ? 'B' : r === 'Q' ? 'D' : r === 'K' ? 'K' : r === 'A' ? 'A' : r);
  function cardHtml(c, cls, style) {
    const st = style ? ` style="${style}"` : '';
    if (!c) return `<div class="pk-card back ${cls || ''}"${st}></div>`;
    const red = c[1] === 'h' || c[1] === 'd';
    return `<div class="pk-card ${red ? 'red' : ''} ${cls || ''}" data-c="${c}"${st}><span class="r">${RANKLBL(c[0])}</span><span class="s">${SUIT[c[1]]}</span><span class="big">${SUIT[c[1]]}</span></div>`;
  }
  const avatarHtml = (av, name) => av === 'robot' ? `<span class="pk-av pk-av-bot">${icon('robot')}</span>` : (window.SpioniroUI && window.SpioniroUI.avatar && av ? `<span class="pk-av">${window.SpioniroUI.avatar(av, '')}</span>` : `<span class="pk-av pk-av-txt">${esc(String(name || '?').slice(0, 1).toUpperCase())}</span>`);
  const ACT = { Fold: 'Passt', Call: 'Mitgehen', Raise: 'Erhöht', Bet: 'Setzt', Check: 'Check', 'All-in': 'All-in', SB: 'Small Blind', BB: 'Big Blind' };

  // Plätze rund um den Tisch: ich unten, die anderen im Uhrzeigersinn
  // Hochkant (Handy): feste Plätze, die Kartenreihe (≈ 34–50 %) und die Ergebnis-Zone (≈ 54–64 %) frei lassen
  const PORTRAIT = {
    2: [[50, 97], [50, 4]],
    3: [[50, 97], [14, 15], [86, 15]],
    4: [[50, 97], [8, 77], [50, 4], [92, 77]],
    5: [[50, 97], [8, 79], [12, 16], [88, 16], [92, 79]],
    6: [[50, 97], [8, 80], [10, 17], [50, 4], [90, 17], [92, 80]],
  };
  const isPortrait = () => { const t = $('table'); return !!t && t.clientWidth > 0 && t.clientWidth < t.clientHeight; };
  function seatPos(k, n) {
    if (isPortrait() && PORTRAIT[n]) { const [x, y] = PORTRAIT[n][k]; return { x, y }; }
    const ang = Math.PI / 2 + k * 2 * Math.PI / n;
    return { x: 50 + 47 * Math.cos(ang), y: 50 + 45 * Math.sin(ang) };
  }
  const seatEls = new Map();
  let seatKey = '';
  function buildSeats(v) {
    const key = v.seats.map(s => s.id).join(',') + (isPortrait() ? '|p' : '|l');
    if (key === seatKey) return;
    seatKey = key;
    const host = $('seats'); host.innerHTML = ''; seatEls.clear();
    const n = v.seats.length;
    let meI = v.seats.findIndex(s => s.id === myId); if (meI < 0) meI = 0;
    v.seats.forEach((s, i) => {
      const k = (i - meI + n) % n, p = seatPos(k, n);
      const el = document.createElement('div');
      el.className = 'pk-seat' + (s.id === myId ? ' is-me' : '') + (p.y < 30 ? ' at-top' : p.y > 70 ? ' at-bottom' : '') + (p.x < 30 ? ' at-left' : p.x > 70 ? ' at-right' : '');
      el.style.setProperty('--x', p.x + '%'); el.style.setProperty('--y', p.y + '%');
      el.innerHTML = `<div class="pk-seat-cards"></div><div class="pk-plate"><span class="pk-crown" aria-hidden="true">${icon('crown')}</span><svg class="pk-timer" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18"/></svg>${avatarHtml(s.av, s.name)}<span class="pk-name">${esc(s.name)}</span><span class="pk-stackrow"><span class="pk-mini" aria-hidden="true"></span><b class="pk-stack"></b></span><span class="pk-dealer" aria-label="Geber">D</span></div><div class="pk-tag"></div>`;
      const bet = document.createElement('div');
      bet.className = 'pk-bet';
      bet.innerHTML = '<span class="pk-towers"></span><b></b>';
      host.appendChild(el); host.appendChild(bet);
      seatEls.set(s.id, { el, bet, plate: el.querySelector('.pk-plate'), cards: el.querySelector('.pk-seat-cards'), stack: el.querySelector('.pk-stack'), mini: el.querySelector('.pk-mini'), betTowers: bet.querySelector('.pk-towers'), hold: 0, tag: el.querySelector('.pk-tag'), dealer: el.querySelector('.pk-dealer'), timer: el.querySelector('.pk-timer circle'), betVal: bet.querySelector('b'), lastTag: '' });
    });
    layoutBets();
    requestAnimationFrame(layoutBets);
  }
  /** Einsatz-Chips zwischen Namensschild und Tischmitte legen (nach echter Größe, nicht auf das Schild). */
  function layoutBets() {
    const t = $('table'); if (!t) return;
    const tr = t.getBoundingClientRect(); if (!tr.width) return;
    const cx = tr.width / 2, cy = tr.height / 2;
    for (const [, S] of seatEls) {
      const pr = S.plate.getBoundingClientRect();
      const sx = pr.left + pr.width / 2 - tr.left, sy = pr.top + pr.height / 2 - tr.top;
      let dx = cx - sx, dy = cy - sy; const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
      const edge = Math.min(Math.abs(dx) > 1e-3 ? pr.width / 2 / Math.abs(dx) : 1e9, Math.abs(dy) > 1e-3 ? pr.height / 2 / Math.abs(dy) : 1e9);
      const d = Math.min(len * 0.62, edge + 30);
      S.bet.style.setProperty('--x', ((sx + dx * d) / tr.width * 100) + '%');
      S.bet.style.setProperty('--y', ((sy + dy * d) / tr.height * 100) + '%');
    }
  }
  // Größe/Ausrichtung geändert: Plätze ggf. neu verteilen (hoch ↔ quer), Einsätze neu legen
  if (window.ResizeObserver) new ResizeObserver(() => { if (seatKey && seatKey.endsWith(isPortrait() ? '|p' : '|l')) layoutBets(); else if (seatKey) { seatKey = ''; render(); } }).observe($('table'));

  /* Animationen: fliegende Chips (Einsätze → Pot, Pot → Gewinner) */
  const reducedMotion = () => document.documentElement.classList.contains('c-reduce-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;
  function centerOf(el) { const t = $('table').getBoundingClientRect(), r = el.getBoundingClientRect(); return { x: r.left + r.width / 2 - t.left, y: r.top + r.height / 2 - t.top }; }
  function potPoint() { const pot = $('pot'); return pot && !pot.hidden ? centerOf(pot) : centerOf($('board')); }
  function flyChips(from, to, n, delay) {
    if (reducedMotion() || !Element.prototype.animate) return;
    const host = $('table');
    for (let i = 0; i < n; i++) {
      const c = document.createElement('span');
      c.className = 'pk-fly';
      c.style.setProperty('--cc', CHIPCOL[(i + Math.floor(Math.random() * 5)) % CHIPCOL.length][0]);
      c.style.left = from.x + 'px'; c.style.top = from.y + 'px';
      host.appendChild(c);
      const jx = (Math.random() - 0.5) * 22, jy = (Math.random() - 0.5) * 14;
      const dx = to.x - from.x, dy = to.y - from.y;
      const a = c.animate([
        { transform: `translate(-50%,-50%) translate(${jx}px,${jy}px) scale(.6)`, opacity: 0 },
        { transform: `translate(-50%,-50%) translate(${jx}px,${jy}px) scale(1)`, opacity: 1, offset: 0.15 },
        { transform: `translate(-50%,-50%) translate(${dx}px,${dy}px) scale(.9)`, opacity: 1, offset: 0.88 },
        { transform: `translate(-50%,-50%) translate(${dx}px,${dy}px) scale(.4)`, opacity: 0 },
      ], { duration: 640, delay: (delay || 0) + i * 55, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'both' });
      a.onfinish = () => c.remove();
    }
  }
  function pop(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }

  /* Chip-Türme: Anzahl und Farbe zeigen auf einen Blick, wie viel gesetzt wird / wie viel jemand hat */
  const CHIPCOL = [['#ff5a5f', '#a82a30'], ['#3fb7ff', '#1d6aa0'], ['#3ddc84', '#1b8650'], ['#a56bff', '#6636bd'], ['#ffd23f', '#b98a0b']];
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const betChips = (bet, bb) => clamp(Math.round(1 + Math.log2(bet / Math.max(1, bb) + 1) * 1.6), 1, 10);
  const potChips = (pot, bb) => clamp(Math.round(2 + Math.log2(pot / Math.max(1, bb) + 1) * 2.2), 2, 16);
  const miniChips = (stack, avg) => (stack <= 0 ? 0 : clamp(Math.round(stack / avg * 3), 1, 8));
  function towersHtml(n, per, shift) {
    n = Math.max(0, Math.round(n));
    let out = '', t = 0;
    while (n > 0) {
      const k = Math.min(per, n); n -= k;
      const [c, d] = CHIPCOL[(t + (shift || 0)) % CHIPCOL.length];
      let ch = '';
      for (let i = 0; i < k; i++) ch += `<i style="--i:${i}"></i>`;
      out += `<span class="pk-tower" style="--n:${k};--cc:${c};--cd:${d}">${ch}</span>`;
      t++;
    }
    return out;
  }
  /** Zahl weich hoch-/runterzählen (Chips), optional verzögert (bis die Chips angekommen sind). */
  function countTo(el, to, opt) {
    to = Math.max(0, Math.round(to));
    if (el._to === to) return;
    const first = el._to == null;
    const from = first ? to : (el._cur != null ? el._cur : el._to);
    el._to = to; cancelAnimationFrame(el._raf); clearTimeout(el._tm);
    if (first || from === to || reducedMotion()) { el._cur = to; setText(el, fmt(to)); return; }
    el.classList.remove('up', 'down'); void el.offsetWidth; el.classList.add(to > from ? 'up' : 'down');
    clearTimeout(el._fl); el._fl = setTimeout(() => el.classList.remove('up', 'down'), ((opt && opt.delay) || 0) + 1500);
    const delay = (opt && opt.delay) || 0, ms = (opt && opt.ms) || 600;
    const run = () => {
      const t0 = performance.now();
      const step = t => { const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3); el._cur = Math.round(from + (to - from) * e); el.textContent = fmt(el._cur); if (k < 1) el._raf = requestAnimationFrame(step); };
      el._raf = requestAnimationFrame(step);
    };
    if (delay) el._tm = setTimeout(run, delay); else run();
  }
  /** Zahl, die über dem Platz aufsteigt und verblasst („+120“). */
  function floatText(p, text, cls, delay) {
    if (reducedMotion() || !Element.prototype.animate) return;
    const e = document.createElement('div');
    e.className = 'pk-float ' + (cls || '');
    e.textContent = text; e.style.left = p.x + 'px'; e.style.top = p.y + 'px';
    $('table').appendChild(e);
    const a = e.animate([
      { opacity: 0, transform: 'translate(-50%,0) scale(.6)' },
      { opacity: 1, transform: 'translate(-50%,-14px) scale(1.15)', offset: 0.2 },
      { opacity: 1, transform: 'translate(-50%,-34px) scale(1)', offset: 0.75 },
      { opacity: 0, transform: 'translate(-50%,-50px) scale(1)' },
    ], { duration: 1700, delay: delay || 0, easing: 'ease-out', fill: 'both' });
    a.onfinish = () => e.remove();
  }
  /** Karte vom Stapel (Mitte) an ihren Platz austeilen. */
  function dealFx(el, delay) {
    if (!el || !el.animate || reducedMotion()) return;
    const deck = $('deck'); if (!deck) return;
    const a = deck.getBoundingClientRect(), b = el.getBoundingClientRect();
    if (!a.width || !b.width) return;
    const dx = a.left + a.width / 2 - (b.left + b.width / 2), dy = a.top + a.height / 2 - (b.top + b.height / 2);
    el.animate([
      { translate: `${dx}px ${dy}px`, scale: '.45', rotate: '-22deg', opacity: 0.15 },
      { translate: '0 0', scale: '1', rotate: '0deg', opacity: 1 },
    ], { duration: 520, delay: delay || 0, easing: 'cubic-bezier(.25,.8,.3,1)', fill: 'backwards' });
  }
  function flipFx(el, delay) {
    if (!el || !el.animate || reducedMotion()) return;
    el.animate([{ scale: '0 1' }, { scale: '1 1' }], { duration: 420, delay: delay || 0, easing: 'ease-out', fill: 'backwards' });
  }
  function fxCards(box, plan) {
    Array.from(box.children).forEach((el, i) => {
      if (plan.k === 'deal') dealFx(el, ((plan.d || 0) + i * (plan.n || 1)) * 90);
      else flipFx(el, i * 140);
    });
  }


  const now = () => Date.now() + (mode === 'guest' ? offset : 0);
  let holdMine = 0, lastHandSeen = 0, lastBoardN = 0, lastSeqSeen = -1, raiseOpen = false, endShownFor = '', lastPhase = '', resultKey = '', myTurnSeq = -1;
  const prevBet = {}, dealt = {}, revealed = {};

  function render() {
    const v = currentView();
    if (!v) return;
    buildSeats(v);
    const live = ['preflop', 'flop', 'turn', 'river'].includes(v.phase);
    const tnow = Date.now();
    // HUD
    setText($('hudHand'), v.over ? 'Ende' : `Hand ${v.hand}${v.cfg.hands ? ' / ' + v.cfg.hands : ''}`);
    setHtml($('hudBlinds'), `<small>Blinds</small> ${fmt(v.sb)}/${fmt(v.bb)}`);
    // Chips im Spiel insgesamt → wie viel jeder im Verhältnis hat (Chip-Türme)
    const avg = Math.max(1, (v.seats.reduce((a, s) => a + s.stack, 0) + v.pot) / Math.max(1, v.seats.length));
    // Ende einer Setzrunde: Einsätze fliegen in den Pot
    const newHand = v.hand !== lastHandSeen;
    if (!newHand && (v.board.length > lastBoardN || (v.phase === 'done' && lastPhase !== 'done'))) {
      const to = potPoint();
      let d = 0;
      for (const [id, S] of seatEls) if (prevBet[id] > 0 && S.bet.classList.contains('is-on')) { flyChips(centerOf(S.bet), to, Math.min(5, 2 + Math.floor(prevBet[id] / Math.max(1, v.bb * 3))), d); d += 60; }
      if (d) setTimeout(() => pop($('pot'), 'bump'), 700);
    }
    if (newHand) { lastHandSeen = v.hand; lastBoardN = 0; sfx('card'); }
    // Tischkarten
    const done = v.phase === 'done' && !!v.results;
    const winBest = new Set();
    if (done) for (const r of v.results) if (r.win && r.best) r.best.forEach(c => winBest.add(c));
    const boardHtml = [0, 1, 2, 3, 4].map(i => v.board[i] ? cardHtml(v.board[i], (winBest.has(v.board[i]) ? 'hl' : '') + (winBest.size && !winBest.has(v.board[i]) ? ' dim' : '')) : '<div class="pk-card slot"></div>').join('');
    setHtml($('board'), boardHtml);
    if (v.board.length > lastBoardN) {
      const kids = $('board').children;
      for (let i = lastBoardN; i < v.board.length; i++) dealFx(kids[i], (i - lastBoardN) * 150);
      if (lastBoardN) sfx('flip');
      lastBoardN = v.board.length;
    }
    // Pot (ohne die Einsätze, die noch vor den Spielern liegen) – als Chip-Haufen mit Zähler
    const onTable = v.seats.reduce((a, s) => a + (v.p[s.id] ? v.p[s.id].bet : 0), 0);
    const potShown = v.phase === 'done' ? 0 : v.pot - onTable;
    const potEl = $('potVal');
    if (potShown > 0 && ($('pot').hidden || potEl._to !== potShown)) pop($('pot'), 'bump');
    show($('pot'), potShown > 0);
    if (potShown > 0) { countTo(potEl, potShown, { ms: 420 }); setHtml($('potTowers'), towersHtml(potChips(potShown, v.bb), 5, 1)); } else potEl._to = null;
    // Plätze
    const timerOn = mode !== 'solo' && live;
    const inHand = v.seats.filter(s => v.p[s.id]);
    for (const s of v.seats) {
      const S = seatEls.get(s.id); if (!S) continue;
      const pp = v.p[s.id];
      const res = done ? v.results.find(r => r.id === s.id) : null;
      const won = !!res && res.win > 0, lost = done && !!res && !won;
      const isCur = live && !!v.seats[v.cur] && v.seats[v.cur].id === s.id;
      toggle(S.el, 'is-turn', isCur);
      toggle(S.el, 'is-fold', !!pp && pp.fold);
      toggle(S.el, 'is-out', s.out || (!pp && v.phase !== 'idle'));
      toggle(S.el, 'is-win', won);
      toggle(S.el, 'is-lose', lost || (done && !!pp && pp.fold));
      toggle(S.el, 'is-away', !!s.away || (mode === 'host' && ch && !s.bot && s.id !== myId && !ch.present(s.id)));
      // Chips: Zahl zählt hoch/runter, Turm zeigt den Anteil am ganzen Tisch; beim Gewinn erst, wenn die Chips ankommen
      if (won && lastPhase !== 'done') S.hold = tnow + 1150;
      if (s.out) { S.stack._to = null; setText(S.stack, 'raus'); setHtml(S.mini, ''); }
      else {
        countTo(S.stack, s.stack, won ? { delay: 1150, ms: 900 } : { ms: 450 });
        if (!(S.hold > tnow)) setHtml(S.mini, towersHtml(miniChips(s.stack, avg), 8, 0));
      }
      // Schild unter dem Platz: Aktion, beim Showdown die Hand bzw. der Gewinn, sonst „überlegt“
      let tag = '', tcls = '';
      if (done && res) { tag = won ? `+${fmt(res.win)}` : res.hand || ''; tcls = won ? 'win' : 'lose'; }
      else if (isCur && s.id !== myId) { tag = 'Überlegt'; tcls = 'think'; }
      else if (pp && pp.act) { tag = ACT[pp.act] || pp.act; tcls = pp.act === 'Fold' ? 'fold' : pp.act === 'All-in' ? 'allin' : (pp.act === 'Raise' || pp.act === 'Bet') ? 'raise' : ''; }
      setText(S.tag, tag);
      const tc = 'pk-tag' + (tag ? ' is-on ' + tcls : '');
      if (S.tag.className.replace(/\s*pop\b/, '') !== tc) S.tag.className = tc;
      if (tag && tag !== S.lastTag && tcls !== 'think') pop(S.tag, 'pop');
      S.lastTag = tag;
      show(S.dealer, !!v.seats[v.btn] && v.seats[v.btn].id === s.id && v.phase !== 'idle');
      // Einsatz: Chips fliegen vom Platz vor den Spieler
      const bet = pp ? pp.bet : 0, was = prevBet[s.id] || 0;
      if (bet > 0 && live && was < bet) {
        pop(S.bet, 'pushed');
        flyChips(centerOf(S.plate), centerOf(S.bet), Math.min(4, 1 + Math.floor((bet - was) / Math.max(1, v.bb * 2))), 0);
      }
      toggle(S.bet, 'is-on', bet > 0 && live);
      if (bet > 0) { setText(S.betVal, fmt(bet)); setHtml(S.betTowers, towersHtml(betChips(bet, v.bb), 4, 0)); }
      prevBet[s.id] = live ? bet : 0;
      // Karten am Platz: verdeckt, beim Showdown offen (eigene Karten stehen unten groß)
      let cardsHtml = '', plan = null;
      if (pp && !pp.fold && s.id !== myId) {
        const h = v.hole[s.id];
        const dealNow = dealt[s.id] !== v.hand; dealt[s.id] = v.hand;
        const flip = !!h && revealed[s.id] !== v.hand; if (h) revealed[s.id] = v.hand;
        const cls = i => 'sm' + (h && winBest.has(h[i]) ? ' hl' : '');
        cardsHtml = h ? cardHtml(h[0], cls(0)) + cardHtml(h[1], cls(1)) : cardHtml(null, cls(0)) + cardHtml(null, cls(1));
        plan = dealNow ? { k: 'deal', d: inHand.indexOf(s), n: inHand.length } : flip ? { k: 'flip' } : null;
      }
      toggle(S.cards, 'is-open', !!(pp && v.hole[s.id] && s.id !== myId));
      const cardsChanged = setHtml(S.cards, cardsHtml);
      if (plan && (cardsChanged || plan.k === 'deal')) fxCards(S.cards, plan);
      // Zeitring
      if (timerOn && isCur) {
        const lim = (v.cfg.turn || 30) * 1000, left = Math.max(0, 1 - (now() - v.turnAt) / lim);
        S.timer.style.strokeDashoffset = String(113 * (1 - left));
        toggle(S.el, 'hurry', left < 0.25);
      } else if (S.timer.style.strokeDashoffset !== '') { S.timer.style.strokeDashoffset = ''; toggle(S.el, 'hurry', false); }
    }
    // Meine Karten + Hand
    const me = v.seats.find(s => s.id === myId);
    const mp = me && v.p[me.id];
    const hole = v.hole[myId];
    const myRes = done ? v.results.find(r => r.id === myId) : null;
    const dealMine = !!hole && dealt[myId] !== v.hand; if (hole) dealt[myId] = v.hand;
    const mine = hole ? hole.map(c => cardHtml(c, 'lg' + (winBest.has(c) ? ' hl' : '') + ((mp && mp.fold) || (myRes && !myRes.win) ? ' dim' : ''))).join('') : mp ? cardHtml(null, 'lg') + cardHtml(null, 'lg') : '';
    setHtml($('myCards'), mine);
    if (dealMine) fxCards($('myCards'), { k: 'deal', d: Math.max(0, inHand.findIndex(x => x.id === myId)), n: Math.max(1, inHand.length) });
    let myLbl = '', myCls = '';
    if (myRes && myRes.win) { myLbl = `Gewonnen! +${fmt(myRes.win)}`; myCls = 'win'; }
    else if (myRes) { myLbl = 'Verloren' + (myRes.hand ? ' – ' + myRes.hand : ''); myCls = 'lose'; }
    else if (hole && mp && !mp.fold) myLbl = E.describe(hole, v.board);
    else if (mp && mp.fold) { myLbl = 'Ausgestiegen'; myCls = 'fold'; }
    else if (me && me.out) myLbl = 'Keine Chips mehr';
    setText($('myHand'), myLbl);
    if ($('myHand').className !== myCls) $('myHand').className = myCls;
    if (me) {
      const myWon = !!myRes && myRes.win > 0;
      if (myWon && lastPhase !== 'done') holdMine = tnow + 1150;
      countTo($('myStack'), me.stack, myWon ? { delay: 1150, ms: 900 } : { ms: 450 });
      setText($('myUnit'), 'Chips');
      if (!(holdMine > tnow)) setHtml($('myTowers'), me.out ? '' : towersHtml(clamp(Math.round(me.stack / avg * 5), 1, 15), 5, 0));
    } else { $('myStack')._to = null; setText($('myStack'), 'Zuschauer'); setText($('myUnit'), ''); setHtml($('myTowers'), ''); }
    const myTurn = !!(live && v.seats[v.cur] && v.seats[v.cur].id === myId);
    toggle($('me'), 'is-turn', myTurn);
    if (myTurn && myTurnSeq !== v.seq) { myTurnSeq = v.seq; sfx('tick'); try { window.SpioniroUI && window.SpioniroUI.buzz && window.SpioniroUI.buzz(15); } catch (_) {} }
    // Ruhige Statuszeile in der Mitte: nur die aktuelle Runde
    const street = v.over ? '' : v.runout ? 'Alle all-in' : ({ preflop: 'Pre-Flop', flop: 'Flop', turn: 'Turn', river: 'River' })[v.phase] || (done && v.results.some(r => r.hand) ? 'Showdown' : '');
    setText($('tableMsg'), street);
    toggle($('tableMsg'), 'is-on', !!street);
    renderResult(v);
    lastPhase = v.phase;
    renderActions(v);
    renderLog(v);
    if (v.over) showEnd(v); else if (endShownFor) { endShownFor = ''; modal('end', false); }
  }

  /** Ergebnis einer Hand: Chips fliegen zum Gewinner, Banner mit Name, Hand und Gewinn. */
  function renderResult(v) {
    const box = $('result');
    const done = v.phase === 'done' && v.results;
    if (!done) { if (box.classList.contains('is-on')) box.classList.remove('is-on'); resultKey = ''; return; }
    const key = v.hand + ':' + v.results.map(r => r.id + r.win).join(',');
    if (key === resultKey) return;
    resultKey = key;
    const winners = v.results.filter(r => r.win > 0);
    const iWon = winners.some(r => r.id === myId);
    const from = potPoint();
    winners.forEach((r, i) => { const S = seatEls.get(r.id); if (S) flyChips(from, centerOf(S.plate), Math.min(9, 3 + Math.floor(r.win / Math.max(1, v.bb * 4))), 420 + i * 160); });
    winners.forEach((r, i) => { const S = seatEls.get(r.id); if (S) { const c = centerOf(S.plate); floatText({ x: c.x, y: c.y - 24 }, '+' + fmt(r.win), 'win', 1000 + i * 160); } });
    setTimeout(() => sfx(iWon ? 'win' : 'reveal'), 420);
    const seat = id => v.seats.find(x => x.id === id) || {};
    const head = winners.length > 1 ? 'Pot geteilt!' : winners[0] && winners[0].id === myId ? 'Du gewinnst!' : `${esc(seat(winners[0] && winners[0].id).name || '')} gewinnt!`;
    const rows = winners.map(r => {
      const s = seat(r.id);
      return `<div class="pk-res-row${r.id === myId ? ' me' : ''}">${avatarHtml(s.av, s.name)}<div class="pk-res-txt"><b>${r.id === myId ? 'Du' : esc(s.name)} <i class="pk-res-win">${r.id === myId ? 'gewinnst' : 'gewinnt'}</i></b><small>${r.hand ? esc(r.hand) : 'Alle anderen haben gepasst'}</small></div><span class="pk-res-amt">+${fmt(r.win)}</span></div>`;
    }).join('');
    box.innerHTML = `<div class="pk-res-crown" aria-hidden="true">${icon('crown')}</div><div class="pk-res-head">${head}</div>${rows}`;
    toggle(box, 'mine', iWon);
    toggle(box, 'single', winners.length === 1);
    box.classList.remove('is-on'); void box.offsetWidth; box.classList.add('is-on');
  }

  function renderActions(v) {
    const L = E.legal(v, myId);
    const box = $('actions'), wait = $('waitBar');
    if (v.seq !== lastSeqSeen) { lastSeqSeen = v.seq; box.classList.remove('is-sent'); if (!L) raiseOpen = false; }
    const showBox = !!L && !paused;
    if (showBox && box.hidden) pop(box, 'slide');
    show(box, showBox);
    const me = v.seats.find(s => s.id === myId);
    let w = '', prog = -1;
    if (!L) {
      const cur = v.seats[v.cur];
      if (v.over) w = '';
      else if (!me) w = 'Du schaust zu.';
      else if (me.out) w = 'Du bist raus – schau den anderen zu.';
      else if (v.phase === 'done') {
        const left = v.nextAt ? Math.max(0, Math.ceil((v.nextAt - now()) / 1000)) : 0;
        w = left ? `Nächste Hand in ${left} s` : 'Nächste Hand …';
        if (v.nextAt && v.doneAt) prog = Math.max(0, Math.min(1, (now() - v.doneAt) / Math.max(1, v.nextAt - v.doneAt)));
      }
      else if (v.runout) w = 'Karten werden aufgedeckt …';
      else if (cur) w = `${cur.name} ist dran …`;
    }
    show(wait, !!w);
    setText($('waitText'), w);
    const bar = $('waitProg');
    toggle(bar, 'is-on', prog >= 0);
    if (prog >= 0) bar.style.setProperty('--p', (prog * 100).toFixed(1) + '%');
    if (!L) { $('raiseBox').hidden = true; return; }
    const fold = $('actFold'), call = $('actCall'), raise = $('actRaise');
    show(fold, L.fold);
    const allinCall = L.call && L.toCall >= me.stack;
    setHtml(call, L.check ? '<span>Checken</span>' : allinCall ? `<span>All-in</span><b>${fmt(L.toCall)}</b>` : `<span>Mitgehen</span><b>${fmt(L.toCall)}</b>`);
    show(raise, L.raise);
    // Erhöhen: erst Regler öffnen, dann bestätigen
    const rb = $('raiseBox');
    show(rb, L.raise && raiseOpen);
    if (L.raise) {
      const rr = $('raiseRange');
      if (rr.min !== String(L.minTo) || rr.max !== String(L.maxTo)) { rr.min = L.minTo; rr.max = L.maxTo; rr.step = Math.max(1, Math.floor(v.bb / 2)); if (!raiseOpen || Number(rr.value) < L.minTo) rr.value = L.minTo; }
      const val = Math.max(L.minTo, Math.min(L.maxTo, Number(rr.value) || L.minTo));
      const verb = L.bet === 0 ? 'Setzen' : 'Erhöhen auf';
      setHtml(raise, raiseOpen ? (val >= L.maxTo ? `<span>All-in</span><b>${fmt(val)}</b>` : `<span>${verb}</span><b>${fmt(val)}</b>`) : `<span>${L.bet === 0 ? 'Setzen' : 'Erhöhen'}</span>`);
      toggle(raise, 'is-confirm', raiseOpen);
      setText($('raiseVal'), fmt(val));
      rr.style.setProperty('--val', ((val - L.minTo) / Math.max(1, L.maxTo - L.minTo) * 100) + '%');
      const potAfterCall = v.pot + L.toCall;
      const presets = [['Min', L.minTo], ['½ Pot', L.bet + Math.round(potAfterCall / 2)], ['Pot', L.bet + potAfterCall], ['All-in', L.maxTo]]
        .map(([l, x]) => [l, Math.max(L.minTo, Math.min(L.maxTo, Math.round(x)))]);
      setHtml($('raisePresets'), presets.map(([l, x]) => `<button type="button" class="pk-preset${x === val ? ' is-on' : ''}" data-to="${x}">${l}</button>`).join(''));
    }
  }
  function renderLog(v) {
    if ($('log').classList.contains('hidden')) return;
    const nm = id => { const s = v.seats.find(x => x.id === id); return s ? (s.id === myId ? 'Du' : s.name) : ''; };
    setHtml($('logList'), (v.log || []).slice().reverse().map(l => `<li><small>#${l.h}</small> <b>${esc(nm(l.id))}</b> ${esc(l.text)}</li>`).join(''));
  }
  function showEnd(v) {
    const key = v.hand + ':' + v.seq;
    if (endShownFor === key) return;
    endShownFor = key;
    const rows = E.standings(v);
    const me = rows.findIndex(r => r.id === myId);
    const alive = rows.filter(r => !r.out).length;
    const iWin = !!rows[0] && rows[0].id === myId;
    setText($('endTitle'), rows[0] && alive === 1 ? (iWin ? 'Du gewinnst!' : `${rows[0].name} gewinnt!`) : me >= 0 && rows[me].out ? 'Ausgeschieden' : rows[0] ? (iWin ? 'Du führst am Ende!' : `${rows[0].name} führt am Ende`) : 'Ergebnis');
    setText($('endSub'), `${v.hand} Hände gespielt` + (me >= 0 ? ` · dein Platz: ${me + 1}.` : ''));
    setHtml($('endList'), rows.map((r, i) => `<li class="${r.id === myId ? 'me' : ''}" style="--i:${i}"><span class="pl">${i + 1}.</span>${avatarHtml(r.av, r.name)}<span class="nm">${esc(r.name)}</span><b>${r.out ? 'raus' : fmt(r.stack)}</b></li>`).join(''));
    toggle($('end'), 'lost', !iWin);
    const host = mode === 'solo' || mode === 'host';
    show($('endAgain'), host);
    setText($('endNote'), host ? '' : 'Warte, bis der Host eine neue Runde startet.');
    modal('end', true);
    if (iWin) { sfx('win'); try { window.SpioniroUI && window.SpioniroUI.confetti && window.SpioniroUI.confetti(); } catch (_) {} }
    else sfx('lose');
  }
  // Zeitringe und Countdown laufen weiter, auch ohne neue Meldung
  setInterval(() => { if (!$('game').classList.contains('hidden')) render(); }, 400);

  /* ═════════ Knöpfe ═════════ */
  $('actFold').onclick = () => doAct({ type: 'fold' });
  $('actCall').onclick = () => { const v = currentView(); const L = v && E.legal(v, myId); if (L) doAct({ type: L.check ? 'check' : 'call' }); };
  $('actRaise').onclick = () => {
    const v = currentView(); const L = v && E.legal(v, myId); if (!L || !L.raise) return;
    if (!raiseOpen) { raiseOpen = true; $('raiseRange').value = L.minTo; render(); return; }
    const to = Number($('raiseRange').value) || L.minTo;
    doAct(to >= L.maxTo ? { type: 'allin' } : { type: 'raise', to });
  };
  $('raiseRange').oninput = () => render();
  const stepRaise = dir => { const v = currentView(); const L = v && E.legal(v, myId); if (!L) return; const r = $('raiseRange'); r.value = Math.max(L.minTo, Math.min(L.maxTo, (Number(r.value) || L.minTo) + dir * v.bb)); render(); };
  $('raiseMinus').onclick = () => stepRaise(-1);
  $('raisePlus').onclick = () => stepRaise(1);
  $('raisePresets').addEventListener('click', e => { const b = e.target.closest('[data-to]'); if (!b) return; $('raiseRange').value = b.dataset.to; render(); });
  document.addEventListener('keydown', e => {
    if ($('game').classList.contains('hidden') || /input|textarea/i.test((e.target && e.target.tagName) || '')) return;
    if (e.key === 'Escape') { if (raiseOpen) { raiseOpen = false; render(); } else toggleMenu(); return; }
    if ($('actions').hidden) return;
    const k = e.key.toLowerCase();
    if (k === 'f' && !$('actFold').hidden) $('actFold').click();
    else if (k === 'c' || k === ' ') { e.preventDefault(); $('actCall').click(); }
    else if (k === 'r' && !$('actRaise').hidden) $('actRaise').click();
    else if (k === 'enter' && raiseOpen) $('actRaise').click();
  });
  function toggleMenu(force) {
    const open = force != null ? force : !$('menu').classList.contains('is-open');
    modal('menu', open);
    if (mode === 'solo') { paused = open; render(); }
    setText($('menuInfo'), mode === 'solo' ? 'Das Spiel ist pausiert, bis du weiterspielst.' : mode === 'host' ? `Tisch-Code ${ST ? ST.code : ''} · Du bist Host: Verlässt du den Tisch, endet das Spiel für alle.` : `Tisch-Code ${ST ? ST.code : ''} · Deine Chips bleiben am Tisch, bis du zurückkommst oder das Spiel endet.`);
  }
  $('menuResume').onclick = () => toggleMenu(false);
  $('menuLeave').onclick = async () => { toggleMenu(false); paused = false; await quitToMenu(); };
  $('btnLog').onclick = () => { const l = $('log'); l.classList.toggle('hidden'); $('btnLog').setAttribute('aria-expanded', String(!l.classList.contains('hidden'))); render(); };
  $('logClose').onclick = () => $('btnLog').click();
  $('endAgain').onclick = () => {
    modal('end', false); endShownFor = '';
    if (mode === 'solo') startSolo();
    else if (mode === 'host') hostToLobby();
  };
  $('endMenu').onclick = async () => { modal('end', false); await quitToMenu(); };
  async function quitToMenu() {
    if (mode === 'solo') { mode = 'none'; G = null; screen('home'); return; }
    await leave(false);
    screen('home');
  }
  $('backLink').addEventListener('click', async e => {
    if (document.body.classList.contains('in-game')) { e.preventDefault(); toggleMenu(true); return; }      // im Spiel: „Tisch verlassen?“
    if (mode === 'host' || mode === 'guest') { e.preventDefault(); await leave(false); screen('home'); }       // in der Lobby: zurück ins Menü
  });
  window.addEventListener('beforeunload', () => { if (ch) leave(false); });

  /* ═════════ Startmenü, Bot-Match, Lobby ═════════ */
  function status(text, err) { const s = $('homeStatus'); s.textContent = text || ''; s.classList.toggle('error', !!err); }
  const soloUi = window.SpioniroMpLobby.create({
    root: $('soloSetup'), solo: true, twoCol: true, title: 'Bot-Match', gameId: 'poker', gameName: 'Poker',
    settings: [
      { key: 'bots', label: 'Bots', kind: 'stepper', min: 1, max: 5, fmt: v => v + (v === 1 ? ' Gegner' : ' Gegner') },
      chips('lvl', 'Bot-Stärke'), chips('start', 'Startchips'), chips('blinds', 'Blinds'), chips('blindUp', 'Blinds steigen'), chips('goal', 'Spielende'),
    ],
    onChange(k, v) { soloCfg[k] = v; LS.set('pkSolo', soloCfg); renderSolo(); },
    onStart() { sfx('click'); gate(startSolo); },
  });
  function renderSolo() { soloUi.render({ code: '', players: [], cfg: soloCfg, isHost: true, startText: 'Bot-Match starten' }); }
  function startSolo() {
    mode = 'solo'; paused = false; seatKey = ''; endShownFor = ''; lastHandSeen = 0;
    newGame([{ id: myId, name: myName(), av: myAvatar() }], soloCfg);
    screen('game');
  }
  const lobbyUi = window.SpioniroMpLobby.create({
    root: $('lobby'), title: 'Poker-Tisch', gameId: 'poker', gameName: 'Poker', maxPlayers: 6,
    joinUrl: c => '/games/poker/?join=' + encodeURIComponent(c),
    settings: [
      { key: 'bots', label: 'Bots auffüllen', kind: 'stepper', min: 0, max: 5, fmt: v => (v ? v + ' Bots' : 'Keine') },
      chips('lvl', 'Bot-Stärke', { visible: c => Number(c.bots) > 0 }), chips('start', 'Startchips'), chips('blinds', 'Blinds'), chips('blindUp', 'Blinds steigen'), chips('goal', 'Spielende'), chips('turn', 'Zeit pro Zug'),
    ],
    onChange(k, v) { if (mode !== 'host' || !ST) return; sfx('click'); ST.cfg[k] = v; Object.assign(lobbyCfg, ST.cfg); LS.set('pkLobby', lobbyCfg); publish(); renderLobby(); },
    onStart() { sfx('click'); hostStart(); },
    onKick: kick,
  });
  let lobbySig = '';
  function renderLobby() {
    if (!ST) return;
    const isHost = mode === 'host';
    const players = ST.players.map(p => ({ id: p.id, name: p.name, avatar: p.av, host: p.id === ST.host, me: p.id === myId, off: ch ? !ch.present(p.id) : false }));
    const sig = JSON.stringify([players, ST.cfg, isHost, ST.code]);
    if (sig === lobbySig) return;
    lobbySig = sig;
    const n = ST.players.length + (Number(ST.cfg.bots) || 0);
    lobbyUi.render({
      code: ST.code, isHost, cfg: ST.cfg, players,
      summary: `${OPT.start.find(o => o[0] === Number(ST.cfg.start))?.[1] || ST.cfg.start} Chips · Blinds ${OPT.blinds.find(o => o[0] === Number(ST.cfg.blinds))?.[1] || ''}`,
      startText: 'Spiel starten', startDisabled: n < 2 || n > 6,
      modeHint: n > 6 ? 'Höchstens 6 Plätze – weniger Bots wählen.' : n < 2 ? 'Mindestens 2 Spieler (Bots zählen mit).' : `${n} Plätze am Tisch`,
    });
  }
  const MENU_ART = '<svg viewBox="0 0 220 120"><g stroke="#150f2b" stroke-width="4" stroke-linejoin="round">'
    + '<ellipse cx="110" cy="96" rx="98" ry="20" fill="#2aa65a"/>'
    + '<g class="sm-bob"><rect x="58" y="20" width="50" height="70" rx="8" fill="#fff7ea" transform="rotate(-12 83 55)"/><text x="68" y="52" font-size="24" font-weight="700" fill="#e8304a" stroke="none" transform="rotate(-12 83 55)">A♥</text></g>'
    + '<g class="sm-bob2"><rect x="104" y="18" width="50" height="70" rx="8" fill="#fff7ea" transform="rotate(10 129 53)"/><text x="114" y="50" font-size="24" font-weight="700" fill="#150f2b" stroke="none" transform="rotate(10 129 53)">A♠</text></g>'
    + '<g><ellipse cx="168" cy="92" rx="20" ry="7" fill="#ff5a5f"/><ellipse cx="168" cy="85" rx="20" ry="7" fill="#ffd23f"/><ellipse cx="48" cy="92" rx="18" ry="6" fill="#3fb7ff"/></g></g></svg>';
  window.SpioniroStartMenu.mount({
    into: '#menuMount', title: 'Poker', sub: "Texas Hold'em – gegen Bots oder mit Freunden", art: MENU_ART,
    localFirst: true, localLabel: 'Bot-Match', localSub: 'Gegen 1–5 Bots', localIcon: 'robot',
    createLabel: 'Match erstellen', createIcon: 'users', codeNumeric: true, codeMax: 5, codePlaceholder: 'Tisch-Code',
    onLocal: () => gate(renderSolo), setup: ['#soloSetup'],
    onCreate: () => (ONLINE ? gate(createRoom) : soon()), onJoin: code => (ONLINE ? gate(() => joinRoom(code)) : soon()), status: ['#homeStatus'],
  });
  const SOON = 'Online-Tische sind noch nicht fertig – bald dabei. Das Bot-Match geht schon.';
  function soon() { status(SOON); toast(SOON, 3200); }
  if (!ONLINE) {
    // noch nicht fertig: Knöpfe ausgegraut, ein Tipp erklärt es
    ['smCreate', 'smJoin', 'smCode'].forEach(id => { const el = $(id); if (el) { el.classList.add('pk-soon'); el.setAttribute('aria-disabled', 'true'); el.title = 'Noch nicht fertig'; } });
    const cs = $('smCreate'); if (cs) cs.insertAdjacentHTML('beforeend', '<small class="pk-soon-tag">noch nicht fertig</small>');
    status('Online-Tische sind noch nicht fertig – bald dabei.');
  }

  /* ═════════ Start ═════════ */
  screen('home');
  renderSolo();
  if (acc() && acc().onChange) acc().onChange(() => syncGateHint());
  whenAccountReady(syncGateHint);
  const join = params.get('join');
  if (join && /^\d{5}$/.test(join)) { if (ONLINE) gate(() => joinRoom(join), true); else soon(); }
  window.__poker = { get G() { return G; }, get ST() { return ST; }, get mode() { return mode; }, myId, view: currentView, act: doAct };
})();
