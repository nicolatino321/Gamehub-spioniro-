/**
 * net.js – GeoGuessr: RPC-Aufrufe an Supabase (PostgREST) per fetch, ohne supabase-js (wie Block Boom).
 *   GeoNet.state() · start(options) · abandon(gameId) · guess({...}) · leaderboard(scope, offset, limit)
 * Fehler: err.offline (keine Verbindung/Timeout) · err.auth (Login ungültig) · err.status (HTTP)
 */
window.GeoNet = (function () {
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
      throw fail(msg.replace(/^geo:\s*/, ''), { status: res.status, auth: /wrong code|account not found|account locked/i.test(msg), offline: res.status >= 500 || res.status === 0 });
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
    state: function () { return rpc('geo_state', withCreds({})); },
    // Karte und Ortsart nur mitschicken, wenn sie vom Standard abweichen: so läuft der Standard auch ohne die neue Migration
    start: function (o) {
      var a = {};
      if (o && o.region === 'eu') a.p_region = 'eu';
      if (o && o.kind && o.kind !== 'town') a.p_kind = o.kind;
      return rpc('geo_game_start', withCreds(a));
    },
    abandon: function (gameId) { return rpc('geo_game_abandon', withCreds({ p_game_id: gameId })); },
    guess: function (o) {
      return rpc('geo_guess', withCreds({
        p_game_id: o.gameId, p_round: o.round, p_location_id: o.locationId, p_lat: o.lat, p_lng: o.lng,
        p_pano_lat: o.panoLat == null ? null : o.panoLat, p_pano_lng: o.panoLng == null ? null : o.panoLng,
      }), { timeout: 15000 });
    },
    dailyRound: function (round) { return rpc('geo_daily_round', withCreds({ p_round: round })); },
    leaderboard: function (scope, offset, limit) {
      var c = creds();
      return rpc('geo_leaderboard', { p_username: c ? c.u : null, p_code: c ? c.c : null, p_scope: scope, p_limit: limit || 25, p_offset: offset || 0 });
    },
  };
})();
