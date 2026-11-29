/**
 * net.js – Minesweeper: Server-Aufrufe für den Einzelspieler (PostgREST per fetch) + Realtime-Kanal für private Räume.
 *   Konto-RPCs (Benutzername + Code): profile (laufende Runde), soloStart
 *   Lauf-RPCs (run.id + run.token, kein bcrypt je Klick): act, runState
 *   openRoom(code, myId, { onState, onMsg, onPresence }) – Supabase Realtime (Broadcast + Presence) für private Räume:
 *     Der Host führt das Match, alle anderen senden Absichten (siehe room.js). Keine Tabelle nötig.
 * Fehler: err.offline (keine Verbindung/Timeout) · err.auth (Login ungültig) · err.status (HTTP)
 * Jede Antwort enthält „now“ (Serverzeit in ms) → MinesNet.clock() liefert den Versatz zur lokalen Uhr.
 */
window.MinesNet = (function () {
  'use strict';

  var offset = 0, bestRtt = Infinity, sb = null;

  function env() {
    var e = window.ENV || {};
    return { url: e.SUPABASE_URL || window.SUPABASE_URL, key: e.SUPABASE_PUBLISHABLE_KEY || window.SUPABASE_PUBLISHABLE_KEY };
  }
  function available() { var c = env(); return !!(c.url && c.key); }
  function creds() {
    var A = window.SpioniroAccount;
    try {
      if (!A || !A.isLoggedIn || !A.isLoggedIn()) return null;
      var u = A.getUsername(), c = A.getCode();
      return u && c ? { u: u, c: c } : null;
    } catch (_) { return null; }
  }
  function fail(msg, extra) { var e = new Error(msg); Object.assign(e, extra || {}); return e; }

  // Server-Meldungen in verständliches Deutsch
  function clean(msg) {
    msg = String(msg || '');
    if (/wrong code|account not found/i.test(msg)) return 'Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.';
    if (/account locked/i.test(msg)) return 'Dein Konto ist gesperrt.';
    return msg.replace(/^mines:\s*/, '');
  }

  async function rpc(name, args, opts) {
    opts = opts || {};
    var cfg = env();
    if (!cfg.url || !cfg.key) throw fail('Online-Modus ist nicht konfiguriert.', { offline: true });
    if (navigator.onLine === false) throw fail('Keine Internetverbindung.', { offline: true });
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, opts.timeout || 10000) : 0;
    var t0 = Date.now(), res;
    try {
      res = await fetch(cfg.url.replace(/\/$/, '') + '/rest/v1/rpc/' + name, {
        method: 'POST',
        headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key, 'Content-Type': 'application/json' },
        body: JSON.stringify(args || {}),
        keepalive: !!opts.keepalive,
        signal: ctrl ? ctrl.signal : undefined,
      });
    } catch (e) {
      throw fail('Keine Verbindung zum Server.', { offline: true, cause: e });
    } finally { clearTimeout(timer); }
    var rtt = Date.now() - t0;
    var text = await res.text().catch(function () { return ''; });
    var body = null;
    try { body = text ? JSON.parse(text) : null; } catch (_) { body = text; }
    if (!res.ok) {
      var msg = (body && body.message) || ('HTTP ' + res.status);
      throw fail(clean(msg), { status: res.status, raw: msg, auth: /wrong code|account not found|account locked|name ban/i.test(msg), offline: res.status >= 500 || res.status === 0 });
    }
    // Uhrabgleich: Messungen mit der kürzesten Laufzeit sind am genauesten
    var now = body && (body.now || (body.match && body.match.now) || (body.run && body.run.now));
    if (now && rtt <= bestRtt + 40) { offset = now + rtt / 2 - Date.now(); bestRtt = Math.min(bestRtt, rtt); }
    bestRtt += 2;
    return body;
  }

  function withCreds(args) {
    var c = creds();
    if (!c) throw fail('Bitte melde dich an, um online zu spielen.', { auth: true });
    return Object.assign({ p_username: c.u, p_code: c.c }, args || {});
  }
  var run = function (r, extra) { return Object.assign({ p_run_id: r.id, p_token: r.token }, extra || {}); };

  // ── Realtime (optional) ────────────────────────────────────────────────────
  function client() {
    if (sb) return sb;
    var cfg = env();
    if (!window.supabase || !window.supabase.createClient || !cfg.url || !cfg.key) return null;
    try {
      sb = window.supabase.createClient(cfg.url, cfg.key, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'sp-mines-auth' },
        realtime: { params: { eventsPerSecond: 10 } },
      });
    } catch (_) { sb = null; }
    return sb;
  }
  function openRoom(code, myId, h) {
    return new Promise(function (resolve, reject) {
      var c = client();
      if (!c) { reject(new Error('Online-Modus ist hier nicht verfügbar.')); return; }
      var done = false, present = {};
      var chan = c.channel('minesroom:' + code, { config: { broadcast: { self: false, ack: false }, presence: { key: myId } } });
      var api = {
        code: code, closed: false,
        send: function (event, payload) { try { chan.send({ type: 'broadcast', event: event, payload: payload }); } catch (_) {} },
        present: function (id) { return id === myId || !!present[id]; },
        others: function () { return Object.keys(present).filter(function (k) { return k !== myId; }); },
        close: async function () {
          if (api.closed) return; api.closed = true;
          try { await chan.untrack(); } catch (_) {}
          try { await c.removeChannel(chan); } catch (_) {}
        },
      };
      chan.on('broadcast', { event: 'state' }, function (m) { if (!api.closed && h.onState) h.onState(m.payload); });
      chan.on('broadcast', { event: 'msg' }, function (m) { if (!api.closed && h.onMsg) h.onMsg(m.payload); });
      chan.on('presence', { event: 'sync' }, function () {
        if (api.closed) return;
        present = {}; Object.keys(chan.presenceState() || {}).forEach(function (k) { present[k] = 1; });
        if (h.onPresence) h.onPresence();
      });
      chan.subscribe(function (status) {
        // Presence bei JEDER (Wieder-)Anmeldung melden: nach einem automatischen Rejoin ist die alte Meldung beim Server weg.
        if (status === 'SUBSCRIBED') { chan.track({ at: Date.now() }).catch(function () {}); if (!done) { done = true; resolve(api); } }
        else if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') && !done) { done = true; reject(new Error('Verbindung zum Raum fehlgeschlagen.')); }
      });
      setTimeout(function () { if (!done) { done = true; reject(new Error('Verbindung zum Raum fehlgeschlagen (Zeitüberschreitung).')); } }, 10000);
    });
  }

  return {
    available: available,
    creds: creds,
    rpc: rpc,
    openRoom: openRoom,
    clock: function () { return offset; },
    now: function () { return Date.now() + offset; },
    profile: function () { return rpc('mines_profile', withCreds()); },
    soloStart: function (d) { return rpc('mines_solo_start', withCreds({ p_difficulty: d })); },
    runState: function (r) { return rpc('mines_run_state', run(r)); },
    act: function (r, action, cell, flags, clientMs) {
      return rpc('mines_act', run(r, { p_action: action, p_cell: cell, p_flags: flags || [], p_client_ms: clientMs == null ? null : Math.round(clientMs) }));
    },
  };
})();
