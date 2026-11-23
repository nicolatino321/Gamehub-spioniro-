/**
 * net.js – Billard online (window.BilliardNet). Server: supabase/schema/84_billiard.sql.
 *
 *   BilliardNet.create() / join(code)         → Raum (mit Token), Konto über SpioniroAccount
 *   BilliardNet.watch(room, onView, onConn)  → Realtime-Weckruf + Abgleich alle 2,5 s (gleichzeitig Lebenszeichen)
 *   BilliardNet.start/configure/shoot/settle/rematch/leave
 *   BilliardNet.session()                     → gespeicherte Sitzung (Wiedereinstieg nach Neuladen/Verbindungsabbruch)
 *
 * Sitzung in localStorage 'sp-billiard-session': { roomId, code, token, at }. Ohne sie kommt man mit demselben
 * Konto über den Raumcode/Einladungslink auf seinen Platz zurück (billiard_join erkennt das Konto).
 */
window.BilliardNet = (function () {
  'use strict';
  const KEY = 'sp-billiard-session';
  let client = null;

  function init() {
    if (client) return client;
    if (!window.supabase || !window.supabase.createClient) return null;
    const url = window.ENV && window.ENV.SUPABASE_URL, key = window.ENV && window.ENV.SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return null;
    client = window.supabase.createClient(url, key, { realtime: { params: { eventsPerSecond: 10 } } });
    return client;
  }
  const available = () => !!init();

  // Serverfehler in verständliche Sätze übersetzen
  function friendly(e) {
    const m = String((e && (e.message || e.details)) || e || '');
    if (/account not found|wrong code/i.test(m)) return 'Bitte melde dich erneut an.';
    if (/account locked|name ban/i.test(m)) return 'Dein Konto ist gerade gesperrt.';
    if (/Failed to fetch|NetworkError|network|fetch/i.test(m)) return 'Keine Verbindung zum Server.';
    if (/function .* does not exist|Could not find the function/i.test(m)) return 'Online-Billard ist auf dem Server noch nicht eingerichtet.';
    return m.replace(/^.*?:\s*(?=[A-ZÄÖÜ])/, '') || 'Unbekannter Fehler.';
  }
  async function rpc(name, args) {
    const c = init();
    if (!c) throw new Error('Online-Modus ist nicht verfügbar.');
    const { data, error } = await c.rpc(name, args);
    if (error) { const e = new Error(friendly(error)); e.raw = error; throw e; }
    return data;
  }
  function creds() {
    const a = window.SpioniroAccount;
    const u = a && a.getUsername && a.getUsername(), c = a && a.getCode && a.getCode();
    if (!u || !c) throw new Error('Online spielen geht nur mit Konto.');
    return { p_username: u, p_code: c };
  }

  function save(v) { try { localStorage.setItem(KEY, JSON.stringify({ roomId: v.room_id, code: v.code, token: v.token, at: Date.now() })); } catch (_) {} }
  function session() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (s && s.roomId && s.token && Date.now() - s.at < 12 * 3600e3) return s;
    } catch (_) {}
    return null;
  }
  function forget() { try { localStorage.removeItem(KEY); } catch (_) {} }

  async function create() { const v = await rpc('billiard_create', creds()); save(v); return v; }
  async function join(code) {
    const v = await rpc('billiard_join', Object.assign({ p_room_code: String(code || '').trim().toUpperCase() }, creds()));
    save(v); return v;
  }
  const sync = room => rpc('billiard_sync', { p_room_id: room.roomId, p_token: room.token });
  const start = room => rpc('billiard_start', { p_room_id: room.roomId, p_token: room.token });
  const rematch = room => rpc('billiard_rematch', { p_room_id: room.roomId, p_token: room.token });
  const configure = (room, opts) => rpc('billiard_configure', { p_room_id: room.roomId, p_token: room.token, p_opts: opts });
  const shoot = (room, no, shot) => rpc('billiard_shoot', {
    p_room_id: room.roomId, p_token: room.token, p_shot_no: no, p_dx: shot.dx, p_dy: shot.dy, p_power: shot.power,
    p_cue_x: shot.cx == null ? null : shot.cx, p_cue_y: shot.cy == null ? null : shot.cy,
  });
  const settle = (room, no, balls, events) => rpc('billiard_settle', { p_room_id: room.roomId, p_token: room.token, p_shot_no: no, p_balls: balls, p_events: events });
  async function leave(room) { forget(); try { await rpc('billiard_leave', { p_room_id: room.roomId, p_token: room.token }); } catch (_) {} }

  // Raum beobachten: Realtime weckt sofort, der Abgleich läuft trotzdem regelmäßig (Lebenszeichen + Rückfallebene).
  // onView(view) bei jeder neuen Version/Mitgliederänderung, onConn(ok, err) bei Verbindungswechsel.
  function watch(room, onView, onConn) {
    const c = init();
    let stopped = false, timer = 0, busy = false, again = false, lastSig = '', ok = null, fails = 0, channel = null;
    const report = (state, err) => { if (state !== ok) { ok = state; try { onConn && onConn(state, err); } catch (_) {} } };
    async function tick() {
      if (stopped) return;
      if (busy) { again = true; return; }
      busy = true; clearTimeout(timer);
      try {
        const v = await sync(room);
        fails = 0; report(true);
        const sig = JSON.stringify([v.version, v.members.map(m => [m.seat, m.name, m.away > 12])]);
        if (sig !== lastSig) { lastSig = sig; onView(v); }
      } catch (e) {
        fails++;
        if (/Kein Zugriff/.test(e.message)) { stopped = true; report(false, e); onView(null, e); return; }
        if (fails >= 2) report(false, e);
      } finally {
        busy = false;
        if (!stopped) {
          if (again) { again = false; timer = setTimeout(tick, 30); }
          else timer = setTimeout(tick, fails ? Math.min(8000, 1500 * fails) : 2500);
        }
      }
    }
    if (c) {
      try {
        channel = c.channel('billiard:' + room.roomId)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'billiard_rooms', filter: 'id=eq.' + room.roomId }, () => tick())
          .subscribe();
      } catch (_) {}
    }
    const wake = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    tick();
    return {
      now: tick,
      stop() {
        stopped = true; clearTimeout(timer);
        document.removeEventListener('visibilitychange', wake); window.removeEventListener('online', wake);
        if (channel) try { c.removeChannel(channel); } catch (_) {}
      },
    };
  }

  return { available, create, join, sync, start, configure, shoot, settle, rematch, leave, watch, session, forget, friendly };
})();
