/* Account-specific bot victories. Per-device counters make retries idempotent. */
(function () {
  'use strict';
  const ids = window.ChessBots.list.map(bot => bot.id);
  const PREFIX = 'chessBotProgress:v1:', DEVICE = 'chessBotProgressDevice';
  const memory = new Map(), volatile = new Set(), listeners = new Set();
  const readRaw = key => { if (volatile.has(key)) return memory.get(key) || null; try { return localStorage.getItem(key); } catch (_) { return memory.get(key) || null; } };
  function writeRaw(key, value) { memory.set(key, value); try { localStorage.setItem(key, value); volatile.delete(key); } catch (_) { volatile.add(key); } }
  const owner = () => window.SpioniroAccount?.getUsername?.()?.toLowerCase() || null;
  const key = user => PREFIX + (user ? 'user:' + user : 'guest');
  function counts(value, max = 1000000) {
    const out = {};
    for (const id of ids) if (Number.isSafeInteger(value?.[id]) && value[id] > 0 && value[id] <= max) out[id] = value[id];
    return out;
  }
  function read(user = owner()) {
    let raw; try { raw = JSON.parse(readRaw(key(user))); } catch (_) {}
    return { counts: counts(raw?.counts), legacy: counts(raw?.legacy), remote: { wins: counts(raw?.remote?.wins, Number.MAX_SAFE_INTEGER), own: counts(raw?.remote?.own), legacy: counts(raw?.remote?.legacy) } };
  }
  function save(user, state) { writeRaw(key(user), JSON.stringify(state)); }
  let device = readRaw(DEVICE);
  if (!device || !/^[a-zA-Z0-9_-]{8,80}$/.test(device)) {
    device = window.crypto?.randomUUID?.() || 'device_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2);
    writeRaw(DEVICE, device);
  }
  function migrate() {
    // Old versions did not record an owner. Claim that browser's old wins once.
    if (readRaw('chessBotWinsOwner') === null) {
      const user = owner(), state = read(user);
      let old; try { old = counts(JSON.parse(readRaw('chessBotWins') || '{}')); } catch (_) { old = {}; }
      for (const id of ids) state.legacy[id] = Math.max(state.legacy[id] || 0, old[id] || 0);
      save(user, state); writeRaw('chessBotWinsOwner', user || '(guest)');
    }
  }
  function wins() {
    const state = read(), out = {};
    for (const id of ids) {
      const n = (state.remote.wins[id] || 0) + Math.max(0, (state.counts[id] || 0) - (state.remote.own[id] || 0)) + Math.max(0, (state.legacy[id] || 0) - (state.remote.legacy[id] || 0));
      if (n) out[id] = n;
    }
    return out;
  }
  function emit() {
    const current = wins();
    // Compatibility mirror for old UI/tests; it is never imported again.
    writeRaw('chessBotWins', JSON.stringify(current));
    listeners.forEach(fn => { try { fn(current); } catch (_) {} });
  }
  async function rpc(args) {
    const e = window.ENV || {}, url = e.SUPABASE_URL || window.SUPABASE_URL, key = e.SUPABASE_PUBLISHABLE_KEY || window.SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) throw Error('Offline');
    const response = await fetch(url.replace(/\/$/, '') + '/rest/v1/rpc/chess_bot_progress_sync', { method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify(args), signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw Error('Bot-Fortschritt konnte nicht synchronisiert werden');
    return response.json();
  }
  let pending = Promise.resolve();
  function sync() {
    const user = owner(), code = window.SpioniroAccount?.getCode?.();
    if (!user || !code) return Promise.resolve(wins());
    const run = async () => {
      if (owner() !== user) return wins();
      const state = read(user);
      try {
        const result = await rpc({ p_username: user, p_code: code, p_device_id: device, p_counts: state.counts, p_legacy: state.legacy });
        if (!result || typeof result !== 'object' || !result.wins || !result.own || !result.legacy) return wins();
        const latest = read(user);
        latest.remote = { wins: counts(result.wins, Number.MAX_SAFE_INTEGER), own: counts(result.own), legacy: counts(result.legacy) };
        // Recover this device's counter baseline when only its local cache was lost.
        for (const id of ids) latest.counts[id] = Math.max(latest.counts[id] || 0, latest.remote.own[id] || 0);
        save(user, latest);
        if (owner() === user) emit();
      } catch (_) { /* Local counters survive offline use and are retried later. */ }
      return wins();
    };
    const result = pending.then(run, run); pending = result.catch(() => {}); return result;
  }
  function record(id, user = owner()) {
    if (!ids.includes(id)) return;
    if (user !== null && !/^[a-z0-9_-]{2,16}$/.test(user)) return;
    const state = read(user);
    state.counts[id] = Math.min(1000000, (state.counts[id] || 0) + 1);
    save(user, state); if (user === null && owner()) claimGuest(); emit(); sync();
  }
  function claimGuest() {
    const user = owner(); if (!user) return;
    const guest = read(null), state = read(user);
    if (!Object.values(guest.counts).some(Boolean) && !Object.values(guest.legacy).some(Boolean)) return;
    for (const id of ids) {
      state.counts[id] = Math.min(1000000, (state.counts[id] || 0) + (guest.counts[id] || 0));
      state.legacy[id] = Math.max(state.legacy[id] || 0, guest.legacy[id] || 0);
    }
    save(user, state); save(null, { counts: {}, legacy: {}, remote: {} });
  }
  migrate();
  window.ChessBotProgress = { owner, wins, record, sync, onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); } };
  let lastOwner = owner();
  window.SpioniroAccount?.onChange?.(() => {
    if (owner() !== lastOwner) { lastOwner = owner(); claimGuest(); emit(); }
    sync();
  });
  window.addEventListener('online', sync); window.addEventListener('focus', sync);
  window.addEventListener('pageshow', sync);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  window.addEventListener('storage', event => { if (event.key === key(owner())) emit(); });
  setInterval(() => { if (!document.hidden) sync(); }, 15000);
  claimGuest(); emit(); sync();
})();
