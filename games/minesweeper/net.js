/**
 * net.js – Minesweeper: RPC-Aufrufe an Supabase (PostgREST) per fetch (wie 2048) + Realtime-Signal.
 *   Konto-RPCs (Benutzername + Code): profile, soloStart, queueJoin/Leave, room*, leaderboard
 *   Lauf-RPCs (run.id + run.token, kein bcrypt je Klick): act, runState, matchSync, matchLeave, rematch
 *   watch(table, id, fn) – Realtime-Änderungen einer Zeile (nur als schnelles Signal; Daten kommen per RPC)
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
  function watch(table, id, fn) {
    var c = client();
    if (!c || !id) return function () {};
    var ch = null;
    try {
      ch = c.channel('mines:' + table + ':' + id)
        .on('postgres_changes', { event: '*', schema: 'public', table: table, filter: 'id=eq.' + id }, function () { try { fn(); } catch (_) {} })
        .subscribe();
    } catch (_) { ch = null; }
    return function () { if (ch) { try { c.removeChannel(ch); } catch (_) {} ch = null; } };
  }

  return {
    available: available,
    creds: creds,
    rpc: rpc,
    watch: watch,
    clock: function () { return offset; },
    now: function () { return Date.now() + offset; },
    profile: function () { return rpc('mines_profile', withCreds()); },
    soloStart: function (d) { return rpc('mines_solo_start', withCreds({ p_difficulty: d })); },
    runState: function (r) { return rpc('mines_run_state', run(r)); },
    act: function (r, action, cell, flags, clientMs) {
      return rpc('mines_act', run(r, { p_action: action, p_cell: cell, p_flags: flags || [], p_client_ms: clientMs == null ? null : Math.round(clientMs) }));
    },
    matchSync: function (r, full) { return rpc('mines_match_sync', run(r, { p_full: !!full }), { timeout: 8000 }); },
    matchLeave: function (r, keepalive) { return rpc('mines_match_leave', run(r), { keepalive: !!keepalive }); },
    rematch: function (r, want) { return rpc('mines_rematch', run(r, { p_want: want !== false })); },
    queueJoin: function (d) { return rpc('mines_queue_join', withCreds({ p_difficulty: d }), { timeout: 8000 }); },
    queueLeave: function (keepalive) { return rpc('mines_queue_leave', withCreds(), { keepalive: !!keepalive }); },
    roomCreate: function (d) { return rpc('mines_room_create', withCreds({ p_difficulty: d })); },
    roomJoin: function (code) { return rpc('mines_room_join', withCreds({ p_room_code: String(code || '').trim().toUpperCase() })); },
    roomSync: function (id) { return rpc('mines_room_sync', withCreds({ p_room_id: id }), { timeout: 8000 }); },
    roomSet: function (id, d) { return rpc('mines_room_set', withCreds({ p_room_id: id, p_difficulty: d })); },
    roomStart: function (id) { return rpc('mines_room_start', withCreds({ p_room_id: id })); },
    roomLeave: function (id, keepalive) { return rpc('mines_room_leave', withCreds({ p_room_id: id }), { keepalive: !!keepalive }); },
    leaderboard: function (board, scope, offset, limit) {
      var c = creds();
      return rpc('mines_leaderboard', { p_username: c ? c.u : null, p_code: c ? c.c : null, p_board: board, p_scope: scope || 'global', p_limit: limit || 25, p_offset: offset || 0 });
    },
  };
})();
