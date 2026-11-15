/**
 * Bilderpost – Client.
 *
 * Der Server (supabase/schema/64_stille_post.sql) ist autoritativ: Zuordnung, Zeiten, Sichtbarkeit, Auflösung.
 * Dieser Client zeigt an und schickt Eingaben:
 *   • Raum-State   game_rooms.state (Realtime-UPDATE + Abfrage als Rückfallebene) – enthält keine Inhalte
 *   • Auftrag      tel_get_task: eigener Schritt + nur der letzte gültige Beitrag der eigenen Geschichte
 *   • Beiträge     tel_submit: Entwürfe laufend (Text nach Tipp-Pause, Zeichnung alle 5 s), Abgabe per Knopf
 *                  oder automatisch kurz vor Ablauf der Zeit
 *   • Auflösung    Host steuert über tel_reveal; alle Clients folgen state.reveal und laden enthüllte
 *                  Beiträge über tel_get_story (der Server gibt nur Enthülltes heraus)
 *   • Zeit         tel_sync (alle 4 s + zu jeder Frist) liefert die Serverzeit und löst Übergänge aus
 * Sitzung (Raum, Spieler-ID, Mitglieds-Token) liegt in localStorage → Neuladen = Wiedereinstieg.
 */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const L = window.TelLogic, C = window.TelCanvas;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sfx = n => { try { window.SpioniroUI?.sfx?.(n); } catch (_) {} };
  const confetti = n => { try { window.SpioniroUI?.confetti?.(n); } catch (_) {} };
  const icon = n => (window.SpioniroIcons ? window.SpioniroIcons.svg(n) : '');
  const SKEY = 'sp-tel-session';
  const PLAY = ['write', 'draw', 'describe'];
  const GAME_ID = 'stille-post';

  // ── Zustand ─────────────────────────────────────────────────────────
  let sb = null, channel = null, chanOk = false, chanRetry = 0;
  let room = null;                 // { id, code, pid, token, name, avatar }
  let st = {}, ver = -1, hostId = null, members = [], membersAt = 0;
  let offset = 0, bestRtt = Infinity, lastDueSync = 0, loops = [];
  // Auftrag der aktuellen Phase
  let task = null, taskKey = '', taskBusy = false, submitted = false, submitting = false, autoSent = false;
  let textSaveTimer = 0, lastSavedText = null, padDirty = false, savingDraft = false;
  let pad = null;
  // Auflösung / Geschichten
  let roundKey = '', stories = new Map(), storyLoads = new Map(), heads = null, headsKey = '', headsBusy = false;
  let feedStory = -1, replays = [], myVote = null, myVoteLoaded = false;
  // Anzeige
  let lobbyKnown = null, settingsPending = null, cfgTimer = 0, kickArmed = null, socialSig = '', screen = 'home';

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
    try { let g = localStorage.getItem('sp-tel-id'); if (!g) { g = uuid(); localStorage.setItem('sp-tel-id', g); } return 'g:' + g; } catch (_) { return 'g:' + uuid(); }
  }
  function myName() {
    const a = acc(); try { if (a) return String(a.getDisplayName() || a.getUsername() || 'Spieler').slice(0, 24); } catch (_) {}
    try { return (localStorage.getItem('spyUsername') || 'Spieler').slice(0, 24); } catch (_) { return 'Spieler'; }
  }
  function myAvatar() { try { const s = acc()?.getSnapshot?.(); return String(s?.avatar || '').slice(0, 80); } catch (_) { return ''; } }
  const prof = id => (st.profiles && st.profiles[id]) || {};
  const nameOf = id => prof(id).n || members.find(m => m.player_id === id)?.player_name || 'Spieler';
  function avatar(id, cls) {
    const a = prof(id).a, n = nameOf(id);
    const inner = window.SpioniroUI?.avatar ? window.SpioniroUI.avatar(a || '', '') : `<span class="av-fallback">${esc(n.slice(0, 1).toUpperCase())}</span>`;
    const link = window.SpioniroPlayerIdentity?.profileAttrs({id}) || '';
    return `<span class="av ${cls || ''}"${link || ' aria-hidden="true"'}>${inner}</span>`;
  }
  const isHost = () => !!room && hostId === me();
  const online = id => { const m = members.find(x => x.player_id === id); return !!m && now() - Date.parse(m.last_seen) < 35000; };
  const order = () => st.order || [];
  const nStories = () => order().length;
  const steps = () => Number(st.steps) || 0;
  const inOrder = () => order().includes(me());
  const cdLeft = () => Math.max(0, (Number(st.startAt) || 0) - now());
  const settings = () => L.normalizeSettings(st.settings || {});
  const ownerOf = i => order()[i];

  // ── Netz ────────────────────────────────────────────────────────────
  function client() {
    if (sb) return sb;
    const E = window.ENV || {}, url = E.SUPABASE_URL || window.SUPABASE_URL, key = E.SUPABASE_PUBLISHABLE_KEY || window.SUPABASE_PUBLISHABLE_KEY;
    if (!window.supabase?.createClient || !url || !key) throw new Error('Online-Modus ist nicht konfiguriert.');
    sb = window.supabase.createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'sp-tel-auth' } });
    return sb;
  }
  async function rpc(name, a) { const { data, error } = await client().rpc(name, a); if (error) throw error; return data; }
  const args = extra => ({ p_room_id: room.id, p_player_id: room.pid, p_member_token: room.token, ...(extra || {}) });
  function saveSession() { try { localStorage.setItem(SKEY, JSON.stringify({ ...room, at: Date.now() })); } catch (_) {} }
  function loadSession() { try { const s = JSON.parse(localStorage.getItem(SKEY) || 'null'); return s && s.id && s.token && Date.now() - s.at < 12 * 3600e3 ? s : null; } catch (_) { return null; } }
  function clearSession() { try { localStorage.removeItem(SKEY); } catch (_) {} }

  async function syncNow() {
    if (!room) return;
    const t0 = Date.now();
    try {
      const r = await rpc('tel_sync', args());
      const rtt = Date.now() - t0;
      if (r && r.now && rtt <= bestRtt + 40) { offset = r.now + rtt / 2 - Date.now(); bestRtt = Math.min(bestRtt, rtt); }
      bestRtt += 4;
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
      if (!members.some(m => m.player_id === me()) && (st.kicked || []).includes(me())) { kicked(); return; }
      renderAll();
    } catch (_) {}
  }
  function connect() {
    if (!room) return;
    const c = client();
    if (channel) { try { c.removeChannel(channel); } catch (_) {} channel = null; }
    const id = room.id;
    channel = c.channel('tel:' + id)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'game_rooms', filter: 'id=eq.' + id }, p => onRoom(p.new))
      .subscribe(status => {
        if (!room || room.id !== id) return;
        chanOk = status === 'SUBSCRIBED';
        if (chanOk) { chanRetry = 0; pullRoom(); }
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
      const r = one(await rpc('tel_create', { p_player_id: pid, p_player_name: name, p_avatar: av, p_member_token: token, p_settings: {} }));
      await enter({ id: r.room_id, code: r.room_code, pid, token, name, avatar: av });
    } catch (e) { homeStatus(errText(e), true); }
    finally { if (b) b.disabled = false; }
  }
  async function join(code, keep) {
    const b = $('#smJoin'); if (b) b.disabled = true; homeStatus(keep ? 'Verbinde wieder …' : '');
    try {
      code = String(code || '').trim().toUpperCase();
      const s = loadSession(), pid = keep?.pid || myId();
      const token = keep?.token || (s && s.code === code && s.pid === pid ? s.token : uuid());
      const name = !acc() && keep?.name ? keep.name : myName(), av = !acc() && keep ? keep.avatar || '' : myAvatar();
      const r = one(await SpioniroRoomSession.join(rpc, 'stille-post', { p_code: code, p_player_id: pid, p_player_name: name, p_avatar: av, p_member_token: token }));
      await enter({ id: r.room_id, code: r.room_code, pid, token, name, avatar: av });
      homeStatus('');
    } catch (e) { if (keep) clearSession(); homeStatus(errText(e), true); }
    finally { if (b) b.disabled = false; }
  }
  async function enter(r) {
    cleanup();
    room = r; saveSession(); st = {}; ver = -1; hostId = null; members = [];
    lobbyKnown = null; $('#lobbyPlayers').dataset.sig = '';
    resetTask(); resetStories();
    $('#lobbyCode').textContent = r.code;
    try { if (new URLSearchParams(location.search).has('join')) history.replaceState(null, '', location.pathname); } catch (_) {}
    connect();
    await Promise.all([syncNow(), pullMembers()]);
    await pullRoom();
    loops.push(setInterval(syncNow, 4000));
    loops.push(setInterval(tick, 250));
    loops.push(setInterval(saveDrawingDraft, 5000));
    let n = 0;
    loops.push(setInterval(() => {
      if (!room || document.hidden) return;
      n++;
      if (!chanOk || n % 3 === 0) pullRoom();
      if (n % 3 === 0) pullMembers();
    }, 1250));
  }
  function cleanup() {
    loops.forEach(clearInterval); loops = [];
    if (channel && sb) { try { sb.removeChannel(channel); } catch (_) {} }
    channel = null; chanOk = false;
    pad?.enable(false); stopReplays(); closeInvite(); closeStory();
  }
  function goneHome(text) {
    cleanup(); room = null; st = {}; clearSession(); resetTask(); resetStories();
    show('home'); homeStatus(text, true); lobbyKnown = null;
    window.SpioniroSocial?.clearGameContext?.({ finished: true })?.catch?.(() => {}); socialSig = '';
  }
  function kicked() { goneHome('Der Host hat dich aus dem Raum entfernt.'); }
  async function leaveRoom() {
    const r = room; if (!r) return;
    goneHome(''); homeStatus('');
    try { await client().rpc('tel_leave', { p_room_id: r.id, p_player_id: r.pid, p_member_token: r.token }); } catch (_) {}
  }

  // ── Raum-State ──────────────────────────────────────────────────────
  function onRoom(row) {
    if (!room || !row || row.id !== room.id || Number(row.version) <= ver) return;
    if (!row.state || typeof row.state !== 'object') { pullRoom(); return; }
    ver = Number(row.version); hostId = row.host_player_id;
    const prev = st; st = row.state || {};
    if ((st.kicked || []).includes(me())) { kicked(); return; }
    if (Date.now() - membersAt > 600) pullMembers();
    const rk = String(st.round || 0);
    if (rk !== roundKey) { roundKey = rk; resetStories(); }
    transitions(prev, st);
    renderAll();
  }
  function transitions(prev, s) {
    if (!prev.phase) return;   // erster Stand nach dem Betreten: keine Ereignisse
    if (PLAY.includes(s.phase) && (prev.step !== s.step || prev.phase !== s.phase || prev.round !== s.round)) sfx('whoosh');
    if (s.phase === 'reveal' && prev.phase !== 'reveal') { sfx('reveal'); confetti(60); }
    if (s.phase === 'finished' && prev.phase !== 'finished' && (s.result?.winners || []).length) { sfx('win'); confetti(120); }
    if (s.phase === 'vote' && prev.phase !== 'vote') sfx('card');
  }

  // ════════════════════════════════════════════════════════════════════
  //  Darstellung
  // ════════════════════════════════════════════════════════════════════
  const SCREENS = ['home', 'lobby', 'play', 'reveal', 'vote', 'finished'];
  function show(id) {
    SCREENS.forEach(n => $('#' + n).classList.toggle('hidden', n !== id));
    document.body.classList.toggle('in-play', id === 'play');
    document.body.classList.toggle('in-reveal', id === 'reveal');
    document.documentElement.classList.toggle('tp-lock', id === 'play' || id === 'reveal');
    if (id !== screen) {
      screen = id; window.scrollTo(0, 0);
      const el = $('#' + id); el.classList.remove('view-in'); void el.offsetWidth; el.classList.add('view-in');
    }
    if (id === 'play') requestAnimationFrame(fitPad);
  }
  function renderAll() {
    if (!room || ver < 0) return;
    const ph = st.phase || 'lobby';
    if (ph === 'lobby') { show('lobby'); renderLobby(); }
    else if (PLAY.includes(ph)) { show('play'); renderPlay(); }
    else if (ph === 'reveal') { show('reveal'); renderReveal(); }
    else if (ph === 'vote') { show('vote'); renderVote(); }
    else if (ph === 'finished') { show('finished'); renderFinished(); }
    syncSocial();
  }

  // ── Lobby ───────────────────────────────────────────────────────────
  function shownSettings() {
    const p = settingsPending && Date.now() - settingsPending.at < 2500 ? settingsPending.v : null;
    return { ...settings(), ...(p || {}) };
  }
  function renderLobby() {
    const host = isHost(), s = shownSettings(), meId = me(), ready = st.ready || {};
    const list = members.length ? members : [{ player_id: meId, player_name: myName(), last_seen: new Date().toISOString() }];
    $('#lobbyCount').textContent = `(${list.length}/20)`;
    const html = list.map(m => {
      const id = m.player_id, h = id === hostId, rd = h || ready[id];
      const tags = (id === meId ? '<span class="tag tag--me">Du</span>' : '') + (h ? '<span class="tag tag--host">Host</span>' : '')
        + (h ? '' : rd ? '<span class="tag tag--ready">Bereit</span>' : '<span class="tag tag--wait">Wartet</span>');
      const kick = host && id !== meId ? `<button type="button" class="kick${kickArmed === id ? ' is-confirm' : ''}" data-kick="${esc(id)}" aria-label="${esc(nameOf(id))} entfernen">${kickArmed === id ? 'Entfernen?' : '✕'}</button>` : '';
      const isNew = lobbyKnown && !lobbyKnown.has(id);
      return `<li class="lp${online(id) || id === meId ? '' : ' is-off'}${isNew ? ' is-new' : ''}">${avatar(id)}<span class="lp-name"${window.SpioniroPlayerIdentity?.profileAttrs({id}) || ''}>${esc(nameOf(id))}</span>${tags}${window.SpioniroPlayerIdentity?.friendButton({id}) || ''}${kick}</li>`;
    }).join('');
    const ul = $('#lobbyPlayers');
    const sig = JSON.stringify([list.map(m => [m.player_id, nameOf(m.player_id), prof(m.player_id).a, m.player_id === meId || online(m.player_id), !!ready[m.player_id]]), hostId, kickArmed]);
    if (ul.dataset.sig !== sig) { ul.innerHTML = html; ul.dataset.sig = sig; lobbyKnown = new Set(list.map(m => m.player_id)); }
    const activeList = list.filter(m => m.player_id === meId || online(m.player_id));
    const readyN = activeList.filter(m => m.player_id === hostId || ready[m.player_id]).length;
    $('#readyNote').textContent = activeList.length > 1 ? `${readyN} von ${activeList.length} bereit` : '';
    // Einstellungen
    const chipSet = (sel, attr, val, dis) => document.querySelectorAll(sel).forEach(b => { const on = Number(b.dataset[attr]) === val; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); b.disabled = dis; });
    chipSet('#textChips .chip', 'text', s.textTime, !host || s.noTimer);
    chipSet('#drawChips .chip', 'draw', s.drawTime, !host || s.noTimer);
    const sw = (el, on) => { el.setAttribute('aria-checked', String(!!on)); el.disabled = !host; };
    sw($('#setNoTimer'), s.noTimer); sw($('#setVoting'), s.voting); sw($('#setPresent'), s.present);
    const n = Math.max(3, activeList.length);
    $('#valSteps').textContent = s.steps && s.steps < n ? String(s.steps) : 'Auto';
    $('#stepsHint').textContent = s.steps && s.steps < n ? `Geschichten enden nach ${s.steps} Beiträgen` : `= Spielerzahl (${n}) · jeder macht überall einmal mit`;
    document.querySelectorAll('[data-steps]').forEach(b => { const d = Number(b.dataset.steps); b.disabled = !host || (d < 0 ? s.steps === 2 : (s.steps === 0 || s.steps >= n)); });
    $('#settingsNote').classList.toggle('hidden', host);
    // Start / Bereit
    const start = $('#startBtn'); start.classList.toggle('hidden', !host);
    start.disabled = activeList.length < L.MIN_PLAYERS;
    start.textContent = activeList.length < L.MIN_PLAYERS ? `Warte auf Mitspieler … (${activeList.length}/${L.MIN_PLAYERS})` : readyN < activeList.length ? `Spiel starten (${readyN}/${activeList.length} bereit)` : 'Spiel starten';
    const rb = $('#readyBtn'); rb.classList.toggle('hidden', host);
    const iAmReady = !!ready[meId];
    rb.textContent = iAmReady ? 'Doch nicht bereit' : 'Ich bin bereit';
    rb.classList.toggle('secondary', iAmReady);
    const ls = $('#lobbyStatus');
    if (!ls.classList.contains('error')) ls.textContent = host ? (activeList.length < L.MIN_PLAYERS ? 'Bilderpost braucht mindestens 3 Spieler.' : '') : 'Der Host startet das Spiel.';
  }
  function lobbyError(t) { const ls = $('#lobbyStatus'); ls.textContent = t; ls.classList.add('error'); clearTimeout(lobbyError.t); lobbyError.t = setTimeout(() => { ls.classList.remove('error'); renderLobby(); }, 4500); }
  function configure(change) {
    if (!isHost() || !room) return;
    settingsPending = { v: { ...shownSettings(), ...change }, at: Date.now() }; renderLobby();
    clearTimeout(cfgTimer);
    cfgTimer = setTimeout(() => { rpc('tel_configure', args({ p_settings: settingsPending.v })).catch(e => lobbyError(errText(e))); }, 180);
  }
  async function startGame() {
    const b = $('#startBtn'); b.disabled = true;
    try { await rpc('tel_start', args()); pullRoom(); }
    catch (e) { lobbyError(errText(e)); b.disabled = false; }
  }
  async function toggleReady() {
    try { await rpc('tel_ready', args({ p_ready: !(st.ready || {})[me()] })); sfx('pop'); pullRoom(); } catch (e) { lobbyError(errText(e)); }
  }
  async function kick(id) {
    if (kickArmed !== id) { kickArmed = id; renderAll(); setTimeout(() => { if (kickArmed === id) { kickArmed = null; renderAll(); } }, 3500); return; }
    kickArmed = null;
    try { await rpc('tel_kick', args({ p_target: id })); pullMembers(); } catch (e) { lobbyError(errText(e)); }
  }

  // ── Spiel: Auftrag ──────────────────────────────────────────────────
  function resetTask() {
    task = null; taskKey = ''; submitted = false; submitting = false; autoSent = false;
    clearTimeout(textSaveTimer); lastSavedText = null; padDirty = false;
    pad?.enable(false);
  }
  const curKey = () => `${st.round || 0}:${st.step}`;
  async function ensureTask() {
    if (!room || !PLAY.includes(st.phase)) return;
    const key = curKey();
    if (taskKey === key || taskBusy) return;
    taskBusy = true;
    try {
      const t = await rpc('tel_get_task', args());
      if (!room || curKey() !== key) return;
      if (!t || t.step !== st.step) return;
      resetTask(); taskKey = key; task = t;
      submitted = !!t.submitted || !!(st.done || {})[me()];
      setupTask();
      renderPlay();
    } catch (e) { handleAccessError(e); }
    finally { taskBusy = false; if (room && PLAY.includes(st.phase) && curKey() !== key) setTimeout(ensureTask, 50); }
  }
  function setupTask() {
    if (!task || task.spectator) return;
    const draft = task.draft;
    if (task.kind === 'write') {
      const i = $('#writeInput'); i.value = typeof draft === 'string' ? draft : ''; i.placeholder = L.EXAMPLES[Math.floor(Math.random() * L.EXAMPLES.length)];
      lastSavedText = i.value; countChars(i, '#writeCount');
    } else if (task.kind === 'draw') {
      $('#drawPrompt').textContent = task.prompt?.text || '';
      pad.reset();
      if (draft && typeof draft === 'object') pad.load(draft);
      padDirty = false; updateToolState();
    } else if (task.kind === 'describe') {
      const pr = task.prompt || {}, i = $('#descInput');
      i.value = typeof draft === 'string' ? draft : ''; lastSavedText = i.value; countChars(i, '#descCount');
      const re = !!pr.rephrase || pr.kind !== 'drawing';
      $('#descFrame').classList.toggle('hidden', re); $('#descQuote').classList.toggle('hidden', !re);
      $('#descTitle').textContent = re ? 'Schreib den Satz neu!' : 'Was glaubst du, ist auf diesem Bild zu sehen?';
      if (re) $('#descQuoteText').textContent = pr.text || '';
      else C.replay($('#descCanvas'), L.sanitize(pr.drawing), { ms: 1400 });
    }
  }
  function countChars(input, sel) {
    const n = input.value.length, el = $(sel);
    el.textContent = `${n}/${L.TEXT_MAX}`; el.classList.toggle('is-full', n >= L.TEXT_MAX);
  }
  function renderPlay() {
    if (taskKey && taskKey !== curKey()) resetTask();
    ensureTask();
    const ph = st.phase, k = Number(st.step) || 0;
    $('#pPhase').textContent = L.PHASE_LABEL[ph] || '';
    $('#pStep').textContent = steps() ? L.stepLabel(k, steps()) : '';
    const ord = order(), done = st.done || {}, doneN = ord.filter(id => done[id]).length;
    $('#pProgress').innerHTML = `<b>${doneN}</b>/${ord.length} fertig`;
    if (st.done && st.done[me()]) submitted = true;
    const counting = cdLeft() > 0, spectator = !inOrder() || task?.spectator;
    let view = 'wait';
    if (!spectator && task && task.step === k && !submitted) view = task.kind;
    if (!task && !spectator && !submitted) view = 'loading';
    const panels = { write: '#taskWrite', draw: '#taskDraw', describe: '#taskDescribe', wait: '#taskWait' };
    Object.entries(panels).forEach(([v, sel]) => {
      const el = $(sel), on = v === view || (view === 'loading' && v === 'wait');
      if (on && el.classList.contains('hidden')) { el.classList.remove('hidden', 'view-in'); void el.offsetWidth; el.classList.add('view-in'); }
      else if (!on) el.classList.add('hidden');
    });
    $('#countdown').classList.toggle('hidden', !counting);
    pad?.enable(view === 'draw' && !counting && !submitting);
    if (view === 'draw') requestAnimationFrame(fitPad);
    ['#writeDone', '#descDone', '#drawDone'].forEach(s => { $(s).disabled = submitting; });
    renderWait(view, spectator);
    renderTimer();
  }
  function renderWait(view, spectator) {
    const ord = order(), done = st.done || {}, doneN = ord.filter(id => done[id]).length;
    if (view === 'loading') { $('#waitTitle').textContent = 'Einen Moment …'; $('#waitSub').textContent = 'Dein Auftrag wird geladen.'; }
    else if (spectator) { $('#waitTitle').textContent = 'Du schaust zu'; $('#waitSub').textContent = 'Diese Partie läuft schon – bei der Auflösung bist du dabei, in der nächsten Runde spielst du mit.'; }
    else { $('#waitTitle').textContent = 'Abgegeben!'; $('#waitSub').textContent = doneN >= ord.length ? 'Alle sind fertig – gleich geht’s weiter …' : 'Warte auf die anderen …'; }
    $('#waitFill').style.width = (ord.length ? doneN / ord.length * 100 : 0) + '%';
    $('#waitBar').setAttribute('aria-valuenow', String(doneN)); $('#waitBar').setAttribute('aria-valuemax', String(ord.length));
    $('#waitCount').textContent = `${doneN} von ${ord.length} fertig`;
    const ul = $('#waitPeople');
    const sig = JSON.stringify(ord.map(id => [id, !!done[id], online(id), nameOf(id), prof(id).a]));
    if (ul.dataset.sig !== sig) {
      ul.dataset.sig = sig;
      ul.innerHTML = ord.map(id => `<li class="w-p${done[id] ? ' is-done' : ''}${online(id) || id === me() ? '' : ' is-off'}" title="${esc(nameOf(id))}${done[id] ? ' – fertig' : ''}">${avatar(id)}<span${window.SpioniroPlayerIdentity?.profileAttrs({id}) || ''}>${esc(nameOf(id))}</span></li>`).join('');
    }
    updateEditBtn(view, spectator);
    // Mit Zeitlimit kann niemand die Zeit der anderen verkürzen. Ohne Zeitlimit darf der Host eine 30-s-Frist setzen.
    const host = isHost(), fb = $('#forceBtn'), noTimer = settings().noTimer;
    fb.classList.toggle('hidden', !host || !noTimer || !!st.forced || doneN >= ord.length || cdLeft() > 0);
    $('#forceNote').textContent = st.forced ? 'Alle, die noch nicht fertig sind, haben noch 30 Sekunden.'
      : host && noTimer && doneN < ord.length ? 'Ohne Zeitlimit: Wenn es zu lange dauert, kannst du allen noch 30 Sekunden geben.' : '';
  }
  function renderTimer() {
    const el = $('#timer'), v = $('#timerVal');
    if (!PLAY.includes(st.phase)) { v.textContent = '–'; el.style.setProperty('--p', 0); el.classList.remove('is-low', 'is-inf'); return; }
    if (st.deadline == null) { v.textContent = '∞'; el.style.setProperty('--p', 1); el.classList.add('is-inf'); el.classList.remove('is-low'); el.setAttribute('aria-label', 'Ohne Zeitlimit'); return; }
    el.classList.remove('is-inf');
    const left = Math.max(0, Number(st.deadline) - Math.max(now(), Number(st.startAt) || 0));
    const total = st.forced && settings().noTimer ? 30000 : Math.max(1000, (Number(st.secs) || 60) * 1000), txt = L.fmtTime(left);
    if (v.textContent !== txt) { v.textContent = txt; if (left <= 5000 && left > 0 && !submitted) sfx('tick'); el.setAttribute('aria-label', `Noch ${Math.ceil(left / 1000)} Sekunden`); }
    el.style.setProperty('--p', Math.max(0, Math.min(1, left / total)).toFixed(3));
    el.classList.toggle('is-low', left <= 10000);
  }

  // ── Abgeben / Entwürfe ──────────────────────────────────────────────
  function currentText() { return L.cleanText(task?.kind === 'write' ? $('#writeInput').value : $('#descInput').value); }
  async function submit(final, auto) {
    if (!task || task.spectator || submitted || submitting || !room) return;
    const step = task.step, kind = task.kind;
    let payload;
    if (kind === 'draw') {
      if (final) pad.finish();               // Entwurf: laufenden Strich NICHT abbrechen (sonst reißen Linien ab)
      const d = pad.drawing();
      if (final && !d.ops.length) { if (!auto) { flash($('#padWrap')); toast('Zeichne zuerst etwas.'); } return; }
      payload = { p_drawing: d };
    } else {
      const t = currentText();
      if (final && !t) { if (!auto) { const i = kind === 'write' ? $('#writeInput') : $('#descInput'); flash(i); i.focus(); } return; }
      payload = { p_text: t };
    }
    if (final) { submitting = true; renderPlay(); }
    try {
      const r = await rpc('tel_submit', args({ p_step: step, ...payload, p_final: !!final }));
      const res = r?.result;
      if (final && (res === 'done' || res === 'already')) { submitted = true; if (!auto) sfx('pop'); }
      if (!final && res === 'saved') { if (kind === 'draw') padDirty = false; else lastSavedText = payload.p_text; }
      if (res === 'closed') pullRoom();
    } catch (e) {
      if (!handleAccessError(e) && final && !auto) toast(errText(e));
    } finally {
      if (final) { submitting = false; if (curKey() === taskKey) renderPlay(); }
    }
  }
  // „Fertig“ zurücknehmen (wie „Bearbeiten“ bei Gartic Phone): solange der Schritt läuft und noch Zeit ist
  let unsubmitting = false, editView = null;
  function canEdit() {
    if (!task || task.spectator || !submitted || submitting || unsubmitting || !room) return false;
    if (!PLAY.includes(st.phase) || task.step !== Number(st.step)) return false;
    const ord = order(), done = st.done || {};
    if (ord.length && ord.every(id => done[id])) return false;              // alle fertig → geht gleich weiter
    const dl = st.deadline == null ? null : Number(st.deadline);
    return dl == null || dl - now() > 2500;
  }
  function updateEditBtn(view, spectator) {
    if (view !== undefined) editView = { view, spectator };
    const v = editView || {};
    $('#editBtn').classList.toggle('hidden', v.view !== 'wait' || !!v.spectator || !canEdit());
  }
  async function unsubmit() {
    if (!canEdit()) return;
    unsubmitting = true; $('#editBtn').disabled = true;
    try {
      const r = await rpc('tel_unsubmit', args({ p_step: task.step }));
      if (r?.result === 'reopened') {
        submitted = false; autoSent = false;
        if (st.done) delete st.done[me()];
        if (task.kind === 'draw') {
          if (pad.state().count === 0 && r.drawing && typeof r.drawing === 'object') pad.load(r.drawing);
          padDirty = false; updateToolState();
        } else {
          const i = task.kind === 'write' ? $('#writeInput') : $('#descInput');
          if (!i.value && typeof r.text === 'string') { i.value = r.text; countChars(i, task.kind === 'write' ? '#writeCount' : '#descCount'); }
          lastSavedText = currentText();
        }
        sfx('pop');
      } else if (r?.result === 'late') toast('Zu spät – die Zeit ist gleich um.');
      else if (r?.result === 'closed') pullRoom();
    } catch (e) {
      if (!handleAccessError(e)) toast(errText(e));
    } finally {
      unsubmitting = false; $('#editBtn').disabled = false;
      if (curKey() === taskKey) renderPlay();
    }
  }
  // Apple Pencil auf einem Textfeld: iPadOS startet sonst „Scribble“ (Handschrift) statt der Tastatur.
  // Stift-Berührungen am Feld werden abgefangen und das Feld selbst fokussiert → die normale Tastatur erscheint.
  function keyboardForPen(el) {
    const isPen = e => [...(e.changedTouches || [])].some(t => t.touchType === 'stylus');
    const open = () => {
      if (el.disabled) return;
      el.focus({ preventScroll: true });
      try { const n = el.value.length; el.setSelectionRange(n, n); } catch (_) {}
    };
    el.addEventListener('touchstart', e => { if (isPen(e)) e.preventDefault(); }, { passive: false });
    el.addEventListener('touchend', e => { if (isPen(e)) { e.preventDefault(); open(); } }, { passive: false });
    el.addEventListener('pointerdown', e => { if (e.pointerType === 'pen') e.preventDefault(); });
    el.addEventListener('pointerup', e => { if (e.pointerType === 'pen' && document.activeElement !== el) open(); });
  }
  function saveTextDraft() {
    if (!task || submitted || !['write', 'describe'].includes(task.kind)) return;
    const t = currentText();
    if (t === lastSavedText) return;
    submit(false);
  }
  function saveDrawingDraft() {
    if (!task || submitted || task.kind !== 'draw' || !padDirty || savingDraft || submitting || pad.isStroking()) return;
    savingDraft = true;
    submit(false).finally(() => { savingDraft = false; });
  }
  function flash(el) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); }
  function toast(t) { try { window.SpioniroUI?.toast ? window.SpioniroUI.toast(t) : $('#forceNote') && ($('#forceNote').textContent = t); } catch (_) {} }

  // ── Takt ────────────────────────────────────────────────────────────
  let cdShown = -1;
  function tick() {
    if (!room) return;
    const ph = st.phase;
    if (PLAY.includes(ph)) {
      renderTimer();
      updateEditBtn();
      if (taskKey !== curKey() && !taskBusy && Date.now() - (tick.retry || 0) > 2000) { tick.retry = Date.now(); ensureTask(); }
      const cd = cdLeft();
      if (cd > 0) {
        const n = Math.ceil(cd / 1000);
        if (n !== cdShown) { cdShown = n; const el = $('#cdNum'); el.textContent = n; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); sfx('tick'); }
        $('#countdown').classList.remove('hidden');
      } else if (cdShown !== -1) { cdShown = -1; renderPlay(); }
      const dl = st.deadline == null ? null : Number(st.deadline);
      // Kurz vor Ablauf automatisch abgeben (vorhandener Stand)
      if (dl && !submitted && !autoSent && task && !task.spectator && task.step === st.step && now() >= dl - 900) {
        autoSent = true; submit(true, true).then(() => { if (!submitted) submit(false); });
      }
      if (dl && now() >= dl + 2600 && Date.now() - lastDueSync > 1500) { lastDueSync = Date.now(); setTimeout(syncNow, Math.random() * 300); }
    } else if (ph === 'reveal') {
      const r = st.reveal || {};
      if (r.auto && r.next && now() >= Number(r.next) + 150 && Date.now() - lastDueSync > 1200) { lastDueSync = Date.now(); syncNow(); }
    }
  }

  // ── Werkzeugleiste ──────────────────────────────────────────────────
  const ICONS = {
    brush: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20c0-2.8 1.6-4.2 3.6-4.2 1.5 0 2.6 1.1 2.6 2.5 0 1.6-1.5 2.7-3.2 2.7H4z"/><path d="M9.6 14.6l9.2-9.2a2 2 0 0 1 2.8 2.8l-9.2 9.2"/></svg>',
    eraser: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 20h11"/><path d="M4.6 14.2l8.2-8.2a2 2 0 0 1 2.8 0l3.4 3.4a2 2 0 0 1 0 2.8L12 19.2H9.4l-4.8-4.8a.7.7 0 0 1 0-.2z"/><path d="M8.6 10.2l5.2 5.2"/></svg>',
    fill: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.8 11.6l7-7 8.2 8.2-7 7a2 2 0 0 1-2.8 0l-5.4-5.4a2 2 0 0 1 0-2.8z"/><path d="M10.8 4.6L8.6 2.4"/><path d="M4 12.4h14"/><path d="M20.5 15.5s1.8 2.3 1.8 3.4a1.8 1.8 0 0 1-3.6 0c0-1.1 1.8-3.4 1.8-3.4z"/></svg>',
    undo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
    redo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></svg>',
    trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  };
  const sizeDot = s => `<i style="width:${Math.round(5 + s * 0.42)}px;height:${Math.round(5 + s * 0.42)}px"></i>`;
  let hue = 330;
  function buildTools() {
    $('#tools').innerHTML = `
      <div class="tg tg-tools" role="group" aria-label="Werkzeug">
        <button type="button" class="tool" data-tool="brush" aria-label="Pinsel (B)" title="Pinsel (B)">${ICONS.brush}</button>
        <button type="button" class="tool" data-tool="eraser" aria-label="Radiergummi (E)" title="Radiergummi (E)">${ICONS.eraser}</button>
        <button type="button" class="tool" data-tool="fill" aria-label="Fülleimer (F)" title="Fülleimer (F)">${ICONS.fill}</button>
      </div>
      <button type="button" class="tool tool-size size-now" id="sizeNow" aria-label="Strichstärke wählen" aria-expanded="false"></button>
      <div class="tg tg-sizes" id="sizePop" role="group" aria-label="Strichstärke">${L.SIZES.map((s, i) => `<button type="button" class="tool tool-size" data-size="${s}" aria-label="Strichstärke ${i + 1}" title="Strichstärke ${i + 1} (${i + 1})">${sizeDot(s)}</button>`).join('')}</div>
      <div class="tg tg-colors" role="group" aria-label="Farbe">
        <button type="button" class="color-now" id="colorNow" aria-label="Farbpalette öffnen" aria-expanded="false"></button>
        <div class="palette-pop" id="palettePop"><div class="palette">${L.COLORS.map(c => `<button type="button" class="swatch" data-color="${c}" style="background:${c}" aria-label="Farbe ${c}"></button>`).join('')}<button type="button" class="swatch swatch-custom" id="hueBtn" title="Eigene Farbe" aria-label="Eigene Farbe mit Regler wählen" aria-expanded="false"></button></div></div>
      </div>
      <div class="tg tg-acts" role="group" aria-label="Aktionen">
        <button type="button" class="tool" data-act="undo" aria-label="Rückgängig (Strg+Z)" title="Rückgängig (Strg+Z)">${ICONS.undo}</button>
        <button type="button" class="tool" data-act="redo" aria-label="Wiederherstellen (Strg+Y)" title="Wiederherstellen (Strg+Y)">${ICONS.redo}</button>
        <button type="button" class="tool" data-act="clear" aria-label="Alles löschen" title="Alles löschen">${ICONS.trash}</button>
      </div>
      <div class="hue-pop" id="huePop" hidden><span class="hue-preview" aria-hidden="true"></span><input type="range" class="hue-range" id="hueRange" min="0" max="359" step="1" value="${hue}" aria-label="Farbe wählen: Regler von Rot über Grün und Blau bis Pink"></div>`;
    updateToolState();
  }
  function updateToolState() {
    if (!pad) return;
    const el = $('#tools'), t = pad.tool(), s = pad.state();
    el.querySelectorAll('[data-tool]').forEach(b => { const on = b.dataset.tool === t.kind; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); });
    el.querySelectorAll('[data-size]').forEach(b => { const on = Number(b.dataset.size) === t.size; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); });
    el.querySelectorAll('[data-color]').forEach(b => b.classList.toggle('is-on', b.dataset.color === t.color));
    const cn = $('#colorNow'); if (cn) cn.style.background = t.color;
    const sn = $('#sizeNow'); if (sn) sn.innerHTML = sizeDot(t.size);
    const custom = !L.COLORS.includes(t.color), hb = $('#hueBtn');
    if (hb) { hb.classList.toggle('is-on', custom); hb.style.setProperty('--hue-col', custom ? t.color : 'transparent'); }
    const hp = $('#huePop'); if (hp) hp.style.setProperty('--hue-col', hueHex(hue));
    el.querySelector('[data-act="undo"]').disabled = !s.canUndo;
    el.querySelector('[data-act="redo"]').disabled = !s.canRedo;
    el.querySelector('[data-act="clear"]').disabled = s.blank;
  }
  function hueHex(h) {
    const s = 0.9, l = 0.5, k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    const f = n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))).toString(16).padStart(2, '0');
    return '#' + f(0) + f(8) + f(4);
  }
  function closePops(except) {
    if (except !== 'palette') { $('#palettePop')?.classList.remove('is-open'); $('#colorNow')?.setAttribute('aria-expanded', 'false'); }
    if (except !== 'size') { $('#sizePop')?.classList.remove('is-open'); $('#sizeNow')?.setAttribute('aria-expanded', 'false'); }
    if (except !== 'hue') { const p = $('#huePop'); if (p && !p.hidden) { p.hidden = true; $('#hueBtn')?.setAttribute('aria-expanded', 'false'); } }
  }
  function onToolClick(e) {
    const t = e.target.closest('[data-tool]'), z = e.target.closest('[data-size]'), c = e.target.closest('[data-color]'), a = e.target.closest('[data-act]');
    if (t) { pad.setTool(t.dataset.tool); closePops(); }
    else if (z) { pad.setSize(Number(z.dataset.size)); closePops(); }
    else if (c) { pad.setColor(c.dataset.color); closePops(); }
    else if (a) { pad[a.dataset.act](); sfx('pop'); }
    else if (e.target.closest('#hueBtn')) { const p = $('#huePop'); if (p.hidden) { closePops('hue'); p.hidden = false; $('#hueBtn').setAttribute('aria-expanded', 'true'); pad.setColor(hueHex(hue)); } else closePops(); }
    else if (e.target.closest('#colorNow')) { const p = $('#palettePop'), open = !p.classList.contains('is-open'); closePops('palette'); p.classList.toggle('is-open', open); $('#colorNow').setAttribute('aria-expanded', String(open)); }
    else if (e.target.closest('#sizeNow')) { const p = $('#sizePop'), open = !p.classList.contains('is-open'); closePops('size'); p.classList.toggle('is-open', open); $('#sizeNow').setAttribute('aria-expanded', String(open)); }
    updateToolState();
  }

  // Zeichenfläche im Breitformat, so groß wie möglich: Satz oben, Fläche, Werkzeuge darunter
  // (Handy quer: Werkzeuge rechts daneben). Die Werkzeugleiste ist so breit wie die Fläche und kann
  // dabei umbrechen → Höhe zweimal messen.
  function fitPad() {
    if (screen !== 'play' || $('#taskDraw').classList.contains('hidden')) return;
    const stage = $('#drawStage'), side = stage.querySelector('.d-side'), wrap = $('#padWrap');
    const row = getComputedStyle(stage).flexDirection === 'row', gap = 10;
    for (let i = 0; i < 2; i++) {
      let w;
      if (row) w = Math.min(stage.clientWidth - side.offsetWidth - gap, (stage.clientHeight - 6) * L.RATIO);
      else w = Math.min(stage.clientWidth, (stage.clientHeight - side.offsetHeight - gap - 6) * L.RATIO);
      w = Math.max(240, Math.floor(w));
      wrap.style.width = w + 'px';
      // Am PC darf die Leiste breiter sein als das Bild, damit alles in eine Zeile passt
      side.style.width = row ? '' : Math.min(stage.clientWidth, Math.max(w, matchMedia('(min-width:1000px)').matches ? 940 : 0)) + 'px';
    }
  }

  // ── Auflösung ───────────────────────────────────────────────────────
  function resetStories() { stories = new Map(); storyLoads = new Map(); heads = null; headsKey = ''; feedStory = -1; stopReplays(); $('#rvFeed') && $('#rvFeed').replaceChildren(); myVote = null; myVoteLoaded = false; }
  function stopReplays() { replays.forEach(r => { try { r.stop(); } catch (_) {} }); replays = []; }
  const revealed = i => (st.phase === 'reveal' ? Number((st.reveal?.rv || [])[i]) || 0 : steps());
  // Einträge einer Geschichte bis (ausschließlich) Schritt upto sicherstellen
  function ensureStory(i, upto) {
    const have = stories.get(i)?.entries || [];
    if (have.length >= upto) return Promise.resolve(have);
    const key = i + ':' + upto;
    if (storyLoads.has(key)) return storyLoads.get(key);
    const p = rpc('tel_get_story', args({ p_story: i, p_from: have.length })).then(r => {
      const cur = stories.get(i)?.entries || [];
      const add = (r?.entries || []).filter(e => e.step >= cur.length);
      const merged = cur.concat(add).sort((a, b) => a.step - b.step);
      stories.set(i, { entries: merged });
      return merged;
    }).catch(e => { handleAccessError(e); return stories.get(i)?.entries || []; }).finally(() => storyLoads.delete(key));
    storyLoads.set(key, p);
    return p;
  }
  async function loadHeads() {
    if (!room || headsBusy) return;
    const key = `${st.round}|${st.phase}|${(st.reveal?.rv || []).join(',')}`;
    if (key === headsKey) return;
    headsBusy = true;
    try { const h = await rpc('tel_story_heads', args()); headsKey = key; heads = Array.isArray(h) ? h : []; renderAll(); }
    catch (e) { handleAccessError(e); }
    finally { headsBusy = false; }
  }

  const BY = { 0: 'geschrieben von', draw: 'gezeichnet von', describe: 'beschrieben von' };
  function byLabel(step) { return step === 0 ? BY[0] : step % 2 === 1 ? BY.draw : BY.describe; }
  // Ein Glied der Kette (Text, Zeichnung oder übersprungener Schritt)
  function chainItem(e, opts) {
    const li = document.createElement('li');
    li.className = 'c-item' + (opts.isNew ? ' is-new' : '');
    li.dataset.step = e.step;
    const by = tag => `<div class="c-by">${avatar(e.author)}<span>${byLabel(e.step)} <b${window.SpioniroPlayerIdentity?.profileAttrs({id:e.author}) || ''}>${esc(e.name || nameOf(e.author))}</b>${tag || ''}</span></div>`;
    if (e.status === 'skipped') {
      li.innerHTML = `<div class="c-card c-skip">${esc(e.name || nameOf(e.author))} hat ${e.step % 2 === 1 ? 'nichts gezeichnet' : 'nichts geschrieben'} – dieser Schritt wurde übersprungen.</div>`;
    } else if (e.kind === 'text') {
      const tag = e.status === 'filler' ? '<span class="c-tag">Zufallssatz</span>' : e.auto ? '<span class="c-tag">Zeit abgelaufen</span>' : '';
      li.innerHTML = `<div class="c-card c-text${e.step === 0 ? ' is-first' : ''}"><q></q>${by(tag)}</div>`;
      li.querySelector('q').textContent = e.text || '';
    } else {
      li.innerHTML = `<div class="c-card c-draw"><canvas role="img" aria-label="Zeichnung von ${esc(e.name || nameOf(e.author))}"></canvas><button type="button" class="c-replay" aria-label="Malvorgang abspielen" title="Malvorgang abspielen">${icon('play')}</button>${by(e.auto ? '<span class="c-tag">Zeit abgelaufen</span>' : '')}</div>`;
      const cv = li.querySelector('canvas'), ops = L.sanitize(e.drawing);
      if (opts.animate) replays.push(C.replay(cv, ops, { ms: 2600 }));
      else C.render(cv, ops);
      li.querySelector('.c-replay').onclick = () => replays.push(C.replay(cv, ops, { ms: 2600 }));
    }
    return li;
  }
  function renderChain(list, entries, upto, opts) {
    const want = Math.min(upto, entries.length);
    // Zurück (Host blättert zurück): überzählige Glieder entfernen
    Array.from(list.querySelectorAll('.c-item')).forEach(li => { if (Number(li.dataset.step) >= want) li.remove(); });
    list.querySelector('.c-end')?.remove();
    let added = null;
    const from = Math.max(opts.animateFrom ?? 0, 0);
    for (let j = list.querySelectorAll('.c-item').length; j < want; j++) {
      const anim = !!opts.animate && j >= from;
      const li = chainItem(entries[j], { isNew: anim, animate: anim });
      list.appendChild(li); added = li;
    }
    if (opts.complete && want >= steps()) {
      const end = document.createElement('li'); end.className = 'c-end'; end.textContent = opts.endText || 'Ende der Geschichte';
      list.appendChild(end); added = added || end;
    }
    return added;
  }
  // Auflösung: alle sehen dieselbe Geschichte. Präsentationsmodus → Host blättert nur weiter/zurück;
  // sonst läuft sie automatisch durch. Danach (Abstimmung/Endstand) schaut sich jeder alles selbst an.
  function renderReveal() {
    const r = st.reveal || {}, n = nStories(), i = Math.max(0, Math.min(n - 1, Number(r.story) || 0)), shown = Number(r.shown) || 1, host = isHost();
    const present = settings().present;
    const owner = ownerOf(i);
    $('#rvTitle').textContent = `Geschichte ${i + 1} von ${n}`;
    $('#rvSub').textContent = `von ${nameOf(owner)} · Beitrag ${Math.min(shown, steps())} von ${steps()}`;
    const titleBox = $('.rv-title');
    if (titleBox.dataset.av !== owner) { titleBox.querySelector('.av')?.remove(); titleBox.insertAdjacentHTML('afterbegin', avatar(owner)); titleBox.dataset.av = owner; }
    // Fortschritt: ein Punkt je Geschichte (nur Anzeige)
    const rv = r.rv || [], dots = $('#rvDots');
    const dsig = JSON.stringify([i, rv]);
    if (dots.dataset.sig !== dsig) {
      dots.dataset.sig = dsig;
      dots.innerHTML = order().map((id, k) => `<span class="rv-dot${k === i ? ' is-now' : ''}${(Number(rv[k]) || 0) >= steps() ? ' is-seen' : ''}" title="Geschichte ${k + 1} von ${esc(nameOf(id))}"></span>`).join('');
    }
    const feed = $('#rvFeed');
    if (feedStory !== i || !feed.querySelector('.c-item')) { stopReplays(); feed.replaceChildren(); feedStory = i; }
    ensureStory(i, shown).then(entries => {
      if (st.phase !== 'reveal' || feedStory !== i) return;
      const cur = Number((st.reveal || {}).shown) || 1, have = feed.querySelectorAll('.c-item').length;
      const last = i >= n - 1;
      // Neu aufgebaut (Geschichte gewechselt/zurückgeblättert): nur der jüngste Beitrag wird animiert
      const added = renderChain(feed, entries, cur, { animate: true, animateFrom: have === 0 ? cur - 1 : have, complete: true, endText: last ? 'Ende der letzten Geschichte' : 'Ende der Geschichte – weiter geht’s mit der nächsten!' });
      if (added) { sfx(added.querySelector('.c-draw') ? 'whoosh' : 'pop'); requestAnimationFrame(() => { const m = $('.rv-main'); m.scrollTo({ top: m.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }); }
    });
    // Steuerung: nur Host im Präsentationsmodus, nur zurück/weiter
    const ctrl = host && present;
    $('#rvControls').classList.toggle('hidden', !ctrl);
    $('#rvGuest').classList.toggle('hidden', ctrl);
    $('#rvGuest').textContent = present ? `${nameOf(hostId)} zeigt die Geschichten – alle sehen dasselbe.` : 'Die Geschichten laufen automatisch durch – danach kannst du dir alles in Ruhe ansehen.';
    const atEnd = shown >= steps(), lastStory = i >= n - 1, voting = settings().voting;
    $('#rvNext').textContent = !atEnd ? 'Weiter' : !lastStory ? 'Nächste Geschichte' : voting ? 'Zur Abstimmung' : 'Zum Abschluss';
    $('#rvPrev').disabled = i === 0 && shown <= 1;
  }
  function storyCard(h, opts) {
    const i = h.story, owner = h.owner || ownerOf(i), upto = Number(h.upto) || 0;
    const first = upto > 0 ? `<p class="s-line">„${esc(h.first || '')}“</p>` : '<p class="s-line is-last">Noch nicht aufgedeckt</p>';
    const last = h.last && h.last.text ? `<span class="s-arrow">↓ … wurde zu …</span><p class="s-line is-last">„${esc(h.last.text)}“</p>` : '';
    const meta = `<div class="s-meta"><span>${h.drawings || 0} ${Number(h.drawings) === 1 ? 'Zeichnung' : 'Zeichnungen'}</span>${h.skipped ? `<span>· ${h.skipped} übersprungen</span>` : ''}${opts.votes != null ? `<span class="s-votes">· ${opts.votes} ${opts.votes === 1 ? 'Stimme' : 'Stimmen'}</span>` : ''}</div>`;
    return `<div class="s-owner">${avatar(owner)}<span${window.SpioniroPlayerIdentity?.profileAttrs({id:owner}) || ''}>Geschichte von ${esc(nameOf(owner))}</span></div>${first}${last}${meta}`;
  }
  async function revealAction(action) {
    if (!isHost() || !settings().present) return;
    try { await rpc('tel_reveal', args({ p_action: action, p_story: null })); pullRoom(); }
    catch (e) { if (!handleAccessError(e)) toast(errText(e)); }
  }

  // ── Abstimmung ──────────────────────────────────────────────────────
  function renderVote() {
    loadHeads();
    if (!myVoteLoaded) { myVoteLoaded = true; rpc('tel_my_vote', args()).then(v => { myVote = v == null ? null : Number(v); renderVote(); }).catch(() => {}); }
    const grid = $('#voteGrid'), meId = me(), voter = inOrder();
    if (!heads) { grid.innerHTML = '<p class="c-loading">Geschichten werden geladen …</p>'; }
    else {
      const sig = JSON.stringify([heads, myVote, voter]);
      if (grid.dataset.sig !== sig) {
        grid.dataset.sig = sig;
        grid.innerHTML = heads.map(h => {
          const own = h.owner === meId, on = myVote === h.story;
          return `<div class="s-card${own ? ' is-own' : ''}${on ? ' is-voted' : ''}">${on ? '<span class="s-badge">Deine Stimme</span>' : own ? '<span class="s-badge">Deine Geschichte</span>' : ''}${storyCard(h, {})}
            <div class="chips"><button type="button" class="chip" data-view-story="${h.story}">Ansehen</button>${voter && !own ? `<button type="button" class="chip${on ? ' is-on' : ''}" data-vote="${h.story}" aria-pressed="${on}">${on ? 'Gewählt' : 'Wählen'}</button>` : ''}</div></div>`;
        }).join('');
      }
    }
    const ord = order(), voted = st.voted || {}, n = ord.filter(id => voted[id]).length;
    $('#voteStatus').textContent = `${n} von ${ord.length} haben abgestimmt` + (myVote != null ? ` · Deine Stimme: Geschichte von ${nameOf(ownerOf(myVote))}` : voter ? '' : ' · Du schaust zu');
    $('#endVoteBtn').classList.toggle('hidden', !isHost());
  }
  async function vote(i) {
    try { await rpc('tel_vote', args({ p_story: i })); myVote = i; sfx('pop'); renderVote(); pullRoom(); }
    catch (e) { if (!handleAccessError(e)) $('#voteStatus').textContent = errText(e); }
  }

  // ── Endstand ────────────────────────────────────────────────────────
  function renderFinished() {
    loadHeads();
    const res = st.result || null, winners = res?.winners || [], counts = res?.counts || {};
    const award = $('#award');
    if (winners.length) {
      award.classList.remove('hidden');
      const names = winners.map(w => nameOf(ownerOf(w))).join(' & '), c = Number(counts[winners[0]]) || 0;
      award.innerHTML = `${icon('trophy')}<div><b>Lustigste Geschichte</b><span>${winners.length > 1 ? 'Gleichstand: Geschichten von ' : 'Die Geschichte von '}${esc(names)} – ${c} ${c === 1 ? 'Stimme' : 'Stimmen'}</span></div>`;
    } else if (res && res.votes === 0) {
      award.classList.remove('hidden'); award.innerHTML = `${icon('trophy')}<div><b>Keine Stimmen</b><span>Diesmal hat niemand abgestimmt.</span></div>`;
    } else award.classList.add('hidden');
    const grid = $('#finGrid');
    if (!heads) grid.innerHTML = '<p class="c-loading">Geschichten werden geladen …</p>';
    else {
      const sig = JSON.stringify([heads, res]);
      if (grid.dataset.sig !== sig) {
        grid.dataset.sig = sig;
        grid.innerHTML = heads.map(h => `<button type="button" class="s-card${winners.includes(h.story) ? ' is-winner' : ''}" data-view-story="${h.story}">${winners.includes(h.story) ? '<span class="s-badge">Lustigste Geschichte</span>' : ''}${storyCard(h, { votes: res && res.counts ? Number(counts[h.story]) || 0 : null })}</button>`).join('');
      }
    }
    const host = isHost();
    $('#againBtn').classList.toggle('hidden', !host); $('#toLobbyBtn').classList.toggle('hidden', !host); $('#finWait').classList.toggle('hidden', host);
  }

  // Einzelne Geschichte ansehen (lokal, nicht synchron)
  let modalStory = -1;
  async function openStory(i) {
    modalStory = i; stopReplays();
    $('#storyModal').classList.remove('hidden');
    $('#smTitle').textContent = `Geschichte von ${nameOf(ownerOf(i))}`;
    const feed = $('#smFeed'); feed.innerHTML = '<li class="c-loading">Wird geladen …</li>';
    $('#smClose').focus();
    const entries = await ensureStory(i, revealed(i));
    if (modalStory !== i) return;
    feed.replaceChildren();
    renderChain(feed, entries, entries.length, { animate: false, complete: false });
  }
  function closeStory() { modalStory = -1; $('#storyModal')?.classList.add('hidden'); }

  // ── Geschichte als Bild herunterladen ───────────────────────────────
  function wrapLines(ctx, text, max) {
    const words = String(text || '').split(/\s+/), lines = []; let line = '';
    for (const w of words) {
      const t = line ? line + ' ' + w : w;
      if (ctx.measureText(t).width > max && line) { lines.push(line); line = w; } else line = t;
    }
    if (line) lines.push(line);
    return lines.length ? lines : [''];
  }
  async function exportStory(i) {
    const entries = (await ensureStory(i, revealed(i))).slice(0, revealed(i));
    if (!entries.length) return;
    const W = 900, P = 48, CW = W - P * 2, ink = '#150f2b', font = '"Fredoka","Nunito",system-ui,sans-serif';
    try { await document.fonts?.ready; } catch (_) {}
    const m = document.createElement('canvas').getContext('2d');
    // Höhe berechnen
    const blocks = entries.map(e => {
      if (e.status === 'skipped') return { e, h: 70 };
      if (e.kind === 'text') { m.font = `700 34px ${font}`; const lines = wrapLines(m, '„' + (e.text || '') + '“', CW - 60); return { e, lines, h: lines.length * 44 + 92 }; }
      return { e, h: CW / L.RATIO + 74 };
    });
    const H = 150 + blocks.reduce((a, b) => a + b.h + 56, 0) + 40;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    g.fillStyle = '#2b2152'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#ffd23f'; g.font = `700 44px ${font}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.fillText('Bilderpost', W / 2, 70);
    g.fillStyle = '#ffffff'; g.font = `700 24px ${font}`; g.fillText(`Geschichte von ${nameOf(ownerOf(i))}`, W / 2, 110);
    const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
    let y = 150;
    const tmp = document.createElement('canvas');
    blocks.forEach((b, idx) => {
      const e = b.e;
      if (idx > 0) { g.strokeStyle = '#ffffff'; g.lineWidth = 5; g.setLineDash([8, 8]); g.beginPath(); g.moveTo(W / 2, y - 50); g.lineTo(W / 2, y - 12); g.stroke(); g.setLineDash([]); }
      g.lineWidth = 5; g.strokeStyle = ink;
      if (e.status === 'skipped') {
        g.fillStyle = 'rgba(255,255,255,.12)'; rr(P, y, CW, b.h, 22); g.fill();
        g.fillStyle = '#c9c3e6'; g.font = `700 22px ${font}`; g.fillText(`${e.name || nameOf(e.author)}: Schritt übersprungen`, W / 2, y + 44);
      } else if (e.kind === 'text') {
        g.fillStyle = e.step === 0 ? '#ffd23f' : '#fff7ea'; rr(P, y, CW, b.h, 26); g.fill(); g.stroke();
        g.fillStyle = ink; g.font = `700 34px ${font}`;
        b.lines.forEach((ln, k) => g.fillText(ln, W / 2, y + 56 + k * 44));
        g.font = `700 20px ${font}`; g.fillStyle = '#5a4f7a'; g.fillText(`${byLabel(e.step)} ${e.name || nameOf(e.author)}`, W / 2, y + b.h - 24);
      } else {
        const w = CW, h = CW / L.RATIO, x = P;
        g.fillStyle = '#ffffff'; rr(x, y, w, h, 22); g.fill();
        C.render(tmp, L.sanitize(e.drawing));
        g.save(); rr(x, y, w, h, 22); g.clip(); g.drawImage(tmp, x, y, w, h); g.restore();
        rr(x, y, w, h, 22); g.stroke();
        g.fillStyle = '#ffffff'; g.font = `700 20px ${font}`; g.fillText(`${byLabel(e.step)} ${e.name || nameOf(e.author)}`, W / 2, y + h + 42);
      }
      y += b.h + 56;
    });
    g.fillStyle = '#8f86b8'; g.font = `700 18px ${font}`; g.fillText('spioniro.de', W / 2, H - 22);
    cv.toBlob(blob => {
      if (!blob) return;
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = `bilderpost-geschichte-${i + 1}-${String(nameOf(ownerOf(i))).replace(/[^\wäöüÄÖÜß-]+/g, '_')}.png`;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
      sfx('pop');
    }, 'image/png');
  }

  // ── Social / Einladen ───────────────────────────────────────────────
  const joinPath = () => '/games/stille-post/?join=' + encodeURIComponent(room?.code || '');
  const shareUrl = () => (['localhost', '127.0.0.1'].includes(location.hostname) ? 'https://spioniro.de' : location.origin) + joinPath();
  function syncSocial() {
    if (!room || !window.SpioniroSocial?.setGameContext) return;
    const phase = st.phase || 'lobby', size = members.length || 1, sig = room.id + '|' + phase + '|' + size;
    if (sig === socialSig) return; socialSig = sig;
    window.SpioniroSocial.setGameContext({ gameId: GAME_ID, lobbyId: room.id, matchId: room.id, joinUrl: joinPath(), status: phase === 'lobby' ? 'IN_LOBBY' : 'IN_GAME', lateJoin: phase === 'lobby' || phase === 'finished', capacity: 20, size }).catch(() => {});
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
    try { await navigator.clipboard.writeText(text); if (target) target.textContent = okMsg; else setInviteStatus(okMsg); sfx('pop'); }
    catch (_) { if (target) target.textContent = 'Kopieren nicht verfügbar.'; else setInviteStatus('Kopieren nicht verfügbar.', true); }
  }
  async function sendInvite(btn) {
    if (!room) return; btn.disabled = true;
    try { await window.SpioniroSocial.InviteService.sendInvite(btn.dataset.inviteUser, { gameId: GAME_ID, lobbyId: room.id, matchId: room.id, joinUrl: joinPath() }); btn.textContent = 'Gesendet'; }
    catch (e) { btn.disabled = false; setInviteStatus(errText(e), true); }
  }

  // Raum verlassen: immer mit Warnung
  async function askLeave() {
    if (!room) return;
    const inGame = PLAY.includes(st.phase) || st.phase === 'reveal' || st.phase === 'vote';
    const ok = await window.SpioniroUI.confirm({
      title: inGame ? 'Partie verlassen?' : 'Raum verlassen?',
      text: inGame ? 'Deine Geschichte läuft ohne dich weiter. Über den Code kannst du jederzeit wieder einsteigen.' : 'Du kehrst zur Startseite zurück. Über den Code kannst du wieder beitreten.',
      ok: 'Verlassen', cancel: inGame ? 'Weiterspielen' : 'Bleiben',
    });
    if (ok && room) leaveRoom();
  }
  function openRules() { $('#rules').classList.remove('hidden'); $('#rulesOk').focus(); }

  // ── Startmenü + Verdrahtung ─────────────────────────────────────────
  const ART = '<svg viewBox="0 0 220 120"><g stroke="#150f2b" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">'
    + '<g class="sm-bob"><path d="M14 28h62a10 10 0 0 1 10 10v20a10 10 0 0 1-10 10H44l-12 11V68H14A10 10 0 0 1 4 58V38a10 10 0 0 1 10-10z" fill="#ffd23f"/><path d="M18 44h52M18 54h36" stroke-width="4"/></g>'
    + '<path d="M92 50q12-10 24 0" fill="none" stroke-dasharray="6 7"/><path d="M112 42l6 8-9 4" fill="none"/>'
    + '<g class="sm-bob2"><rect x="124" y="18" width="78" height="66" rx="10" fill="#fff7ea"/><circle cx="150" cy="44" r="10" fill="#ff5fa2"/><path d="M136 74q14-22 28-6t26-14" fill="none" stroke="#3fa7ff" stroke-width="5"/></g>'
    + '<path d="M162 92q-6 12-20 14" fill="none" stroke-dasharray="6 7"/><g class="sm-bob"><rect x="92" y="96" width="44" height="18" rx="9" fill="#3ddc84"/><text x="114" y="110" font-family="Fredoka,Nunito,sans-serif" font-weight="700" font-size="13" fill="#fff" stroke="#150f2b" stroke-width="2.5" paint-order="stroke" text-anchor="middle">???</text></g>'
    + '</g></svg>';
  function mountMenu() {
    window.SpioniroStartMenu.mount({
      into: '#homeMount', title: 'Bilderpost', sub: 'Schreiben · Zeichnen · Raten · 3–20 Spieler', art: ART,
      createLabel: 'Raum erstellen', createIcon: 'palette', onCreate: create,
      localLabel: 'So geht’s', localIcon: 'info', onLocal: openRules,
      onJoin: code => join(code), codeMax: 6, codeNumeric: false, codePlaceholder: '6-stelliger Code', status: ['#homeStatus'],
    });
  }
  function wire() {
    $('#lobbyCode').onclick = () => copyText(room?.code || '', 'Code kopiert – teile ihn mit deinen Freunden.', $('#lobbyHint'));
    $('#inviteBtn').onclick = openInvite; $('#inviteClose').onclick = closeInvite; $('#inviteShareToggle').onclick = toggleShare;
    $('#inviteCopy').onclick = () => copyText(shareUrl(), 'Link kopiert.'); $('#inviteCopyButton').onclick = () => copyText(shareUrl(), 'Link kopiert.');
    $('#inviteNativeShare').onclick = async () => { if (!navigator.share) return copyText(shareUrl(), 'Link kopiert.'); try { await navigator.share({ title: 'Bilderpost', text: 'Komm in meinen Raum!', url: shareUrl() }); } catch (_) {} };
    $('#inviteModal').onclick = e => { if (e.target === $('#inviteModal')) closeInvite(); const b = e.target.closest('[data-invite-user]'); if (b) sendInvite(b); };
    // Lobby
    $('#textChips').onclick = e => { const b = e.target.closest('[data-text]'); if (b && !b.disabled) configure({ textTime: Number(b.dataset.text) }); };
    $('#drawChips').onclick = e => { const b = e.target.closest('[data-draw]'); if (b && !b.disabled) configure({ drawTime: Number(b.dataset.draw) }); };
    $('#setNoTimer').onclick = () => configure({ noTimer: !shownSettings().noTimer });
    $('#setVoting').onclick = () => configure({ voting: !shownSettings().voting });
    $('#setPresent').onclick = () => configure({ present: !shownSettings().present });
    document.querySelectorAll('[data-steps]').forEach(b => b.addEventListener('click', () => {
      // Reihenfolge: 2, 3, …, N−1, Auto (= N). „Auto“ ist der Standard: jeder trägt zu jeder Geschichte bei.
      const s = shownSettings(), d = Number(b.dataset.steps), n = Math.max(3, members.filter(m => m.player_id === me() || online(m.player_id)).length);
      const cur = s.steps && s.steps < n ? s.steps : n;
      const v = Math.max(2, Math.min(n, cur + d));
      configure({ steps: v >= n ? 0 : v });
    }));
    $('#startBtn').onclick = startGame;
    $('#readyBtn').onclick = toggleReady;
    document.addEventListener('click', e => { const k = e.target.closest('[data-kick]'); if (k) { e.preventDefault(); kick(k.dataset.kick); } });
    // Spiel
    const onText = (sel, cnt) => { const i = $(sel); i.addEventListener('input', () => { countChars(i, cnt); clearTimeout(textSaveTimer); textSaveTimer = setTimeout(saveTextDraft, 1200); }); i.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(true); } }); };
    onText('#writeInput', '#writeCount'); onText('#descInput', '#descCount');
    keyboardForPen($('#writeInput')); keyboardForPen($('#descInput'));
    $('#ideaBtn').onclick = () => { const i = $('#writeInput'); i.value = L.EXAMPLES[Math.floor(Math.random() * L.EXAMPLES.length)]; countChars(i, '#writeCount'); i.focus(); clearTimeout(textSaveTimer); textSaveTimer = setTimeout(saveTextDraft, 600); sfx('pop'); };
    $('#writeDone').onclick = () => submit(true);
    $('#descDone').onclick = () => submit(true);
    $('#drawDone').onclick = () => submit(true);
    $('#editBtn').onclick = unsubmit;
    $('#forceBtn').onclick = async () => { $('#forceBtn').disabled = true; try { await rpc('tel_force', args()); pullRoom(); } catch (e) { $('#forceNote').textContent = errText(e); $('#forceBtn').disabled = false; } };
    $('#tools').addEventListener('click', onToolClick);
    $('#tools').addEventListener('input', e => { if (e.target.id === 'hueRange') { hue = Number(e.target.value) || 0; pad.setColor(hueHex(hue)); updateToolState(); } });
    document.addEventListener('pointerdown', e => { if (!e.target.closest('#tools')) closePops(); });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') { closeInvite(); closeStory(); $('#rules').classList.add('hidden'); closePops(); return; }
      if (screen === 'reveal' && isHost() && !/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(document.activeElement?.tagName || '')) {
        if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); revealAction('next'); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); revealAction('prev'); }
        return;
      }
      if (screen !== 'play' || $('#taskDraw').classList.contains('hidden') || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? pad.redo() : pad.undo(); }
      else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); pad.redo(); }
      else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (k === 'b') pad.setTool('brush'); else if (k === 'e') pad.setTool('eraser'); else if (k === 'f') pad.setTool('fill');
        else if (/^[1-4]$/.test(k)) pad.setSize(L.SIZES[Number(k) - 1]);
      }
      updateToolState();
    });
    // Auflösung
    $('#rvControls').addEventListener('click', e => { const b = e.target.closest('[data-rv]'); if (b && !b.disabled) revealAction(b.dataset.rv); });
    // Abstimmung / Endstand
    document.addEventListener('click', e => {
      const v = e.target.closest('[data-vote]'); if (v) { vote(Number(v.dataset.vote)); return; }
      const o = e.target.closest('[data-view-story]'); if (o) openStory(Number(o.dataset.viewStory));
    });
    $('#endVoteBtn').onclick = () => rpc('tel_end_vote', args()).then(pullRoom).catch(e => { $('#voteStatus').textContent = errText(e); });
    $('#againBtn').onclick = async () => { try { await rpc('tel_start', args()); pullRoom(); } catch (e) { $('#finWait').classList.remove('hidden'); $('#finWait').textContent = errText(e); } };
    $('#toLobbyBtn').onclick = () => rpc('tel_to_lobby', args()).then(pullRoom).catch(() => {});
    $('#finLeave').onclick = askLeave;
    $('#smClose').onclick = closeStory;
    $('#smDownload').onclick = () => { if (modalStory >= 0) exportStory(modalStory); };
    $('#storyModal').onclick = e => { if (e.target === $('#storyModal')) closeStory(); };
    // Verlassen / Regeln
    $('#pLeave').onclick = askLeave; $('#rvLeave').onclick = askLeave;
    $('#rulesClose').onclick = $('#rulesOk').onclick = () => $('#rules').classList.add('hidden');
    $('#rules').onclick = e => { if (e.target === $('#rules')) $('#rules').classList.add('hidden'); };
    $('#backLink').addEventListener('click', e => { if (!room) return; e.preventDefault(); askLeave(); });
    // Größe der Zeichenfläche
    const refit = () => requestAnimationFrame(fitPad);
    window.addEventListener('resize', refit);
    window.visualViewport?.addEventListener('resize', refit);
    if (window.ResizeObserver) new ResizeObserver(refit).observe($('#drawStage'));
    // Im Spiel darf die Seite nie verrutschen
    const unshift = () => { if (screen !== 'play' && screen !== 'reveal') return; if (window.scrollX || window.scrollY) window.scrollTo(0, 0); };
    window.addEventListener('scroll', unshift, { passive: true });
    // Bildschirmtastatur (iPad/iPhone): Safari verkleinert nur den sichtbaren Bereich, nicht die Seite. Solange ein Satz
    // getippt wird und die Tastatur offen ist, wird die Spielansicht auf den sichtbaren Bereich über der Tastatur gesetzt
    // und das Eingabefeld samt „Fertig“ in den Blick gerollt. Ein kurzer Takt fängt verpasste Resize-Ereignisse ab.
    const vv = window.visualViewport, root = document.documentElement;
    let kbTimer = 0;
    const fitKeyboard = () => {
      const el = document.activeElement;
      const typing = screen === 'play' && el && (el.id === 'writeInput' || el.id === 'descInput');
      const h = Math.round(vv ? vv.height : window.innerHeight);
      const open = typing && h < window.innerHeight - 100;
      if (!open) {
        if (root.classList.contains('kb-open')) { root.classList.remove('kb-open'); root.style.removeProperty('--kb-h'); root.style.removeProperty('--kb-top'); }
        if (!typing) { clearInterval(kbTimer); kbTimer = 0; }
        else if (!kbTimer) kbTimer = setInterval(fitKeyboard, 250);
        return;
      }
      const top = Math.round(vv ? vv.offsetTop : 0);
      const was = root.classList.contains('kb-open') && root.style.getPropertyValue('--kb-h') === h + 'px' && root.style.getPropertyValue('--kb-top') === top + 'px';
      root.classList.add('kb-open'); root.style.setProperty('--kb-h', h + 'px'); root.style.setProperty('--kb-top', top + 'px');
      if (!was) requestAnimationFrame(() => {
        const task = el.closest('.task'), btn = task && task.querySelector('.t-done');
        if (!task || !btn) return;
        const tr = task.getBoundingClientRect(), fr = el.getBoundingClientRect(), br = btn.getBoundingClientRect();
        let d = 0;
        if (br.bottom > tr.bottom - 6) d = br.bottom - (tr.bottom - 6);          // „Fertig“ sichtbar
        if (fr.top - d < tr.top + 6) d = fr.top - (tr.top + 6);                   // Eingabefeld hat Vorrang
        if (d) task.scrollTop += d;
      });
      if (!kbTimer) kbTimer = setInterval(fitKeyboard, 250);
    };
    vv?.addEventListener('resize', fitKeyboard); vv?.addEventListener('scroll', fitKeyboard); window.addEventListener('resize', fitKeyboard);
    document.addEventListener('focusin', () => { fitKeyboard(); setTimeout(fitKeyboard, 150); setTimeout(fitKeyboard, 450); });
    document.addEventListener('focusout', () => setTimeout(fitKeyboard, 80));
    // iOS verschiebt die Seite beim Antippen des Felds: Fokus ohne diese Verschiebung setzen (wir rollen selbst)
    ['#writeInput', '#descInput'].forEach(sel => $(sel).addEventListener('touchstart', e => {
      const t = e.currentTarget;
      if (document.activeElement !== t && !t.disabled) { e.preventDefault(); t.focus({ preventScroll: true }); }
    }, { passive: false }));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { saveDrawingDraft(); saveTextDraft(); return; }
      if (room) { syncNow(); pullRoom(); pullMembers(); }
    });
    window.addEventListener('pagehide', () => { saveDrawingDraft(); saveTextDraft(); });
  }

  function boot() {
    pad = C.createPad({ canvas: $('#pad'), preview: $('#padPreview'), wrap: $('#padWrap'), onChange: () => { padDirty = true; updateToolState(); } });
    buildTools();
    mountMenu(); wire();
    const q = new URLSearchParams(location.search), code = (q.get('join') || '').toUpperCase(), sess = loadSession();
    if (/^[A-Z2-9]{6}$/.test(code)) {
      $('#smCode').value = code;
      if (sess && sess.code === code) join(code, sess);
      else { const go = () => join(code); window.SpioniroOnlineGate ? window.SpioniroOnlineGate.run(go, { invite: true }) : go(); }
    } else if (sess) join(sess.code, sess);
    // Test-Hook (Playwright)
    window.__tel = {
      get state() { return st; }, get room() { return room; }, get task() { return task; }, get submitted() { return submitted; },
      get members() { return members; }, get pad() { return pad; }, get stories() { return stories; }, now,
      rpc: (n, a) => rpc(n, args(a)),
    };
  }
  boot();
})();
