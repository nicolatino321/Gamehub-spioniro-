/**
 * net.js – Block Boom: RPC-Aufrufe an Supabase (PostgREST) per fetch.
 * Bewusst ohne supabase-js: kleiner, funktioniert mit keepalive beim Schließen der Seite.
 *   BlockBoomNet.state() · sync({...}) · leaderboard(scope, offset, limit) · history()
 * Fehler: err.offline (keine Verbindung/Timeout) · err.auth (Login ungültig) · err.status (HTTP)
 */
window.BlockBoomNet = (function () {
  'use strict';

  function env() {
    var e = window.ENV || {};
    return { url: e.SUPABASE_URL || window.SUPABASE_URL, key: e.SUPABASE_PUBLISHABLE_KEY || window.SUPABASE_PUBLISHABLE_KEY };
  }
  function creds() {
    var A = window.SpioniroAccount;
    var u = A && A.getUsername ? A.getUsername() : null;
    var c = A && A.getCode ? A.getCode() : null;
    return u && c ? { u: u, c: c } : null;
  }
  function fail(msg, extra) { var e = new Error(msg); Object.assign(e, extra || {}); return e; }

  async function rpc(name, args, opts) {
    opts = opts || {};
    var cfg = env();
    if (!cfg.url || !cfg.key) throw fail('Keine Serverkonfiguration', { offline: true });
    if (navigator.onLine === false) throw fail('Offline', { offline: true });
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, opts.timeout || 12000) : 0;
    var res;
    try {
      res = await fetch(cfg.url.replace(/\/$/, '') + '/rest/v1/rpc/' + name, {
        method: 'POST',
        headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
        keepalive: !!opts.keepalive,
        signal: ctrl ? ctrl.signal : undefined,
      });
    } catch (e) {
      throw fail('Keine Verbindung', { offline: true, cause: e });
    } finally { clearTimeout(timer); }
    var text = await res.text().catch(function () { return ''; });
    var body = null;
    try { body = text ? JSON.parse(text) : null; } catch (_) { body = text; }
    if (!res.ok) {
      var msg = (body && body.message) || ('HTTP ' + res.status);
      throw fail(msg, { status: res.status, auth: /wrong code|account not found|account locked/i.test(msg), offline: res.status >= 500 || res.status === 0 });
    }
    return body;
  }

  function withCreds(args) {
    var c = creds();
    if (!c) throw fail('Nicht angemeldet', { auth: true });
    return Object.assign({ p_username: c.u, p_code: c.c }, args);
  }

  return {
    creds: creds,
    rpc: rpc,
    state: function () { return rpc('blockboom_state', withCreds({})); },
    sync: function (o, opts) {
      return rpc('blockboom_sync', withCreds({
        p_game_id: o.gameId, p_base: o.base, p_moves: o.moves, p_play_ms: Math.round(o.playMs || 0), p_force: !!o.force,
      }), opts);
    },
    leaderboard: function (scope, offset, limit) {
      var c = creds();
      return rpc('blockboom_leaderboard', {
        p_username: c ? c.u : null, p_code: c ? c.c : null, p_scope: scope, p_limit: limit || 25, p_offset: offset || 0,
      });
    },
    history: function (limit) { return rpc('blockboom_history', withCreds({ p_limit: limit || 10 })); },
  };
})();
