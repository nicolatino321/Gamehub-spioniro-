/**
 * net.js – One in a Million: Serveraufrufe (window.OiamNet). Server: supabase/schema/86_one_in_a_million.sql.
 *
 * Solo:   meta() · runStart(mode) · runState(run, open) · runAnswer(run, idx, text, confirm) · appeal(run, idx) · board(scope, day, run)
 *         runJackpot(run, idx) – „One in a Million aufdecken“, erst für abgeschlossene Fragen (sonst Fehler vom Server)
 * Räume:  roomCreate(settings) · roomJoin(code) · roomConfigure/Start/Answer(room, round, text, confirm)/Kick/Leave/ToLobby
 *         roomJackpot(room, round) – Jackpot-Antwort einer aufgelösten Runde
 * Antworten: ungültige Versuche und Vorschläge sind nicht endgültig ({ result, final: false }); confirm = true bestätigt
 *            den Vorschlag „Meinst du …?“ zur selben Eingabe.
 *         watch(room, onView, onConn) → Realtime als Weckruf + Abgleich alle 2 s (zugleich Lebenszeichen)
 * Sitzungen (localStorage): 'oiam-run' (laufendes Solo-Spiel), 'oiam-room' (Raum + Token) → Weiterspielen nach Neuladen.
 *
 * Verbindlich ist immer der Server: Antworten werden bei Netzfehlern wiederholt (der Server erkennt Wiederholungen
 * und wertet nichts doppelt), Animationen hängen nur an den Ergebnissen, nie umgekehrt.
 */
