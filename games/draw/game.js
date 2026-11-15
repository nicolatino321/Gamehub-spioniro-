/**
 * Zeichnen & Raten – Client.
 *
 * Der Server (supabase/schema/62_draw_guess.sql) ist autoritativ: Wort, Zeiten, Punkte, Rechte.
 * Dieser Client zeigt nur an und schickt Eingaben:
 *   • Raum-State   game_rooms.state (Realtime-UPDATE + Abfrage als Rückfallebene)
 *   • Zeichnung    public.draw_ops – maßgeblich, auch für Reconnects. Zusätzlich sendet der Zeichner
 *                  jedes Segment per Realtime-Broadcast als Vorschau (geringere Verzögerung); die
 *                  Vorschau wird ersetzt, sobald die gespeicherte Op ankommt.
 *   • Chat         public.draw_chat (nur vis='all'); Nachrichten von „Wissenden“ über draw_solved_chat
 *   • Zeit         draw_sync (alle 4 s + zu jeder Frist) liefert die Serverzeit und löst Übergänge aus.
 * Sitzung (Raum, Spieler-ID, Mitglieds-Token) liegt in localStorage → Neuladen = Wiedereinstieg.
 */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const L = window.DrawLogic;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sfx = n => { try { window.SpioniroUI?.sfx?.(n); } catch (_) {} };
  const confetti = n => { try { window.SpioniroUI?.confetti?.(n); } catch (_) {} };
  const SKEY = 'sp-draw-session';
  const PHASES_GAME = ['choose', 'draw', 'turnEnd'];
  const chatScroll = window.DrawChatScroll.create($('#chatList'));

  // ── Zustand ─────────────────────────────────────────────────────────
  let sb = null, board = null, channel = null, chanOk = false, chanRetry = 0;
  let room = null;                 // { id, code, pid, token }
  let st = {}, ver = -1, hostId = null, members = [], membersAt = 0;
  let offset = 0, bestRtt = Infinity, lastDueSync = 0, loops = [];
  // Zeichnung des aktuellen Zugs
  let opTurn = 0, model = L.newModel(), opRows = [], opSeqs = new Set(), confirmed = new Set(), lastSeq = 0, fetchCursor = 0, opsBusy = false;
  const previews = new Map();
  let drawerMode = false, becoming = false, nextId = 1, cur = null, queue = [], inflight = false, flushTimer = 0, previewRaf = 0;
  const tool = { kind: 'brush', color: '#000000', size: 10, hue: 330 };
  // Geheimnisse des Zeichners (Wortvorschläge/Wort). Gelten nur für genau diesen Raum UND Zug: Zugnummern beginnen in jedem Raum bei 1 –
  // früher stand nach einem Raumwechsel ohne Neuladen das Wort aus dem alten Raum im Kopf (Zeichner ≠ Wort der Rater).
  let secret = { room: null, turn: 0, choices: null, word: null }, secretBusy = false;
  const secretOf = s => (room && secret.room === room.id && secret.turn === s.turn ? secret : null);
  // Chat
  let chatIds = new Set(), chatLast = 0, solvedLast = 0, solvedSeen = -1;
  // Anzeige
  let lobbyKnown = null, overlayKey = '', prevMask = '', pendingDeltas = {}, finalShown = 0, settingsPending = null, cfgTimer = 0, customTimer = 0, customLoaded = false, kickArmed = null, socialSig = '';

  // ── Hilfen ──────────────────────────────────────────────────────────
  const now = () => Date.now() + offset;
  const me = () => room?.pid;
  const one = r => (Array.isArray(r) ? r[0] : r);
  const errText = e => (e && (e.message || e.error_description || e.details)) || 'Verbindung fehlgeschlagen.';
  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  function acc() { try { const a = window.SpioniroAccount; return a?.isLoggedIn?.() ? a : null; } catch (_) { return null; } }
  function myId() {
    const a = acc(), uid = a?.getUserId?.();
    if (uid) return 'u:' + String(uid).slice(0, 72);
    try { let g = localStorage.getItem('sp-draw-id'); if (!g) { g = uuid(); localStorage.setItem('sp-draw-id', g); } return 'g:' + g; } catch (_) { return 'g:' + uuid(); }
  }
  function myName() {
    const a = acc(); try { if (a) return String(a.getDisplayName() || a.getUsername() || 'Spieler').slice(0, 24); } catch (_) {}
    try { return (localStorage.getItem('spyUsername') || 'Spieler').slice(0, 24); } catch (_) { return 'Spieler'; }
  }
  function myAvatar() { try { const s = acc()?.getSnapshot?.(); return String(s?.avatar || '').slice(0, 80); } catch (_) { return ''; } }
  const prof = id => (st.profiles && st.profiles[id]) || {};
  const nameOf = id => prof(id).n || members.find(m => m.player_id === id)?.player_name || 'Spieler';
  const profileAttrs = id => window.SpioniroPlayerIdentity?.profileAttrs({id}) || '';
  const friendAction = id => window.SpioniroPlayerIdentity?.friendButton({id}) || '';
  function avatar(id, cls) {
    const a = prof(id).a, n = nameOf(id);
    const inner = window.SpioniroUI?.avatar ? window.SpioniroUI.avatar(a || '', '') : `<span class="av-fallback">${esc(n.slice(0, 1).toUpperCase())}</span>`;
    const link = profileAttrs(id);
    return `<span class="av ${cls || ''}"${link || ' aria-hidden="true"'}>${inner}</span>`;
  }
  const isHost = () => !!room && hostId === me();
  const online = id => { const m = members.find(x => x.player_id === id); return !!m && now() - Date.parse(m.last_seen) < 35000; };
  const settings = () => st.settings || {};
  const cdLeft = () => Math.max(0, (Number(st.startAt) || 0) - now());   // ms bis zum Start (Countdown nach „Spiel starten“)
  const counting = () => st.phase === 'choose' && cdLeft() > 0;
  const isDrawerNow = () => st.drawer === me() && (st.phase === 'draw' || st.phase === 'choose');
  const isSpectator = () => PHASES_GAME.includes(st.phase) && !(st.players || []).includes(me());

  // ── Netz ────────────────────────────────────────────────────────────
  function client() {
    if (sb) return sb;
    const E = window.ENV || {}, url = E.SUPABASE_URL || window.SUPABASE_URL, key = E.SUPABASE_PUBLISHABLE_KEY || window.SUPABASE_PUBLISHABLE_KEY;
    if (!window.supabase?.createClient || !url || !key) throw new Error('Online-Modus ist nicht konfiguriert.');
    sb = window.supabase.createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'sp-draw-auth' },
      realtime: { params: { eventsPerSecond: 40 } },
    });
    return sb;
  }
  async function rpc(name, args) { const { data, error } = await client().rpc(name, args); if (error) throw error; return data; }
  const args = extra => ({ p_room_id: room.id, p_player_id: room.pid, p_member_token: room.token, ...(extra || {}) });

  function saveSession() { try { localStorage.setItem(SKEY, JSON.stringify({ ...room, at: Date.now() })); } catch (_) {} }
  function loadSession() { try { const s = JSON.parse(localStorage.getItem(SKEY) || 'null'); return s && s.id && s.token && Date.now() - s.at < 12 * 3600e3 ? s : null; } catch (_) { return null; } }
  function clearSession() { try { localStorage.removeItem(SKEY); } catch (_) {} }

  async function syncNow() {
    if (!room) return;
    const t0 = Date.now();
    try {
      const r = await rpc('draw_sync', args());
      const rtt = Date.now() - t0;
      if (r && r.now && rtt <= bestRtt + 40) { offset = r.now + rtt / 2 - Date.now(); bestRtt = Math.min(bestRtt, rtt); }
      bestRtt += 4;   // langsam anpassen, falls sich die Verbindung ändert
    } catch (e) { handleAccessError(e); }
  }
  function handleAccessError(e) {
    const m = errText(e);
    if (/Kein Zugriff/.test(m)) { if ((st.kicked || []).includes(me())) kicked(); else goneHome('Diese Raumsitzung ist beendet. Wenn du auf einem anderen Gerät weitergespielt hast, ist der Raum dort aktiv.'); return true; }
    if (/Raum nicht gefunden/.test(m)) { goneHome('Der Raum existiert nicht mehr.'); return true; }
    return false;
  }
  async function pullRoom() {
    if (!room) return;
    try {
      const { data, error } = await client().from('game_rooms').select('id,code,host_player_id,state,version').eq('id', room.id).maybeSingle();
      if (error) return;
      if (!data) { goneHome('Der Raum existiert nicht mehr.'); return; }
      onRoom(data);
    } catch (_) {}
  }
  async function pullMembers() {
    if (!room) return;
    try {
      const { data, error } = await client().from('game_room_members').select('player_id,player_name,is_host,last_seen').eq('room_id', room.id).order('joined_at');
      if (error || !room) return;
      members = data || []; membersAt = Date.now();
      if (!members.some(m => m.player_id === me())) {
        if ((st.kicked || []).includes(me())) { kicked(); return; }
      }
      renderAll(st);
    } catch (_) {}
  }
  function connect() {
    if (!room) return;
    const c = client();
    if (channel) { try { c.removeChannel(channel); } catch (_) {} channel = null; }
    const id = room.id;
    channel = c.channel('draw:' + id, { config: { broadcast: { self: false, ack: false } } })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'game_rooms', filter: 'id=eq.' + id }, p => onRoom(p.new))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'draw_ops', filter: 'room_id=eq.' + id }, p => onOpRow(p.new))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'draw_chat', filter: 'room_id=eq.' + id }, p => onChatRow(p.new))
      .on('broadcast', { event: 'seg' }, ({ payload }) => onPreview(payload))
      .subscribe(status => {
        if (!room || room.id !== id) return;
        chanOk = status === 'SUBSCRIBED';
        if (chanOk) { chanRetry = 0; pullRoom(); pullOps(); pullChat(); }
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          chanRetry = Math.min(chanRetry + 1, 6);
          setTimeout(() => { if (room && room.id === id && !chanOk) connect(); }, 1000 * chanRetry);
        }
      });
  }

  // ── Raum betreten / verlassen ───────────────────────────────────────
  function homeStatus(t, err) { const el = $('#homeStatus'); el.textContent = t || ''; el.className = 'status sm-status' + (err ? ' error' : ''); }
  async function create() {
    const b = $('#smCreate'); if (b) b.disabled = true; homeStatus('');
    try {
      const pid = myId(), token = uuid(), name = myName(), av = myAvatar();
      const r = one(await rpc('draw_create', { p_player_id: pid, p_player_name: name, p_avatar: av, p_member_token: token, p_settings: {} }));
      await enter({ id: r.room_id, code: r.room_code, pid, token, name, avatar: av }, 'player');
    } catch (e) { homeStatus(errText(e), true); }
    finally { if (b) b.disabled = false; }
  }
  async function join(code, keep) {
    const b = $('#smJoin'); if (b) b.disabled = true; homeStatus(keep ? 'Verbinde wieder …' : '');
    try {
      code = String(code || '').trim().toUpperCase();
      const s = loadSession(), pid = keep?.pid || myId();
      const token = keep?.token || (s && s.code === code && s.pid === pid ? s.token : uuid());
      // Beim Wiedereinstieg ist der Account evtl. noch nicht geladen → Name/Avatar aus der Sitzung behalten
      const name = !acc() && keep?.name ? keep.name : myName(), av = !acc() && keep ? keep.avatar || '' : myAvatar();
      const r = one(await SpioniroRoomSession.join(rpc, 'draw', { p_code: code, p_player_id: pid, p_player_name: name, p_avatar: av, p_member_token: token }));
      await enter({ id: r.room_id, code: r.room_code, pid, token, name, avatar: av }, r.status);
      homeStatus('');
    } catch (e) { if (keep) clearSession(); homeStatus(errText(e), true); }
    finally { if (b) b.disabled = false; }
  }
  async function enter(r, status) {
    cleanup();
    room = r; saveSession(); st = {}; ver = -1; hostId = null; members = []; customLoaded = false;
    lobbyKnown = null; $('#lobbyPlayers').dataset.sig = ''; $('#playerList').dataset.sig = '';
    chatIds = new Set(); chatLast = 0; solvedLast = 0; solvedSeen = -1; $('#chatList').replaceChildren(); chatScroll.reset();
    $('#lobbyCode').textContent = r.code;
    try { if (new URLSearchParams(location.search).has('join')) history.replaceState(null, '', location.pathname); } catch (_) {}
    connect();
    await Promise.all([syncNow(), pullMembers()]);
    await pullRoom();
    pullChat(true);
    loops.push(setInterval(syncNow, 4000));
    loops.push(setInterval(tick, 250));
    let n = 0;
    loops.push(setInterval(() => {
      if (!room || document.hidden) return;
      n++;
      if (!chanOk || n % 4 === 0) pullRoom();
      if (n % 3 === 0) pullMembers();
      if (st.phase === 'draw' && !drawerMode && (n % 2 === 0 || !chanOk)) pullOps();
      if (!chanOk || n % 6 === 0) pullChat();
    }, 1250));
    if (status === 'spectator') addLocal('Die Partie läuft schon – du schaust zu und steigst zur nächsten Runde ein.', 'msg--info');
  }
  function cleanup() {
    loops.forEach(clearInterval); loops = [];
    if (channel && sb) { try { sb.removeChannel(channel); } catch (_) {} }
    channel = null; chanOk = false;
    secret = { room: null, turn: 0, choices: null, word: null };
    resetTurn(0); board?.disableInput();
    closeRank(); closeInvite();
  }
  function goneHome(text) {
    cleanup(); room = null; st = {}; clearSession();
    show('home'); homeStatus(text, true); lobbyKnown = null;
    window.SpioniroSocial?.clearGameContext?.({ finished: true })?.catch?.(() => {}); socialSig = '';
  }
  function kicked() { goneHome('Der Host hat dich aus dem Raum entfernt.'); }
  async function leaveRoom() {
    const r = room; if (!r) return;
    goneHome(''); homeStatus('');
    try { const { error } = await client().rpc('draw_leave', { p_room_id: r.id, p_player_id: r.pid, p_member_token: r.token }); void error; } catch (_) {}
  }

  // ── Raum-State ──────────────────────────────────────────────────────
  function onRoom(row) {
    if (!room || !row || row.id !== room.id || Number(row.version) <= ver) return;
    // Realtime lässt unveränderte große Spalten (TOAST) weg → dann vollständig nachladen
    if (!row.state || typeof row.state !== 'object') { pullRoom(); return; }
    ver = Number(row.version); hostId = row.host_player_id;
    const prev = st; st = row.state || {};
    if ((st.kicked || []).includes(me())) { kicked(); return; }
    if (Date.now() - membersAt > 600) pullMembers();
    transitions(prev, st);
    renderAll(prev);
  }

  function transitions(prev, s) {
    const meId = me();
    if (s.turn !== opTurn && PHASES_GAME.includes(s.phase)) { resetTurn(s.turn); pullOps(); }
    // Punkte-Zuwachs für die Animation merken
    const ps = prev.scores || {}, ns = s.scores || {};
    if (prev.phase && s.phase !== 'lobby') Object.keys(ns).forEach(id => { const d = (ns[id] || 0) - (ps[id] || 0); if (d > 0 && ps[id] != null) pendingDeltas[id] = (pendingDeltas[id] || 0) + d; });
    if (!prev.phase) return;   // erster Stand nach dem Betreten: keine Ereignismeldungen
    if (s.phase === 'choose' && (prev.turn !== s.turn || prev.phase !== 'choose')) {
      if ((prev.round !== s.round || prev.phase === 'lobby' || prev.phase === 'final') && !(Number(s.startAt) > now())) showBanner(`Runde ${s.round} von ${settings().rounds || 3}`);
      addLocal(s.drawer === meId ? 'Du bist mit Zeichnen dran!' : `${nameOf(s.drawer)} ist mit Zeichnen dran.`, 'msg--turn');
      sfx('whoosh');
    }
    if (s.phase === 'draw' && prev.phase !== 'draw' && s.drawer !== meId) sfx('pop');
    if (s.phase === 'draw' && (s.hints || 0) > (prev.hints || 0) && s.turn === prev.turn && s.mask !== prev.mask) addLocal('Hinweis: Ein Buchstabe wurde aufgedeckt.', 'msg--info');
    if (s.phase === 'turnEnd' && prev.phase !== 'turnEnd') {
      const l = s.last || {};
      addLocal(l.word ? `Das Wort war: ${l.word}` : 'Der Zug wurde übersprungen.', 'msg--turn');
      sfx('reveal');
      flushSeg(true); persist();
    }
    if (s.phase === 'final' && prev.phase !== 'final') finalShown = 0;
    if (s.phase === 'lobby' && prev.phase === 'final') addLocal('Zurück in der Lobby.', 'msg--info');
  }

  // ── Zeichnung (Ops) ─────────────────────────────────────────────────
  function resetTurn(turn) {
    opTurn = turn || 0; model = L.newModel(); opRows = []; opSeqs = new Set(); confirmed = new Set(); lastSeq = 0; fetchCursor = 0;
    previews.clear(); queue = []; cur = null; nextId = 1; drawerMode = false; becoming = false; clearTimeout(flushTimer);
    if (board) { board.disableInput(); board.clear(); board.clearPreview(); }
    prevMask = '';
  }
  function onOpRow(row) {
    if (!row || row.turn_no !== opTurn || opSeqs.has(row.seq)) return;
    opSeqs.add(row.seq);
    if (drawerMode) { lastSeq = Math.max(lastSeq, row.seq); return; }   // der Zeichner hat seine Ops schon lokal
    const op = row.op;
    if (row.seq > lastSeq) {
      lastSeq = row.seq; opRows.push(row);
      const kind = L.applyOp(model, op);
      if (kind !== 'none') board.renderOp(model, kind);
    } else {
      opRows.push(row); opRows.sort((a, b) => a.seq - b.seq);
      model = L.replay(opRows.map(r => r.op)); board.renderFull(model);
    }
    confirmPreview(op);
  }
  async function pullOps() {
    if (!room || !opTurn || opsBusy) return;
    opsBusy = true;
    try {
      for (;;) {
        const turn = opTurn;
        const { data, error } = await client().from('draw_ops').select('seq,turn_no,op').eq('room_id', room.id).eq('turn_no', turn).gt('seq', fetchCursor).order('seq').limit(1000);
        if (error || turn !== opTurn) break;
        (data || []).forEach(r => { fetchCursor = Math.max(fetchCursor, r.seq); onOpRow(r); });
        if (!data || data.length < 1000) break;
      }
    } catch (_) {} finally { opsBusy = false; }
  }
  // Vorschau (Broadcast) – wird durch die gespeicherte Op ersetzt
  const segKey = op => op.i + ':' + op.g;
  function confirmPreview(op) {
    if (!op) return;
    if (op.k === 's') { const k = segKey(op); confirmed.add(k); if (previews.delete(k)) redrawPreview(); }
    else if (op.k === 'u' || op.k === 'r' || op.k === 'c') { if (previews.size) { previews.clear(); redrawPreview(); } }
  }
  function onPreview(p) {
    if (drawerMode || !p || !p.op || p.op.k !== 's' || p.t !== st.turn || p.t !== opTurn || p.f !== st.drawer || st.phase !== 'draw') return;
    const k = segKey(p.op); if (confirmed.has(k) || previews.has(k)) return;
    const seg = { p: Array.isArray(p.op.p) ? p.op.p.slice(0, 2400).map(Number) : [], c: L.cleanColor(p.op.c), w: Math.max(1, Math.min(80, Number(p.op.w) || 4)), at: Date.now() };
    previews.set(k, seg); board.strokeSegPreview(seg.p, seg.c, seg.w);
  }
  function redrawPreview() { board.setPreview(Array.from(previews.values())); }

  // Eigenes Zeichnen
  async function becomeDrawer() {
    if (drawerMode || becoming) return;
    becoming = true;
    while (opsBusy) await new Promise(r => setTimeout(r, 40));
    await pullOps();   // nach einem Reconnect die bisherige Zeichnung übernehmen
    becoming = false;
    if (!(st.phase === 'draw' && st.drawer === me()) || st.turn !== opTurn) return;
    drawerMode = true; nextId = model.maxId + 1; previews.clear(); board.clearPreview();
    board.enableInput({ tool: () => tool.kind, cursor: () => ({ kind: tool.kind, size: tool.size }), onStart: strokeStart, onMove: strokeMove, onEnd: strokeEnd, onFill: fillAt });
    renderTools(); fitCanvas();
  }
  function stopDrawing() { if (!drawerMode) return; flushSeg(true); persist(); drawerMode = false; board.disableInput(); renderTools(); fitCanvas(); }
  const r1 = v => Math.round(v * 10) / 10;
  const strokeColor = () => (tool.kind === 'eraser' ? L.BG : tool.color);
  function strokeStart(x, y) { cur = { id: nextId++, g: 0, pts: [r1(x), r1(y)], lx: x, ly: y }; drawPending(); clearTimeout(flushTimer); flushTimer = setTimeout(flushLoop, 45); }
  function strokeMove(x, y) { if (!cur) return; if (Math.hypot(x - cur.lx, y - cur.ly) < 1.2) return; cur.pts.push(r1(x), r1(y)); cur.lx = x; cur.ly = y; if (!previewRaf) previewRaf = requestAnimationFrame(drawPending); }
  function strokeEnd() { flushSeg(true); cur = null; clearTimeout(flushTimer); board.clearPreview(); }
  function flushLoop() { if (!cur) return; flushSeg(false); flushTimer = setTimeout(flushLoop, 45); }
  function drawPending() { previewRaf = 0; board.clearPreview(); if (cur && cur.pts.length >= 2) board.strokeSegPreview(cur.pts, strokeColor(), tool.size); }
  function flushSeg(final) {
    if (!cur || !drawerMode) return;
    const pts = cur.pts, min = final && cur.g === 0 ? 2 : 4;
    if (pts.length < min) return;
    const op = { k: 's', i: cur.id, g: cur.g++, c: strokeColor(), w: tool.size, p: pts };
    cur.pts = [pts[pts.length - 2], pts[pts.length - 1]];
    commit(op); board.clearPreview(); if (!final && cur.pts.length >= 2) board.strokeSegPreview(cur.pts, strokeColor(), tool.size);
  }
  function fillAt(x, y) { commit({ k: 'f', i: nextId++, x: Math.round(x), y: Math.round(y), c: tool.color }); sfx('pop'); }
  function action(k) {
    if (!drawerMode || cur) return;
    if (k === 'u' && !model.actions.length) return;
    if (k === 'r' && !model.redo.length) return;
    commit(k === 'c' ? { k: 'c', i: nextId++ } : { k });
  }
  function commit(op) {
    const kind = L.applyOp(model, op);
    if (kind !== 'none') board.renderOp(model, kind);
    queue.push(op);
    if (op.k === 's' && chanOk && channel) { try { channel.send({ type: 'broadcast', event: 'seg', payload: { t: opTurn, f: me(), op } }); } catch (_) {} }
    persist(); updateToolState();
  }
  function persist() {
    if (inflight || !queue.length || !room) return;
    const batch = queue.splice(0, 60), turn = opTurn;
    inflight = true;
    rpc('draw_ops_add', args({ p_turn: turn, p_ops: batch }))
      .then(() => { inflight = false; persist(); })
      .catch(e => {
        inflight = false;
        if (turn !== opTurn || /nicht am Zeichnen|Ungültige|Zu viele|Kein Zugriff/.test(errText(e))) return;   // Zug vorbei → verwerfen
        queue.unshift(...batch); setTimeout(persist, 900);
      });
  }

  // ── Wortwahl ────────────────────────────────────────────────────────
  async function loadSecret() {
    if (!room || secretBusy || st.drawer !== me() || !['choose', 'draw'].includes(st.phase)) return;
    const have = secretOf(st);
    if (have && (st.phase === 'choose' ? have.choices : have.word)) return;
    secretBusy = true;
    const roomId = room.id;
    try {
      const r = await rpc('draw_get_secret', args());
      if (r && room && room.id === roomId && r.turn === st.turn) {
        const same = secretOf(st);   // Vorschläge nur aus demselben Zug übernehmen
        secret = { room: roomId, turn: r.turn, choices: r.choices || (same && same.choices) || null, word: r.word || null };
        renderAll(st);
      }
    } catch (e) { handleAccessError(e); }
    finally { secretBusy = false; }
  }
  async function choose(i) {
    document.querySelectorAll('.choice').forEach(b => { b.disabled = true; });
    try { await rpc('draw_choose', args({ p_turn: st.turn, p_index: i })); sfx('card'); pullRoom(); }
    catch (e) { addLocal(errText(e), 'msg--err'); document.querySelectorAll('.choice').forEach(b => { b.disabled = false; }); }
  }

  // ── Takt: Timer, Fristen, Vorschau-Aufräumen ────────────────────────
  let cdWas = false;
  function tick() {
    if (!room) return;
    renderTimer();
    if (counting()) {
      cdWas = true;
      const n = Math.ceil(cdLeft() / 1000), el = $('#ovCd');
      if (el && el.textContent !== String(n)) { el.textContent = n; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); sfx('tick'); }
    } else if (cdWas) { cdWas = false; renderOverlay(); renderHead(); sfx('whoosh'); }
    const ph = st.phase;
    if (PHASES_GAME.includes(ph)) {
      const t = now(); let due = t >= (Number(st.deadline) || Infinity) + 120;
      if (ph === 'draw') { const h = (st.hintTimes || [])[st.hints || 0]; if (h && t >= h + 120) due = true; }
      if (due && Date.now() - lastDueSync > 1100) { lastDueSync = Date.now(); setTimeout(syncNow, Math.random() * 250); }
    }
    if (previews.size) { const old = Date.now() - 4000; let ch = false; previews.forEach((v, k) => { if (v.at < old) { previews.delete(k); ch = true; } }); if (ch) redrawPreview(); }
  }

  // ════════════════════════════════════════════════════════════════════
  //  Darstellung
  // ════════════════════════════════════════════════════════════════════
  const SCREENS = ['home', 'lobby', 'game', 'final'];
  let screen = 'home';
  // „Freunde online“ (social.js dockt es in die Seitenleiste) sitzt im Spiel links neben dem Timer, sonst in der Seitenleiste
  function dockFriends() {
    const btn = document.querySelector('.soc-launch'); if (!btn) return;
    const bar = document.querySelector('.draw-shell>.topbar'), head = $('.g-head');
    if (screen === 'game') {
      if (btn.parentElement !== head) head.insertBefore(btn, $('#timer'));
      btn.classList.add('g-friends');
    } else {
      btn.classList.remove('g-friends');
      if (bar && btn.parentElement !== bar) bar.appendChild(btn);
    }
  }
  function watchFriendsDock() {
    const bar = document.querySelector('.draw-shell>.topbar');
    if (bar) new MutationObserver(() => { if (screen === 'game') dockFriends(); }).observe(bar, { childList: true });
  }
  function show(id) {
    SCREENS.forEach(n => $('#' + n).classList.toggle('hidden', n !== id));
    document.body.classList.toggle('in-game', id === 'game');
    document.documentElement.classList.toggle('dg-lock', id === 'game');   // Seite im Spiel nicht scrollbar (html hat overflow-x:clip)
    if (id !== screen) {
      screen = id; window.scrollTo(0, 0);   // z. B. aus der nach unten gescrollten Lobby
      const el = $('#' + id); el.classList.remove('view-in'); void el.offsetWidth; el.classList.add('view-in');
    }
    dockFriends();
    if (id === 'game') requestAnimationFrame(fitCanvas);
  }
  function renderAll(prev) {
    if (!room || ver < 0) return;   // noch kein Raum-Stand geladen
    const ph = st.phase || 'lobby';
    if (ph === 'lobby') { show('lobby'); renderLobby(); }
    else if (ph === 'final') { show('final'); renderFinal(); }
    else {
      show('game');
      if (st.drawer === me() && ['choose', 'draw'].includes(ph)) loadSecret();
      if (ph === 'draw' && st.drawer === me()) becomeDrawer(); else stopDrawing();
      renderTools(); renderHead(); renderPlayers(); renderOverlay(); renderInput(); renderSpectator(); maybePullSolved();
    }
    syncSocial();
    void prev;
  }

  // Kopfzeile: Runde, Wort/Lücken, Timer
  function renderHead() {
    const s = st, rounds = settings().rounds || 3;
    $('#roundLabel').textContent = `Runde ${Math.min(s.round || 1, rounds)}/${rounds}`;
    const w = $('#wordLabel');
    if (s.phase === 'choose') {
      w.innerHTML = s.drawer === me() ? '<span class="w-draw">Wähle ein Wort</span>' : `<small>Gleich geht’s los</small>${esc(nameOf(s.drawer))} wählt …`;
      prevMask = '';
    } else if (s.phase === 'draw') {
      if (s.drawer === me()) w.innerHTML = `<small>Du zeichnest</small><span class="w-draw">${esc(secretOf(s)?.word || '…')}</span>`;
      else {
        const mask = String(s.mask || ''), old = prevMask.length === mask.length ? prevMask : '';
        if (mask !== prevMask || !w.querySelector('.w-mask')) {
          const parts = L.maskParts(mask).map((p, i) => {
            if (p.gap) return '<span class="w-ch is-gap"></span>';
            if (p.ch === '-') return '<span class="w-ch is-dash">-</span>';
            if (p.hidden) return '<span class="w-ch"></span>';
            return `<span class="w-ch${old && old[i] === '_' ? ' is-open' : ''}" style="border-bottom-color:transparent">${esc(p.ch)}</span>`;
          }).join('');
          w.innerHTML = `<span class="w-mask" aria-label="Gesuchtes Wort, ${L.letterCount(mask)} Buchstaben">${parts}</span><span class="w-len">(${L.letterCount(mask)})</span>`;
          prevMask = mask;
        }
      }
    } else if (s.phase === 'turnEnd') {
      const word = s.last?.word;
      w.innerHTML = word ? `<small>Das Wort war</small><span class="w-draw">${esc(word)}</span>` : '<small>Zug übersprungen</small>';
    }
    renderTimer();
  }
  function renderTimer() {
    const el = $('#timer'), v = $('#timerVal'); if (!el) return;
    const s = st;
    if (!PHASES_GAME.includes(s.phase)) { v.textContent = '–'; el.style.setProperty('--p', 0); el.classList.remove('is-low'); return; }
    const left = Math.max(0, (Number(s.deadline) || 0) - Math.max(now(), s.phase === 'choose' ? Number(s.startAt) || 0 : 0)), secs = Math.ceil(left / 1000);
    const total = s.phase === 'draw' ? (Number(s.drawTime) || settings().drawTime || 80) * 1000 : s.phase === 'choose' ? 10000 : Math.max(1, (Number(s.deadline) || 0) - (Number(s.phaseStart) || 0));
    if (v.textContent !== String(secs)) {
      v.textContent = secs;
      if (s.phase === 'draw' && secs <= 5 && secs > 0) sfx('tick');
    }
    el.style.setProperty('--p', Math.max(0, Math.min(1, left / total)).toFixed(3));
    el.classList.toggle('is-low', s.phase === 'draw' && secs <= 10);
    const c = document.querySelector('.ov-count'); if (c) c.textContent = `${secs} s`;
  }

  // Spielerliste / Rangliste
  function participants() {
    const ids = [];
    (st.players || []).forEach(id => { if (!ids.includes(id)) ids.push(id); });
    (st.spectators || []).forEach(id => { if (!ids.includes(id)) ids.push(id); });
    members.forEach(m => { if (!ids.includes(m.player_id)) ids.push(m.player_id); });
    return ids.filter(id => !(st.kicked || []).includes(id));
  }
  function ranking() {
    const sc = st.scores || {};
    return participants().map((id, i) => ({ id, pts: sc[id] || 0, i, spec: !(st.players || []).includes(id) }))
      .sort((a, b) => (a.spec - b.spec) || (b.pts - a.pts) || (a.i - b.i));
  }
  function renderPlayers() {
    const list = ranking(), meId = me(), guessed = st.guessed || {};
    let rank = 0, lastPts = null;
    const html = list.map((p, idx) => {
      if (!p.spec && p.pts !== lastPts) { rank = idx + 1; lastPts = p.pts; }
      const isDr = st.drawer === p.id && PHASES_GAME.includes(st.phase), g = guessed[p.id];
      const cls = ['pl', isDr ? 'is-drawer' : '', g ? 'is-guessed' : '', p.id === meId ? 'is-me' : '', online(p.id) ? '' : 'is-off', p.spec ? 'is-spec' : ''].join(' ');
      const icon = isDr ? `<span class="pl-icon" title="zeichnet">${ICONS.brush}</span>` : g ? `<span class="pl-icon" title="erraten">${ICONS.check}</span>` : '';
      const kick = isHost() && p.id !== meId ? `<button type="button" class="kick${kickArmed === p.id ? ' is-confirm' : ''}" data-kick="${esc(p.id)}" aria-label="${esc(nameOf(p.id))} entfernen">${kickArmed === p.id ? 'Entfernen?' : '✕'}</button>` : '';
      return `<li class="${cls}" data-pid="${esc(p.id)}"><span class="pl-rank">${p.spec ? '–' : rank}</span>${avatar(p.id)}<span class="pl-main"><span class="pl-name"${profileAttrs(p.id)}>${esc(nameOf(p.id))}${p.id === meId ? ' (Du)' : ''}</span><span class="pl-score">${p.pts} Punkte</span></span>${icon}${kick}</li>`;
    }).join('');
    const ol = $('#playerList');
    const sig = JSON.stringify([list.map(p => [p.id, p.pts, p.spec, nameOf(p.id), prof(p.id).a, online(p.id), !!guessed[p.id]]), st.drawer, st.phase, hostId, kickArmed]);
    if (ol.dataset.sig !== sig) { ol.innerHTML = html; ol.dataset.sig = sig; }
    Object.entries(pendingDeltas).forEach(([id, d]) => {
      const row = ol.querySelector(`[data-pid="${CSS.escape(id)}"]`); if (!row) return;
      const b = document.createElement('span'); b.className = 'pl-delta'; b.textContent = '+' + d; row.appendChild(b);
      setTimeout(() => b.remove(), 1900);
    });
    pendingDeltas = {};
    const mine = list.findIndex(p => p.id === meId);
    $('#myRankLabel').textContent = mine >= 0 && !list[mine].spec ? `Platz ${mine + 1} · ${list[mine].pts}` : 'Rangliste';
  }

  // Overlay über der Zeichenfläche: Wortwahl, Warten, Auflösung
  function renderOverlay() {
    const ov = $('#overlay'), s = st, meId = me();
    let key = s.phase + ':' + s.turn;
    if (counting()) key += ':cd';
    else if (s.phase === 'choose' && s.drawer === meId) key += ':' + (secretOf(s)?.choices ? 'c' : 'l');
    if (s.phase === 'draw') { ov.classList.add('hidden'); overlayKey = key; return; }
    if (key === overlayKey && !ov.classList.contains('hidden')) return;
    overlayKey = key;
    let html = '';
    if (counting()) {
      html = `<div class="ov-card"><p class="ov-sub">Runde ${Math.min(s.round || 1, settings().rounds || 3)} von ${settings().rounds || 3}</p><div class="ov-cd pop" id="ovCd">${Math.ceil(cdLeft() / 1000)}</div><p class="ov-title">Gleich geht’s los!</p></div>`;
    } else if (s.phase === 'choose') {
      if (s.drawer === meId) {
        const ch = secretOf(s)?.choices || null;
        const LV = { easy: 'leicht', medium: 'mittel', hard: 'schwer', custom: 'eigenes Wort' };
        html = `<div class="ov-card"><p class="ov-title">Wähle ein Wort</p>
          ${ch ? `<div class="choices">${ch.map((c, i) => `<button type="button" class="choice" data-choice="${i}" data-d="${esc(c.d)}">${esc(c.w)}<small>${esc(LV[c.d] || '')}</small></button>`).join('')}</div>` : '<p class="ov-sub">Vorschläge werden geladen …</p>'}
          <p class="ov-sub">Sonst wird automatisch gewählt in <span class="ov-count"></span></p></div>`;
      } else {
        html = `<div class="ov-card">${avatar(s.drawer)}<p class="ov-title">${esc(nameOf(s.drawer))} wählt ein Wort …</p><p class="ov-count"></p></div>`;
      }
    } else if (s.phase === 'turnEnd') {
      const l = s.last || {}, gl = l.guessers || [];
      const reason = { time: 'Die Zeit ist abgelaufen.', all: 'Alle haben es erraten!', drawerLeft: 'Der Zeichner ist nicht mehr da – Zug übersprungen.', empty: 'Niemand mehr zum Raten da.' }[l.reason] || '';
      const rows = gl.map((g, i) => `<li class="res-row" style="animation-delay:${0.15 + i * 0.08}s">${avatar(g.id)}<span>${esc(nameOf(g.id))} · ${String(g.secs).replace('.', ',')} s</span><b>+${g.points}</b></li>`).join('');
      const drawerRow = l.drawer ? `<li class="res-row is-drawer${l.drawerPoints ? '' : ' is-zero'}" style="animation-delay:${0.15 + gl.length * 0.08}s">${avatar(l.drawer)}<span>${esc(nameOf(l.drawer))} (Zeichner)</span><b>+${l.drawerPoints || 0}</b></li>` : '';
      const missed = (s.players || []).filter(id => id !== l.drawer && !gl.some(g => g.id === id));
      const rank = ranking().filter(p => !p.spec).slice(0, 8).map((p, i) => `<span>${i + 1}. ${esc(nameOf(p.id))} · ${p.pts}</span>`).join('');
      html = `<div class="ov-card">${l.word ? `<p class="ov-sub">Das Wort war</p><div class="ov-word">${esc(l.word)}</div>` : '<p class="ov-title">Zug übersprungen</p>'}
        ${reason ? `<p class="ov-sub">${reason}</p>` : ''}
        <ul class="res-list">${rows}${drawerRow}</ul>
        ${missed.length && l.word ? `<p class="ov-sub">Nicht erraten: ${missed.map(id => esc(nameOf(id))).join(', ')}</p>` : ''}
        <div class="res-rank" aria-label="Gesamtrangliste">${rank}</div></div>`;
    }
    ov.innerHTML = html; ov.classList.toggle('hidden', !html);
    ov.querySelectorAll('[data-choice]').forEach(b => b.addEventListener('click', () => choose(Number(b.dataset.choice))));
    renderTimer();
  }
  function showBanner(text) {
    const b = $('#banner'); b.innerHTML = `<b>${esc(text)}</b>`; b.classList.remove('hidden');
    clearTimeout(showBanner.t); showBanner.t = setTimeout(() => b.classList.add('hidden'), 2000);
  }
  function renderSpectator() {
    const el = $('#spectatorNote'), spec = isSpectator();
    el.classList.toggle('hidden', !spec);
    if (spec) el.textContent = `Du schaust zu und steigst in Runde ${(st.round || 1) + 1} ein.`;
  }
  function renderInput() {
    const i = $('#chatInput'), ph = st.phase, meId = me();
    const drawer = isDrawerNow();
    i.disabled = drawer; $('#chatSend').disabled = drawer;
    i.placeholder = drawer ? (ph === 'choose' ? 'Du wählst gerade ein Wort …' : 'Du zeichnest gerade …')
      : ph === 'draw' && (st.guessed || {})[meId] ? 'Erraten! Nur Wissende lesen mit …'
      : ph === 'draw' && isSpectator() ? 'Zuschauen & chatten …'
      : ph === 'draw' ? 'Rate hier …' : 'Nachricht …';
  }

  // Werkzeugleiste (nur Zeichner)
  const ICONS = {
    brush: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20c0-2.8 1.6-4.2 3.6-4.2 1.5 0 2.6 1.1 2.6 2.5 0 1.6-1.5 2.7-3.2 2.7H4z"/><path d="M9.6 14.6l9.2-9.2a2 2 0 0 1 2.8 2.8l-9.2 9.2"/></svg>',
    eraser: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 20h11"/><path d="M4.6 14.2l8.2-8.2a2 2 0 0 1 2.8 0l3.4 3.4a2 2 0 0 1 0 2.8L12 19.2H9.4l-4.8-4.8a.7.7 0 0 1 0-.2z"/><path d="M8.6 10.2l5.2 5.2"/></svg>',
    fill: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.8 11.6l7-7 8.2 8.2-7 7a2 2 0 0 1-2.8 0l-5.4-5.4a2 2 0 0 1 0-2.8z"/><path d="M10.8 4.6L8.6 2.4"/><path d="M4 12.4h14"/><path d="M20.5 15.5s1.8 2.3 1.8 3.4a1.8 1.8 0 0 1-3.6 0c0-1.1 1.8-3.4 1.8-3.4z"/></svg>',
    undo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
    redo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></svg>',
    trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true" style="fill:none;stroke:currentColor;stroke-width:3;stroke-linecap:round;stroke-linejoin:round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  };
  ICONS.brush = ICONS.brush.replace('<svg ', '<svg style="fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round" ');
  function renderTools() {
    const el = $('#tools');
    el.classList.remove('hidden');
    el.classList.toggle('is-idle', !drawerMode);   // Rater sehen die Leiste ausgegraut → Zeichenfläche springt nicht
    el.inert = !drawerMode;
    if (!drawerMode) { $('#palettePop')?.classList.remove('is-open'); closeHue(); }
    if (el.innerHTML) { updateToolState(); return; }
    const sizeDot = s => `<i style="width:${Math.round(5 + s * 0.42)}px;height:${Math.round(5 + s * 0.42)}px"></i>`;
    el.innerHTML = `
      <div class="tg tg-tools" role="group" aria-label="Werkzeug">
        <button type="button" class="tool" data-tool="brush" aria-label="Pinsel (B)" title="Pinsel (B)">${ICONS.brush}</button>
        <button type="button" class="tool" data-tool="eraser" aria-label="Radiergummi (E)" title="Radiergummi (E)">${ICONS.eraser}</button>
        <button type="button" class="tool" data-tool="fill" aria-label="Fülleimer (F)" title="Fülleimer (F)">${ICONS.fill}</button>
      </div>
      <div class="tg tg-sizes" role="group" aria-label="Pinselgröße">${L.SIZES.map((s, i) => `<button type="button" class="tool tool-size" data-size="${s}" aria-label="Größe ${i + 1}" title="Größe ${i + 1} (${i + 1})">${sizeDot(s)}</button>`).join('')}</div>
      <div class="tg tg-colors" role="group" aria-label="Farbe">
        <button type="button" class="color-now" id="colorNow" aria-label="Farbpalette öffnen" aria-expanded="false"></button>
        <div class="palette-pop" id="palettePop"><div class="palette">${L.COLORS.map(c => `<button type="button" class="swatch" data-color="${c}" style="background:${c}" aria-label="Farbe ${c}"></button>`).join('')}<button type="button" class="swatch swatch-custom" id="hueBtn" title="Eigene Farbe" aria-label="Eigene Farbe mit Regler wählen" aria-expanded="false"></button></div></div>
      </div>
      <div class="tg tg-acts" role="group" aria-label="Aktionen">
        <button type="button" class="tool" data-act="u" aria-label="Rückgängig (Strg+Z)" title="Rückgängig (Strg+Z)">${ICONS.undo}</button>
        <button type="button" class="tool" data-act="r" aria-label="Wiederherstellen (Strg+Y)" title="Wiederherstellen (Strg+Y)">${ICONS.redo}</button>
        <button type="button" class="tool" data-act="c" aria-label="Alles löschen" title="Alles löschen">${ICONS.trash}</button>
      </div>
      <div class="hue-pop" id="huePop" hidden><span class="hue-preview" aria-hidden="true"></span><input type="range" class="hue-range" id="hueRange" min="0" max="359" step="1" value="${tool.hue}" aria-label="Farbe wählen: Regler von Rot über Grün und Blau bis Pink"></div>`;
    updateToolState();
  }
  function updateToolState() {
    const el = $('#tools'); if (!el.innerHTML) return;
    el.querySelectorAll('[data-tool]').forEach(b => { const on = b.dataset.tool === tool.kind; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); });
    el.querySelectorAll('[data-size]').forEach(b => { const on = Number(b.dataset.size) === tool.size; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); });
    el.querySelectorAll('[data-color]').forEach(b => b.classList.toggle('is-on', b.dataset.color === tool.color));
    const cn = $('#colorNow'); if (cn) cn.style.background = tool.color;
    const custom = !L.COLORS.includes(tool.color), hb = $('#hueBtn');
    if (hb) { hb.classList.toggle('is-on', custom); hb.style.setProperty('--hue-col', custom ? tool.color : 'transparent'); }
    const hp = $('#huePop'); if (hp) hp.style.setProperty('--hue-col', hueHex(tool.hue));
    const u = el.querySelector('[data-act="u"]'), r = el.querySelector('[data-act="r"]'), c = el.querySelector('[data-act="c"]');
    if (u) u.disabled = !model.actions.length; if (r) r.disabled = !model.redo.length; if (c) c.disabled = !L.visibleActions(model).length;
    $('#canvasWrap').classList.toggle('tool-fill', tool.kind === 'fill');
  }
  function setTool(kind) { tool.kind = kind; updateToolState(); }
  function setColor(c) { tool.color = L.cleanColor(c); if (tool.kind === 'eraser') tool.kind = 'brush'; $('#palettePop')?.classList.remove('is-open'); closeHue(); updateToolState(); }
  // Farbregler: Farbton 0–359 bei kräftiger Sättigung → Hex
  function hueHex(h) {
    const s = 0.9, l = 0.5, k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    const f = n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))).toString(16).padStart(2, '0');
    return '#' + f(0) + f(8) + f(4);
  }
  function openHue() {
    const p = $('#huePop'); if (!p) return;
    $('#palettePop')?.classList.remove('is-open');
    p.hidden = false; $('#hueBtn')?.setAttribute('aria-expanded', 'true');
    applyHue();   // Antippen wählt sofort die aktuelle Reglerfarbe
  }
  function closeHue() { const p = $('#huePop'); if (p && !p.hidden) { p.hidden = true; $('#hueBtn')?.setAttribute('aria-expanded', 'false'); } }
  function applyHue() { tool.color = hueHex(tool.hue); if (tool.kind === 'eraser') tool.kind = 'brush'; updateToolState(); }

  // Zeichenfläche passend skalieren (4:3, so groß wie möglich)
  function fitCanvas() {
    if (screen !== 'game') return;
    const stage = $('#stage'), wrap = $('#canvasWrap'), tools = $('#tools');
    const showTools = !!tools.innerHTML;
    const side = getComputedStyle(stage).flexDirection === 'row';
    const stack = window.matchMedia('(max-width:999px)').matches && !side;
    const sw = stage.clientWidth;
    let w;
    if (side) {
      const tw = showTools && tools.offsetWidth ? tools.offsetWidth + 8 : 0;
      w = Math.min(sw - tw, stage.clientHeight * 4 / 3);
    } else if (stack) {
      const vvp = window.visualViewport, compact = document.documentElement.classList.contains('kb-compact');
      const vh = (vvp?.height || window.innerHeight) + (compact ? (vvp?.offsetTop || 0) : 0);   // Handy mit Tastatur: unterer Rand des sichtbaren Bereichs
      const th = showTools && tools.offsetHeight ? tools.offsetHeight + 8 : 0;
      const top = stage.getBoundingClientRect().top;
      const reserve = compact ? 76 : window.matchMedia('(max-width:699px)').matches ? 200 : 140;   // Platz für den Chat (Handy mit Tastatur: nur die Eingabezeile)
      w = Math.min(sw, (vh - top - th - reserve) * 4 / 3);
    } else {
      const th = showTools && tools.offsetHeight ? tools.offsetHeight + 8 : 0;
      w = Math.min(sw, (stage.clientHeight - th) * 4 / 3);
    }
    w = Math.max(document.documentElement.classList.contains('kb-compact') ? 100 : 200, Math.floor(w));   // Tastatur offen: kleiner erlaubt, damit die ganze Zeichnung sichtbar bleibt
    wrap.style.width = w + 'px';
    tools.style.width = side ? '' : w + 'px';
  }

  // ── Chat ────────────────────────────────────────────────────────────
  function appendMsg(node) {
    chatScroll.append(node);
  }
  let myCorrect = null, myCorrectEl = null;
  const correctSuffix = turn => (myCorrect && myCorrect.turn === Number(turn) ? ` +${myCorrect.points} Punkte (Platz ${myCorrect.place})` : '');
  function addLocal(text, cls) { const d = document.createElement('div'); d.className = 'msg ' + (cls || 'msg--info'); d.textContent = text; appendMsg(d); }
  function onChatRow(r) {
    if (!r || !room || (r.room_id && r.room_id !== room.id)) return;
    const key = 'c' + r.id; if (chatIds.has(key)) return;
    chatIds.add(key); chatLast = Math.max(chatLast, r.id);
    const d = document.createElement('div');
    if (r.kind === 'correct') {
      d.className = 'msg msg--correct';
      if (r.player_id === me()) { myCorrectEl = d; d.dataset.turn = r.turn_no; d.textContent = 'Du hast das Wort erraten!' + correctSuffix(r.turn_no); }
      else { d.textContent = `${r.player_name} hat das Wort erraten!`; sfx('pop'); }
    } else if (r.kind === 'system') {
      d.className = 'msg msg--info'; d.textContent = r.body === 'start' ? 'Das Spiel beginnt – viel Spaß!' : r.body;
    } else {
      d.className = 'msg' + (r.vis === 'solved' ? ' msg--solved' : '');
      const b = document.createElement('b'); b.textContent = r.player_name + ':';
      d.append(b, document.createTextNode(' ' + r.body));
    }
    appendMsg(d);
  }
  async function pullChat(initial) {
    if (!room) return;
    try {
      let q = client().from('draw_chat').select('id,room_id,turn_no,player_id,player_name,kind,body,vis').eq('room_id', room.id);
      q = initial ? q.order('id', { ascending: false }).limit(60) : q.gt('id', chatLast).order('id').limit(100);
      const { data, error } = await q;
      if (error || !data) return;
      (initial ? data.slice().reverse() : data).forEach(onChatRow);
    } catch (_) {}
  }
  function maybePullSolved() {
    const meId = me(), entitled = st.drawer === meId || (st.guessed || {})[meId] || st.phase === 'turnEnd';
    if (entitled && (st.schat || 0) !== solvedSeen) { solvedSeen = st.schat || 0; pullSolved(); }
  }
  async function pullSolved() {
    if (!room) return;
    try {
      const rows = await rpc('draw_solved_chat', args({ p_after: solvedLast }));
      (rows || []).forEach(r => { solvedLast = Math.max(solvedLast, r.id); onChatRow({ ...r, kind: 'chat', vis: 'solved' }); });
    } catch (_) {}
  }
  // Eingabe wird sofort geleert; Nachrichten gehen nacheinander raus (nichts wird verworfen, nichts bleibt stehen)
  let sendChain = Promise.resolve();
  function submitChat(e) {
    e.preventDefault();
    const input = $('#chatInput'), text = input.value.trim();
    if (!text || !room || isDrawerNow()) return;
    input.value = '';
    sendChain = sendChain.then(() => sendGuess(text, input)).catch(() => {});
  }
  async function sendGuess(text, input) {
    const restore = () => { if (!input.value) input.value = text; };   // nur zurück, wenn inzwischen nichts Neues getippt wurde
    try {
      let r = await rpc('draw_guess', args({ p_text: text }));
      // Zu schnell hintereinander (Server-Pause 350 ms): kurz warten und erneut senden, statt die Nachricht zu verlieren
      for (let i = 0; i < 4 && r?.result === 'slow'; i++) { await new Promise(res => setTimeout(res, 380)); r = await rpc('draw_guess', args({ p_text: text })); }
      switch (r?.result) {
        case 'correct':
          sfx('win'); confetti(70);
          myCorrect = { turn: Number(st.turn), points: r.points, place: r.place };
          if (myCorrectEl && Number(myCorrectEl.dataset.turn) === myCorrect.turn) myCorrectEl.textContent = 'Du hast das Wort erraten!' + correctSuffix(myCorrect.turn);
          break;
        case 'close': addLocal(`„${text}“ ist fast richtig!`, 'msg--close'); sfx('tick'); break;
        case 'slow': restore(); shake(input); break;
        case 'spectator': addLocal('Als Zuschauer rätst du erst ab der nächsten Runde mit – deine Antwort wurde nicht gezeigt.', 'msg--info'); break;
        case 'blocked': addLocal('Als Zeichner kannst du gerade nichts schreiben.', 'msg--info'); break;
        case 'late': addLocal('Zu spät – die Zeit war schon um.', 'msg--info'); break;
        case 'already': addLocal('Du hast das Wort schon erraten.', 'msg--info'); break;
        case 'solvedChat': pullSolved(); break;
        default: if (!chanOk) setTimeout(pullChat, 200);
      }
    } catch (err) { restore(); addLocal(errText(err), 'msg--err'); handleAccessError(err); }
    finally { if (!isDrawerNow() && window.matchMedia('(hover:hover) and (pointer:fine)').matches) input.focus(); }
  }
  function shake(el) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); }

  // ── Lobby ───────────────────────────────────────────────────────────
  function shownSettings() {
    const p = settingsPending && Date.now() - settingsPending.at < 2500 ? settingsPending.v : null;
    return { rounds: 3, drawTime: 80, choices: 3, hints: true, customOnly: false, customCount: 0, ...settings(), ...(p || {}) };
  }
  function renderLobby() {
    const host = isHost(), s = shownSettings(), meId = me();
    const list = members.length ? members : [{ player_id: meId, player_name: myName(), last_seen: new Date().toISOString() }];
    $('#lobbyCount').textContent = `(${list.length}/20)`;
    const html = list.map(m => {
      const id = m.player_id, h = id === hostId;
      const tags = (id === meId ? '<span class="tag tag--me">Du</span>' : '') + (h ? '<span class="tag tag--host">Host</span>' : '');
      const kick = host && id !== meId ? `<button type="button" class="kick${kickArmed === id ? ' is-confirm' : ''}" data-kick="${esc(id)}" aria-label="${esc(nameOf(id))} entfernen">${kickArmed === id ? 'Entfernen?' : '✕'}</button>` : '';
      const isNew = lobbyKnown && !lobbyKnown.has(id);
      return `<li class="lp${online(id) || id === meId ? '' : ' is-off'}${isNew ? ' is-new' : ''}">${avatar(id)}<span class="lp-name"${profileAttrs(id)}>${esc(nameOf(id))}</span>${tags}${friendAction(id)}${kick}</li>`;
    }).join('');
    const ul = $('#lobbyPlayers');
    const sig = JSON.stringify([list.map(m => [m.player_id, nameOf(m.player_id), prof(m.player_id).a, m.player_id === meId || online(m.player_id)]), hostId, kickArmed]);
    if (ul.dataset.sig !== sig) { ul.innerHTML = html; ul.dataset.sig = sig; lobbyKnown = new Set(list.map(m => m.player_id)); }
    // Einstellungen
    $('#valRounds').textContent = s.rounds; $('#valChoices').textContent = s.choices;
    document.querySelectorAll('[data-step]').forEach(b => {
      const k = b.dataset.step, d = Number(b.dataset.dir), v = s[k], lo = k === 'rounds' ? 1 : 2, hi = k === 'rounds' ? 10 : 5;
      b.disabled = !host || (d < 0 ? v <= lo : v >= hi);
    });
    document.querySelectorAll('#timeChips .chip').forEach(b => { const on = Number(b.dataset.time) === s.drawTime; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); b.disabled = !host; });
    $('#setLang').disabled = !host;
    const sw = (el, on) => { el.setAttribute('aria-checked', String(!!on)); el.disabled = !host; };
    sw($('#setHints'), s.hints); sw($('#setCustomOnly'), s.customOnly);
    const ta = $('#customWords'); ta.disabled = !host; ta.classList.toggle('hidden', !host);
    $('#customCount').textContent = s.customCount ? `(${s.customCount})` : (host ? '' : '(keine)');
    if (host && !customLoaded) { customLoaded = true; rpc('draw_get_custom', args()).then(t => { if (document.activeElement !== ta && !ta.value) ta.value = t || ''; }).catch(() => {}); }
    $('#settingsNote').classList.toggle('hidden', host);
    // Start (nur der Host; danach läuft ein Countdown)
    const activeN = list.filter(m => m.player_id === meId || online(m.player_id)).length;
    const start = $('#startBtn'); start.classList.toggle('hidden', !host);
    start.disabled = activeN < 2;
    start.textContent = activeN < 2 ? 'Warte auf Mitspieler …' : 'Spiel starten';
    const ls = $('#lobbyStatus');
    if (!ls.classList.contains('error')) ls.textContent = host ? (s.customOnly && s.customCount < s.choices ? `Für „Nur eigene Wörter“ brauchst du mindestens ${s.choices} eigene Wörter.` : '') : 'Der Host startet das Spiel.';
  }
  function lobbyError(t) { const ls = $('#lobbyStatus'); ls.textContent = t; ls.classList.add('error'); clearTimeout(lobbyError.t); lobbyError.t = setTimeout(() => { ls.classList.remove('error'); renderLobby(); }, 4500); }
  function configure(change) {
    if (!isHost() || !room) return;
    const base = shownSettings();
    settingsPending = { v: { ...base, ...change }, at: Date.now() }; renderLobby();
    clearTimeout(cfgTimer);
    cfgTimer = setTimeout(() => {
      const v = settingsPending.v;
      rpc('draw_configure', args({ p_settings: { rounds: v.rounds, drawTime: v.drawTime, choices: v.choices, hints: v.hints, customOnly: v.customOnly } }))
        .catch(e => lobbyError(errText(e)));
    }, 180);
  }
  function saveCustom() {
    clearTimeout(customTimer);
    customTimer = setTimeout(async () => {
      if (!isHost() || !room) return;
      try { const n = await rpc('draw_set_custom', args({ p_words: $('#customWords').value })); $('#customCount').textContent = n ? `(${n})` : ''; }
      catch (e) { lobbyError(errText(e)); }
    }, 700);
  }
  async function startGame() {
    const b = $('#startBtn'); b.disabled = true;
    try { if ($('#customWords').value.trim()) { clearTimeout(customTimer); await rpc('draw_set_custom', args({ p_words: $('#customWords').value })); } await rpc('draw_start', args()); }
    catch (e) { lobbyError(errText(e)); b.disabled = false; }
  }
  async function kick(id) {
    if (kickArmed !== id) { kickArmed = id; renderAll(st); setTimeout(() => { if (kickArmed === id) { kickArmed = null; renderAll(st); } }, 3500); return; }
    kickArmed = null;
    try { await rpc('draw_kick', args({ p_target: id })); pullMembers(); } catch (e) { addLocal(errText(e), 'msg--err'); lobbyError(errText(e)); }
  }

  // ── Endstand ────────────────────────────────────────────────────────
  function renderFinal() {
    const list = ranking().filter(p => !p.spec), meId = me(), stats = st.stats || {};
    const sig = JSON.stringify([list, hostId]);
    if (finalShown && $('#final').dataset.sig === sig) { buttonsFinal(); return; }
    $('#final').dataset.sig = sig;
    const top = list.slice(0, 3);
    $('#podium').innerHTML = top.map((p, i) => `<div class="pod pod--${i + 1}">${avatar(p.id)}<span class="pod-name"${profileAttrs(p.id)}>${esc(nameOf(p.id))}</span><span class="pod-pts">${p.pts} Punkte</span><div class="pod-step">${i + 1}</div></div>`).join('');
    let rank = 0, last = null;
    $('#finalTable tbody').innerHTML = list.map((p, i) => {
      if (p.pts !== last) { rank = i + 1; last = p.pts; }
      const sm = L.summary(stats[p.id]);
      return `<tr class="${p.id === meId ? 'is-me' : ''}"><td>${rank}</td><td><span class="ft-name"${profileAttrs(p.id)}>${avatar(p.id)}${esc(nameOf(p.id))}</span></td><td>${p.pts}</td><td>${sm.guessed}</td><td>${sm.avgGuessSec == null ? '–' : String(sm.avgGuessSec).replace('.', ',') + ' s'}</td><td>${sm.drawRate == null ? '–' : sm.drawRate + ' %'}</td></tr>`;
    }).join('');
    if (!finalShown) {
      finalShown = Date.now();
      sfx('win');
      if (top.some(p => p.id === meId)) confetti(120);
    }
    buttonsFinal();
  }
  function buttonsFinal() {
    const host = isHost();
    $('#againBtn').classList.toggle('hidden', !host); $('#toLobbyBtn').classList.toggle('hidden', !host); $('#finalWait').classList.toggle('hidden', host);
  }

  // ── Social / Einladen ───────────────────────────────────────────────
  const joinPath = () => '/games/draw/?join=' + encodeURIComponent(room?.code || '');
  const shareUrl = () => (['localhost', '127.0.0.1'].includes(location.hostname) ? 'https://spioniro.de' : location.origin) + joinPath();
  function syncSocial() {
    if (!room || !window.SpioniroSocial?.setGameContext) return;
    const phase = st.phase || 'lobby', size = members.length || 1, sig = room.id + '|' + phase + '|' + size;
    if (sig === socialSig) return; socialSig = sig;
    window.SpioniroSocial.setGameContext({ gameId: 'draw', lobbyId: room.id, matchId: room.id, joinUrl: joinPath(), status: phase === 'lobby' ? 'IN_LOBBY' : 'IN_GAME', lateJoin: phase === 'lobby' || phase === 'final', capacity: 20, size }).catch(() => {});
  }
  function setInviteStatus(m, err) { $('#inviteStatus').textContent = m; $('#inviteStatus').classList.toggle('error', !!err); }
  function inviteRow(f) {
    const name = String(f.display_name || f.username || 'Spieler');
    const av = window.SpioniroUI?.avatar ? window.SpioniroUI.avatar(f.avatar || '', '') : esc(name.slice(0, 1));
    return `<div class="invite-person"><span class="invite-avatar" aria-hidden="true">${av}</span><span class="invite-name">${esc(name)}</span><button type="button" data-invite-user="${esc(f.user_id)}">Einladen</button></div>`;
  }
  async function openInvite() {
    if (!room) return;
    $('#inviteModal').classList.remove('hidden');
    $('#inviteFriendsView').classList.remove('hidden'); $('#inviteShareView').classList.add('hidden'); $('#inviteShareToggle').textContent = 'Teilen'; setInviteStatus(''); $('#inviteClose').focus();
    if (!acc() || !window.SpioniroSocial) { $('#inviteOnline').innerHTML = '<p class="invite-empty">Melde dich an, um Freunde einzuladen.</p>'; $('#inviteOffline').innerHTML = '<p class="invite-empty">Den Link kannst du auch ohne Account teilen.</p>'; return; }
    $('#inviteOnline').innerHTML = '<p class="invite-empty">Freunde werden geladen …</p>'; $('#inviteOffline').innerHTML = '';
    try {
      const data = await window.SpioniroSocial.FriendService.getFriends();
      const friends = (Array.isArray(data) ? data : []).filter(f => f.relationship === 'accepted');
      const on = friends.filter(f => f.presence?.status && f.presence.status !== 'OFFLINE'), off = friends.filter(f => !on.includes(f));
      $('#inviteOnline').innerHTML = on.length ? on.map(inviteRow).join('') : '<p class="invite-empty">Gerade ist niemand online.</p>';
      $('#inviteOffline').innerHTML = off.length ? off.map(inviteRow).join('') : '<p class="invite-empty">Keine weiteren Freunde.</p>';
    } catch (e) { setInviteStatus(errText(e), true); }
  }
  function closeInvite() { $('#inviteModal')?.classList.add('hidden'); }
  let qrLoading = null;
  function loadQr() {
    if (window.QRCode) return Promise.resolve();
    return qrLoading || (qrLoading = new Promise((ok, fail) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js'; s.onload = ok; s.onerror = () => { qrLoading = null; fail(); }; document.head.appendChild(s); }));
  }
  async function toggleShare() {
    const sharing = $('#inviteShareView').classList.contains('hidden');
    $('#inviteShareView').classList.toggle('hidden', !sharing); $('#inviteFriendsView').classList.toggle('hidden', sharing);
    $('#inviteShareToggle').textContent = sharing ? 'Freunde' : 'Teilen'; $('#inviteCopy').textContent = shareUrl(); setInviteStatus('');
    if (sharing) {
      const t = $('#inviteQr'); t.replaceChildren(); t.textContent = 'QR-Code wird geladen …';
      try { await loadQr(); t.replaceChildren(); new window.QRCode(t, { text: shareUrl(), width: 196, height: 196 }); } catch (_) { t.textContent = 'QR-Code nicht verfügbar – nutze den Link.'; }
    }
  }
  async function copyText(text, okMsg, target) {
    try { await navigator.clipboard.writeText(text); if (target) { target.textContent = okMsg; } else setInviteStatus(okMsg); sfx('pop'); }
    catch (_) { if (target) target.textContent = 'Kopieren nicht verfügbar.'; else setInviteStatus('Kopieren nicht verfügbar.', true); }
  }
  async function sendInvite(btn) {
    if (!room) return; btn.disabled = true;
    try { await window.SpioniroSocial.InviteService.sendInvite(btn.dataset.inviteUser, { gameId: 'draw', lobbyId: room.id, matchId: room.id, joinUrl: joinPath() }); btn.textContent = 'Gesendet'; }
    catch (e) { btn.disabled = false; setInviteStatus(errText(e), true); }
  }

  // ── Rangliste (mobil), Dialoge ──────────────────────────────────────
  function openRank() { $('#gPlayers').classList.add('is-open'); document.body.classList.add('rank-open'); $('#rankToggle').setAttribute('aria-expanded', 'true'); }
  function closeRank() { $('#gPlayers')?.classList.remove('is-open'); document.body.classList.remove('rank-open'); $('#rankToggle')?.setAttribute('aria-expanded', 'false'); }
  // Raum verlassen: immer mit Warnung, danach zurück zur Startseite des Spiels
  async function askLeave() {
    if (!room) return;
    const inGame = PHASES_GAME.includes(st.phase);
    const ok = await window.SpioniroUI.confirm({
      title: inGame ? 'Partie verlassen?' : 'Raum verlassen?',
      text: inGame ? 'Deine Punkte bleiben in der Rangliste. Über den Code kannst du wieder einsteigen.' : 'Du kehrst zur Startseite zurück. Über den Code kannst du wieder beitreten.',
      ok: 'Verlassen', cancel: inGame ? 'Weiterspielen' : 'Bleiben',
    });
    if (ok && room) leaveRoom();
  }
  function openRules() { $('#rules').classList.remove('hidden'); $('#rulesOk').focus(); }

  // ── Startmenü + Verdrahtung ─────────────────────────────────────────
  const ART = '<svg viewBox="0 0 220 120"><g stroke="#150f2b" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">'
    + '<g class="sm-bob"><rect x="40" y="14" width="112" height="86" rx="12" fill="#fff7ea"/><path d="M58 76q14-34 30-6t30-22 22 8" fill="none" stroke="#ff5fa2" stroke-width="6"/><circle cx="128" cy="36" r="9" fill="#ffd23f"/></g>'
    + '<g class="sm-bob2"><g transform="translate(168 64) rotate(35)"><rect x="-9" y="-44" width="18" height="70" rx="4" fill="#3fa7ff"/><path d="M-9 26l9 18 9-18z" fill="#f2c6a0"/><path d="M-3 38l3 6 3-6z" fill="#150f2b"/><rect x="-9" y="-50" width="18" height="10" rx="3" fill="#ff5fa2"/></g></g>'
    + '<g class="sm-bob"><path d="M18 30h34a8 8 0 0 1 8 8v12a8 8 0 0 1-8 8H36l-10 9v-9h-8a8 8 0 0 1-8-8V38a8 8 0 0 1 8-8z" fill="#3ddc84"/><text x="35" y="52" font-family="Fredoka,Nunito,sans-serif" font-weight="700" font-size="20" fill="#fff" stroke="#150f2b" stroke-width="3" paint-order="stroke" text-anchor="middle">?</text></g>'
    + '</g></svg>';
  function mountMenu() {
    window.SpioniroStartMenu.mount({
      into: '#homeMount', title: 'Zeichnen & Raten', sub: 'Einer zeichnet, alle raten · 2–20 Spieler', art: ART,
      createLabel: 'Raum erstellen', createIcon: 'palette', onCreate: create,
      localLabel: 'So geht’s', localIcon: 'info', onLocal: openRules,
      onJoin: code => join(code), codeMax: 6, codeNumeric: false, codePlaceholder: '6-stelliger Code', status: ['#homeStatus'],
    });
  }
  function wire() {
    $('#lobbyCode').onclick = () => copyText(room?.code || '', 'Code kopiert – teile ihn mit deinen Freunden.', $('#lobbyHint'));
    $('#inviteBtn').onclick = openInvite; $('#inviteClose').onclick = closeInvite; $('#inviteShareToggle').onclick = toggleShare;
    $('#inviteCopy').onclick = () => copyText(shareUrl(), 'Link kopiert.'); $('#inviteCopyButton').onclick = () => copyText(shareUrl(), 'Link kopiert.');
    $('#inviteNativeShare').onclick = async () => { if (!navigator.share) return copyText(shareUrl(), 'Link kopiert.'); try { await navigator.share({ title: 'Zeichnen & Raten', text: 'Komm in meinen Raum!', url: shareUrl() }); } catch (_) {} };
    $('#inviteModal').onclick = e => { if (e.target === $('#inviteModal')) closeInvite(); const b = e.target.closest('[data-invite-user]'); if (b) sendInvite(b); };
    // Lobby
    document.querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => { const k = b.dataset.step, s = shownSettings(); configure({ [k]: s[k] + Number(b.dataset.dir) }); }));
    $('#timeChips').onclick = e => { const b = e.target.closest('[data-time]'); if (b && !b.disabled) configure({ drawTime: Number(b.dataset.time) }); };
    $('#setHints').onclick = () => configure({ hints: !shownSettings().hints });
    $('#setCustomOnly').onclick = () => configure({ customOnly: !shownSettings().customOnly });
    $('#customWords').addEventListener('input', saveCustom);
    $('#customWords').addEventListener('blur', () => { if (isHost()) { clearTimeout(customTimer); customTimer = setTimeout(saveCustom, 0); } });
    $('#startBtn').onclick = startGame;
    document.addEventListener('click', e => { const k = e.target.closest('[data-kick]'); if (k) { e.preventDefault(); kick(k.dataset.kick); } });
    // Spiel
    $('#chatForm').addEventListener('submit', submitChat);
    $('#rankToggle').onclick = () => ($('#gPlayers').classList.contains('is-open') ? closeRank() : openRank());
    $('#rankClose').onclick = closeRank;
    document.addEventListener('pointerdown', e => { if (document.body.classList.contains('rank-open') && !e.target.closest('#gPlayers, #rankToggle')) closeRank(); });
    $('#tools').addEventListener('click', e => {
      const t = e.target.closest('[data-tool]'), z = e.target.closest('[data-size]'), c = e.target.closest('[data-color]'), a = e.target.closest('[data-act]');
      if (t) setTool(t.dataset.tool);
      else if (z) { tool.size = Number(z.dataset.size); if (tool.kind === 'fill') tool.kind = 'brush'; updateToolState(); }
      else if (c) setColor(c.dataset.color);
      else if (a) action(a.dataset.act);
      else if (e.target.closest('#hueBtn')) { $('#huePop').hidden ? openHue() : closeHue(); }
      else if (e.target.closest('#colorNow')) { const p = $('#palettePop'); p.classList.toggle('is-open'); $('#colorNow').setAttribute('aria-expanded', String(p.classList.contains('is-open'))); }
    });
    $('#tools').addEventListener('input', e => { if (e.target.id === 'hueRange') { tool.hue = Number(e.target.value) || 0; applyHue(); } });
    // Wegtippen schließt den Farbregler – die gewählte Farbe bleibt
    document.addEventListener('pointerdown', e => { if (!e.target.closest('#huePop, #hueBtn')) closeHue(); });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') { closeRank(); closeInvite(); $('#rules').classList.add('hidden'); $('#palettePop')?.classList.remove('is-open'); closeHue(); return; }
      if (!drawerMode || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); action(e.shiftKey ? 'r' : 'u'); }
      else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); action('r'); }
      else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (k === 'b') setTool('brush'); else if (k === 'e') setTool('eraser'); else if (k === 'f') setTool('fill');
        else if (/^[1-4]$/.test(k)) { tool.size = L.SIZES[Number(k) - 1]; updateToolState(); }
      }
    });
    // Endstand
    $('#againBtn').onclick = async () => { try { await rpc('draw_start', args()); } catch (e) { $('#finalWait').classList.remove('hidden'); $('#finalWait').textContent = errText(e); } };
    $('#toLobbyBtn').onclick = () => rpc('draw_to_lobby', args()).catch(() => {});
    // Verlassen / Regeln
    $('#gLeave').onclick = askLeave;
    $('#rulesClose').onclick = $('#rulesOk').onclick = () => $('#rules').classList.add('hidden');
    $('#rules').onclick = e => { if (e.target === $('#rules')) $('#rules').classList.add('hidden'); };
    $('#backLink').addEventListener('click', e => {
      if (!room) return;
      e.preventDefault();
      askLeave();   // Pfeil oben links: in Lobby/Spiel nur den Raum verlassen (mit Warnung), auf der Startseite geht es zum Hub
    });
    // Größe der Zeichenfläche
    const refit = () => requestAnimationFrame(fitCanvas);
    window.addEventListener('resize', refit);
    window.visualViewport?.addEventListener('resize', refit);
    // Tastatur offen (Touch-Geräte), Antwortfeld hat Fokus. Keine Annahmen über innerHeight (Safari verkleinert nur den visualViewport);
    // ein kurzer Takt fängt verpasste Resize-Ereignisse ab.
    //  • Handy (kb-compact): Chatverlauf klappt ein (nur die Eingabezeile bleibt, nichts geht verloren), die Spielansicht passt sich dem sichtbaren
    //    Bereich über der Tastatur an – die Zeichnung bleibt vollständig sichtbar.
    //  • iPad/Desktop (nur kb-open): wie bisher – nur der Chat wird über die Tastatur gehoben, alles andere bleibt unverändert stehen.
    const vv = window.visualViewport, root = document.documentElement;
    const touch = window.matchMedia('(pointer:coarse)');
    const phone = window.matchMedia('(max-width:699px), (max-height:560px) and (orientation:landscape)');
    let kbTimer = 0;
    const KB_VARS = ['--kb-top', '--kb-h', '--cl', '--ct', '--cw', '--ch'];
    const fitKeyboard = () => {
      chatScroll.beforeLayout();
      const typing = document.activeElement?.id === 'chatInput' && touch.matches && screen === 'game';
      const was = root.classList.contains('kb-open'), wasCompact = root.classList.contains('kb-compact');
      if (!typing) {
        clearInterval(kbTimer); kbTimer = 0;
        if (was) {
          root.classList.remove('kb-open', 'kb-compact'); KB_VARS.forEach(k => root.style.removeProperty(k));
          if (wasCompact) { chatScroll.afterLayout(); requestAnimationFrame(fitCanvas); }
        }
        return;
      }
      const h = Math.round(vv ? vv.height : window.innerHeight), t = Math.round(vv ? vv.offsetTop : 0);
      if (phone.matches) {
        const changed = !wasCompact || root.style.getPropertyValue('--kb-h') !== h + 'px' || root.style.getPropertyValue('--kb-top') !== t + 'px';
        root.classList.add('kb-open', 'kb-compact');
        root.style.setProperty('--kb-h', h + 'px'); root.style.setProperty('--kb-top', t + 'px');
        if (changed) requestAnimationFrame(fitCanvas);
      } else {
        root.classList.add('kb-open'); root.classList.remove('kb-compact');
        const bottom = t + h - 8;
        const r = document.querySelector('.g-chat-ph').getBoundingClientRect();   // natürliche Position des Chats
        const top = Math.max(t + 6, Math.min(Math.round(r.top), bottom - 200));    // möglichst an Ort und Stelle, sonst so weit hoch, dass 200 px Platz sind
        const v = { '--cl': Math.round(r.left) + 'px', '--cw': Math.round(r.width) + 'px', '--ct': top + 'px', '--ch': Math.max(120, bottom - top) + 'px' };
        const changed = !was || wasCompact || Object.keys(v).some(k => root.style.getPropertyValue(k) !== v[k]);
        Object.entries(v).forEach(([k, x]) => root.style.setProperty(k, x));
        if (changed) chatScroll.afterLayout();
      }
      if (!kbTimer) kbTimer = setInterval(fitKeyboard, 200);
    };
    vv?.addEventListener('resize', fitKeyboard); vv?.addEventListener('scroll', fitKeyboard); window.addEventListener('resize', fitKeyboard);
    document.addEventListener('focusin', () => { fitKeyboard(); setTimeout(fitKeyboard, 120); });
    document.addEventListener('focusout', () => setTimeout(fitKeyboard, 60));
    // iOS scrollt/verschiebt die Seite beim Antippen des Felds: Fokus ohne diese Verschiebung setzen
    $('#chatInput').addEventListener('touchstart', e => { if (document.activeElement !== e.currentTarget && !e.currentTarget.disabled) { e.preventDefault(); e.currentTarget.focus({ preventScroll: true }); } }, { passive: false });
    if (window.ResizeObserver) new ResizeObserver(refit).observe($('#stage'));
    // Im Spiel darf die Seite nie verrutschen (ältere Safari kennen overflow:clip nicht)
    const unshift = () => { if (screen !== 'game') return; if (window.scrollX || window.scrollY) window.scrollTo(0, 0); const bd = document.body; if (bd.scrollLeft || bd.scrollTop) { bd.scrollLeft = 0; bd.scrollTop = 0; } };
    window.addEventListener('scroll', unshift, { passive: true });
    document.body.addEventListener('scroll', unshift, { passive: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && room) { syncNow(); pullRoom(); pullMembers(); pullOps(); pullChat(); } });
  }

  function boot() {
    board = window.DrawBoard.create({ canvas: $('#board'), preview: $('#preview'), wrap: $('#canvasWrap') });
    mountMenu(); wire(); watchFriendsDock();
    const q = new URLSearchParams(location.search), code = (q.get('join') || '').toUpperCase(), sess = loadSession();
    if (/^[A-Z2-9]{6}$/.test(code)) {
      $('#smCode').value = code;
      if (sess && sess.code === code) join(code, sess);
      else { const go = () => join(code); window.SpioniroOnlineGate ? window.SpioniroOnlineGate.run(go, { invite: true }) : go(); }
    } else if (sess) join(sess.code, sess);
    // Test-Hook (Playwright)
    window.__draw = {
      get state() { return st; }, get room() { return room; }, get model() { return model; }, get members() { return members; },
      get drawerMode() { return drawerMode; }, get secret() { return secret; }, get queue() { return queue.length + (inflight ? 1 : 0); },
      now, rpc: (n, a) => rpc(n, args(a)),
    };
  }
  boot();
})();
