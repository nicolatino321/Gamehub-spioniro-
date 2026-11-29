/**
 * game.js – Billard (8-Ball): Menüs, lokaler Modus, Online-Modus, Zielen/Stoßen, Anzeige.
 * Physik + Regeln: engine.js · Zeichnen: render.js · Server: net.js (84_billiard.sql).
 */
(function () {
  'use strict';
  const E = window.BilliardEngine, Net = window.BilliardNet, RND = window.BilliardRender;
  const $ = s => document.querySelector(s);
  const ui = (fn, a) => { try { window.SpioniroUI && window.SpioniroUI[fn] && window.SpioniroUI[fn](a); } catch (_) {} };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const SEAT_COLORS = ['#ff5fa2', '#3fa7ff'];
  const GROUP = { solids: 'Volle', stripes: 'Halbe' };
  const GROUP_LONG = { solids: 'Volle (1–7)', stripes: 'Halbe (9–15)' };
  const STRIKE_MS = 150, AWAY_S = 12;

  let mode = null;            // 'local' | 'online'
  let S = null;               // Spielstand im Engine-Format
  let names = ['Spieler 1', 'Spieler 2'];
  let room = null, view = null, mySeat = null, watcher = null, connOk = true;
  let anim = null, afterAnimView = null, hold = null, settleTimer = 0;
  let seenShot = -1, seenRound = null, endShown = null;
  let aim = { dx: 1, dy: 0 }, power = 0.55, place = null, busy = false, strike = 0, drag = null, localOpts = E.DEFAULT_OPTS;
  const canvas = $('#table');
  const renderer = RND.create(canvas, $('#cueLayer'));

  // ── Bildschirme ─────────────────────────────────────────────────────────
  function show(id) {
    for (const s of ['menu', 'lobby', 'game']) $('#' + s).hidden = s !== id;
    document.body.classList.toggle('bl-in-game', id === 'game');
    if (id === 'game') requestAnimationFrame(() => { renderer.resize(); draw(); });
    if (id !== 'game') { hideEnd(); renderer.clearOverlay(); }
  }
  function status(el, text, isError) { const n = $(el); if (!n) return; n.textContent = text || ''; n.classList.toggle('error', !!isError); }
  // gemeinsames Startmenü / Lobby (unten erzeugt): Menü auf die Startkarte zurücksetzen, „Zurück in die Partie“ ein-/ausblenden
  let startMenu = null, soloUi = null, lobbyUi = null;
  const menuReset = () => { if (startMenu) startMenu.reset(); };
  const setResume = on => { if (startMenu) startMenu.update('btnResume', { hidden: !on }); };

  // ── Regeln (Dialog + Einstellungen → Spiel) ─────────────────────────────
  const RULES = `
    <ul class="bl-rules-list">
      <li><b>Ziel:</b> Erst alle Kugeln deiner Gruppe versenken – <b>Volle (1–7)</b> oder <b>Halbe (9–15)</b> –, danach die schwarze <b>8</b>.</li>
      <li><b>Anstoß:</b> Die Weiße liegt hinter der Linie. Fällt beim Anstoß eine Kugel, bleibst du dran. Fällt dabei die 8, gewinnst du sofort – fällt die Weiße mit, verlierst du.</li>
      <li><b>Gruppen:</b> Nach dem Anstoß ist der Tisch offen. Wer zuerst sauber eine Kugel versenkt, bekommt deren Gruppe, der andere die übrige.</li>
      <li><b>Weiterspielen:</b> Versenkst du eine eigene Kugel ohne Foul, bist du noch einmal dran. Sonst wechselt der Zug.</li>
      <li><b>Fouls:</b> Weiße versenkt · keine Kugel getroffen · zuerst eine fremde Kugel (oder bei offenem Tisch die 8) getroffen · nach dem Treffer berührt keine Kugel die Bande und nichts fällt. Nach einem Foul darf der andere die Weiße <b>frei platzieren</b>.</li>
      <li><b>Einstellungen</b> (vor dem Start, online in der Lobby): „Eigene Kugel zuerst treffen“ lässt sich ausschalten – dann darf jede Kugel zuerst berührt werden. „Laufrichtung anzeigen“ blendet ein, wohin die getroffene Kugel rollt.</li>
      <li><b>Die 8:</b> Ist deine Gruppe abgeräumt, musst du die 8 zuerst treffen. Versenkst du sie dann ohne Foul, gewinnst du. Fällt die 8 zu früh oder mit Foul, gewinnt der andere.</li>
    </ul>
    <p class="bl-rules-howto"><b>Bedienung:</b> Auf den Tisch tippen oder klicken und ziehen, um zu zielen. Stoßstärke am Regler wählen, dann „Stoßen“. Nach einem Foul ziehst du die Weiße an ihren Platz. Tastatur: ← → fein zielen, ↑ ↓ Stärke, Leertaste stößt.</p>`;
  $('#rulesBody').innerHTML = RULES;
  $('#spRules').innerHTML = '<h3>Billard (8-Ball)</h3>' + RULES;
  function openRules() { $('#rulesOverlay').hidden = false; $('#rulesClose').focus(); }
  function closeRules() { $('#rulesOverlay').hidden = true; }

  // ── Hilfen ──────────────────────────────────────────────────────────────
  const myTurn = () => !!S && (mode === 'local' || S.turn === mySeat);
  const rolling = () => !!anim || !!(S && S.pending);
  const canAim = () => !!S && S.phase === 'playing' && !rolling() && !busy && myTurn() && (mode === 'local' || connOk);
  const canShoot = () => canAim() && (!S.ballInHand || (place && place.ok));
  const groupOfSeat = seat => (S && S.groups ? S.groups[seat] : null);
  const firstName = s => String(s || '').split(' ')[0];

  function defaultAim() {
    const cue = place ? [place.x, place.y] : (S.balls[0] || E.CUE_START);
    const dx = E.FOOT[0] - cue[0], dy = E.FOOT[1] - cue[1], l = Math.sqrt(dx * dx + dy * dy) || 1;
    aim = { dx: dx / l, dy: dy / l };
  }
  function ensurePlace() {
    if (!S || S.phase !== 'playing' || !S.ballInHand || !myTurn() || rolling()) { place = null; return; }
    if (!place) {
      const base = S.balls[0] || (S.isBreak ? E.CUE_START : [E.HEAD_X, E.H / 2]);
      const p = E.freeSpot(S.balls, Math.min(base[0], S.isBreak ? E.HEAD_X - E.R : base[0]), base[1], S.isBreak);
      place = { x: p[0], y: p[1] };
    }
    place.ok = !E.placementError(S.balls, place.x, place.y, S.isBreak);
  }

  // ── Texte ───────────────────────────────────────────────────────────────
  function lastText(L) {
    if (!L || !S) return '';
    const p = names[L.seat], o = names[1 - L.seat];
    const mine = S.groups[L.seat], theirs = S.groups[1 - L.seat];
    const groupNote = L.groupSet && mine ? ` · ${p}: ${GROUP[mine]}` : '';
    const placeNote = ` – ${o} legt die Weiße`;
    switch (L.code) {
      case 'break_pot': return `${p} versenkt beim Anstoß – nochmal`;
      case 'pot': return `${p} versenkt – nochmal` + groupNote;
      case 'no_pot': return `Nichts versenkt – ${o} ist dran`;
      case 'opp_pot': return `Keine eigene Kugel – ${o} ist dran`;
      case 'scratch': return 'Foul: Weiße versenkt' + placeNote;
      case 'no_hit': return 'Foul: nichts getroffen' + placeNote;
      case 'wrong_first': return `Foul: ${L.first === 8 ? 'die 8' : 'falsche Kugel'} zuerst getroffen` + placeNote;
      case 'no_rail': return 'Foul: keine Bande' + placeNote;
      case 'eight_win': return `${p} versenkt die 8 und gewinnt!`;
      case 'eight_early': return `${p} hat die 8 zu früh versenkt – ${o} gewinnt.`;
      case 'eight_foul': return `${p} versenkt die 8 mit Foul – ${o} gewinnt.`;
      case 'break_eight': return `Die 8 fällt beim Anstoß – ${p} gewinnt sofort!`;
      case 'break_eight_scratch': return `8 und Weiße fallen beim Anstoß – ${o} gewinnt.`;
      case 'left': return `${p} hat die Partie verlassen – ${o} gewinnt.`;
      default: return '';
    }
  }
  // Banner auf dem Tisch (liegt über dem Spielfeld, verschiebt nichts): Foul rot, Hinweis gelb, sonst weiß
  const FOUL_WHY = { scratch: 'Weiße versenkt', no_hit: 'Nichts getroffen', no_rail: 'Keine Bande berührt' };
  function bannerFor(L) {
    const p = names[L.seat], o = names[1 - L.seat], mine = S.groups[L.seat];
    if (L.foul) {
      const why = L.code === 'wrong_first' ? (L.first === 8 ? 'Die 8 zuerst getroffen' : 'Falsche Kugel zuerst') : FOUL_WHY[L.code];
      return why ? { kind: 'foul', title: 'Foul', text: why, sub: `${o} darf die Weiße setzen`, ms: 5200 } : null;
    }
    const grp = L.groupSet && mine ? ` · ${p}: ${GROUP[mine]}` : '';
    switch (L.code) {
      case 'break_pot': return { kind: 'info', text: `${p} versenkt beim Anstoß – nochmal`, ms: 3200 };
      case 'pot': return { kind: 'info', text: `${p} versenkt – nochmal` + grp, ms: 3200 };
      case 'no_pot': return { kind: 'info', text: `Nichts versenkt – ${o} ist dran`, ms: 3200 };
      case 'opp_pot': return { kind: 'info', text: `Keine eigene Kugel – ${o} ist dran`, ms: 3200 };
      default: return null;
    }
  }
  let bannerKey = '', bannerTimer = 0;
  function setBanner(b) {
    const el = $('#msg'); clearTimeout(bannerTimer);
    if (!b) { el.hidden = true; el.removeAttribute('data-kind'); el.textContent = ''; document.body.classList.remove('bl-banner-on'); return; }
    el.dataset.kind = b.kind;
    el.innerHTML = (b.title ? `<b>${esc(b.title)}</b>` : '') + `<span>${esc(b.text)}</span>` + (b.sub ? `<small>${esc(b.sub)}</small>` : '');
    el.hidden = false; document.body.classList.add('bl-banner-on'); el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
    if (b.ms) bannerTimer = setTimeout(() => { el.hidden = true; document.body.classList.remove('bl-banner-on'); }, b.ms);
    if (b.kind === 'foul') { const t = $('#tbl'); t.classList.remove('foulflash'); void t.offsetWidth; t.classList.add('foulflash'); }
  }
  function updateBanner() {
    if (!S || S.phase !== 'playing') { setBanner(null); bannerKey = ''; return; }
    if (anim) { setBanner(null); bannerKey = ''; return; }
    if (hold && S.pending) { if (bannerKey !== 'wait') { bannerKey = 'wait'; setBanner({ kind: 'wait', text: 'Ergebnis wird übertragen …' }); } return; }
    const key = S.round + ':' + S.shotNo + ':' + (S.last ? S.last.code : '');
    if (key === bannerKey) return;
    bannerKey = key;
    let b = S.last ? bannerFor(S.last) : null;
    if (!b && S.isBreak && myTurn()) b = { kind: 'hint', text: 'Anstoß – setz die Weiße hinter die Linie', ms: 5200 };
    setBanner(b);
  }
  // Schild am Spielerkasten: wer was darf – Weiße setzen / Anstoß / Jetzt die 8 / Foul
  function tagFor(seat, g, balls) {
    if (!S) return null;
    if (S.phase === 'over') return S.winner === seat ? { t: 'Sieg', c: '' } : null;
    if (S.turn === seat) {
      if (S.ballInHand) return S.isBreak ? { t: 'Anstoß', c: 'is-hand' } : { t: 'Weiße setzen', c: 'is-hand' };
      if (g && E.remaining(balls, g) === 0) return { t: 'Jetzt die 8', c: 'is-eight' };
      return { t: mode === 'online' && seat === mySeat ? 'Du bist dran' : 'am Zug', c: '' };
    }
    if (S.last && S.last.foul && S.last.seat === seat && !anim) return { t: 'Foul', c: 'is-foul' };
    return null;
  }
  const opts = () => E.cleanOpts(S && S.opts);

  // ── Anzeige ─────────────────────────────────────────────────────────────
  function renderPlayers() {
    for (const seat of [0, 1]) {
      const el = $('#pl' + seat); if (!el) continue;
      const g = groupOfSeat(seat), balls = (anim && anim.current) || (S && S.balls) || [];
      let ballsHtml = '';
      if (g) {
        const ids = g === 'solids' ? [1, 2, 3, 4, 5, 6, 7] : [9, 10, 11, 12, 13, 14, 15];
        ballsHtml = ids.map(i => RND.ballSvg(i, 22, !balls[i])).join('');
        if (ids.every(i => !balls[i])) ballsHtml += RND.ballSvg(8, 22, false);
      }
      const member = view && view.members ? view.members.find(m => m.seat === seat) : null;
      const away = mode === 'online' && (!member || member.away > AWAY_S);
      const active = S && S.phase === 'playing' && S.turn === seat;
      const winner = S && S.phase === 'over' && S.winner === seat;
      el.className = 'bl-player' + (active ? ' is-turn' : '') + (winner ? ' is-winner' : '') + (away ? ' is-away' : '');
      el.style.setProperty('--seat', SEAT_COLORS[seat]);
      const sub = away ? `<em class="bl-off">${member ? 'offline' : 'weg'}</em>` : '';
      el.innerHTML = `${avatarHtml(seat, member, 'bl-pav')}
        <span class="bl-pinfo"><span class="bl-prow"><b class="bl-pname"${profileAttrs(member)}>${esc(names[seat])}</b><span class="bl-gtag is-${g || 'open'}">${g ? GROUP[g] : 'offen'}</span>${sub}</span>
        <span class="bl-pballs">${ballsHtml}</span></span>${(tag => tag ? `<span class="bl-turn-tag ${tag.c}">${tag.t}</span>` : '')(tagFor(seat, g, balls))}`;
    }
  }
  // Profilbild (online, vom Konto) bzw. lokal eine Kugel der eigenen Gruppe (voll/gestreift); Klick öffnet das Profil
  function profileAttrs(member) {
    const PI = window.SpioniroPlayerIdentity;
    return member && member.account_id && PI && PI.profileAttrs ? PI.profileAttrs({ user_id: member.account_id }) : '';
  }
  function avatarHtml(seat, member, cls) {
    if (mode === 'online' && member && window.SpioniroUI && window.SpioniroUI.avatar) {
      const inner = window.SpioniroUI.avatar(member.avatar || '', '');
      if (inner) return `<span class="av ${cls || ''}" style="--seat:${SEAT_COLORS[seat]}"${profileAttrs(member) || ' aria-hidden="true"'}>${inner}</span>`;
    }
    return `<span class="av bl-gav ${cls || ''}" style="--seat:${SEAT_COLORS[seat]}" aria-hidden="true">${RND.groupSvg(groupOfSeat(seat), SEAT_COLORS[seat], 40)}</span>`;
  }
  function renderHud() {
    if (!S) return;
    if (S.phase !== 'over') $('#btnEnd').hidden = true;
    renderPlayers();
    updateBanner();
    const aimOk = canAim();
    $('#power').disabled = !aimOk;
    $('#btnShoot').disabled = !canShoot();
    $('#powerVal').textContent = Math.round(power * 100) + ' %';
    $('#power').style.setProperty('--p', Math.round(power * 100) + '%');
    $('.bl-controls').classList.toggle('is-idle', !aimOk);
    // Verbindung
    const banner = $('#connBanner');
    let text = '';
    if (mode === 'online') {
      if (!connOk) text = 'Verbindung unterbrochen – neuer Versuch läuft …';
      else if (view && S.phase !== 'over') {
        const opp = view.members.find(m => m.seat !== mySeat);
        if (!opp) text = `${names[1 - mySeat]} hat den Raum verlassen.`;
        else if (opp.away > AWAY_S) text = `${firstName(opp.name)} ist nicht verbunden – warte auf die Rückkehr`;
      }
    }
    banner.textContent = text; banner.hidden = !text;
  }
  function frameBalls(f) {
    const out = new Array(16);
    for (let i = 0; i < 16; i++) out[i] = isNaN(f[i * 2]) ? null : [f[i * 2], f[i * 2 + 1]];
    return out;
  }
  function draw() {
    if (!S || $('#game').hidden) return;
    let balls = S.balls, a = null, cueVisible = false, guide = null, scenePlace = null;
    if (anim) { balls = anim.current; a = anim.shot; cueVisible = strike < 1; }
    else if (hold && S.pending && hold.no === S.pending.no) balls = hold.balls;
    else if (canAim()) {
      ensurePlace();
      a = aim; cueVisible = true; scenePlace = place;
      const cue = place ? [place.x, place.y] : balls[0];
      if (cue) guide = E.aimGuide(balls, cue[0], cue[1], aim.dx, aim.dy);
    }
    const still = !!(window.SpioniroUI && window.SpioniroUI.reducedMotion && window.SpioniroUI.reducedMotion());
    renderer.draw({
      balls, aim: a, power: anim ? anim.shot.power : power, guide, place: scenePlace, cueVisible, strike,
      kitchen: !!(scenePlace && S.isBreak), paths: opts().guide, pulse: still ? 0.25 : (performance.now() / 1100) % 1,
      cueSkin: mode === 'local' || myTurn() ? myCue() : '',
    });
    if (scenePlace && !still && !pulseRaf) pulseRaf = requestAnimationFrame(() => { pulseRaf = 0; draw(); });
  }
  let pulseRaf = 0;
  // Ausgerüstete Queue aus dem Levelsystem (progress.js; freigeschaltet über Online-Partien)
  function myCue() { const P = window.SpioniroProgress; const k = P && P.equipped ? P.equipped('cue') : ''; return /^cue\.(wood|neon|gold)$/.test(k) ? k.slice(4) : ''; }
  document.addEventListener('spioniro:progress', () => draw());
  // Nach einer Online-Partie: neuen Stand holen (meldet eine neue Queue) und den Weg zur nächsten zeigen
  function showCueProgress() {
    const P = window.SpioniroProgress, acc = window.SpioniroAccount;
    if (mode !== 'online' || !P || !acc || !acc.isLoggedIn || !acc.isLoggedIn()) return;
    P.me(true).then(() => {
      const host = $('#endText'); if (!host || !host.parentNode) return;
      let el = $('#endProgress');
      if (!el) { el = document.createElement('p'); el.id = 'endProgress'; el.className = 'end-progress'; host.parentNode.insertBefore(el, host.nextSibling); }
      el.textContent = P.nextHint('cue');
      el.hidden = !el.textContent;
    }).catch(() => {});
  }
  function refresh() { ensurePlace(); renderHud(); draw(); }

  // ── Animation ───────────────────────────────────────────────────────────
  function startAnim(before, shot, sim, onDone) {
    anim = { shot, seat: shot.seat != null ? shot.seat : S.turn, sim, t0: performance.now(), current: before.map(b => (b ? b.slice() : null)), fi: -1, lastSound: 0, onDone };
    strike = 0; place = null;
    renderHud();
    requestAnimationFrame(stepAnim);
  }
  function stepAnim(now) {
    const a = anim; if (!a) return;
    const t = now - a.t0;
    if (t < STRIKE_MS) { strike = t / STRIKE_MS; draw(); requestAnimationFrame(stepAnim); return; }
    if (!a.hit) { a.hit = true; strike = 1; ui('sfx', 'card'); try { navigator.vibrate && a.shot.power > 0.6 && navigator.vibrate(12); } catch (_) {} }
    const frames = a.sim.frames, fi = Math.min(frames.length - 1, Math.floor((t - STRIKE_MS) / (1000 / 60)));
    if (fi !== a.fi) {
      let pocket = false, knock = 0;
      for (const s of a.sim.sounds) if (s.f > a.fi && s.f <= fi) { if (s.k === 'pocket') pocket = true; else if (s.k === 'ball') knock = Math.max(knock, s.s); }
      if (pocket) ui('sfx', 'pop');
      else if (knock > 220 && now - a.lastSound > 60) { a.lastSound = now; ui('sfx', 'tick'); }
      a.fi = fi; a.current = frameBalls(frames[fi]);
      if (pocket) renderPlayers();
    }
    draw();
    if (fi >= frames.length - 1) { anim = null; strike = 0; a.onDone(a.sim); return; }
    requestAnimationFrame(stepAnim);
  }
  function afterShotFx(prev) {
    if (!S) return;
    if (S.phase === 'over') return;
    if (S.last && S.last.foul) { ui('sfx', 'error'); try { navigator.vibrate && navigator.vibrate([20, 40, 20]); } catch (_) {} }
    else if (prev && prev.turn !== S.turn) ui('sfx', 'whoosh');
  }

  // ── Lokal ───────────────────────────────────────────────────────────────
  function startLocal() {
    names = ['Spieler 1', 'Spieler 2'];
    try { localStorage.setItem('sp-billiard-opts', JSON.stringify(localOpts)); } catch (_) {}
    stopOnline();
    mode = 'local'; mySeat = null; view = null;
    newLocalGame(0, 1);
  }
  function newLocalGame(breaker, round) {
    S = E.newGame(breaker, round, null, localOpts); place = null; hold = null; endShown = null;
    show('game'); defaultAim(); refresh();
  }
  function shootLocal(shot) {
    const start = Object.assign({}, S, { balls: S.balls.slice(), ballInHand: false });
    if (S.ballInHand) start.balls[0] = [place.x, place.y];
    S = start;
    const sim = E.simulate(start.balls, shot);
    startAnim(start.balls, Object.assign({ seat: start.turn }, shot), sim, () => {
      S = E.applyShot(start, sim);
      refresh(); afterShotFx(start);
      if (S.phase === 'over') showEnd();
    });
  }

  // ── Stoßen ──────────────────────────────────────────────────────────────
  function shoot() {
    if (!canShoot()) return;
    const shot = { dx: aim.dx, dy: aim.dy, power: Math.max(0.01, Math.min(1, power)) };
    if (mode === 'local') shootLocal(shot); else shootOnline(shot);
  }
  async function shootOnline(shot) {
    busy = true; renderHud();
    const st = S;
    try {
      const v = await Net.shoot(room, st.shotNo, Object.assign({}, shot, st.ballInHand ? { cx: place.x, cy: place.y } : {}));
      place = null;
      acceptView(v);
    } catch (e) {
      status('#gameStatus', e.message, true); ui('sfx', 'error');
      if (watcher) watcher.now();
    } finally { busy = false; refresh(); }
  }

  // ── Online ──────────────────────────────────────────────────────────────
  function onlineError(e) { status('#menuStatus', (e && e.message) || 'Verbindung fehlgeschlagen.', true); ui('sfx', 'error'); }
  function setMenuBusy(on) { for (const id of ['#smCreate', '#smJoin']) $(id).disabled = on; }
  function needAccount() {
    const a = window.SpioniroAccount;
    if (a && a.isLoggedIn && a.isLoggedIn()) return false;
    status('#menuStatus', 'Online spielen geht nur mit Konto. Melde dich an oder registriere dich.', true);
    return true;
  }
  async function createRoom() {
    if (needAccount()) return;
    if (!Net.available()) return onlineError(new Error('Online-Modus ist gerade nicht verfügbar.'));
    setMenuBusy(true); status('#menuStatus', 'Raum wird erstellt …');
    try { enterRoom(await Net.create()); status('#menuStatus', ''); } catch (e) { onlineError(e); } finally { setMenuBusy(false); }
  }
  async function joinRoom(code) {
    code = String(code || '').trim().toUpperCase();
    if (!/^[A-Z2-9]{6}$/.test(code)) { status('#menuStatus', 'Der Code hat 6 Zeichen (Buchstaben und Ziffern).', true); return; }
    if (needAccount()) return;
    if (!Net.available()) return onlineError(new Error('Online-Modus ist gerade nicht verfügbar.'));
    setMenuBusy(true); status('#menuStatus', 'Trete bei …');
    try { enterRoom(await Net.join(code)); status('#menuStatus', ''); } catch (e) { onlineError(e); } finally { setMenuBusy(false); }
  }
  async function resume(sess, quiet) {
    room = { roomId: sess.roomId, code: sess.code, token: sess.token };
    try {
      const v = await Net.sync(room);
      if (quiet && v.state.phase === 'over') { Net.forget(); room = null; setResume(false); return; }
      v.token = sess.token;
      enterRoom(v);
      ui('toast', 'Willkommen zurück in der Partie!');
    } catch (e) {
      if (/Kein Zugriff/.test(e.message)) { Net.forget(); room = null; setResume(false); return; }
      room = null;
      setResume(true);
      status('#menuStatus', 'Deine laufende Partie konnte nicht geladen werden: ' + e.message, true);
    }
  }
  function stopOnline() {
    if (watcher) watcher.stop();
    watcher = null; clearTimeout(settleTimer);
  }
  function enterRoom(v) {
    stopOnline();
    mode = 'online'; room = { roomId: v.room_id, code: v.code, token: v.token || (room && room.token) };
    view = null; seenRound = null; anim = null; hold = null; endShown = null; connOk = true;
    setResume(false);
    acceptView(v);
    watcher = Net.watch(room, (nv, err) => {
      if (!nv) { roomGone(err); return; }
      acceptView(nv);
    }, ok => { connOk = ok; renderHud(); if (!$('#lobby').hidden) renderLobby(); draw(); });
    try { history.replaceState(null, '', location.pathname); } catch (_) {}
  }
  function roomGone() {
    stopOnline(); Net.forget(); clearSocial();
    room = null; view = null; S = null; mode = null; anim = null;
    show('menu'); menuReset();
    status('#menuStatus', 'Diesen Raum gibt es nicht mehr.', true);
  }
  function syncNames(v) {
    for (const m of v.members) names[m.seat] = m.name;
    for (const s of [0, 1]) if (!names[s] || (!v.members.find(m => m.seat === s) && /^Spieler [12]$/.test(names[s]))) names[s] = names[s] || 'Spieler ' + (s + 1);
  }
  // Presence für Einladungen: Der Server erlaubt „Einladen“ nur, wenn der Absender als „in dieser Lobby“ gemeldet ist
  let socialKey = '';
  function syncSocial() {
    const SS = window.SpioniroSocial;
    if (!SS || !SS.setGameContext || mode !== 'online' || !view) return;
    const phase = view.state.phase === 'lobby' ? 'IN_LOBBY' : 'IN_GAME', size = view.members.length;
    const key = [view.code, phase, size].join('|');
    if (key === socialKey) return;
    socialKey = key;
    try {
      SS.setGameContext({ gameId: 'billiard', lobbyId: view.code, matchId: view.code, joinUrl: SS.buildJoinUrl ? SS.buildJoinUrl('billiard', view.code) : '/games/billiard/?join=' + view.code,
        joinPermission: 'INVITE_ONLY', status: phase, lateJoin: phase === 'IN_LOBBY', capacity: 2, size });
    } catch (_) {}
  }
  function clearSocial() {
    socialKey = '';
    try { const r = window.SpioniroSocial && window.SpioniroSocial.clearGameContext && window.SpioniroSocial.clearGameContext({ finished: true }); if (r && r.catch) r.catch(() => {}); } catch (_) {}
  }
  function acceptView(v) {
    if (!v || mode !== 'online') return;
    if (view && v.room_id === view.room_id && v.version < view.version) return;   // veraltete Antwort
    view = v; mySeat = v.seat; syncNames(v); syncSocial();
    const st = v.state;
    if (st.phase === 'lobby') { S = null; anim = null; show('lobby'); renderLobby(); return; }
    if (anim) { afterAnimView = v; renderPlayers(); renderHud(); return; }   // nach der Animation übernehmen
    if (seenRound !== st.round) {
      const first = seenRound === null;
      seenRound = st.round; endShown = null; hold = null; place = null;
      seenShot = st.pending ? st.pending.no - 1 : st.shotNo - 1;
      if (!first) hideEnd();
      S = st; if (!first || st.shotNo === 0) defaultAim();
    }
    if ($('#game').hidden) show('game');
    // neuer Stoß rollt
    if (st.pending && st.pending.no > seenShot) {
      seenShot = st.pending.no; S = st;
      playOnline(st.balls, st.pending, true);
      return;
    }
    // Stoß verpasst (schon ausgewertet): aus lastShot nachspielen
    if (!st.pending && st.lastShot && st.lastShot.no > seenShot && st.lastShot.no === st.shotNo - 1) {
      seenShot = st.lastShot.no;
      S = Object.assign({}, st, { balls: st.lastShot.before, phase: 'playing', turn: st.lastShot.seat, last: null, pending: null });
      afterAnimView = v;
      playOnline(st.lastShot.before, st.lastShot, false);
      return;
    }
    const prev = S;
    S = st;
    if (!st.pending) hold = null;
    refresh();
    if (prev && prev.shotNo !== st.shotNo) afterShotFx(prev);
    if (st.phase === 'over') showEnd(); else hideEnd();
    status('#gameStatus', '');
  }
  function playOnline(before, shot, open) {
    const sim = E.simulate(before, shot);
    if (open) settleLater(shot.no, sim, shot.seat === mySeat ? 0 : 3500);   // Schütze meldet sofort, sonst Rückfall
    startAnim(before, shot, sim, () => {
      hold = { no: shot.no, balls: sim.balls };
      const v = afterAnimView || view; afterAnimView = null;
      view = null;   // Version erneut annehmen
      acceptView(v);
    });
  }
  function settleLater(no, sim, delay) {
    clearTimeout(settleTimer);
    const go = async tries => {
      const st = (afterAnimView || view || {}).state;
      if (!room || !st || !st.pending || st.pending.no !== no) return;   // schon ausgewertet
      try {
        const v = await Net.settle(room, no, sim.balls, sim.events);
        if (anim) afterAnimView = v; else acceptView(v);
      } catch (e) {
        if (tries < 5) settleTimer = setTimeout(() => go(tries + 1), 1200 * (tries + 1));
        else status('#gameStatus', e.message, true);
      }
    };
    settleTimer = setTimeout(() => go(0), delay);
  }
  function renderLobby() {
    if (!view || !lobbyUi) return;
    const host = mySeat === 0, full = view.members.length >= 2, o = E.cleanOpts(view.state.opts);
    const hostName = (view.members.find(m => m.seat === 0) || {}).name || 'der Host';
    lobbyUi.render({
      code: view.code, isHost: host, cfg: { guide: o.guide, firstHit: o.firstHit },
      players: view.members.map(m => ({ id: String(m.seat), uid: m.account_id, name: m.name, avatar: m.avatar || '', dot: SEAT_COLORS[m.seat], host: m.seat === 0, me: m.seat === mySeat, off: m.away > AWAY_S })),
      startText: 'Partie starten', startDisabled: !full || !connOk,
      hint: !full ? 'Teile den Code oder den Einladungslink.' : host ? 'Ihr seid komplett – los geht’s!' : `Warte, bis ${hostName} die Partie startet …`,
    });
    lobbyUi.status(connOk ? '' : 'Verbindung unterbrochen – neuer Versuch läuft …', !connOk);
  }
  async function configureOnline(key, value) {
    const o = Object.assign({}, E.cleanOpts(view && view.state.opts), { [key]: !!value });
    try { acceptView(await Net.configure(room, o)); } catch (e) { lobbyUi.status(e.message, true); renderLobby(); }
  }
  async function startOnline() {
    try { acceptView(await Net.start(room)); } catch (e) { lobbyUi.status(e.message, true); renderLobby(); }
  }
  async function leaveOnline() {
    const r = room; stopOnline(); clearSocial(); room = null; view = null; S = null; mode = null; anim = null;
    show('menu'); menuReset();
    if (r) await Net.leave(r);
  }

  // ── Spielende + Revanche ────────────────────────────────────────────────
  function showEnd() {
    if (!S || S.phase !== 'over') return;
    const key = (mode || '') + ':' + S.round;
    const w = S.winner, l = 1 - w, VS = window.SpioniroVersusEnd;
    $('#endTitle').textContent = mode === 'online' ? (w === mySeat ? 'Du hast gewonnen!' : `${names[w]} gewinnt!`) : `${names[w]} gewinnt!`;
    $('#endText').textContent = lastText(S.last);
    if (endShown !== key) showCueProgress();
    if (VS) {
      const side = (seat, won) => {
        const g = S.groups[seat];
        const member = view && view.members ? view.members.find(m => m.seat === seat) : null;
        const av = avatarHtml(seat, member, '');
        return { avatar: av, attrs: profileAttrs(member), name: names[seat], me: mode === 'online' && seat === mySeat,
          pts: g ? String(7 - E.remaining(S.balls, g)) : '0', ptsLabel: 'versenkt', stat: g ? GROUP_LONG[g] : 'ohne Gruppe', tag: won ? 'Sieg' : 'Niederlage' };
      };
      $('#endVs').innerHTML = VS.html({ winner: side(w, true), loser: side(l, false) });
    }
    renderRematch();
    const wasHidden = $('#endOverlay').hidden;
    $('#endOverlay').hidden = false; $('main').inert = true;
    if (endShown !== key) {
      endShown = key;
      const iWon = mode === 'local' || w === mySeat;
      ui('sfx', iWon ? 'win' : 'lose'); if (iWon) ui('confetti', 120);
    }
    if (wasHidden) setTimeout(() => $('#endRematch').focus({ preventScroll: true }), 60);
  }
  function renderRematch() {
    const btn = $('#endRematch'), note = $('#endNote');
    if (mode !== 'online') { btn.disabled = false; btn.textContent = 'Revanche'; note.textContent = 'Der andere Spieler stößt an.'; return; }
    const votes = (S && S.rematch) || [false, false], opp = 1 - mySeat;
    const oppHere = view && view.members.some(m => m.seat === opp);
    if (!oppHere) { btn.disabled = true; btn.textContent = 'Revanche'; note.textContent = `${names[opp]} hat den Raum verlassen.`; return; }
    if (votes[mySeat]) { btn.disabled = true; btn.textContent = `Warte auf ${names[opp]} …`; note.textContent = 'Revanche angefragt.'; }
    else if (votes[opp]) { btn.disabled = false; btn.textContent = 'Revanche annehmen'; note.textContent = `${names[opp]} möchte eine Revanche!`; }
    else { btn.disabled = false; btn.textContent = 'Revanche'; note.textContent = 'Beide müssen zustimmen. Der andere Spieler stößt an.'; }
  }
  function hideEnd() { $('#endOverlay').hidden = true; $('main').inert = false; }
  async function rematch() {
    if (mode === 'local') { hideEnd(); newLocalGame(1 - S.breaker, S.round + 1); return; }
    $('#endRematch').disabled = true;
    try { acceptView(await Net.rematch(room)); } catch (e) { $('#endNote').textContent = e.message; renderRematch(); }
  }
  async function toMenu() {
    hideEnd();
    if (mode === 'online') { await leaveOnline(); return; }
    mode = null; S = null; show('menu'); menuReset();
  }

  // ── Eingabe: Zielen, Weiße ziehen, Feinjustierung, Tastatur ─────────────
  function setAimTo(w) {
    const cue = place ? [place.x, place.y] : S.balls[0];
    if (!cue) return;
    const dx = w.x - cue[0], dy = w.y - cue[1], l = Math.sqrt(dx * dx + dy * dy);
    if (l < E.R * 0.8) return;
    aim = { dx: dx / l, dy: dy / l }; draw();
  }
  function movePlace(w) {
    let x = Math.max(E.R, Math.min(E.W - E.R, w.x)), y = Math.max(E.R, Math.min(E.H - E.R, w.y));
    if (S.isBreak) x = Math.min(x, E.HEAD_X);
    place = { x, y, ok: !E.placementError(S.balls, x, y, S.isBreak) };
    renderHud(); draw();
  }
  canvas.addEventListener('pointerdown', e => {
    if (!canAim()) return;
    const w = renderer.toWorld(e.clientX, e.clientY);
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    const grab = Math.max(E.R * 2.2, 34 / renderer.pxPerUnit());
    if (S.ballInHand && place && Math.hypot(w.x - place.x, w.y - place.y) < grab) { drag = 'place'; movePlace(w); }
    else { drag = 'aim'; setAimTo(w); }
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag || !canAim()) return;
    const w = renderer.toWorld(e.clientX, e.clientY);
    if (drag === 'place') movePlace(w); else setAimTo(w);
  });
  const endDrag = () => { if (drag === 'place') ui('sfx', place && place.ok ? 'pop' : 'error'); drag = null; };
  canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag);

  function rotate(rad) { const c = Math.cos(rad), s = Math.sin(rad); aim = { dx: aim.dx * c - aim.dy * s, dy: aim.dx * s + aim.dy * c }; const l = Math.sqrt(aim.dx * aim.dx + aim.dy * aim.dy); aim.dx /= l; aim.dy /= l; draw(); }
  const STEP = 0.0035;   // Feinjustierung per Tastatur (← →)
  $('#power').addEventListener('input', e => { power = Number(e.target.value) / 100; renderHud(); draw(); });
  $('#btnShoot').addEventListener('click', shoot);
  document.addEventListener('keydown', e => {
    if ($('#game').hidden || !$('#endOverlay').hidden || !$('#rulesOverlay').hidden) {
      if (e.key === 'Escape' && !$('#rulesOverlay').hidden) closeRules();
      return;
    }
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    if (tag === 'INPUT' && document.activeElement.type !== 'range') return;
    if (!canAim()) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      if (tag === 'INPUT') return;   // Regler bedient sich selbst
      e.preventDefault(); rotate((e.key === 'ArrowLeft' ? -1 : 1) * STEP * (e.shiftKey ? 8 : 2));
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && tag !== 'INPUT') {
      e.preventDefault(); power = Math.max(0.01, Math.min(1, power + (e.key === 'ArrowUp' ? 0.02 : -0.02)));
      $('#power').value = Math.round(power * 100); renderHud(); draw();
    } else if (e.key === ' ' && tag !== 'BUTTON') { e.preventDefault(); shoot(); }
  });

  // ── Startmenü + Lobby: gleiche Oberfläche wie bei den anderen Spielen (games/shared) ──
  try { localOpts = E.cleanOpts(JSON.parse(localStorage.getItem('sp-billiard-opts') || 'null')); } catch (_) {}
  const SWITCHES = [
    { key: 'guide', label: 'Laufrichtung anzeigen', sub: 'wohin die getroffene Kugel rollt', kind: 'switch' },
    { key: 'firstHit', label: 'Eigene Kugel zuerst treffen', sub: 'sonst Foul', kind: 'switch', desc: cfg => (cfg.firstHit ? '' : 'Aus: Jede Kugel darf zuerst berührt werden.') },
  ];
  soloUi = window.SpioniroMpLobby.create({
    root: $('#localSetup'), solo: true, title: 'Lokal spielen', gameId: 'billiard', gameName: 'Billard', settings: SWITCHES,
    onChange(k, v) { localOpts = Object.assign({}, localOpts, { [k]: !!v }); renderSolo(); },
    onStart() { startLocal(); },
  });
  function renderSolo() { soloUi.render({ code: '', players: [], cfg: localOpts, isHost: true, startText: 'Los geht’s' }); }
  lobbyUi = window.SpioniroMpLobby.create({
    root: $('#lobby'), gameId: 'billiard', gameName: 'Billard', maxPlayers: 2, title: 'Lobby',
    joinUrl: c => '/games/billiard/?join=' + encodeURIComponent(c), settings: SWITCHES,
    onChange(k, v) { configureOnline(k, v); }, onStart() { startOnline(); },
  });
  const MENU_ART = '<svg viewBox="0 0 220 130"><g stroke="#150f2b" stroke-width="4" stroke-linejoin="round">'
    + '<rect x="14" y="20" width="192" height="100" rx="20" fill="#a8673a"/><rect x="28" y="33" width="164" height="74" rx="8" fill="#2fb67a"/>'
    + '<g fill="#150f2b"><circle cx="30" cy="35" r="8"/><circle cx="110" cy="31" r="7"/><circle cx="190" cy="35" r="8"/><circle cx="30" cy="105" r="8"/><circle cx="110" cy="109" r="7"/><circle cx="190" cy="105" r="8"/></g>'
    + '<circle cx="140" cy="62" r="9" fill="#ffd23f"/><circle cx="155" cy="54" r="9" fill="#ff4d5e"/><circle cx="155" cy="70" r="9" fill="#231a3d"/><circle cx="170" cy="62" r="9" fill="#3fa7ff"/>'
    + '<circle class="sm-bob" cx="70" cy="70" r="9" fill="#fff7ea"/>'
    + '<path d="M58 76 6 104" stroke-width="10" stroke-linecap="round"/><path d="M58 76 6 104" stroke="#f2c6a0" stroke-width="4" stroke-linecap="round"/></g></svg>';
  startMenu = window.SpioniroStartMenu.mount({
    into: '#menuMount', title: 'Billard', sub: '8-Ball · zu zweit an einem Gerät oder online', art: MENU_ART,
    localFirst: true, createLabel: 'Lobby erstellen', createIcon: 'users', localLabel: 'Lokal spielen', localSub: 'Abwechselnd an einem Gerät', localIcon: 'users',
    codeNumeric: false, codeMax: 6, codePlaceholder: 'Lobby-Code',
    onLocal: () => { renderSolo(); }, setup: ['#localSetup'],
    onCreate: () => createRoom(), onJoin: code => joinRoom(code), status: ['#menuStatus'],
    extras: [{ id: 'btnResume', label: 'Zurück in die Partie', icon: 'refresh', cls: 'sm-accent', order: -1, onClick: () => { const s = Net.session(); status('#menuStatus', ''); if (s) resume(s, false); } }],
  });
  setResume(false);
  { // kleiner „Regeln“-Link unter der Startkarte
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'bl-link'; b.id = 'btnRulesMenu';
    b.innerHTML = (window.SpioniroIcons ? window.SpioniroIcons.svg('question') : '') + ' Regeln';
    startMenu.card.appendChild(b);
    b.addEventListener('click', openRules);
  }
  renderSolo();
  $('#btnRules').addEventListener('click', openRules);
  $('#endRematch').addEventListener('click', rematch);
  $('#endMenu').addEventListener('click', toMenu);
  $('#endView').addEventListener('click', () => { hideEnd(); $('#btnEnd').hidden = false; });
  $('#btnEnd').addEventListener('click', () => { $('#btnEnd').hidden = true; showEnd(); });
  $('#rulesClose').addEventListener('click', closeRules);
  $('#rulesOverlay').addEventListener('click', e => { if (e.target === e.currentTarget) closeRules(); });

  $('#backLink').addEventListener('click', async e => {
    if (!$('#menu').hidden) {                            // Menü → Startseite; offene Lokal-Einstellungen zuerst schließen
      if (startMenu.card.classList.contains('sm-hidden')) { e.preventDefault(); startMenu.reset(); }
      return;
    }
    e.preventDefault();
    if (mode === 'online') {
      const inGame = S && S.phase === 'playing';
      const ok = !window.SpioniroUI || !window.SpioniroUI.confirm ? true : await window.SpioniroUI.confirm(inGame
        ? { title: 'Partie verlassen?', text: 'Wenn du jetzt gehst, gibst du die Partie auf. Willst du nur kurz weg, lass die Seite einfach offen oder komm über den Code zurück.', ok: 'Aufgeben', cancel: 'Weiterspielen' }
        : { title: 'Raum verlassen?', text: 'Du kehrst zum Menü zurück.', ok: 'Verlassen', cancel: 'Bleiben' });
      if (ok) await leaveOnline();
      return;
    }
    if (mode === 'local' && S && S.phase === 'playing') {
      const ok = !window.SpioniroUI || !window.SpioniroUI.confirm ? true : await window.SpioniroUI.confirm({ title: 'Partie beenden?', text: 'Der aktuelle Spielstand geht verloren.', ok: 'Beenden', cancel: 'Weiterspielen' });
      if (!ok) return;
    }
    toMenu();
  });

  // Größe
  const relayout = () => { if (!$('#game').hidden) { renderer.resize(); draw(); } };
  window.addEventListener('resize', relayout);
  if (window.ResizeObserver) new ResizeObserver(relayout).observe($('.bl-table'));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(relayout);

  // ── Start ───────────────────────────────────────────────────────────────
  $('#power').value = Math.round(power * 100);
  show('menu'); menuReset();
  const join = (new URLSearchParams(location.search).get('join') || '').toUpperCase();
  const sess = Net.session();
  if (/^[A-Z2-9]{6}$/.test(join)) {
    if (sess && sess.code === join) resume(sess, false);
    else {
      $('#smCode').value = join;
      const go = () => joinRoom(join);
      if (window.SpioniroOnlineGate) window.SpioniroOnlineGate.run(go, { invite: true }); else go();
    }
  } else if (sess) {
    setResume(true);
    resume(sess, true);
  }

  // Levelsystem: ausgerüstete Queue auffrischen (Wechsel passiert in den Profileinstellungen)
  if (window.SpioniroProgress && window.SpioniroAccount && window.SpioniroAccount.isLoggedIn && window.SpioniroAccount.isLoggedIn()) window.SpioniroProgress.me(true).catch(() => {});

  // Für Tests: Zustand lesen, Bildschirmpunkte berechnen. Einen Stand laden geht nur lokal (online prüft der Server).
  window.__billiard = {
    get state() { return S; }, get mode() { return mode; }, get seat() { return mySeat; }, get anim() { return !!anim; },
    get aim() { return aim; }, get opts() { return opts(); }, get place() { return place; }, get room() { return room; }, get conn() { return connOk; },
    toClient: (x, y) => renderer.toClient(x, y),
    loadLocal(st) { if (mode !== 'local' || anim) return false; S = JSON.parse(JSON.stringify(st)); place = null; endShown = null; hideEnd(); refresh(); return true; },
  };
})();