window.OiamNet = (function () {
  'use strict';
  const RUN_KEY = 'oiam-run', ROOM_KEY = 'oiam-room', RECENT_KEY = 'oiam-recent';
  let client = null;

  function init() {
    if (client) return client;
    if (!window.supabase || !window.supabase.createClient) return null;
    const E = window.ENV || {}, url = E.SUPABASE_URL || window.SUPABASE_URL, key = E.SUPABASE_PUBLISHABLE_KEY || window.SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return null;
    client = window.supabase.createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'sp-oiam-auth' },
      realtime: { params: { eventsPerSecond: 5 }, heartbeatIntervalMs: 15000 },
    });
    return client;
  }
  const available = () => !!init();

  function friendly(e) {
    const m = String((e && (e.message || e.details)) || e || '');
    if (/account not found|wrong code/i.test(m)) return 'Bitte melde dich erneut an.';
    if (/account locked|name ban/i.test(m)) return 'Dein Konto ist gerade gesperrt.';
    if (/Failed to fetch|NetworkError|network|fetch|Load failed|timeout/i.test(m)) return 'Keine Verbindung zum Server.';
    if (/function .* does not exist|Could not find the function/i.test(m)) return 'One in a Million ist auf dem Server noch nicht eingerichtet.';
    return m.replace(/^.*?:\s*(?=[A-ZÄÖÜ])/, '') || 'Unbekannter Fehler.';
  }
  function isNetErr(e) { return /Keine Verbindung|Failed to fetch|NetworkError|network|timeout|Load failed/i.test(String((e && e.message) || e)); }
  async function rpc(name, args) {
    const c = init();
    if (!c) throw new Error('Online-Funktionen sind nicht verfügbar.');
    const { data, error } = await c.rpc(name, args || {});
    if (error) { const e = new Error(friendly(error)); e.raw = error; throw e; }
    return data;
  }
  // Wiederholt nur bei Netzfehlern (die Server-RPCs sind idempotent)
  async function retry(fn, tries) {
    let last;
    for (let i = 0; i < (tries || 4); i++) {
      try { return await fn(); } catch (e) { last = e; if (!isNetErr(e)) throw e; await new Promise(r => setTimeout(r, 600 * (i + 1))); }
    }
    throw last;
  }
  function creds() {
    const a = window.SpioniroAccount;
    const u = a && a.getUsername && a.getUsername(), c = a && a.getCode && a.getCode();
    return u && c ? { p_username: u, p_code: c } : { p_username: null, p_code: null };
  }
  const loggedIn = () => !!creds().p_username;
  function needCreds() { const c = creds(); if (!c.p_username) throw new Error('Online spielen geht nur mit Konto.'); return c; }

  // ── Solo ──────────────────────────────────────────────────────────────────
  const meta = () => rpc('oiam_meta', creds());
  // Zuletzt gespielte Fragen (für Gäste; mit Konto kennt der Server den Verlauf) – damit sich Partien nicht wiederholen
  function recent() { try { const a = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(a) ? a.filter(Number.isInteger).slice(0, 60) : []; } catch (_) { return []; } }
  function addRecent(ids) { try { localStorage.setItem(RECENT_KEY, JSON.stringify([...ids.filter(Number.isInteger), ...recent()].filter((x, i, a) => a.indexOf(x) === i).slice(0, 60))); } catch (_) {} }
  async function runStart(mode) {
    const r = await retry(() => rpc('oiam_run_start', Object.assign({ p_mode: mode, p_settings: { recent: recent() } }, creds())));
    saveRun(r); return r;
  }
  const runState = (run, open) => retry(() => rpc('oiam_run_state', { p_run: run.id, p_secret: run.secret, p_open: !!open }));
  const runAnswer = (run, idx, text, confirm) => retry(() => rpc('oiam_run_answer', { p_run: run.id, p_secret: run.secret, p_idx: idx, p_answer: String(text || '').slice(0, 120), p_confirm: !!confirm }), 5);
  const appeal = (run, idx) => rpc('oiam_appeal', { p_run: run.id, p_secret: run.secret, p_idx: idx });
  const runJackpot = (run, idx) => retry(() => rpc('oiam_run_jackpot', { p_run: run.id, p_secret: run.secret, p_idx: idx }));
  // Tagesrangliste; run (Lauf mit Geheimnis) weist auch Gäste als „fertig“ aus → mit Antworten aller Spieler
  const board = (scope, day, run) => rpc('oiam_daily_board', Object.assign({ p_scope: scope || 'all', p_day: day || null, p_limit: 50,
    p_run: run && run.id || null, p_secret: run && run.secret || null }, creds()));
  function saveRun(r) { try { localStorage.setItem(RUN_KEY, JSON.stringify({ id: r.id, secret: r.secret, mode: r.mode, day: r.day || null, at: Date.now() })); } catch (_) {} }
  function savedRun() { try { const s = JSON.parse(localStorage.getItem(RUN_KEY) || 'null'); return s && s.id && s.secret && Date.now() - s.at < 36 * 3600e3 ? s : null; } catch (_) { return null; } }
  function forgetRun() { try { localStorage.removeItem(RUN_KEY); } catch (_) {} }

  // ── Räume ─────────────────────────────────────────────────────────────────
  function saveRoom(v) { try { localStorage.setItem(ROOM_KEY, JSON.stringify({ roomId: v.room_id, code: v.code, token: v.token, at: Date.now() })); } catch (_) {} }
  function savedRoom() { try { const s = JSON.parse(localStorage.getItem(ROOM_KEY) || 'null'); return s && s.roomId && s.token && Date.now() - s.at < 12 * 3600e3 ? s : null; } catch (_) { return null; } }
  function forgetRoom() { try { localStorage.removeItem(ROOM_KEY); } catch (_) {} }
  async function roomCreate(settings) { const v = await rpc('oiam_room_create', Object.assign({ p_settings: settings || {} }, needCreds())); saveRoom(v); return v; }
  async function roomJoin(code) { const v = await rpc('oiam_room_join', Object.assign({ p_room_code: String(code || '').trim().toUpperCase() }, needCreds())); saveRoom(v); return v; }
  const R = room => ({ p_room_id: room.roomId, p_token: room.token });
  const roomSync = room => rpc('oiam_room_sync', R(room));
  const roomConfigure = (room, s) => rpc('oiam_room_configure', Object.assign(R(room), { p_settings: s }));
  const roomStart = room => rpc('oiam_room_start', R(room));
  const roomAnswer = (room, round, text, confirm) => retry(() => rpc('oiam_room_answer', Object.assign(R(room), { p_round: round, p_answer: String(text || '').slice(0, 120), p_confirm: !!confirm })), 6);
  const roomKick = (room, id) => rpc('oiam_room_kick', Object.assign(R(room), { p_target: id }));
  const roomToLobby = room => rpc('oiam_room_to_lobby', R(room));
  const roomExamples = room => rpc('oiam_room_examples', R(room));
  const roomJackpot = (room, round) => retry(() => rpc('oiam_room_jackpot', Object.assign(R(room), { p_round: round })));
  async function roomLeave(room) { forgetRoom(); try { await rpc('oiam_room_leave', R(room)); } catch (_) {} }

  // Raum beobachten: Realtime weckt sofort; Abgleich alle 2 s (sichtbar) bzw. 6 s (Hintergrund) ist zugleich
  // Lebenszeichen und Rückfallebene. Wächter: hängt der Kanal ≥ 3 s ohne Ereignis, wird er neu aufgebaut.
  function watch(room, onView, onConn) {
    const c = init();
    let stopped = false, timer = 0, busy = false, again = false, lastVer = -1, ok = null, fails = 0, channel = null, chanOk = false, chanDown = 0, guard = 0;
    const report = (state, err) => { if (state !== ok) { ok = state; try { onConn && onConn(state, err); } catch (_) {} } };
    async function tick() {
      if (stopped) return;
      if (busy) { again = true; return; }
      busy = true; clearTimeout(timer);
      try {
        const v = await roomSync(room);
        fails = 0; report(true);
        if (v && (v.version !== lastVer || again)) { lastVer = v.version; onView(v); } else if (v) onView(v, true);
      } catch (e) {
        fails++;
        if (/Kein Zugriff|Raum nicht gefunden/.test(e.message)) { stopped = true; report(false, e); onView(null, e); return; }
        if (fails >= 2) report(false, e);
      } finally {
        busy = false;
        if (!stopped) {
          if (again) { again = false; timer = setTimeout(tick, 40); }
          else timer = setTimeout(tick, fails ? Math.min(6000, 1000 * fails) : document.hidden ? 6000 : 2000);
        }
      }
    }
    function connect() {
      if (!c || stopped) return;
      if (channel) { try { c.removeChannel(channel); } catch (_) {} channel = null; }
      chanOk = false;
      try {
        channel = c.channel('oiam:' + room.roomId)
          .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'oiam_rooms', filter: 'id=eq.' + room.roomId }, () => tick())
          .subscribe(st => { chanOk = st === 'SUBSCRIBED'; if (chanOk) { chanDown = 0; tick(); } });
      } catch (_) {}
    }
    const wake = () => { if (document.visibilityState === 'visible') { tick(); if (!chanOk) connect(); } };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    connect();
    guard = setInterval(() => {
      if (stopped || !c) return;
      const sock = c.realtime && typeof c.realtime.isConnected === 'function' ? c.realtime.isConnected() : true;
      if (!chanOk || !sock) { chanDown++; if (chanDown >= 3) { chanDown = 0; connect(); } } else chanDown = 0;
    }, 1000);
    tick();
    return {
      now: tick,
      stop() {
        stopped = true; clearTimeout(timer); clearInterval(guard);
        document.removeEventListener('visibilitychange', wake); window.removeEventListener('online', wake);
        if (channel && c) try { c.removeChannel(channel); } catch (_) {}
      },
    };
  }

  return {
    available, loggedIn, friendly, meta, runStart, runState, runAnswer, appeal, runJackpot, board, savedRun, forgetRun, saveRun, recent, addRecent,
    roomCreate, roomJoin, roomSync, roomConfigure, roomStart, roomAnswer, roomKick, roomToLobby, roomExamples, roomJackpot, roomLeave, savedRoom, forgetRoom, watch,
  };
})();
