/* Gemeinsamer Tagesstand für Wordle und den Hub. Nur das eigene Konto darf Wörter lesen. */
(function () {
  'use strict';
  const dateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });
  const day = () => dateFormat.format(new Date());
  const owner = () => window.SpioniroAccount?.getUsername?.() || '';
  const key = (lang, date = day()) => 'sp-wordle-daily:' + lang + ':' + date;
  function valid(s) {
    return !!s && typeof s.answer === 'string' && /^[A-Z]{5}$/.test(s.answer) && Array.isArray(s.guesses) && s.guesses.length <= 6 && s.guesses.every(g => typeof g === 'string' && /^[A-Z]{5}$/.test(g)) && (s.sourceVersion === 2);
  }
  function read(lang, date = day()) {
    if(lang!=='de')return null;
    try { const s = JSON.parse(localStorage.getItem(key(lang, date)) || 'null'); return valid(s) && (!s.owner || s.owner === owner()) ? s : null; } catch (_) { return null; }
  }
  function write(lang, date, s) {
    if(lang!=='de')return;
    if (!valid(s)) return;
    const saved = { ...s, owner: owner() };
    try { localStorage.setItem(key(lang, date), JSON.stringify(saved)); } catch (_) {}
    document.dispatchEvent(new CustomEvent('wordle:progress', { detail: { lang, day: date } }));
    return saved;
  }
  async function rpc(name, args) {
    if (window.SpioniroRoomNet) {
      let timer;
      try { return await Promise.race([window.SpioniroRoomNet.rpc(name, args), new Promise((_,reject) => { timer = setTimeout(() => reject(Error('Sync timeout')), 10000); })]); }
      finally { clearTimeout(timer); }
    }
    const e = window.ENV;
    if (!e?.SUPABASE_URL || !e.SUPABASE_PUBLISHABLE_KEY) throw Error('Offline');
    const response = await fetch(e.SUPABASE_URL + '/rest/v1/rpc/' + name, { method: 'POST', headers: { apikey: e.SUPABASE_PUBLISHABLE_KEY, Authorization: 'Bearer ' + e.SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(args), signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw Error('Synchronisierung nicht erreichbar');
    return response.json();
  }
  // Eine Warteschlange verhindert, dass verspätete Antworten neuere Wörter überschreiben.
  let pending = Promise.resolve();
  function sync(lang, date = day()) {
    if(lang!=='de')return Promise.resolve(null);
    const username = owner(), code = window.SpioniroAccount?.getCode?.();
    if (!username || !code) return Promise.resolve(read(lang, date));
    const run = async () => {
      if (owner() !== username) return null;
      const local = read(lang, date);
      try {
        const remote = await rpc('wordle_daily_sync', { p_username: username, p_code: code, p_day: date, p_language: lang, p_state: local ? { sourceVersion: 2, answer: local.answer, guesses: local.guesses, ended: !!local.ended } : null });
        if (owner() !== username) return null;
        if (valid(remote)) {
          const latest = read(lang, date);
          // Noch nicht gesendete Eingaben während des Requests behalten.
          if (latest && !remote.ended && latest.answer === remote.answer && latest.guesses.length > remote.guesses.length && remote.guesses.every((g, i) => g === latest.guesses[i])) return latest;
          return write(lang, date, remote);
        }
      } catch (_) { /* Lokale Wörter bleiben erhalten; online/focus versucht es erneut. */ }
      return read(lang, date);
    };
    const result = pending.then(run, run); pending = result.catch(() => {}); return result;
  }
  function nextMidnight(now = Date.now()) {
    const today = dateFormat.format(new Date(now));
    let lo = now, hi = now + 27 * 3600000;
    while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (dateFormat.format(new Date(mid)) === today) lo = mid; else hi = mid; }
    return hi;
  }
  window.WordleDaily = { day, key, read, write, sync, nextMidnight };
})();
