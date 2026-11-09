/* Bestehende Kontoanmeldung und PostgREST; keine weiteren Zugangsdaten. */
window.SolitaireNet = (function () {
  'use strict';
  function creds() {
    const a = window.SpioniroAccount, u = a?.getUsername(), c = a?.getCode();
    return u && c ? { p_username: u, p_code: c } : null;
  }
  async function rpc(name, args = {}) {
    const e = window.ENV || {}, url = e.SUPABASE_URL || window.SUPABASE_URL, key = e.SUPABASE_PUBLISHABLE_KEY || window.SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key || !navigator.onLine) throw new Error('Offline');
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const r = await fetch(url.replace(/\/$/, '') + '/rest/v1/rpc/' + name, { method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...creds(), ...args }), signal: ctrl.signal });
      const body = await r.json();
      if (!r.ok) throw new Error(body.message || 'Server nicht erreichbar');
      return body;
    } finally { clearTimeout(timer); }
  }
  return { creds, state: () => rpc('solitaire_state'), start: (mode, restart) => rpc('solitaire_new', { p_mode: mode, p_restart: restart || null }), sync: s => rpc('solitaire_sync', { p_id: s.id, p_base: s.synced || 0, p_events: s.events.slice(s.synced || 0), p_elapsed: Math.round(s.elapsed), p_paused: !!s.paused }), board: (mode, sort) => rpc('solitaire_leaderboard', { p_mode: mode, p_sort: sort }), stats: mode => rpc('solitaire_stats', { p_mode: mode }) };
})();
