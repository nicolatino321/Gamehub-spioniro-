/**
 * net.js – Spioniro Rush: RPC-Aufrufe an Supabase (PostgREST) per fetch, wie Block Boom/2048.
 *   state() · start(mode) · finish(runId, result) · leaderboard(mode, scope, offset, limit) · saveProgress(p)
 * Fehler: err.offline (keine Verbindung) · err.auth (Login ungültig) · err.status (HTTP)
 */
function env() {
  const e = window.ENV || {};
  return { url: e.SUPABASE_URL || window.SUPABASE_URL, key: e.SUPABASE_PUBLISHABLE_KEY || window.SUPABASE_PUBLISHABLE_KEY };
}
export function creds() {
  const A = window.SpioniroAccount;
  const u = A && A.getUsername ? A.getUsername() : null;
  const c = A && A.getCode ? A.getCode() : null;
  return u && c ? { u, c } : null;
}
const fail = (msg, extra) => Object.assign(new Error(msg), extra || {});

async function rpc(name, args, opts = {}) {
  const cfg = env();
  if (!cfg.url || !cfg.key) throw fail('Keine Serverkonfiguration', { offline: true });
  if (navigator.onLine === false) throw fail('Offline', { offline: true });
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), opts.timeout || 12000) : 0;
  let res;
  try {
    res = await fetch(cfg.url.replace(/\/$/, '') + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key, 'Content-Type': 'application/json' },
      body: JSON.stringify(args), keepalive: !!opts.keepalive, signal: ctrl ? ctrl.signal : undefined,
    });
  } catch (e) { throw fail('Keine Verbindung', { offline: true, cause: e }); }
  finally { clearTimeout(timer); }
  const text = await res.text().catch(() => '');
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch (_) { body = text; }
  if (!res.ok) {
    const msg = (body && body.message) || ('HTTP ' + res.status);
    throw fail(msg, { status: res.status, auth: /wrong code|account not found|account locked/i.test(msg), offline: res.status >= 500 || res.status === 0 });
  }
  return body;
}
function withCreds(args) {
  const c = creds();
  if (!c) throw fail('Nicht angemeldet', { auth: true });
  return { p_username: c.u, p_code: c.c, ...args };
}

export const RushNet = {
  creds,
  state: () => rpc('rush_state', withCreds({})),
  start: mode => rpc('rush_start', withCreds({ p_mode: mode })),
  finish: (runId, r, opts) => rpc('rush_finish', withCreds({
    p_run_id: runId, p_dist: Math.floor(r.dist), p_coins: r.coins | 0, p_boost_pts: r.boostPts | 0, p_powers: r.powerCount | 0,
    p_boosts: (r.stats.powers && r.stats.powers.boost) | 0,
    p_score: r.score | 0, p_play_ms: Math.round(r.time * 1000), p_stats: {
      jumps: r.stats.jumps, slides: r.stats.slides, dodged: r.stats.dodged, worlds: r.stats.worlds, maxMult: r.stats.maxMult, crash: r.crash || null,
    },
  }), opts),
  leaderboard: (mode, scope, offset = 0, limit = 25) => {
    const c = creds();
    return rpc('rush_leaderboard', { p_username: c ? c.u : null, p_code: c ? c.c : null, p_mode: mode, p_scope: scope, p_limit: limit, p_offset: offset });
  },
  saveProgress: (p, opts) => rpc('rush_progress_save', withCreds({ p_progress: p }), opts),
};
