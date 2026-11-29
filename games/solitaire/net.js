/**
 * net.js – Solitär: Server-RPCs (supabase/schema/68_solitaire.sql) und lokaler Speicher.
 * Anmeldung über das bestehende Konto (Benutzername + Code), PostgREST per fetch – keine weiteren Zugangsdaten.
 *
 * Spielstand (lokal und vom Server gleich aufgebaut):
 *   { fmt:1, id, seed, mode, events:[…], elapsed (ms), official (Server-Partie), synced (Anzahl bestätigter Ereignisse), updated }
 * Lokale Ergebnisse je Konto/Gast: { [id]: { id, mode, won, score, elapsed, moves, ended } } – für Statistik und Rekord.
 */
window.SolitaireNet = (function () {
  'use strict';
  const PREFIX = 'solitaire:v1:';

  function creds() {
    const a = window.SpioniroAccount, u = a && a.getUsername && a.getUsername(), c = a && a.getCode && a.getCode();
    return u && c ? { p_username: u, p_code: c } : null;
  }
  const owner = () => { const c = creds(); return c ? c.p_username.toLowerCase() : 'guest'; };

  async function rpc(name, args, auth) {
    const e = window.ENV || {}, url = e.SUPABASE_URL || window.SUPABASE_URL, key = e.SUPABASE_PUBLISHABLE_KEY || window.SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key || (typeof navigator !== 'undefined' && navigator.onLine === false)) throw new Error('offline');
    const body = Object.assign({}, auth === false ? {} : creds(), args || {});
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const r = await fetch(url.replace(/\/$/, '') + '/rest/v1/rpc/' + name, {
        method: 'POST', signal: ctrl.signal,
        headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const text = await r.text(), data = text ? JSON.parse(text) : null;
      if (!r.ok) throw new Error((data && data.message) || 'Server nicht erreichbar');
      return data;
    } finally { clearTimeout(timer); }
  }

  // ── Server ─────────────────────────────────────────────────────────────────
  const server = {
    state: () => rpc('solitaire_state'),
    start: (mode, restartId) => rpc('solitaire_new', { p_mode: mode, p_restart: restartId || null }),
    sync: save => rpc('solitaire_sync', { p_id: save.id, p_base: save.synced || 0, p_events: save.events.slice(save.synced || 0), p_elapsed: Math.round(save.elapsed || 0), p_paused: false }),
    board: (mode, sort) => rpc('solitaire_leaderboard', { p_mode: mode, p_sort: sort, p_username: null, p_code: null }, false),
    stats: mode => rpc('solitaire_stats', { p_mode: mode }),
  };

  // ── Lokal ──────────────────────────────────────────────────────────────────
  function readSave() {
    try {
      const s = JSON.parse(localStorage.getItem(PREFIX + owner()) || 'null');
      if (!s || s.fmt !== 1 || typeof s.id !== 'string' || (s.mode !== 1 && s.mode !== 3) || !Array.isArray(s.events)) return null;
      s.elapsed = Math.max(0, Number(s.elapsed) || 0); s.synced = Math.max(0, Number(s.synced) || 0);
      return s;
    } catch (_) { return null; }
  }
  function writeSave(s) { try { localStorage.setItem(PREFIX + owner(), JSON.stringify(s)); return true; } catch (_) { return false; } }
  function results() { try { return JSON.parse(localStorage.getItem(PREFIX + owner() + ':results') || '{}') || {}; } catch (_) { return {}; } }
  function addResult(r) {
    const all = results(); all[r.id] = r;
    try { localStorage.setItem(PREFIX + owner() + ':results', JSON.stringify(all)); } catch (_) {}
  }
  // Statistik eines Modus aus lokalen Ergebnissen (Server-Ergebnisse werden per ID zusammengeführt).
  function stats(mode, remote) {
    const all = results();
    (remote || []).forEach(r => { if (!r.active) all[r.id] = Object.assign({}, all[r.id], r); });
    const list = Object.values(all).filter(r => r.mode === mode && !r.active).sort((a, b) => (a.ended || 0) - (b.ended || 0));
    const wins = list.filter(r => r.won);
    let streak = 0, longest = 0;
    list.forEach(r => { streak = r.won ? streak + 1 : 0; longest = Math.max(longest, streak); });
    return {
      games: list.length, wins: wins.length,
      best: wins.reduce((m, r) => Math.max(m, r.score || 0), 0),
      fastest: wins.length ? Math.min(...wins.map(r => r.elapsed || 0)) : null,
      fewest: wins.length ? Math.min(...wins.map(r => r.moves || 0).filter(Boolean)) : null,
      streak, longest,
    };
  }

  return { creds, owner, server, readSave, writeSave, addResult, stats };
})();
